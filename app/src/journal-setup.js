import { afterBucket, bucket, day, series, shiftBucket } from './engine.js'
import { isPosition } from './geometry.js'

// A setup has two clocks. The ledger records when a decision became known.
// Its picture can belong to a drawing made days earlier. Never backdate a
// trade, a Faded outcome or the order matching clock to repair the picture.
export function setupDrawing(item, p) {
  return item.drawings?.find(
    (d) =>
      d.planId &&
      d.planId === p.planId &&
      d.symbol === p.symbol &&
      d.type === (p.dir > 0 ? 'long' : 'short'),
  )
}

export function anchors(d) {
  if (!isPosition(d?.type) || !Number.isSafeInteger(d.a?.t) || !Number.isSafeInteger(d.b?.t)) return
  return [Math.min(d.a.t, d.b.t), Math.max(d.a.t, d.b.t)]
}

export function historicalPlan(p, d) {
  if (!p.status) return false
  const range = p.journal.anchors ?? anchors(d)
  if (!range) return false
  const right = afterBucket(range[1], p.journal.tf, p.symbol)
  // Older releases initialized all pre-journal drawings at the load cursor.
  // Never transplant that day's prints or an unrelated later touch.
  return (
    right <= p.start &&
    (day(right - 1, p.symbol) < day(p.start, p.symbol) || p.candles?.[0]?.time >= right)
  )
}

export function setupView(item, p) {
  const d = setupDrawing(item, p)
  const { symbol, journal } = p
  const range = journal.anchors ?? anchors(d)
  const base = journal.base || item.base
  const tf = Math.max(base, journal.tf)
  const recovered = historicalPlan(p, d)
  const start = recovered
    ? Math.min(afterBucket(range[0], tf, symbol) - base, p.start)
    : p.status === 'missed' && p.touchedAt != null && p.touchedAt < p.start
      ? p.touchedAt
      : p.start
  const touchedAt = recovered ? undefined : p.touchedAt
  const cutoff = Math.min(item.at, item.endAt ?? Infinity) + item.base - base
  const at = p.status === 'missed' && touchedAt >= start && touchedAt <= cutoff ? touchedAt : start
  // A later order touch can be in a completely different price range. Preserve
  // the decision date but center the thumbnail and replay on the real touch.
  const candles = at === p.start ? p.candles : undefined
  return { ...p, start, at, range, recovered, touchedAt, candles }
}

export function setupRows(item) {
  // Plan IDs are stable across undo, restore, classification and promotion.
  // Never collapse different ideas based on prices, nor distinct exit fills.
  const used = new Set(
    [item.account.open, ...item.account.trades].flatMap((t) =>
      [t?.journal?.planId, t?.entryView?.planId].filter(Boolean),
    ),
  )
  function rows(list, key) {
    return (list || []).flatMap((p, index) => {
      if (p.planId && used.has(p.planId)) return []
      used.add(p.planId)
      return [{ ...setupView(item, p), [key]: index }]
    })
  }
  const faded = rows(item.fadedSetups, 'fadedIndex')
  return { faded, plans: rows(item.positionPlans, 'planIndex') }
}

export function setupCandles(p, data) {
  const { tf } = p.journal
  const bars = series(data, p.at, tf, 34, p.symbol)
  // A missing archive day must not silently reuse the preceding session.
  return bars.at(-1)?.time === bucket(p.at, tf, p.symbol) ? bars : []
}

// A visible bracket for the inspection layer, even after the drawing has
// been removed. This object never enters the session's drawings or orders.
export function setupChart(p) {
  const { symbol, entry, stop, target, dir, planId, at, journal } = p
  const tf = journal.tf
  const bar = bucket(at, tf, symbol)
  const [left, right] = p.range || []
  const inRange = left != null && bucket(left, tf, symbol) <= bar && right >= bar
  const shape = {
    type: dir > 0 ? 'long' : 'short',
    symbol,
    planId,
    planFrame: tf,
    a: { t: inRange ? left : bar, v: entry },
    b: { t: inRange && right > left ? right : shiftBucket(bar, tf, 8, symbol), v: stop },
    reward: Math.abs(target - entry),
  }
  return {
    ...p,
    setupOnly: true,
    start: at,
    journal: { ...journal, planId, entryDrawings: [shape] },
  }
}
