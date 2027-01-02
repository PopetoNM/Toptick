import { afterBucket, bucket, lower } from './engine.js'

// A logical range includes both end bars. Describe the data between its edges
// separately from empty space, which has no timestamp on a paused replay.
export function describeRange(ts, tf, symbol, range) {
  if (!range || !ts.length || !tf) return
  const { from, to } = range
  const last = ts.length - 1
  const ref = Math.max(0, Math.min(last, Math.round(to)))
  const edge = (index, fraction) => {
    const start = ts[index]
    return start + fraction * (afterBucket(start, tf, symbol) - start)
  }
  const firstBar = Math.max(0, Math.min(last, Math.floor(from)))
  const lastBar = Math.max(0, Math.min(last, Math.ceil(to)))
  return {
    tf,
    t: ts[ref],
    tail: to - ref,
    span: to - from,
    start: edge(firstBar, Math.max(0, from - firstBar)),
    end: edge(lastBar, Math.min(1, to + 1 - lastBar)),
    left: Math.max(0, -from),
    right: Math.max(0, to - last),
  }
}

export function projectRange(ts, tf, symbol, info, acrossIntervals = false) {
  if (!ts.length || !info || !tf || !(info.span > 0)) return
  if (tf === info.tf) {
    // Preserve fractional scrolling and right padding exactly on like charts.
    if (info.t < ts[0] && !acrossIntervals) return
    const i = lower(ts, info.t)
    const to = (ts[i] === info.t ? i : Math.max(0, i - 1)) + info.tail
    return { from: to - info.span, to }
  }
  if (!acrossIntervals) return
  const { start, end, left, right, span } = info
  // Project each edge into actual loaded candles. A weekend, maintenance
  // break or missing print takes no horizontal space in the receiving chart.
  const at = (time) => {
    const open = bucket(time, tf, symbol)
    const i = lower(ts, open)
    if (ts[i] !== open) return i
    return i + (time - open) / (afterBucket(open, tf, symbol) - open)
  }
  const a = left ? 0 : at(start)
  const b = right ? ts.length : at(end)
  const visible = span + 1 - left - right
  if (!(visible > 0)) return
  // No overlap (e.g. moving from hourly context into limited seconds history):
  // keep the nearest available bar on screen. Charts need at least two bars.
  const mapped = b > a ? b - a : Math.min(ts.length, (info.tf / tf) * visible)
  const bars = Math.max(2, (mapped / visible) * (span + 1))
  const to =
    right || b >= ts.length
      ? ts.length - 1 + (bars * right) / (span + 1)
      : left || a <= 0
        ? bars - 1 - (bars * left) / (span + 1)
        : (a + b + bars) / 2 - 1
  return { from: to + 1 - bars, to }
}

// Translate the actual change in horizontal spacing into a price range.
// Keeping each edge proportional to its distance from the pointer leaves
// that price at the same pixel, even with asymmetric price margins.
export function zoomPriceRange(range, pivot, before, after, tick) {
  if (
    !range ||
    ![range.from, range.to, pivot, before, after, tick].every(Number.isFinite) ||
    before <= 0 ||
    after <= 0 ||
    before === after ||
    tick <= 0 ||
    range.to <= range.from
  )
    return
  const span = range.to - range.from
  const ratio = Math.max(Math.min(1, (4 * tick) / span), before / after)
  if (ratio === 1) return
  const from = pivot + (range.from - pivot) * ratio,
    to = pivot + (range.to - pivot) * ratio
  if (Number.isFinite(from) && Number.isFinite(to) && to > from) return { from, to }
}

export function visiblePriceOverlap(rows, view, prices) {
  if (!view || !prices) return true
  const first = Math.max(0, Math.floor(view.from)),
    last = Math.min(rows.length - 1, Math.ceil(view.to))
  if (first > last) return true
  for (let i = last; i >= first; i--) {
    if (rows[i].high >= prices.from && rows[i].low <= prices.to) return true
  }
  return false
}
