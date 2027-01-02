// The same parser runs inside a fresh, isolated JSContext on the Mac. Only the
// native host makes the HTTPS request. Never evaluate data as JavaScript.
'use strict'
const daySeconds = 86400
function check(value) {
  if (!value) throw Error('Invalid economic calendar')
}
function calendarURL(now) {
  check(Number.isSafeInteger(now) && now > 1546300800)
  const date = new Date(now * 1000)
  const end = date.toISOString().slice(0, 10)
  date.setUTCFullYear(date.getUTCFullYear() - 10)
  // Stay within the free rolling window even when a check crosses UTC midnight.
  date.setUTCDate(date.getUTCDate() + 1)
  const start = [date.toISOString().slice(0, 10), '2019-01-01'].sort()[1]
  return (
    'https://download.londonstrategicedge.com/v3/reference/export?dataset=economic_calendar&country=US&from=' +
    start +
    '&to=' +
    end +
    '&format=csv'
  )
}
function fields(line) {
  const values = [],
    cell = /(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/y
  do {
    const m = cell.exec(line)
    check(m && values.length < 64)
    values.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2] === '\\N' ? '' : m[2])
    if (!m[3]) return values
  } while (true)
}
// This endpoint has no impact field. Toptick assigns indicative filters.
// A user's calendar overlay still takes precedence, including its impact.
function impact(title) {
  if (/\b(holiday|market closed|daylight saving)\b/i.test(title)) return 'holiday'
  if (
    /non.?farm|payrolls|unemployment rate|inflation rate|\bcpi\b|\bpce\b|\bfomc\b|fed interest rate|fed chair|\bgdp\b|retail sales|\bism\b|consumer price/i.test(
      title,
    )
  )
    return 'high'
  if (
    /jobless|claims|employment|job openings|\bjolts\b|confidence|sentiment|\bppi\b|\bpmi\b|durable goods|home sales|housing|production|producer price|hourly earnings|\badp\b|fed .*speech/i.test(
      title,
    )
  )
    return 'medium'
  return 'low'
}
function parseCalendar(csv, now) {
  check(typeof csv === 'string' && csv.length > 0 && csv.length <= 33554432)
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  check(lines.length > 1 && lines.length <= 100001)
  const header = fields(lines.shift())
  check(new Set(header).size === header.length)
  const cols = [
    'id',
    'date',
    'time',
    'datetime',
    'region_code',
    'event',
    'period_hint',
    'actual',
    'previous',
    'consensus',
    'forecast',
  ].map((k) => header.indexOf(k))
  check(cols.every((i) => i >= 0))
  const tz = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const et = (seconds) => {
    const p = Object.fromEntries(tz.formatToParts(seconds * 1000).map((v) => [v.type, v.value]))
    return [p.year + '-' + p.month + '-' + p.day, p.hour + ':' + p.minute]
  }
  const today = et(now)[0],
    seen = new Set(),
    byKey = new Map()
  let latest = 0
  for (const line of lines) {
    check(line && line.length <= 4096)
    const row = fields(line)
    check(row.length === header.length)
    const [id, day, time, stamp, region, raw, period, actual, previous, consensus, forecast] =
      cols.map((i) => row[i].trim())
    check(region === 'US' && /^\d{1,32}$/.test(id) && !seen.has(id))
    seen.add(id)
    const midnight = Date.parse(day + 'T00:00:00Z') / 1000
    check(
      /^\d{4}-\d\d-\d\d$/.test(day) &&
        Number.isFinite(midnight) &&
        new Date(midnight * 1000).toISOString().startsWith(day),
    )
    const kind = impact(raw)
    const item = {
      id: 'lse_' + id,
      date: day,
      time: null,
      title: raw,
      impact: kind,
      actual,
      previous,
      forecast: consensus || forecast,
    }
    check(
      raw && raw.length <= 160 && [actual, previous, item.forecast].every((x) => x.length <= 40),
    )
    check(!/[\u0000-\u001f\u007f]/.test(raw + actual + previous + item.forecast + period))
    let released = midnight
    if (kind === 'holiday' || /^all day$/i.test(time)) item.time = 'All day'
    else if (stamp && !/tentative|all day|tbd/i.test(time)) {
      check(stamp.startsWith(day) && /^.{10}[ T]\d\d:\d\d:\d\d(?:\.\d{1,9})?Z?$/.test(stamp))
      const utc = stamp.slice(0, 19).replace(' ', 'T') + 'Z'
      const instant = Date.parse(utc) / 1000
      check(
        Number.isInteger(instant) &&
          new Date(instant * 1000).toISOString().replace('.000Z', 'Z') === utc,
      )
      if (instant > now) continue
      released = instant
      ;[item.date, item.time] = et(instant)
    }
    if ((!item.time || item.time === 'All day') && day >= today) continue
    latest = Math.max(latest, released)
    // Keep distinct reference periods reported together without double-counting a revision.
    let identity = [item.date, item.time, raw.toLowerCase()].join('|')
    if (byKey.has(identity) && period && (raw + ' · ' + period).length <= 160) {
      item.title += ' · ' + period
      identity = [item.date, item.time, item.title.toLowerCase()].join('|')
    }
    byKey.set(identity, item)
  }
  check(latest >= now - 14 * daySeconds)
  return Array.from(byKey.values())
}
if (typeof module !== 'undefined') {
  const { createHash } = require('node:crypto')
  async function calendar(now, key) {
    check(typeof key === 'string' && /^[!-~]{1,2048}$/.test(key))
    const url = calendarURL(now)
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(90000),
      headers: { 'X-API-Key': key, 'Accept-Encoding': 'identity', Accept: 'text/csv' },
    })
    if (response.status === 429 || response.status === 503) {
      const after = Number(response.headers.get('retry-after'))
      throw Object.assign(Error('limited'), {
        retry: Number.isSafeInteger(after) && after > 0 ? Math.min(after, 604800) : 3600,
      })
    }
    check(
      response.status === 200 && !response.redirected && (!response.url || response.url === url),
    )
    const h = response.headers,
      size = h.get('content-length')
    check(!h.has('content-range') && (!size || Number(size) <= 33554432))
    check(
      /^(?:text\/csv|application\/(?:csv|octet-stream))(;|$)/i.test(h.get('content-type') || ''),
    )
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      check(bytes <= 33554432)
      chunks.push(chunk)
    }
    check(!size || Number(size) === bytes)
    const body = Buffer.concat(chunks)
    if (h.has('x-checksum-sha256'))
      check(
        createHash('sha256').update(body).digest('hex') ===
          h.get('x-checksum-sha256').toLowerCase(),
      )
    const csv = new TextDecoder('utf-8', { fatal: true }).decode(body)
    if (h.has('x-export-rows'))
      check(csv.trimEnd().split('\n').length - 1 === Number(h.get('x-export-rows')))
    return parseCalendar(csv, now)
  }
  module.exports = { calendar, parseCalendar, calendarURL }
}
