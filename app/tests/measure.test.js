import test from 'node:test'
import assert from 'node:assert/strict'
import { measureLines, measureSpan, duration } from '../src/measure.js'
import { pricePlan } from '../src/geometry.js'
import { styled, styleOf } from '../src/drawing-style.js'

const a = { t: 0, v: 25000 },
  b = { t: 2 * 86400 + 3600 + 75, v: 25012.5 }
const rows = [{ volume: 8 }, { volume: 12 }, { volume: 9 }]
test('ruler counts actual bars and wall time separately across a break', () => {
  const f = measureSpan(a, b, 0, 2, rows)
  assert.deepEqual(f, { change: 12.5, percent: 0.05, ticks: 50, bars: 2, seconds: b.t, volume: 29 })
  assert.deepEqual(measureLines(f), ['12.50 (0.05%)  50 ticks', '2 bars, 2d 1h 1m 15s', 'Vol 29'])
})
test('backwards measurement keeps volume positive and signs distances', () => {
  const f = measureSpan(b, a, 2, 0, rows)
  assert.deepEqual(measureLines(f), [
    '-12.50 (-0.05%)  -50 ticks',
    '-2 bars, −2d 1h 1m 15s',
    'Vol 29',
  ])
  assert.equal(duration(-60), '−1m')
})
test('ruler reports volume only from known candles and includes a single candle once', () => {
  assert.equal(measureSpan(a, b, -2, 0, rows).volume, 8)
  assert.equal(measureSpan(a, b, 1, 1, rows).volume, 12)
  assert.equal(measureSpan(a, b, 1, 7000, rows).volume, 21)
  assert.equal(measureSpan(a, b, 3, 7, rows).volume, null)
  assert.deepEqual(measureLines(measureSpan(a, a, 0, 0, [])), [
    '0.00 (0.00%)  0 ticks',
    '0 bars, 0s',
  ])
})
test('price and date ranges isolate the requested dimensions', () => {
  const span = measureSpan(a, { t: 15, v: 25000.25 }, 0, 1, rows)
  assert.deepEqual(measureLines(span, 'pricerange'), ['0.25 (0.00%)  1 tick'])
  assert.deepEqual(measureLines(span, 'daterange'), ['1 bar, 15s', 'Vol 20'])
})
test('position display switches can be templated without changing side or prices', () => {
  const from = styleOf({ type: 'long', alwaysShow: true, compact: true, reward: 40 })
  const short = { type: 'short', a, b, reward: 50 }
  const next = styled(short, from)
  assert.deepEqual(pricePlan(next), {
    at: 25000,
    stop: 25012.5,
    target: 24950,
    risk: 12.5,
    reward: 50,
    side: -1,
  })
  assert.equal(next.alwaysShow && next.compact, true)
  assert.deepEqual(styled(next, {}), short)
})

test('the 1m and 30m rulers agree on an overnight range, without counting blank space as bars', () => {
  const start = Date.UTC(2026, 10, 26, 21, 30) / 1000
  for (const step of [60, 1800]) {
    const n = (12 * 3600) / step
    const bars = Array.from({ length: n + 1 }, (_, i) => ({ time: start + i * step, volume: 1 }))
    const f = (i, j, zone = 'ET') =>
      measureSpan(
        { t: start + i * step, v: 100 },
        { t: start + j * step, v: 101 },
        i,
        j,
        bars,
        'MNQ',
        step,
        zone,
      )
    const span = f(0, n + 3600 / step)
    assert.equal(span.seconds, 13 * 3600)
    assert.equal(span.volume, n + 1)
    assert.equal(span.projected, 3600 / step)
    assert.equal(measureLines(span)[1], n + ' bars + ' + 3600 / step + ' projected, 13h')
    assert.equal(measureLines(span)[2], '2 calendar days · 1 session')
    assert.equal(f(0, n, 'UTC').calendarDays, 1)
    assert.equal(
      measureLines(f(n + 1, 0), 'daterange')[0],
      '-' + n + ' bars − 1 projected, −12h ' + step / 60 + 'm',
    )
    assert.equal(f(n + 1, n + 4).sessions, 0)
    assert.equal(f(n + 1, n + 4).volume, null)
    assert.equal(f(n + 1, n + 4).projected, 3)
    assert.equal(f(-2, n + 1).projected, 3)
    assert.equal(measureLines(span, 'pricerange').length, 1)
  }
})
test('observed session dates follow the exchange even over weekend gaps and 18:00 rolls', () => {
  const range = (times, tf, symbol = 'MNQ') => {
    const rows = times.map((t) => ({ time: Date.parse(t + 'Z') / 1000, volume: 2 }))
    return measureSpan(
      { t: rows[0].time, v: 1 },
      { t: rows.at(-1).time, v: 2 },
      0,
      rows.length - 1,
      rows,
      symbol,
      tf,
      'ET',
    )
  }
  const span = range(['2026-11-27T16:59', '2026-11-29T18:00', '2026-11-30T09:30'], 60)
  assert.equal(span.calendarDays, 4)
  assert.equal(span.sessions, 2)
  assert.equal(span.projected, 0)
  assert.equal(span.bars, 2)
  assert.equal(span.volume, 6)
  assert.equal(range(['2026-11-26T16:59', '2026-11-26T18:00'], 60).sessions, 2)
  assert.equal(range(['2026-11-26T16:59', '2026-11-26T18:00'], 60, 'BTCUSDT').sessions, 1)
  assert.equal(range(['2026-11-26T18:00', '2026-11-29T18:00'], 86400).calendarDays, 4)
  assert.equal(range(['2026-11-22T18:00', '2026-11-29T18:00'], 604800).sessions, null)
})
