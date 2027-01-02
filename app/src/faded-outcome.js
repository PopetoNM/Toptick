import { afterBucket, bar, clock, date, gapLimit, lower, replayIntervals } from './engine.js'
import { calendarDay, journalFeed, keyOf, symbols } from './history.js'
import { secondSource } from './replay-clock.js'
import { cashLabel, isExtra, sourceZone } from './markets.js'
import { fadedEstimate } from './faded-performance.js'
import { quantity } from './session-insights.js'

// Only the saved plan and revealed prices matter. No simulated order, ledger
// write or permanently cached result that could survive an earlier cutoff.
export async function fadedOutcome(plan, item, read, cancelled = () => false) {
  const { symbol, dir, entry, stop, target, start } = plan
  const base = plan.journal?.base ?? item.base
  const source = plan.journal?.source ?? item.source
  const end = Math.min(item.at, item.endAt ?? Infinity)
  if (
    ![start, end, entry, stop, target, base].every(Number.isFinite) ||
    end < start ||
    ![1, -1].includes(dir) ||
    (target - entry) * dir <= 0 ||
    (entry - stop) * dir <= 0
  )
    return { state: 'missing' }

  // A minute timestamp labels the opening of a *completed* bar. After a
  // switch to seconds, don't consume that same minute or peek at a partial one.
  const finer =
    base === 60 && item.base === 1 && secondSource(source) === item.source && !!item.source
  const step = finer ? 1 : base
  const since = start + (finer ? 59 : 0)
  const gap = gapLimit(step)
  const futures = !isExtra(symbol)
  const cutoff = futures ? Math.min(end, afterBucket(start, 86400, symbol) - 1) : end
  const decisionClose = plan.candles?.at(-1)?.close
  let entered = decisionClose === entry ? start : null
  let last = since
  const ended = () => ({ state: entered == null ? 'untouched' : 'neither', entered })
  const missing = { state: 'missing' }
  // Page long FX and BTC replays. journalFeed includes the prior day, so
  // scanning starts strictly after the previous chunk's last observed bar.
  for (let from = since; from <= cutoff && since < cutoff; ) {
    if (cancelled()) return
    const to = Math.min(cutoff, (calendarDay(from) + (step === 1 ? 2 : 30)) * 86400 - 1)
    let page
    try {
      page = await read(symbol, step, from, to, finer ? item.source : source)
    } catch {
      return missing
    }
    if (cancelled()) return
    const rows = page?.data?.[symbol] ?? page
    if (!rows?.length) return missing
    let through = to,
      crossedGap = false
    if (page.intervals) {
      // Paired replays stop at the first break on either leg. A real hit
      // on that last shared bar still counts, but a solo wick beyond it cannot.
      const i = page.intervals.findLastIndex(([a]) => a <= since)
      if (i < 0 || page.intervals[i][1] < start) return missing
      through = Math.min(to, page.intervals[i][1])
      crossedGap = through < to && (to === end || page.intervals[i + 1]?.[0] <= to)
    }
    const first = lower(rows, last + 1, 6)
    if (first === 0 || last - rows[(first - 1) * 6] > gap) return missing
    if (from === since) {
      last = rows[(first - 1) * 6]
      if (decisionClose == null && bar(rows, first - 1, symbol).close === entry) entered = start
    }
    const limit = lower(rows, through + 1, 6)
    const result = (state) => ({ state, entered, at: last })
    for (let i = first; i < limit; i++) {
      const b = bar(rows, i, symbol)
      if (b.time - last > gap) return { state: 'gap', entered }
      last = b.time
      const waiting = entered == null
      if (waiting) {
        if (b.high < entry || b.low > entry) continue
        entered = b.time
      }
      // An opening gap establishes order only for an already active plan.
      if (!waiting) {
        if ((b.open - target) * dir >= 0) return { ...result('tp'), openExit: b.open }
        if ((b.open - stop) * dir <= 0) return { ...result('sl'), openExit: b.open }
      }
      const tp = dir > 0 ? b.high >= target : b.low <= target
      const sl = dir > 0 ? b.low <= stop : b.high >= stop
      if (!tp && !sl) continue
      if (tp && sl) return result('unclear')
      // An extreme on the opening side of an intrabar entry may have come
      // before entry. Only the close can prove the move back to that level.
      const level = tp ? target : stop
      const side = tp ? dir : -dir
      if (waiting && (b.open - entry) * side > 0 && (b.close - level) * side < 0)
        return result('unclear')
      return result(tp ? 'tp' : 'sl')
    }
    if (crossedGap || (to - last > gap && (to < cutoff || cutoff === end)))
      return { state: 'gap', entered }
    from = to + 1
  }
  if (
    end > cutoff ||
    item.endReached ||
    end === item.endAt ||
    (item.account?.status && item.account.status !== 'In progress')
  )
    return ended()
  return { state: entered == null ? 'waiting' : 'active', entered }
}

const labels = {
  waiting: 'Waiting for entry',
  active: 'In play',
  tp: 'TP hit',
  sl: 'SL hit',
  unclear: 'Order unclear',
  missing: 'Data unavailable',
  gap: 'Data gap',
  untouched: 'No entry',
  neither: 'Neither hit',
}

// Reuse the most recent page while walking the visible journal cards.
export function fadedReader(catalog) {
  let key, page
  return async (symbol, base, from, to, source) => {
    const paired = source?.startsWith('pair-')
    const next = [paired ? '' : symbol, base, calendarDay(from), calendarDay(to), source].join('/')
    if (key !== next) {
      if (paired) {
        const data = {}
        const nextPrint = {}
        for (const name of symbols(source)) {
          data[name] = await journalFeed(catalog, name, base, from, to, source)
          nextPrint[name] = catalog[keyOf(source, name)].days[calendarDay(to) + 1]?.[0]
        }
        page = { data, intervals: replayIntervals(data, base, nextPrint) }
      } else page = await journalFeed(catalog, symbol, base, from, to, source)
      key = next
    }
    return page
  }
}

export async function showFadedOutcome(node, plan, item, read, cancelled) {
  const result = await fadedOutcome(plan, item, read, cancelled)
  if (!result || !node.isConnected) return
  const { state, entered, at } = result
  const stamp = (t) =>
    (date(t) === date(plan.start) ? '' : date(t) + ' ') + clock(t) + ' ' + sourceZone(plan.symbol)
  const details = []
  if (entered != null) details.push('Entry ' + stamp(entered))
  if (at != null)
    details.push((state === 'unclear' ? 'Bar' : state.toUpperCase()) + ' ' + stamp(at))
  if (state === 'unclear') details.push('The bar cannot confirm the order of touches.')
  if (state === 'waiting') details.push('Tracking from the moment you marked it.')
  if (state === 'active') details.push('Waiting for TP or SL.')
  if (state === 'gap' || state === 'missing')
    details.push('Incomplete replay data. No result assumed.')
  if (state === 'neither' || state === 'untouched') details.push('Session or backtest ended.')
  const estimate = fadedEstimate(plan, result, item)
  if (estimate && !item.hidePL) {
    const { symbol, qty, net, legacy } = estimate
    const size = isExtra(symbol)
      ? quantity(estimate)
      : qty + (qty === 1 ? ' contract' : ' contracts')
    const amount = (net > 0 ? '+' : '') + cashLabel(symbol, net)
    details.push(size + (legacy ? ' (assumed)' : ''), amount + ' estimated after fees')
    const value = node.parentElement.querySelector('[data-faded-amount]')
    if (value) value.textContent = amount
  }
  const title = details.join(' · ')
  node.dataset.outcome = state
  node.textContent = labels[state]
  node.title = title
  const detail = node.parentElement.querySelector('[data-outcome-detail]')
  if (detail) detail.textContent = title
  const card = node.closest('[data-faded]')
  if (card)
    card.setAttribute(
      'aria-label',
      card.getAttribute('aria-label') + ' · ' + labels[state] + ' · ' + title,
    )
  return estimate
}
