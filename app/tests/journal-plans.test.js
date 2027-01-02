import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSession } from '../src/session-store.js'
import { submitEntry, processBar } from '../src/engine.js'
import { recordTrades, resumeJournal } from '../src/journal.js'
import {
  checkEntries,
  classifyPlan,
  positionTrade,
  planTouches,
  recordPlan,
  syncPlans,
} from '../src/journal-position.js'
import { duplicateDrawing } from '../src/geometry.js'
import { entryView } from '../src/journal-context.js'

const data = Int32Array.from([
  60, 20200, 20500, 19900, 20200, 1, 120, 20600, 20700, 20400, 20500, 1, 180, 20300, 20300, 20000,
  20100, 1, 240, 20100, 20200, 19900, 20000, 1,
])
const feeds = { MNQ: data }
const setup = (type = 'long') => {
  const s = makeSession('pair-60', 60, { classic: true })
  s.tf.MNQ = 60
  resumeJournal(s)
  const d = {
    symbol: 'MNQ',
    type,
    a: { t: 0, v: 200 },
    b: { t: 360, v: 195 },
    planFrame: 60,
    planNotes: { note: 'Reclaim', review: { grade: 'A' } },
  }
  s.drawings.push(d)
  const plan = recordPlan(s, d, 60, s, data)
  return { s, d, plan }
}
const order = (s, dir = 1, props = {}) => ({
  symbol: 'MNQ',
  dir,
  qty: 1,
  sl: 0,
  tp: 0,
  entryView: entryView(s, 'MNQ'),
  ...props,
})

test('no hindsight from prior wicks, future candles, gaps, or unrelated instruments', () => {
  const { s, d, plan } = setup()
  const copy = {
    ...duplicateDrawing(d),
    type: 'short',
    symbol: 'MES',
    a: { t: 60, v: 200 },
    b: { t: 300, v: 205 },
  }
  s.drawings.push(copy)
  const other = recordPlan(s, copy, 60, s, null)
  assert.equal(plan.candles.length, 1)
  assert.equal(plan.status, 'pending')
  checkEntries(s, feeds, 60, 179)
  assert.equal(plan.status, 'pending')
  checkEntries(s, feeds, 120, 240)
  assert.equal(plan.status, 'missed')
  assert.equal(plan.touchedAt, 180)
  assert.equal(other.status, 'pending')
  assert.equal(s.account.trades.length, 0)
  assert.equal(s.fadedSetups, undefined)
})

test('manual classifications survive entry touches, drawing deletion, restore, edits and restart', () => {
  const { s, d, plan } = setup('short')
  classifyPlan(s, plan, 'tried', 60, d, s, data)
  checkEntries(s, feeds, 60, 240)
  assert.equal(plan.status, 'tried')
  const faded = classifyPlan(s, plan, 'faded', 120, d, s, data)
  assert.equal(faded.start, 120)
  assert.equal(s.positionPlans, undefined)
  assert.equal(s.fadedSetups.length, 1)
  s.drawings = []
  faded.note = 'I passed'
  const copy = JSON.parse(JSON.stringify(s))
  const saved = classifyPlan(copy, copy.fadedSetups[0], 'tried', 180)
  assert.equal(copy.fadedSetups, undefined)
  assert.equal(saved.note, 'I passed')
  copy.drawings = [d]
  syncPlans(copy)
  assert.equal(d.planNotes.note, 'I passed')
  d.a.v = 202
  recordPlan(copy, d, 240, copy, data)
  assert.equal(copy.positionPlans.length, 1)
  assert.equal(copy.positionPlans[0].status, 'tried')
  assert.equal(copy.positionPlans[0].entry, 202)
})

test('a later direct Buy or Sell promotes only its matching drawn plan and retains the notes', () => {
  for (const dir of [1, -1]) {
    const { s, d, plan } = setup(dir === 1 ? 'long' : 'short')
    checkEntries(s, feeds, 60, 240)
    assert.equal(plan.status, 'missed')
    submitEntry(s.account, order(s, dir), 200, 240)
    recordTrades(s, s, feeds)
    assert.equal(s.positionPlans, undefined)
    assert.equal(s.account.open.note, 'Reclaim')
    assert.equal(positionTrade(d, s.account, 60).open, true)
    submitEntry(s.account, order(s, -dir), 201, 240)
    recordTrades(s, s, feeds)
    syncPlans(s)
    assert.equal(s.positionPlans, undefined)
    assert.equal(s.account.trades.length, 1)
    assert.equal(s.account.trades[0].journal.planId, d.planId)
    assert.equal(s.account.trades[0].review.grade, 'A')
  }
})

test('ambiguous identical drawings cannot both claim an unrelated fill or a new drawing inherit a closed one', () => {
  const { s, d } = setup()
  const copy = structuredClone(d)
  delete copy.planId
  s.drawings.push(copy)
  recordPlan(s, copy, 60, s, data)
  submitEntry(s.account, order(s), 200, 180)
  recordTrades(s, s, feeds)
  submitEntry(s.account, order(s, -1), 202, 240)
  recordTrades(s, s, feeds)
  assert.equal(s.account.trades[0].journal.planId, undefined)
  const later = structuredClone(copy)
  delete later.planId
  s.drawings.push(later)
  syncPlans(s)
  assert.equal(s.positionPlans.length, 3)
  for (const shape of s.drawings) assert.equal(positionTrade(shape, s.account, 60), undefined)
})

test('resting orders capture drawings at actual fill, never at submission or exit, including partial exits and restart', () => {
  const { s, d } = setup()
  submitEntry(
    s.account,
    order(s, 1, {
      qty: 2,
      limit: 200,
      entryView: { tf: 60, planId: d.planId, planNotes: d.planNotes },
    }),
    202,
    60,
  )
  recordTrades(s, s, feeds)
  assert.equal(s.positionPlans.length, 1)
  const line = { symbol: 'MNQ', type: 'text', text: 'By entry', a: { t: 120, v: 201 } }
  s.drawings.push(line, { ...line, symbol: 'MES' })
  processBar(s.account, { symbol: 'MNQ', time: 180, open: 203, high: 203, low: 200, close: 201 })
  recordTrades(s, s, feeds)
  assert.equal(s.positionPlans, undefined)
  line.text = 'After entry'
  const restored = JSON.parse(JSON.stringify(s))
  resumeJournal(restored)
  restored.source = 'pair-1'
  restored.base = 1
  submitEntry(restored.account, order(restored, -1), 201, 185)
  recordTrades(restored, restored, feeds)
  restored.drawings = []
  submitEntry(restored.account, order(restored, -1), 202, 187)
  recordTrades(restored, restored, feeds)
  for (const { journal: j } of restored.account.trades) {
    assert.equal(j.entryDrawings.length, 2)
    assert.equal(j.entryDrawings[0].planNotes, undefined)
    assert.equal(j.entryDrawings[1].text, 'By entry')
    assert.equal(j.entryBase, 60)
    assert.equal(j.entrySource, 'pair-60')
    assert.equal(j.entryQty, 2)
  }
  assert.equal(restored.account.trades[0].journal.drawings[1].text, 'After entry')
  assert.equal(restored.account.trades[1].journal.drawings.length, 0)
})

test('working order filled and closed in one print cannot be marked missed', () => {
  const { s, d } = setup()
  submitEntry(
    s.account,
    order(s, 1, {
      limit: 200,
      tp: 1,
      entryView: { tf: 60, planId: d.planId, planNotes: d.planNotes },
    }),
    202,
    60,
  )
  processBar(s.account, { symbol: 'MNQ', time: 180, open: 203, high: 203, low: 200, close: 201 })
  recordTrades(s, s, feeds)
  checkEntries(s, feeds, 60, 180)
  syncPlans(s)
  assert.equal(s.positionPlans, undefined)
  assert.equal(s.account.open, null)
  assert.equal(s.account.trades.length, 1)
  assert.equal(s.account.trades[0].journal.entryDrawings[0].planId, d.planId)
})

test('a forward jump checks skipped pages without exposing prices before success or accepting one-sided prints', async () => {
  const { s, plan } = setup()
  const first = { times: [60], data: feeds, days: new Map([[2, [120]]]), more: 2 }
  const middle = { times: [120, 180], data: feeds, more: 3 }
  const last = { times: [240], data: feeds, a: 3 }
  const apply = await planTouches(s, 60, 240, first, last, async (at) => {
    assert.equal(at, 120)
    return middle
  })
  assert.equal(plan.status, 'pending')
  apply()
  assert.equal(plan.touchedAt, 180)
  plan.status = 'pending'
  middle.times = [120]
  const applyAgain = await planTouches(s, 60, 240, first, last, async () => middle)
  applyAgain()
  assert.equal(plan.touchedAt, 240)
})

test('older sessions archive unmatched ideas once without claiming historical touches or inventing old trade drawings', () => {
  const s = makeSession('pair-60', 180, { classic: true })
  s.tf.MNQ = 60
  s.drawings = [
    { type: 'long', symbol: 'MNQ', a: { t: 60, v: 200 }, b: { t: 240, v: 195 } },
    { type: 'short', symbol: 'MNQ', a: { t: 60, v: 205 }, b: { t: 240, v: 210 } },
  ]
  s.account.trades.push({ symbol: 'MNQ', dir: -1, start: 120, end: 180, entry: 205, exit: 201 })
  resumeJournal(s)
  syncPlans(s, feeds)
  syncPlans(s, feeds)
  recordTrades(s, s, feeds)
  assert.equal(s.positionPlans.length, 1)
  assert.equal(s.positionPlans[0].start, 180)
  assert.equal(s.positionPlans[0].status, 'pending')
  assert.equal(s.account.trades[0].journal, undefined)
  checkEntries(s, feeds, 180, 240)
  assert.equal(s.positionPlans[0].status, 'missed')
})

test('a later Faded decision on a removed drawing never scores prior candles', () => {
  const { s, plan } = setup()
  s.drawings = []
  const f = classifyPlan(s, plan, 'faded', 240, null, s, data)
  assert.equal(f.start, 240)
  assert.equal(f.candles.at(-1).time, 240)
  assert.equal(f.note, 'Reclaim')
})
