import { afterBucket, bar as readBar, bucket, lower } from './engine.js'
import { displayTime } from './chart-time.js'
import { DAY } from './intervals.js'
import { isExtra, market } from './markets.js'
import { escapeHtml as escape } from './markup.js'
import { newsForDay, newsRevision } from './news.js'

const impacts = ['high', 'medium', 'low']
const rank = (a, b) => impacts.indexOf(a.impact) - impacts.indexOf(b.impact) || b.time - a.time

// Keep the schedule separate from the source prices and the viewport.
export function wickCalendar(symbol) {
  const utc = isExtra(symbol)
  let cache
  function load(s, tf, first, last) {
    // A small margin keeps a pan from rebuilding the index at each midnight.
    const pad = Math.max(2, Math.ceil((last - first) / 4))
    const start = first - pad
    const end = last + pad
    const groups = new Map()
    for (let day = start; day <= end; day++) {
      let offset
      for (const event of newsForDay(s, day)) {
        if (!impacts.includes(event.impact)) continue
        // FX and crypto use Unix seconds. The calendar uses New York wall
        // time. Share the offset after the 02:00 US DST transition. Check
        // earlier releases individually and skip non-existent local times.
        let at = event.time
        if (utc) {
          if (at - day * DAY < 3 * 3600) {
            at = displayTime(event.time, 'UTC')
            if (displayTime(at, 'ET', 1, symbol) !== event.time) continue
          } else {
            offset ??= displayTime(at, 'UTC') - at
            at += offset
          }
        }
        const open = bucket(at, tf, symbol)
        if (!groups.has(open)) groups.set(open, { events: [], last: at })
        const group = groups.get(open)
        group.events.push({ ...event, at })
        group.last = Math.max(group.last, at)
      }
    }
    for (const group of groups.values()) group.events.sort(rank)
    return {
      start,
      end,
      tf,
      groups,
      revision: newsRevision,
      impacts: s.newsImpacts,
      imports: s.newsImports,
    }
  }

  return (s, times, tf, range, through) => {
    const matches = []
    if (!range || !Number.isFinite(through)) return matches
    const from = times[Math.max(0, Math.floor(range.from))]
    const to = times[Math.min(times.length - 1, Math.ceil(range.to))]
    if (from == null || to == null || from > through) return matches
    const first = Math.floor(from / DAY) - Number(utc)
    const last = Math.floor(Math.min(through, afterBucket(to, tf, symbol) - 1) / DAY)
    if (
      !cache ||
      first < cache.start ||
      last > cache.end ||
      cache.tf !== tf ||
      cache.revision !== newsRevision ||
      cache.impacts !== s.newsImpacts ||
      cache.imports !== s.newsImports
    )
      cache = load(s, tf, first, last)
    for (const [open, group] of cache.groups) {
      if (open < from || open > to || open > through) continue
      const i = lower(times, open)
      if (times[i] !== open) continue // never snap across a gap
      // An hour, session or month can already be visible before its events.
      // Filter BEFORE picking the strongest impact or counting other releases.
      const events =
        group.last <= through ? group.events : group.events.filter((e) => e.at <= through)
      if (events.length) matches.push({ i, events })
    }
    return matches
  }
}

// Read complete source bars in chronological order. A minute overlapping
// the second feed would include prints that replay may not have revealed.
function visitBars({ feed, minutes, base = 1 }, start, through, visit) {
  function scan(data, step, until) {
    if (!data?.length || start + step - 1 > until) return
    for (let i = lower(data, start, 6) * 6; i < data.length; i += 6) {
      if (data[i] + step - 1 > until) break
      if (visit(data, i, step)) return true
    }
  }
  if (start < feed[0] && scan(minutes, 60, Math.min(through, feed[0] - 1))) return
  scan(feed, base, through)
}

// A chart bucket may start hours before the release. Never use its whole
// high/low, or substitute a later minute for a missing release.
export function releaseBar(symbol, at, view, window = 1) {
  const { feed, through } = view
  if (!feed?.length || !Number.isFinite(through) || !Number.isFinite(at) || through < at)
    return null
  let result
  visitBars(view, at, Math.min(through, at + window * 60 - 1), (data, i) => {
    if (!result) {
      if (data[i] >= at + 60) return true
      result = Array.from(data.slice(i, i + 6))
      result[0] = at
    } else {
      result[2] = Math.max(result[2], data[i + 2])
      result[3] = Math.min(result[3], data[i + 3])
      result[4] = data[i + 4]
      result[5] += data[i + 5]
    }
  })
  return result ? readBar(result, 0, symbol) : null
}

const windowMinutes = (s) => ([5, 15, 30].includes(s.dataWickMinutes) ? s.dataWickMinutes : 1)
const pixel = (v) => Math.round(v * 10) / 10

// Cache source times, never screen coordinates or chart indices. On forward
// steps only open levels need new prints. A rewind can reopen either side.
function wickLevels(symbol) {
  const scale = market(symbol).scale
  const factor = scale / 100
  const levels = new Map()
  let feed, minutes, base, duration
  return (at, view, window) => {
    if (
      feed !== view.feed ||
      minutes !== view.minutes ||
      base !== view.base ||
      duration !== window
    ) {
      levels.clear()
      feed = view.feed
      minutes = view.minutes
      base = view.base
      duration = window
    }
    const { through } = view
    const end = at + window * 60
    let level = levels.get(at)
    if (level?.through === through) return level
    if (!level || through < level.through || level.through < end - 1) {
      const bar = releaseBar(symbol, at, view, window)
      if (!bar) return
      level = { bar, next: end }
      levels.set(at, level)
    }
    level.through = through
    if (level.next > through || (level.highAt != null && level.lowAt != null)) return level
    // Compare in quoted units so exact FX touches survive fractional cents.
    const high = Math.round(level.bar.high * scale)
    const low = Math.round(level.bar.low * scale)
    visitBars(view, level.next, through, (data, i, step) => {
      level.next = data[i] + step
      if (level.highAt == null && Math.round(data[i + 2] * factor) >= high) level.highAt = data[i]
      if (level.lowAt == null && Math.round(data[i + 3] * factor) <= low) level.lowAt = data[i]
      return level.highAt != null && level.lowAt != null
    })
    return level
  }
}

export function wickRange(symbol, event, x, color, s, view, levels = wickLevels(symbol)) {
  const level = levels(event.at ?? event.time, view, windowMinutes(s))
  if (!level) return ''
  const { bar, highAt, lowAt } = level
  const { width, height, times, tf, xAt, yAt, spacing } = view
  function line(price, hit) {
    let left = x
    let right = width
    if (hit != null) {
      const time = bucket(hit, tf, symbol)
      const i = lower(times, time)
      if (times[i] !== time) return ''
      right = xAt(i)
      // A sweep inside the release candle has no later chart slot. Use
      // its left half and stop at the wick, never extend to the next bar.
      if (right === x) left -= spacing / 2
    }
    const y = yAt(price)
    if (![left, right, y].every(Number.isFinite) || y < 0 || y > height) return ''
    left = pixel(Math.max(0, left))
    right = pixel(Math.min(width, right))
    return right > left ? `M${left} ${pixel(y)}H${right}` : ''
  }
  const d = line(bar.high, highAt) + line(bar.low, lowAt)
  return (
    d &&
    `<path class="data-wick" data-time="${bar.time}" data-high="${bar.high}" data-low="${bar.low}" stroke="${escape(color)}" d="${d}"/>`
  )
}

export function createNewsWick(symbol, spec) {
  const releases = wickCalendar(symbol)
  const levels = wickLevels(symbol)
  const colors = { high: spec.color, medium: spec.trigger, low: spec.band }

  function markup(s, view) {
    const { times, range, tf, through, width, xAt } = view
    if (!range || !view.feed?.length || width <= 0) return ''
    let out = '',
      latest
    function draw(event, x) {
      out += wickRange(symbol, event, x, colors[event.impact], s, view, levels)
    }
    // A level can still cross the viewport when its origin is off the left
    // edge. Use loaded chart history and clip each segment independently.
    for (const { i, events } of releases(s, times, tf, { from: 0, to: range.to }, through)) {
      const x = xAt(i)
      if (!Number.isFinite(x) || x > width) continue
      // Simultaneous events share one pair in the strongest enabled color.
      // Distinct release times in a larger chart candle keep separate ranges.
      const seen = new Set()
      for (const event of events) {
        if (seen.has(event.at)) continue
        seen.add(event.at)
        if (!spec.latestOnly) draw(event, x)
        else if (!latest || event.at > latest.event.at) latest = { event, x }
      }
    }
    if (latest) draw(latest.event, latest.x)
    return (
      out &&
      `<g class="news-wicks" pointer-events="none" fill="none" stroke-width="${spec.width}">${out}</g>`
    )
  }

  return { markup }
}
