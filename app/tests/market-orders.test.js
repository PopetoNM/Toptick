import assert from 'node:assert/strict'
import test from 'node:test'
import {
  account,
  afterBucket,
  amend,
  bar,
  bucket,
  day,
  incrementalSeries,
  metrics,
  place,
  processBar,
  series,
  tick,
  timeline,
} from '../src/engine.js'
import { riskQuantity } from '../src/order.js'

const fiveDigits = ['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'EURGBP']
const yen = ['GBPJPY', 'USDJPY']
const symbols = [...fiveDigits, ...yen, 'BTCUSDT']
const DAY = 86400
const monday = Date.parse('2024-01-01T00:00:00Z') / 1000
const classic = (symbol) => account({ symbol, classic: true, fee: 0, max: 1000 })
const buy = (symbol, options) => ({ symbol, dir: 1, qty: 1, sl: 0, tp: 0, ...options })
const candle = (symbol, time, open, high = open, low = open, close = open) => ({
  symbol,
  time,
  open,
  high,
  low,
  close,
})

test('FX and crypto buckets use UTC midnight, Monday and calendar months', () => {
  for (const symbol of symbols) {
    assert.equal(day(monday - 1, symbol), day(monday, symbol) - 1)
    assert.equal(day(monday + 18 * 3600, symbol), day(monday, symbol))
    assert.equal(bucket(monday + 18 * 3600, 14400, symbol), monday + 16 * 3600)
    assert.equal(bucket(monday + DAY - 1, DAY, symbol), monday)
    assert.equal(bucket(monday + DAY, 7 * DAY, symbol), monday)
    assert.equal(afterBucket(monday + DAY, 7 * DAY, symbol), monday + 7 * DAY)
    const march = monday + 60 * DAY
    assert.equal(bucket(march - 1, 30 * DAY, symbol), monday + 31 * DAY)
    assert.equal(afterBucket(march - 1, 30 * DAY, symbol), march)
  }
  assert.equal(day(monday + 18 * 3600), day(monday) + 1)
  assert.equal(tick(100.13), 100.25)
})

test('timelines stay continuous at 18:00 and midnight, with real gaps and the final print marked', () => {
  const evening = monday - 6 * 3600
  const times = [evening - 60, evening, monday - 60, monday, monday + 60, monday + 3 * DAY]
  const data = Float64Array.from(times.flatMap((t) => [t, 100, 100, 100, 100, 0.1]))
  for (const symbol of symbols) {
    const tape = timeline({ [symbol]: data }, 60)
    assert.deepEqual([...tape.times], times)
    assert.deepEqual([...tape.ends], [1, 4, 5])
    assert.equal(tape.dates.get(monday / DAY), 3)
  }
})

test('streamed FX candles keep five digits and sum fractional volume in replay order', () => {
  const symbol = 'EURUSD'
  const rows = Float64Array.from([
    monday - 60,
    110.001,
    110.009,
    110.001,
    110.002,
    0.25,
    monday,
    110.002,
    110.008,
    110.001,
    110.005,
    0.1,
    monday + 60,
    110.005,
    110.011,
    110.004,
    110.009,
    0.2,
    monday + 120,
    110.009,
    110.01,
    110.006,
    110.007,
    0.3,
    monday + 180,
    110.007,
    999,
    1,
    501,
    999,
  ])
  const live = incrementalSeries(rows, 2, symbol)
  for (const step of [DAY, 300, 60, DAY]) {
    for (const dt of [-60, 0, 60, 120, 179.99, 60, 120]) {
      assert.deepEqual(live(monday + dt, step), series(rows, monday + dt, step, 2, symbol))
    }
  }
  assert.deepEqual(live(monday + 120, DAY).at(-1), {
    time: monday,
    open: 1.10002,
    high: 1.10011,
    low: 1.10001,
    close: 1.10007,
    volume: 0.1 + 0.2 + 0.3,
  })
  const a = classic(symbol)
  place(a, buy(symbol, { limit: 1.10001 }))
  processBar(a, { symbol, ...bar(rows, 1, symbol) })
  assert.equal(a.open.entry, 1.10001)
})

test('each quote uses its own tick and size without converting the account balance', () => {
  const cases = [
    ...fiveDigits.map((symbol) => [symbol, 1.10101, 0.00001, 1.10102, 0.01]),
    ...yen.map((symbol) => [symbol, 155.128, 0.001, 155.129, 1]),
    ['BTCUSDT', 98123.46, 0.01, 98123.47, 0.0001],
  ]
  for (const [symbol, price, step, target, amount] of cases) {
    const a = classic(symbol)
    assert.equal(tick(price + 0.6 * step, symbol), target)
    place(a, buy(symbol, { sl: step, tp: step }))
    processBar(a, candle(symbol, monday - 60, price), true)
    assert.equal(a.open.target, target)
    assert.equal(metrics(a, target).unreal, amount)
    processBar(a, candle(symbol, monday, price, target))
    assert.equal(a.trades[0].why, 'Target')
    assert.equal(a.trades[0].net, amount)
    assert.equal(a.balance, a.r.cash + amount)
    assert.equal(metrics(a, price).net, amount)
    assert.equal(a.pnl[monday / DAY], amount)
    assert.equal(a.pnl[monday / DAY - 1], 0)
    assert.equal(a.status, 'In progress')
  }
})

test('a sell stop survives midnight and charges the exact JPY loss on a changed bracket', () => {
  const symbol = 'GBPJPY'
  const a = classic(symbol)
  place(a, buy(symbol, { dir: -1, stopEntry: 198.12, qty: 3, sl: 0.1, tp: 0.2 }))
  processBar(a, candle(symbol, monday - 60, 198.121), true)
  assert.equal(a.pending.stopEntry, 198.12)
  processBar(a, candle(symbol, monday, 198.119))
  assert.equal(a.open.stop, 198.219)
  assert.equal(a.open.target, 197.919)
  assert.throws(() => amend(a, 198.119, 198.1234, 0))
  amend(a, 198.119, 198.123, 198.1)
  processBar(a, candle(symbol, monday + 60, 198.119, 198.123))
  assert.equal(a.trades[0].why, 'Stop')
  assert.equal(a.trades[0].net, -12)
})

test('a real boundary still flattens BTC or cancels an unfilled order', () => {
  const symbol = 'BTCUSDT'
  const a = classic(symbol)
  place(a, buy(symbol, { qty: 3 }))
  processBar(a, candle(symbol, 0, 90000, 90000, 89999.99, 89999.99), true, true)
  assert.equal(a.trades[0].why, 'Data boundary')
  assert.equal(a.trades[0].gross, -0.0003)
  assert.equal(a.balance, 24999.9997)
  place(a, buy(symbol, { limit: 89999.99 }))
  processBar(a, candle(symbol, 60, 90000), false, true)
  assert.equal(a.pending, null)
})

test('extra markets require a matching classic account, whole quantities and tick prices', () => {
  const symbol = 'EURGBP'
  const a = classic(symbol)
  for (const other of [
    account(),
    account({ symbol }),
    account({ classic: true }),
    classic('GBPUSD'),
  ])
    assert.throws(() => place(other, buy(symbol)), /classic account/)
  assert.throws(() => place(a, buy('MES')), /classic account/)
  for (const invalid of [
    { qty: 0.1 },
    { qty: 1001 },
    { sl: 0.000001 },
    { tp: 0.000015 },
    { stopEntry: 0.834001 },
    { limit: 0.834004 },
  ]) {
    assert.throws(() => place(a, buy(symbol, invalid)))
  }
  place(a, buy(symbol, { qty: 1000, limit: 0.83401, tp: 0.00001 }))
  processBar(a, candle(symbol, 60, 0.83401, 0.83402))
  assert.equal(a.trades[0].net, 10)
})

test('locked risk uses integer quote increments, including one BTC tick', () => {
  assert.equal(riskQuantity('BTCUSDT', 0.0003, 0.0001, 1000), 3)
  assert.equal(riskQuantity('EURUSD', 0.29, 0.01, 1000), 29)
  assert.equal(riskQuantity('GBPJPY', 399, 100, 1000), 3)
  assert.equal(riskQuantity('EURGBP', 4000, 1, 1000), 1000)
  assert.equal(riskQuantity('MNQ', 42.4, 21.2, 20), 2)
  assert.equal(riskQuantity('BTCUSDT', 1, 0, 1000), 0)
})
