import test from 'node:test'
import assert from 'node:assert/strict'
import { deltaReader, mountDelta } from '../src/delta-studies.js'
import { reportedInput, reportedReader } from '../src/reported-delta.js'
import { createTape } from '../src/tape-engine.js'
import { createBTCFlow } from '../src/btc-flow.js'
import { bucket, clock, date } from '../src/engine.js'
import { DAY, parseInterval } from '../src/intervals.js'

const hour = Date.UTC(2026, 2, 16, 10) / 1000
const tf = parseInterval('7m')
const prices = (entries) =>
  Float64Array.from(entries.flatMap(([t, v]) => [t, 100, 125, 100, 125, v]))
const csv = (entries) => ({
  name: 'synthetic.csv',
  text: [
    'timestamp,price,quantity,side,symbol',
    ...entries.map(([t, v]) =>
      [date(t) + ' ' + clock(t), 25000, Math.abs(v), v > 0 ? 'BUY' : 'SELL', 'MNQ'].join(','),
    ),
  ].join('\n'),
})

for (const source of ['CSV', 'estimate']) {
  test(
    source + ' hourly CVD should carry only post-reset volume from a straddling 7m bar',
    async () => {
      const start = bucket(hour, tf, 'MNQ')
      assert.equal(start, hour - 60)
      const entries = [
        [start, 100],
        [hour, 7],
        [start + tf, 3],
      ]
      const tape = createTape()
      await tape.restore('MNQ', csv(entries))
      const history = { tape, base: 60, feed: prices(entries) }
      const input = reportedInput(history, 'MNQ', { deltaSource: 1 }, tf, hour)
      const read =
        source === 'CSV'
          ? reportedReader('MNQ', tf, 3600, start, 60, input)
          : deltaReader(history, 'MNQ', tf, 60, 3600, start)
      assert.equal(read(start, start, input).close, 100)
      const mixed = read(start, hour, input)
      const next = read(start + tf, start + tf, input)
      assert.deepEqual([mixed.close, next.open, next.close], [7, 7, 10])
    },
  )
}

test('BTC custom 7m chart tape and reported candle should agree, including short final bar', async () => {
  const end = bucket(hour, DAY, 'BTCUSDT') + DAY
  const entries = [
    [end - 120, 4],
    [end - 60, 8],
  ]
  const bytes = Buffer.alloc(entries.length * 24)
  entries.forEach(([t, v], i) => {
    bytes.writeInt32LE(t, i * 24)
    bytes.writeBigUInt64LE(BigInt(v * 1e8), i * 24 + 4)
    bytes.writeUInt32LE(1, i * 24 + 20)
  })
  const tape = createBTCFlow({ read: async () => bytes })
  const history = { tape, base: 60, feed: prices(entries) }
  const symbol = 'BTCUSDT'
  const now = () => end - 60
  const reported = () => reportedInput(history, symbol, { deltaSource: 1 }, tf, now())
  assert.match(reported().status, /Loading/)
  await Promise.resolve()
  const input = reported()
  const start = bucket(now(), tf, symbol)
  const read = reportedReader(symbol, tf, DAY, start, 60, input)
  assert.equal(read(start, end - 120, input).close, 4)
  assert.equal(read(start, now(), input).close, 12)
  const p = tape.series({ s: { base: 60 }, symbol, now, bar: tf, feed: () => history.feed })
  assert.equal(p.status, '')
  assert.equal(p.bars.at(-1).cvd, 12)
})

test('paused chart switches, replacement, failed persistence, removal and rewind', async () => {
  let selected = 'MNQ',
    fail = false,
    points
  const tape = createTape({
    save: async () => {
      if (fail) throw Error('failed save')
    },
  })
  const series = {
    priceScale: () => ({ applyOptions() {} }),
    createPriceLine() {},
    setData(data) {
      points = data.slice()
    },
    update(p) {
      points[points.length - 1] = p
    },
  }
  const feed = prices([
    [hour - 60, 1],
    [hour, 5],
    [hour + 1, 21],
    [hour + 2, 99999],
  ])
  const history = { base: 1, tape, feed, tapeSource: () => selected }
  const pane = mountDelta(
    { addSeries: () => series },
    { type: 'delta', deltaSource: 0, intrabar: 1 },
    1,
    {},
    'MNQ',
    history,
    {},
  )
  const rows = [{ time: hour - 60 }, { time: hour }]
  const check = (v, now = hour, from = 1) => {
    pane.write(rows, from, 0, 60, now)
    assert.equal(points.at(-1).close, v)
  }
  await tape.restore(
    'MNQ',
    csv([
      [hour, 11],
      [hour + 1, -8],
      [hour + 2, 77777],
    ]),
  )
  check(11, hour, 0)
  check(3, hour + 1)
  check(11, hour, 0)
  selected = 'NQ'
  check(5)
  selected = 'MNQ'
  check(11)
  fail = true
  await assert.rejects(tape.replace('MNQ', csv([[hour, 23]])), /failed save/)
  check(11)
  fail = false
  await tape.replace('MNQ', csv([[hour, -4]]))
  check(-4)
  await tape.replace('MNQ', null)
  check(undefined)
  selected = 'estimate'
  check(5)
})

test('tape reversal never returns later bars, footprint, totals or prints', async () => {
  const tape = createTape()
  await tape.restore(
    'MNQ',
    csv([
      [hour, 2],
      [hour + 1, -7],
      [hour + 60, 100],
    ]),
  )
  const query = (t) =>
    tape.footprint({
      symbol: 'MNQ',
      s: { base: 1, tape: { source: 'MNQ' } },
      now: () => t,
      prints: true,
    })
  const first = query(hour)
  assert.equal(query(hour + 60).totals.delta, 95)
  assert.equal(first.bars[0].delta, 2)
  assert.deepEqual(query(hour), first)
  assert.equal(first.ladder.delta, 2)
  assert.deepEqual(
    first.recent.map((p) => p.size),
    [2],
  )
})

test('future observations never change revealed values for custom chart intervals', async () => {
  const entries = Array.from({ length: 1100 }, (_, i) => [hour - 125 + i, 1 + (i % 13)])
  const full = createTape()
  await full.restore('MNQ', csv(entries))
  for (const offset of [0, 1, 7, 59, 61, 239, 420, 709]) {
    const now = hour + offset
    const prefix = entries.filter(([time]) => time <= now)
    const clipped = createTape()
    await clipped.restore('MNQ', csv(prefix))
    for (const frame of [7, 45, 59, 60, 420, 2700, 14400, DAY]) {
      const current = bucket(now, frame, 'MNQ')
      function outputs(rows, tape) {
        const feed = prices(rows)
        const history = { base: 1, tape, feed }
        const input = reportedInput(history, 'MNQ', { deltaSource: 1 }, frame, now)
        const reported = reportedReader('MNQ', frame, DAY, current, 1, input)
        const estimate = deltaReader(history, 'MNQ', frame, frame < 60 ? 1 : 60, DAY, current)
        const result = tape.series({
          s: { base: 1, tape: { source: 'MNQ' } },
          symbol: 'MNQ',
          bar: frame,
          now: () => now,
          prints: true,
        })
        return [reported(current, now, input), estimate(current, now), result]
      }
      assert.deepEqual(outputs(entries, full), outputs(prefix, clipped))
    }
  }
})
