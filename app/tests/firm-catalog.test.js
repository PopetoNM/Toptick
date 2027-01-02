import test from 'node:test'
import assert from 'node:assert/strict'
import { account, day, skipFlat, evaluationCheck, processBar } from '../src/engine.js'
import { makeSession } from '../src/session-store.js'
import {
  firmRules,
  firms,
  restartRules,
  nextAttempt,
  eligibility,
  payoutQuote,
  costs,
  requestPayout,
  payoutTerms,
  payoutTotal,
} from '../src/prop.js'
const at = Date.UTC(2025, 0, 6, 9, 30) / 1000,
  D = 86400
const choose = (firm, plan, size, stage = 'funded', source = 'pair-1') =>
  firmRules({ firm, plan, size, stage, source, at })
const replay = (...args) => account(choose(...args))
function book(a, values, start = at) {
  values.forEach((v, i) => {
    a.balance += v
    a.pnl[day(start + i * D)] = v
  })
  return start + (values.length - 1) * D + 7.5 * 3600
}
test('Every published catalog plan supports offline funded practice, valid risk, saved rules, approved split and independent history', () => {
  assert.ok(Object.keys(firms).length >= 20)
  let count = 0
  for (const [firm, f] of Object.entries(firms)) {
    const ids = new Set()
    for (const plan of f.plans ?? f.extraPlans ?? []) {
      const id = plan.name + ' ' + plan.size
      assert.ok(!ids.has(id), firm + id)
      ids.add(id)
      const { name, size } = plan
      for (const source of ['NQ-1', 'ES-60', 'pair-lse-1', 'MNQ-60', 'MES-1']) {
        const mini = /^(NQ|ES)-/.test(source)
        if (mini && !plan.live.minis) {
          assert.throws(() => choose(firm, name, size, 'funded', source))
          continue
        }
        const direct = choose(firm, name, size, 'funded', source)
        const a = account(direct)
        assert.ok(Number.isFinite(a.floor) && a.balance > a.floor && a.r.max > 0, firm + id)
        assert.equal(
          a.r.max,
          (mini ? plan.live.scaling : plan.live.microScaling)?.[0]?.[1] ??
            (mini
              ? plan.live.minis
              : plan.live.scaling
                ? Math.min(plan.live.micros, plan.live.scaling[0][1] * 10)
                : plan.live.micros),
          firm + id,
        )
        assert.equal(a.r.mode, plan.live.mode)
        assert.equal(a.r.target, 0)
        assert.equal(a.r.prop.direct, true)
        assert.equal(eligibility(a, at).eligible, false)
        assert.equal(payoutTotal(a), 0)
        assert.equal(
          restartRules(a.r, source, at + D).prop.stage,
          plan.eval ? 'evaluation' : 'funded',
        )
        if (plan.eval) {
          const s = makeSession(source, at, choose(firm, name, size, 'evaluation', source))
          assert.equal(s.account.r.target, plan.eval.target)
          assert.equal(s.account.r.mode, plan.eval.mode)
          assert.throws(() => nextAttempt(s, at, 'activate'))
          s.account.status = 'Passed'
          const next = nextAttempt(s, at, 'activate')
          assert.equal(next.account.r.prop.direct, false)
          assert.equal(next.account.balance, a.balance)
          assert.equal(next.account.r.max, a.r.max)
          assert.deepEqual(payoutTerms(next.account), payoutTerms(a))
          assert.equal(next.previousAttempt, s.id)
        } else assert.throws(() => choose(firm, name, size, 'evaluation', source))
      }
      const funded = replay(firm, name, size)
      const t = book(funded, Array(30).fill(1000))
      const q = eligibility(funded, t)
      assert.ok(q.eligible, firm + ' ' + id + ' ' + q.reason)
      const receipt = requestPayout(funded, t, q.maximum)
      assert.equal(receipt.net, payoutTotal(funded))
      assert.equal(eligibility(funded, t).eligible, false)
      const restored = JSON.parse(JSON.stringify(funded))
      assert.deepEqual(eligibility(restored, t + D), eligibility(funded, t + D))
      assert.notEqual(funded.r.prop.contract, plan)
      count++
    }
  }
  assert.ok(count >= 250, count)
})
test('Starting funded is separate from making purchases or passing, and new TPT paths carry their correct trail', () => {
  const top = replay('topstep', 'Trading Combine', 50)
  assert.equal(top.balance, 0)
  assert.equal(top.floor, -2000)
  assert.equal(costs(top, at).total, 149)
  for (const [plan, mode, monthly] of [
    ['Classic Test', 'EOD', 170],
    ['Intraday Test', 'Intraday', 150],
    ['EOD Test', 'EOD', 209],
  ]) {
    const s = makeSession('pair-1', at, choose('tpt', plan, 50, 'evaluation'))
    assert.equal(s.account.r.mode, mode)
    assert.equal(costs(s.account, at).total, monthly)
    s.account.status = 'Passed'
    const funded = nextAttempt(s, at, 'activate').account
    assert.equal(funded.r.mode, plan === 'EOD Test' ? 'EOD' : 'Intraday')
    assert.equal(funded.r.prop.profitStop, plan === 'EOD Test' ? 5000 : 10000)
  }
})
test('A renewed evaluation cannot extend Orbit or Bulenox access', () => {
  for (const [id, name] of [
    ['blusky', 'Orbit'],
    ['bulenox', 'Qualification · EOD'],
  ]) {
    const s = makeSession('pair-1', at, choose(id, name, 50, 'evaluation'))
    s.account.status = 'Failed'
    assert.equal(nextAttempt(s, at + 7 * D, 'reset').account.r.prop.expiresAt, at + 30 * D)
    assert.throws(() => nextAttempt(s, at + 31 * D, 'reset'), /period ended/)
  }
})
test('Tradeify and Lucid limits use settled highs and do not shrink after a losing day', () => {
  for (const [firm, plan, expected] of [
    ['tradeify', 'Growth Gauntlet', 2000],
    ['lucid', 'LucidDirect', 1800],
    ['tradingpit', 'Futures Instant', 1800],
  ]) {
    const a = replay(firm, plan, 50)
    a.balance += 3000
    skipFlat(a, at, at + D)
    assert.equal(a.r.daily, expected)
    a.balance -= 200
    skipFlat(a, at + D, at + 2 * D)
    assert.equal(a.r.daily, expected)
  }
  const daily = replay('lucid', 'LucidDirect', 50)
  daily.pnl[day(at)] = -1200
  daily.balance -= 1200
  processBar(daily, { time: at, open: 15100, high: 15100, low: 15100, close: 15100, symbol: 'MNQ' })
  assert.ok(daily.dailyLock)
})
test('OneUp checks next three, pays the first 10K in full and checks net minimum across the split', () => {
  const a = replay('oneup', 'Evaluation', 50, 'evaluation')
  a.pnl = { 1: 1000, 2: 400, 3: 300, 4: 99.99, 5: 50 }
  assert.ok(evaluationCheck(a))
  a.pnl[4] = 100
  assert.equal(evaluationCheck(a), '')
  const b = replay('oneup', 'Evaluation', 50)
  const t = book(b, [18000])
  assert.equal(requestPayout(b, t, 9500).net, 9500)
  assert.equal(payoutQuote(b, t + D, 1500).net, 1400)
  const q = eligibility(b, t + D)
  assert.throws(() => payoutQuote(b, t + D, q.terms.minimum - 0.01))
  assert.equal(payoutQuote(b, t + D, q.terms.minimum).net, 1000)
})
test('Tradeify Lightning changes cycle goals, consistency and caps without reusing settled profit', () => {
  const a = replay('tradeify', 'Lightning', 50)
  const t = book(a, Array(8).fill(1000))
  assert.equal(eligibility(a, t).terms.consistency, 20)
  requestPayout(a, t, 1000)
  const q = eligibility(a, t + D)
  assert.equal(q.terms.consistency, 25)
  assert.equal(q.profit, 0)
  assert.ok(!q.eligible)
})
test('BluSky cap releases only after the rolling seven-day window', () => {
  const a = replay('blusky', 'Orbit', 50)
  const t = book(a, Array(20).fill(1000))
  const cap = eligibility(a, t).terms.cap
  requestPayout(a, t, cap)
  book(a, Array(7).fill(800), t + D)
  assert.equal(eligibility(a, t + 6 * D).maximum, 0)
  assert.equal(eligibility(a, t + 7 * D).maximum, cap)
})

test('Request-day exclusion, $50 increments and reset policy are enforced for DayTraders', () => {
  const a = replay('daytraders', 'EOD', 50)
  const t = book(a, Array(8).fill(600))
  assert.equal(eligibility(a, t).count, 7)
  assert.throws(() => payoutQuote(a, t, 500))
  assert.equal(eligibility(a, t + D).count, 8)
  assert.throws(() => payoutQuote(a, t + D, 501), /increments/)
  assert.equal(requestPayout(a, t + D, 550).net, 550)
  const s = makeSession('pair-1', at, choose('daytraders', 'EOD', 50, 'evaluation'))
  s.account.status = 'Failed'
  assert.throws(() => nextAttempt(s, at, 'reset'), /new plan/)
})
test('Day-based cycle rules do not accept undersized days or replay unfinished profits', () => {
  const etf = replay('etf', '1 Step', 50)
  const t = book(etf, [2000, ...Array(7).fill(300)])
  assert.equal(eligibility(etf, t).count, 1)
  const later = book(etf, Array(7).fill(650), t + D)
  requestPayout(etf, later, 500)
  assert.equal(payoutTerms(etf).days, 10)
  assert.equal(eligibility(etf, later + D).count, 0)
})
