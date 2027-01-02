import assert from 'node:assert/strict'
import test from 'node:test'
import {
  account,
  amend,
  executeMarket,
  metrics,
  orderBlock,
  place,
  processBar,
  reducePosition,
  setExitTargets,
} from '../src/engine.js'
import { recordTrades, resumeJournal } from '../src/journal.js'
import { reviseLevels } from '../src/order-levels.js'

const order = (dir, qty, overrides) => ({ symbol: 'MNQ', dir, qty, sl: 0, tp: 0, ...overrides })
const limit = (price, qty = 1) => ({ price, qty })
const reload = (a) => JSON.parse(JSON.stringify(a))
const fills = (a) => a.trades.map((t) => [t.qty, t.exit, t.why])
function candle(time, open, x = open, y = open, close = open, symbol = 'MNQ') {
  return {
    symbol,
    time,
    open,
    high: Math.max(open, x, y, close),
    low: Math.min(open, x, y, close),
    close,
  }
}
function enter(qty, dir = 1, bracket, rules) {
  const a = account(rules)
  executeMarket(a, order(dir, qty, bracket), 100, 1)
  return a
}

for (const dir of [1, -1]) {
  const side = dir === 1 ? 'long' : 'short'
  const px = (offset) => 100 + dir * offset
  test(side + ' limits are absolute, nearest first, with an independent stop and final TP', () => {
    const a = enter(5, dir, { sl: 2, tp: 6 })
    const submitted = [limit(px(4), 2), limit(px(2))]
    assert.equal(setExitTargets(a, 100, submitted), true)
    assert.equal(submitted[0].price, px(4))
    submitted[0].qty = 999
    assert.deepEqual(a.open.exitTargets, [limit(px(2)), limit(px(4), 2)])
    assert.equal(a.pending, null)
    processBar(a, candle(2, 100, px(2)))
    assert.equal(a.open.qty, 4)
    assert.equal(a.open.stop, px(-2))
    assert.equal(a.open.target, px(6))
    assert.deepEqual(a.open.exitTargets, [limit(px(4), 2)])
    const saved = reload(a)
    processBar(saved, candle(2, px(8)))
    assert.deepEqual(saved, a)
    processBar(saved, candle(3, px(3), px(7)))
    assert.deepEqual(fills(saved), [
      [1, px(2), 'Target'],
      [2, px(4), 'Target'],
      [2, px(6), 'Target'],
    ])
    assert.equal(saved.open, null)
    assert.equal(saved.balance, 25038)
    assert.ok(saved.trades.every((t) => !('exitTargets' in t)))
  })

  test(side + ' ambiguous wicks stop the full size, known opening fills precede the stop', () => {
    const a = enter(4, dir, { sl: 2, tp: 6 })
    setExitTargets(a, 100, [limit(px(1)), limit(px(3)), limit(px(5))])
    const gap = reload(a)
    const all = reload(a)
    processBar(a, candle(2, 100, px(8), px(-4)))
    assert.deepEqual(fills(a), [[4, px(-2), 'Stop']])
    processBar(gap, candle(2, px(4), px(8), px(-4)))
    assert.deepEqual(fills(gap), [
      [1, px(4), 'Target gap'],
      [1, px(4), 'Target gap'],
      [2, px(-2), 'Stop'],
    ])
    assert.deepEqual(
      gap.trades.map((t) => t.target),
      [px(1), px(3), px(6)],
    )
    processBar(all, candle(2, px(7), px(-4)))
    assert.deepEqual(fills(all), Array(4).fill([1, px(7), 'Target gap']))
    assert.equal(all.open, null)
  })

  test(side + ' limits can cover all contracts without a final TP, including a losing exit', () => {
    const a = enter(3, dir, { sl: 8 })
    processBar(a, candle(2, px(-4)))
    setExitTargets(a, px(-4), [limit(px(2)), limit(px(-1), 2)])
    assert.throws(() => amend(a, px(-4), px(-7), px(3)), /final take profit/)
    assert.equal(a.open.stop, px(-8))
    processBar(a, candle(3, px(-4), px(3)))
    assert.deepEqual(fills(a), [
      [2, px(-1), 'Target'],
      [1, px(2), 'Target'],
    ])
    assert.equal(a.open, null)
    assert.equal(a.balance, 24996.4)
    processBar(a, candle(4, px(-12), px(8)))
    assert.equal(a.trades.length, 2)
  })

  test(side + ' invalid replacements, bracket drags and scale-ins are atomic', () => {
    const a = enter(3, dir, { sl: 5, tp: 5 })
    setExitTargets(a, 100, [limit(px(2))])
    const before = structuredClone(a)
    const bad = [
      null,
      {},
      [null],
      Array(1),
      [limit(px(1)), limit(px(1))],
      [limit(px(1), 2), limit(px(3))],
    ]
    for (const qty of [NaN, Infinity, '1', null, 0, -1, 0.1, 4, 2 ** 53])
      bad.push([limit(px(1), qty)])
    for (const price of [0, -1, '101', 100, px(-1), px(1.1), px(5), px(6), NaN, Infinity])
      bad.push([limit(price)])
    for (const targets of bad) assert.throws(() => setExitTargets(a, 100, targets))
    for (const price of [null, 100.1, NaN, 0]) assert.throws(() => setExitTargets(a, price, []))
    assert.throws(() => reviseLevels(a, 100, { stop: px(-1), target: px(2) }), /closer/)
    assert.throws(() => executeMarket(a, order(dir, 1, { tp: 1 }), 100, 2), /closer/)
    assert.deepEqual(a, before)
    executeMarket(a, order(dir, 1, { tp: 7 }), 100, 2)
    assert.equal(a.open.target, px(7))
    assert.deepEqual(a.open.exitTargets, [limit(px(2))])
    reviseLevels(a, 100, { stop: px(-1), target: px(3) })
    assert.equal(a.open.stop, px(-1))
    assert.equal(a.open.target, px(3))
  })
}

test('adding or replacing limits cannot reuse an old wick, including the entry bar', () => {
  const a = account()
  const entry = candle(60, 105, 120, 99, 100)
  assert.throws(() => setExitTargets(a, 100, []), /position/)
  place(a, order(1, 3, { limit: 100, sl: 5, tp: 10 }))
  const pending = structuredClone(a)
  assert.throws(() => setExitTargets(a, 105, [limit(108)]), /position/)
  assert.throws(() => reducePosition(a, 105, 1, 60), /position/)
  assert.deepEqual(a, pending)
  processBar(a, entry)
  delete a.lastBarTime // legacy save
  setExitTargets(a, 100, [limit(106)])
  processBar(a, entry)
  processBar(a, candle(120, 100, 105))
  setExitTargets(a, 100, [limit(101)])
  processBar(a, candle(120, 100, 105))
  processBar(a, candle(119, 105))
  processBar(a, candle(121, 105, 105, 105, 105, 'MES'))
  assert.deepEqual(a.trades, [])
  assert.equal(a.lastBarTime, 120)
  setExitTargets(a, 100, [])
  processBar(a, candle(121, 100, 108))
  assert.equal(a.open.qty, 3)
  assert.equal(a.open.exitTargets, undefined)
  processBar(a, candle(122, 100, 110))
  assert.deepEqual(fills(a), [[3, 110, 'Target']])
})

test('reduce only clips farthest limits, preserves a final contract, and cannot reverse', () => {
  const a = enter(7, 1, { sl: 4, tp: 8 })
  setExitTargets(a, 100, [limit(102, 2), limit(104, 3), limit(106)])
  const before = structuredClone(a)
  for (const qty of [null, 8, 0, -1, 2.5, NaN, '2'])
    assert.throws(() => reducePosition(a, 100, qty, 2))
  assert.throws(() => reducePosition(a, 100, 1, 0), /stale/)
  assert.throws(() => reducePosition(a, 100.01, 1, 1), /price/)
  assert.deepEqual(a, before)
  assert.deepEqual(reducePosition(a, 101, 2, 2), {
    action: 'reduce',
    closed: 2,
    opened: 0,
    price: 101,
    time: 2,
  })
  assert.deepEqual(a.open.exitTargets, [limit(102, 2), limit(104, 2)])
  executeMarket(a, order(-1, 3), 101, 2)
  assert.deepEqual(a.open.exitTargets, [limit(102)])
  assert.equal(a.open.stop, 96)
  assert.equal(a.open.target, 108)
  const reversed = reload(a)
  executeMarket(reversed, order(-1, 3), 101, 2)
  assert.equal(reversed.open.dir, -1)
  assert.equal(reversed.open.exitTargets, undefined)
  assert.equal(reducePosition(a, 101, 2, 2).action, 'close')
  assert.throws(() => reducePosition(a, 101, 1, 2), /position/)
  assert.equal(a.open, null)
  assert.deepEqual(fills(a), [
    [2, 101, 'Reduce'],
    [3, 101, 'Reduce'],
    [2, 101, 'Flatten'],
  ])
  assert.equal(a.balance, 25005.6)
  assert.ok(a.trades.every((t) => !('exitTargets' in t)))
})

test('journal records each fill once with the weighted basis, correct fees and original plan', () => {
  const a = enter(2, 1, { tp: 3, entryView: { tf: 60 } }, { classic: true, fee: 0.61 })
  const s = { account: a, base: 60, source: 'MNQ-60', drawings: [] }
  resumeJournal(s)
  recordTrades(s, s, {})
  executeMarket(a, order(1, 1), 100.5, 2)
  setExitTargets(a, 100.5, [limit(101), limit(102)])
  processBar(a, candle(3, 100.5, 101, 100.5, 101))
  recordTrades(s, s, {})
  assert.equal(a.open.basis, 400.67)
  assert.equal(metrics(a, 101).net, 2.56)
  const saved = reload(s)
  resumeJournal(saved)
  const first = structuredClone(saved.account.trades[0])
  processBar(saved.account, candle(4, 101, 104))
  recordTrades(saved, saved, {})
  recordTrades(saved, saved, {})
  const { trades, balance, pnl } = saved.account
  assert.deepEqual(trades[0], first)
  assert.deepEqual(
    trades.map((t) => [t.target, t.exit, t.gross, t.net]),
    [
      [101, 101, 1.67, 0.45],
      [102, 102, 3.67, 2.45],
      [103, 103, 5.66, 4.44],
    ],
  )
  assert.ok(trades.every((t) => t.journal.initialTarget === 103 && !('basis' in t)))
  assert.equal(balance, 25007.34)
  assert.deepEqual(pnl, { 0: 7.34 })
})

test('tiny crypto and FX targets use the symbol tick and quote precision across UTC midnight', () => {
  for (const [symbol, price, first, last, net] of [
    ['BTCUSDT', 95000, 95000.01, 95000.02, 0.0003],
    ['EURUSD', 1.1, 1.10001, 1.10002, 0.03],
    ['USDJPY', 158, 158.001, 158.002, 3],
  ]) {
    const a = account({ symbol, fee: 0, classic: true })
    executeMarket(a, order(1, 2, { symbol }), price, 86398)
    setExitTargets(a, price, [limit(last), limit(first)])
    processBar(a, candle(86399, price, first, price, first, symbol), true)
    assert.equal(a.open.qty, 1)
    processBar(a, candle(86400, first, last, first, last, symbol))
    assert.equal(a.open, null)
    assert.equal(metrics(a, last).net, net)
    assert.equal(a.balance, a.r.cash + net)
  }
})

test('a legacy prop save can settle a missing cutoff from the last known quote', () => {
  const a = enter(3, 1, {}, { prop: { stage: 'funded' } })
  delete a.lastMark
  delete a.lastBarTime
  setExitTargets(a, 100, [limit(103)])
  processBar(a, candle(86400, 110))
  assert.deepEqual(fills(a), [[3, 100, 'Session close']])
  assert.equal(a.trades[0].end, 1)
  assert.equal(a.balance, 24996.4)
})

test('a prop profit stop reprices after TP1 and wins an exact tie even when exit fees reduce net', () => {
  const a = enter(3, -1, { tp: 6 }, { fee: 0.5, prop: { stage: 'funded', profitStop: 15 } })
  setExitTargets(a, 100, [limit(99), limit(96.25)])
  const gap = reload(a)
  processBar(gap, candle(2, 97, 90, 110))
  assert.deepEqual(fills(gap), [[3, 97, 'Daily profit stop']])
  processBar(a, candle(2, 100, 96))
  assert.deepEqual(fills(a), [
    [1, 99, 'Target'],
    [2, 96.25, 'Daily profit stop'],
  ])
  assert.equal(a.pnl[0], 14)
  assert.match(orderBlock(a, 2), /Daily profit stop/)
  assert.equal(a.lastMark, undefined)
})

test('opening partials reprice the daily floor before the wick, while ambiguous breaches win', () => {
  const a = enter(3, 1, {}, { fee: 0.5, daily: 10, prop: { stage: 'funded' } })
  setExitTargets(a, 100, [limit(101), limit(104)])
  const risk = reload(a)
  processBar(risk, candle(2, 100, 105, 98))
  assert.deepEqual(fills(risk), [[3, 98.5, 'Risk limit']])
  processBar(a, candle(2, 102, 102, 98))
  assert.deepEqual(fills(a), [[1, 102, 'Target gap']])
  assert.equal(a.lastMark, 102)
  processBar(a, candle(3, 102, 104, 96.75))
  assert.deepEqual(fills(a), [
    [1, 102, 'Target gap'],
    [2, 97, 'Risk limit'],
  ])
  assert.equal(a.pnl[0], -11)
  assert.match(orderBlock(a, 3), /Daily loss/)
})

test('a partial commission can hit the hard floor before another target at the same open', () => {
  const a = enter(3, 1, {}, { fee: 2, loss: 6.5 })
  setExitTargets(a, 100, [limit(100.25, 2), limit(100.5)])
  processBar(a, candle(2, 100.5, 120))
  assert.deepEqual(fills(a), [
    [2, 100.5, 'Target gap'],
    [1, 100.5, 'Risk limit'],
  ])
  assert.equal(a.status, 'Failed')
  assert.equal(a.reason, 'Drawdown limit')
  assert.equal(a.balance, 24991)
})

test('cutoffs, expiry, boundary and legacy flatten close only remaining size and clear limits', () => {
  for (const [prop, reason] of [
    [{ cutoff: 1 }, 'Session close'],
    [{ expiresAt: 60 }, 'Account expired'],
  ]) {
    const a = enter(3, 1, {}, { prop })
    setExitTargets(a, 100, [limit(101), limit(102)])
    processBar(a, candle(2, 100, 101))
    processBar(a, candle(60, 104, 110))
    assert.deepEqual(fills(a), [
      [1, 101, 'Target'],
      [2, 104, reason],
    ])
    assert.ok(a.trades.every((t) => !('exitTargets' in t)))
    assert.equal(a.open, null)
  }
  const a = enter(3)
  setExitTargets(a, 100, [limit(101), limit(104)])
  const legacy = reload(a)
  legacy.open.exitNext = true
  assert.throws(() => setExitTargets(legacy, 100, []), /editable/)
  processBar(legacy, candle(2, 105))
  assert.deepEqual(fills(legacy), [[3, 105, 'Flatten']])
  processBar(a, candle(2, 100, 102, 99, 99), false, true)
  assert.deepEqual(fills(a), [
    [1, 101, 'Target'],
    [2, 99, 'Data boundary'],
  ])
})
