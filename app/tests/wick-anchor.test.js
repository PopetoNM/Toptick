import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { bucket, series } from '../src/engine.js'
import { wickAnchors, wickTool } from '../src/wick-anchor.js'

const start = Date.UTC(2026, 4, 31, 18) / 1000
const row = (offset, high, low = 96) => [start + offset, 9700, high * 100, low * 100, 9800, 10]
const data = new Int32Array(
  [
    row(0, 100),
    row(10, 101),
    row(24, 105),
    row(26, 105),
    row(30, 103, 92),
    row(50, 108),
    row(60, 109),
  ].flat(),
)
const candle = (end, tf = 60) => series(data, start + end, tf, 1, 'MNQ')[0]
const at = (v) => ({ t: start, v })

test('the first revealed wick remains on its original print across chart intervals', () => {
  const { pin } = wickAnchors('MNQ', data)
  const p = pin(at(105), candle(40), 60, start + 40)
  assert.deepEqual(p, { t: start + 24, v: 105 })
  for (const step of [1, 5, 15, 30, 60, 300, 3600, 14400, 86400]) {
    assert.equal(bucket(p.t, step, 'MNQ'), start + Math.floor(24 / step) * step)
  }
  assert.equal(pin(at(92), candle(40), 60, start + 40).t, start + 30)
  assert.equal(pin(at(108), candle(59), 60, start + 39).t, start)
  assert.equal(pin(at(109), { ...candle(59), high: 109 }, 60, start + 99).t, start)
  assert.deepEqual(pin(at(98), candle(59), 60, start + 59), at(98))
  assert.equal(pin(at(108), undefined, 60, start + 59).t, start)
  assert.deepEqual(JSON.parse(JSON.stringify(p)), p)
  for (const type of ['line', 'ray', 'extended', 'hray', 'arrow', 'fib', 'channel'])
    assert.equal(wickTool(type), true)
  for (const type of ['long', 'short', 'rect', 'brush', 'measure', 'vwap', 'profile'])
    assert.equal(wickTool(type), false)
})

test('older minutes, hourly context, and live seconds do not double count overlapping data', () => {
  const hours = new Int32Array([...row(0, 102), ...row(3600, 110)])
  const minutes = new Int32Array([...row(3600, 103), ...row(3660, 110), ...row(3720, 115)])
  const seconds = new Int32Array([...row(3721, 115), ...row(3731, 121)])
  const { pin } = wickAnchors('MNQ', seconds, minutes, hours)
  const lookup = (high, now) => pin(at(high), { time: start, high, low: 96 }, 86400, start + now).t
  assert.equal(lookup(102, 3599), start)
  assert.equal(lookup(110, 3670), start + 3660)
  assert.equal(lookup(121, 3731), start + 3731)
})
test('forex uses the stored fractional-tick precision', () => {
  const fx = new Float64Array(
    [
      [start, 102, 102.002, 101, 102, 1],
      [start + 60, 102, 102.003, 101, 102, 1],
    ].flat(),
  )
  const { pin } = wickAnchors('EURUSD', fx)
  const high = 1.02003
  assert.equal(pin(at(high), { time: start, high, low: 1.01 }, 300, start + 120).t, start + 60)
})
test('legacy corrections are display-only and require a completed, proven extreme', () => {
  const { legacy } = wickAnchors('MNQ', data)
  const level = (v, text = 'ATH') => ({
    symbol: 'MNQ',
    type: 'line',
    text,
    a: at(v),
    b: { t: start + 90000, v },
  })
  const line = level(109)
  Object.freeze(line.a)
  assert.equal(legacy(line, start + 90000).a.t, start + 60)
  assert.equal(legacy(line, start + 50), line)
  assert.equal(line.a.t, start)
  assert.equal(legacy(level(92, 'ATL'), start + 90000).a.t, start + 30)
  for (const d of [
    level(105),
    level(109, 'manual'),
    { ...line, wickVersion: 1 },
    { ...line, b: { t: start + 90000, v: 105 } },
    { ...line, b: { t: start + 1, v: 109 } },
  ])
    assert.equal(legacy(d, start + 90000), d)
})
