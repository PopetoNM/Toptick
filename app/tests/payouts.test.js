import test from 'node:test'
import assert from 'node:assert/strict'
import { day } from '../src/engine.js'
import { makeSession, trashSession, restoreSession } from '../src/session-store.js'
import {
  costs,
  eligibility,
  firmRules,
  baseFirms as firms,
  nextAttempt,
  payoutQuote,
  payoutSplit,
  savePayout,
  tradingNet,
} from '../src/prop.js'
import { calculatorPlan, payoutAccounts, payoutHistory, payoutWorkspace } from '../src/payouts.js'

const at = Date.UTC(2026, 1, 18, 17) / 1000,
  D = 86400
function evaluation(firm = 'topstep', size = 50) {
  return makeSession(
    'pair-1',
    at - 6 * D,
    firmRules({ firm, size, source: 'pair-1', at: at - 6 * D }),
    'Evaluation',
  )
}
function create(
  firm = 'topstep',
  size = 50,
  alternate = false,
  profits = [1000, 1000, 1000, 1000, 1000],
) {
  const parent = evaluation(firm, size)
  parent.account.status = 'Passed'
  const s = nextAttempt(parent, parent.at, 'activate', alternate ? 'consistency' : 'standard')
  s.at = at
  parent.account.nextAttempt = s.id
  profits.forEach((v, i) => {
    s.account.pnl[day(at) - profits.length + i + 1] = v
    s.account.balance += v
  })
  return { s, parent }
}
function display(items) {
  const workspace = payoutWorkspace({
    items,
    current: 0,
    root: { querySelector: () => null },
    icon: () => '',
    render: () => {},
  })
  return {
    page: workspace.content,
    action: (pay, value) => workspace.click({ dataset: { pay, value } }),
  }
}

test('All calculator plans agree with actual funded caps, splits and minimums', () => {
  for (const [firm, f] of Object.entries(firms)) {
    for (const size of f.sizes) {
      for (const alternate of firm === 'topstep' ? [false, true] : [false]) {
        const p = calculatorPlan(firm, size, alternate)
        const {
          s: { account: a },
        } = create(firm, size, alternate, Array(5).fill(4000))
        assert.equal(p.minimum, a.r.prop.minimum)
        assert.equal(p.split, a.r.prop.split)
        assert.equal(p.cap, a.r.prop.cap)
        assert.equal(p.buffer, eligibility(a, at).buffer)
        const gross = eligibility(a, at).maximum
        assert.equal(payoutQuote(a, at, gross).net, payoutSplit(gross, p.split).net)
      }
    }
  }
})
test('Round trader proceeds and assign the cent remainder to the firm', () => {
  assert.deepEqual(payoutSplit(725.35, 90), { net: 652.82, firm: 72.53 })
  assert.deepEqual(payoutSplit(0.01, 80), { net: 0.01, firm: 0 })
  for (const split of [80, 90])
    for (let n = 1; n < 10000; n += 7) {
      const x = payoutSplit(n / 100, split)
      assert.equal(Math.round((x.net + x.firm) * 100), n)
    }
})
test('Custom and Classic challenges stay unmodified in calculator mode', () => {
  for (const items of [
    [],
    [makeSession('pair-1', at)],
    [makeSession('pair-1', at, { classic: true })],
  ]) {
    const initial = structuredClone(items),
      ui = display(items)
    assert.match(ui.page(), /Payout calculator/)
    assert.doesNotMatch(ui.page(), /Review payout/)
    assert.match(ui.page(), /Choose a firm/)
    assert.doesNotMatch(ui.page(), /pay-gross/)
    ui.action('calculator')
    ui.action('size', '100')
    ui.action('firm', 'tpt')
    assert.match(ui.page(), /Choose Take Profit Trader plan/)
    assert.match(ui.page(), /\$800\.00/)
    assert.deepEqual(items, initial)
  }
})
test('The dashboard respects activation, privacy and deletion without counting both attempts', () => {
  const { s, parent } = create()
  const other = create('tpt').s
  savePayout(other, 1234.56, () => true)
  const db = { items: [parent, s, other], last: s.id }
  assert.deepEqual(payoutAccounts(db.items), [s, other])
  assert.equal(payoutHistory(payoutAccounts(db.items)).length, 1)
  other.hidePL = true
  s.name = '<b>trader</b>'
  const ui = display(db.items)
  assert.match(ui.page(), /&lt;b&gt;trader&lt;\/b&gt;/)
  ui.action('scope', 'all')
  assert.doesNotMatch(ui.page(), /987\.65|1,234\.56|<b>trader<\/b>/)
  assert.match(ui.page(), /•••• received/)
  ui.action('account', '1')
  assert.doesNotMatch(ui.page(), /pay-gross|Review payout|987\.65|1,234\.56/)
  assert.match(ui.page(), /Show P&amp;L/)
  assert.throws(() => savePayout(other, 500, () => true), /Show P&L/)
  trashSession(db, other.id)
  assert.equal(payoutHistory(payoutAccounts(db.items)).length, 0)
  restoreSession(db, other.id)
  assert.equal(payoutHistory(payoutAccounts(db.items)).length, 1)
})
test('Quote, cancellation, rejected write and invalid amounts leave the original tier and ledger intact', () => {
  const { s } = create()
  const before = structuredClone(s)
  const original = s.account,
    r = original.r
  let saves = 0
  for (const value of [0, 124.99, 750.001, 2000.01, NaN, Infinity])
    assert.throws(() => savePayout(s, value, () => ++saves))
  assert.equal(saves, 0)
  payoutQuote(original, s.at, 1000)
  assert.throws(() => savePayout(s, 1800, () => false), /save/)
  assert.throws(
    () =>
      savePayout(s, 1800, () => {
        throw Error('locked')
      }),
    /locked/,
  )
  assert.deepEqual(s, before)
  assert.equal(original, s.account)
  let written
  const entry = savePayout(s, 725.35, () => {
    written = structuredClone(s)
    return true
  })
  assert.equal(original, s.account)
  assert.equal(r, s.account.r)
  assert.equal(entry.net, 652.82)
  assert.equal(s.account.balance, 4274.65)
  assert.equal(tradingNet(s.account), 5000)
  assert.equal(costs(s.account, s.at).net, 454.82)
  assert.deepEqual(s, written)
  assert.throws(() => savePayout(s, 725.35, () => true), /One payout/)
  assert.equal(payoutHistory([s]).length, 1)
})
test('Settled progress, open orders and path-specific blockers use the same eligibility result', () => {
  const { s } = create('topstep', 50, true, [400, 300, 300])
  const ui = display([s])
  assert.match(ui.page(), /40\.00% \/ 40%/)
  assert.match(ui.page(), /Request payout/)
  ui.action('request', '0')
  assert.match(ui.page(), /Review payout/)
  s.account.pending = { qty: 1 }
  assert.match(ui.page(), /cancel working orders/)
  assert.doesNotMatch(ui.page(), /Review payout/)
  s.account.pending = null
  s.at = at + D - 1
  s.account.pnl[day(s.at)] = -200
  s.account.balance -= 200
  assert.match(ui.page(), /50\.00% \/ 40%/)
  assert.match(ui.page(), /Best day must be/)
  assert.doesNotMatch(ui.page(), /Review payout/)
  const t = create('tpt', 50, false, [2000]).s
  assert.match(display([t]).page(), /above the required buffer/)
})
test('History uses replay dates, keeps unknown costs distinct and survives a restart', () => {
  const earlier = create('lucid').s,
    later = create().s
  later.at += D
  savePayout(earlier, 1000, () => true)
  savePayout(later, 750, () => true)
  const items = JSON.parse(JSON.stringify([earlier, later]))
  const ui = display(items)
  assert.match(ui.page(), /Unknown/)
  assert.match(ui.page(), /\$900\.00 received/)
  ui.action('scope', 'all')
  assert.match(ui.page(), /\$1,575\.00 received/)
  assert.deepEqual(
    payoutHistory(items).map((x) => x.entry.net),
    [675, 900],
  )
})
test('Passed and failed evaluations show their respective transitions and never offer a withdrawal', () => {
  const a = evaluation()
  for (const [status, label] of [
    ['In progress', 'Evaluation progress'],
    ['Passed', 'Activate funding'],
    ['Failed', 'Reset evaluation'],
  ]) {
    a.account.status = status
    const html = display([a]).page()
    assert.ok(html.includes(label))
    assert.doesNotMatch(html, /Review payout/)
  }
})
