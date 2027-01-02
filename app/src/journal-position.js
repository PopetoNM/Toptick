import { entryView } from './journal-context.js'
import { afterBucket, bar, lower, series } from './engine.js'
import { market } from './markets.js'
import { isPosition, pricePlan } from './geometry.js'
import { anchors, historicalPlan } from './journal-setup.js'
import { fadedSize } from './faded-performance.js'

// The undo snapshot still references the previous drawing. Link both
// versions on the first edit, even if the plan has no journal yet.
export function linkPlanEdit(previous, next) {
  if (
    isPosition(previous?.type) &&
    previous.type === next.type &&
    previous.symbol === next.symbol
  ) {
    previous.planId ??= crypto.randomUUID()
    next.planId = previous.planId
  }
  return next
}

// Undo changes the drawing, never its journal. The latest notes can also
// have been written after an undo, before redoing that edit.
export function restoreDrawings(current, snapshot) {
  const plans = new Map(current.filter((d) => d.planId).map((d) => [d.planId, d]))
  for (const d of snapshot) {
    const plan = plans.get(d.planId)
    if (plan && plan !== d) d.planNotes = plan.planNotes
  }
  return snapshot
}

// A drawing is an idea, never an execution. New tickets carry a stable link.
// Older drawings need matching price, time, instrument and direction.
export function positionTrade(d, account, tf) {
  if (!d || !isPosition(d.type)) return
  function match(t) {
    if (!t || t.symbol !== d.symbol || t.dir !== (d.type === 'long' ? 1 : -1)) return false
    const id = t.journal?.planId || t.entryView?.planId
    if (id) return id === d.planId
    // Modern fills have already been matched once. A new drawing over an old
    // candle must not inherit that trade by proximity.
    if (t.journal?.entryDrawings || t.entryView?.drawings) return false
    if (
      t.start < Math.min(d.a.t, d.b.t) ||
      t.start >= afterBucket(Math.max(d.a.t, d.b.t), d.planFrame || tf, d.symbol)
    )
      return false
    return [t.limit, t.stopEntry, t.entry].some(
      (v) => v != null && Math.abs(v - d.a.v) <= market(d.symbol).tick + 1e-8,
    )
  }
  if (match(account.open)) return { open: true, trade: account.open }
  const index = account.trades.findLastIndex(match)
  if (index !== -1) return { index, trade: account.trades[index] }
}

export function fadedSetup(item, drawing) {
  return drawing?.planId && item.fadedSetups?.find((f) => f.planId === drawing.planId)
}

export function canFade(item, drawing, tf) {
  if (!drawing || !isPosition(drawing.type)) return false
  if (drawing.planId && item.account.pending?.entryView?.planId === drawing.planId) return false
  return !positionTrade(drawing, item.account, tf)
}

// A skipped setup records a decision at the replay clock, never an order or fill.
// Keep just the visible lead-in, independent of later edits, deletion and feed refresh.
export function markFaded(item, drawing, now, view, feed) {
  if (!canFade(item, drawing, view.tf?.[drawing?.symbol] || item.base)) return
  const saved = fadedSetup(item, drawing)
  if (saved) return saved
  const setup = planSnapshot(item, drawing, now, view, feed)
  removePlan(item, setup.planId)
  item.fadedSetups ??= []
  item.fadedSetups.push(setup)
  return setup
}

function planSnapshot(item, drawing, now, view, feed) {
  const { symbol } = drawing
  const tf = drawing.planFrame || view.tf?.[symbol] || item.base
  const plan = pricePlan(drawing)
  return {
    planId: (drawing.planId ??= crypto.randomUUID()),
    symbol,
    dir: plan.side,
    start: now,
    entry: plan.at,
    stop: plan.stop,
    target: plan.target,
    estimate: fadedSize(drawing, item.account, plan.risk),
    note: drawing.planNotes?.note,
    review: structuredClone(drawing.planNotes?.review),
    journal: {
      ...entryView(view, symbol),
      tf,
      source: item.source,
      base: item.base,
      anchors: anchors(drawing),
    },
    candles: feed?.length ? series(feed, now, tf, 34, symbol) : [],
  }
}

export function removeFaded(item, planId) {
  if (!planId || !item.fadedSetups?.length) return
  item.fadedSetups = item.fadedSetups.filter((setup) => setup.planId !== planId)
  if (!item.fadedSetups.length) delete item.fadedSetups
}

export const planLabels = { pending: 'To review', tried: 'Tried', missed: 'Missed', faded: 'Faded' }

export function savedPlan(item, drawing) {
  return (
    fadedSetup(item, drawing) ||
    (drawing?.planId && item.positionPlans?.find((p) => p.planId === drawing.planId))
  )
}

// Save older anchors on explicit deletion, never during a passive load.
export function retainAnchors(item, d) {
  if (!d?.planId) return
  const p = savedPlan(item, d)
  if (p?.status && !p.journal.anchors) p.journal.anchors = anchors(d)
}

export function removePlan(item, id) {
  if (!id) return
  removeFaded(item, id)
  if (item.positionPlans?.some((p) => p.planId === id)) {
    item.positionPlans = item.positionPlans.filter((p) => p.planId !== id)
    if (!item.positionPlans.length) delete item.positionPlans
  }
}

// The journal owns the decision and notes, even after deleting the shape.
// Revisions of the same idea keep its ID. Never rewrite a deliberate pass.
export function recordPlan(item, d, now, view, feed, legacy = false) {
  if (!isPosition(d?.type) || !d.a || !d.b) return
  const saved = savedPlan(item, d)
  if (saved) {
    if (saved.note != null || saved.review)
      d.planNotes = structuredClone({ note: saved.note, review: saved.review })
    if (!saved.status) return saved
    const plan = pricePlan(d)
    if (
      saved.entry === plan.at &&
      saved.stop === plan.stop &&
      saved.target === plan.target &&
      saved.journal.tf === (d.planFrame || saved.journal.tf)
    ) {
      if (!legacy || saved.journal.anchors) saved.journal.anchors = anchors(d)
      if (!saved.candles?.length && feed?.length && !historicalPlan(saved, d))
        saved.candles = series(feed, saved.start, saved.journal.tf, 34, d.symbol)
      return saved
    }
  } else if (positionTrade(d, item.account, d.planFrame || view.tf?.[d.symbol] || item.base)) return
  const row = planSnapshot(item, d, now, view, feed)
  row.status = saved?.status === 'tried' ? 'tried' : 'pending'
  if (saved?.entry === row.entry && (saved.touchedAt != null || saved.status === 'missed')) {
    if (saved.touchedAt != null) row.touchedAt = saved.touchedAt
    row.status = saved.status
  } else if (
    !legacy &&
    row.status === 'pending' &&
    !historicalPlan(row, d) &&
    row.candles.at(-1)?.close === row.entry
  ) {
    row.touchedAt = now
    row.status = 'missed'
  }
  if (saved) item.positionPlans[item.positionPlans.indexOf(saved)] = row
  else (item.positionPlans ??= []).push(row)
  return row
}

export function syncPlans(item, feeds = {}, now = item.at) {
  for (const d of item.drawings || []) recordPlan(item, d, now, item, feeds[d.symbol], true)
}

export function classifyPlan(item, setup, status, now, drawing, view, feed) {
  if (status === (setup.status || 'faded')) return setup
  if (status === 'faded') {
    if (item.account.pending?.entryView?.planId === setup.planId) return setup
    if (drawing) return markFaded(item, drawing, now, view, feed) || setup
    removePlan(item, setup.planId)
    // An archived drawing can be classified from another session. Start
    // hypothetical performance at this decision, never retroactively.
    if (setup.start !== now) {
      setup.start = now
      setup.candles = feed?.length ? series(feed, now, setup.journal.tf, 34, setup.symbol) : []
      setup.journal.base = item.base
      setup.journal.source = item.source
    }
    delete setup.status
    ;(item.fadedSetups ??= []).push(setup)
    return setup
  }
  if (!setup.status) {
    removeFaded(item, setup.planId)
    ;(item.positionPlans ??= []).push(setup)
  }
  setup.status = status
  if (status === 'pending') delete setup.touchedAt
  return setup
}

// Check the revealed *base* prints even when the flat-account fast path skips
// many shown candles. A price gap over a limit is not evidence of a touch.
export function checkEntries(item, feeds, from, through, times) {
  if (!item.positionPlans?.length || through <= from) return
  for (const p of item.positionPlans) {
    if (p.status !== 'pending') continue
    const data = feeds[p.symbol]
    const drawing = item.drawings.find((d) => d.planId === p.planId)
    if (!data?.length || !drawing || historicalPlan(p, drawing)) continue
    const after = Math.max(from, p.start + (p.journal.base === 60 && item.base === 1 ? 59 : 0))
    const end = lower(data, through + 1, 6)
    for (let i = lower(data, after + 1, 6); i < end; i++) {
      const row = bar(data, i, p.symbol)
      if (row.low <= p.entry && p.entry <= row.high) {
        // The second symbol can have bars outside the shared replay window.
        if (times && times[lower(times, row.time)] !== row.time) continue
        p.status = 'missed'
        p.touchedAt = row.time
        break
      }
    }
  }
}

// For a direct Buy/Sell without a ticket link, accept only one unambiguous,
// active drawing at the exact order/fill level. Never infer a trade from OHLC.
export function matchFill(item, t) {
  const matches = []
  for (const d of item.drawings) {
    if (d.symbol !== t.symbol || !isPosition(d.type) || (d.type === 'long' ? 1 : -1) !== t.dir)
      continue
    const p = savedPlan(item, d)
    if (
      p &&
      !historicalPlan(p, d) &&
      p.entry === d.a?.v &&
      p.start <= t.start &&
      [t.limit, t.stopEntry, t.entry].includes(p.entry)
    )
      matches.push(p)
  }
  if (matches.length === 1) return matches[0]
}

// A date jump can cross history pages absent from both loaded charts. Walk
// those pages only while a drawing is waiting. Defer mutations until the
// account accepts the jump, so a failed read cannot reveal a future touch.
export async function planTouches(item, from, to, current, destination, nextWindow) {
  const waiting = (item.positionPlans || []).filter(
    (p) =>
      p.status === 'pending' &&
      item.drawings.some((d) => d.planId === p.planId && !historicalPlan(p, d)),
  )
  const plans = waiting.map((p) => ({ ...p }))
  const pending = { drawings: item.drawings, base: item.base, positionPlans: plans }
  let page = current
  while (from < to && plans.some((p) => p.status === 'pending')) {
    const end = Math.min(to, page.times.at(-1))
    checkEntries(pending, page.data, from, end, page.times)
    if (end === to || page === destination || !plans.some((p) => p.status === 'pending')) break
    const next = page.more
    if (next == null || next >= destination.a) page = destination
    else {
      const advance = await nextWindow(page.days.get(next)[0])
      if (advance.times.at(-1) <= end)
        throw Error('Cannot verify the next shared trading interval.')
      page = advance
    }
    from = end
  }
  return () => {
    plans.forEach((p, i) => {
      if (p.status === 'missed')
        Object.assign(waiting[i], { status: p.status, touchedAt: p.touchedAt })
    })
  }
}
