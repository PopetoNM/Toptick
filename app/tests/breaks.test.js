import assert from 'node:assert/strict'
import test from 'node:test'
import { chartBreak, classifyBreak } from '../src/breaks.js'

// UTC for FX/BTC, encoded New York wall clock for the two futures.
const stamp = (s) => Date.parse(s.replace(' ', 'T') + 'Z') / 1000
const classify = (symbol, a, b, step = 60) => classifyBreak(symbol, stamp(a), stamp(b), step)

test('EURGBP weekend in the July 2019 bid archive has a six-minute quote delay', () => {
  const last = stamp('2019-07-19 20:59')
  const next = stamp('2019-07-21 21:06')
  const result = classifyBreak('EURGBP', last, next, 60)
  assert.equal(result.kind, 'weekend')
  assert.match(result.label, /weekend/i)
  assert.equal(result.emptySeconds, (48 * 60 + 6) * 60)
  assert.deepEqual(chartBreak('EURGBP', last, next, 60), result)
})

test('FX checks both New York endpoints across DST and standard time', () => {
  for (const [a, b, hours] of [
    ['2024-03-08 21:59', '2024-03-10 21:00', 47],
    ['2024-11-01 20:59', '2024-11-03 22:00', 49],
    ['2024-12-06 21:59', '2024-12-08 22:00', 48],
  ]) {
    const result = classify('USDJPY', a, b)
    assert.equal(result.kind, 'weekend')
    assert.equal(result.emptySeconds, hours * 3600)
  }
  for (const [a, b] of [
    ['2024-03-08 21:59', '2024-03-10 22:00'], // missing first summer hour
    ['2024-03-08 21:59', '2024-03-10 21:20'], // 20 missing open minutes
    ['2024-11-01 20:59', '2024-11-03 21:00'], // inside the closure
    ['2024-12-06 20:59', '2024-12-08 22:00'], // missing Friday hour
    ['2024-12-06 21:59', '2024-12-09 08:00'],
    ['2024-12-05 21:59', '2024-12-07 22:00'],
  ])
    assert.equal(classify('EURUSD', a, b).kind, 'gap', a + ' to ' + b)
})

test('futures stay on ET wall time across DST, daily maintenance and the old pause', () => {
  for (const symbol of ['MNQ', 'MES']) {
    assert.equal(classify(symbol, '2024-03-08 16:59', '2024-03-10 18:00').kind, 'weekend')
    assert.equal(classify(symbol, '2024-11-01 16:59:57', '2024-11-03 18:00:01', 1).kind, 'weekend')
    for (const [a, b, step] of [
      ['2024-07-09 16:59', '2024-07-09 18:00', 60],
      ['2020-03-31 16:59:58', '2020-03-31 17:59:59', 1],
      ['2020-03-31 17:59:59', '2020-03-31 18:00:00', 1],
      ['2021-06-25 16:14', '2021-06-25 16:30', 60],
      ['2021-06-24 16:14:45', '2021-06-24 16:30:03', 1],
    ])
      assert.equal(classify(symbol, a, b, step).kind, 'maintenance', a)
    assert.equal(classify(symbol, '2021-06-28 16:14', '2021-06-28 16:30').kind, 'gap')
  }
})

test('holiday labels require the matching early close and reopen', () => {
  for (const [a, b] of [
    ['2024-03-28 16:59', '2024-03-31 18:00'],
    ['2025-01-09 09:29', '2025-01-09 18:00'],
    ['2025-07-04 12:59', '2025-07-06 18:00'],
    ['2025-11-27 12:59', '2025-11-27 18:00'],
    ['2025-11-28 13:14', '2025-11-30 18:00'],
    ['2025-12-24 13:14', '2025-12-25 18:00'],
    ['2026-04-03 09:14', '2026-04-05 18:00'],
  ])
    assert.equal(classify('MES', a, b).kind, 'holiday', a)
  assert.equal(classify('EURGBP', '2020-12-31 21:59', '2021-01-03 22:00').kind, 'holiday')
  assert.equal(classify('EURGBP', '2024-12-25 07:59', '2024-12-25 22:04').kind, 'holiday')
  assert.equal(classify('EURGBP', '2024-12-25 00:25', '2024-12-25 00:49').kind, 'gap')
})

test('do not hide absent session halves, delayed reopens or intraday holes as closures', () => {
  for (const [a, b] of [
    ['2024-07-09 12:59', '2024-07-09 18:00'],
    ['2024-07-09 16:59', '2024-07-10 09:30'],
    ['2024-07-09 23:59', '2024-07-10 18:00'],
    ['2024-07-12 16:59', '2024-07-15 00:00'],
    ['2024-07-12 09:29', '2024-07-14 18:00'],
    ['2025-11-27 12:59', '2025-11-28 08:30'],
    ['2025-11-27 11:59', '2025-11-27 18:00'],
    ['2020-06-30 17:59', '2020-06-30 20:00'],
    ['2020-03-16 07:46', '2020-03-16 09:30'],
  ])
    assert.equal(classify('MNQ', a, b).kind, 'gap', a + ' to ' + b)
  const shared = classify('MES', '2025-11-27 21:44', '2025-11-28 08:30')
  assert.equal(shared.kind, 'gap')
  assert.equal(shared.emptySeconds, 645 * 60)
})

test('crypto has no routine closures and unknown instruments do not inherit futures hours', () => {
  for (const symbol of ['BTCUSDT', 'UNKNOWN']) {
    assert.equal(classify(symbol, '2019-07-19 20:59', '2019-07-21 21:06').kind, 'gap')
    assert.equal(classify(symbol, '2025-11-27 12:59', '2025-11-27 18:00').kind, 'gap')
    assert.equal(classify(symbol, '2024-07-09 16:59', '2024-07-09 18:00').kind, 'gap')
  }
})

test('chart markers only use revealed intraday bars and respect replay thresholds', () => {
  const t = stamp('2021-06-25 16:14')
  for (const next of [undefined, null]) {
    assert.equal(classifyBreak('MNQ', t, next, 60).kind, 'end')
    assert.equal(chartBreak('MNQ', t, next, 60), null)
  }
  assert.equal(chartBreak('MNQ', t, t + 60, 60), null)
  assert.equal(chartBreak('MNQ', t, t + 300, 1), null)
  assert.equal(chartBreak('MNQ', t, t + 301, 1).kind, 'gap')
  assert.equal(chartBreak('MNQ', t, t + 16 * 60, 60).kind, 'maintenance')
  assert.equal(chartBreak('MNQ', t, t + 3 * 86400, 86400), null)
  assert.equal(chartBreak('BTCUSDT', t, t + 20 * 60, 60), null)
  assert.equal(chartBreak('BTCUSDT', t, t + 21 * 60, 60).kind, 'gap')
  assert.equal(
    chartBreak('MNQ', stamp('2024-03-08 16:45'), stamp('2024-03-10 18:00'), 900).kind,
    'weekend',
  )
  assert.equal(
    chartBreak('EURGBP', stamp('2019-07-19 20:45'), stamp('2019-07-21 21:00'), 900).kind,
    'weekend',
  )
})
