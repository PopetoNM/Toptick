import { afterBucket, bucket, lower } from './engine.js'
import { market } from './markets.js'
import { lineTool } from './geometry.js'

export const wickTool = (type) => lineTool(type) || type === 'hray' || type === 'fib'

// The displayed candle is keyed by its opening time. Its high and low can be
// many hours later. Save the first revealed source bar at that extreme so
// switching intervals projects the point back onto the same wick.
export function wickAnchors(symbol, feed, minutes, hours) {
  const scale = market(symbol).scale
  const sources = []
  let before = Infinity
  for (const data of [feed, minutes, hours]) {
    if (!data?.length || data[0] >= before) continue
    sources.unshift({ data, before })
    before = data[0]
  }
  function touch(start, end, value, high, verify = false) {
    const price = Math.round(value * scale)
    const col = high ? 2 : 3
    let first
    for (const { data, before } of sources) {
      if (start >= before || data[0] >= end) continue
      const limit = lower(data, Math.min(end, before), 6) * 6
      for (let i = lower(data, start, 6) * 6; i < limit; i += 6) {
        const p = Math.round((data[i + col] * scale) / 100)
        if (verify && (high ? p > price : p < price)) return
        if (p === price) {
          if (!verify) return data[i]
          first ??= data[i]
        }
      }
    }
    return first
  }
  function pin(p, candle, step, now) {
    if (!candle || candle.time !== p.t || step <= 1 || p.t > now) return p
    if (p.v !== candle.high && p.v !== candle.low) return p
    const end = Math.min(now + 1, afterBucket(p.t, step, symbol))
    const t = touch(p.t, end, p.v, p.v === candle.high)
    return t == null || t === p.t ? p : { ...p, t }
  }

  // Old named daily highs/lows have no placement interval. Recover only
  // a completed, verified extreme. Leave the persisted object untouched.
  const resolved = new WeakMap()
  function legacy(d, now) {
    if (
      d.wickVersion ||
      d.type !== 'line' ||
      d.a.v !== d.b.v ||
      d.b.t <= d.a.t ||
      bucket(d.a.t, 86400, symbol) !== d.a.t
    )
      return d
    const title = d.text?.trim().toUpperCase()
    if (!['ATH', 'ATL', 'PDH', 'PDL'].includes(title)) return d
    const end = afterBucket(d.a.t, 86400, symbol)
    if (end > now + 1) return d
    if (resolved.has(d)) return resolved.get(d)
    const t = touch(d.a.t, end, d.a.v, title.endsWith('H'), true)
    const next = t != null && t > d.a.t && t < d.b.t ? { ...d, a: { ...d.a, t } } : d
    resolved.set(d, next)
    return next
  }
  return { pin, legacy }
}
