import test from 'node:test'
import assert from 'node:assert/strict'
import {
  linkedDrawing,
  extendArchive,
  replayRange,
  reviewSession,
  reviewThrough,
  reviewStep,
} from '../src/review-session.js'
import { pricePlan } from '../src/geometry.js'
import { positionOutcome } from '../src/position-view.js'

const symbol = 'MNQ'
const short = {
  symbol,
  type: 'short',
  a: { t: 90, v: 29083 },
  b: { t: 870, v: 29140.75 },
  planFrame: 30,
  planId: 'A',
  reward: 110,
}
const extended = { ...short, b: { t: 1920, v: 29188.75 }, reward: 343 }
const trade = {
  symbol,
  dir: -1,
  start: 119,
  end: 599,
  entry: 29083,
  exit: 29027.75,
  net: 109.3,
  journal: { planId: 'A', drawings: [short], entryDrawings: [short] },
}
const bars = (times) =>
  Float64Array.from(
    times.flatMap((t) => [t, 2908300, 2908300, t >= 1920 ? 2873900 : 2902500, 2902775, 1]),
  )
const data = bars([60, 119, 120, 170, 585, 599, 600, 659, 1920, 1949, 1950, 2000, 2100])
const bounds = { first: 1, last: 5 }
const make = () => ({
  at: 2000,
  base: 1,
  source: 'pair-1',
  account: { trades: [structuredClone(trade)] },
  drawings: [structuredClone(extended)],
  tf: { MNQ: 30 },
  active: symbol,
})

test('latest box follows its stable ID through a later target without rewriting the actual fill', () => {
  const s = make(),
    t = s.account.trades[0],
    saved = structuredClone(t)
  const d = linkedDrawing(t, [
    { ...short, symbol: 'MES' },
    { ...short, type: 'long' },
    { ...short, planId: 'B' },
    ...s.drawings,
  ])
  assert.equal(d, s.drawings[0])
  assert.equal(pricePlan(d).reward, 343)
  const limit = reviewThrough(s, t, 1)
  const range = replayRange(t, bounds, data, limit, s.drawings, 30)
  assert.deepEqual(range, { exit: 4, focus: 8, max: 10 })
  const outcome = (at) => positionOutcome(d, { feed: data, base: 1, tf: 30, now: at })
  assert.equal(outcome(t.end).status, 'open')
  assert.equal(outcome(1949).status, 'target')
  assert.equal(outcome(1949).pnl, 343)
  assert.deepEqual(t, saved)
  assert.equal(linkedDrawing({ ...t, journal: {} }, s.drawings), undefined)
})

test('never reveal a future target or a partial old minute beyond the saved clock', () => {
  const s = make()
  s.endAt = 659
  assert.equal(reviewThrough(s, trade, 60), 600)
  const r = replayRange(trade, bounds, data, reviewThrough(s, trade, 1), s.drawings, 30)
  assert.deepEqual(r, { exit: 4, focus: 6, max: 6 })
  s.at = trade.end
  assert.deepEqual(replayRange(trade, bounds, data, reviewThrough(s, trade, 1), s.drawings, 30), {
    exit: 4,
    focus: 4,
    max: 4,
  })
  assert.equal(reviewThrough({ ...s, at: 400 }, trade, 1), trade.end)
})
test('review steps stop on real exit, skip gaps, never cross the replay clock', () => {
  const step = (i, dir, frame = 30) => reviewStep(data, 1, i, 4, 10, frame, symbol, dir)
  assert.equal(step(0, 1), 1)
  assert.equal(step(1, 1), 2)
  assert.equal(step(2, 1, 3600), 4)
  assert.equal(step(5, -1, 3600), 4)
  assert.equal(step(4, -1), 2)
  assert.equal(step(6, 1), 8)
  assert.equal(step(10, 1), 10)
  assert.equal(step(0, -1), 0)
})
test('overlapping weekly history appends only revealed rows without replacing saved candles', () => {
  const saved = [...bars([60, 120])]
  saved[1] -= 500
  const appended = extendArchive(saved, bars([60, 120, 180, 240]), 180)
  assert.deepEqual([...appended], [...saved, ...bars([180])])
  assert.deepEqual([...extendArchive(saved, bars([180, 240]), 240)], saved)
  assert.deepEqual([...extendArchive(saved, null, 240)], saved)
})
test('review edits, undo, redo and deletion affect the owning session only', () => {
  const s = make(),
    t = s.account.trades[0],
    ledger = structuredClone(s.account)
  const past = [[]],
    future = []
  let saves = 0
  const edit = reviewSession(s, { past, future, changed: () => saves++ })
  s.hide = true
  edit.undo()
  assert.equal(s.drawings.length, 1)
  edit.write({ ...extended, reward: 444 }, 0, s)
  assert.equal(linkedDrawing(t, s.drawings).reward, 444)
  assert.equal(s.positionPlans, undefined)
  assert.equal(t.journal.drawings[0].reward, 110)
  edit.write({ symbol: 'MES', type: 'text' }, 0, s)
  assert.equal(saves, 1)
  const line = { symbol, type: 'line', a: { t: 90, v: 1 }, b: { t: 120, v: 2 } }
  edit.write(line, null, s)
  assert.equal(s.drawings[1], line)
  edit.write(null, 1, s)
  assert.equal(s.drawings.length, 1)
  edit.undo()
  assert.equal(s.drawings[1], line)
  edit.undo(true)
  assert.equal(s.drawings.length, 1)
  assert.deepEqual(s.account, ledger)
  assert.equal(s.at, 2000)
  assert.equal(s.hide, true, 'review edits preserve the chart visibility preference')
  assert.equal(saves, 5)
})
test('new drawings are plans at the session clock and never historical fills', () => {
  const s = make()
  const e = reviewSession(s, { changed: () => {} })
  const { planId, ...idea } = short
  e.write(idea, null, s)
  assert.equal(s.positionPlans[0].status, 'pending')
  assert.equal(s.positionPlans[0].start, 2000)
  assert.notEqual(s.positionPlans[0].planId, 'A')
  assert.equal(s.account.trades.length, 1)
})
