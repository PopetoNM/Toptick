import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cursorLabel,
  tickLabel,
  calendarLabel,
  matchTime,
  assignFrame,
  linkFrames,
} from '../src/chart-time.js'
const time = (stamp) => Date.parse(stamp + 'Z') / 1000
test('New York time axis uses month names and trading date, including year boundaries', () => {
  const t = time('2026-07-12T18:00:00')
  assert.equal(calendarLabel(t, true), 'Sun 12 Jul 2026')
  assert.equal(tickLabel(t, 2, 86400), '13 Jul')
  assert.equal(cursorLabel(t, 86400), 'Mon 13 Jul ’26')
  assert.equal(cursorLabel(t, 60), 'Sun 12 Jul ’26  18:00')
  assert.equal(cursorLabel(t + 7, 1), 'Sun 12 Jul ’26  18:00:07')
  assert.equal(tickLabel(t, 4, 1), '18:00:00')
  const jan = time('2025-12-31T18:00:00')
  assert.equal(cursorLabel(jan, 2592000), 'Jan 2026')
  assert.equal(tickLabel(jan, 1, 2592000), 'Jan 2026')
})
test('paired hover maps timestamps across intervals without looking ahead', () => {
  assert.equal(matchTime([60, 120, 180], 145, 60), 1)
  assert.equal(matchTime([1, 4, 9], 3, 1), 0)
  assert.equal(matchTime([1, 4, 9], 0, 1), -1)
  assert.equal(matchTime([1, 4, 9], 69, 1), -1)
  assert.equal(matchTime([1, 4, 9], null, 1), -1)
})
test('MNQ and MES follow either symbol and restore independent settings on unlink', () => {
  const s = { tf: { MNQ: 86400, MES: 900 }, source: 'pair-1', active: 'MNQ' }
  assignFrame(s, 15)
  assert.deepEqual(s.tf, { MNQ: 15, MES: 15 })
  s.active = 'MES'
  assignFrame(s, 60)
  assert.deepEqual(s.tf, { MNQ: 60, MES: 60 })
  linkFrames(s, false)
  assert.deepEqual(s.tf, { MNQ: 86400, MES: 900 })
  assignFrame(s, 300)
  assert.deepEqual(s.tf, { MNQ: 86400, MES: 300 })
  linkFrames(s, true)
  assert.deepEqual(s.tf, { MNQ: 300, MES: 300 })
})

test('a quiet contract cannot carry yesterday into the 18:00 reopen', () => {
  const t = time('2026-07-12T18:00:00')
  assert.equal(matchTime([t - 1, t + 5], t, 1), -1)
})

import { displayTime } from '../src/chart-time.js'
test('Sofia and UTC time respect the different US and EU DST weekends', () => {
  const open = 'T09:30:00'
  for (const [date, sofia, utc] of [
    ['2025-01-02', 7, 5],
    ['2025-03-17', 6, 4],
    ['2025-04-04', 7, 4],
    ['2025-10-28', 6, 4],
  ]) {
    const t = time(date + open)
    assert.equal(displayTime(t, 'Sofia'), t + sofia * 3600)
    assert.equal(displayTime(t, 'UTC'), t + utc * 3600)
    assert.equal(displayTime(t, 'Chicago'), t - 3600)
    assert.equal(displayTime(t, 'Sofia', 86400), t)
  }
})
