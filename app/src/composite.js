import { day, lower } from './engine.js'
const DAY = 86400
// Only count real trading dates. A calendar day may hold the end of one
// futures session and the beginning of another. Skip weekends and full closures.
export function compositeRange(scope, days, t, base, count) {
  const current = day(t)
  let first = current
  if (scope === 'year') {
    const year = new Date(current * DAY * 1000).getUTCFullYear()
    first = Date.UTC(year, 0, 1) / 1000 / DAY
  } else {
    const wanted = Math.max(2, Math.min(15, Math.trunc(count) || 3))
    const found = new Set([current])
    const keys = [...days.keys()]
    for (let i = lower(keys, Math.floor(t / DAY) + 1) - 1; i >= 0 && found.size < wanted; i--) {
      const [a, b] = days.get(keys[i])
      for (const obs of [b, a]) {
        if (obs > t) continue
        const d = day(obs)
        if (d > current) continue
        found.add(d)
        first = Math.min(first, d)
        if (found.size === wanted) break
      }
    }
  }
  return { start: first * DAY - 21600, end: t + base }
}

const dailySeconds = new WeakMap()
export function compositeSources(minutes, feed, base, range) {
  if (base === 60) return minutes(range.start, range.end)
  // Daily minute files through the previous midnight plus live seconds.
  // Never substitute a full provider minute for a partial replay minute.
  const midnight = Math.floor((range.end - 1) / DAY) * DAY
  const older = minutes(range.start, midnight)
  if (dailySeconds.get(feed)?.midnight !== midnight)
    dailySeconds.set(feed, { midnight, data: feed.subarray(lower(feed, midnight, 6) * 6), step: 1 })
  return { ...older, data: [...older.data, dailySeconds.get(feed)] }
}
