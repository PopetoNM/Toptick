import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { inflateSync } from 'node:zlib'
import {
  afterBucket,
  bucket,
  day,
  incrementalSeries,
  lower,
  series,
  timeline,
} from '../src/engine.js'
import { available, calendarDay, nextOpen, windowAt } from '../src/history.js'

const et = (s) => Date.parse(s + 'Z') / 1000
const tape = (...times) => Int32Array.from(times.flatMap((t) => [t, 100, 125, 75, 100, 1]))
const DAY = 86400

test('a session ends at 18:00 ET even with consecutive prints across the boundary', () => {
  const start = et('2020-03-31T18:00:00')
  for (const step of [1, 60]) {
    const MNQ = tape(start - step, start, start + step, start + 2 * step)
    const MES = tape(start - step, start + step, start + 2 * step)
    const solo = timeline({ MNQ }, step)
    assert.deepEqual([...solo.ends], [0, 3])
    const paired = timeline({ MNQ, MES }, step)
    assert.deepEqual([...paired.ends], [0, 2])
    assert.deepEqual([...paired.times], [start - step, start + step, start + 2 * step])
    assert.equal(series(MNQ, start, DAY).length, 2)
  }
})

test('DST weekends retain the same Sunday evening, Monday open and weekly buckets', () => {
  for (const date of ['2019-11-03', '2020-03-08', '2024-03-10', '2026-11-01']) {
    const sunday = et(date + 'T18:00:00')
    const monday = sunday + 15.5 * 3600
    assert.equal(day(monday), day(sunday))
    assert.equal(day(sunday - 1), day(sunday) - 1)
    assert.equal(bucket(monday, DAY), sunday)
    assert.equal(bucket(monday, 7 * DAY), sunday)
    assert.equal(afterBucket(monday, 7 * DAY), sunday + 7 * DAY)
    assert.equal(afterBucket(monday, 14400), monday + 1800)
    assert.equal(nextOpen(new Map([[calendarDay(monday), [monday - 60, monday]]]), sunday), monday)
  }
})

test('calendar months cross leap days, holidays and year end at 18:00 ET', () => {
  for (const [first, next] of [
    ['2019-12-31', '2020-01-31'],
    ['2020-01-31', '2020-02-29'],
    ['2025-01-31', '2025-02-28'],
    ['2026-11-30', '2026-12-31'],
  ]) {
    const a = et(first + 'T18:00:00')
    const b = et(next + 'T18:00:00')
    assert.equal(bucket(b - 1, 30 * DAY), a)
    assert.equal(afterBucket(a, 30 * DAY), b)
    assert.equal(bucket(b, 30 * DAY), b)
  }
})

test('no future wick or volume on fractional clocks, rewinds or interval changes', () => {
  const t = et('2024-02-29T16:59:57')
  const rows = new Int32Array([
    t,
    100,
    125,
    75,
    100,
    2,
    t + 1,
    125,
    150,
    100,
    150,
    4,
    t + 2,
    150,
    900,
    25,
    275,
    900,
  ])
  const live = incrementalSeries(rows, 1)
  for (const step of [1, 60, 14400, DAY, 7 * DAY, 30 * DAY]) {
    for (const dt of [-0.5, 0, 0.9, 1.99, 2, 0.8]) {
      const known = rows.slice(0, (Math.floor(dt) + 1) * 6)
      const expected = series(known, t + 2, step, 1)
      assert.deepEqual(series(rows, t + dt, step, 1), expected)
      assert.deepEqual(live(t + dt, step), expected)
    }
  }
  assert.deepEqual(live(t + 1.99, 60), [
    { time: t - 57, open: 1, high: 1.5, low: 0.75, close: 1.5, volume: 6 },
  ])
})

test('next 09:30 skips the Jan 9 mourning closure, handles a delayed opening second', () => {
  const jan9 = et('2025-01-09T09:30:00')
  const jan10 = jan9 + DAY
  const days = new Map([
    [calendarDay(jan9), [jan9 - 34200, jan9 + 12 * 3600]],
    [calendarDay(jan10), [jan10 + 3, jan10 + 60]],
  ])
  assert.equal(nextOpen(days, jan9 - 60), jan10)
  assert.throws(() => nextOpen(days, jan10))
})

test('midnight continuation is checked per feed and only across an actual overlap', async (t) => {
  const d = calendarDay(et('2024-03-13T00:00:00'))
  const midnight = (d + 1) * DAY
  const at = (d - 6) * DAY + 36000
  const original = global.window
  t.after(() => {
    if (original === undefined) delete global.window
    else global.window = original
  })
  for (const extra of [0, 1]) {
    const entries = {
      'MNQ-1': {
        [d - 6]: [at],
        [d]: [midnight - 280, midnight - 240],
        [d + 1]: [midnight + 60 + extra, midnight + 250],
      },
      'MES-1': {
        [d - 6]: [at],
        [d]: [midnight - 260, midnight - 60],
        [d + 1]: [midnight + 240, midnight + 250],
      },
    }
    const index = {}
    for (const [key, dates] of Object.entries(entries)) {
      index[key] = { days: {} }
      for (const [date, times] of Object.entries(dates))
        index[key].days[date] = [times[0], times.at(-1), times.length]
    }
    const postMessage = ({ feed, days }) => {
      if (feed.endsWith('-3600')) return ''
      const rows = tape(...days.flatMap((n) => entries[feed][n]))
      return Buffer.from(rows.buffer).toString('base64')
    }
    global.window = { webkit: { messageHandlers: { history: { postMessage } } } }
    const before = await windowAt(index, 'pair-1', at)
    const after = await windowAt(index, 'pair-1', before.times.at(-1))
    const last = before.times.length - 1
    assert.equal(before.ends.has(last), Boolean(extra))
    assert.equal(before.breaks.includes(last), Boolean(extra))
    assert.equal(after.ends.has(lower(after.times, before.times[last])), Boolean(extra))
  }
})
