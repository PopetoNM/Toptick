import test from 'node:test'
import assert from 'node:assert/strict'
import { account, executeMarket } from '../src/engine.js'
import { showSessions } from '../src/sessions.js'
import { byQuote, orderedTrades, performanceStats, quantity } from '../src/session-insights.js'

const when = (time) => Date.parse(time + 'Z') / 1000
const at = when('2026-07-31T18:00')
const session = (id, symbol = 'MNQ') => ({
  id,
  name: id + ' <review>',
  source: symbol + '-60',
  active: symbol,
  at,
  base: 60,
  classic: true,
  notes: 'Session ' + id,
  drawings: [],
  account: account({ classic: true, symbol }),
})

function partialExits() {
  const item = session('Active')
  const order = { symbol: 'MNQ', qty: 1, dir: -1 }
  executeMarket(item.account, { ...order, dir: 1, qty: 3 }, 20000, at - 60)
  executeMarket(item.account, order, 20010, at)
  executeMarket(item.account, order, 20000, at)
  item.account.trades[0].journal = {
    drawings: [
      { type: 'text', symbol: 'MNQ', a: { t: at, v: 20003 }, text: '<gap> & hold' },
      { type: 'rect', symbol: 'MES', a: { t: at, v: 6000 }, b: { t: at + 60, v: 6010 } },
    ],
  }
  return item
}

// Use the dashboard's real render, selection, input and click handlers without
// a browser or writes to the app's local data store.
function dashboard(t, items, initial) {
  if (!globalThis.document) {
    globalThis.document = {
      createElementNS: () => ({ setAttribute() {}, appendChild() {}, outerHTML: '<svg/>' }),
    }
    t.after(() => delete globalThis.document)
  }
  const calls = []
  const saves = []
  const root = {
    focus() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  }
  const db = { last: items.at(-1)?.id, items }
  showSessions({
    root,
    db,
    initial,
    save: () => saves.push(JSON.parse(JSON.stringify(db))),
    reviewPlan: (item, setup) => calls.push({ item, setup }),
    reflect: (item, index) => calls.push({ item, index }),
  })
  return {
    calls,
    saves,
    html: () => root.innerHTML,
    click(session, data = {}) {
      const el = { dataset: { session, ...data } }
      root.onclick({ target: { closest: (key) => (key.startsWith('button') ? el : null) } })
    },
    input: (value, trade) =>
      root.oninput({ target: { tagName: 'TEXTAREA', dataset: { trade }, value } }),
    select(value) {
      this.click('choose-session', { index: value })
    },
  }
}

test('Journal defaults to the current session, includes partial exits, a gross BE and open position', (t) => {
  const other = session('Earlier')
  const item = partialExits()
  const ui = dashboard(t, [other, item], 'Journal')
  assert.match(ui.html(), /Session Active/)
  assert.doesNotMatch(ui.html(), /Session Earlier|>Notebook</)
  assert.deepEqual(
    [...ui.html().matchAll(/data-preview="(\w+)"/g)].map((m) => m[1]),
    ['0', '1'],
  )
  assert.equal((ui.html().match(/data-session="reflect"/g) || []).length, 2)
  assert.match(ui.html(), /BE before fees/)
  assert.match(ui.html(), /−\$1\.20/)
  assert.match(ui.html(), /\$17\.60/)
  assert.match(ui.html(), /Open · 1 @ 20,000.00/)
  assert.match(ui.html(), /Friday, July 31, 2026/)
  assert.match(ui.html(), /17:59:00 ET/)
  assert.doesNotMatch(ui.html(), /<gap>|<review>|NaN|ses-notebook|ses-markings|ses-entry/)
  assert.match(ui.html(), /class="jt-auto"[^>]+aria-pressed="false"/)
  ui.click('reflect', { index: '1', trade: '0' })
  assert.equal(ui.calls[0].item, item)
  assert.equal(ui.calls[0].index, 0)
})

test('older sessions without journal snapshots keep every trade and do not borrow newer drawings', (t) => {
  const item = partialExits()
  item.drawings = [{ type: 'text', symbol: 'MNQ', text: 'Added after exit' }]
  const original = item.account.trades[1]
  item.account.trades = Array.from({ length: 51 }, (_, n) => ({
    ...original,
    note: 'Review ' + (n + 1),
    end: original.end + n,
  }))
  const ui = dashboard(t, [item])
  ui.click('Trades')
  assert.match(ui.html(), /1–50 of 51/)
  assert.doesNotMatch(ui.html(), /data-trade="0"/)
  ui.click('next')
  assert.match(ui.html(), /51–51 of 51/)
  assert.match(ui.html(), /data-session="reflect"[^>]+data-index="0" data-trade="0"/)
  ui.click('Journal', { index: '0', trade: '0' })
  assert.equal(ui.calls[0].index, 0)
  ui.calls[0].item.account.trades[0].note = 'First exit only'
  ui.click('Journal', { index: '0' })
  assert.equal((ui.html().match(/data-session="reflect"/g) || []).length, 51)
  assert.doesNotMatch(ui.html(), /Added after exit|ses-markings/)
  assert.equal(item.account.trades[0].note, 'First exit only')
  assert.equal(item.account.trades.at(-1).note, 'Review 51')
})

test('an empty Journal can start a session, and a journal with no trades still edits session notes', (t) => {
  const noSessions = dashboard(t, [], 'Journal')
  assert.match(noSessions.html(), /No sessions yet/)
  assert.match(noSessions.html(), /data-session="new"/)
  const item = session('Fresh')
  const ui = dashboard(t, [item])
  ui.click('Journal', { index: '0' })
  assert.match(ui.html(), /No journal entries yet/)
  assert.match(ui.html(), /Session Fresh/)
  ui.input('Wait through the open')
  assert.equal(item.notes, 'Wait through the open')
})

test('legacy Notebook route preserves notes and saves each editor independently across session changes', (t) => {
  const other = session('Earlier')
  const item = partialExits()
  const context = structuredClone(item.account.trades[0].journal)
  const ui = dashboard(t, [other, item], 'Notebook')
  assert.match(ui.html(), /aria-label="Journal"/)
  ui.input('New session note')
  ui.input('Keep the runner', 'open')
  item.account.trades[0].note = 'Trim </textarea><img>'
  item.account.trades[1].note = 'Flat'
  ui.input('New session note')
  assert.equal(ui.saves.length, 3)
  const saved = ui.saves.at(-1).items[1]
  assert.equal(saved.notes, 'New session note')
  assert.equal(saved.account.open.note, 'Keep the runner')
  assert.deepEqual(
    saved.account.trades.map((row) => row.note),
    ['Trim </textarea><img>', 'Flat'],
  )
  assert.deepEqual(saved.account.trades[0].journal, context)
  ui.select('0')
  assert.match(ui.html(), /Session Earlier/)
  assert.doesNotMatch(ui.html(), /Keep the runner/)
  ui.input('Other note')
  assert.equal(other.notes, 'Other note')
  assert.equal(item.notes, 'New session note')
  ui.select('1')
  assert.match(ui.html(), /Trim &lt;\/textarea&gt;&lt;img&gt;/)
  assert.match(ui.html(), /Keep the runner/)
  assert.doesNotMatch(ui.html(), /Other note/)
})

test('all-session calendar and ledger handle the futures roll, quote currencies and original trade IDs', (t) => {
  const future = partialExits()
  const crypto = session('Bitcoin', 'BTCUSDT')
  const fx = session('Yen', 'USDJPY')
  for (const [item, price, move] of [
    [crypto, 67000, 0.01],
    [fx, 157, 0.125],
  ]) {
    const time = when('2026-07-31T23:59')
    item.account.r.fee = 0
    executeMarket(item.account, { symbol: item.active, dir: 1, qty: 1 }, price, time - 60)
    executeMarket(item.account, { symbol: item.active, dir: -1, qty: 1 }, price + move, time)
  }
  const items = [crypto, future, fx]
  const rows = orderedTrades(items, -1)
  assert.deepEqual(
    rows.map((t) => [t.index, t.tradeIndex]),
    [
      [1, 0],
      [1, 1],
      [0, 0],
      [2, 0],
    ],
  )
  assert.equal(quantity(rows[2]), '0.01 BTC')
  assert.equal(quantity(rows[3]), '1,000 USD')
  assert.deepEqual([...byQuote(rows).keys()], ['USD', 'USDT', 'JPY'])
  const ui = dashboard(t, items)
  ui.click('Analytics')
  for (const value of ['USD accounts', 'JPY accounts', 'USDT accounts', '0.0001 USDT', '¥125.00'])
    assert.ok(ui.html().includes(value))
  ui.click('Calendar')
  assert.match(ui.html(), /August 2026/)
  assert.match(ui.html(), /\$17\.60/)
  ui.click('prev')
  assert.match(ui.html(), /July 2026/)
  assert.match(ui.html(), /0\.0001 USDT/)
  ui.click('day', { day: String(rows[2].tradingDay) })
  assert.match(ui.html(), /23:59:00 UTC/)
  assert.doesNotMatch(ui.html(), /18:00:00 ET/)
  assert.match(ui.html(), /data-session="reflect"[^>]+data-index="2" data-trade="0"/)
  ui.click('reflect', { index: '2', trade: '0' })
  assert.equal(ui.calls[0].item, fx)
  ui.click('month')
  assert.match(ui.html(), /July 2026/)
  ui.click('latest')
  assert.match(ui.html(), /August 2026/)
  ui.click('Journal')
  assert.match(ui.html(), /Session Yen/)
})

test('after-fee analytics count net flats and measure drawdown from both zero and later peaks', () => {
  const trades = [-10, 25, 0, -9, -6, 8].map((net) => ({
    symbol: 'MNQ',
    net,
    gross: net + 1.2,
    tradingDay: 1,
  }))
  const s = performanceStats(trades)
  assert.deepEqual(s.values, [0, -10, 15, 15, 6, 0, 8])
  assert.deepEqual([s.net, s.drawdown, s.paid, s.factor], [8, 15, 7.2, '1.32'])
  assert.deepEqual([s.wins, s.losses, s.flat], [2, 3, 1])
  assert.equal(performanceStats(trades.slice(0, 1)).drawdown, 10)
  assert.equal(performanceStats(trades.slice(2, 3)).factor, '—')
})

test('gallery groups by entry date and never reindexes a tie, older trade or custom tag', (t) => {
  const item = partialExits()
  const original = item.account.trades[0]
  item.account.trades.push({
    ...original,
    start: at - 86400,
    end: at - 86340,
    review: { grade: 'A+', confluences: ['<tag>'], execution: ['Scaled out'] },
  })
  const ui = dashboard(t, [item], 'Journal')
  assert.deepEqual(
    [...ui.html().matchAll(/data-preview="(\d+)"/g)].map((m) => m[1]),
    ['2', '0', '1'],
  )
  assert.match(ui.html(), /Thursday, July 30, 2026/)
  assert.match(ui.html(), /Friday, July 31, 2026/)
  assert.match(ui.html(), /jt-grade">A\+/)
  assert.match(ui.html(), /&lt;tag&gt;/)
  assert.match(ui.html(), /Scaled out/)
  ui.click('reflect', { index: '0', trade: '2' })
  assert.equal(ui.calls[0].index, 2)
  assert.equal(item.account.trades[0], original)
})

test('prop cards show booked progress against the best-day target and keep a cutoff distinct from a pass', (t) => {
  const item = {
    ...session('Challenge'),
    classic: false,
    account: account(),
    endAt: at + 21599,
    endReached: true,
  }
  item.account.balance += 800
  item.account.pnl = { 1: 800 }
  const ui = dashboard(t, [item], 'Backtest')
  assert.match(ui.html(), /Target 40%/)
  assert.match(ui.html(), /\$2,000/)
  assert.match(ui.html(), /End date · Jul 31, 2026 ET/)
  assert.match(ui.html(), /<b>1<\/b>Ended/)
  assert.match(ui.html(), /<b>0<\/b>Passed/)
})

import { markFaded } from '../src/journal-position.js'
test('faded cards mix chronologically with real trades but never enter P&L or the execution ledger', (t) => {
  const item = partialExits()
  const other = session('Only skipped')
  const add = (s, time) =>
    markFaded(
      s,
      {
        type: 'long',
        symbol: 'MNQ',
        a: { t: at - 120, v: 20080 },
        b: { t: at, v: 20070 },
        planNotes: { note: '<missed>', review: { grade: 'B', targets: ['ATH'] } },
      },
      time,
      s,
    )
  const f = add(item, at - 70)
  add(item, at - 30)
  add(other, at)
  const ui = dashboard(t, [other, item], 'Journal')
  assert.match(ui.html(), /2 trades · 2 setups/)
  assert.match(ui.html(), /\$17\.60/)
  assert.match(ui.html(), /data-faded="0".*data-preview="0".*data-preview="1".*data-faded="1"/s)
  assert.match(ui.html(), /ATH/)
  assert.match(ui.html(), /&lt;missed&gt;/)
  assert.doesNotMatch(ui.html(), /<missed>|NaN|undefined/)
  assert.doesNotMatch(ui.html(), /data-faded-summary/)
  ui.click('journal-faded')
  assert.match(ui.html(), /data-faded-summary/)
  assert.equal((ui.html().match(/data-session="review-plan"/g) || []).length, 2)
  assert.doesNotMatch(ui.html(), /data-preview=|data-trade=|data-fill=|jt-open|\$17\.60/)
  ui.click('review-plan', { faded: '0' })
  assert.equal(ui.calls[0].item, item)
  assert.equal(ui.calls[0].setup, f)
  ui.click('journal-pending')
  assert.doesNotMatch(ui.html(), /data-faded=/)
  ui.select('0')
  assert.match(ui.html(), /1 setup/)
  assert.doesNotMatch(ui.html(), /No journal entries yet|\$0\.00/)
  ui.click('Trades')
  assert.doesNotMatch(ui.html(), /missed|data-faded=/)
  assert.equal(orderedTrades([other, item], -1).length, 2)
})

test('private session masks journal, ledger, calendar, analytics and mixed totals without changing fills', (t) => {
  const item = partialExits()
  const original = structuredClone(item.account.trades)
  item.hidePL = true
  for (const view of ['Journal', 'Trades', 'Backtest', 'Calendar', 'Analytics']) {
    const ui = dashboard(t, [item], view)
    assert.doesNotMatch(ui.html(), /\$[\d,.]+|ses-curve|is-gain|is-loss/, view)
    assert.match(ui.html(), /••••|P(?:&amp;|&)L hidden/, view)
  }
  const visible = partialExits()
  visible.id = 'Visible'
  const ui = dashboard(t, [item, visible], 'Trades')
  ui.select(-1)
  assert.match(ui.html(), /closed · ••••/)
  assert.match(ui.html(), /\$18\.80/)
  assert.deepEqual(item.account.trades, original)
})

test('every setup is classified once and only actual positions count as Taken', (t) => {
  const item = partialExits()
  for (const [type, v] of [
    ['long', 19800],
    ['short', 20100],
    ['long', 19950],
  ]) {
    item.drawings.push({ symbol: 'MNQ', type, a: { t: at, v }, b: { t: at + 120, v: v - 10 } })
  }
  const ui = dashboard(t, [item], 'Journal')
  assert.equal(item.positionPlans.length, 3)
  item.positionPlans[1].status = 'tried'
  item.positionPlans[2].status = 'missed'
  ui.click('journal-all')
  assert.match(ui.html(), /All <b>6<\/b>/)
  assert.match(ui.html(), /Taken <b>3<\/b>/)
  assert.match(ui.html(), /\$17\.60/)
  for (const [i, key] of ['pending', 'tried', 'missed'].entries()) {
    ui.click('journal-' + key)
    assert.match(ui.html(), new RegExp('data-status="' + key + '"'))
    assert.equal((ui.html().match(/data-session="review-plan"/g) || []).length, 1)
    assert.doesNotMatch(ui.html(), /data-trade=|jt-open|data-faded-summary|\$17\.60|data-fill=/)
    ui.click('review-plan', { plan: String(i) })
    assert.equal(ui.calls.at(-1).setup, item.positionPlans[i])
  }
  ui.click('journal-taken')
  assert.match(ui.html(), /Taken · Open/)
  assert.equal((ui.html().match(/data-status="taken"/g) || []).length, 2)
  assert.doesNotMatch(ui.html(), /data-plan=|data-faded=/)
  assert.equal(orderedTrades([item], 0).length, 2)
})
