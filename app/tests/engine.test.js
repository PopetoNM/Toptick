import test from 'node:test'
import assert from 'node:assert/strict'
import {
  account,
  place,
  processBar,
  series,
  timeline,
  day,
  metrics,
  bar,
  lower,
} from '../src/engine.js'

const open = (a, overrides = {}) =>
  place(a, { dir: 1, qty: 1, sl: 5, tp: 10, symbol: 'MNQ', ...overrides })
const b = (time, open, high = open, low = open, close = open, symbol = 'MNQ') => ({
  time,
  open,
  high,
  low,
  close,
  symbol,
})
test('aggregates have no future high, low, close or volume', () => {
  const data = Int32Array.from([
    0, 200, 225, 100, 150, 30, 60, 150, 200, 125, 175, 25, 120, 175, 750, 50, 700, 400,
  ])
  assert.deepEqual(series(data, 60, 300), [
    { time: 0, open: 2, high: 2.25, low: 1, close: 1.75, volume: 55 },
  ])
  assert.equal(series(data, 120, 300)[0].close, 7)
})
test('aligns within overlapping windows and never fills in a quote', () => {
  const arr = (...ts) => new Int32Array(ts.flatMap((t) => [t, 0, 0, 0, 0, 0]))
  const r = timeline({ a: arr(1, 2, 4, 8, 2000, 2001, 2002), b: arr(2, 3, 7, 8, 2001, 2002) }, 1)
  assert.deepEqual([...r.times], [2, 3, 4, 7, 8, 2001, 2002])
  assert.deepEqual([...r.ends], [4, 6])
})
test('MES waits for a real MES print and charges round trip', () => {
  const a = account()
  open(a, { symbol: 'MES', dir: -1, qty: 2 })
  processBar(a, b(0, 20000))
  assert(!a.open)
  processBar(a, b(1, 7111, 7112, 7101, 7102, 'MES'))
  assert.equal(a.balance, 25097.6)
  assert.equal(a.trades[0].net, 97.6)
})
test('ambiguous candle chooses stop, gap exits at worse open', () => {
  const a = account()
  open(a)
  processBar(a, b(0, 100, 120, 82, 104))
  assert.equal(a.trades[0].exit, 95)
  assert.equal(a.balance, 24988.8)
  open(a)
  processBar(a, b(60, 106))
  processBar(a, b(120, 80, 85, 75, 77))
  assert.equal(a.trades[1].exit, 80)
})
test('no retroactive target on a limit touch', () => {
  const a = account()
  open(a, { limit: 90 })
  processBar(a, b(0, 110, 115, 89, 91))
  assert.equal(a.open.entry, 90)
  processBar(a, b(60, 91, 100, 90, 100))
  assert.equal(a.trades[0].exit, 100)
})
test('EOD floor ratchets only after close, never loosens', () => {
  const a = account()
  open(a, { sl: 0, tp: 0, qty: 10 })
  processBar(a, b(0, 1000, 1110, 1000, 1080))
  assert.equal(a.floor, 24000)
  processBar(a, b(60, 1080, 1100, 1050, 1080), true)
  assert.equal(a.floor, 25100)
  assert.equal(a.trades[0].net, 1588)
  assert.equal(a.status, 'In progress')
  assert.equal(metrics(a, 0).needed, 3970)
  processBar(a, b(120, 1080), true)
  assert.equal(a.floor, 25100)
})
test('drawdown and daily loss react to intrabar lows', () => {
  for (const daily of [0, 150]) {
    const a = account({ daily })
    open(a, { qty: 10, sl: 0, tp: 0 })
    processBar(a, b(0, 1000, 1020, 890, 1010))
    assert.equal(a.status, 'Failed')
    assert.equal(a.reason, daily ? 'Daily loss limit' : 'Drawdown limit')
    assert(!a.open)
  }
})
test('target and minimum days are enforced after fees', () => {
  const a = account({ consistency: 0, target: 15, days: 2 })
  open(a)
  processBar(a, b(0, 100, 110))
  assert.equal(a.status, 'In progress')
  open(a)
  processBar(a, b(86400, 100, 110))
  assert.equal(a.status, 'Passed')
  assert.throws(() => open(a))
  assert.equal(day(18 * 3600), 1)
  assert.equal(day(18 * 3600 - 1), 0)
})
test('illegal sizes, unsupported symbols and off-tick limits are denied', () => {
  assert.throws(() => open(account(), { symbol: 'UNKNOWN' }), /Invalid order/)
  for (const o of [{ symbol: 'NQ' }, { qty: 0 }, { qty: 21 }, { limit: 9400.1 }, { sl: -1 }])
    assert.throws(() => open(account(), o))
})
test('practice feed is deterministic and never resolves a saved archive as generated prices', async () => {
  const { addPractice, practiceStart } = await import('../src/practice-feed.js')
  const { available, windowAt, journalFeed } = await import('../src/history.js')
  const index = {}
  addPractice(index)
  assert.equal(available(index, 'pair-1').size, 0)
  assert.equal(available(index, 'pair-lse-1').size, 0)
  assert.equal(available(index, 'pair-demo-1').size, 5)
  const at = practiceStart * 86400 + 9 * 3600
  const tape = await windowAt(index, 'pair-demo-1', at)
  assert.equal(tape.times.length, 5 * 8 * 3600)
  for (const name of ['MNQ', 'MES']) {
    const a = tape.data[name]
    const b = await journalFeed(index, name, 1, at, at + 30, 'pair-demo-1')
    assert.deepEqual(b, a.subarray(0, b.length))
    for (let i = 6; i < a.length; i += 6)
      if (a[i] <= a[i - 6] || a[i + 2] < a[i + 4] || a[i + 3] > a[i + 4]) assert.fail(name)
    assert.ok(Number.isFinite(bar(a, lower(a, at, 6), name).close))
  }
})
import { amend, incrementalSeries } from '../src/engine.js'
test('move a bracket to protect profit at the next bar', () => {
  const a = account()
  open(a)
  processBar(a, b(0, 100, 106, 99, 105))
  assert.throws(() => amend(a, 105, 106, 110))
  amend(a, 105, 102, 115)
  processBar(a, b(1, 105, 107, 99, 103))
  assert.equal(a.trades[0].exit, 102)
})
test('streamed candle matches a full recomputation across rewinds and timeframe switches', () => {
  const a = Int32Array.from(
    Array.from({ length: 110 }, (_, i) => [i * 60, 100 + i, 105 + i, 99 + i, 101 + i, 10]).flat(),
  )
  const live = incrementalSeries(a, 12)
  for (const size of [60, 300, 900, 60])
    for (const i of [1, 2, 6, 9, 10, 16, 24, 100, 50, 51, 108, 109]) {
      assert.deepEqual(live(i * 60, size), series(a, i * 60, size, 12))
    }
})
