import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { createBTCFlow, mountBTC } from '../src/btc-flow.js'
import { decodeRows } from '../src/history.js'

const symbol = 'BTCUSDT'
const day = 86400
const start = Date.UTC(2025, 2, 9) / 1000
const rows = [
  [start, 5000000001, 5000000000, 100],
  [start + 60, 2, 5, 4],
  [start + 180, 0, 0, 0],
  [start + 600, 400000000, 0, 120],
]

function pack(records) {
  // Exercise an unaligned Uint8Array slice, not just stand-alone ArrayBuffers.
  const raw = Buffer.alloc(24 * records.length + 5).subarray(3, -2)
  records.forEach(([time, buy, sell, trades], i) => {
    raw.writeInt32LE(time, i * 24)
    raw.writeBigUInt64LE(BigInt(buy), i * 24 + 4)
    raw.writeBigUInt64LE(BigInt(sell), i * 24 + 12)
    raw.writeUInt32LE(trades, i * 24 + 20)
  })
  return raw
}

function prices(records) {
  return Float64Array.from(
    records.flatMap(([t, buy, sell]) => [t, 100, 100, 100, 100, (buy + sell) / 1e8]),
  )
}
function input(data, t = start, bar = 60) {
  return { s: { base: 60 }, symbol, now: () => t, bar, feed: (k) => k === symbol && data }
}

test('one asynchronous day read serves panel and chart with exact, immutable, revealed BTC bars', async () => {
  const data = prices([[start - 60, 99, 99, 1], ...rows, [start + day, 100, 200, 1]])
  const reads = []
  let refreshed = 0
  const tape = createBTCFlow({
    read: async (d) => {
      reads.push(d)
      return pack(rows)
    },
    refresh: () => refreshed++,
  })
  const series = (seconds, frame) => tape.series(input(data, start + seconds, frame))
  assert.match(series(0).status, /Loading/)
  assert.deepEqual(series(0, 300).bars, [])
  await Promise.resolve()
  assert.deepEqual(reads, [start / day])
  assert.equal(refreshed, 1)
  const first = series(0, 300)
  assert.equal(first.status, '')
  assert.equal(first.estimated, false)
  assert.equal(first.symbol, symbol)
  assert.match(first.label, /Binance spot/)
  assert.deepEqual(first.bars, [
    {
      time: start,
      buy: 50.00000001,
      sell: 50,
      volume: 100.00000001,
      neutral: 0,
      delta: 1e-8,
      cvd: 1e-8,
      trades: 100,
    },
  ])
  const next = series(60, 300)
  assert.deepEqual(next.bars, [
    {
      time: start,
      buy: 50.00000003,
      sell: 50.00000005,
      volume: 100.00000008,
      neutral: 0,
      delta: -2e-8,
      cvd: -2e-8,
      trades: 104,
    },
  ])
  assert.equal(first.bars[0].cvd, 1e-8)
  assert.equal(series(60, 300).bars, next.bars)
  const minutes = series(600)
  assert.deepEqual(
    minutes.bars.map(({ time, delta, cvd, trades }) => [time - start, delta, cvd, trades]),
    [
      [0, 1e-8, 1e-8, 100],
      [60, -3e-8, -2e-8, 4],
      [180, 0, -2e-8, 0],
      [600, 4, 3.99999998, 120],
    ],
  )
  assert.deepEqual(
    series(600, 300).bars.map((b) => b.time),
    [start, start + 600],
  )
  assert.equal(series(600, day).bars[0].trades, 224)
  assert.equal(series(0, day).bars[0].trades, 100)
  assert.deepEqual(series(0, 300), first)
  assert.deepEqual(series(600), minutes)
  assert.deepEqual(reads, [start / day])
})

test('only revealed timestamps and volumes are joined, including after feed replacement and rewind', async () => {
  const tape = createBTCFlow({ read: async () => pack(rows) })
  const data = prices(rows)
  data[11] += 1e-8
  const first = input(data)
  const next = input(data, start + 60)
  tape.series(first)
  await Promise.resolve()
  assert.equal(tape.series(first).bars.length, 1)
  assert.match(tape.series(next).status, /volume/)
  assert.deepEqual(tape.series(next).bars, [])
  assert.equal(tape.series(input(prices(rows), start + 60)).bars.length, 2)
  assert.equal(tape.series(first).bars.length, 1)
  for (const bad of [
    rows.slice(1),
    rows.slice(0, 1),
    [rows[0], rows[0], ...rows.slice(2)],
    [rows[0], [start + 120, 2, 5, 4], ...rows.slice(2)],
  ]) {
    const result = tape.series(input(prices(bad), start + 180))
    assert.match(result.status, /minutes/)
    assert.deepEqual(result.bars, [])
  }
})

test('malformed, wrong-day, duplicate, out-of-order and unsafe records fail closed', async () => {
  for (const [raw, pattern] of [
    [pack(rows).subarray(1), /Invalid/],
    [pack([]), /Invalid/],
    [pack([[start - 60, 1, 1, 2]]), /UTC day/],
    [pack([...rows, [start + day, 1, 1, 2]]), /UTC day/],
    [pack([[start + 1, 1, 1, 2]]), /timestamps/],
    [pack([rows[0], rows[0]]), /Duplicate/],
    [pack([rows[1], rows[0]]), /unordered/],
    [pack([[start, 2 ** 53, 1, 2]]), /volume/],
    [pack([[start, 5000000001, 5000000000, 0]]), /trade count/],
  ]) {
    const tape = createBTCFlow({ read: async () => raw })
    const args = input(prices(rows))
    tape.series(args)
    await Promise.resolve()
    const result = tape.series(args)
    assert.match(result.status, pattern)
    assert.deepEqual(result.bars, [])
  }
})

test('midnight resets CVD and out-of-order reads never substitute another UTC day', async () => {
  const next = [start + day, 1, 13, 2]
  const data = prices([...rows, next])
  const pending = new Map()
  const tape = createBTCFlow({
    read: (d) => new Promise((resolve) => pending.set(d, resolve)),
  })
  const yesterday = input(data, start + 600)
  const today = input(data, start + day)
  tape.series(yesterday)
  tape.series(today)
  pending.get(start / day + 1)(pack([next]))
  await Promise.resolve()
  const current = tape.series(today)
  assert.equal(current.bars.length, 1)
  assert.equal(current.bars[0].cvd, -12e-8)
  assert.match(tape.series(yesterday).status, /Loading/)
  pending.get(start / day)(pack(rows))
  await Promise.resolve()
  assert.equal(tape.series(yesterday).bars.at(-1).cvd, 3.99999998)
  assert.deepEqual(tape.series(today), current)
})

test('unsupported sources and frames avoid reads, failure can be retried explicitly', async () => {
  let calls = 0
  const tape = createBTCFlow({
    read: async () => {
      if (++calls === 1) throw Error('Read failed')
      return pack(rows)
    },
  })
  const args = input(prices(rows))
  for (const opts of [{ symbol: 'MNQ' }, { bar: 1 }, { bar: 604800 }, { s: { base: 1 } }])
    assert.ok(tape.series({ ...args, ...opts }).status)
  assert.equal(calls, 0)
  tape.series(args)
  await Promise.resolve()
  assert.equal(tape.series(args).retry, true)
  assert.equal(calls, 1)
  tape.retry()
  tape.series(args)
  await Promise.resolve()
  assert.equal(tape.series(args).bars.length, 1)
  assert.equal(calls, 2)
})

test('Trades panel shows exact minute and UTC day values and preserves unrelated tape settings', async () => {
  const controls = {},
    fields = {}
  const root = {
    querySelector: (key) => (controls[key] ??= {}),
    querySelectorAll: function (selector) {
      assert.equal(selector, '[data-btc]')
      return Array.from(
        this.innerHTML.matchAll(/data-btc="([^"]+)"/g),
        ([, btc]) => (fields[btc] = { dataset: { btc } }),
      )
    },
  }
  const tape = createBTCFlow({ read: async () => pack(rows) })
  const args = input(prices(rows))
  const s = { base: 60, hideStudies: true, tape: { source: 'estimate', study: 'trades' } }
  let t = start,
    changes = 0
  mountBTC(root, { ...args, symbol: 'EURUSD', tape })
  assert.equal(root.innerHTML, undefined)
  const update = mountBTC(root, { ...args, s, now: () => t, changed: () => changes++, tape })
  assert.match(root.innerHTML, /Binance spot/)
  assert.match(root.innerHTML, /00:00 UTC/)
  assert.doesNotMatch(root.innerHTML, /footprint|estimate/i)
  assert.equal(controls.select.value, 'trades')
  assert.equal(controls['.btc-values'].hidden, true)
  await Promise.resolve()
  assert.equal(controls['.btc-values'].hidden, false)
  assert.equal(fields.delta.textContent, '+0.00000001')
  t += 60
  update()
  assert.equal(fields.delta.textContent, '-0.00000003')
  assert.equal(fields.cvd.textContent, '-0.00000002')
  assert.equal(fields.trades.textContent, '4')
  assert.equal(fields['day-trades'].textContent, '104')
  t = start + 120
  update()
  assert.match(fields.coverage.textContent, /2 of 3.*Gaps/)
  t = start + day
  update()
  assert.equal(controls['.btc-values'].hidden, true)
  assert.equal(fields.trades.textContent, '')
  await Promise.resolve()
  assert.match(controls['.btc-status'].textContent, /UTC day/)
  assert.equal(controls.button.hidden, false)
  t = start + 60
  update()
  assert.equal(controls.button.hidden, true)
  assert.equal(fields.trades.textContent, '4')
  for (const study of ['delta', 'cvd', 'volume', 'trades', 'off']) {
    controls.select.value = study
    controls.select.onchange()
    assert.deepEqual(s.tape, { source: 'estimate', study })
    assert.equal(s.hideStudies, false)
  }
  assert.equal(changes, 5)
  update.destroy()
  assert.equal(controls.select.onchange, null)
  t = start
  update()
  assert.equal(fields.trades.textContent, '4')
})
