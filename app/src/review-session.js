import { afterBucket, bucket, lower } from './engine.js'
import { isPosition } from './geometry.js'
import {
  linkPlanEdit,
  recordPlan,
  retainAnchors,
  restoreDrawings,
  syncPlans,
} from './journal-position.js'

// A review can belong to a different replay in the gallery. Never use the
// globally active instrument, clock or order ticket as the target of an edit.
export function reviewSession(item, { past = [], future = [], feeds = {}, style, changed }) {
  // Main-chart undo can include other instruments from before the review.
  // Limit journal shortcuts to edits made while this review was open.
  let back = 0,
    forward = 0
  return {
    style,
    get canUndo() {
      return !!back
    },
    get canRedo() {
      return !!forward
    },
    write(drawing, index, view) {
      const previous = index == null ? null : item.drawings[index]
      if (
        index != null &&
        (!previous ||
          previous.symbol !== view.active ||
          (previous.fixed && drawing?.fixed !== false))
      )
        return
      if (drawing && drawing.symbol !== view.active) return
      if (!drawing && !previous) return
      past.push(item.drawings.slice())
      if (past.length > 60) past.shift()
      back = Math.min(back + 1, past.length)
      forward = future.length = 0
      if (!drawing) {
        retainAnchors(item, previous)
        item.drawings.splice(index, 1)
      } else {
        if (previous) item.drawings[index] = linkPlanEdit(previous, drawing)
        else item.drawings.push(drawing)
        // A newly drawn idea starts at the real session clock, never at the
        // earlier point being inspected. Existing fills keep their ledger.
        recordPlan(item, drawing, item.at, view, feeds[drawing.symbol])
      }
      changed()
    },
    undo(redo = false) {
      const [from, to] = redo ? [future, past] : [past, future]
      if (!from.length || !(redo ? forward : back)) return
      back += redo ? 1 : -1
      forward += redo ? -1 : 1
      to.push(item.drawings)
      item.drawings = restoreDrawings(item.drawings, from.pop())
      syncPlans(item, feeds, item.at)
      changed()
    },
  }
}

// The entry and exit can share a timestamp. The Entry button still selects
// the earlier snapshot, and the Exit button selects the later one.
export function originalDrawings(t, now, atEntry) {
  return atEntry || t.end == null || now < t.end
    ? (t.journal?.entryDrawings ?? t.entryView?.drawings ?? t.journal?.drawings)
    : t.journal?.drawings
}

export function linkedDrawing(t, drawings) {
  const id = t.journal?.planId || t.entryView?.planId
  return (
    id &&
    drawings.find(
      (d) =>
        d.planId === id &&
        d.symbol === t.symbol &&
        isPosition(d.type) &&
        d.type === (t.dir > 0 ? 'long' : 'short'),
    )
  )
}

// No later than the last revealed print. If a session changed resolution,
// a minute from the old feed can be used only after its full span was played.
export function reviewThrough(item, t, base) {
  const end = t.end ?? t.start
  const played = Math.min(item.at, item.endAt ?? Infinity) + item.base - base
  if (!(played > end)) return end
  return played
}

// Weekly history can be replaced. Keep the saved candles byte-for-byte, and
// only append newer minutes if the feed still overlaps the saved exit.
export function extendArchive(saved, data, through) {
  const bars = Float64Array.from(saved)
  if (!data?.length || !bars.length) return bars
  const exit = bars.at(-6)
  const first = lower(data, exit + 1, 6)
  const last = lower(data, through + 1, 6)
  if (!first || data[(first - 1) * 6] !== exit || first >= last) return bars
  const joined = new Float64Array(bars.length + (last - first) * 6)
  joined.set(bars)
  joined.set(data.subarray(first * 6, last * 6), bars.length)
  return joined
}

export function replayRange(t, bounds, data, through, drawings, frame) {
  const { first, last } = bounds
  const end = t.end ?? t.start
  const plan = linkedDrawing(t, drawings)
  const right =
    plan && afterBucket(Math.max(plan.a.t, plan.b.t), plan.planFrame || frame, t.symbol) - 1
  // Keep the entry and exit easy to find, even when the session was advanced
  // weeks later. Include the rest of the trading day and any longer plan.
  const dayEnd = afterBucket(end, 86400, t.symbol) - 1
  const limit = Math.min(through, Math.max(dayEnd, right ?? end))
  const max = Math.max(last, lower(data, limit + 1, 6) - 1)
  const focus = right > end ? Math.min(max, lower(data, right + 1, 6) - 1) : last
  return { max: max - first, exit: last - first, focus: Math.max(last, focus) - first }
}

// Index into the traded symbol, which can have gaps even on a paired clock.
// Trading-day boundaries can shorten the last candle of a custom interval.
export function reviewStep(data, first, i, exit, max, frame, symbol, direction) {
  const time = data[(first + i) * 6]
  let next
  if (direction > 0) {
    const start = lower(data, afterBucket(time, frame, symbol), 6)
    next =
      start >= first + max
        ? max
        : Math.min(max, lower(data, afterBucket(data[start * 6], frame, symbol), 6) - 1 - first)
  } else next = Math.max(0, lower(data, bucket(time, frame, symbol), 6) - 1 - first)
  return (next - exit) * (i - exit) < 0 ? exit : next
}
