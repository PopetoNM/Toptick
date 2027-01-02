import test from 'node:test'
import assert from 'node:assert/strict'
import { createTape, tapeSettings } from '../src/tape-flow.js'
import { flowChoices, attachFlowStudy } from '../src/flow-study.js'

const midnight = Date.UTC(2025, 2, 10) / 1000
const day = midnight / 86400
const cash = midnight + 34200
const open = midnight - 21600
const settle = () => new Promise((resolve) => setImmediate(resolve))
function pack(rows) {
  const ints = rows.flat()
  const data = Buffer.alloc(ints.length * 4)
  ints.forEach((value, i) => data.writeInt32LE(value, 4 * i))
  return data.toString('base64')
}
function bridge(t, read) {
  const original = globalThis.window
  const calls = []
  function postMessage(message) {
    calls.push(message)
    return read(message.days[0])
  }
  globalThis.window = { webkit: { messageHandlers: { lseTicks: { postMessage } } } }
  t.after(() => {
    if (original) globalThis.window = original
    else delete globalThis.window
  })
  return calls
}
function input(at, options = {}) {
  return {
    s: { active: 'NQ', source: 'NQ-1', base: 1, tape: { scope: 'rth', bar: 1, ...options } },
    symbol: 'NQ',
    now: () => at,
    feed: () => assert.fail('LSE must never fall back to candles'),
    prints: true,
  }
}
const trades = pack([
  [cash - 1, 0, 11000, 50],
  [cash, 11, 10000, 2],
  [cash, 11, 10025, 3],
  [cash, 11, 10025, 3],
  [cash, 11, 10000, 5],
  [cash, 999999999, 10000, 4],
  [cash + 1, 0, 10025, 1],
  [cash + 2, 1, 10025, 8],
  [cash + 3, 0, 20000, 999],
])

test('NQ-1 keeps exact prints, ties, quantity, VWAP and the exclusive second cutoff on rewind', async (t) => {
  const calls = bridge(t, async () => trades)
  const tape = createTape()
  const read = (at, options) => tape.footprint(input(at, options))
  assert.match(read(cash - 1).status, /09:30/)
  assert.equal(calls.length, 0)
  assert.match(read(cash).status, /Loading/)
  assert.deepEqual(tape.series(input(cash)).bars, [])
  await settle()
  const first = read(cash)
  assert.equal(first.status, '')
  assert.equal(first.estimated, false)
  assert.equal(first.tickRule, true)
  assert.match(first.label, /London Strategic Edge/)
  assert.deepEqual(
    [first.first, first.last, first.end, first.observations],
    [cash, cash, cash + 1, 5],
  )
  assert.deepEqual(first.totals, { volume: 17, trades: 5, buy: 6, sell: 9, neutral: 2, delta: -3 })
  assert.deepEqual(
    first.recent.map((p) => [p.nanos, p.price, p.size, p.side]),
    [
      [999999999, 100, 4, -1],
      [11, 100, 5, -1],
      [11, 100.25, 3, 1],
      [11, 100.25, 3, 1],
      [11, 100, 2, 0],
    ],
  )
  const bar = first.bars[0]
  assert.equal(bar.tradeVwap, 1701.5 / 17)
  assert.equal(bar.buyVwap, 100.25)
  assert.equal(bar.sellVwap, 100)
  assert.deepEqual(
    first.ladder.rows.map((r) => [r.low, r.volume, r.trades]),
    [
      [100.25, 6, 2],
      [100, 11, 3],
    ],
  )
  const next = read(cash + 2)
  assert.deepEqual(
    next.bars.map((r) => [r.delta, r.cvd]),
    [
      [-3, -3],
      [1, -2],
      [8, 6],
    ],
  )
  assert.equal(next.ladder.delta, 8)
  assert.equal(next.totals.volume, 26)
  assert.equal(read(cash + 2, { bar: 60 }).bars[0].volume, 26)
  assert.equal(read(cash + 3).totals.volume, 1025)
  assert.deepEqual(read(cash), first)
  assert.deepEqual(calls, [{ action: 'tape', days: [day] }])
})

test('only the last 100 prints are shown and later trades never mutate an earlier snapshot', async (t) => {
  const rows = Array.from({ length: 225 }, (_, i) => [
    cash + Math.floor(i / 75),
    i,
    10000 + (i % 3) * 25,
    1,
  ])
  bridge(t, async () => pack(rows))
  const tape = createTape()
  const read = (offset) => tape.series(input(cash + offset))
  read(0)
  await settle()
  const first = read(0)
  const later = read(2)
  assert.equal(later.totals.trades, 225)
  assert.deepEqual(
    later.recent.map((p) => p.nanos),
    Array.from({ length: 100 }, (_, i) => 224 - i),
  )
  assert.equal(first.recent[0].nanos, 74)
  assert.deepEqual(read(0), first)
})

test('tick rule carries through excluded small trades, pinned bars, clusters and range', async (t) => {
  bridge(t, async () => trades)
  const tape = createTape()
  const read = (ladder, time) =>
    tape.footprint({ ...input(cash + 2, { minSize: 4, ladder }), time })
  read('range')
  await settle()
  const all = read('range')
  assert.equal(all.observations, 7)
  assert.deepEqual(all.totals, { volume: 17, trades: 3, buy: 8, sell: 9, neutral: 0, delta: -1 })
  assert.equal(all.ladder.delta, -1)
  assert.equal(all.ladder.poc, 100)
  assert.deepEqual(
    all.recent.map((p) => p.side),
    [1, -1, -1],
  )
  assert.equal(read('bar', cash).ladder.delta, -9)
  assert.equal(read('bar', cash + 1).ladder.rows.length, 0)
  assert.equal(read('bar', cash + 2).ladder.delta, 8)
  assert.equal(read('bar', cash + 3).ladder, undefined)
  assert.deepEqual(
    read('clusters').ladder.columns.map((c) => c.delta),
    [-9, 0, 8],
  )
})

test('ETH loads only intersecting calendar days, carries direction over midnight and resets at 18:00', async (t) => {
  const evening = pack([
    [open - 1, 0, 9900, 200],
    [open, 0, 10000, 2],
    [midnight - 1, 999999999, 10025, 3],
  ])
  const morning = pack([
    [midnight, 0, 10025, 4],
    [midnight + 1, 0, 10000, 5],
    [midnight + 61200, 0, 10100, 600],
    [midnight + 64800, 0, 9950, 7],
  ])
  const calls = bridge(t, async (d) => (d === day - 1 ? evening : morning))
  const tape = createTape()
  const read = (at, scope = 'eth') => tape.footprint(input(at, { scope }))
  read(midnight - 1)
  await settle()
  assert.equal(read(midnight - 1).totals.volume, 5)
  assert.deepEqual(calls, [{ action: 'tape', days: [day - 1] }])
  assert.match(read(midnight).status, /Loading/)
  assert.deepEqual(read(midnight).bars, [])
  await settle()
  const result = read(midnight)
  assert.equal(result.totals.delta, 7)
  assert.equal(result.ladder.delta, 4)
  assert.deepEqual(
    result.recent.map((p) => p.size),
    [4, 3, 2],
  )
  assert.equal(read(midnight, 'hour').totals.neutral, 4)
  assert.equal(read(midnight + 61200).totals.volume, 14)
  assert.equal(read(midnight + 64800).totals.neutral, 7)
  assert.deepEqual(read(midnight), result)
  assert.deepEqual(calls[1], { action: 'tape', days: [day] })
  assert.equal(calls.length, 2)
})

test('two-page cache bounds in-flight reads, rejects stale responses and re-reads evicted days', async (t) => {
  const pending = []
  const calls = bridge(t, () => new Promise((resolve) => pending.push(resolve)))
  let refreshes = 0
  const tape = createTape({ refresh: () => refreshes++ })
  const read = (n) => tape.series(input(cash + n * 86400))
  for (const n of [0, 1, 2, 3, 4, 4]) assert.match(read(n).status, /Loading/)
  assert.equal(calls.length, 2)
  pending[1]('invalid')
  pending[0](trades)
  await settle()
  assert.equal(refreshes, 0)
  assert.deepEqual(
    calls.map((m) => m.days),
    [[day], [day + 1], [day + 3], [day + 4]],
  )
  pending[3](pack([[cash + 4 * 86400, 0, 10000, 7]]))
  pending[2]('')
  await settle()
  assert.equal(refreshes, 2)
  assert.equal(read(4).totals.volume, 7)
  assert.match(read(3).status, /No London Strategic Edge trades/)
  assert.match(read(0).status, /Loading/)
  assert.equal(calls.length, 5)
  pending[4](trades)
  await settle()
  assert.equal(read(0).totals.volume, 17)
})

test('an absent native reader fails clearly and never uses candle estimates', async () => {
  const tape = createTape()
  const read = () => tape.series(input(cash))
  read()
  await settle()
  const failure = read()
  assert.match(failure.status, /London Strategic Edge tick reader is unavailable/)
  assert.equal(failure.retry, true)
  assert.deepEqual(failure.bars, [])
})

test('read errors and malformed pages expose no partial data, retry preserves the good page', async (t) => {
  const bad = [
    null,
    '!!!!',
    pack([[cash, 0, 10000]]),
    pack([[cash - 86400, 0, 10000, 3]]),
    pack([[cash, 1e9, 10000, 3]]),
    pack([[cash, 0, 10001, 3]]),
    pack([[cash, 0, 10000, 0]]),
    pack([
      [cash, 2, 10000, 1],
      [cash, 1, 10000, 1],
    ]),
  ]
  let rejected = false
  const calls = bridge(t, async (d) => {
    if (d === day - 1) return pack([[open, 0, 10000, 2]])
    if (!rejected) {
      rejected = true
      throw Error('disk error')
    }
    return bad.length ? bad.shift() : trades
  })
  const tape = createTape()
  const read = () => tape.footprint(input(cash, { scope: 'eth' }))
  const failures = bad.length + 1
  for (let i = 0; i < failures; i++) {
    assert.match(read().status, /Loading/)
    await settle()
    const result = read()
    assert.equal(result.retry, true)
    assert.match(result.status, /London Strategic Edge.*2025-03-10.*Retry/)
    assert.equal(result.ladder, undefined)
    assert.equal(result.totals.volume, 0)
    tape.retry()
  }
  read()
  await settle()
  assert.equal(read().totals.volume, 69)
  assert.equal(calls.filter((m) => m.days[0] === day - 1).length, 1)
})

test('NQ-1 honors explicit CSV and keeps NQ-60 and MNQ independent', async (t) => {
  const calls = bridge(t, async () => trades)
  const tape = createTape()
  await tape.restore('NQ', {
    text: 'timestamp,price,qty,side,symbol\n2025-03-10 09:30:00,150,9,SELL,NQ\n2025-03-10 09:30:01,151,1,BUY,NQ',
  })
  const csv = tape.series(input(cash, { source: 'NQ' }))
  assert.equal(csv.label, 'NQ · Trade CSV')
  assert.equal(csv.tickRule, false)
  assert.equal(csv.totals.delta, -9)
  const candles = Int32Array.of(cash, 10000, 10025, 10000, 10025, 77)
  for (const [symbol, source, base] of [
    ['NQ', 'NQ-60', 60],
    ['MNQ', 'MNQ-1', 1],
  ]) {
    const s = { source, base, tape: { source: 'lse', bar: 1 } }
    const result = tape.series({ s, symbol, feed: () => candles, now: () => cash })
    assert.equal(result.estimated, true)
    assert.equal(result.totals.volume, 77)
    assert.equal(result.totals.trades, null)
    assert.equal(result.frame, base)
  }
  assert.equal(calls.length, 0)
  const native = input(cash, { source: 'estimate', study: 'tradeVwap' })
  assert.equal(tapeSettings(native.s).source, 'lse')
  assert.equal(tapeSettings(native.s).study, 'tradeVwap')
  tape.series(native)
  await settle()
  assert.equal(tape.series(native).totals.volume, 17)
  assert.deepEqual(tape.series(input(cash, { source: 'NQ' })), csv)
  assert.equal(calls.length, 1)
})

test('study menu and chart label only directional LSE studies as tick-rule estimates', async (t) => {
  bridge(t, async () => trades)
  const req = input(cash, { study: 'delta' })
  const choices = flowChoices(req.s)
  for (const key of ['volume', 'cumVolume', 'trades', 'avgTrade', 'tradeVwap'])
    assert.doesNotMatch(choices[key], /estimate/i)
  for (const key of [
    'delta',
    'cvd',
    'deltaPct',
    'buy',
    'sell',
    'buyPct',
    'sellPct',
    'buyVwap',
    'sellVwap',
  ])
    assert.match(choices[key], /tick-rule estimate/i)
  const tag = { dataset: {}, style: {}, remove() {} }
  const original = globalThis.document
  globalThis.document = { createElement: () => tag }
  t.after(() => {
    if (original) globalThis.document = original
    else delete globalThis.document
  })
  const chart = {
    panes: () => [{ getStretchFactor: () => 1, setStretchFactor: (n) => assert.equal(n, 1) }],
    removeSeries() {},
    addSeries: () => ({
      setData() {},
      applyOptions() {},
      createPriceLine() {},
      getPane: () => ({ setStretchFactor() {}, getHTMLElement() {} }),
    }),
  }
  const view = attachFlowStudy(
    chart,
    { dataset: {}, append() {} },
    { ...req, tape: createTape() },
    req.s,
    'NQ',
  )
  const draw = () => view.update([{ time: cash }], 1, {})
  draw()
  assert.match(tag.textContent, /Loading/)
  await settle()
  draw()
  assert.match(tag.textContent, /Bar delta.*Tick-rule estimate.*London Strategic Edge.*-3/)
  assert.equal(tag.dataset.source, 'lse')
  req.s.tape.study = 'tradeVwap'
  draw()
  assert.match(tag.textContent, /Trade VWAP.*London Strategic Edge/)
  assert.doesNotMatch(tag.textContent, /estimate|CSV|CME/i)
  assert.equal(+tag.dataset.value, 1701.5 / 17)
  view.destroy()
})
