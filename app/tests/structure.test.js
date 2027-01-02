import test from 'node:test'
import assert from 'node:assert/strict'
import { structureLibrary, structureTracker } from '../src/structure.js'
import { calculator } from '../src/formula.js'
import { series } from '../src/engine.js'
import { detectTradeContext } from '../src/journal-signals.js'

const track = (type, options = {}, symbol = 'MNQ') =>
  structureTracker({ type, ...structureLibrary[type].settings, ...options }, symbol)
const bars = (a, side = 1) =>
  a.map((low, i) => ({
    time: i * 60,
    open: 100,
    close: 100,
    low: side > 0 ? low : 99,
    high: side > 0 ? 101 : 200 - low,
  }))
const took = [99, 96, 98, 97, 95, 98]
const held = [99, 95, 98, 97, 96, 98]

for (const dir of [1, -1]) {
  const a = bars(took, dir),
    b = bars(held, dir)
  test(
    'SMT direction ' + dir + ' is symmetric, requires a close and survives only revealed history',
    () => {
      const run = track('smt')
      assert.deepEqual(run(a, 60, 299, b), [])
      const initial = structuredClone(run(a, 60, 300, b))
      assert.deepEqual(initial, [
        { start: 1, end: 4, dir, price: 100 - 4 * dir, tip: 100 - 5 * dir, leader: 'MNQ' },
      ])
      assert.deepEqual(run(a, 60, 360, b), initial)
      assert.deepEqual(run(a, 60, 250, b), [])
      assert.deepEqual(run(a, 60, 360, b), initial)
      assert.deepEqual(track('smt', {}, 'MES')(b, 60, 360, a), [
        { ...initial[0], price: 100 - 5 * dir, tip: 100 - 4 * dir },
      ])
      assert.equal(track('smt')(b, 60, 360, a)[0].leader, 'MES')
      assert.deepEqual(track('sweep')(a, 60, 300), initial)
      assert.deepEqual(track('sweep')(b, 60, 300), [])
      assert.deepEqual(track('smt', { lookback: 2 })(a, 60, 360, b), [])
    },
  )
  test(
    'SMT direction ' + dir + ' rejects missing or asymmetric coverage and consumed swings',
    () => {
      for (const peer of [
        a,
        [],
        b.slice(1),
        b.slice(0, 4),
        b.filter((_, i) => i !== 2),
        b.map((x) => ({ ...x, time: x.time + 1 })),
      ])
        assert.deepEqual(track('smt')(a, 60, 360, peer), [])
      assert.deepEqual(track('smt')(b, 60, 360, b), [])
      assert.deepEqual(track('smt', {}, 'NQ')(a, 60, 360, b), [])
      const closedOutside = structuredClone(a)
      closedOutside[4].close = 100 - 4 * dir
      assert.deepEqual(track('smt')(closedOutside, 60, 360, b), [])
      const missing = a.filter((_, i) => i !== 2)
      assert.deepEqual(
        track('smt')(
          missing,
          60,
          360,
          b.filter((_, i) => i !== 2),
        ),
        [],
      )
      const used = bars([99, 96, 98, 95, 94, 98], dir)
      assert.ok(!track('smt')(used, 60, 360, b).some((x) => x.end === 4))
      const invalidated = bars([...held, 93], dir)
      assert.ok(
        track('smt')(bars([...took, 98], dir), 60, 420, invalidated).some((x) => x.end === 4),
      )
    },
  )
}
test('SMT chart and trade evidence use the same reference on the last completed candle', () => {
  const journal = { base: 60, tf: 60, source: 'pair-60', drawings: [] }
  const feeds = Object.fromEntries(
    [
      ['MNQ', took],
      ['MES', held],
    ].map(([symbol, a]) => [
      symbol,
      Int32Array.from(a.flatMap((lo, i) => [60 * i, 10000, 10100, lo * 100, 10000, 1])),
    ]),
  )
  const rows = (symbol) => series(feeds[symbol], 299, 60, 100, symbol)
  const [event] = track('smt')(rows('MNQ'), 60, 300, rows('MES'))
  const journalEntry = detectTradeContext(
    { symbol: 'MNQ', start: 300, entry: 100, dir: 1, stop: 95 },
    journal,
    feeds,
  )
  assert.ok(journalEntry.evidence.SMT.includes(event.leader + ' swept ' + event.price + '.00'))
  assert.match(journalEntry.evidence.SMT, /00:04:00 ET/)
})
test('fair value gaps form on third close, expire on full fill, and rewind to unfilled', () => {
  const run = track('fvg')
  const rows = [10, 11, 13, 12.5, 12, 10].map((high, i) => ({ high, low: high - 1, time: 60 * i }))
  assert.deepEqual(run(rows, 60, 179), [])
  assert.deepEqual(run(rows, 60, 180)[0], { start: 0, end: 2, dir: 1, price: 10, tip: 12 })
  assert.equal(run(rows, 60, 300)[0].end, 4)
  assert.equal(run(rows, 60, 300)[0].filled, undefined)
  assert.equal(run(rows, 60, 360)[0].filled, true)
  assert.equal(run(rows, 60, 360).at(-1).dir, -1)
  assert.equal(run(rows, 60, 240)[0].filled, undefined)
  assert.deepEqual(track('fvg', { minTicks: 9 })(rows, 60, 180), [])
  assert.deepEqual(track('fvg')([rows[0], rows[2], rows[3]], 60, 240), [])
})
test('CISD waits for the opposing run to clear the opening price and signals once', () => {
  const rows = [
    [11, 10],
    [10, 8],
    [8, 9],
    [9, 11],
    [11, 12],
    [12, 14],
    [14, 7],
  ].map(([open, close], i) => ({ open, close, time: 60 * i }))
  const run = track('cisd')
  assert.deepEqual(run(rows, 60, 299), [])
  assert.deepEqual(run(rows, 60, 420), [
    { start: 0, end: 4, price: 11, dir: 1 },
    { start: 2, end: 6, price: 8, dir: -1 },
  ])
  assert.deepEqual(
    track('cisd')(
      rows.filter((_, i) => i !== 1),
      60,
      360,
    ),
    [],
  )
  assert.deepEqual(track('cisd')(rows.with(2, { time: 120, open: 10, close: 10 }), 60, 360), [])
})
const bar = (close) => ({ close, low: close - 1, high: close + 1 })
test('Supertrend follows trailing Wilder ATR bands and ignores superseded intrabar flips', () => {
  const run = calculator({ type: 'supertrend', period: 2, factor: 1 })
  assert.deepEqual(run(bar(10)), [NaN, NaN])
  assert.deepEqual(run(bar(10)), [NaN, 12])
  assert.deepEqual(run(bar(12)), [NaN, 12])
  assert.deepEqual(run(bar(15), false), [11.75, NaN])
  assert.deepEqual(run(bar(11)), [NaN, 12])
  assert.deepEqual(run(bar(15)), [11.375, NaN])
  assert.deepEqual(run(bar(14)), [11.375, NaN])
  assert.deepEqual(run(bar(10)), [NaN, 13.90625])
})
test('Stochastic RSI uses Wilder RSI, range normalization, SMA smoothing and neutral flat ranges', () => {
  const make = () =>
    calculator({
      type: 'stochrsi',
      period: 2,
      stochastic: 2,
      smoothK: 2,
      smoothD: 2,
      source: 'close',
    })
  const run = make()
  for (const close of [100, 102, 101, 103]) assert.deepEqual(run(bar(close)), [NaN, NaN])
  assert.deepEqual(run(bar(104), false), [100, NaN])
  assert.deepEqual(run(bar(102)), [50, NaN])
  assert.deepEqual(run(bar(101)), [0, 25])
  assert.deepEqual(run(bar(102)), [50, 25])
  const flat = make()
  for (let i = 0; i < 5; i++) flat(bar(100))
  assert.deepEqual(flat(bar(100)), [50, 50])
})

test('confirmed swing SMT waits for both right shoulders and accepts a break without a reclaim', () => {
  const primary = bars(took)
  primary[4].close = 95.5
  const other = bars([99, 95, 98, 97, 96, 98])
  const run = track('smt', { confirmation: 'pivots' })
  assert.deepEqual(track('smt')(primary, 60, 360, other), [])
  assert.deepEqual(run(primary, 60, 359, other), [])
  assert.deepEqual(run(primary, 60, 360, other), [
    { start: 1, end: 4, dir: 1, price: 96, tip: 95, leader: 'MNQ' },
  ])
  assert.deepEqual(run(primary, 60, 350, other), [])
  assert.deepEqual(
    track('smt', { confirmation: 'pivots' })(primary, 60, 360, bars([99, 95, 98, 97, 96, 94])),
    [],
  )
})
