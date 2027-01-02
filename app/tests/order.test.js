import test from 'node:test'
import assert from 'node:assert/strict'
import { account, amend, metrics, place, processBar } from '../src/engine.js'

const order = (overrides = {}) => ({ symbol: 'MNQ', dir: 1, qty: 1, sl: 2, tp: 4, ...overrides })
const candle = (time, open, high = open, low = open, close = open, symbol = 'MNQ') => ({
  time,
  open,
  high,
  low,
  close,
  symbol,
})

test('stop entry needs a positive tick price and cannot be combined with a limit', () => {
  const a = account()
  for (const stopEntry of [NaN, Infinity, 0, -0.25, 100.1, '100']) {
    assert.throws(() => place(a, order({ stopEntry })), /Invalid stop/)
  }
  assert.throws(() => place(a, order({ stopEntry: 100, limit: 101 })), /limit or a stop/)
  assert.equal(a.pending, null)
})

test('a stop waits for its own contract and never sees the previous candle', () => {
  const a = account()
  processBar(a, candle(0, 98, 102, 95, 98))
  place(a, order({ stopEntry: 100 }))
  processBar(a, candle(0, 98, 102, 95, 98))
  processBar(a, candle(1, 98, 99.75, 96, 97))
  processBar(a, candle(2, 102, 105, 97, 100, 'MES'))
  assert.equal(a.pending.stopEntry, 100)
  assert.equal(a.balance, a.r.cash)
  assert.throws(() => place(a, order()))
  processBar(a, candle(3, 98, 100, 92, 99))
  assert.equal(a.pending, null)
  assert.equal(a.open.start, 3)
  assert.equal(a.open.entry, 100)
  assert.equal(a.open.stop, 98)
  assert.equal(a.open.target, 104)
  assert.equal(a.balance, a.r.cash - a.r.fee)
  amend(a, 99, 97, 106)
  processBar(a, candle(3, 98, 100, 92, 99))
  assert.equal(a.trades.length, 0)
  processBar(a, candle(4, 94))
  assert.equal(a.trades[0].exit, 94)
  assert.equal(a.trades[0].net, -13.2)
})

test('a different instrument cannot move a trailing floor or consume the next fill', () => {
  const a = account({ mode: 'Intraday' })
  place(a, order({ symbol: 'MES', stopEntry: 100 }))
  processBar(a, candle(1, 20000))
  processBar(a, candle(1, 100, 101, 100, 101, 'MES'))
  assert.equal(a.open.entry, 100)
  const floor = a.floor
  processBar(a, candle(2, 20000))
  assert.equal(a.floor, floor)
  assert.equal(a.status, 'In progress')
})

for (const dir of [1, -1]) {
  const side = dir === 1 ? 'buy' : 'sell'
  const bar = (open, good, bad, close) =>
    candle(
      1,
      100 + dir * open,
      100 + Math.max(dir * good, dir * bad),
      100 + Math.min(dir * good, dir * bad),
      100 + dir * close,
    )

  test(side + ' stop gaps to a worse open and brackets use that fill', () => {
    const a = account()
    place(a, order({ dir, stopEntry: 100 }))
    processBar(a, bar(3, 6, 2, 3))
    assert.equal(a.open.entry, 100 + dir * 3)
    assert.equal(a.open.stop, 100 + dir)
    assert.equal(a.open.target, 100 + dir * 7)
    processBar(a, candle(2, 100 + dir * 9))
    assert.equal(a.trades[0].why, 'Target gap')
    assert.equal(a.trades[0].net, 10.8)
  })

  test(side + ' stop ignores unconfirmed pre-entry lows or highs and risk breaches', () => {
    const a = account({ loss: 5 })
    place(a, order({ dir, stopEntry: 100 }))
    processBar(a, bar(-10, 1, -15, 0))
    assert.equal(a.open.entry, 100)
    assert.equal(a.status, 'In progress')
    processBar(a, candle(2, 100 - dir * 2))
    assert.equal(a.trades[0].why, 'Stop')
  })

  test(side + ' stop allows a continuation target or a confirmed adverse close', () => {
    const a = account()
    place(a, order({ dir, stopEntry: 100 }))
    processBar(a, bar(-10, 4, -15, 0))
    assert.equal(a.trades[0].why, 'Target')
    assert.equal(a.trades[0].exit, 100 + dir * 4)
    place(a, order({ dir, stopEntry: 100 }))
    processBar(a, { ...bar(-5, 1, -9, -3), time: 2 })
    assert.equal(a.trades[1].why, 'Stop')
    assert.equal(a.trades[1].exit, 100 - dir * 2)
  })

  test(side + ' stop at the open applies stop-first policy immediately', () => {
    const a = account()
    place(a, order({ dir, stopEntry: 100 }))
    processBar(a, bar(0, 5, -4, 1))
    assert.equal(a.trades[0].why, 'Stop')
    assert.equal(a.trades[0].net, -5.2)
  })

  test(side + ' limit keeps price improvement and requires a post-fill reversal for TP', () => {
    const a = account()
    place(a, order({ dir, limit: 100 }))
    processBar(a, bar(-3, 2, -4, 0))
    assert.equal(a.trades[0].entry, 100 - dir * 3)
    assert.equal(a.trades[0].why, 'Target')
    place(a, order({ dir, limit: 100 }))
    processBar(a, { ...bar(6, 7, -1, 1), time: 2 })
    assert.equal(a.open.entry, 100)
  })
}

test('prop mode still enforces a confirmed loss after the trigger, never at the earlier open', () => {
  const a = account({ loss: 5, fee: 0 })
  place(a, order({ stopEntry: 100, sl: 0 }))
  processBar(a, candle(1, 80, 101, 75, 95))
  assert.equal(a.status, 'Failed')
  assert.equal(a.trades[0].exit, 97.5)
  assert.equal(a.trades[0].why, 'Risk limit')
})

test('classic mode keeps P&L, fees and boundaries while bypassing every evaluation rule', () => {
  const a = account({
    classic: true,
    loss: 1,
    daily: 1,
    target: 1,
    consistency: 1,
    mode: 'Intraday',
  })
  place(a, order({ qty: 2, sl: 0, tp: 0 }))
  processBar(a, candle(1, 100, 150, 70, 120))
  assert.deepEqual(metrics(a, 120), {
    unreal: 80,
    equity: 25078.8,
    net: 78.8,
    best: 0,
    ratio: null,
    needed: null,
    days: 1,
  })
  processBar(a, candle(2, 120, 122, 80, 90), true)
  assert.equal(a.trades[0].why, 'Session close')
  assert.equal(a.trades[0].net, -42.4)
  assert.equal(a.status, 'In progress')
  place(a, order({ symbol: 'MES', dir: -1, sl: 0, tp: 0 }))
  processBar(a, candle(86400, 120, 121, 95, 100, 'MES'), false, true)
  assert.equal(a.trades[1].why, 'Data boundary')
  assert.equal(a.status, 'In progress')
  assert.equal(a.balance, 25056.4)
  assert.equal(a.floor, null)
  assert.equal(a.high, a.r.cash)
  assert.equal(metrics(a, 0).days, 2)
  assert.equal(metrics(a, 0).best, 98.8)
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a)
})

test('classic mode cannot pass, exceed max size, stack entries, or carry pending orders', () => {
  const a = account({ classic: true, max: 1, target: 1, consistency: 0 })
  assert.throws(() => place(a, order({ qty: 2 })))
  place(a, order())
  processBar(a, candle(1, 100))
  assert.throws(() => place(a, order()))
  a.open.exitNext = true
  processBar(a, candle(2, 110), true)
  assert.equal(a.trades[0].why, 'Flatten')
  assert.equal(a.status, 'In progress')
  assert.equal(a.floor, null)
  for (const endDay of [true, false]) {
    place(a, order({ stopEntry: 120 }))
    processBar(a, candle(endDay ? 3 : 4, 100), endDay, !endDay)
    assert.equal(a.pending, null)
  }
})
