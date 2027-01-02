import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describeRange,
  projectRange,
  zoomPriceRange,
  visiblePriceOverlap,
} from '../src/chart-range.js'

const start = Date.UTC(2026, 11, 7, 9, 0) / 1000
const tape = (step, length, first = start) => Array.from({ length }, (_, i) => first + i * step)
const minutes = tape(60, 120)
const five = tape(300, 24)
const project = (source, tf, range, dest, step) =>
  projectRange(dest, step, 'MNQ', describeRange(source, tf, 'MNQ', range), true)
const near = (a, b) => {
  for (const key of ['from', 'to'])
    assert.ok(Math.abs(a[key] - b[key]) < 0.00001, JSON.stringify({ a, b }))
}

test('linking preserves exact zoom, right padding and fractional movement on like intervals', () => {
  const range = { from: 80.25, to: 130.4 }
  near(project(minutes, 60, range, minutes, 60), range)
  near(project(minutes, 60, range, minutes.slice(8), 60), { from: 72.25, to: 122.4 })
})

test('cross-interval pan projects time edges in either direction and leaves grid sync opt-in', () => {
  const range = { from: 10.5, to: 54.25 }
  const out = project(minutes, 60, range, five, 300)
  near(out, { from: 2.1, to: 10.05 })
  near(project(five, 300, out, minutes, 60), range)
  assert.equal(projectRange(five, 300, 'MNQ', describeRange(minutes, 60, 'MNQ', range)), undefined)
})

test('linked replay preserves relative whitespace and maps the incomplete final candle', () => {
  const tape = minutes.slice(0, 116)
  const range = { from: 56, to: 130 }
  const out = project(tape, 60, range, five, 300)
  near(out, { from: 11.2, to: 26.2 })
  near(project(five, 300, out, tape, 60), range)
})

test('weekends and intraday gaps consume no chart space', () => {
  const monday = start + 3 * 86400
  const thin = [...minutes.slice(0, 30), ...tape(60, 30, monday)]
  const coarse = [...five.slice(0, 6), ...tape(300, 6, monday)]
  near(project(thin, 60, { from: 20, to: 49 }, coarse, 300), { from: 4, to: 9 })
  near(project(coarse, 300, { from: 4, to: 9 }, thin, 60), { from: 20, to: 49 })
})

test('empty charts, very short ranges and non-overlapping history are safe to link', () => {
  assert.equal(describeRange([], 60, 'MNQ', { from: 1, to: 2 }), undefined)
  assert.equal(project(five, 300, { from: 1, to: 2 }, [], 60), undefined)
  const limited = project(minutes, 60, { from: 3, to: 6 }, five.slice(5), 300)
  assert.ok(limited.from <= 0 && limited.to >= 1)
  const tiny = project(minutes, 60, { from: 6, to: 7 }, five, 300)
  assert.ok(tiny.to - tiny.from >= 1)
})

test('switching from a distant day to seconds stays inside the available history', () => {
  const earlier = tape(86400, 50, start - 60 * 86400)
  const seconds = tape(1, 1200)
  near(project(earlier, 86400, { from: 6, to: 35 }, seconds, 1), { from: 0, to: 1199 })
})

test('anchored zoom scales prices around the exact cursor and reverses without drift', () => {
  const original = { from: 21740, to: 21800 }
  for (const price of [21736, 21740, 21769.25, 21800, 21804]) {
    const closer = zoomPriceRange(original, price, 9, 13.5, 0.25)
    assert.equal(closer.to - closer.from, 40)
    assert.ok(Math.abs((price - closer.from) / 40 - (price - original.from) / 60) < 1e-10)
    near(zoomPriceRange(closer, price, 13.5, 9, 0.25), original)
  }
})
test('price zoom respects the tick floor, finite input and clamped horizontal zoom', () => {
  const r = { from: 10, to: 11 }
  for (const p of [null, NaN, Infinity]) assert.equal(zoomPriceRange(r, p, 1, 2, 0.25), undefined)
  assert.equal(zoomPriceRange(r, 10, 1, 1, 0.25), undefined)
  assert.equal(zoomPriceRange(r, 10, 1, 2, 0.25), undefined)
  near(zoomPriceRange({ from: 9, to: 12 }, 10.5, 1, 6, 0.25), { from: 10, to: 11 })
  near(zoomPriceRange(r, 10.5, 2, 1, 0.25), { from: 9.5, to: 11.5 })
})
test('horizontal pan recovers an empty price view, ignoring offscreen candles', () => {
  const prices = { from: 91, to: 94 }
  const rows = [
    { low: 89, high: 91 },
    { low: 120, high: 126 },
    { low: 99, high: 110 },
  ]
  assert(visiblePriceOverlap(rows, { from: -2, to: 1 }, prices))
  assert(!visiblePriceOverlap(rows, { from: 1, to: 8 }, prices))
  assert(visiblePriceOverlap(rows, { from: 3, to: 6 }, prices))
})
