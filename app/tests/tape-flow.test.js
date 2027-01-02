import test from 'node:test'
import assert from 'node:assert/strict'
import { createTape, tapeSettings } from '../src/tape-flow.js'
import { bucket } from '../src/engine.js'

const day = Date.UTC(2025, 2, 10) / 1000
const open = day - 21600,
  cash = day + 34200,
  close = day + 61200
const stamp = (t) => new Date(t * 1000).toISOString().slice(0, 19)
const csv = (trades, symbol = 'NQ') => ({
  text:
    'timestamp,price,qty,side,symbol\n' +
    trades
      .map(([t, price, q, f = '']) =>
        [stamp(t) + f, price, Math.abs(q), q > 0 ? 'BUY' : 'SELL', symbol].join(','),
      )
      .join('\n'),
})
const input = (at, tape = {}, rest = {}) => ({
  s: { base: 1, tape: { source: 'NQ', ...tape } },
  symbol: 'MNQ',
  now: () => at,
  ...rest,
})
const seconds = Int32Array.from([
  cash - 1,
  10025,
  10025,
  10000,
  10000,
  7,
  cash,
  10000,
  10100,
  10000,
  10025,
  8,
  cash + 1,
  10025,
  10050,
  10000,
  10025,
  4,
  cash + 3,
  10025,
  10025,
  10000,
  10000,
  6,
  cash + 60,
  10000,
  10025,
  10000,
  10025,
  10,
  cash + 61,
  10025,
  20000,
  10025,
  20000,
  999,
])
const deltaView = (p) =>
  p.bars.map(({ time, delta, cvd, volume, trades }) => [time, delta, cvd, volume, trades])

test('exact buy/sell, duplicates, partial bars, filter, missing bars, pinned history and exclusive cutoff', async () => {
  const tape = createTape()
  await tape.restore(
    'NQ',
    csv([
      [cash - 1, 121, -2],
      [cash, 122, 5],
      [cash, 122, 5],
      [cash + 59, 121.75, -3, '.999999999'],
      [cash + 60, 121.5, -11],
      [cash + 180, 122, 2],
    ]),
  )
  const request = (at, options = {}) => input(at, { scope: 'rth', ...options }, { prints: true })
  const first = tape.footprint(request(cash))
  assert.deepEqual(deltaView(first), [[cash, 10, 10, 10, 2]])
  const minute = tape.footprint({
    ...request(cash),
    s: { base: 60, tape: { scope: 'rth', source: 'NQ' } },
  })
  assert.deepEqual(deltaView(minute), [[cash, 7, 7, 13, 3]])
  assert.equal(minute.recent[0].nanos, 999999999)
  assert.equal(minute.ladder.price, 121.75)
  const gap = tape.footprint(request(cash + 179))
  assert.deepEqual(deltaView(gap), [
    [cash, 7, 7, 13, 3],
    [cash + 60, -11, -4, 11, 1],
  ])
  assert.equal(gap.last, cash + 60)
  assert.equal(gap.ladder.rows.length, 0)
  assert.equal(gap.ladder.price, undefined)
  const next = tape.footprint(request(cash + 180))
  assert.deepEqual(deltaView(next).at(-1), [cash + 180, 2, -2, 2, 1])
  assert.deepEqual(next.totals, { volume: 26, trades: 5, buy: 12, sell: 14, neutral: 0, delta: -2 })
  assert.equal(next.ladder.volume, 2)
  assert.equal(tape.footprint({ ...request(cash + 180), time: cash }).ladder.volume, 13)
  assert.equal(tape.footprint({ ...request(cash), time: cash + 60 }).ladder, undefined)
  const filtered = tape.footprint(request(cash + 180, { minSize: 5, ladder: 'range' }))
  assert.deepEqual(deltaView(filtered), [
    [cash, 10, 10, 10, 2],
    [cash + 60, -11, -1, 11, 1],
  ])
  assert.equal(filtered.ladder.volume, 21)
  assert.equal(filtered.recent.length, 3)
  assert.match(tape.series(request(cash + 180, { minSize: 20 })).status, /size filter/)
  // Older returned snapshots remain untouched by appends and rewinds.
  assert.deepEqual(deltaView(first), [[cash, 10, 10, 10, 2]])
  assert.equal(first.ladder.rows.length, 1)
  assert.equal(first.ladder.rows[0].volume, 10)
  assert.deepEqual(tape.footprint(request(cash)), first)
})

test('ETH rolls exactly at 18:00, RTH waits for 09:30 and freezes at 16:00, hourly CVD resets at :00', async () => {
  const tape = createTape()
  const at10 = day + 36000
  await tape.restore(
    'NQ',
    csv([
      [open - 1, 102, 800],
      [open, 101, 2],
      [cash - 1, 101, -3],
      [cash, 103, 10],
      [at10 - 1, 102, 4],
      [at10, 102, -7],
      [day + 57600 - 1, 101, 8],
      [day + 57600, 101, -1],
      [close - 1, 101, 5],
      [close, 101, 100],
      [open + 86400, 102, -6],
    ]),
  )
  const read = (t, scope = 'eth') => tape.series(input(t, { scope }))
  assert.equal(read(open).totals.delta, 2)
  assert.equal(read(cash).bars.at(-1).cvd, 9)
  assert.equal(read(cash - 1, 'rth').bars.length, 0)
  assert.equal(read(cash, 'rth').bars[0].cvd, 10)
  assert.equal(read(at10 - 1, 'hour').totals.delta, 11)
  assert.equal(read(at10, 'hour').totals.delta, -7)
  assert.equal(read(close, 'rth').totals.delta, 15)
  assert.equal(read(close).totals.delta, 18)
  assert.equal(read(close + 3500).totals.delta, 18)
  assert.equal(read(open + 86400).bars[0].cvd, -6)
  assert.equal(read(open + 86400, 'rth').bars.length, 0)
  const daily = tape.series({ ...input(close - 1), bar: 86400 })
  assert.deepEqual(deltaView(daily), [[open, 18, 18, 40, 8]])
  const some = tape.series({ ...input(close - 1), bar: 14400 })
  assert.equal(some.bars[0].time, open)
  assert.equal(some.bars.at(-1).time, bucket(close - 1, 14400, 'MNQ'))
})

test('quarter tick grouping, inclusive diagonal thresholds, exact neighbors, no zero denominator or gap signals', async () => {
  const tape = createTape()
  await tape.restore(
    'NQ',
    csv([
      [cash, 101, 60],
      [cash, 100.25, 12],
      [cash, 100, -4],
      [cash, 100.25, -21],
      [cash, 100.5, 7],
      [cash, 101.25, 90],
      [cash, 99.75, 1],
    ]),
  )
  const read = (o) => tape.footprint(input(cash, o)).ladder
  const p = read()
  assert.deepEqual(
    p.rows.map((r) => [r.low, r.buyImbalance, r.sellImbalance]),
    [
      [101.25, false, false],
      [101, false, false],
      [100.5, false, false],
      [100.25, true, true],
      [100, false, false],
      [99.75, false, false],
    ],
  )
  assert.equal(p.poc, 101.25)
  assert.equal(p.peak, 90)
  assert.equal(p.rows.at(-1).last, true)
  assert.equal(read({ threshold: 13 }).rows[3].buyImbalance, false)
  assert.ok(read({ ratio: 4 }).rows.every((r) => !r.buyImbalance && !r.sellImbalance))
  const grouped = read({ ticks: 4 })
  assert.deepEqual(
    grouped.rows.map((r) => [r.low, r.high, r.buy, r.sell, r.delta, r.volume, r.trades]),
    [
      [101, 101.75, 150, 0, 150, 150, 2],
      [100, 100.75, 19, 25, -6, 44, 4],
      [99, 99.75, 1, 0, 1, 1, 1],
    ],
  )
  assert.equal(grouped.rows[0].buyImbalance, true)
  assert.equal(grouped.rows[1].sellImbalance, false)
})

test('stacked diagonal imbalances require consecutive levels and disappear when the opposite grows', async () => {
  for (const sign of [1, -1]) {
    const tape = createTape()
    const trades = []
    for (const n of [0, 1, 2, 3, 7, 8]) {
      trades.push(
        [cash, 100 + (sign * n) / 4, -sign * 4],
        [cash, 100 + (sign * (n + 1)) / 4, sign * 12],
      )
    }
    trades.push([cash + 1, 100 + (sign * 2) / 4, -sign * 4])
    await tape.restore('NQ', csv(trades))
    const read = (at) => tape.footprint(input(at)).ladder.rows
    const count = (rows) => rows.filter((r) => (sign === 1 ? r.buyStack : r.sellStack)).length
    const original = read(cash)
    assert.equal(count(original), 4)
    assert.equal(count(read(cash + 1)), 0)
    assert.equal(count(original), 4)
    assert.equal(count(read(cash)), 4)
  }
})

test('NQ and MNQ never share price levels or fall back to estimates, even with no coverage', async () => {
  const tape = createTape({ detail: () => assert.fail('wrong source') })
  const request = (source, at = cash) =>
    input(at, { source }, { feed: () => assert.fail('wrong feed') })
  assert.match(tape.series(request('NQ')).status, /Import/)
  await tape.restore('NQ', csv([[cash, 19000, 2]]))
  await tape.restore('MNQ', csv([[cash, 18000, -9]], 'MNQ'))
  for (const [source, price, delta] of [
    ['MNQ', 18000, -9],
    ['NQ', 19000, 2],
    ['MNQ', 18000, -9],
  ]) {
    const p = tape.footprint(request(source))
    assert.equal(p.symbol, source)
    assert.equal(p.estimated, false)
    assert.equal(p.ladder.rows.length, 1)
    assert.equal(p.ladder.price, price)
    assert.equal(p.totals.delta, delta)
    assert.equal(tape.series(request(source, cash + 86400)).bars.length, 0)
    assert.deepEqual(tape.series({ ...request(source), symbol: 'MES' }).bars, [])
    assert.deepEqual(tape.series({ ...request(source), symbol: 'NQ' }).bars, [])
  }
  assert.equal(tapeSettings({ tape: { source: 'estimate', study: 'trades' } }).study, 'off')
  assert.equal(tapeSettings({ tape: { source: 'NQ', study: 'trades' } }).study, 'trades')
})

test('Alltra estimates sign the 1s body at its close, retain dojis, suppress trade count and avoid unseen highs', () => {
  const tape = createTape()
  const request = (n, opts = {}) =>
    input(
      cash + n,
      { source: 'estimate', scope: 'rth', ...opts },
      {
        feed: (k) => {
          assert.equal(k, 'MNQ')
          return seconds
        },
        prints: true,
      },
    )
  const p = tape.footprint(request(3))
  assert.equal(p.estimated, true)
  assert.match(p.label, /estimate/)
  assert.equal(p.symbol, 'MNQ')
  assert.equal(p.recent, undefined)
  assert.deepEqual(deltaView(p), [[cash, 2, 2, 18, null]])
  assert.deepEqual(p.totals, { volume: 18, buy: 8, sell: 6, neutral: 4, delta: 2, trades: null })
  assert.deepEqual(
    p.ladder.rows.map((r) => [r.low, r.delta, r.volume, r.trades]),
    [
      [100.25, 8, 12, null],
      [100, -6, 6, null],
    ],
  )
  assert.equal(p.observations, 3)
  assert.equal(p.end - p.start, 4)
  assert.deepEqual(deltaView(tape.series(request(60))), [
    [cash, 2, 2, 18, null],
    [cash + 60, 10, 12, 10, null],
  ])
  assert.equal(tape.footprint(request(2, { bar: 1 })).ladder.rows.length, 0)
  assert.equal(tape.footprint(request(2, { minSize: 5 })).totals.volume, 8)
  const changed = seconds.slice()
  changed[11] = 33
  assert.equal(tape.series({ ...request(1), feed: () => changed }).totals.volume, 37)
  assert.equal(tape.series(request(1)).totals.volume, 12)
})

test('minute replay loads 1s detail once, caps before the next minute, retries failed pages and handles late results', async () => {
  const calls = []
  const pending = []
  let notifications = 0
  const tape = createTape({
    detail: (...args) => {
      calls.push(args)
      return new Promise((resolve, reject) => pending.push({ resolve, reject }))
    },
    refresh: () => notifications++,
  })
  const read = (at) =>
    tape.series({
      s: { base: 60 },
      symbol: 'MNQ',
      now: () => at,
      feed: () => assert.fail('Do not consume minute OHLCV'),
    })
  assert.match(read(cash).status, /Loading/)
  assert.equal(read(cash).bars.length, 0)
  assert.deepEqual(calls, [['MNQ', open, close]])
  pending[0].resolve(seconds)
  await Promise.resolve()
  const ready = read(cash)
  assert.deepEqual(deltaView(ready), [
    [cash - 60, -7, -7, 7, null],
    [cash, 2, -5, 18, null],
  ])
  assert.equal(ready.last, cash + 3)
  assert.equal(notifications, 1)
  assert.equal(read(cash + 60).totals.volume, 1034)
  assert.deepEqual(read(cash), ready)
  assert.equal(calls.length, 1)
  read(cash + 86400)
  pending[1].reject(Error('Failed'))
  await Promise.resolve()
  assert.equal(read(cash + 86400).retry, true)
  tape.retry()
  read(cash + 86400)
  read(cash + 172800)
  read(cash + 259200)
  const count = notifications
  pending[2].resolve(seconds)
  await Promise.resolve()
  assert.equal(notifications, count)
  pending[4].resolve(new Int32Array())
  await Promise.resolve()
  assert.match(read(cash + 259200).status, /No MNQ seconds/)
  assert.equal(read(cash + 259200).bars.length, 0)
  pending[3].resolve(seconds)
  await Promise.resolve()
  assert.deepEqual(read(cash + 259200).bars, [])
})

test('incremental replay agrees with direct aggregation through random rewinds and timeframe changes', async () => {
  const tape = createTape()
  const trades = Array.from({ length: 2000 }, (_, i) => [
    cash + Math.floor(i * 1.7),
    18500 + (i % 13) * 0.25,
    (i % 2 ? -1 : 1) * (1 + (i % 19)),
    '.123456789',
  ])
  await tape.restore('NQ', csv(trades))
  for (const step of [1, 60, 300, 14400]) {
    const minSize = 4
    for (const n of [0, 5, 50, 365, 800, 2300, 2100, 2350, 3570, 30, 61]) {
      const current = tape.footprint(
        input(cash + n, { minSize, ladder: 'range' }, { bar: step, prints: true }),
      )
      const through = trades.filter(([t, , q]) => t <= cash + n && Math.abs(q) >= minSize)
      const byTime = new Map()
      let cvd = 0
      for (const [t, , q] of through) {
        const key = bucket(t, step, 'MNQ')
        const r = byTime.get(key) || [key, 0, 0, 0, 0]
        r[1] += q
        r[2] = cvd += q
        r[3] += Math.abs(q)
        r[4]++
        byTime.set(key, r)
      }
      assert.deepEqual(deltaView(current), [...byTime.values()])
      assert.deepEqual(
        current.recent.map((r) => [r.time, r.price, r.side * r.size]),
        through
          .slice(-100)
          .reverse()
          .map((t) => t.slice(0, 3)),
      )
      assert.equal(current.totals.delta, cvd)
      assert.equal(
        current.ladder.rows.reduce((total, row) => total + row.delta, 0),
        cvd,
      )
      assert.equal(
        current.ladder.rows.reduce((total, row) => total + row.trades, 0),
        through.length,
      )
    }
  }
})
