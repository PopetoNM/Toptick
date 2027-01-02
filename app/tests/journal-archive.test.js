import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { originalDrawings } from '../src/review-session.js'
import { makeSession } from '../src/session-store.js'
import {
  recordPlan,
  syncPlans,
  classifyPlan,
  savedPlan,
  checkEntries,
} from '../src/journal-position.js'
import { recordTrades, resumeJournal } from '../src/journal.js'
import { submitEntry, processBar } from '../src/engine.js'
import { entryView } from '../src/journal-context.js'
import { pricePlan, resizePlan } from '../src/geometry.js'
import { mountOrder } from '../src/order.js'
import { formatPrice } from '../src/markets.js'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const rows = Int32Array.from([
  60, 2010000, 2010100, 2009900, 2010000, 1, 120, 2010000, 2010000, 2009400, 2009600, 1, 180,
  2009600, 2010200, 2009500, 2010200, 1,
])
const feeds = { MNQ: rows }
const order = (s, dir = 1) => ({
  symbol: 'MNQ',
  dir,
  qty: 1,
  sl: 0,
  tp: 0,
  entryView: entryView(s, 'MNQ'),
})
function fixture() {
  const s = makeSession('pair-60', 60, { classic: true })
  s.tf.MNQ = 60
  resumeJournal(s)
  const d = {
    symbol: 'MNQ',
    type: 'long',
    a: { t: 60, v: 20095 },
    b: { t: 360, v: 20090 },
    reward: 10,
    planFrame: 60,
    planNotes: { note: 'Reclaim', review: { grade: 'A' } },
  }
  s.drawings.push(d)
  const plan = recordPlan(s, d, s.at, s, rows)
  return { s, d, plan }
}
const persist = (s) => {
  const restored = JSON.parse(JSON.stringify(s))
  resumeJournal(restored)
  syncPlans(restored, feeds)
  return restored
}
const app = read('src/app.js')
const submit = app.match(/^function submitOrder\([\s\S]*?^\}/m)[0]
const ticket = read('tests/instant-ticket.test.js')
  .match(/^function ticket\([\s\S]*?^\}/m)[0]
  .replace(/  const submit = \(o\) => \{[\s\S]*?\n  \}/, '  const submit = submitOrder')
function mount(t, s) {
  const noop = () => {}
  const env = {
    s,
    assert,
    loading: false,
    time: { ends: new Set() },
    now: () => 60,
    finishedBacktest: () => false,
    mark: () => 20100,
    focused: () => s,
    entryView,
    show: noop,
    render: noop,
    save: () => recordTrades(s, s, feeds),
    reviewExit: noop,
    mountOrder,
    formatPrice,
    submitEntry,
    savedPlan,
  }
  return Function(
    ...Object.keys(env),
    submit + '\n' + ticket + '\nreturn ticket',
  )(...Object.values(env))(t, s.account)
}
for (const deleted of [false, true])
  test(
    'linked limit retains grade and notes after restart, deleted before submit = ' + deleted,
    (t) => {
      const { s, d } = fixture()
      const { ui, send } = mount(t, s)
      ui.preview({ ...pricePlan(d), planId: d.planId, kind: 'Limit' }, entryView(s, 'MNQ'))
      if (deleted) s.drawings.splice(0, 1)
      ui.update()
      send()
      assert.equal(s.account.pending.entryView.planId, d.planId)
      const r = persist(s)
      processBar(r.account, {
        symbol: 'MNQ',
        time: 120,
        open: 20100,
        high: 20100,
        low: 20094,
        close: 20096,
      })
      recordTrades(r, r, feeds)
      assert.equal(r.account.open.entryView.planId, d.planId)
      assert.equal(r.positionPlans, undefined)
      assert.deepEqual([r.account.open.note, r.account.open.review?.grade], ['Reclaim', 'A'])
    },
  )

test('manual Missed survives only changing the target and a JSON reload', () => {
  const { s, d, plan } = fixture()
  classifyPlan(s, plan, 'missed', 60, d, s, rows)
  s.drawings[0] = resizePlan(d, 'target', { v: 20108 })
  recordPlan(s, s.drawings[0], 60, s, rows)
  const r = persist(s)
  assert.equal(r.positionPlans[0].target, 20108)
  assert.equal(r.positionPlans[0].status, 'missed')
})

test('entry confluence uses pinned entry label, exit target uses later label', () => {
  let s = fixture().s
  const label = (v, text, t) => ({ symbol: 'MNQ', type: 'hray', a: { t, v }, text })
  s.drawings = [label(20100, 'CISD', 60)]
  submitEntry(s.account, order(s), 20100, 60)
  recordTrades(s, s, feeds)
  s = persist(s)
  s.drawings[0].text = 'IFVG'
  s.drawings.push(label(20102, 'PDH', 120))
  submitEntry(s.account, order(s, -1), 20102, 180)
  recordTrades(s, s, feeds)
  const trade = s.account.trades[0]
  assert.equal(trade.journal.entryDrawings[0].text, 'CISD')
  assert.equal(trade.journal.drawings[0].text, 'IFVG')
  assert.deepEqual(trade.review.targets, ['PDH'])
  assert.deepEqual(trade.review.confluences, ['CISD'])
})

test('unlinked Buy at stale price must not consume a faded plan whose live drawing moved', () => {
  const { s, d, plan } = fixture()
  classifyPlan(s, plan, 'faded', 60, d, s, rows)
  s.drawings[0] = resizePlan(d, 'entry', { v: 20097 })
  recordPlan(s, s.drawings[0], 60, s, rows)
  assert.equal(s.fadedSetups[0].entry, 20095)
  assert.equal(s.drawings[0].a.v, 20097)
  submitEntry(s.account, { ...order(s), limit: 20095 }, 20100, 60)
  processBar(s.account, {
    symbol: 'MNQ',
    time: 120,
    open: 20100,
    high: 20100,
    low: 20094,
    close: 20096,
  })
  recordTrades(s, s, feeds)
  assert.deepEqual([s.account.open.note, s.fadedSetups?.length], [undefined, 1])
})

test('pending plans survive restart and retain a later first-touch time', () => {
  const r = persist(fixture().s)
  checkEntries(r, feeds, 60, 180, [60, 120, 180])
  const p = persist(r).positionPlans[0]
  assert.deepEqual([p.status, p.touchedAt, p.note], ['missed', 120, 'Reclaim'])
})

test('Entry and Exit select their own snapshots on a paused round trip', () => {
  const { s } = fixture()
  s.drawings = [{ symbol: 'MNQ', type: 'text', a: { t: 60, v: 20098 }, text: 'Before' }]
  submitEntry(s.account, order(s), 20100, 60)
  recordTrades(s, s, feeds)
  s.drawings[0].text = 'After'
  submitEntry(s.account, order(s, -1), 20100, 60)
  recordTrades(s, s, feeds)
  const t = persist(s).account.trades[0]
  assert.equal(t.journal.entryDrawings[0].text, 'Before')
  assert.equal(t.journal.drawings[0].text, 'After')
  assert.equal(t.start, t.end)
  assert.equal(originalDrawings(t, t.end, false)[0].text, 'After')
  assert.equal(originalDrawings(t, t.start, true)[0].text, 'Before')
  assert.equal(originalDrawings(t, t.end + 60, false)[0].text, 'After')
})

test('unchanged faded plan still promotes on an unambiguous exact-price buy', () => {
  const { s, d, plan } = fixture()
  classifyPlan(s, plan, 'faded', 60, d, s, rows)
  const r = persist(s)
  submitEntry(r.account, { ...order(r), limit: 20095 }, 20100, 60)
  processBar(r.account, {
    symbol: 'MNQ',
    time: 120,
    open: 20100,
    high: 20100,
    low: 20094,
    close: 20096,
  })
  recordTrades(r, r, feeds)
  assert.equal(r.account.open.entryView.planId, d.planId)
  assert.equal(r.account.open.note, 'Reclaim')
  assert.equal(r.fadedSetups, undefined)
})

test('restarting after a partial close and then closing preserves first fill and both exit snapshots', () => {
  let s = fixture().s
  s.drawings = [{ type: 'text', symbol: 'MNQ', text: 'Enter', a: { t: 60, v: 20100 } }]
  submitEntry(s.account, { ...order(s), qty: 2 }, 20100, 60)
  recordTrades(s, s, feeds)
  s.drawings[0].text = 'Partial'
  submitEntry(s.account, order(s, -1), 20096, 120)
  recordTrades(s, s, feeds)
  s.at = 120
  s = persist(s)
  s.drawings = []
  submitEntry(s.account, order(s, -1), 20102, 180)
  recordTrades(s, s, feeds)
  s.at = 180
  const r = persist(s)
  assert.equal(r.account.open, null)
  assert.deepEqual(
    r.account.trades.map((t) => [
      t.journal.entryQty,
      t.journal.entryDrawings[0].text,
      t.journal.drawings[0]?.text,
    ]),
    [
      [2, 'Enter', 'Partial'],
      [2, 'Enter', undefined],
    ],
  )
})
