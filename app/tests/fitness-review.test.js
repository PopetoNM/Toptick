import assert from 'node:assert/strict'
import test from 'node:test'
import { stream } from '../src/chart.js'
import { timeline } from '../src/engine.js'
import { createLiveProfile, flowDefaults } from '../src/live-flow.js'
import { positionOutcome } from '../src/position-view.js'

test('a quiet symbol keeps its own last print across paired steps, rewinds and timeframe changes', () => {
  const tape = (...rows) => Int32Array.from(rows.flat())
  const minutes = tape([0, 10000, 10100, 9900, 10000, 40])
  const feed = tape([60, 10000, 10100, 10000, 10100, 2], [64, 10100, 11000, 10100, 10900, 700])
  const other = tape(
    [60, 8000, 8000, 8000, 8000, 1],
    [63, 8000, 8000, 8000, 8000, 1],
    [64, 8000, 8000, 8000, 8000, 1],
  )
  const { times } = timeline({ MNQ: feed, MES: other }, 1)
  assert.deepEqual([...times], [60, 63, 64])
  const bars = stream(feed, minutes)
  const profile = createLiveProfile()
  const sources = [
    { data: minutes, step: 60 },
    { data: feed, step: 1 },
  ]
  const plan = {
    type: 'long',
    a: { t: 60, v: 100 },
    b: { t: 120, v: 98 },
    reward: 3,
    planFrame: 60,
  }
  for (const [i, tf] of [
    [0, 60],
    [1, 60],
    [2, 60],
    [1, 60],
    [1, 300],
    [2, 300],
    [0, 1],
  ]) {
    const now = times[i]
    const list = bars(now, tf).rows
    const flow = profile(sources, { start: 0, end: now + 1 }, flowDefaults)
    const trade = positionOutcome(plan, { list, tf, feed, minutes, now, base: 1 })
    const revealed = now === 64
    assert.equal(list.at(-1).close, revealed ? 109 : 101)
    assert.equal(list.at(-1).high, revealed ? 110 : 101)
    assert.equal(flow.last, revealed ? 64 : 60)
    assert.equal(flow.volume, revealed ? 742 : 42)
    assert.equal(flow.hi, revealed ? 110 : 101)
    assert.equal(trade.status, revealed ? 'target' : 'open')
    assert.equal(trade.time, revealed ? 64 : 60)
  }
})

import { account, place, processBar, metrics } from '../src/engine.js'
import { checkSecondCursor } from '../src/history.js'

test('an intraday trailing floor above cash is tested against open equity until exit', () => {
  const a = account({ mode: 'Intraday' })
  place(a, { symbol: 'MNQ', dir: 1, qty: 20, sl: 0, tp: 0 })
  processBar(a, { symbol: 'MNQ', time: 1, open: 20000, low: 20000, high: 20025, close: 20025 })
  assert.equal(metrics(a, 20025).equity, 25988)
  assert.equal(a.floor, 24988)
  assert.equal(a.status, 'In progress')
  assert.ok(a.open)
  processBar(a, { symbol: 'MNQ', time: 2, open: 20025, high: 20025, low: 19999, close: 20000 })
  assert.equal(a.status, 'Failed')
  assert.equal(a.open, null)
  assert.equal(a.trades[0].why, 'Risk limit')
})

test('higher-timeframe position resolves the historic minute prefix before the local suffix', () => {
  const prefix = Int32Array.from([
    0, 10000, 10100, 10000, 10100, 2, 60, 10100, 10400, 10100, 10400, 2,
  ])
  const feed = Int32Array.from([120, 10400, 10500, 10300, 10400, 3])
  const list = [{ time: 0, open: 100, high: 105, low: 100, close: 104 }]
  const d = { type: 'long', a: { t: 0, v: 100 }, b: { t: 120, v: 98 }, reward: 3, planFrame: 180 }
  const view = { list, tf: 180, feed, base: 60, now: 120 }
  const read = (page) => positionOutcome(d, { ...view, olderMinutes: () => page })
  assert.equal(read({ loading: true }).status, 'loading')
  assert.equal(read({ error: true }).status, 'unavailable')
  const result = read({ data: [{ data: prefix, step: 60 }] })
  assert.equal(result.status, 'target')
  assert.equal(result.time, 60)
  assert.deepEqual(
    result,
    positionOutcome(d, { ...view, feed: Int32Array.from([...prefix, ...feed]) }),
  )
})

test('switching a completed minute into second replay never discards the last print', () => {
  const record = (t) => [t, 100, 100, 100, 100, 1]
  const data = {
    MNQ: Int32Array.from([...record(56), ...record(59)]),
    MES: Int32Array.from(record(56)),
  }
  const tape = timeline(data, 1)
  assert.throws(() => checkSecondCursor({ ...tape, data }, 0, 59), /Kept the complete minute/)
  data.MNQ = data.MNQ.slice(0, 6)
  assert.doesNotThrow(() => checkSecondCursor({ ...tape, data }, 0, 59))
  assert.throws(() => checkSecondCursor({ ...tape, data }, 0, 119), /No seconds/)
})
