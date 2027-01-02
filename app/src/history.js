import { practice, generatePractice } from './practice-feed.js'
import { timeline, lower, date, day, gapLimit } from './engine.js'
import { market, isExtra, isMini, isMiniSource, microLSE } from './markets.js'
import { weekOf } from './micro-history.js'
import {
  personalSymbols,
  personalCatalogue,
  personalMarketError,
  personalEntry,
  personalHours,
  personalRows,
} from './personal-store.js'
import { weeklyData } from './weekly-history.js'
export { registerWeeklyHistory } from './weekly-history.js'
const dayLength = 86400
export const calendarDay = (t) => Math.floor(t / dayLength)
export const symbols = (id) => (id.startsWith('pair-') ? ['MNQ', 'MES'] : [id.split('-')[0]])
export const keyOf = (id, sym) =>
  practice(id) ? sym + '-demo-1' : microLSE(id) ? sym + '-lse-1' : sym + '-' + id.split('-')[1]
export function microSpan(index, id, day) {
  const has = (w) => symbols(id).every((name) => index[keyOf(id, name)]?.weeks?.has(w))
  const week = weekOf(day)
  if (!has(week)) throw Error('Download this week in MNQ + MES history first.')
  let first = week,
    last = week
  while (has(first - 7)) first -= 7
  while (has(last + 7)) last += 7
  return [first, last + 6]
}
const bridge = () => window.webkit.messageHandlers.history
const tickArchive = (entry) => entry?.finished && entry.rows > 0 && !weeklyData(entry)
function restoreArchive(index, archive) {
  function requireValid(ok) {
    if (!ok) throw Error('Invalid or conflicting ReplayArchive. Check the original files.')
  }
  requireValid(archive && typeof archive === 'object' && !Array.isArray(archive))
  for (const [key, entry] of Object.entries(archive)) {
    const [symbol, resolution] = key.split('-')
    // A failed CSV read still reserves the symbol. Do not reopen those
    // sessions with unrelated archive prices or block other markets.
    if (personalMarketError(symbol)) continue
    const step = Number(resolution)
    requireValid(
      (/^(MNQ|MES)-(1|60)$/.test(key) ||
        (personalSymbols.includes(symbol) && key === symbol + '-60')) &&
        !Object.hasOwn(index, key) &&
        entry?.days &&
        !Array.isArray(entry.days) &&
        typeof entry.days === 'object' &&
        entry.finished !== false,
    )
    let rows = 0,
      first,
      cursor
    for (const [day, span] of Object.entries(entry.days)) {
      requireValid(Array.isArray(span) && span.length === 3 && span.every(Number.isSafeInteger))
      const [a, b, count] = span
      requireValid(
        String(calendarDay(a)) === day &&
          calendarDay(b) === +day &&
          +day >= 17500 &&
          +day <= 22000 &&
          a <= b &&
          !(a % step) &&
          !(b % step) &&
          count >= 1 &&
          count <= (b - a) / step + 1 &&
          (a === b) === (count === 1),
      )
      first ??= a
      cursor = b
      rows += count
    }
    requireValid(rows && entry.rows === rows && entry.first === first && entry.cursor === cursor)
    index[key] = {
      days: entry.days,
      first,
      cursor,
      rows,
      finished: true,
      replayArchive: true,
      recoveryOnly: entry.recoveryOnly === true,
    }
  }
}
export async function catalogue(onPersonal) {
  const raw = JSON.parse(await bridge().postMessage({ feed: 'index' }))
  // An optional read-only local archive keeps its original source IDs. Never
  // substitute generated prices, LSE candles or CSV rows for a saved replay.
  if (raw?.personalHistory === true) {
    if (Object.keys(raw).some((key) => !['personalHistory', 'replayArchive'].includes(key)))
      throw Error('Unexpected personal history manifest.')
    const index = await personalCatalogue()
    if ('replayArchive' in raw) restoreArchive(index, raw.replayArchive)
    onPersonal?.()
    return index
  }
  // Full-size minutes and NQ ticks register separately through Market Data Updates.
  return Object.fromEntries(
    Object.entries(raw).filter(([id, v]) => !isMiniSource(id) && v.rows > 0),
  )
}
export function available(index, id, endAt) {
  if (isMiniSource(id)) {
    const entry = index[id]
    const valid = id === 'NQ-1' ? tickArchive(entry) : weeklyData(entry, id)
    if (!valid) return new Map()
  }
  const names = symbols(id)
  const feeds = names.map((sym) => index[keyOf(id, sym)]?.days)
  const dates = new Map()
  if (feeds.some((x) => !x)) return dates
  for (const d of Object.keys(feeds[0])) {
    if (endAt != null && +d > calendarDay(endAt)) continue
    const parts = feeds.map((v) => v[d])
    if (parts.some((x) => !x)) continue
    const a = Math.max(...parts.map((x) => x[0])),
      b = Math.min(...parts.map((x) => x[1]))
    if (a <= b) dates.set(+d, [a, b])
  }
  return dates
}
// The last shared second can predate the final print of a completed
// minute. Do not silently roll either contract back or advance into a
// future session when changing resolution.
export function checkSecondCursor(tape, i, at) {
  const cutoff = tape.times[i]
  if (cutoff == null || cutoff < at - 59 || cutoff > at) throw Error('No seconds in this minute.')
  for (const feed of Object.values(tape.data)) {
    if (lower(feed, cutoff + 1, 6) < lower(feed, at + 1, 6))
      throw Error(
        'The paired second feed ends early here. Kept the complete minute. Switch at the next bar.',
      )
  }
}
export function nearest(dates, suggested) {
  const d = calendarDay(suggested)
  if (dates.has(d)) return d
  const days = [...dates.keys()]
  if (!days.length) throw Error('There are no shared bars at this resolution.')
  const i = lower(days, d)
  return days[Math.min(i, days.length - 1)]
}
export function nextOpen(dates, after) {
  for (const [d, [first, last]] of dates) {
    const open = d * dayLength + 9 * 3600 + 30 * 60
    if (open <= after || first >= open + 60 || last < open) continue
    // The Jan 9 mourning closure ran from 09:30 until the evening reopen.
    // The day's first and last prints alone therefore straddle a missing open.
    if (date(open) === '2025-01-09' || (d + 3) % 7 >= 5) continue
    return open
  }
  throw Error('No later 09:30 open in this archive.')
}
export function bytes(b64) {
  if (Uint8Array.fromBase64) return new Int32Array(Uint8Array.fromBase64(b64).buffer)
  const raw = atob(b64),
    a = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) a[i] = raw.charCodeAt(i)
  return new Int32Array(a.buffer)
}
// FX prices need up to five decimals. BTC and FX both have fractional volume.
// Decode once when loading a window, retaining the legacy price × 100 interface.
export function decodeRows(b64, symbol) {
  const packed = bytes(b64)
  if (!isExtra(symbol)) return packed
  if (packed.byteLength % 28) throw Error('Invalid local market file for ' + symbol)
  const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
  const result = new Float64Array((view.byteLength / 28) * 6)
  const divisor = market(symbol).scale / 100
  for (let from = 0, to = 0; from < packed.length; from += 7, to += 6) {
    result[to] = packed[from]
    for (let k = 1; k <= 4; k++) result[to + k] = packed[from + k] / divisor
    result[to + 5] = view.getFloat64(from * 4 + 20, true)
  }
  return result
}
// NQ-1 and its minute rollups share a calendar and a dedicated native reader.
// Bound each message by calendar span, even across sparse trading dates.
async function tickRows(entry, dates, step) {
  const action = step === 1 ? 'bars' : 'minutes'
  const limit = step === 1 ? 10 : 160
  const chunks = []
  let length = 0
  for (let i = 0; i < dates.length; ) {
    const end = lower(dates, dates[i] + limit)
    const days = dates.slice(i, end)
    i = end
    const raw = await window.webkit.messageHandlers.lseTicks.postMessage({ action, days })
    const rows = bytes(raw)
    let offset = 0
    for (const d of days) {
      const [first, last, count] = entry.days[d]
      const start = offset
      while (offset < rows.length && calendarDay(rows[offset]) === d) {
        const t = rows[offset]
        if (t % step || (offset && t <= rows[offset - 6])) throw Error('Invalid NQ-1 timestamps.')
        offset += 6
      }
      if (
        offset === start ||
        rows[start] !== first - (first % step) ||
        rows[offset - 6] !== last - (last % step) ||
        (step === 1 && offset - start !== count * 6)
      )
        throw Error('Incomplete NQ-1 ' + action + ' for ' + date(d * dayLength))
    }
    if (offset !== rows.length) throw Error('Unexpected NQ-1 history.')
    chunks.push(rows)
    length += rows.length
  }
  if (chunks.length === 1) return chunks[0]
  const joined = new Int32Array(length)
  let offset = 0
  for (const rows of chunks) {
    joined.set(rows, offset)
    offset += rows.length
  }
  return joined
}
async function request(index, feed, a, b, step = 1, extraDay) {
  const data = index[feed]
  if (!data || (isMiniSource(feed) && (feed !== 'NQ-1' || !tickArchive(data))))
    throw Error('History unavailable for ' + feed)
  const days = Object.keys(data.days)
    .map(Number)
    .filter((d) => (d >= a && d <= b) || d === extraDay)
  if (!days.length) return isExtra(feed.split('-')[0]) ? new Float64Array() : new Int32Array()
  if (personalEntry(data)) return personalRows(data, days)
  if (practice(feed)) return generatePractice(feed, days, step)
  if (feed === 'NQ-1') return tickRows(data, days, step)
  if (microLSE(feed)) {
    const raw = await window.webkit.messageHandlers.lseTicks.postMessage({
      action: 'microRead',
      symbol: feed.split('-')[0],
      days,
      step,
    })
    const rows = bytes(raw)
    let offset = 0
    for (const d of days) {
      const [first, last, seconds, minutes] = data.days[d]
      const end = offset + 6 * (step === 1 ? seconds : minutes)
      if (rows[offset] !== first - (first % step) || rows[end - 6] !== last - (last % step))
        throw Error('Incomplete LSE history for ' + date(d * dayLength))
      offset = end
    }
    if (offset !== rows.length) throw Error('Incorrect LSE history length.')
    return rows
  }
  const expected = days.reduce((n, d) => n + data.days[d][2], 0)
  const rows = decodeRows(await bridge().postMessage({ feed, days }), feed.split('-')[0])
  if (rows.length !== expected * 6) throw Error('Incomplete local price file for ' + feed)
  return rows
}
const hourCache = new Map()
// Journal thumbnails only need the traded symbol and a short lead-in. Avoid
// constructing a complete replay timeline and loading both micro contracts.
export async function journalFeed(index, symbol, base, start, end, source) {
  const key = microLSE(source) || practice(source) ? keyOf(source, symbol) : symbol + '-' + base
  if (microLSE(source) && (base !== 1 || !symbols(source).includes(symbol)))
    throw Error('LSE session source mismatch.')
  if (isMini(symbol) || isMiniSource(source)) {
    if (source && source !== key) throw Error(symbol + ' journal source does not match the replay.')
    const weekly = weeklyData(index[key], key)
    if (weekly) return weekly.minutes
  }
  return request(index, key, calendarDay(start) - 1, calendarDay(end))
}
async function hourContext(name, until) {
  if (!hourCache.has(name))
    hourCache.set(name, decodeRows(await bridge().postMessage({ feed: name + '-3600' }), name))
  const data = hourCache.get(name)
  return data.subarray(0, lower(data, until, 6) * 6)
}
// A bounded replay can end on the same day as a jump. An exact loaded
// timestamp is sufficient even on a boundary, provided the feed hasn't changed.
export function coversReplayTime(tape, index, id, at, endAt) {
  if (tape?.id !== id || tape.endAt !== (endAt ?? null)) return false
  if (microLSE(id) && symbols(id).some((name) => tape.micro?.[name] !== index[keyOf(id, name)]))
    return false
  if (
    (isMiniSource(id) || personalEntry(index[id])) &&
    (!tape.archive || tape.archive !== index[id])
  )
    return false
  const d = calendarDay(at)
  return (d > tape.a && d < tape.b) || tape.times[lower(tape.times, at)] === at
}
export async function windowAt(index, id, at, endAt = null, ahead) {
  if (endAt != null && at > endAt) throw Error('This date is past the end of the backtest.')
  // An append may arrive during the native read. Use one catalogue snapshot
  // for the window and invalidate its cached calendar on the next seek.
  const independent = isMiniSource(id) || personalEntry(index[id])
  if (independent) index = { [id]: index[id] }
  const micro = microLSE(id)
  if (micro) index = { ...index }
  const days = available(index, id, endAt)
  let span
  if (micro) {
    // A cached January and a cached July do not constitute a six-month replay.
    span = microSpan(index, id, calendarDay(at))
    for (const d of days.keys()) if (d < span[0] || d > span[1]) days.delete(d)
    if (!days.has(calendarDay(at))) throw Error('No LSE candles on the selected date.')
  }
  const target = nearest(days, at)
  const base = +id.split('-').at(-1)
  // Overlap windows across trading sessions. Keep dates beyond the replay cursor
  // out of the chart context, order fills and derived indicators.
  const a = Math.max(span?.[0] ?? -Infinity, target - (base === 1 ? 3 : 159)),
    b = Math.min(
      span?.[1] ?? Infinity,
      target + (base === 1 ? 6 : 65),
      endAt == null ? Infinity : calendarDay(endAt),
    )
  // At a long gap keep the current cursor and add just the next shared day.
  // Loading every intervening date can pull months of one-sided pair history.
  const extraDay = ahead > b && days.has(ahead) ? ahead : undefined
  const data = {},
    context = {},
    longContext = {}
  const weekly = independent && weeklyData(index[id], id)
  for (const name of symbols(id)) {
    if (practice(id)) {
      const feed = keyOf(id, name)
      data[name] = await request(index, feed, a, b, 1, extraDay)
      context[name] = await request(index, feed, calendarDay(index[feed].first), a - 1, 60)
      continue
    }
    if (micro) {
      const key = keyOf(id, name)
      data[name] = await request(index, key, a, b, 1, extraDay)
      context[name] = await request(index, key, Math.max(span[0], target - 150), a - 1, 60)
      continue
    }
    if (id === 'NQ-1') {
      data[name] = await request(index, id, a, b, 1, extraDay)
      context[name] = await request(index, id, target - 150, a - 1, 60)
      continue
    }
    if (personalEntry(index[id])) {
      data[name] = await request(index, id, a, b, 60, extraDay)
      const hours = await personalHours(index[id])
      longContext[name] = hours.subarray(0, lower(hours, a * dayLength, 6) * 6)
      continue
    }
    if (weekly) {
      const { minutes, hours } = weekly
      const start = a * dayLength
      const end = ((extraDay ?? b) + 1) * dayLength
      data[name] = minutes.subarray(lower(minutes, start, 6) * 6, lower(minutes, end, 6) * 6)
      longContext[name] = hours.subarray(0, lower(hours, start, 6) * 6)
      continue
    }
    data[name] = await request(index, keyOf(id, name), a, b, 1, extraDay)
    if (base === 1 && index[name + '-60'])
      context[name] = await request(index, name + '-60', target - 150, a - 1)
    const older = await hourContext(name, (base === 1 ? target - 150 : a) * dayLength)
    const minutes = context[name] || []
    longContext[name] = new older.constructor(older.length + minutes.length)
    longContext[name].set(older)
    longContext[name].set(minutes, older.length)
  }
  const t = timeline(data, base, id)
  if (!t.times.length) throw Error('No common trading interval near ' + date(target * dayLength))
  const lastDay = calendarDay(t.times.at(-1))
  const dayList = [...days.keys()]
  const more = dayList.find((d) => d > lastDay)
  // Loading a new block at midnight must not flatten a trade. A real market
  // close, price gap or the end of the archive remains a hard boundary.
  // Test continuity per contract, like timeline(). The gap between the
  // earliest close and latest open can exceed both individual print gaps.
  const continues = (name) => {
    const feed = index[keyOf(id, name)].days
    const last = feed[lastDay][1],
      next = feed[more][0]
    return (
      (isExtra(name) || day(last) === day(next)) &&
      last - t.times.at(-1) <= gapLimit(base) &&
      next - last <= gapLimit(base)
    )
  }
  if (more === lastDay + 1 && symbols(id).every(continues)) {
    t.ends.delete(t.times.length - 1)
  }
  const breaks = Int32Array.from(t.ends)
  const minuteStart = base === 1 ? target - 150 : a
  return {
    id,
    endAt,
    ...(independent && { archive: index[id] }),
    ...(micro && {
      micro: Object.fromEntries(symbols(id).map((name) => [name, index[keyOf(id, name)]])),
      span,
    }),
    data,
    context,
    longContext,
    base,
    days,
    dayList,
    breaks,
    more,
    a,
    b,
    minuteStart,
    ...t,
  }
}

// Fetch minute or second detail behind the chart context on demand. Share pages
// across drawings on this chart, and release them when its replay window closes.
export function profileHistory(index, name, beforeDay, changed, step = 60, source) {
  // A 60s profile on an NQ-1 chart must still come from the tick archive.
  const ticks = name === 'NQ' && source === 'NQ-1'
  const key =
    microLSE(source) || practice(source) ? keyOf(source, name) : ticks ? source : name + '-' + step
  if (source && source !== key && (isMini(name) || isMiniSource(source)))
    return () => ({ data: [] })
  if (!index[key]) return () => ({ data: [] })
  if (isMini(name) && !ticks) {
    const minutes = step === 60 && weeklyData(index[key], key)?.minutes
    if (!minutes) return () => ({ data: [] })
    // Already in memory. Keep the same view for incremental profiles and
    // stop at the live window's first day to avoid counting any bar twice.
    const data = minutes.subarray(0, lower(minutes, beforeDay * dayLength, 6) * 6)
    return (start, end) => ({
      loading: false,
      error: false,
      data: start < end && start <= data.at(-6) && end > data[0] ? [{ data, step }] : [],
    })
  }
  const pages = new Map()
  const pageDays = step === 1 ? 1 : 120
  return (start, end) => {
    const data = []
    const first = Math.max(calendarDay(start), calendarDay(index[key].first))
    const last = Math.min(calendarDay(end - 1), beforeDay - 1)
    if (first > last || start >= end) return { data }
    let loading = false,
      error = false
    for (let d = Math.floor(first / pageDays) * pageDays; d <= last; d += pageDays) {
      if (!pages.has(d)) {
        pages.set(d, null)
        request(index, key, d, Math.min(d + pageDays - 1, beforeDay - 1), step).then(
          (rows) => {
            pages.set(d, rows)
            // Bound high-resolution memory when scrubbing across months.
            if (step === 1 && pages.size > 8) {
              for (const [id, value] of pages) {
                if (value && id !== d) {
                  pages.delete(id)
                  break
                }
              }
            }
            changed()
          },
          () => {
            pages.set(d, false)
            changed()
          },
        )
      }
      const page = pages.get(d)
      if (page === false) error = true
      else if (!page) loading = true
      else data.push({ data: page, step })
    }
    return { loading, error, data }
  }
}
