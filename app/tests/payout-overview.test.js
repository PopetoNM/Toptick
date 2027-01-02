import assert from 'node:assert/strict'
import test from 'node:test'
import { day } from '../src/engine.js'
import { makeSession } from '../src/session-store.js'
import {
  eligibility,
  firmRules,
  firms,
  nextAttempt,
  savePayout,
  planNames,
  planSizes,
  payoutTerms,
  payoutQuote,
} from '../src/prop.js'
import {
  payoutAccounts,
  payoutHistory,
  payoutWorkspace,
  calculatorPlan,
  firstPayoutProfit,
} from '../src/payouts.js'

const at = Date.UTC(2026, 1, 18, 17) / 1000
const D = 86400
const source = 'pair-1'
function account(firm, name, stage = 'funded', size = 50, plan) {
  const started = at - 14 * D
  const rules = firmRules({ firm, size, source, at: started, stage, plan })
  const item = makeSession(source, started, rules, name)
  item.at = at
  return item
}
function book(item, values) {
  values.forEach((v, i) => {
    item.account.pnl[day(item.at) - values.length + 1 + i] = v
    item.account.balance += v
  })
  return item
}
function ui(items, current = 0) {
  const actions = []
  const created = []
  const field = {
    value: '',
    get valueAsNumber() {
      return Number(this.value)
    },
    setAttribute() {},
    focus() {},
  }
  const preview = {},
    warning = {},
    review = {},
    slider = {}
  const inputs = {
    '#pay-gross': field,
    '#pay-preview': preview,
    '#pay-error': warning,
    '[data-pay=review]': review,
    '#pay-slider': slider,
  }
  const view = payoutWorkspace({
    items,
    current,
    icon: () => '',
    root: { querySelector: (key) => inputs[key] ?? null },
    create: (...args) => created.push(args),
    firmAction: (...args) => actions.push(args),
    render() {},
  })
  const click = (pay, value) => view.click({ dataset: { pay, value } })
  return { ...view, click, field, slider, preview, warning, review, actions, created }
}
const headline = (html) => html.match(/class="pay-total">.*?<strong>(.*?)<\/strong>/s)?.[1]

test('No firm opens onboarding, with calculator examples only on demand', () => {
  for (const items of [
    [],
    [makeSession(source, at)],
    [makeSession(source, at, { classic: true })],
  ]) {
    const before = structuredClone(items)
    const page = ui(items)
    assert.match(page.content(), /Choose a firm/)
    assert.doesNotMatch(page.content(), /\$|pay-gross|Total received|Review payout/)
    page.click('choose')
    page.click('calculator')
    assert.deepEqual(
      [...page.content().matchAll(/data-pay="firm" data-value="(\w+)"/g)].map((x) => x[1]),
      Object.keys(firms),
    )
    page.click('firm', 'tpt')
    page.click('size', '150')
    assert.match(page.content(), /\$800\.00/)
    page.click('start')
    assert.deepEqual(page.created, [['prop'], ['prop', { firm: 'tpt', size: 150 }]])
    page.click('back')
    assert.doesNotMatch(page.content(), /pay-gross/)
    assert.deepEqual(items, before)
  }
})

test('All saved receipts count once across attempts, duplicate sessions, equal timestamps and history pages', () => {
  const parent = account('topstep', 'Old evaluation', 'evaluation')
  parent.account.status = 'Passed'
  const first = nextAttempt(parent, parent.at, 'activate')
  parent.account.nextAttempt = first.id
  first.at += 5 * D
  book(first, [1000, 1000, 1000, 1000, 1000])
  savePayout(first, 725.35, () => true)
  const second = book(account('tpt', 'London <open>'), [8000])
  for (let i = 0; i < 8; i++) {
    savePayout(second, 100, () => true)
    second.at += D
  }
  const items = [parent, first, structuredClone(first), second, makeSession(source, at)]
  const before = structuredClone(items)
  const page = ui(items)
  assert.deepEqual(payoutAccounts(items), [first, second])
  assert.equal(payoutHistory(items).length, 9)
  const html = page.content()
  assert.equal(headline(html), '$1,292.82')
  assert.match(html, /London &lt;open&gt;/)
  assert.doesNotMatch(html, /Old evaluation|London <open>/)
  assert.match(html, /8 of 9 payouts/)
  page.click('more')
  assert.match(page.content(), /9 of 9 payouts/)
  assert.equal(headline(page.content()), '$1,292.82')
  page.click('account', '0')
  assert.match(page.content(), /1 of 1 payout · \$652\.82 received/)
  assert.equal(headline(page.content()), '$1,292.82')
  page.click('scope', 'all')
  assert.match(page.content(), /8 of 9 payouts · \$1,292\.82 received/)
  assert.deepEqual(items, before)
  items.splice(1, 2)
  assert.equal(headline(page.content()), '$640.00')
  assert.doesNotMatch(page.content(), /Old evaluation/)
})

test('Private receipts, balance, eligibility and shared totals stay out of markup and actions', () => {
  const hidden = book(account('tpt', 'Masked'), [6666])
  savePayout(hidden, 1234.56, () => true)
  hidden.at += D
  const duplicate = structuredClone(hidden)
  hidden.hidePL = true
  const visible = book(account('topstep', 'Shown'), [500, 500, 500, 500, 500])
  savePayout(visible, 750, () => true)
  const page = ui([duplicate, hidden, visible])
  assert.equal(headline(page.content()), '••••')
  assert.doesNotMatch(
    page.content(),
    /987\.65|1,234\.56|55,431\.44|1,662\.65|3,431\.44|pay-gross|data-pay="request"/,
  )
  assert.match(page.content(), /Show P&amp;L/)
  assert.match(page.content(), /\$675\.00/)
  for (const key of ['rules', 'request', 'review']) page.click(key, '0')
  assert.deepEqual(page.actions, [])
  assert.doesNotMatch(page.content(), /pay-gross/)
})

test('Only a valid reviewed request reaches firmAction. The receipt appears after approval', () => {
  const first = book(account('topstep', 'First'), [500, 500, 500, 500, 500])
  const second = book(account('tpt', 'Second'), [5000])
  const before = structuredClone([first, second])
  const page = ui([first, second], 1)
  assert.equal(headline(page.content()), '$0.00')
  page.click('request', '1')
  assert.match(page.content(), /Request payout for Second/)
  page.click('request', '0')
  assert.equal(page.content().match(/id="pay-gross"/g).length, 1)
  page.field.value = '1250.01'
  page.click('review', '0')
  assert.equal(page.review.disabled, true)
  assert.equal(page.warning.hidden, false)
  page.slider.value = '725.35'
  page.update(page.slider)
  assert.equal(page.review.disabled, false)
  assert.match(page.preview.innerHTML, /\$652\.82/)
  page.click('review', '1')
  assert.equal(page.actions.length, 0)
  page.click('review', '0')
  assert.equal(page.actions.length, 1)
  const [action, item, amount, approved] = page.actions[0]
  assert.equal(action, 'payout')
  assert.equal(item, first)
  assert.equal(amount, 725.35)
  assert.deepEqual([first, second], before)
  assert.equal(headline(page.content()), '$0.00')
  approved(savePayout(item, amount, () => true))
  assert.equal(headline(page.content()), '$652.82')
  assert.match(page.content(), /Simulated payout approved for First/)
  assert.equal(first.account.payouts.length, 1)
  first.hidePL = true
  assert.doesNotMatch(page.content(), /652\.82|725\.35|approved for First/)
})

test('A request can be canceled and revalidates visibility, orders and session membership', () => {
  const item = book(account('tpt', 'Private'), [4400])
  const items = [item]
  const page = ui(items)
  page.content()
  page.click('request', '0')
  page.click('request', '0')
  assert.doesNotMatch(page.content(), /pay-gross/)
  page.click('request', '0')
  page.field.value = '725.35'
  item.account.pending = { qty: 1 }
  page.click('review', '0')
  assert.match(page.warning.textContent, /cancel working orders/)
  delete item.account.pending
  item.hidePL = true
  page.click('review', '0')
  assert.doesNotMatch(page.content(), /pay-gross|725\.35/)
  item.hidePL = false
  items.pop()
  page.click('review', '0')
  assert.equal(page.actions.length, 0)
  assert.equal(item.account.payouts?.length ?? 0, 0)
})

test('Evaluation actions select the exact account and never offer a payout', () => {
  const a = book(account('topstep', 'Active', 'evaluation'), [900])
  const b = account('tpt', 'Passed', 'evaluation')
  b.account.status = 'Passed'
  const c = account('lucid', 'Failed', 'evaluation')
  c.account.status = 'Failed'
  const page = ui([makeSession(source, at), a, b, c], 3)
  assert.match(page.content(), /Earn \$2,100 more/)
  assert.match(page.content(), /Activate funding/)
  assert.match(page.content(), /Reset evaluation/)
  assert.doesNotMatch(page.content(), /data-pay="request"/)
  page.click('rules', '0')
  page.click('activate', '1')
  page.click('reset', '2')
  assert.deepEqual(page.actions, [
    ['ledger', a],
    ['activate', b],
    ['reset', c],
  ])
})

test('A saved multi-cycle contract supplies the current split, cap, days and progress goals', () => {
  const [id, f] = Object.entries(firms).find(([, f]) => f.plans?.length)
  const plan = f.plans[0]
  const item = account(id, 'Payout #2', 'funded', plan.size, plan.name)
  const a = item.account
  const p = a.r.prop
  // Synthetic saved contract. The first cycle values deliberately differ
  // from both the next cycle and the current catalog.
  Object.assign(p, { minimum: 200, split: 86, cap: 1800, fundedName: 'Old <plan>' })
  p.contract.payout = {
    minimum: 200,
    days: 4,
    win: 225,
    split: 86,
    splits: [86, 73],
    cap: 1800,
    caps: [1800, 1200],
    buffer: 450,
    gate: 810,
    fraction: 50,
    cycle: 775,
    consistencies: [0, 37],
    strict: true,
  }
  book(item, [500, 500, 500, 500])
  savePayout(item, 600, () => true)
  item.at += 4 * D
  book(item, [500, 500, 500, 500])
  const before = structuredClone(item)
  const page = ui([item])
  const html = page.content()
  assert.equal(headline(html), '$516.00')
  assert.match(html, /Old &lt;plan&gt;/)
  assert.match(html, /Days at \$225\+/)
  assert.match(html, /4 \/ 4/)
  assert.match(html, /\$3,400 \/ \$810/)
  assert.match(html, /\$2,000 \/ \$775/)
  assert.match(html, /25\.00% \/ &lt; 37%/)
  assert.match(html, /\$1,200 cap · 73% to you/)
  assert.doesNotMatch(html, /86%|\$1,800 cap|5 days/)
  page.click('request', '0')
  assert.match(page.content(), /max="1200"/)
  assert.match(page.content(), /\$876\.00/)
  page.field.value = '700'
  page.update(page.field)
  assert.match(page.preview.innerHTML, /\$511\.00/)
  assert.deepEqual(item, before)
})

test('Every catalog funded plan renders its own blocker and terms without mutating its saved rules', () => {
  for (const [firm, f] of Object.entries(firms)) {
    for (const plan of f.plans ?? f.extraPlans ?? []) {
      const item = account(firm, 'Practice', 'funded', plan.size, plan.name)
      const before = structuredClone(item)
      const q = eligibility(item.account, item.at)
      const html = ui([item]).content()
      assert.ok(html.includes(q.reason), firm + ' ' + plan.name)
      assert.ok(html.includes(q.terms.split + '% to you'))
      assert.doesNotMatch(html, /NaN|undefined|Infinity/)
      assert.deepEqual(item, before)
    }
  }
})

test('First-payout calculator follows every firm, plan, size, payout schedule and funded-only path', () => {
  const page = ui([])
  page.click('calculator')
  let checked = 0
  for (const [firm, f] of Object.entries(firms)) {
    page.click('firm', firm)
    for (const plan of planNames(firm)) {
      page.click('plan', plan)
      for (const size of planSizes(f, plan)) {
        page.click('size', String(size))
        const html = page.content()
        assert.doesNotMatch(html, /undefined|NaN|Infinity|\[object Object\]/)
        const item = account(firm, 'First', 'funded', size, plan)
        const p = calculatorPlan(firm, size, false, plan)
        const terms = payoutTerms(item.account)
        for (const key of [
          'minimum',
          'split',
          'cap',
          'buffer',
          'fraction',
          'cycle',
          'days',
          'firstRemaining',
        ])
          assert.equal(p[key], terms[key])
        assert.ok(firstPayoutProfit(p.minimum, p) >= p.minimum + p.buffer - 1e-8)
        assert.equal(html.includes('Start funded'), item.account.r.prop.contract?.eval === null)
        page.click('start')
        const [kind, preset] = page.created.pop()
        assert.equal(kind, 'prop')
        assert.equal(preset.firm, firm)
        assert.equal(preset.plan ?? f.program, plan)
        assert.equal(preset.size, size)
        checked++
      }
    }
  }
  assert.ok(checked >= 286)
})

test('First payout preview respects gross increments, split changes, profit gates and cycle limits', () => {
  const page = ui([])
  page.click('calculator')
  page.click('firm', 'daytraders')
  page.field.value = '501'
  assert.equal(page.update(page.field), false)
  assert.match(page.warning.textContent, /increments/)
  page.field.value = '550'
  assert.equal(page.update(page.field), true)
  page.click('firm', 'oneup')
  page.field.value = '12000'
  assert.ok(page.update(page.field))
  const s = book(account('oneup', 'Example'), [20000])
  assert.equal(payoutQuote(s.account, s.at, 12000).net, 11800)
  assert.match(page.preview.innerHTML, /11,800.00/)
  const plan = calculatorPlan('topstep', 50, false)
  assert.equal(firstPayoutProfit(125, plan), 250)
  assert.equal(firstPayoutProfit(750, { ...plan, gate: 5000 }), 5000)
  assert.equal(firstPayoutProfit(750, { ...plan, cycle: 3000 }), 3000)
  assert.equal(firstPayoutProfit(750, { ...plan, cycleMultiple: 0.25 }), 3000)
})
test('Expired evaluations show the replacement action when a reset is no longer allowed', () => {
  const item = account('blusky', 'Orbit', 'evaluation', 50, 'Orbit')
  item.account.status = 'Failed'
  item.at = item.account.r.prop.expiresAt
  assert.doesNotMatch(ui([item]).content(), /Reset evaluation/)
  assert.match(ui([item]).content(), /Choose a firm/)
})
