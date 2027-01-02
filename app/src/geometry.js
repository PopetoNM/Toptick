import { isExtra, market, snapPrice } from './markets.js'

export const isPosition = (type) => type === 'long' || type === 'short'
export const lineTool = (type) =>
  ['line', 'ray', 'extended', 'arrow', 'channel', 'callout', 'fibext'].includes(type)

// Releases through 2.1 stored a free second point and implied 2R. Convert
// only for display and editing. Never rewrite a saved plan just by loading it.
export function pricePlan(d, symbol = d.symbol) {
  const side = d.type === 'long' ? 1 : -1
  const at = d.a.v
  const { tick } = market(symbol)
  const risk = Math.max(tick, snapPrice(symbol, Math.abs(d.b.v - at)))
  const reward = Math.max(tick, snapPrice(symbol, d.reward ?? risk * 2))
  const stop = snapPrice(symbol, at - side * risk)
  const target = snapPrice(symbol, at + side * reward)
  return { side, at, risk, reward, stop, target }
}

// Reflect the trade around its entry, retaining both distances and timestamps.
export function reversePlan(d) {
  const { side, at, risk, reward } = pricePlan(d)
  // The opposite idea must not consume the original setup or inherit its review.
  const { planId, planNotes, ...drawing } = d
  return {
    ...drawing,
    type: side > 0 ? 'short' : 'long',
    b: { ...d.b, v: snapPrice(d.symbol, at + side * risk) },
    reward,
  }
}

export function startPlan(d, end, size) {
  const { tick } = market(d.symbol)
  const risk = Math.max(tick, snapPrice(d.symbol, Math.min(d.a.v - tick, Math.abs(size))))
  const side = d.type === 'long' ? 1 : -1
  return { ...d, b: { t: end, v: snapPrice(d.symbol, d.a.v - side * risk) }, reward: risk }
}

// On a coarser chart the candle open may be earlier than the saved entry.
// Keep that exact timestamp until the pointer crosses into a different bar.
export function dragEntry(d, p, { dx, dy, indexOf, timeAt }) {
  const left = Math.min(d.a.t, d.b.t)
  const right = Math.max(d.a.t, d.b.t)
  let t = left
  if (Math.abs(dx) >= 3) {
    const first = indexOf(left)
    // Clamp by bar across session gaps. If both anchors share a candle,
    // dragging right must not move the entry backwards to the previous one.
    const latest = Math.max(first, indexOf(right) - 1)
    const index = Math.min(indexOf(p.t), latest)
    if (index !== first) t = timeAt(index)
  }
  // A horizontal drag may cross a candle whose magnet would change the price.
  const next = Math.abs(dy) >= 3 ? resizePlan(d, 'entry', p) : d
  if (next.a.v === d.a.v && t === left) return d
  return { ...next, a: { ...next.a, t }, b: { ...next.b, t: right } }
}

// The entry, stop and target are absolute prices. The right edge is an
// independent time anchor. Only a drag on the body translates all four.
export function resizePlan(d, handle, p, nextTime) {
  const { side, at, stop, target } = pricePlan(d)
  const { tick } = market(d.symbol)
  const snap = (v) => snapPrice(d.symbol, v)
  const left = Math.min(d.a.t, d.b.t)
  const right = Math.max(d.a.t, d.b.t)
  const a = { t: left, v: at }
  const b = { t: right, v: stop }
  let tp = target
  if (handle === 'bx') b.t = Math.max(nextTime, p.t)
  if (handle === 'entry') {
    a.v = snap(
      Math.max(Math.min(stop, target) + tick, Math.min(Math.max(stop, target) - tick, p.v)),
    )
  }
  if (handle === 'stop') b.v = snap(Math.max(tick, at - side * Math.max(tick, side * (at - p.v))))
  if (handle === 'target') tp = snap(Math.max(tick, at + side * Math.max(tick, side * (p.v - at))))
  return { ...d, a, b, reward: snap(Math.abs(tp - a.v)) }
}

export function duplicateDrawing(d) {
  // A single translation keeps slope, stop distance and ratio intact.
  const dv = isExtra(d.symbol)
    ? Math.max(4 * market(d.symbol).tick, snapPrice(d.symbol, d.a.v * 0.00005))
    : Math.max(1, Math.round(d.a.v * 0.001) * 0.5)
  const offset = (p) => ({ ...p, v: p.f == null ? snapPrice(d.symbol, p.v + dv) : p.v + dv })
  const copy = { ...d, fixed: false, hidden: false, a: offset(d.a), b: offset(d.b) }
  delete copy.planId
  delete copy.planNotes
  if (d.c) copy.c = offset(d.c)
  if (d.points) copy.points = d.points.map(offset)
  return copy
}
