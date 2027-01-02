import assert from 'node:assert/strict'
import test from 'node:test'
import {
  account,
  atCutoff,
  day,
  executeMarket,
  metrics,
  orderBlock,
  orderCapacity,
  processBar,
  skipFlat,
  submitEntry,
  syncSize,
} from '../src/engine.js'

const morning = Date.UTC(2026, 11, 14, 10) / 1000
const reopen = morning + 8 * 3600
const D = 86400
const buy = { symbol: 'MNQ', dir: 1, qty: 1, sl: 0, tp: 0 }
const sell = { ...buy, dir: -1 }
const limit = { ...buy, limit: 19999 }
const bar = (time, open, high = open, low = open, close = open) => ({
  symbol: 'MNQ',
  time,
  open,
  high,
  low,
  close,
})

// Saved stage rules only. No catalog, UI, machine clock or market data.
function make(prop = {}, rules = {}) {
  const funded = prop.stage === 'funded'
  return account({
    cash: 50000,
    fee: 0,
    loss: 1000,
    lock: 0,
    max: 3,
    target: funded ? 0 : 1000,
    days: funded ? 0 : 2,
    consistency: 0,
    prop: { firm: 'synthetic', stage: 'evaluation', cutoff: 1010, ...prop },
    ...rules,
  })
}
function roundTrip(a, t, gross) {
  executeMarket(a, buy, 20000, t)
  executeMarket(a, sell, 20000 + gross / 2, t + 1)
}

test('daily loss can fail either stage above starting cash, while the default resets at 18:00', () => {
  for (const stage of ['evaluation', 'funded']) {
    for (const dailyAction of [undefined, 'fail']) {
      const a = make({ stage, dailyAction }, { daily: 100 })
      roundTrip(a, morning, 200)
      executeMarket(a, sell, 20000, reopen)
      processBar(a, bar(reopen + 1, 20000, 20100))
      assert.equal(a.trades.at(-1).exit, 20050)
      assert.equal(a.balance, 50100)
      assert.equal(a.open, null)
      if (dailyAction === 'fail') {
        assert.equal(a.status, 'Failed')
        assert.equal(a.reason, 'Daily loss limit')
        assert.throws(() => executeMarket(a, buy, 20000, reopen + D), /ended/)
      } else {
        assert.equal(a.status, 'In progress')
        assert.match(orderBlock(a, morning + D), /Daily loss/)
        assert.equal(orderBlock(a, reopen + D), '')
      }
    }
  }
})

test('fees can fail a reversal and a simultaneous drawdown takes priority', () => {
  for (const loss of [1000, 1.22]) {
    const a = make({ dailyAction: 'fail' }, { fee: 0.61, daily: 1.22, loss })
    executeMarket(a, buy, 20000, morning)
    const result = executeMarket(a, { ...sell, qty: 2 }, 20000, morning)
    assert.equal(result.opened, 0)
    assert.equal(a.status, 'Failed')
    assert.equal(a.reason, loss === 1000 ? 'Daily loss limit' : 'Drawdown limit')
  }
})

const dailyScaling = [
  [0, 500],
  [3000, 1000],
]

test('daily limits use the best closing balance, never an intraday peak or a later loss', () => {
  for (const mode of ['EOD', 'Intraday', 'Static']) {
    const a = make({ stage: 'funded', dailyScaling }, { mode, fee: 0.5 })
    assert.equal(a.r.daily, 500)
    executeMarket(a, buy, 20000, morning)
    processBar(a, bar(morning + 1, 21600))
    executeMarket(a, sell, 21500, morning + 2)
    assert.equal(a.balance, 52999)
    skipFlat(a, morning + 2, reopen)
    assert.equal(a.r.daily, 500)
    roundTrip(a, reopen, 2)
    assert.equal(a.balance, 53000)
    assert.equal(a.r.daily, 500)
    processBar(a, bar(morning + D, 20000), true)
    assert.equal(a.r.daily, 1000)
    const saved = JSON.parse(JSON.stringify(a))
    roundTrip(saved, reopen + D, -599)
    assert.equal(saved.balance, 52400)
    assert.equal(orderBlock(saved, reopen + D + 1), '')
    skipFlat(saved, reopen + D + 1, reopen + 2 * D)
    assert.equal(saved.r.daily, 1000)
    executeMarket(saved, buy, 20000, reopen + 2 * D)
    processBar(saved, bar(reopen + 2 * D + 1, 20000, 20000, 19000))
    assert.equal(saved.trades.at(-1).exit, 19500.25)
    assert.match(orderBlock(saved), /Daily loss/)
    assert.equal(saved.status, 'In progress')
  }
})

test('cutoff, sparse replay, flat skips and the first accepted ticket settle daily tiers alike', () => {
  const a = make({ stage: 'funded', dailyScaling }, { daily: 500 })
  roundTrip(a, morning, 3000)
  assert.throws(() => executeMarket(a, { ...buy, qty: 4 }, 20000, reopen), /Maximum/)
  assert.equal(a.r.daily, 500)
  for (const settle of [
    (s) => processBar(s, bar(morning + 410 * 60, 20000)),
    (s) => processBar(s, bar(reopen, 20000)),
    (s) => skipFlat(s, morning + 1, reopen),
    (s) => executeMarket(s, buy, 20000, reopen),
  ]) {
    const saved = structuredClone(a)
    settle(saved)
    assert.equal(saved.r.daily, 1000)
  }
})

test('daily profit stops include prior trades and survive exit fees in either stage', () => {
  for (const stage of ['evaluation', 'funded']) {
    const a = make({ stage, profitStop: 100, dailyAction: 'fail' }, { fee: 0.5 })
    roundTrip(a, morning, 51)
    executeMarket(a, sell, 20000, morning + 2)
    processBar(a, bar(morning + 3, 20000, 20000, 19900))
    assert.equal(a.trades.at(-1).exit, 19974.75)
    assert.equal(a.pnl[day(morning)], 99.5)
    assert.equal(a.status, 'In progress')
    assert.match(orderBlock(a, morning + 4), /Daily profit stop/)
    assert.equal(orderBlock(a, reopen), '')
  }
})

test('a profit stop can finish an evaluation only after enough actual trading days', () => {
  const a = make({ profitStop: 500 }, { days: 2, target: 500 })
  roundTrip(a, morning, 500)
  skipFlat(a, morning + 1, morning + 3 * D)
  assert.equal(metrics(a, 0).days, 1)
  assert.equal(a.status, 'In progress')
  roundTrip(a, morning + 3 * D, 500)
  assert.equal(a.status, 'Passed')
})

test('strict consistency requires one more cent at the exact percentage boundary', () => {
  for (const strictConsistency of [true, false]) {
    const a = make({ strictConsistency }, { consistency: 50 })
    roundTrip(a, morning, 500)
    roundTrip(a, reopen, 500)
    assert.equal(metrics(a, 0).needed, strictConsistency ? 1000.01 : 1000)
    if (strictConsistency) {
      assert.equal(a.status, 'In progress')
      roundTrip(a, reopen + D, 0.5)
    }
    assert.equal(a.status, 'Passed')
  }
})

test('expiry blocks tickets, cancels working orders and fails flat replay at the deadline', () => {
  const expiresAt = morning + 60
  for (const stage of ['evaluation', 'funded']) {
    const a = make({ stage, expiresAt })
    assert.equal(orderBlock(a, expiresAt - 1), '')
    assert.match(orderBlock(a, expiresAt), /expired/i)
    assert.throws(() => executeMarket(a, buy, 20000, expiresAt), /expired/i)
    assert.throws(() => submitEntry(a, limit, 20000, expiresAt + 1), /expired/i)
    assert.equal(a.lastBarTime, undefined)
    // Paired replay checks this predicate when the traded leg has no print.
    assert.equal(atCutoff(a, expiresAt), true)
    const flat = structuredClone(a)
    skipFlat(flat, morning, expiresAt)
    assert.equal(flat.status, 'Failed')
    assert.match(flat.reason, /expired/i)
    assert.deepEqual(flat.pnl, {})
    submitEntry(a, limit, 20000, morning)
    processBar(a, bar(expiresAt, 19900))
    assert.equal(a.pending, null)
    assert.equal(a.status, 'Failed')
    assert.deepEqual(a.trades, [])
    assert.deepEqual(a.pnl, {})
  }
})

test('expiry precedes a target or a passing exit and uses only the opening print at that second', () => {
  const expiresAt = morning + 60
  const a = make({ expiresAt }, { days: 1, target: 10, fee: 0.5 })
  executeMarket(a, { ...buy, tp: 20 }, 20000, morning)
  processBar(a, bar(expiresAt, 20010, 21000, 19000, 20500))
  assert.equal(a.open, null)
  assert.equal(a.status, 'Failed')
  assert.match(a.reason, /expired/i)
  assert.equal(a.trades[0].end, expiresAt)
  assert.equal(a.trades[0].net, 19)
  assert.equal(a.trades[0].exit, 20010)
})

test('a sparse expiry settles at the last known quote, never a later bar or a new trading day', () => {
  for (const t of [morning + 300, reopen + 2 * D]) {
    const a = make({ expiresAt: morning + 60 }, { fee: 0.5, days: 1, target: 10 })
    executeMarket(a, buy, 20000, morning)
    processBar(a, bar(morning + 1, 20000, 20010, 20000, 20010))
    const saved = JSON.parse(JSON.stringify(a))
    processBar(saved, bar(t, 23000))
    assert.equal(saved.status, 'Failed')
    assert.match(saved.reason, /expired/i)
    assert.equal(saved.open, null)
    assert.equal(saved.trades[0].end, morning + 1)
    assert.equal(saved.trades[0].exit, 20010)
    assert.deepEqual(saved.pnl, { [day(morning)]: 19 })
    const flat = make({ expiresAt: morning + 60 })
    processBar(flat, bar(t, 20000))
    assert.equal(flat.status, 'Failed')
    assert.deepEqual(flat.pnl, {})
  }
})

test('disabled deadlines leave accounts alone and expiry never rewrites a completed attempt', () => {
  for (const expiresAt of [null, 0, -1, undefined]) {
    const a = make({ expiresAt })
    skipFlat(a, morning, morning + 3 * D)
    assert.equal(a.status, 'In progress')
  }
  const done = make({ expiresAt: morning + 2 }, { days: 1, target: 10 })
  roundTrip(done, morning, 10)
  assert.equal(done.status, 'Passed')
  const snapshot = structuredClone(done)
  processBar(done, bar(reopen, 19000))
  assert.deepEqual(done, snapshot)
})

test('uncapped trailing keeps rising above the lock and stays fixed on a retracement', () => {
  for (const mode of ['EOD', 'Intraday', 'Static']) {
    for (const uncappedTrail of [true, false]) {
      const a = make({ stage: 'funded', uncappedTrail }, { mode, lock: 100 })
      executeMarket(a, buy, 20000, morning)
      processBar(a, bar(morning + 1, 21000))
      const floor = uncappedTrail ? 51000 : 50100
      assert.equal(a.floor, mode === 'Intraday' ? floor : 49000)
      processBar(a, bar(morning + 2, 21000), true)
      assert.equal(a.floor, mode === 'Static' ? 49000 : floor)
      assert.equal(a.status, 'In progress')
      roundTrip(a, reopen, -100)
      skipFlat(a, reopen + 1, reopen + D)
      assert.equal(a.floor, mode === 'Static' ? 49000 : floor)
      if (mode !== 'Static' && uncappedTrail) {
        executeMarket(a, buy, 20000, reopen + D)
        processBar(a, bar(reopen + D + 1, 20000, 20000, 19000))
        assert.equal(a.balance, floor)
        assert.equal(a.reason, 'Drawdown limit')
      }
    }
  }
})

test('a direct funded stage enforces its tier and absolute cap on adds, reversals and pending fills', () => {
  const scaling = [
    [0, 1],
    [100, 5],
  ]
  const a = make({ stage: 'funded', scaling })
  assert.equal(a.r.max, 1)
  roundTrip(a, morning, 100)
  assert.equal(a.status, 'In progress')
  assert.equal(a.r.max, 1)
  assert.throws(() => submitEntry(a, { ...limit, qty: 4 }, 20000, reopen), /Maximum.*3/)
  executeMarket(a, { ...buy, qty: 3 }, 20000, reopen)
  assert.equal(a.r.max, 3)
  assert.equal(orderCapacity(a, 'MNQ', 1), 0)
  assert.throws(() => executeMarket(a, buy, 20000, reopen), /Maximum/)
  assert.throws(() => executeMarket(a, { ...sell, qty: 7 }, 20000, reopen), /Maximum/)
  executeMarket(a, { ...sell, qty: 6 }, 20000, reopen)
  assert.equal(a.open.qty, 3)
  assert.equal(a.open.dir, -1)
  executeMarket(a, { ...buy, qty: 3 }, 20001, reopen)
  skipFlat(a, reopen, reopen + D)
  assert.equal(a.r.max, 1)
  a.pending = { ...limit, qty: 2 }
  processBar(a, bar(reopen + D + 1, 19999))
  assert.equal(a.pending, null)
  assert.equal(a.open, null)
  assert.equal(scaling[1][1], 5)
})

test('only cumulative position tiers add gross withdrawals back to trading profit', () => {
  const scaling = [
    [0, 1],
    [100, 2],
    [200, 3],
  ]
  for (const cumulativeScaling of [true, false]) {
    const a = make({ stage: 'funded', scaling, cumulativeScaling })
    roundTrip(a, morning, 200)
    skipFlat(a, morning + 1, reopen)
    assert.equal(a.r.max, 3)
    a.withdrawn = 150
    a.balance -= 150
    syncSize(a)
    assert.equal(a.r.max, cumulativeScaling ? 3 : 1)
    const saved = JSON.parse(JSON.stringify(a))
    roundTrip(saved, reopen, -0.5)
    assert.equal(metrics(saved, 0).net, 199.5)
    assert.throws(
      () => executeMarket(saved, { ...buy, qty: 3 }, 20000, reopen + D),
      cumulativeScaling ? /Maximum.*2/ : /Maximum.*1/,
    )
    skipFlat(saved, reopen + 1, reopen + D)
    assert.equal(saved.r.max, cumulativeScaling ? 2 : 1)
  }
})
