// Companion to native/WeeklyData.swift. Keep UTC on disk and convert only when presenting to Studio.
const { readFileSync, lstatSync, unlinkSync } = require('node:fs')
const { join } = require('node:path')
const { atomicWrite } = require('./storage.cjs')
const day = 86400,
  week = 7 * day
const { client, timestamp, LSEError } = require('./lse-client.cjs')
const maxCache = 128 * 1024 * 1024
const maxEvents = 100000
const ny = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  timeZoneName: 'longOffset',
})
const offsets = new Map()
function eastern(t) {
  const hour = Math.floor(t / 3600)
  if (!offsets.has(hour)) {
    const zone = ny.formatToParts(t * 1000).find((p) => p.type === 'timeZoneName').value
    if (!/^GMT-0[45]:00$/.test(zone)) throw Error('Missing New York timezone')
    offsets.set(hour, Number(zone.slice(3, 6)) * 3600)
  }
  return t + offsets.get(hour)
}
const iso = (t) => new Date(t * 1000).toISOString().replace('.000Z', 'Z')
const stamp = (t) => iso(eastern(t))
const assert = (ok, what = 'invalid feed') => {
  if (!ok) throw Error(what)
}
const price = (v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647 && v % 25 === 0
function validBar(row) {
  if (!Array.isArray(row) || row.length !== 6) return false
  const [t, o, h, l, c, v] = row
  return (
    t >= 946684800 &&
    t <= 2147483647 &&
    Number.isInteger(t) &&
    t % 60 === 0 &&
    [o, h, l, c].every(price) &&
    l <= Math.min(o, c) &&
    h >= Math.max(o, c) &&
    Number.isInteger(v) &&
    v >= 0 &&
    v <= 2147483647
  )
}
// UTC half-open export. Never fabricate missing minutes or infer signed volume.
function quotes({ csv, rows }, from, to) {
  // lse-page depends on eastern() from this module.
  const { number } = require('./lse-page.cjs')
  assert(Buffer.isBuffer(csv) && Number.isInteger(rows) && rows > 0 && rows <= (to - from) / 60)
  const bars = []
  const lines = csv
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  assert(lines.length === rows + 1)
  for (const [i, line] of lines.entries()) {
    assert(line.length <= 240)
    const fields = line
      .split(',')
      .map((x) => (x.startsWith('"') && x.endsWith('"') ? x.slice(1, -1) : x))
    if (!i) {
      assert(fields.join(',') === 'time,open,high,low,close,volume,trades')
      continue
    }
    assert(fields.length === 7 && fields[0].length >= 19)
    const { seconds, nanoseconds } = timestamp(fields[0])
    assert(!nanoseconds && seconds >= from && seconds < to && seconds > (bars.at(-1)?.[0] ?? 0))
    const row = [seconds, ...fields.slice(1, 5).map((x) => number(x, 2)), number(fields[5], 0)]
    number(fields[6], 0)
    assert(validBar(row))
    bars.push(row)
  }
  if (bars[0][0] > from + 4 * day || bars.at(-1)[0] < to - 4 * day) throw new LSEError('stale')
  return bars
}
async function getPrices(symbol, now, cache, api) {
  const end = Math.floor((now - day) / 60) * 60
  const start = Math.max(
    Math.ceil((now - 28 * day) / 60) * 60,
    Math.min(end - week, (cache.bars.at(-1)?.[0] || 0) - 3600),
  )
  const file = await api.minuteCandles(symbol, start, end)
  let incoming
  try {
    incoming = quotes(file, start, end)
  } catch (e) {
    throw new LSEError(e.code === 'stale' ? 'stale' : 'invalid')
  }
  // Existing sessions depend on exact historical observations. A legacy prefix
  // is frozen and clearly labelled. Overlap corrections apply only to LSE.
  const fresh = incoming.filter((row) => row[0] > cache.legacyThrough)
  const map = new Map(cache.bars.map((r) => [r[0], r]))
  for (const row of fresh) map.set(row[0], row)
  if (map.size > 1000000) throw new LSEError('full')
  return [...map.values()].sort((a, b) => a[0] - b[0])
}

function completed(row, cut) {
  return (
    row.date < cut.slice(0, 10) ||
    (row.date === cut.slice(0, 10) &&
      !!row.time &&
      row.time !== 'All day' &&
      row.time <= cut.slice(11, 16))
  )
}
const safe = (s, n) => typeof s === 'string' && s.length <= n && !/[\x00-\x1f\x7f]/.test(s)
function validEvent(r) {
  return (
    (r.impact !== 'holiday' || r.time === 'All day') &&
    typeof r.id === 'string' &&
    /^(?:ff_[\w-]{1,37}|lse_\d{1,32})$/.test(r.id) &&
    safe(r.title, 160) &&
    r.title.trim() &&
    [r.actual, r.previous, r.forecast].every((x) => safe(x, 40)) &&
    ['high', 'medium', 'low', 'holiday'].includes(r.impact) &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
    iso(Date.parse(r.date + 'T00:00:00Z') / 1000).startsWith(r.date) &&
    (r.time === null || r.time === 'All day' || /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))
  )
}
function calendar(raw, now) {
  assert(Array.isArray(raw) && raw.length && raw.length <= maxEvents)
  const ids = new Set(),
    events = [],
    cutoff = stamp(now)
  for (const { id, date, time, title, impact, actual, forecast, previous } of raw) {
    const event = { id, date, time, title, impact, actual, forecast, previous }
    assert(validEvent(event) && id.startsWith('lse_') && !ids.has(id))
    ids.add(id)
    if (completed(event, cutoff)) events.push(event)
  }
  assert(events.length)
  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''),
  )
}

const issues = {
  key: 'connect London Strategic Edge',
  access: 'access denied',
  limited: 'rate limited',
  invalid: 'invalid data',
  stale: 'stale feed',
  missing: 'unavailable',
  full: 'local history full, earlier replays kept',
}
function validCache(c, symbol) {
  assert(
    (c.version === 1 ||
      (c.version === 2 &&
        c.symbol === symbol &&
        (c.legacyThrough === 0 || c.bars.some((r) => r[0] === c.legacyThrough)))) &&
      (c.symbol === symbol || (c.symbol === undefined && symbol === 'NQ')) &&
      (c.removed === undefined || (symbol === 'NQ' && c.removed === true && !c.bars.length)) &&
      (symbol === 'NQ' || (!c.events.length && !c.published)) &&
      typeof c.enabled === 'boolean' &&
      Array.isArray(c.bars) &&
      c.bars.length <= 1000000 &&
      Array.isArray(c.events) &&
      c.events.length <= maxEvents &&
      Number.isSafeInteger(c.published) &&
      c.published >= 0 &&
      c.published <= c.news.checked + 300,
  )
  for (const s of [c.prices, c.news])
    assert(
      [s.checked, s.next, s.failures].every((v) => Number.isSafeInteger(v) && v >= 0) &&
        s.failures <= 6 &&
        s.checked <= 4102444800 &&
        s.next <= 4200000000 &&
        (s.limited === undefined || typeof s.limited === 'boolean') &&
        (s.partial === undefined || typeof s.partial === 'boolean'),
    )
  assert(
    c.bars.every(
      (r, i) =>
        validBar(r) && (!i || r[0] > c.bars[i - 1][0]) && r[0] + 60 <= c.prices.checked - day,
    ),
  )
  const cut = stamp(Math.min(c.published, c.news.checked))
  const ids = new Set()
  for (const r of c.events) {
    assert(validEvent(r) && completed(r, cut) && !ids.has(r.id))
    ids.add(r.id)
  }
  if (c.version === 1) {
    c.legacyThrough = c.bars.at(-1)?.[0] || 0
    c.version = 2
  }
  return c
}
function weekly(dir, options = {}) {
  const nq = channel(join(dir, 'weekly-v1.json'), 'NQ', options)
  let es
  const update = async (action) => {
    if (['load', 'auto', 'check', 'enable', 'disable'].includes(action)) return nq(action)
    const match =
      typeof action === 'string' &&
      action.length <= 18 &&
      /^market:(NQ|ES):(load|download|delete)$/.exec(action)
    assert(match, 'Unknown operation')
    const [, symbol, operation] = match
    if (symbol === 'NQ') return nq(operation, true)
    es ??= channel(join(dir, 'weekly-es-v1.json'), 'ES', options)
    return es(operation, true)
  }
  update.enabled = nq.enabled
  return update
}

function channel(
  file,
  symbol,
  {
    credentials,
    source = client,
    events = (now, key) => require('./calendar.cjs').calendar(now, key),
    clock = () => Math.floor(Date.now() / 1000),
  },
) {
  const empty = () => ({ checked: 0, next: 0, failures: 0 })
  const initial = () => ({
    version: 2,
    legacyThrough: 0,
    symbol,
    enabled: true,
    prices: empty(),
    news: empty(),
    bars: [],
    events: [],
    published: 0,
  })
  let cache = initial()
  try {
    const info = lstatSync(file, { throwIfNoEntry: false })
    if (info) {
      assert(info.isFile() && info.size <= maxCache)
      cache = validCache(JSON.parse(readFileSync(file, 'utf8')), symbol)
    }
  } catch {
    cache = null
  }
  let busy = false
  const update = async (action, market = false) => {
    const write = action !== 'load'
    assert(!write || !busy, 'Already updating')
    const removeES = action === 'delete' && symbol === 'ES'
    if (removeES) {
      try {
        unlinkSync(file)
      } catch (e) {
        if (e.code !== 'ENOENT') throw Error('Cannot remove ES minutes.')
      }
      cache = initial()
      action = 'load'
    }
    assert(cache, 'Cannot read weekly data. Original file kept.')
    if (action === 'auto' && !cache.enabled) return null
    const now = clock(),
      next = { ...cache, symbol }
    if (write) busy = true
    try {
      const set = action === 'enable' || action === 'disable'
      if (set) next.enabled = action === 'enable'
      let changed = set
      if (action === 'delete') {
        // NQ deletion and opt-out are a single commit alongside the untouched calendar.
        next.bars = []
        next.legacyThrough = 0
        next.removed = true
        if (!cache.prices.limited) next.prices = empty()
        changed = true
      }
      if (
        ['auto', 'check', 'download'].includes(action) &&
        now >= Math.max(cache.prices.checked, market ? 0 : cache.news.checked)
      ) {
        let key
        for (const name of market ? ['prices'] : ['prices', 'news']) {
          if (name === 'prices' && cache.removed && !market) continue
          const prev = cache[name]
          if (prev.next > now && (action === 'auto' || prev.limited)) continue
          changed = true
          try {
            if (!key) {
              try {
                if (credentials?.connected()) key = await credentials.load()
              } catch {
                throw new LSEError('key')
              }
              if (!key) throw new LSEError('key')
            }
            if (name === 'prices') {
              next.bars = await getPrices(symbol, now, cache, source(key))
              delete next.removed
            } else {
              next.events = calendar(await events(now, key), now)
              next.published = now
            }
            next[name] = { checked: now, next: now + week, failures: 0 }
          } catch (e) {
            const failures = Math.min(prev.failures + 1, 6)
            const retry = e?.seconds ?? e?.retry
            const limited = e?.code === 'limited' || (Number.isSafeInteger(retry) && retry > 0)
            next[name] = {
              checked: now,
              failures,
              limited,
              issue: Object.hasOwn(issues, e?.code) ? e.code : 'unavailable',
              next:
                now +
                Math.max(
                  Math.min(day, 3600 * 2 ** (failures - 1)),
                  limited && Number.isSafeInteger(retry) ? Math.min(week, retry) : 0,
                ),
            }
          }
        }
      }
      if (changed) {
        const raw = JSON.stringify(next)
        assert(Buffer.byteLength(raw) <= maxCache, 'cache full')
        try {
          atomicWrite(file, raw)
        } catch {
          throw Error('Cannot save weekly data. Original file kept.')
        }
        cache = next
      }
      if (set) return cache.enabled
      const news = {},
        bars = []
      for (const row of cache.bars) {
        if (row[0] + 60 > now - day) break
        const time = eastern(row[0])
        if (!bars.length || time > bars.at(-1)[0]) bars.push([time, ...row.slice(1)])
      }
      const note = (s) => {
        if (s.limited) return ' (rate limited)'
        if (s.partial) return ' (limited history)'
        if (Object.hasOwn(issues, s.issue)) return ' (' + issues[s.issue] + ')'
        return s.failures ? ' (update failed)' : ''
      }
      const legacyThrough = cache.legacyThrough ? eastern(cache.legacyThrough) : 0
      const origin = legacyThrough
        ? ' (legacy through ' + iso(legacyThrough).slice(0, 16).replace('T', ' ') + ' ET)'
        : ''
      const latest = bars.length ? 'through ' + iso(bars.at(-1)[0]).slice(0, 10) : 'no data'
      const prices =
        symbol + ' ' + (cache.removed ? 'removed' : latest) + origin + note(cache.prices)
      if (market)
        return JSON.stringify({
          symbol,
          bars,
          legacyThrough,
          status: removeES ? 'ES removed' : prices,
          bytes: cache.bars.length ? Buffer.byteLength(JSON.stringify(cache.bars)) : 0,
          checked: cache.prices.checked,
          next: cache.prices.next,
          removed: !!cache.removed,
        })
      const cutoff = stamp(now)
      for (const r of cache.events)
        if (completed(r, cutoff))
          (news[r.date] ??= []).push([
            r.time,
            r.impact,
            r.title,
            r.actual,
            r.forecast,
            r.previous,
            r.id.startsWith('lse_') ? 'calendar' : 'quark',
          ])
      const usd = Object.keys(news).at(-1)
      const status = prices + ' · USD ' + (usd ? 'through ' + usd : 'no data') + note(cache.news)
      return JSON.stringify({
        enabled: cache.enabled,
        checked: Math.max(cache.prices.checked, cache.news.checked),
        next: cache.removed ? cache.news.next : Math.min(cache.prices.next, cache.news.next),
        status,
        legacyThrough,
        bars,
        news,
      })
    } finally {
      if (write) busy = false
    }
  }
  update.enabled = () => cache?.enabled === true
  return update
}
module.exports = { weekly, quotes, calendar, eastern }
