import test from 'node:test'
import assert from 'node:assert/strict'
import { cutoffDay } from '../src/end-calendar.js'
import {
  adjustTime,
  dateAvailability,
  moveStartDay,
  sessionFields,
  sessionMarkets,
} from '../src/session-design.js'

test('market chooser keeps the resolution where possible and excludes hidden feeds', () => {
  const hidden = new Set(['MNQ-60', 'NQ-1', 'GBPJPY-60'])
  const choices = sessionMarkets(
    [
      'pair-60',
      'pair-1',
      'MNQ-1',
      'MNQ-60',
      'MES-1',
      'MES-60',
      'GBPJPY-60',
      'EURUSD-60',
      'BTCUSDT-60',
      'NQ-1',
      'NQ-60',
    ],
    'pair-60',
    (id) => !hidden.has(id),
  )
  assert.deepEqual(
    choices.map(({ label, value }) => [label, value]),
    [
      ['MNQ + MES', 'pair-60'],
      ['MNQ', 'MNQ-1'],
      ['MES', 'MES-60'],
      ['NQ', 'NQ-60'],
      ['EUR/USD', 'EURUSD-60'],
      ['BTC/USDT', 'BTCUSDT-60'],
    ],
  )
  assert.deepEqual(choices[1].intervals, ['1'])
  assert.deepEqual(choices[3].intervals, ['60'])
  assert.equal(choices[4].group, 'Forex')
  assert.equal(choices[5].group, 'Crypto')
})

test('a late second archive joins its instrument, never reviving a hidden market', () => {
  const ids = ['pair-60', 'NQ-60', 'EURUSD-60', 'NQ-1']
  const choices = sessionMarkets(ids, 'NQ-1', (id) => !id.startsWith('pair-'))
  assert.deepEqual(
    choices.map((item) => item.value),
    ['NQ-1', 'EURUSD-60'],
  )
  assert.deepEqual(
    sessionMarkets(ids, 'pair-1', () => false),
    [],
  )
})

test('start calendar arrows skip holes, preserve week boundaries and clamp to data', () => {
  const [mon, wed, fri, nextMon, nextWed] = [
    '2026-12-07',
    '2026-12-09',
    '2026-12-11',
    '2026-12-14',
    '2026-12-16',
  ].map(cutoffDay)
  const dates = [mon, wed, fri, nextMon, nextWed]
  assert.equal(moveStartDay(dates, wed, 'ArrowLeft'), mon)
  assert.equal(moveStartDay(dates, fri, 'ArrowRight'), nextMon)
  assert.equal(moveStartDay(dates, wed, 'ArrowDown'), nextWed)
  assert.equal(moveStartDay(dates, nextMon, 'ArrowUp'), mon)
  assert.equal(moveStartDay(dates, wed, 'Home'), mon)
  assert.equal(moveStartDay(dates, wed, 'End'), fri)
  assert.equal(moveStartDay(dates, mon, 'ArrowLeft'), mon)
  assert.equal(moveStartDay(dates, nextWed, 'ArrowRight'), nextWed)
  assert.equal(moveStartDay(dates, nextWed, 'Enter'), null)
})

test('month and year navigation handles leap years, closed month-ends and gaps', () => {
  const dates = [
    '2024-01-31',
    '2024-02-29',
    '2025-02-28',
    '2026-01-31',
    '2026-02-27',
    '2026-03-02',
  ].map(cutoffDay)
  const [jan, leap, year, end, fri, mon] = dates
  assert.equal(moveStartDay(dates, jan, 'PageDown'), leap)
  assert.equal(moveStartDay(dates, leap, 'PageDown', true), year)
  assert.equal(moveStartDay(dates, end, 'PageDown'), fri)
  assert.equal(moveStartDay(dates, year, 'PageUp'), leap)
  assert.equal(moveStartDay(dates, mon, 'PageDown'), mon)
  assert.equal(moveStartDay([fri], fri, 'PageUp', true), fri)
})

test('calendar separates closed dates from archive boundaries and shows exact session hours', () => {
  const first = cutoffDay('2026-12-18')
  const last = first + 2
  const coverage = new Map([
    [first, [first * 86400, first * 86400 + 16 * 3600]],
    [last, [last * 86400 + 18 * 3600, last * 86400 + 86399]],
  ])
  const label = (n, zone = 'ET') => dateAvailability(n, coverage, first, last, zone)
  assert.equal(label(first - 1), 'History starts 18 Dec 2026')
  assert.equal(label(first, 'UTC'), '00:00:00 – 16:00:00 UTC')
  assert.equal(label(first + 1), 'No bars for this market')
  assert.equal(label(last), '18:00:00 – 23:59:59 ET')
  assert.equal(label(last + 1), 'History ends 20 Dec 2026')
})

test('time control wraps only the selected segment without rolling the replay date', () => {
  assert.equal(adjustTime('23:47:03', 0, 1), '00:47:03')
  assert.equal(adjustTime('09:00:00', 1, -1), '09:59:00')
  assert.equal(adjustTime('09:59:59', 2, 1), '09:59:00')
  assert.equal(adjustTime('09:30:07', 2, -7), '09:30:00')
})

test('the replay fields keep the native value models hidden and all actions non-submitting', () => {
  const html = sessionFields('<option value="pair-1">Paired</option>')
  for (const id of ['source', 'date', 'time', 'endDate'])
    assert.match(html, new RegExp('id="' + id + '"[^>]*hidden'))
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
  assert.equal(ids.length, new Set(ids).size)
  for (const id of [
    'toggleStart',
    'startDays',
    'toggleEnd',
    'endDays',
    'toggleTime',
    'sessionMarkets',
    'firstBar',
    'lastBar',
    'prevDate',
    'nextDate',
    'clearEnd',
    'pickerZone',
    'endHint',
  ])
    assert.ok(ids.includes(id), id)
  for (const [button] of html.matchAll(/<button[^>]+>/g)) assert.match(button, /type="button"/)
  assert.equal([...html.matchAll(/role="spinbutton"/g)].length, 3)
})
