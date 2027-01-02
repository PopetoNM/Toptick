import test from 'node:test'
import assert from 'node:assert/strict'
import { cutoffDay, shiftMonth } from '../src/end-calendar.js'

test('end dates use archive midnight and reject incomplete or rolled dates', () => {
  for (const value of [
    '',
    '2026-0',
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-07-04T00:00:00Z',
  ])
    assert.ok(Number.isNaN(cutoffDay(value)))
  assert.equal(cutoffDay('2024-02-29'), Date.UTC(2024, 1, 29) / 86400000)
  assert.equal(cutoffDay('2026-03-09') - cutoffDay('2026-03-08'), 1)
})

test('month and year navigation clamp to the final calendar day, including leap years', () => {
  for (const [from, count, to] of [
    ['2024-01-31', 1, '2024-02-29'],
    ['2024-02-29', 12, '2025-02-28'],
    ['2026-03-31', -1, '2026-02-28'],
    ['2026-12-31', 1, '2027-01-31'],
    ['2026-06-04', 1, '2026-07-04'],
  ])
    assert.equal(shiftMonth(cutoffDay(from), count), cutoffDay(to))
})
