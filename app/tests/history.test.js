import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { available, nearest, nextOpen, windowAt } from '../src/history.js'
import {
  bucket,
  afterBucket,
  series,
  lower,
  bar,
  day,
  account,
  skipFlat,
  place,
  processBar,
} from '../src/engine.js'

const seconds = (s) => Date.parse(s + 'Z') / 1000
test('next open skips the weekend, evening-only dates and the end of the archive', () => {
  const fri = seconds('2025-01-03T09:30:00')
  const mon = fri + 3 * 86400
  const d = Math.floor(fri / 86400)
  const dates = new Map([
    [d, [fri - 300, fri + 300]],
    [d + 2, [mon - 15 * 3600, mon - 11 * 3600]],
    [d + 3, [mon - 3600, mon + 3600]],
  ])
  assert.equal(nextOpen(dates, fri - 1), fri)
  assert.equal(nextOpen(dates, fri), mon)
  assert.throws(() => nextOpen(dates, mon))
})
test('skipping flat days carries the prop account and matches the regular close', () => {
  const t = seconds('2025-01-03T09:30:00')
  for (const mode of ['EOD', 'Intraday', 'Static', 'Classic']) {
    const a = account({ mode, classic: mode === 'Classic' })
    const step = (a, time, end = false) =>
      processBar(a, { time, symbol: 'MES', open: 100, low: 100, high: 110, close: 105 }, end)
    place(a, { symbol: 'MES', qty: 1, dir: 1, sl: 0, tp: 10 })
    assert.throws(() => skipFlat(a, t, t + 86400))
    step(a, t)
    const expected = structuredClone(a)
    step(expected, t + 20000, true)
    step(expected, t + 3 * 86400)
    skipFlat(a, t, t + 3 * 86400)
    assert.deepEqual(a, expected)
    assert.equal(a.trades.length, 1)
    assert.equal(Object.keys(a.pnl).length, 1)
    assert.throws(() => skipFlat(a, t + 3 * 86400, t))
    assert.throws(() => skipFlat(a, t, t + 86400))
    place(a, { symbol: 'MES', qty: 1, dir: 1, sl: 0, tp: 0 })
    step(a, t + 3 * 86400 + 60)
    assert(a.open)
    assert.throws(() => skipFlat(a, t + 3 * 86400 + 60, t + 4 * 86400))
  }
})
test('daily, weekly and calendar-month bars start at the exchange evening open', () => {
  const leap = seconds('2024-02-29T17:59:59')
  assert.equal(afterBucket(leap, 2592000), leap + 1)
  assert.equal(bucket(leap, 2592000), seconds('2024-01-31T18:00:00'))
  assert.equal(afterBucket(leap + 1, 2592000), seconds('2024-03-31T18:00:00'))
  const monday = seconds('2025-01-06T09:30:00')
  const sunday = seconds('2025-01-05T18:00:00')
  assert.equal(bucket(monday, 604800), sunday)
  assert.equal(bucket(monday, 86400), sunday)
  assert.equal(bucket(monday, 14400), seconds('2025-01-06T06:00:00'))
  assert.equal(day(monday), day(sunday))
})
test('date picker excludes nonoverlapping ranges without inventing timestamps', () => {
  const index = {
    'MNQ-60': { days: { 5: [100, 300], 6: [330, 349], 8: [900, 950] } },
    'MES-60': { days: { 5: [150, 450], 6: [350, 400], 9: [1000, 1230] } },
  }
  const dates = available(index, 'pair-60')
  assert.deepEqual([...dates], [[5, [150, 300]]])
  assert.equal(nearest(dates, 9 * 86400), 5)
  assert.equal(available(index, 'MES-60').size, 3)
  assert.equal(available(index, 'pair-1').size, 0)
})
