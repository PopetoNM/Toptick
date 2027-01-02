import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerWeeklyNews } from '../src/news.js'
import { importNews, newsForDay, visibleNews } from '../src/news.js'

const et = (day, time = '00:00') => Date.parse(day + 'T' + time + ':00Z') / 1000
const markers = (day, s = {}) => newsForDay(s, et(day) / 86400)
const released = (day, s = {}) => visibleNews(s, day, et(day) + 86400)
const csv = 'date,time,currency,impact,event,actual,forecast,previous\r\n'

// Generated records exercise every month without including upstream data.
const archive = {}
for (let year = 2019; year <= 2026; year++)
  for (let month = 1; month <= 12; month++) {
    const day = year + '-' + String(month).padStart(2, '0') + '-02'
    archive[day] = [
      [null, 'medium', 'No time', '9', '3', '2', 'calendar'],
      ['08:30', 'high', 'Example', '7', '5', '4', 'calendar'],
    ]
  }
archive['2026-07-09'] = [['08:30', 'low', 'Unemployment Claims', 'TEST', '', '', 'calendar']]
archive['2026-11-05'] = [['08:30', 'high', 'Unemployment Claims', '7K', '9K', '5K', 'calendar']]
registerWeeklyNews(archive)
test('all replay months exercise ET releases without bundled records', () => {
  for (const [day, rows] of Object.entries(archive)) {
    assert.equal(markers(day).length, 1)
    assert.equal(markers(day)[0].time, et(day, '08:30'))
    assert.equal(released(day).length, rows.length)
  }
})
test('release boundary, rewind and browsing future days do not expose actuals or revisions', () => {
  const day = '2026-11-05'
  const time = et(day, '08:30')
  const values = (through) => {
    const { actual, previous, forecast } = visibleNews({}, day, through).find(
      (e) => e.title === 'Unemployment Claims',
    )
    return [actual, previous, forecast]
  }
  assert.deepEqual(values(et(day) - 1), ['', '', ''])
  assert.deepEqual(values(time - 1), ['', '', '9K'])
  assert.deepEqual(values(time), ['7K', '5K', '9K'])
  assert.deepEqual(values(time + 1), ['7K', '5K', '9K'])
  assert.deepEqual(values(time - 1), ['', '', '9K'])
})

test('every release hides results until its exact ET boundary, including untimed entries', () => {
  for (const [day, rows] of Object.entries(archive)) {
    for (const [i, [time, , , actual, , previous]] of rows.entries()) {
      const boundary = time?.includes(':') ? et(day, time) : et(day) + 86400
      const hidden = visibleNews({}, day, boundary - 1)[i]
      const revealed = visibleNews({}, day, boundary)[i]
      assert.deepEqual([hidden.released, hidden.actual, hidden.previous], [false, '', ''])
      assert.deepEqual(
        [revealed.released, revealed.actual, revealed.previous],
        [true, actual, previous],
      )
    }
  }
})

test('local CSV and JSON overlays deduplicate and preserve simultaneous reports, numeric zero and quoted titles', () => {
  const day = '2026-07-09'
  const first = importNews(
    '\ufeff' +
      csv +
      '2026-07-09,08:30,USD,High,unemployment  claims,223K,,\r\n' +
      '2026-07-09,08:30,USD,Medium,"Other, ""quoted""",0,1.0%,−1.0%\r\n',
  )
  const item = {
    date: day,
    time: '08:30',
    currency: 'usd',
    impact: 'low',
    event: 'Unemployment Claims',
    actual: 0,
  }
  const next = importNews(JSON.stringify([item, item]), first)
  const s = { newsImports: JSON.parse(JSON.stringify(next)) }
  assert.equal(next[day].length, 2)
  assert.equal(first[day][0][3], '223K')
  assert.equal(released(day)[0].actual, 'TEST')
  const rows = released(day, s).filter((e) => e.hhmm === '08:30')
  assert.equal(rows.length, 2)
  assert.equal(rows[0].title, 'Other, "quoted"')
  assert.equal(rows[1].source, 'local')
  assert.equal(rows[1].actual, '0')
  assert.equal(rows[1].previous, '')
  assert.equal(markers(day, s).length, markers(day).length + 1)
  s.newsImpacts = ['medium']
  assert.deepEqual(markers(day, s), [
    { time: et(day, '08:30'), impact: 'medium', title: rows[0].title },
  ])
  assert.deepEqual(released(day, s), [rows[0]])
  s.newsImpacts = []
  assert.deepEqual(markers(day, s), [])
  assert.deepEqual(released(day, s), [])
})

test('local timestamps distinguish explicit midnight, unknown time, and all-day events', () => {
  const day = '2027-01-04'
  const s = {
    newsImports: importNews(
      csv +
        '2027-01-04,,USD,medium,No time,5,4,3\n' +
        '2027-01-04,00:00,USD,low,Midnight,0,2,4\n' +
        '2027-01-04,All day,USD,holiday,Closed,,,\n',
    ),
  }
  assert.deepEqual(markers(day, s), [{ time: et(day), impact: 'low', title: 'Midnight' }])
  const entries = visibleNews(s, day, et(day))
  assert.equal(entries.find((e) => e.title === 'No time').actual, '')
  assert.equal(entries.find((e) => e.title === 'Midnight').actual, '0')
  assert.equal(released(day, s).find((e) => e.title === 'No time').actual, '5')
})

test('invalid input rejects the entire file without mutating earlier imports', () => {
  const good = '2026-07-09,08:30,USD,high,Claims,3,2,1'
  const current = importNews(csv + good)
  const before = structuredClone(current)
  for (const bad of [
    '',
    '[]',
    '{}',
    'not,csv',
    '[null]',
    '[[1]]',
    '[{"date":"2026-07-09"}]',
    csv + good + '\n' + good.replace('08:30', '8:30'),
    csv + good.replace('08:30', '24:00'),
    csv + good.replace('2026-07-09', '2026-02-29'),
    csv + good.replace('08:30', '13:30Z'),
    csv + good.replace('USD', 'EUR'),
    csv + good.replace('high', 'unknown'),
    csv + good.replace('high', 'holiday'),
    csv + good.replace('Claims', ''),
    csv + good.replace('Claims', '"Incomplete'),
    csv + good.replace('Claims', 'Additional,comma'),
    csv.replace('actual', 'event') + good,
    csv.replace('actual', '__proto__') + good,
    csv + good.replace('Claims', 'a'.repeat(161)),
    'x'.repeat(5242881),
  ]) {
    assert.throws(() => importNews(bad, current))
    assert.deepEqual(current, before)
  }
})
