import test from 'node:test'
import assert from 'node:assert/strict'
import { parseInterval, startsInterval, intervalName, frameOptions } from '../src/interval-input.js'
import { bucket, afterBucket, series, shiftBucket, bucketDistance } from '../src/engine.js'

test('typed intervals distinguish minutes, hours, seconds and calendar units', () => {
  for (const [text, step] of Object.entries({
    1: 60,
    90: 5400,
    '7m': 420,
    ' 3 min ': 180,
    '1M': 2592000,
    '1mo': 2592000,
    '1w': 604800,
    '1D': 86400,
    '2H': 7200,
    '10S': 10,
    '45s': 45,
    '6s': 6,
    '2M': 5184000,
    '2d': 172800,
    '4W': 2419200,
    '12M': 31104000,
    '5h': 18000,
    1440: 86400,
  }))
    assert.equal(parseInterval(text), step, text)
  for (const text of [
    '',
    '0',
    '1.5h',
    '-4',
    '7d',
    '60s',
    '5x',
    '5w',
    '0w',
    '1441',
    '25h',
    '13M',
    '1m1s',
    '1e2',
  ])
    assert.equal(parseInterval(text), null, text)
  assert.equal(intervalName(5400), '90 minutes')
  assert.equal(intervalName(7200), '2 hours')
  assert.equal(intervalName(2592000), '1 month')
  const frames = [60, 300, 900]
  assert.deepEqual(frameOptions(frames, 420), [60, 300, 420, 900])
  assert.equal(frameOptions(frames, 900), frames)
})

test('chart digits leave fields, shortcuts, composing text and consumed keys alone', () => {
  assert.equal(startsInterval({ key: '7' }), true)
  for (const key of [
    'ctrlKey',
    'metaKey',
    'altKey',
    'repeat',
    'isComposing',
    'shiftKey',
    'defaultPrevented',
  ])
    assert.equal(startsInterval({ key: '7', [key]: true }), false, key)
  for (const target of [{ isContentEditable: true }, { closest: () => ({}) }])
    assert.equal(startsInterval({ key: '7', target }), false)
  for (const key of ['Enter', 'a', 'F5', '+']) assert.equal(startsInterval({ key }), false)
})

test('custom bars restart at the instrument boundary and never read through the replay cursor', () => {
  for (const [symbol, hour] of [
    ['MNQ', 18],
    ['BTCUSDT', 0],
  ]) {
    const start = Date.UTC(2026, 1, 10, hour) / 1000
    for (const step of [420, 5400, 10800, 18000, 86400]) {
      assert.equal(bucket(start, step, symbol), start)
      assert.equal(afterBucket(start - 1, step, symbol), start)
      for (let t = start; t < start + 86400; t += 60) {
        const open = start + Math.floor((t - start) / step) * step
        assert.equal(bucket(t, step, symbol), open)
        assert.equal(afterBucket(t, step, symbol), Math.min(open + step, start + 86400))
      }
    }
    const rows = [-60, 0, 60, 120].flatMap((t, i) => [start + t, 100, 100, 100, 100, 2 ** i])
    assert.deepEqual(
      series(rows, start + 60, 420, 15, symbol).map((c) => c.volume),
      [1, 6],
    )
  }
})

import {
  DAY,
  WEEK,
  MONTH,
  editIntervals,
  intervalChoices,
  intervalPreferences,
  label,
  presets,
} from '../src/intervals.js'

test('custom intervals and stars survive reload, filter by resolution, and remove independently of the active chart', () => {
  let prefs = editIntervals(undefined, 'add', 420)
  prefs = editIntervals(prefs, 'add', 420)
  prefs = editIntervals(prefs, 'star', 420)
  prefs = editIntervals(prefs, 'star', 7)
  const saved = JSON.parse(JSON.stringify(prefs))
  assert.deepEqual(saved.custom, [7, 420])
  assert.ok(intervalChoices(saved, 1, 60).shortcuts.includes(7))
  const minute = intervalChoices(saved, 60, 60)
  assert.ok(minute.shortcuts.includes(420))
  assert.ok(!minute.all.includes(7))
  prefs = editIntervals(saved, 'remove', 420)
  assert.ok(intervalChoices(prefs, 60, 420).all.includes(420))
  assert.ok(!intervalChoices(prefs, 60, 60).all.includes(420))
  assert.ok(!prefs.favorites.includes(420))
  assert.deepEqual(
    intervalPreferences({
      custom: [null, 15, 7, 90, 90, 420, '7', 420, -1],
      favorites: [90, 7, 7, 120, NaN],
    }),
    { custom: [7, 420], favorites: [7, 120] },
  )
  for (const n of [...presets, 7, 420, 5400, 86400 * 4, 2 * WEEK, 5 * MONTH])
    assert.equal(parseInterval(label(n)), n)
})

test('custom calendar bars use instrument sessions, leap years, Monday weeks and partial periods', () => {
  for (const [symbol, offset] of [
    ['MNQ', 21600],
    ['BTCUSDT', 0],
  ]) {
    const t = (y, m, d) => Date.UTC(y, m - 1, d) / 1000 - offset
    assert.equal(bucket(t(2024, 2, 29), 2 * MONTH, symbol), t(2024, 1, 1))
    assert.equal(afterBucket(t(2024, 2, 29), 2 * MONTH, symbol), t(2024, 3, 1))
    assert.equal(afterBucket(t(2024, 12, 25), 3 * MONTH, symbol), t(2025, 1, 1))
    assert.equal(bucket(t(2024, 12, 31), 12 * MONTH, symbol), t(2024, 1, 1))
    assert.equal(
      new Date((bucket(t(2024, 1, 31), 2 * WEEK, symbol) + offset) * 1000).getUTCDay(),
      1,
    )
    for (const step of [
      7,
      59,
      420,
      5400,
      5 * 3600,
      2 * DAY,
      3 * WEEK,
      3 * MONTH,
      5 * MONTH,
      12 * MONTH,
    ]) {
      const current = bucket(t(2024, 3, 1) - 1, step, symbol)
      assert.equal(shiftBucket(current, step, 1, symbol), afterBucket(current, step, symbol))
      for (const count of [-5000, -13, -1, 0, 1, 37, 5000]) {
        const projected = shiftBucket(current, step, count, symbol)
        assert.equal(bucket(projected, step, symbol), projected)
        assert.equal(bucketDistance(current, projected, step, symbol), count)
        assert.equal(shiftBucket(projected, step, -count, symbol), current)
      }
    }
    const rows = [-2, -1, 0, 6, 7, 8].flatMap((sec, i) => [
      t(2024, 3, 1) + sec,
      100,
      100,
      100,
      100,
      2 ** i,
    ])
    assert.deepEqual(
      series(rows, t(2024, 3, 1) + 7, 7, 15, symbol).map((c) => c.volume),
      [3, 12, 16],
    )
    assert.deepEqual(
      series(rows, t(2024, 3, 1) + 7, 2 * MONTH, 15, symbol).map((c) => c.volume),
      [3, 28],
    )
  }
})
