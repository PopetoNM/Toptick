import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deltaHelp, deltaReader, deltaStep } from '../src/delta-studies.js'
import { DAY, WEEK, MONTH } from '../src/intervals.js'
import { getIndicators, indicatorTitle } from '../src/indicators.js'
import { bucket, series } from '../src/engine.js'

const packed = (...rows) =>
  Float64Array.from(
    rows.flatMap(([t, o, c, volume]) => [
      t,
      o * 100,
      Math.max(o, c) * 100,
      Math.min(o, c) * 100,
      c * 100,
      volume,
    ]),
  )
const candle = (time, open, high, low, close) => ({ time, open, high, low, close })
const time = (iso) => Date.parse(iso + 'Z') / 1000
const t = time('2026-03-16T10:00')

test('auto intrabars and compatible overrides follow chart and replay resolution', () => {
  assert.deepEqual(
    [1, 7, 45, 60, 420, 3600, DAY, 2 * DAY, WEEK, MONTH].map((tf) => deltaStep(tf, 0, 1)),
    [1, 1, 1, 60, 60, 60, 300, 3600, 3600, 3600],
  )
  assert.equal(deltaStep(60, 1, 1), 1)
  assert.equal(deltaStep(60, 1, 60), 60)
  assert.equal(deltaStep(45, 30, 1), 1)
  assert.equal(deltaStep(420, 300, 60), 60)
  assert.equal(deltaStep(DAY, 900, 60), 900)
  assert.equal(deltaStep(60, 900, 60), 60)
})

test('volume delta wicks track the running extremes, CVD carries only the close', () => {
  const feed = packed(
    [t, 100, 101, 4],
    [t + 2, 101, 99, 10],
    [t + 3, 99, 100, 8],
    [t + 5, 100, 101, 3],
    [t + 6, 101, 98, 4],
  )
  const delta = deltaReader({ feed }, 'MNQ', 5, 1, null, t)
  const cvd = deltaReader({ feed }, 'MNQ', 5, 1, DAY, t)
  for (const read of [delta, cvd]) assert.deepEqual(read(t, t + 100), candle(t, 0, 4, -6, 2))
  assert.deepEqual(delta(t + 5, t + 6), candle(t + 5, 0, 3, -1, -1))
  assert.deepEqual(cvd(t + 5, t + 6), candle(t + 5, 2, 5, 1, 1))
})

test('price direction of a flat intrabar uses previous close then previous direction, including across a clipped chart', () => {
  const feed = packed(
    [t, 100, 100, 20],
    [t + 1, 100, 101, 4],
    [t + 2, 101, 101, 2],
    [t + 3, 101, 101, 5],
    [t + 4, 99, 99, 6],
    [t + 5, 99, 99, 7],
    [t + 6, 104, 104, 8],
  )
  const read = deltaReader({ feed }, 'MNQ', 1, 1, null, t)
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map((i) => read(t + i, t + 6).close),
    [0, 4, 2, 5, -6, -7, 8],
  )
  for (const [i, v] of [
    [3, 5],
    [5, -7],
  ]) {
    const trimmed = deltaReader({ feed }, 'MNQ', 1, 1, null, t + i)
    assert.equal(trimmed(t + i, t + 6).close, v)
  }
})

test('a provisional sub-bar can flip sign without leaving a wick, counting twice or reading the future', () => {
  const feed = packed(
    [t, 100, 101, 4],
    [t + 1, 101, 99, 3],
    [t + 3, 99, 100, 1],
    [t + 4, 100, 101, 1],
    [t + 5, 101, 100, 2],
    [t + 7, 100, 102, 3],
    [t + 8, 102, 99, 10],
    [t + 10, 100, 101, 2000],
  )
  const read = deltaReader({ feed }, 'MNQ', 10, 5, DAY, t)
  assert.deepEqual(read(t, t), candle(t, 0, 4, 0, 4))
  assert.deepEqual(read(t, t + 1.9), candle(t, 0, 0, -7, -7))
  assert.deepEqual(read(t, t + 3), candle(t, 0, 0, 0, 0))
  assert.deepEqual(read(t, t + 5), candle(t, 0, 9, 0, 7))
  assert.deepEqual(read(t, t + 7), candle(t, 0, 14, 0, 14))
  for (let i = 0; i < 3; i++) assert.deepEqual(read(t, t + 8), candle(t, 0, 9, -6, -6))
  assert.deepEqual(read(t + 10, t + 10), candle(t + 10, -6, 1994, -6, 1994))
})

test('CVD resets at futures, UTC, hourly, weekly and calendar boundaries, including after a trading gap', () => {
  for (const [symbol, reset, boundary] of [
    ['MNQ', DAY, '2026-03-16T18:00'],
    ['BTCUSDT', DAY, '2026-03-17T00:00'],
    ['EURUSD', 3600, '2026-03-17T07:00'],
    ['NQ', WEEK, '2026-03-15T18:00'],
    ['MES', MONTH, '2026-02-28T18:00'],
    ['NQ', 3 * MONTH, '2026-03-31T18:00'],
    ['NQ', 12 * MONTH, '2026-12-31T18:00'],
  ]) {
    const at = time(boundary)
    const feed = packed([at - 1800, 100, 101, 10], [at - 600, 101, 100, 3], [at + 120, 100, 100, 4])
    const read = deltaReader({ feed, base: 60 }, symbol, 60, 60, reset, at - 600)
    assert.deepEqual(read(at - 600, at - 600), candle(at - 600, 10, 10, 7, 7), boundary)
    assert.deepEqual(read(at + 120, at + 120), candle(at + 120, 0, 0, -4, -4), boundary)
  }
})

test('merge loaded context exactly once, omitting overlapping records and unavailable fine history', () => {
  const history = {
    hours: packed([t - 7200, 10, 11, 100], [t - 3600, 100, 200, 1e6]),
    minutes: packed(
      [t - 3600, 10, 11, 10],
      [t - 120, 11, 10, 2],
      [t - 60, 10, 11, 1e6],
      [t, 10, 11, 1e6],
    ),
    feed: packed([t - 25, 12, 11, 3], [t, 11, 10, 1], [t + 3, 10, 12, 2]),
  }
  const minutes = deltaReader(history, 'MNQ', 60, 60, DAY, t - 7200)
  assert.deepEqual(minutes(t - 7200, t), { time: t - 7200 })
  assert.deepEqual(minutes(t - 3600, t), candle(t - 3600, 0, 10, 0, 10))
  assert.deepEqual(minutes(t, t + 3), candle(t, 5, 8, 5, 8))
  const seconds = deltaReader(history, 'MNQ', 60, 1, DAY, t - 120)
  assert.deepEqual(seconds(t - 120, t), { time: t - 120 })
  assert.deepEqual(seconds(t, t + 3), candle(t, -3, -2, -4, -2))
  const hours = deltaReader(history, 'MNQ', 3600, 3600, DAY, t)
  assert.deepEqual(hours(t, t + 3), candle(t, 115, 118, 115, 118))
})

test('fractional volumes retain sign, and equal BTC amounts cancel to exact zero', () => {
  const feed = packed([t, 10, 11, 0.1], [t + 1, 11, 12, 0.2], [t + 2, 12, 11, 0.3])
  const read = deltaReader({ feed }, 'BTCUSDT', 5, 1, null, t)
  assert.deepEqual(read(t, t + 2), candle(t, 0, 0.3, 0, 0))
  assert.equal(deltaReader({ feed }, 'EURUSD', 1, 1, null, t + 2)(t + 2, t + 2).close, -0.3)
  assert.match(deltaHelp('delta', 'EURUSD'), /bid volume/)
  assert.match(deltaHelp('cvd', 'NQ'), /18:00 ET/)
  assert.match(deltaHelp('cvd', 'BTCUSDT'), /00:00 UTC/)
})

test('settings handle malformed saved timeframes and resolve the two studies independently', () => {
  const indicators = { MNQ: [{ type: 'delta' }, { type: 'cvd', resetPeriod: -3, intrabar: '1s' }] }
  assert.deepEqual(getIndicators({ indicators }, 'MNQ'), indicators.MNQ)
  assert.deepEqual(getIndicators({ indicators }, 'MES'), [])
  assert.match(indicatorTitle(indicators.MNQ[1], {}, 'MNQ'), /CVD.*1D$/)
  assert.match(indicatorTitle(indicators.MNQ[0], {}, 'MNQ'), /^Volume Delta$/)
})

test('incremental values match an independent full aggregation across a session and a custom 7m boundary', () => {
  const start = time('2026-03-16T17:43')
  const feed = packed(
    ...Array.from({ length: 3166 }, (_, i) => [
      start + i,
      100 + (i % 7),
      100 + ((i * 17) % 9),
      1 + (i % 34),
    ]).filter((_, i) => i % 17 !== 0),
  )
  for (const tf of [15, 60, 420, 900]) {
    const step = deltaStep(tf, 0, 1)
    const read = deltaReader({ feed }, 'MNQ', tf, step, DAY, bucket(start, tf, 'MNQ'))
    for (let now = start + 1; now < start + 3166; now += 137) {
      const rows = series(feed, now, step, 5000, 'MNQ')
      let total = 0,
        prev,
        sign = 0,
        current,
        period
      for (const r of rows) {
        const key = bucket(r.time, tf, 'MNQ')
        const next = bucket(key, DAY, 'MNQ')
        if (next !== period) total = 0
        period = next
        if (current?.time !== key) current = candle(key, total, total, total, total)
        sign = Math.sign(r.close - r.open) || Math.sign(r.close - prev) || sign
        prev = r.close
        total += sign * r.volume
        current.high = Math.max(current.high, total)
        current.low = Math.min(current.low, total)
        current.close = total
      }
      assert.deepEqual(read(current.time, now), current)
    }
  }
})
