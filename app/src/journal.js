import { matchFill, removePlan, savedPlan } from './journal-position.js'
import { lower } from './engine.js'
import { detectTradeContext } from './journal-signals.js'
import { entryView } from './journal-context.js'

// Only capture new executions. A pre-journal trade has no trustworthy historical markings.
const recorded = new WeakMap()
const olderEntries = new WeakSet()
export function resumeJournal({ account }) {
  recorded.set(account, account.trades.length)
  if (account.open?.entryView && !account.open.entryView.drawings)
    olderEntries.add(account.open.entryView)
}

export function recordTrades(session, view, feeds) {
  const { account, source, base, drawings } = session
  const snapshot = (t) =>
    structuredClone(drawings.filter((d) => d.symbol === t.symbol).map(({ planNotes, ...d }) => d))
  function capture(t) {
    const origin = t?.entryView
    if (!origin || origin.drawings || olderEntries.has(origin)) return
    // A linked drawing can be removed between preview and fill. Its archived
    // notes still belong to this order, even if a different plan now overlaps.
    const plan = origin.planId ? savedPlan(session, origin) : matchFill(session, t)
    if (plan) {
      origin.planId = plan.planId
      if (plan.note) t.note ??= plan.note
      if (plan.review) t.review ??= structuredClone(plan.review)
    }
    removePlan(session, origin.planId)
    origin.drawings = snapshot(t)
    origin.source = source
    origin.base = base
    origin.price = t.entry
    origin.qty = t.qty
  }
  capture(account.open)
  for (let i = recorded.get(account) ?? 0; i < account.trades.length; i++) {
    const t = account.trades[i]
    // A resting order can enter and exit on the same base candle.
    capture(t)
    const origin = t.entryView || entryView(view, t.symbol)
    removePlan(session, origin.planId)
    const journal = {
      source,
      base,
      tf: origin.tf || base,
      chart: origin.chart,
      ...(origin.planId && { planId: origin.planId }),
      ...(origin.initialStop != null && { initialStop: origin.initialStop }),
      ...(origin.initialTarget != null && { initialTarget: origin.initialTarget }),
      signalsChecked: true,
      drawings: snapshot(t),
      ...(origin.drawings && {
        entryDrawings: origin.drawings,
        entrySource: origin.source,
        entryBase: origin.base,
        entryPrice: origin.price,
        entryQty: origin.qty,
      }),
    }
    // A partial exit and the surviving position must never share editable fields.
    if (t.review) t.review = structuredClone(t.review)
    const detected = detectTradeContext(t, journal, feeds)
    if (detected.target || detected.confluences.length) {
      journal.detected = detected
      t.review = { ...t.review }
      if (detected.target) t.review.targets ??= [detected.target.name]
      if (detected.confluences.length)
        t.review.confluences = [
          ...new Set([...(t.review.confluences || []), ...detected.confluences]),
        ]
    }
    delete t.entryView
    // Downloaded futures history can change on refresh. Preserve the actual minutes seen by
    // this replay, including the entry and some lead-in, through the exit only.
    if (['NQ', 'ES'].includes(t.symbol) && source === t.symbol + '-60' && feeds[t.symbol]) {
      const a = feeds[t.symbol]
      const first = Math.max(0, lower(a, t.start, 6) - 180)
      const last = lower(a, t.end + 1, 6)
      journal.bars = Array.from(a.subarray(first * 6, last * 6))
    }
    t.journal = journal
  }
  recorded.set(account, account.trades.length)
}
const suffix = /(?: · (?:Rewind|Branch)(?: \d+)?)+$/
export function cleanSession(item) {
  if (!item?.account?.r || typeof item.name !== 'string') return
  const r = item.account.r
  if (r.classic == null && item.classic) r.classic = true
  item.classic = !!r.classic
  item.name = item.name.replace(suffix, (tail) => {
    const segments = tail.split(' · ').slice(1)
    if (segments.length < 2) return tail
    return ' · ' + segments.at(-1).split(' ')[0] + ' ' + segments.length
  })
}
export function branchTitle(name, back, items) {
  const base = name.replace(suffix, '').slice(0, 34).trimEnd() + (back ? ' · Rewind' : ' · Branch')
  const existing = new Set(items.map((item) => item.name))
  let result = base
  for (let n = 2; existing.has(result); n++) result = base + ' ' + n
  return result
}
