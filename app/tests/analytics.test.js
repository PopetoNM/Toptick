import test from 'node:test'
import assert from 'node:assert/strict'
import { executionStats } from '../src/analytics.js'
import { amend, executeMarket } from '../src/engine.js'
import { recordTrades } from '../src/journal.js'
import { orderedTrades } from '../src/session-insights.js'
import { makeSession } from '../src/session-store.js'
import { showSessions } from '../src/sessions.js'

const when = (wallTime) => Date.parse(wallTime + 'Z') / 1000
const at = when('2026-07-06T09:30')
function session(trades = [], symbol = 'MNQ') {
  const item = makeSession(symbol + '-60', at, { classic: true }, 'Replay ' + symbol)
  item.account.trades = trades
  return item
}
function exit(net, start = at, fields = {}) {
  return {
    symbol: 'MNQ',
    start,
    end: start + 60,
    entry: 20000,
    exit: 20000 + net / 2,
    qty: 1,
    dir: 1,
    journal: { initialStop: 19995 },
    gross: net,
    net,
    ...fields,
  }
}
const stats = (...trades) => executionStats(orderedTrades([session(trades)], 0))
const active = (rows) => rows.filter((row) => row.count)

test('expectancy uses recorded stop, per-exit size and net P&L once on real partial fills', () => {
  const item = session()
  const fill = (dir, qty, price) => {
    executeMarket(item.account, { symbol: 'MNQ', dir, qty, sl: 5, entryView: {} }, price, at)
    recordTrades(item, item, {})
  }
  fill(1, 3, 20000)
  amend(item.account, 20010, 20000, 0)
  fill(-1, 1, 20010)
  fill(-1, 2, 20000)
  const saved = structuredClone(item)
  const result = executionStats(orderedTrades([item], 0))
  assert.deepEqual(result.side[0], { key: 'Long', count: 2, wins: 1, net: 16.4 })
  assert.equal(result.risk.count, 2)
  assert.ok(Math.abs(result.risk.mean - (18.8 / 10 - 2.4 / 20) / 2) < 1e-12)
  assert.deepEqual(result.risk.bins, [0, 1, 0, 0, 1])
  assert.deepEqual(item, saved)
})

test('R bands are exclusive at −1, zero and +1 across contracts, FX and fractional BTC', () => {
  const rows = [-10, -5, 0, 5, 10].map((net) => exit(net))
  assert.deepEqual(stats(...rows).risk, { mean: 0, count: 5, bins: [1, 1, 1, 1, 1] })
  for (const [symbol, entry, initialStop, net] of [
    ['ES', 6000, 6000.25, 12.5],
    ['EURUSD', 1.1, 1.10001, 0.01],
    ['BTCUSDT', 67000, 67000.01, 0.0001],
  ]) {
    const row = exit(net, at, { symbol, dir: -1, entry, journal: { initialStop } })
    assert.deepEqual(stats(row).risk, { mean: 1, count: 1, bins: [0, 0, 0, 0, 1] })
  }
})

test('unknown initial risk affects only R coverage and never falls back to the final bracket', () => {
  const rows = [
    { journal: undefined, stop: 19990 },
    { journal: { initialStop: 20000 } },
    { journal: { initialStop: 20001 } },
    { journal: { initialStop: 0 } },
    { journal: { initialStop: Infinity } },
    { journal: { initialStop: 19995, entryPrice: 19999 } },
    { journal: { initialStop: 19995, entryQty: 1 }, qty: 2 },
    { qty: 0 },
    { dir: null, start: null },
  ].map((fields) => exit(10, at, fields))
  const result = stats(...rows)
  assert.deepEqual(result.risk, { mean: null, count: 0, bins: [0, 0, 0, 0, 0] })
  assert.equal(result.best.net, 90)
  for (const rows of [result.side, result.session, result.weekday, result.hour]) {
    assert.equal(rows.at(-1).key, 'Unknown')
    assert.equal(
      rows.reduce((n, row) => n + row.net, 0),
      90,
    )
  }
  assert.equal(stats(...rows, exit(-10)).risk.mean, -1)
})

test('entry time uses New York across DST while trading dates follow calendar rollovers', () => {
  const fx = (time) => exit(5, when(time), { symbol: 'EURUSD' })
  const result = stats(
    fx('2026-01-05T14:30'),
    fx('2026-07-06T13:30'),
    fx('2026-07-06T01:00'),
    exit(-20, when('2026-07-05T18:00')),
    exit(4, at),
  )
  assert.deepEqual(
    active(result.weekday).map((r) => [r.key, r.net]),
    [
      ['Mon', 14],
      ['Sun', -15],
    ],
  )
  assert.deepEqual(
    result.hour.map((r) => [r.key, r.net]),
    [
      ['09:00', 14],
      ['18:00', -20],
      ['21:00', 5],
    ],
  )
  assert.deepEqual(
    active(result.session).map((r) => [r.key, r.net]),
    [
      ['Asia', 5],
      ['NY AM', 14],
      ['Evening', -20],
    ],
  )
  assert.equal(result.best.net, 5)
  assert.equal(result.worst.key, Math.floor(at / 86400))
  assert.equal(result.worst.net, -6)
})

test('exit order determines streaks, flats interrupt both and tied timestamps preserve both fills', () => {
  const trades = [1, 1, 0, 1, -3, -3, -3, 0, -4].map((net, i) => exit(net, at + Math.floor(i / 2)))
  const result = stats(...trades)
  assert.equal(result.winStreak, 2)
  assert.equal(result.lossStreak, 3)
  assert.deepEqual(active(result.session), [{ key: 'NY AM', net: -10, count: 9, wins: 3 }])
})

function dashboard(t, items) {
  globalThis.document = {
    createElementNS: () => ({ setAttribute() {}, appendChild() {}, outerHTML: '<svg/>' }),
  }
  t.after(() => delete globalThis.document)
  const root = { focus() {}, querySelector: () => null, querySelectorAll: () => [] }
  showSessions({ root, db: { items, last: items[0].id }, initial: 'Analytics' })
  return {
    html: () => root.innerHTML,
    click(session, data) {
      const el = { dataset: { session, ...data } }
      root.onclick({ target: { closest: (key) => (key.startsWith('button') ? el : null) } })
    },
  }
}

test('selectors are per quote, respect account filters and open the correct trading day', (t) => {
  const item = session([exit(10), exit(-60, at + 86400)])
  item.fadedSetups = [exit(987654)]
  item.positionPlans = [{ ...exit(876543), status: 'missed' }]
  item.account.open = exit(765432)
  const btc = session([exit(0.0001, at, { symbol: 'BTCUSDT' })], 'BTCUSDT')
  const ui = dashboard(t, [item, btc])
  assert.doesNotMatch(ui.html(), /987,654|876,543|765,432|NaN|undefined/)
  assert.match(ui.html(), /name="entry-USD" value="Hour"/)
  assert.match(ui.html(), /name="entry-USDT" value="Weekday"/)
  assert.equal((ui.html().match(/class="an-cards"/g) || []).length, 2)
  ui.click('choose-session', { index: '0' })
  assert.doesNotMatch(ui.html(), /entry-USDT|0\.0001 USDT/)
  assert.match(ui.html(), /Best day[\s\S]+\$10\.00[\s\S]+Worst day[\s\S]+−\$60\.00/)
  const day = ui.html().match(/data-session="day" data-day="(\d+)"/)[1]
  ui.click('day', { day })
  assert.match(ui.html(), /1 closed · .*\$10\.00/)
  assert.doesNotMatch(ui.html(), /0\.0001 USDT|−\$60\.00/)
  item.hidePL = true
  ui.click('Analytics')
  assert.match(ui.html(), /P&L hidden/)
  assert.doesNotMatch(ui.html(), /an-cards|Expectancy/)
})

test('older, incomplete and one-exit sessions give useful fallback text without bogus values', (t) => {
  const item = session([exit(0, at, { journal: null, gross: undefined, start: null }), exit(NaN)])
  const ui = dashboard(t, [item])
  assert.match(ui.html(), /Excluded 1 incomplete trade/)
  assert.match(ui.html(), /Fees unavailable/)
  assert.match(ui.html(), /Trading day/)
  assert.match(ui.html(), /Unknown/)
  assert.doesNotMatch(ui.html(), /Best day|Worst day|NaN|undefined|Infinity|an-bins/)
})

test('day drill-down keeps legacy net results and original review indices without inventing timestamps or fees', (t) => {
  const legacy = [undefined, null, NaN, at + 61].map((start) =>
    exit(10, at, { start, gross: undefined }),
  )
  const item = session([...legacy, exit(-4, at + 86400)])
  const ui = dashboard(t, [item])
  const day = ui.html().match(/data-session="day" data-day="(\d+)"/)[1]
  ui.click('day', { day })
  assert.match(ui.html(), /4 closed · .*\$40\.00/)
  assert.match(ui.html(), /Entry time unavailable/)
  assert.match(ui.html(), /Duration unavailable/)
  assert.equal(ui.html().match(/data-label="Fees">—/g)?.length, 4)
  assert.doesNotMatch(ui.html(), /NaN|undefined|Invalid time|data-session="reflect"/)
  ui.click('Journal')
  assert.match(ui.html(), /4 trades without a valid entry time/)
  assert.match(ui.html(), /data-preview="4"/)
  assert.doesNotMatch(ui.html(), /data-preview="[0-3]"|NaN|undefined|Invalid time/)
  assert.equal(item.account.trades.length, 5)
})

test('tied days do not invent a best or worst date, and unusable results do not produce charts', (t) => {
  const ties = session([exit(0), exit(0, at + 86400)])
  const broken = session([
    exit(null),
    exit(15, at, { symbol: 'unknown' }),
    exit(15, at, { end: undefined }),
  ])
  const ui = dashboard(t, [ties, broken])
  assert.match(ui.html(), /All 2 days tied/)
  assert.match(ui.html(), /0\.00R/)
  assert.doesNotMatch(ui.html(), /Best day|Worst day|NaN|undefined|Infinity/)
  ui.click('choose-session', { index: '1' })
  assert.match(ui.html(), /No complete trades/)
  assert.match(ui.html(), /Excluded 3 incomplete trades/)
  assert.doesNotMatch(ui.html(), /ses-curve|an-cards|NaN|undefined|Infinity/)
})
