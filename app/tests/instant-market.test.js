import test from 'node:test'
import assert from 'node:assert/strict'
import { account, amend, executeMarket, metrics, place, processBar } from '../src/engine.js'

const order = (dir, qty = 1, extra) => ({ symbol: 'MNQ', dir, qty, sl: 0, tp: 0, ...extra })
const bar = (time, open, high = open, low = open, close = open) => ({
  symbol: 'MNQ',
  time,
  open,
  high,
  low,
  close,
})

test('paused buy and sell use the revealed price and clock without replaying the candle', () => {
  const a = account()
  const b = bar(60, 20000, 20200, 19700, 20050.25)
  processBar(a, b)
  const buy = order(1, 1, { sl: 5, tp: 10, limit: null, stopEntry: null })
  assert.deepEqual(executeMarket(a, buy, b.close, b.time), {
    action: 'open',
    closed: 0,
    opened: 1,
    price: b.close,
    time: b.time,
  })
  assert.equal(a.pending, null)
  assert.equal(a.open.entry, b.close)
  assert.equal(a.open.start, b.time)
  assert.equal(a.open.stop, 20045.25)
  assert.equal(a.open.target, 20060.25)
  assert.equal(a.balance, 24999.4)
  processBar(a, b)
  assert.equal(a.trades.length, 0)
  assert.deepEqual(executeMarket(a, order(-1), b.close, b.time), {
    action: 'close',
    closed: 1,
    opened: 0,
    price: b.close,
    time: b.time,
  })
  assert.equal(a.open, null)
  assert.equal(a.pending, null)
  assert.equal(a.trades[0].end, b.time)
  assert.equal(a.trades[0].exit, b.close)
  assert.equal(a.trades[0].net, -1.2)
  assert.equal(a.balance, 24998.8)
  assert.equal(a.pnl[0], -1.2)
})

test('flat shorts show zero on both the ticket and the ledger', () => {
  const a = account()
  executeMarket(a, order(-1), 19848.25, 10)
  assert.equal(metrics(a, 19848.25).unreal, 0)
  executeMarket(a, order(1), 19848.25, 10)
  assert.equal(a.trades[0].gross, 0)
  assert.equal(a.trades[0].net, -1.2)
})

test('a saved long closes at market even with a legacy next-open exit', () => {
  const a = account()
  place(a, order(1))
  processBar(a, bar(10, 20000))
  a.open.exitNext = true
  const saved = JSON.parse(JSON.stringify(a))
  executeMarket(saved, order(-1), 20003, 10)
  assert.equal(saved.open, null)
  assert.equal(saved.trades[0].why, 'Flatten')
  assert.equal(saved.trades[0].net, 4.8)
  processBar(saved, bar(11, 19900))
  assert.equal(saved.trades.length, 1)
  processBar(a, bar(11, 19900))
  assert.equal(a.trades[0].exit, 19900)
})

for (const dir of [1, -1]) {
  const side = dir === 1 ? 'long' : 'short'
  test(side + ' adds at a weighted price and reduces without moving edited exits', () => {
    const a = account({ max: 3 })
    executeMarket(a, order(dir, 2), 100, 1)
    amend(a, 100, 100 - dir * 2, 100 + dir * 5)
    assert.equal(executeMarket(a, order(dir), 100 + dir, 2).action, 'add')
    assert.equal(a.open.entry, (300 + dir) / 3)
    assert.equal(a.open.start, 1)
    assert.equal(a.open.qty, 3)
    assert.equal(a.balance, 24998.2)
    assert.equal(metrics(a, 100 + dir).unreal, 4)
    assert.throws(() => executeMarket(a, order(dir), 100 + dir, 2), /Maximum/)
    assert.equal(executeMarket(a, order(-dir), 100 + dir, 2).action, 'reduce')
    assert.equal(a.open.qty, 2)
    assert.equal(a.open.stop, 100 - dir * 2)
    assert.equal(a.open.target, 100 + dir * 5)
    assert.equal(a.trades[0].qty, 1)
    assert.equal(a.trades[0].net, 0.13)
    assert.equal(metrics(a, 100 + dir).net, 1.6)
    processBar(a, bar(3, 100 + 5 * dir))
    assert.equal(a.open, null)
    assert.equal(a.trades[1].qty, 2)
    assert.equal(a.trades[1].gross, 18.67)
    assert.equal(a.balance, 25016.4)
  })

  test(side + ' at max can reverse 2x at the same mark, with one fee per filled side', () => {
    const a = account({ max: 20 })
    executeMarket(a, order(dir, 20, { sl: 3, tp: 7 }), 100, 1)
    const snapshot = structuredClone(a)
    assert.throws(() => executeMarket(a, order(-dir, 41), 100, 1), /Maximum/)
    assert.deepEqual(a, snapshot)
    assert.deepEqual(executeMarket(a, order(-dir, 40), 100, 1), {
      action: 'reverse',
      closed: 20,
      opened: 20,
      price: 100,
      time: 1,
    })
    assert.equal(a.open.dir, -dir)
    assert.equal(a.open.qty, 20)
    assert.equal(a.open.stop, null)
    assert.equal(a.open.target, null)
    assert.equal(a.trades[0].net, -24)
    assert.equal(a.balance, 24964)
    executeMarket(a, order(dir, 22, { sl: 2, tp: 4 }), 100 - dir, 2)
    assert.equal(a.open.qty, 2)
    assert.equal(a.open.start, 2)
    assert.equal(a.open.entry, 100 - dir)
    assert.equal(a.open.stop, 100 - 3 * dir)
    assert.equal(a.open.target, 100 + 3 * dir)
    assert.equal(a.balance, 24990.8)
  })
}

test('invalid orders, stale clocks, bad prices and other instruments leave the account intact', () => {
  const a = account()
  executeMarket(a, order(1), 100, 5)
  const snapshot = structuredClone(a)
  for (const qty of [NaN, Infinity, -1, 0, 0.5, '1', true, null, 22, 2 ** 53])
    assert.throws(() => executeMarket(a, order(-1, qty), 100, 6))
  for (const invalid of [
    { symbol: 'MES' },
    { symbol: 'NQ' },
    { symbol: 'UNKNOWN' },
    { dir: 0 },
    { sl: -2 },
    { tp: 3.1 },
    { stopEntry: 98 },
    { limit: 105 },
    { tp: 101, qty: 2 },
  ])
    assert.throws(() => executeMarket(a, order(-1, 1, invalid), 100, 6))
  for (const time of [4, 5.5, NaN, '6', null])
    assert.throws(() => executeMarket(a, order(-1), 100, time))
  for (const price of [0, -1, 100.1, NaN, Infinity, undefined, '100'])
    assert.throws(() => executeMarket(a, order(-1), price, 6))
  assert.deepEqual(a, snapshot)
})

test('queued limit and stop remain protected, including brackets based on better or worse gap fills', () => {
  for (const trigger of [{ limit: 99 }, { stopEntry: 101 }]) {
    const a = account()
    processBar(a, bar(5, 100))
    place(a, order(1, 1, { ...trigger, sl: 1, tp: 2 }))
    const saved = JSON.parse(JSON.stringify(a))
    assert.throws(() => executeMarket(saved, order(-1), 100, 5), /Cancel/)
    assert.deepEqual(saved, a)
    const fill = trigger.limit ? 98 : 102
    processBar(saved, bar(5, fill))
    assert.equal(saved.open, null)
    processBar(saved, bar(6, fill))
    assert.equal(saved.pending, null)
    assert.equal(saved.open.entry, fill)
    assert.equal(saved.open.stop, fill - 1)
    assert.equal(saved.open.target, fill + 2)
    executeMarket(saved, order(-1), fill, 6)
    assert.equal(saved.balance, 24998.8)
  }
})

test('entry and partial exit fees alone can breach daily loss or drawdown at the paused mark', () => {
  for (const rules of [{ daily: 0.6 }, { loss: 0.6 }, { daily: 1.8 }, { loss: 1.8 }]) {
    const a = account(rules)
    if ((rules.daily || rules.loss) === 0.6) executeMarket(a, order(1), 100, 0)
    else {
      executeMarket(a, order(1, 2), 100, 0)
      assert.equal(a.status, 'In progress')
      executeMarket(a, order(-1), 100, 0)
    }
    assert.equal(a.status, 'Failed')
    assert.equal(a.reason, rules.daily ? 'Daily loss limit' : 'Drawdown limit')
    assert.equal(a.open, null)
    assert.equal(a.trades.at(-1).why, 'Risk limit')
    assert.equal(a.trades.at(-1).exit, 100)
    assert.throws(() => executeMarket(a, order(1), 100, 0))
  }
})

test('a reversal cannot open fresh exposure once its closing leg passes or fails', () => {
  for (const price of [99, 101]) {
    const a = account({ loss: 3, target: 0.8, consistency: 0 })
    executeMarket(a, order(1), 100, 1)
    const result = executeMarket(a, order(-1, 2), price, 2)
    assert.equal(result.action, 'close')
    assert.equal(result.opened, 0)
    assert.equal(a.open, null)
    assert.equal(a.status, price === 99 ? 'Failed' : 'Passed')
    assert.equal(a.balance, price === 99 ? 24996.8 : 25000.8)
  }
})

test('intraday trailing uses marked equity after fees, even above cash', () => {
  const a = account({ mode: 'Intraday', loss: 10 })
  executeMarket(a, order(1, 3), 100, 0)
  executeMarket(a, order(-1), 105, 1)
  assert.equal(a.floor, 25017.6)
  assert.equal(a.status, 'In progress')
  assert.ok(a.floor > a.balance)
  executeMarket(a, order(1), 102.5, 2)
  assert.equal(a.open, null)
  assert.equal(a.reason, 'Drawdown limit')
})

test('classic BTC supports sub-cent round trips and ignores prop rules', () => {
  const symbol = 'BTCUSDT'
  const a = account({ symbol, classic: true, loss: 1, daily: 1, fee: 0 })
  const sell = order(-1, 1, { symbol, tp: 0.01 })
  assert.throws(() => executeMarket(account(), sell, 90000, 1), /classic/)
  executeMarket(a, sell, 90000, 1)
  assert.equal(a.open.target, 89999.99)
  executeMarket(a, order(1, 1, { symbol }), 89999.99, 1)
  assert.equal(a.balance, 25000.0001)
  assert.equal(a.trades[0].net, 0.0001)
  assert.equal(a.status, 'In progress')
})

test('weighted fills and partial exits reconcile with a tick ledger across reloads', () => {
  // Compare each fill to a separate marked-to-market ledger in integer cents.
  let a = account({ classic: true })
  let seed = 389
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)
  let cents = 0,
    net = 0,
    previous = 0
  for (let t = 0; t < 4000; t++) {
    const ticks = next() % 200
    const mark = 20000 + ticks / 4
    const desired = (next() % 41) - 20
    const delta = desired - net
    cents += (ticks - previous) * net * 50 - Math.abs(delta) * 60
    if (delta) executeMarket(a, order(Math.sign(delta), Math.abs(delta)), mark, t)
    if (a.open && t % 20 === 0) a.open = JSON.parse(JSON.stringify(a.open))
    assert.equal(metrics(a, mark).net, cents / 100, 'fill ' + t)
    net = desired
    previous = ticks
  }
})
