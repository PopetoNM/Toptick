import test from 'node:test'
import assert from 'node:assert/strict'
import { day, executeMarket, metrics, skipFlat } from '../src/engine.js'
import { makeSession } from '../src/session-store.js'
import { planBalance } from '../src/position-view.js'
import {
  baseFirms as firms,
  firmRules,
  costs,
  nextAttempt,
  funded,
  payoutQuote,
  requestPayout,
  payoutTotal,
  eligibility,
  tradingNet,
} from '../src/prop.js'
import { firmPanel } from '../src/prop-ui.js'

const at = Date.UTC(2026, 0, 5, 10) / 1000,
  D = 86400,
  closed = at + 7 * 3600
function start(firm = 'topstep', size = 50, opt = {}) {
  const rules = firmRules({ at, source: 'pair-1', firm, size, ...opt })
  return makeSession(opt.source || 'pair-1', opt.at || at, rules, 'Original')
}
function activate(firm = 'topstep', size = 50, path = 'standard', opt = {}) {
  const s = start(firm, size, opt)
  s.account.status = 'Passed'
  return nextAttempt(s, s.at, 'activate', path).account
}
function book(a, values, start = at) {
  values.forEach((v, i) => {
    a.balance += v
    a.pnl[day(start + i * D)] = v
  })
  return start + (values.length - 1) * D + 7 * 3600
}
function roundTrip(a, t, points) {
  const buy = { symbol: 'MNQ', dir: 1, qty: 1, sl: 0, tp: 0 }
  executeMarket(a, buy, 20000, t)
  executeMarket(a, { ...buy, dir: -1 }, 20000 + points, t + 1)
}

test('All ten plan sizes use the instrument-specific commission and micro ratio', () => {
  for (const [firm, f] of Object.entries(firms))
    for (const [i, size] of f.sizes.entries()) {
      const a = start(firm, size).account,
        n = start(firm, size, { source: 'NQ-60' }).account
      assert.equal(a.r.max, n.r.max * 10)
      assert.equal(a.r.fee, f.fees[0])
      assert.equal(n.r.fee, f.fees[1])
      assert.equal(a.floor, size * 1000 - f.losses[i])
      assert.equal(a.r.target, f.targets[i])
      assert.equal(a.r.prop.price, f.prices?.[i] ?? null)
      assert.equal(
        activate(firm, size).r.max,
        activate(firm, size, 'standard', { source: 'NQ-1' }).r.max * 10,
      )
    }
  for (const bad of [
    { firm: 'constructor' },
    { size: 75 },
    { source: 'BTCUSD-60' },
    { source: 'NQ-0' },
    { quote: -1 },
    { at: NaN },
    { quote: 0.001 },
  ])
    assert.throws(() => start('lucid', 50, bad))
})
test('Topstep grades genuine trades, archives the original and activates once with zero starting P&L', () => {
  const s = start(),
    a = s.account
  s.drawings.push({ type: 'rect' })
  s.hidePL = true
  roundTrip(a, at, 755)
  assert.equal(a.status, 'In progress')
  assert.throws(() => nextAttempt(s, at + 1, 'activate'))
  roundTrip(a, at + D, 755)
  assert.equal(a.status, 'Passed')
  const prior = structuredClone(s)
  const n = nextAttempt(s, at + D + 1, 'activate')
  assert.deepEqual(s, prior)
  assert.notEqual(s.id, n.id)
  assert.equal(n.previousAttempt, s.id)
  assert.equal(n.hidePL, true)
  assert.equal(n.account.balance, 0)
  assert.equal(n.account.floor, -2000)
  assert.equal(n.account.r.max, 20)
  assert.equal(planBalance(n.account), 50000)
  assert.equal(n.account.trades.length, 0)
  assert.equal(costs(n.account, at + 400 * D).total, 198)
  a.nextAttempt = n.id
  assert.throws(() => nextAttempt(s, at + D + 1, 'activate'))
  assert.throws(() => nextAttempt(n, at + D + 1, 'reset'))
})
test('No-activation path, daily limit discounts, reset credits and replay subscription', () => {
  const s = start('topstep', 100, { dll: true, noActivation: true }),
    a = s.account
  assert.equal(a.r.daily, 2000)
  assert.equal(a.r.prop.price, 129)
  assert.equal(costs(a, at + 29 * D).total, 129)
  assert.equal(costs(a, at + 30 * D).total, 258)
  a.status = 'Failed'
  const reset = nextAttempt(s, at + 31 * D, 'reset')
  assert.equal(costs(reset.account, reset.at).total, 258)
  assert.equal(reset.account.r.prop.credits, 0)
  reset.account.status = 'Failed'
  const paid = nextAttempt(reset, reset.at, 'reset')
  assert.equal(costs(paid.account, paid.at).total, 407)
  paid.account.status = 'Failed'
  assert.throws(() => nextAttempt(paid, paid.at, 'reset'), /Two resets/)
  paid.account.status = 'Passed'
  assert.equal(costs(nextAttempt(paid, paid.at, 'activate').account, paid.at).total, 407)
})
test('TPT monthly anniversary clips in February, resets keep the date and never double bill', () => {
  const jan = Date.UTC(2026, 0, 31, 9) / 1000,
    feb = Date.UTC(2026, 1, 28, 9) / 1000
  const s = start('tpt', 50, { at: jan })
  assert.equal(costs(s.account, feb - D).total, 209)
  assert.equal(costs(s.account, feb).total, 418)
  s.account.status = 'Failed'
  const n = nextAttempt(s, feb, 'reset')
  assert.equal(costs(n.account, feb).total, 527)
  assert.equal(costs(n.account, Date.UTC(2026, 2, 31) / 1000).total, 736)
  n.account.status = 'Passed'
  assert.equal(costs(nextAttempt(n, feb, 'activate').account, feb + 500 * D).total, 657)
})
test('Lucid quote stays unknown when missing or after a reset', () => {
  assert.equal(costs(start('lucid').account, at).total, null)
  const s = start('lucid', 50, { quote: 59.95 })
  assert.equal(costs(s.account, at + 80 * D).total, 59.95)
  s.account.status = 'Failed'
  assert.equal(costs(nextAttempt(s, at, 'reset').account, at).total, null)
})
test('Five settled winning days, caps, paid split and gross debit survive a restart', () => {
  let a = activate()
  const t = book(a, [1000, 1000, 1000, 1000, 1000])
  assert.equal(eligibility(a, t - 1).count, 4)
  assert.equal(eligibility(a, t).maximum, 2000)
  const original = structuredClone(a)
  const quote = payoutQuote(a, t, 2000)
  assert.deepEqual(a, original)
  assert.equal(quote.net, 1800)
  assert.deepEqual(requestPayout(a, t, 2000), quote)
  a = JSON.parse(JSON.stringify(a))
  assert.equal(a.floor, 0)
  assert.equal(a.balance, 3000)
  assert.equal(payoutTotal(a), 1800)
  assert.equal(costs(a, t).net, 1602)
  assert.equal(tradingNet(a), 5000)
  assert.equal(metrics(a, 0).net, 5000)
  assert.equal(a.r.max, 50)
  assert.throws(() => requestPayout(a, t, 125))
  assert.equal(eligibility(a, t + D).count, 0)
  assert.equal(a.payouts.length, 1)
  const later = book(a, [150, 150, 150, 150, 150, -751], at + 5 * D)
  assert.match(eligibility(a, later).reason, /profit/)
})
test('A complete sequence of actual trades can earn and spend a second payout', () => {
  const a = activate()
  for (let n = 0; n < 10; n++) {
    roundTrip(a, at + n * D, 101)
    if (n % 5 === 4) requestPayout(a, closed + n * D, 400)
  }
  assert.equal(payoutTotal(a), 720)
  assert.equal(a.trades.length, 10)
  assert.equal(tradingNet(a), 2007.8)
  assert.equal(a.balance, 1207.8)
  skipFlat(a, at + 10 * D, at + 11 * D)
  assert.equal(a.floor, 0)
})
test('Bad amounts, stale time, pending risk, losses and a daily lock reject without mutating', () => {
  const a = activate()
  const t = book(a, [200, 200, 200, 200, 200])
  const prior = structuredClone(a)
  for (const x of [NaN, Infinity, -5, null, '125', 0, 124.99, 500.01, 127.123])
    assert.throws(() => requestPayout(a, t, x))
  assert.deepEqual(a, prior)
  for (const changes of [
    { open: {} },
    { pending: {} },
    { dailyLock: { day: day(t) } },
    { status: 'Failed' },
    { lastBarTime: t + 1 },
  ]) {
    const copy = { ...a, ...changes }
    assert.throws(() => requestPayout(copy, t, 125))
  }
  book(a, [-200], at + 5 * D)
  assert.equal(eligibility(a, at + 5 * D).maximum, 400)
})
test('Three-day Topstep cycle uses an exact 40% boundary and excludes request date', () => {
  const a = activate('topstep', 50, 'consistency')
  const t = book(a, [400, 300, 300])
  assert.equal(a.r.prop.cap, 3000)
  assert.ok(eligibility(a, t).eligible)
  book(a, [500], at + 3 * D)
  const request = at + 3 * D
  assert.equal(eligibility(a, request).maximum, 500)
  requestPayout(a, request, 250)
  assert.equal(eligibility(a, request + D).count, 0)
  const b = activate('topstep', 50, 'consistency')
  book(b, [400.01, 300, 300])
  assert.match(eligibility(b, t).reason, /40%/)
})
test('LucidFlex enforces the minimum, scaling, floor lock and five approvals', () => {
  const a = activate('lucid', 25)
  assert.equal(a.r.max, 10)
  for (let i = 0; i < 5; i++) {
    const t = book(a, [300, 300, 300, 300, 300], at + i * 5 * D)
    assert.equal(eligibility(a, t).maximum, i === 0 ? 750 : 1000)
    assert.throws(() => requestPayout(a, t, 499.99))
    requestPayout(a, t, 500)
    assert.equal(a.floor, 25100)
    assert.equal(a.r.max, 20)
  }
  assert.equal(a.status, 'Completed')
  assert.equal(payoutTotal(a), 2250)
  assert.throws(() => requestPayout(a, closed + 50 * D, 500))
})
test('A Lucid approval before any new trades leaves that session eligible for the next cycle', () => {
  const a = activate('lucid')
  book(a, [300, 300, 300, 300, 300])
  requestPayout(a, at + 5 * D, 500)
  book(a, [150], at + 5 * D)
  assert.equal(eligibility(a, closed + 5 * D).count, 1)
})
test('TPT debits only the excess above its protected buffer, at 80% to the trader', () => {
  const a = activate('tpt')
  const t = book(a, [3000])
  assert.equal(eligibility(a, t - 301).eligible, false)
  assert.equal(eligibility(a, t).maximum, 1000)
  const e = requestPayout(a, t, 1000)
  assert.equal(e.net, 800)
  assert.equal(e.balance, 52000)
  assert.equal(e.floor, 50000)
  assert.equal(eligibility(a, t + D).maximum, 0)
})
test('The funded panel masks earnings at the source, including after reload', () => {
  const a = activate()
  const t = book(a, [800, 800, 800, 800, 800])
  requestPayout(a, t, 500)
  const html = firmPanel(a, t, true)
  assert.doesNotMatch(html, /450|3,500|4,000/)
  assert.match(html, /••••/)
  assert.match(firmPanel(a, t, false), /450/)
  assert.doesNotMatch(firmPanel({ r: { prop: { firm: '<x>' } } }, at, false), /<x>/)
  assert.equal(funded(start().account), false)
  assert.throws(() => eligibility(start().account, t))
})
test('Unsettled losses can prevent a new payout even with five banked winning days', () => {
  const a = activate()
  requestPayout(a, book(a, [1000, 1000, 1000, 1000, 1000]), 1000)
  book(a, [150, 150, 150, 150, 150, -751], at + 5 * D)
  assert.match(eligibility(a, at + 10 * D).reason, /profit/)
})
