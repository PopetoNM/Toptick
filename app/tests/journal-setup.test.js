import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSession } from '../src/session-store.js'
import {
  recordPlan,
  removePlan,
  retainAnchors,
  checkEntries,
  syncPlans,
  classifyPlan,
} from '../src/journal-position.js'
import { setupRows, setupChart, setupView, setupCandles } from '../src/journal-setup.js'
import { previewReader, setupSvg } from '../src/journal-charts.js'
import { linkedDrawing, reviewSession } from '../src/review-session.js'
import { pricePlan } from '../src/geometry.js'

const t = Date.UTC(2026, 5, 4, 10, 10) / 1000
const load = t + 6 * 86400
const print = (time, price) => [time, price * 100, price * 100, price * 100, price * 100, 1]
const feed = Int32Array.from([
  ...print(t - 1, 199),
  ...print(t, 198),
  ...print(t + 29, 200),
  ...print(t + 30, 999),
  ...print(load, 150),
])
function legacy() {
  const item = makeSession('pair-1', load)
  item.startAt = t - 1800
  item.at = load + 86400
  const d = {
    symbol: 'MNQ',
    type: 'long',
    planId: 'idea',
    a: { t, v: 200 },
    b: { t: t + 300, v: 193 },
    planFrame: 30,
    reward: 15,
  }
  item.drawings = [d]
  const p = recordPlan(item, d, load, item, feed, true)
  delete p.journal.anchors
  p.touchedAt = load + 60
  p.note = 'test note'
  p.review = { grade: 'A' }
  p.status = 'missed'
  return { item, p, d }
}
test('legacy plans recover the actual drawing candle without rewriting decisions or exposing later prices', () => {
  const { item, p } = legacy()
  const snapshot = structuredClone(item)
  const {
    plans: [display],
  } = setupRows(item)
  assert.equal(display.start, t + 29)
  assert.equal(display.touchedAt, undefined)
  assert.equal(display.candles, undefined)
  const bars = setupCandles(display, feed)
  assert.equal(bars.length, 2)
  assert.equal(bars.at(-1).high, 200)
  assert.equal(bars.at(-1).low, 198)
  assert.equal(bars.at(-1).time, t)
  assert.equal(p.candles.at(-1).close, 150)
  assert.deepEqual(setupCandles(display, feed.slice(0, 6)), [])
  assert.deepEqual(item, snapshot)
})
test('restoring and clearing old drawings keeps their recovered anchor with the notes', () => {
  const { item, d, p } = legacy()
  retainAnchors(item, d)
  item.drawings = []
  const copy = JSON.parse(JSON.stringify(item))
  assert.equal(setupRows(copy).plans[0].at, t + 29)
  assert.equal(p.note, 'test note')
  assert.equal(p.review.grade, 'A')
  const other = legacy()
  const edit = reviewSession(other.item, { changed() {} })
  edit.write(null, 0, other.item)
  assert.equal(setupRows(other.item).plans[0].at, t + 29)
  edit.undo()
  assert.equal(setupRows(other.item).plans.length, 1)
})
test('old retrospective sketches cannot become missed from an unrelated later quote', () => {
  const { item, p, d } = legacy()
  p.status = 'pending'
  delete p.touchedAt
  checkEntries(item, { MNQ: Int32Array.from(print(load + 3, 200)) }, load, load + 10)
  assert.equal(p.status, 'pending')
  delete item.positionPlans
  const n = recordPlan(item, d, load, item, Int32Array.from(print(load, 200)))
  assert.equal(n.status, 'pending')
  assert.deepEqual(n.journal.anchors, [t, t + 300])
})
test('a later real touch has its own candle and a subsequent TP edit retains it', () => {
  const { item, p } = legacy()
  item.drawings = []
  p.touchedAt = load + 10
  let row = setupView(item, p)
  assert.equal(row.start, load)
  assert.equal(row.at, load + 10)
  const data = Int32Array.from([
    ...print(load, 190),
    ...print(load + 10, 200),
    ...print(load + 11, 205),
  ])
  assert.equal(setupCandles(row, data).at(-1).high, 200)
  p.start = load + 14
  row = setupView(item, p)
  assert.equal(row.start, load + 10)
  assert.equal(row.at, load + 10)
})
test('faded plans stay anchored at the decision and never inherit a later drawing price', () => {
  const { item, p, d } = legacy()
  const f = classifyPlan(item, p, 'faded', load, d, item, feed)
  d.a.v = 202
  const [row] = setupRows(item).faded
  assert.equal(row.start, load)
  assert.equal(row.at, load)
  assert.equal(row.candles, f.candles)
  const chart = setupChart(row)
  const shape = linkedDrawing(chart, chart.journal.entryDrawings)
  assert.equal(shape.a.v, 200)
  assert.equal(d.a.v, 202)
  assert.equal(pricePlan(shape).target, 215)
  assert.equal(pricePlan(shape).stop, 193)
  assert.equal(chart.end, undefined)
  assert.deepEqual(item.account.trades, [])
})
test('unfilled and archived setups show a bracket without manufacturing an execution', () => {
  const { item, p } = legacy()
  item.drawings = []
  p.dir = -1
  p.target = 185
  p.stop = 207
  const chart = setupChart(setupView(item, p))
  const shape = linkedDrawing(chart, chart.journal.entryDrawings)
  assert.equal(shape.type, 'short')
  assert.equal(pricePlan(shape).at, 200)
  assert.equal(pricePlan(shape).stop, 207)
  assert.equal(pricePlan(shape).target, 185)
  assert.equal(chart.setupOnly, true)
  assert.equal(item.drawings.length, 0)
  assert.equal(item.account.trades.length, 0)
  assert.equal(item.account.open, null)
})
test('one visible row per ID across archive, faded, open and scale-outs, separate identical ideas survive', () => {
  const { item, p } = legacy()
  const f = { ...p, planId: 'fade' }
  delete f.status
  item.fadedSetups = [f, structuredClone(f)]
  item.positionPlans.push(
    structuredClone(p),
    { ...p, planId: 'other' },
    { ...p, planId: 'fade' },
    { ...p, planId: 'open' },
    { ...p, planId: 'closed' },
  )
  item.account.open = { entryView: { planId: 'open' } }
  item.account.trades = [{ journal: { planId: 'closed' } }, { journal: { planId: 'closed' } }]
  const snapshot = structuredClone(item)
  const { plans, faded } = setupRows(item)
  assert.deepEqual(
    plans.map((p) => p.planIndex),
    [0, 2],
  )
  assert.deepEqual(
    faded.map((p) => p.fadedIndex),
    [0],
  )
  assert.deepEqual(item, snapshot)
  removePlan(item, p.planId)
  item.drawings = []
  syncPlans(item)
  assert(!item.positionPlans.some((row) => row.planId === p.planId))
  assert.equal(item.account.trades.length, 2)
})
test('missing history never falls back to the wrong dated snapshot', async () => {
  const { item, p } = legacy()
  const pending = setupSvg(setupView(item, p), item, {}, { loading: true })
  assert.match(pending, /Loading candles/)
  assert.doesNotMatch(pending, /No candles/)
  assert.match(pending, /data-planned="SL"/)
  assert.match(pending, /data-planned="TP"/)
  const svg = await previewReader({})(setupView(item, p), item)
  assert.match(svg, /No candles/)
  assert.match(svg, /data-planned="SL"/)
  assert.match(svg, /data-planned="TP"/)
  assert.doesNotMatch(svg, /data-fill=/)
})
