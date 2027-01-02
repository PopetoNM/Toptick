const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { calendar, calendarURL, parseCalendar } = require('../calendar.cjs')
const now = Date.parse('2027-01-01T22:00:00Z') / 1000
const csv =
  [
    'id,date,time,datetime,region_code,event,period_hint,actual,previous,consensus,forecast,actual_revised',
    '10,2019-01-02,01:30 PM,2019-01-02 13:30:00,US,Test CPI,,2%,1%,3%,4%,0',
    '11,2020-07-07,12:30 PM,2020-07-07 12:30:00.000,US,"Claims, Initial",,10,20,\\N,9,0',
    '12,2026-12-30,02:00 AM,2026-12-30 02:00:00,US,Example Auction,,0,1,2,3,0',
    '13,2026-12-30,Tentative,\\N,US,"Example ""Q""",,0,1,2,3,0',
    '14,2026-12-31,All day,\\N,US,Bank Holiday,,,,,,0',
    '15,2027-01-01,11:30 PM,2027-01-01 23:30:00,US,Future,,99,0,0,0,0',
  ].join('\r\n') + '\r\n'
test('reference export ET, missing releases, consensus, estimate, date rollover, filters and cutoff', () => {
  const events = parseCalendar(csv, now)
  assert.equal(events.length, 5)
  assert.deepEqual(events[0], {
    id: 'lse_10',
    date: '2019-01-02',
    time: '08:30',
    title: 'Test CPI',
    impact: 'high',
    actual: '2%',
    previous: '1%',
    forecast: '3%',
  })
  assert.equal(events[1].time, '08:30')
  assert.equal(events[1].forecast, '9')
  assert.equal(events[1].impact, 'medium')
  assert.equal(events[2].date, '2026-12-29')
  assert.equal(events[2].actual, '0')
  assert.equal(events[3].title, 'Example "Q"')
  assert.equal(events[3].time, null)
  assert.equal(events[4].impact, 'holiday')
  assert.equal(events[4].time, 'All day')
  assert.match(calendarURL(now), /country=US&from=2019-01-01&to=2027-01-01&format=csv$/)
  assert.match(calendarURL(Date.parse('2031-02-01Z') / 1000), /from=2021-02-02/)
})
test('reject stale, malformed, duplicate and foreign data as one change', () => {
  for (const [a, b] of [
    ['US,', 'UK,'],
    ['2019-01-02', '2019-02-30'],
    ['12:30:00', '25:30:00'],
    ['10,2019', '11,2019'],
    ['event,', 'unknown,'],
    ['1%,3%', '1%,3%,4%'],
  ])
    assert.throws(() => parseCalendar(csv.replace(a, b), now))
  assert.throws(() => parseCalendar(csv, now + 3600 * 24 * 60))
})
test('fixed URL, no credentials in URL, redirect refusal, rate limits and data validation', async (t) => {
  const real = global.fetch
  t.after(() => {
    global.fetch = real
  })
  const key = 'synthetic-key'
  const headers = {
    'content-type': 'text/csv',
    'x-checksum-sha256': createHash('sha256').update(csv).digest('hex'),
    'x-export-rows': '6',
  }
  global.fetch = async (url, options) => {
    assert.equal(url, calendarURL(now))
    assert.equal(options.headers['X-API-Key'], key)
    assert.equal(options.redirect, 'error')
    return new Response(csv, { headers })
  }
  assert.equal((await calendar(now, key)).length, 5)
  for (const [name, value] of [
    ['content-type', 'text/html'],
    ['content-length', '20'],
    ['x-export-rows', '7'],
    ['x-checksum-sha256', 'bad'],
  ]) {
    global.fetch = async () => new Response(csv, { headers: { ...headers, [name]: value } })
    await assert.rejects(calendar(now, key))
  }
  global.fetch = async () => new Response(null, { status: 429, headers: { 'retry-after': '315' } })
  await assert.rejects(calendar(now, key), { retry: 315 })
})
