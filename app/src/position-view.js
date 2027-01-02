import { afterBucket, bar, defaults, lower } from './engine.js'
import { pricePlan } from './geometry.js'
import { cashLabel, isExtra, market, pointValue, snapPrice } from './markets.js'

// Fractional lots belong to the drawing only. Keep full precision until display
// so rounding the quantity never changes the projected account balances.
export function planBalance(account) {
  const r = account?.r
  return r?.prop ? r.prop.size * 1000 : (r?.cash ?? defaults.cash)
}
export function positionSizing(d, account, symbol = d.symbol) {
  const { risk, reward } = pricePlan(d, symbol)
  const cash = d.planCash ?? planBalance(account)
  const riskCash = (cash * (d.planRisk ?? 1)) / 100
  const qty = riskCash / (risk * pointValue(symbol) * (d.planLot ?? 1))
  const ratio = reward / risk
  return {
    qty,
    ratio,
    riskCash,
    targetAmount: cash + riskCash * ratio,
    stopAmount: cash - riskCash,
  }
}

// A position drawing measures points from the first observed touch of entry.
// The right edge limits the observation window. It does not force an exit.
export function positionOutcome(
  d,
  { list = [], tf, feed, minutes, olderMinutes, now, base, symbol = d.symbol },
) {
  const { side, at, target, stop } = pricePlan(d, symbol)
  const start = Math.min(d.a.t, d.b.t)
  const end = Math.min(
    afterBucket(Math.max(d.a.t, d.b.t), d.planFrame || tf, symbol),
    Math.floor(now) + base,
  )
  const result = { status: 'waiting', enteredAt: null, time: null, price: null, pnl: null }
  if (end <= start) return result
  const lowExit = Math.min(stop, target),
    highExit = Math.max(stop, target)
  function observe(time, open, high, low, close) {
    if (result.enteredAt == null) {
      if (low > at || high < at) return false
      result.enteredAt = time
      // The wick on the opening side may predate the touch. Only the close
      // can prove a reversal back through an exit on that side.
      if (open > at) high = Math.max(at, close)
      if (open < at) low = Math.min(at, close)
      open = at
    }
    // Measure to the planned levels. A gap at the open has known priority,
    // otherwise resolve a two-sided source candle conservatively, stop first.
    const stopped = side > 0 ? low <= stop : high >= stop
    const won = side > 0 ? high >= target : low <= target
    const profit = won && (!stopped || side * (open - target) >= 0)
    result.status = profit ? 'target' : stopped ? 'stop' : 'open'
    result.price = profit ? target : stopped ? stop : close
    result.time = time
    result.pnl = snapPrice(symbol, side * (result.price - at)) || 0
    return profit || stopped
  }

  // Only take entire source candles in [from, until). Minute context ends
  // before the second tape begins, even if a minute overlaps the seam.
  const sources = []
  function include(data, step, until) {
    if (!data?.length) return
    const to = lower(data, until - step + 1, 6) * 6
    if (to && data[to - 6] >= start) sources.push({ data, step, to })
  }
  // A higher-timeframe candle can straddle the hourly/minute seam.
  // Read its prefix in source order before testing the newer suffix.
  const oldest = minutes?.[0] ?? feed?.[0] ?? Infinity
  if (olderMinutes && start < oldest) {
    const pages = olderMinutes(start, Math.min(end, oldest))
    if (pages?.error || pages?.loading)
      return { ...result, status: pages.error ? 'unavailable' : 'loading' }
    for (const page of pages?.data || []) include(page.data, page.step, Math.min(end, oldest))
  }
  include(minutes, 60, Math.min(end, feed?.[0] ?? Infinity))
  include(feed, base, end)
  function detail(from, until) {
    for (const { data, step, to } of sources) {
      if (from + step > until || data[0] + step > until || data[to - 6] < from) continue
      const last = until === end ? to : Math.min(to, lower(data, until - step + 1, 6) * 6)
      for (let i = lower(data, from, 6) * 6; i < last; i += 6) {
        // Use the same normalization as the chart for exact decimal touches.
        const b = bar(data, i / 6, symbol)
        if (observe(b.time, b.open, b.high, b.low, b.close)) return true
      }
    }
    return false
  }

  // Complete chart candles cheaply rule out most touches. Resolve possible
  // touches in source order, including both cropped edges and the developing
  // candle. Older chart history can predate both local detail arrays.
  const firstDetail = sources[0]?.data[0] ?? oldest
  let cursor = start
  for (const b of list) {
    if (b.time < start) continue
    if (b.time >= end) break
    const next = afterBucket(b.time, tf, symbol)
    if (next > end) break
    if (cursor < b.time && detail(cursor, b.time)) return result
    const possible =
      result.enteredAt == null
        ? b.low <= at && b.high >= at
        : b.low <= lowExit || b.high >= highExit
    if (possible && tf > base && next > firstDetail) {
      if (detail(b.time, next)) return result
    } else if (observe(b.time, b.open, b.high, b.low, b.close)) return result
    cursor = next
  }
  if (cursor < end) detail(cursor, end)
  // An aggregate's timestamp is its open. Locate the actual closing print
  // even when a quiet candle needed no intrabar scan.
  const last = sources.at(-1)
  if (result.status === 'open' && last) result.time = Math.max(result.time, last.data[last.to - 6])
  return result
}

const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format
const tint = (color, opacity) =>
  color +
  Math.round((opacity * 255) / 100)
    .toString(16)
    .padStart(2, '0')

const combine = (...parts) => parts.join('')
function stats(d, view, outcome, left, right, tp, sl) {
  const { join = combine } = view
  const { y, width, height, paint, badgeAt, price, svg, account, symbol = d.symbol } = view
  const { at, target, stop, risk, reward, side } = pricePlan(d, symbol)
  const { precision, tick, unit } = market(symbol)
  const { ratio, qty, targetAmount, stopAmount } = positionSizing(d, account, symbol)
  const { size, profitColor, riskColor } = paint
  const cx = (Math.max(0, left) + Math.min(width, right)) / 2
  const direction = side > 0 ? 'Long' : 'Short'
  const ratioText = Number(ratio < 0.01 ? ratio.toPrecision(2) : ratio.toFixed(2))
  const units = qty > 0 && qty < 0.001 ? Number(qty.toPrecision(3)) : quantity(qty)
  const status = outcome.status === 'open' ? 'Open' : 'Closed'
  const pnl =
    outcome.status === 'loading'
      ? 'Loading history…'
      : outcome.status === 'unavailable'
        ? 'History unavailable'
        : outcome.pnl == null
          ? 'Awaiting entry'
          : status + ' PnL: ' + price(outcome.pnl)
  const sizeText = isExtra(symbol)
    ? ' × ' + unit + (d.planLot && d.planLot !== 1 ? ' × ' + d.planLot : '')
    : ''
  const center = d.compact
    ? [direction + '  ' + price(at) + '   ' + ratioText + 'R']
    : [pnl + ', Qty: ' + units + sizeText, 'Risk/reward ratio: ' + ratioText]
  const color = outcome.pnl > 0 ? profitColor : outcome.pnl < 0 ? riskColor : '#616670'
  const wrap = width < size * 30 + 24 && height >= 6 * (size + 4) + 38
  const level = (name, value, points, amount) => {
    if (d.compact) return [name + '  ' + price(value)]
    const distance =
      name + ': ' + points.toFixed(precision) + ' (' + ((points * 100) / at).toFixed(3) + '%)'
    const ticks = Math.round(points / tick)
    const cash = isExtra(symbol) ? cashLabel(symbol, amount) : Number(amount.toFixed(2))
    const balance = ticks + ', Amount: ' + cash
    return wrap ? [distance, balance] : [distance + ' ' + balance]
  }
  const targetLines = level('Target', target, reward, targetAmount)
  const stopLines = level('Stop', stop, risk, stopAmount)

  // Keep the entry knobs uncovered. Reserve room for all three measured
  // badges before clamping a short plan or one near the edge of a pane.
  const half = (lines) => ((size + 2) * lines.length + 6) / 2
  const midHalf = half(center),
    edgeHalf = half(targetLines)
  const margin = 3 + edgeHalf * 2 + 4 + midHalf
  const offset = midHalf + 12
  const minimum = margin + (height > 180 ? 29 : 0)
  const fits = (cy) => cy >= minimum && cy <= height - margin
  const clear = (cy, knob) => Math.abs(cy - knob) > midHalf + 7
  const flip =
    !fits(y + offset) ||
    (!clear(y + offset, Math.max(sl, tp)) &&
      fits(y - offset) &&
      clear(y - offset, Math.min(sl, tp)))
  const mid = Math.max(minimum, Math.min(height - margin, flip ? y - offset : y + offset))
  const gap = midHalf + edgeHalf + 10
  const edge = (v, dir) =>
    dir > 0 ? Math.max(mid + gap, v + edgeHalf + 14) : Math.min(mid - gap, v - edgeHalf - 14)
  return svg(
    'g',
    {
      class: 'plan-stats' + (d.alwaysShow ? ' always' : ''),
      'data-outcome': outcome.status,
      'data-side': d.type,
    },
    join(
      badgeAt(cx, edge(tp, -side), targetLines, profitColor, 'target', paint),
      badgeAt(cx, mid, center, color, 'entry', paint),
      badgeAt(cx, edge(sl, side), stopLines, riskColor, 'stop', paint),
    ),
  )
}

export function positionView(d, view) {
  const { join = combine } = view
  const { x, y, u, xAt, indexOf, yAt, paint, svg, stroke, box, line, handle, width, height } = view
  const left = Math.min(x, u),
    right = Math.max(x, u)
  const { target, stop } = pricePlan(d, view.symbol)
  const tp = yAt(target),
    sl = yAt(stop)
  if (right < 0 || left > width || Math.max(tp, sl) < 0 || Math.min(tp, sl) > height)
    return { out: '', handles: '' }
  const profit = tint(paint.profitColor, paint.profitOpacity)
  const loss = tint(paint.riskColor, paint.riskOpacity)
  const outcome = positionOutcome(d, view)
  let out = join(
    svg('g', { 'data-zone': 'target' }, box(left, y, right, tp, profit)),
    svg('g', { 'data-zone': 'stop' }, box(left, y, right, sl, loss)),
  )
  if (outcome.enteredAt != null) {
    const at = (time) => Math.max(left, Math.min(right, xAt(indexOf(time))))
    const from = at(outcome.enteredAt),
      to = at(outcome.time),
      mark = yAt(outcome.price)
    out = join(
      out,
      svg(
        'g',
        { 'data-progress': outcome.status, 'pointer-events': 'none' },
        join(
          box(from, y, to, mark, outcome.pnl >= 0 ? profit : loss),
          stroke(from, y, to, mark, paint.color, paint.weight, '4 5'),
        ),
      ),
    )
  }
  out = join(
    out,
    line(left, y, right, y, paint.color),
    stats(d, view, outcome, left, right, tp, sl),
  )
  // The colored boundary can be dragged anywhere along its length. Leave
  // room to grab the body when the trade is only a few pixels high.
  if (!d.fixed) {
    for (const [edge, level] of [
      ['stop', sl],
      ['target', tp],
    ]) {
      out = join(
        out,
        svg('line', {
          'data-edge': edge,
          x1: left,
          x2: right,
          y1: level,
          y2: level,
          stroke: 'transparent',
          'stroke-width': Math.min(16, Math.abs(y - level)),
        }),
      )
    }
  }
  const endHint =
    left === right
      ? 'Drag the left half for entry or the right half for end time'
      : 'Drag to change the end time'
  const handles = join(
    handle(left, y, 'entry', 'circle', 'Drag left or right for entry time, up or down for price'),
    handle(right, y, 'bx', 'square', endHint),
    handle(left, sl, 'stop', 'square', 'Drag to change the stop loss'),
    handle(left, tp, 'target', 'square', 'Drag to change the profit target'),
  )
  return { out, handles }
}
