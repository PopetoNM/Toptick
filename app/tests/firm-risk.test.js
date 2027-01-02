import assert from 'node:assert/strict'
import test from 'node:test'
import {
  account,
  amend,
  atCutoff,
  day,
  executeMarket,
  funded,
  metrics,
  orderBlock,
  place,
  processBar,
  profitGoal,
  settledDay,
  skipFlat,
  submitEntry,
  syncSize,
} from '../src/engine.js'

const start = Date.parse('2026-12-14T00:00:00Z') / 1000
const morning = start + 10 * 3600
const reopen = start + 18 * 3600
const next = 86400
const buy = { symbol: 'MNQ', dir: 1, qty: 1, sl: 0, tp: 0 }
const sell = { ...buy, dir: -1 }
const limit = { ...buy, limit: 19999 }
const stop = { ...buy, stopEntry: 20001 }
const bar = (time, open, high = open, low = open, close = open) => ({
  symbol: 'MNQ',
  time,
  open,
  high,
  low,
  close,
})

// Independently exercise the saved rules contract without the session UI.
function make(firm, stage = 'funded', overrides = {}) {
  const top = firm === 'topstep',
    tpt = firm === 'tpt',
    funded = stage === 'funded'
  return account({
    cash: funded && top ? 0 : 50000,
    symbol: 'MNQ',
    loss: 2000,
    lock: firm === 'lucid' ? 100 : 0,
    fee: 0,
    target: funded ? 0 : 3000,
    days: funded ? 0 : top ? 2 : 3,
    consistency: funded ? 0 : top ? 55 : tpt ? 50 : 40,
    daily: tpt ? 1000 : 0,
    max: tpt ? 60 : top ? 50 : 40,
    prop: {
      firm,
      stage,
      cutoff: top ? 970 : tpt ? 1015 : 1005,
      scaling:
        !funded || tpt
          ? []
          : top
            ? [
                [0, 20],
                [1500, 30],
                [2000.01, 50],
              ]
            : [
                [0, 20],
                [1000, 30],
                [2000, 40],
              ],
      strictConsistency: tpt,
      profitStop: funded && tpt ? 5000 : 0,
    },
    ...overrides,
  })
}
function roundTrip(a, t, gross) {
  executeMarket(a, buy, 20000, t)
  executeMarket(a, sell, 20000 + gross / 2, t + 1)
}
function blocked(a, t, reason) {
  const snapshot = structuredClone(a)
  assert.match(orderBlock(a, t), reason)
  assert.throws(() => executeMarket(a, buy, 20000, t), reason)
  for (const o of [limit, stop, { ...buy, limit: 20001 }]) {
    assert.throws(() => submitEntry(a, o, 20000, t), reason)
  }
  assert.deepEqual(a, snapshot)
}

for (const [firm, minute] of [
  ['topstep', 970],
  ['lucid', 1005],
  ['tpt', 1015],
]) {
  test(firm + ' flattens at cutoff open, ignores later wicks and settles only closed days', () => {
    const a = make(firm, 'funded', { fee: 0.5 })
    assert.equal(funded(a), true)
    const t = start + minute * 60
    const lock = firm === 'topstep' ? start + 17 * 3600 : t
    assert.equal(atCutoff(a, t - 1), false)
    assert.equal(atCutoff(a, t), true)
    assert.equal(orderBlock(a, t - 1), '')
    executeMarket(a, { ...buy, sl: 2, tp: 8 }, 20000, t - 1)
    processBar(a, bar(t, 20005, 25000, 15000, 22000))
    assert.equal(a.open, null)
    assert.equal(a.trades[0].exit, 20005)
    assert.equal(a.trades[0].end, t)
    assert.equal(a.trades[0].net, 9)
    assert.equal(a.floor, a.r.cash - 1991)
    assert.equal(a.status, 'In progress')
    blocked(a, t, /cutoff/)
    assert.throws(() => place(a, limit), /cutoff/)
    assert.equal(settledDay(a, lock - 1), day(t) - 1)
    assert.equal(settledDay(a, lock), day(t))
    assert.equal(settledDay(a, reopen), day(t))
    assert.equal(orderBlock(a, reopen), '')
    assert.equal(atCutoff(a, reopen), false)
    submitEntry(a, limit, 20000, reopen)
    processBar(a, bar(reopen, 19999))
    assert.equal(a.open, null)
    processBar(a, bar(reopen + 1, 19999))
    assert.equal(a.open.start, reopen + 1)
  })

  test(firm + ' cancels unfilled orders before cutoff and never revives them', () => {
    for (const o of [limit, stop]) {
      const a = make(firm)
      submitEntry(a, o, 20000, morning)
      processBar(a, bar(start + minute * 60, 20000, 20002, 19998))
      processBar(a, bar(reopen, 20000, 20002, 19998))
      assert.equal(a.pending, null)
      assert.equal(a.open, null)
      assert.deepEqual(a.pnl, {})
      assert.equal(a.status, 'In progress')
    }
  })
}

test('a missing close uses the last matching print and books no next-session price or fee', () => {
  const a = make('lucid', 'funded', { fee: 0.5 })
  executeMarket(a, buy, 20000, morning)
  processBar(a, bar(morning + 10, 20000, 20501, 20000, 20501))
  processBar(a, { ...bar(morning + 20, 1), symbol: 'MES' })
  const saved = JSON.parse(JSON.stringify(a))
  processBar(saved, bar(reopen, 1))
  assert.equal(saved.trades[0].exit, 20501)
  assert.equal(saved.trades[0].end, morning + 10)
  assert.deepEqual(saved.pnl, { [day(morning)]: 1001 })
  assert.equal(saved.r.max, 30)
  const resting = make('topstep')
  submitEntry(resting, limit, 20000, morning)
  processBar(resting, bar(reopen, 19998))
  assert.equal(resting.pending, null)
  assert.equal(resting.open, null)
})

test('Topstep DLL counts fees, survives reload and midnight, then unlocks at 18:00', () => {
  for (const stage of ['evaluation', 'funded']) {
    const a = make('topstep', stage, { daily: 1000, fee: 0.61 })
    executeMarket(a, buy, 20000, reopen - next)
    processBar(a, bar(reopen - next + 1, 19500.5))
    assert.ok(a.open)
    processBar(a, bar(reopen - next + 2, 19500.5, 20010, 19000, 20000))
    assert.equal(a.trades[0].exit, 19500.25)
    assert.equal(a.trades[0].net, -1000.72)
    assert.equal(a.status, 'In progress')
    const saved = JSON.parse(JSON.stringify(a))
    blocked(saved, morning, /Daily loss/)
    assert.throws(() => place(saved, limit), /Daily loss/)
    saved.pending = limit
    processBar(saved, bar(morning, 19999))
    assert.equal(saved.pending, null)
    assert.equal(saved.open, null)
    assert.equal(saved.trades.length, 1)
    executeMarket(saved, buy, 20000, reopen)
    assert.equal(saved.open.start, reopen)
    assert.equal(saved.pnl[day(reopen)], -0.61)
  }
})

test('a closing commission alone can lock a reversal, or turn a DLL into a hard breach', () => {
  for (const loss of [2000, 1.22]) {
    const a = make('topstep', 'funded', { daily: 1.22, fee: 0.61, loss })
    executeMarket(a, buy, 20000, morning)
    const fill = executeMarket(a, { ...sell, qty: 2 }, 20000, morning)
    assert.equal(fill.opened, 0)
    assert.equal(a.open, null)
    assert.equal(a.balance, -1.22)
    assert.equal(a.trades.length, 1)
    if (loss === 2000) blocked(a, morning, /Daily loss/)
    else assert.equal(a.reason, 'Drawdown limit')
  }
})

test('hard floor wins over DLL when the open gaps through both limits and a stop', () => {
  for (const firm of ['topstep', 'tpt', 'lucid']) {
    const a = make(firm, 'funded', { daily: 1000 })
    executeMarket(a, { ...sell, sl: 1 }, 20000, morning)
    processBar(a, bar(morning + 1, 21000, 21000, 19900, 20000))
    assert.equal(a.trades[0].exit, 21000)
    assert.equal(a.status, 'Failed')
    assert.equal(a.reason, 'Drawdown limit')
  }
})

test('TPT EOD DLL is soft at the starting balance, hard below it in Test and PRO', () => {
  for (const stage of ['evaluation', 'funded']) {
    for (const fee of [0, 0.75]) {
      const a = make('tpt', stage, { fee })
      roundTrip(a, morning, 1000 + fee * 2)
      skipFlat(a, morning + 1, reopen)
      executeMarket(a, sell, 20000, reopen)
      processBar(a, bar(reopen + 1, 20000, 21000))
      assert.equal(a.balance, fee ? 49999 : 50000)
      assert.equal(a.status, fee ? 'Failed' : 'In progress')
      if (fee) assert.equal(a.reason, 'Daily loss limit')
      else {
        blocked(a, reopen + 2, /Daily loss/)
        assert.equal(orderBlock(a, reopen + next), '')
      }
    }
  }
})

test('TPT PRO first profitable tick uses prior trades, open P&L and booked fees on both sides', () => {
  for (const order of [buy, sell]) {
    const a = make('tpt', 'funded', { fee: 0.75 })
    roundTrip(a, morning, 1501.5)
    executeMarket(a, { ...order, qty: 2, tp: 1000 }, 20000, morning + 2)
    processBar(a, bar(morning + 3, 20000 + order.dir * 875.25))
    assert.ok(a.open)
    processBar(
      a,
      order.dir > 0 ? bar(morning + 4, 20000, 21500) : bar(morning + 4, 20000, 20000, 18500),
    )
    assert.equal(a.trades[1].exit, 20000 + order.dir * 875.5)
    assert.equal(a.pnl[day(morning)], 4999)
    assert.equal(a.open, null)
    blocked(a, morning + 4, /Daily profit stop/)
    assert.equal(orderBlock(a, reopen), '')
  }
})

test('TPT PRO resolves an ambiguous intrabar move against the position first', () => {
  const a = make('tpt')
  executeMarket(a, buy, 20000, morning)
  processBar(a, bar(morning + 1, 20000, 23000, 19000))
  assert.equal(a.trades[0].exit, 19500)
  assert.equal(a.reason, 'Daily loss limit')
})

test('profit stop honors earlier brackets, gap fills and post-entry wicks, and never limits Test', () => {
  const a = make('tpt')
  executeMarket(a, { ...buy, tp: 100 }, 20000, morning)
  processBar(a, bar(morning + 1, 20000, 23500))
  assert.equal(a.trades[0].exit, 20100)
  submitEntry(a, limit, 20000, morning + 2)
  processBar(a, bar(morning + 3, 20000, 23000, 19999, 20000))
  assert.ok(a.open)
  processBar(a, bar(morning + 4, 22500, 22500, 19000))
  assert.equal(a.trades[1].exit, 22500)
  assert.equal(a.balance, 55202)
  blocked(a, morning + 4, /Daily profit stop/)
  const ev = make('tpt', 'evaluation')
  executeMarket(ev, buy, 20000, morning)
  processBar(ev, bar(morning + 1, 23000))
  assert.ok(ev.open)
})

test('TPT PRO cannot reverse at the profit stop even if the exit fee leaves less than $5,000', () => {
  const a = make('tpt', 'funded', { fee: 0.75 })
  executeMarket(a, buy, 20000, morning)
  const fill = executeMarket(a, { ...sell, qty: 2 }, 22500.5, morning + 1)
  assert.equal(fill.opened, 0)
  assert.equal(a.open, null)
  assert.equal(a.balance, 54999.5)
  blocked(a, morning + 1, /Daily profit stop/)
})

test('LucidFlex scales only at EOD, scales down after a loss and never loosens the floor', () => {
  const a = make('lucid')
  assert.equal(a.r.max, 20)
  roundTrip(a, morning, 2000)
  assert.equal(a.r.max, 20)
  assert.throws(() => executeMarket(a, { ...buy, qty: 21 }, 20000, morning + 1), /Maximum/)
  const skipped = structuredClone(a)
  processBar(a, bar(start + 1005 * 60, 21000))
  skipFlat(skipped, morning + 1, start + 1005 * 60)
  assert.deepEqual(skipped, a)
  assert.equal(a.r.max, 40)
  assert.equal(a.floor, 50000)
  roundTrip(a, reopen, -1000.5)
  assert.equal(a.r.max, 40)
  processBar(a, bar(morning + next, 20000), true)
  assert.equal(a.r.max, 20)
  assert.equal(a.floor, 50000)
  assert.equal(a.status, 'In progress')
  assert.equal(metrics(a, 0).days, 2)
})

test('gross payouts adjust retained balance and scaling, never trade P&L or the locked floor', () => {
  for (const firm of ['topstep', 'lucid']) {
    const a = make(firm)
    roundTrip(a, morning, 1500)
    skipFlat(a, morning + 1, reopen)
    assert.equal(a.r.max, 30)
    a.withdrawn = 750
    a.balance -= a.withdrawn
    a.floor = a.r.cash + a.r.lock
    syncSize(a)
    assert.equal(a.r.max, 20)
    assert.equal(metrics(a, 0).equity, a.r.cash + 750)
    assert.equal(metrics(a, 0).net, 1500)
    skipFlat(a, reopen, reopen + 3 * next)
    assert.equal(a.floor, a.r.cash + a.r.lock)
    assert.equal(a.status, 'In progress')
    executeMarket(a, buy, 20000, reopen + 3 * next)
    assert.equal(metrics(a, 20001).net, 1502)
    processBar(a, bar(reopen + 3 * next + 1, 20000, 20000, 19000))
    assert.equal(a.reason, 'Drawdown limit')
    assert.equal(a.balance, a.floor)
  }
})

test('the first new-session ticket validates against the next tier without moving a rejected clock', () => {
  const a = make('topstep')
  roundTrip(a, morning, 2000)
  assert.equal(a.r.max, 20)
  const snapshot = structuredClone(a)
  assert.throws(() => submitEntry(a, { ...limit, qty: 31 }, 20000, reopen), /Maximum.*30/)
  assert.throws(() => executeMarket(a, { ...buy, qty: 30 }, 20000.1, reopen), /market price/)
  assert.deepEqual(a, snapshot)
  submitEntry(a, { ...limit, qty: 30 }, 20000, reopen)
  assert.equal(a.r.max, 30)
  assert.equal(a.floor, 0)
  processBar(a, bar(reopen, 19999))
  assert.equal(a.open, null)
  processBar(a, bar(reopen + 1, 19999))
  executeMarket(a, { ...sell, qty: 30 }, 19989, reopen + 1)
  const before = structuredClone(a)
  assert.throws(() => executeMarket(a, { ...buy, qty: 30 }, 20000, reopen + next), /Maximum.*20/)
  assert.deepEqual(a, before)
  executeMarket(a, { ...buy, qty: 20 }, 20000, reopen + next)
  assert.equal(a.r.max, 20)
  assert.equal(a.floor, 0)
})

test('Lucid DLL-off keeps the lowest tier below zero and checks the EOD floor intrabar', () => {
  const a = make('lucid', 'funded', { daily: 100 })
  roundTrip(a, morning, -500)
  skipFlat(a, morning + 1, reopen)
  assert.equal(a.r.max, 20)
  assert.equal(a.floor, 48000)
  assert.equal(a.status, 'In progress')
  executeMarket(a, buy, 20000, reopen)
  processBar(a, bar(reopen + 1, 20000, 22000, 19250, 21000))
  assert.equal(a.trades[1].exit, 19250)
  assert.equal(a.reason, 'Drawdown limit')
})

test('exactly 50% defers TPT by one cent while exactly 55% passes Topstep', () => {
  const a = make('tpt', 'evaluation')
  assert.equal(funded(a), false)
  for (const [i, gross] of [1500, 1000, 500].entries()) roundTrip(a, morning + i * next, gross)
  assert.equal(metrics(a, 0).needed, 3000.01)
  assert.equal(a.status, 'In progress')
  roundTrip(a, morning + 2 * next + 2, 0.5)
  assert.equal(a.status, 'Passed')
  const top = make('topstep', 'evaluation')
  assert.equal(profitGoal(top.r, 1650.01), 3000.02)
  roundTrip(top, morning, 1650)
  roundTrip(top, morning + next, 1350)
  assert.equal(top.status, 'Passed')
})

test('completed accounts are read-only and old custom accounts retain their own rules', () => {
  const a = make('lucid')
  a.status = 'Completed'
  blocked(a, morning, /ended/)
  assert.throws(() => place(a, limit))
  assert.throws(() => amend(a, 20000, 19999, 20001), /ended/)
  processBar(a, bar(morning, 20000))
  assert.equal(a.lastBarTime, undefined)
  const custom = account({ daily: 1000, fee: 0, consistency: 50 })
  custom.withdrawn = 500
  assert.equal(metrics(custom, 0).net, 0)
  assert.equal(profitGoal(custom.r, 1500), 3000)
  executeMarket(custom, buy, 20000, reopen - 1)
  processBar(custom, bar(reopen, 19500))
  assert.equal(custom.status, 'Failed')
})
