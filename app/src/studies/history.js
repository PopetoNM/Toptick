import { series } from '../engine.js'

// A chart may contain only a few hours of candles. Intraday levels and
// seasonal studies need the preceding sessions even when they are off screen.
// Only use full chart buckets before the first visible one. Don't mix in
// coarser history, or count a minute that overlaps the start of a tick feed.
export function warmSessions(step, history, tf, first, symbol, study, period) {
  if (!history?.feed?.length || !Number.isFinite(first) || tf >= 86400) return
  const days = study.warmupDays ?? (period || 2) * (study.id === 'weekday' ? 7 : 1) + 2
  const cap = Math.min(115200, Math.ceil((days * 86400) / tf))
  const recent = series(history.feed, first - 1, tf, cap, symbol)
  if (tf >= 60 && history.minutes?.length && recent.length < cap) {
    const cutoff = Math.min(first, history.feed[0])
    const prior = series(history.minutes, cutoff - 60, tf, cap - recent.length, symbol)
    const last = prior.at(-1),
      start = recent[0]
    if (last && start && last.time === start.time) {
      prior.pop()
      start.open = last.open
      start.high = Math.max(last.high, start.high)
      start.low = Math.min(last.low, start.low)
      start.volume += last.volume
    }
    for (const bar of prior) step(bar, true)
  }
  for (const bar of recent) step(bar, true)
}
