import { DAY, WEEK, MONTH } from './intervals.js'
import { isExtra, isMini, market, marketSymbols, pointValue, snapPrice } from './markets.js'

export const point = Object.fromEntries(marketSymbols.map((symbol) => [symbol, pointValue(symbol)]))
export const defaults = {
  cash: 25000,
  target: 1250,
  loss: 1000,
  lock: 100,
  max: 20,
  consistency: 40,
  fee: 0.6,
  daily: 0,
  days: 1,
  mode: 'EOD',
}
export const clock = (t) => new Date(t * 1000).toISOString().slice(11, 19)
export const date = (t) => new Date(t * 1000).toISOString().slice(0, 10)
// Futures already encode New York wall time and roll at 18:00. FX and
// crypto timestamps use UTC, including for daily, weekly and monthly bars.
const shift = (symbol) => (isExtra(symbol) ? 0 : 21600)
export const day = (t, symbol) => Math.floor((t + shift(symbol)) / 86400)
// One cent of BTC price movement on 0.01 BTC is 0.0001 USDT.
export const quotePrecision = (symbol) => (market(symbol).kind === 'crypto' ? 4 : 2)
export function round(x, symbol) {
  const scale = 10 ** quotePrecision(symbol)
  const amount = Math.round(x * scale) / scale
  // Currency formatters display negative zero as a loss on a flat short.
  return amount === 0 ? 0 : amount
}
export const tick = (x, symbol) => snapPrice(symbol, x)
function monthStart(t, symbol, step, ahead) {
  const offset = shift(symbol)
  const d = new Date((t + offset) * 1000)
  const size = step / MONTH
  const ordinal = (d.getUTCFullYear() - 1970) * 12 + d.getUTCMonth()
  return Date.UTC(1970, (Math.floor(ordinal / size) + ahead) * size, 1) / 1000 - offset
}
export function bucket(t, step, symbol) {
  if (step >= MONTH && step % MONTH === 0) return monthStart(t, symbol, step, 0)
  if (step >= DAY && step % DAY === 0) {
    // Weekly periods start on Mondays. Count session dates, including weekends.
    const origin = step % WEEK === 0 ? 4 : 0
    return (
      Math.floor(((day(t, symbol) - origin) * DAY) / step) * step + origin * DAY - shift(symbol)
    )
  }
  // A custom interval such as 7m must restart at the trading day boundary.
  if (step <= 86400 && (86400 % step || shift(symbol) % step)) {
    const start = day(t, symbol) * 86400 - shift(symbol)
    return start + Math.floor((t - start) / step) * step
  }
  return Math.floor(t / step) * step
}
export function afterBucket(t, step, symbol) {
  if (step >= MONTH && step % MONTH === 0) return monthStart(t, symbol, step, 1)
  const end = bucket(t, step, symbol) + step
  return step < 86400 && 86400 % step
    ? Math.min(end, (day(t, symbol) + 1) * 86400 - shift(symbol))
    : end
}
// A partial last bar counts as a full chart slot. Keep projected drawing
// anchors and the inverse lookup aligned across session and calendar breaks.
export function shiftBucket(t, step, count, symbol) {
  if (step >= MONTH) return monthStart(t, symbol, step, count)
  if (step >= DAY || DAY % step === 0) return t + count * step
  const start = bucket(t, DAY, symbol)
  const slots = Math.ceil(DAY / step)
  const index = Math.floor((t - start) / step) + count
  const days = Math.floor(index / slots)
  return start + days * DAY + (index - days * slots) * step
}
export function bucketDistance(from, to, step, symbol) {
  if (step >= MONTH) {
    const ordinal = (t) => {
      const d = new Date(day(t, symbol) * DAY * 1000)
      return d.getUTCFullYear() * 12 + d.getUTCMonth()
    }
    return (ordinal(to) - ordinal(from)) / (step / MONTH)
  }
  if (step >= DAY || DAY % step === 0) return (to - from) / step
  const days = day(to, symbol) - day(from, symbol)
  return days * Math.ceil(DAY / step) + (to - from - days * DAY) / step
}
export function lower(a, value, stride = 1) {
  let lo = 0,
    hi = a.length / stride
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (a[mid * stride] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}
export function bar(a, i, symbol) {
  const n = 6 * i
  if (n < 0 || n >= a.length) return null
  // Decoded OHLC rows use price × 100 for all feeds. Fractional cents
  // need normalizing so an exact FX touch compares equal to a limit.
  const scale = market(symbol).scale
  const price = (value) => (scale === 100 ? value / 100 : Math.round(value * (scale / 100)) / scale)
  return {
    time: a[n],
    open: price(a[n + 1]),
    high: price(a[n + 2]),
    low: price(a[n + 3]),
    close: price(a[n + 4]),
    volume: a[n + 5],
  }
}
function extend(candle, next) {
  candle.high = Math.max(candle.high, next.high)
  candle.low = Math.min(candle.low, next.low)
  candle.close = next.close
  candle.volume += next.volume
  return candle
}
export function series(a, t, step, n = 1500, symbol) {
  // Find each bucket backwards from the replay clock, then sum its
  // fractional volume in the same chronological order as incrementalSeries.
  const result = []
  let end = lower(a, Math.floor(t) + 1, 6)
  while (end && result.length < n) {
    let start = end - 1
    const time = bucket(a[start * 6], step, symbol)
    while (start && a[(start - 1) * 6] >= time) start--
    const candle = bar(a, start, symbol)
    candle.time = time
    for (let i = start + 1; i < end; i++) extend(candle, bar(a, i, symbol))
    result.push(candle)
    end = start
  }
  return result.reverse()
}
export const gapLimit = (step) => Math.max(300, step * 20)
export function replayIntervals(feeds, step, next = {}) {
  const maxGap = gapLimit(step)
  function runs(a, symbol) {
    const res = []
    const sessions = !isExtra(symbol)
    const continues = (last, t) => t - last <= maxGap && (!sessions || day(t) === day(last))
    for (let i = 0; i < a.length; i += 6) {
      const t = a[i],
        last = res.at(-1)
      // Some sessions include a print at 17:59:59 just before the next open.
      if (!last || !continues(last[1], t)) res.push([t, t])
      else last[1] = t
    }
    // On a journal page a quiet leg may continue across midnight. Only
    // the next timestamp is needed to establish coverage on the current page.
    const last = res.at(-1)
    if (last && next[symbol] > last[1] && continues(last[1], next[symbol])) last[1] = next[symbol]
    return res
  }
  const [[name, x], [otherName, y] = []] = Object.entries(feeds)
  const windows = runs(x, name),
    other = y ? runs(y, otherName) : null
  return y
    ? windows.flatMap(([l, r]) =>
        other
          .filter(([a, b]) => b >= l && a <= r)
          .map(([a, b]) => [Math.max(a, l), Math.min(r, b)]),
      )
    : windows
}
export function timeline(feeds, step, source) {
  const names = Object.keys(feeds)
  const symbol = names.find(isMini) ?? source?.split('-')[0]
  if (isMini(symbol)) {
    const valid =
      source === 'NQ-1'
        ? symbol === 'NQ' && step === 1
        : step === 60 && (!source || source === symbol + '-60')
    if (!valid || names.length !== 1 || !feeds[symbol]?.length)
      throw Error(symbol + ' requires a separate replay at its recorded resolution.')
  }
  const [x, y] = Object.values(feeds)
  const both = replayIntervals(feeds, step)
  const times = [],
    ends = new Set(),
    dates = new Map()
  for (const [a, b] of both) {
    let i = lower(x, a, 6) * 6,
      j = y ? lower(y, a, 6) * 6 : 0
    while (true) {
      const t = Math.min(x[i] ?? Infinity, y?.[j] ?? Infinity)
      if (t > b) break
      if (x[i] === t) i += 6
      if (y?.[j] === t) j += 6
      if (!dates.has(Math.floor(t / 86400))) dates.set(Math.floor(t / 86400), times.length)
      times.push(t)
    }
    ends.add(times.length - 1)
  }
  return { times: Int32Array.from(times), ends, dates }
}
export function account(rules = defaults) {
  const r = { ...defaults, classic: false, ...rules }
  // r.max becomes the active tier below. Bound the tier schedule once by
  // the stage maximum without changing the catalog or another attempt.
  const tiers = r.prop?.scaling
  if (tiers?.some(([, qty]) => qty > r.max))
    r.prop = {
      ...r.prop,
      scaling: tiers.map(([minimum, qty]) => [minimum, Math.min(qty, r.max)]),
    }
  const a = {
    r,
    status: 'In progress',
    balance: r.cash,
    floor: r.classic ? null : r.cash - r.loss,
    high: r.cash,
    open: null,
    pending: null,
    trades: [],
    pnl: {},
    reason: '',
  }
  syncSize(a)
  syncDaily(a)
  return a
}
export function funded(a) {
  return a.r.prop?.stage === 'funded'
}

// Futures timestamps already represent Eastern wall time. A cutoff ends the
// current session, while 18:00 starts the next exchange day.
function afterClose(t, minutes) {
  if (minutes == null) return false
  const seconds = t % DAY
  return seconds >= minutes * 60 && seconds < 18 * 3600
}
export function expired(a, t) {
  const end = a.r.prop?.expiresAt
  return end > 0 && t >= end
}
export function atCutoff(a, t) {
  // Paired replay also needs a clock event if the traded leg has no print.
  return afterClose(t, a.r.prop?.cutoff) || expired(a, t)
}
export function settledDay(a, t) {
  const prop = a.r.prop
  const lock = prop?.firm === 'topstep' && funded(a) ? 17 * 60 : prop?.cutoff
  return day(t, a.r.symbol) - (afterClose(t, lock) ? 0 : 1)
}
function tierLimit(tiers, profit) {
  return (tiers.findLast(([minimum]) => profit >= minimum) ?? tiers[0])[1]
}
// Limits are absolute contracts for this feed. Cumulative tiers follow
// trading P&L through payouts, while ordinary tiers use retained profit.
function sizeAtClose(a) {
  const prop = a.r.prop
  const tiers = prop?.scaling
  if (!tiers?.length) return a.r.max
  const withdrawn = prop.cumulativeScaling === true ? a.withdrawn || 0 : 0
  return tierLimit(tiers, round(a.balance - a.r.cash + withdrawn))
}
export function syncSize(a) {
  if (a.r.prop) a.r.max = sizeAtClose(a)
}
function syncDaily(a) {
  const tiers = a.r.prop?.dailyScaling
  if (!tiers?.length && !a.r.prop?.dailyPeak) return
  // Independent of the drawdown mode. Only a settled balance can raise
  // the next day's allowance, and a withdrawal cannot undo a prior high.
  a.eodHigh = Math.max(a.eodHigh ?? a.r.cash, a.balance)
  const profit = round(a.eodHigh - a.r.cash)
  if (tiers?.length) a.r.daily = tierLimit(tiers, profit)
  if (a.r.prop.dailyPeak && profit > (a.r.prop.dailyPeak === true ? a.r.loss + 100 : 0))
    a.r.daily = Math.max(a.r.daily, round(profit * 0.6))
}
export function profitGoal(rules, best) {
  if (!rules.consistency) return rules.target
  // Evaluate the best-day rule in cents. A fractional cent requires the next cent.
  const cents = (Math.round(best * 100) * 100) / rules.consistency
  const required = rules.prop?.strictConsistency ? Math.floor(cents) + 1 : Math.ceil(cents)
  return Math.max(rules.target, required / 100)
}
// Intraday trailing needs equity on every bar, without scanning prior days.
const unrealized = (a, mark) => (a.open ? tradeValue(a.open, mark) : 0)
const markedEquity = (a, unreal) => round(a.balance + unreal, a.r.symbol)
export function metrics(a, mark) {
  const unreal = unrealized(a, mark)
  const equity = markedEquity(a, unreal),
    net = round(equity - a.r.cash + (a.r.prop ? a.withdrawn || 0 : 0), a.r.symbol)
  const best = Math.max(0, ...Object.values(a.pnl))
  const days = a.r.prop?.qualifyingWin
    ? Object.values(a.pnl).filter((n) => n >= a.r.prop.qualifyingWin).length
    : Object.keys(a.pnl).length
  if (a.r.classic) return { unreal, equity, net, best, ratio: null, needed: null, days }
  const ratio =
    best > 0 ? (net > 0 ? (Math.round(best * 100) * 100) / Math.round(net * 100) : Infinity) : 0
  const needed = profitGoal(a.r, best)
  return { unreal, equity, net, best, ratio, needed, days }
}
function costBasis(p) {
  return p.basis ?? round(p.entry * point[p.symbol] * p.qty, p.symbol)
}
export function tradeValue(p, price) {
  return round((price * point[p.symbol] * p.qty - costBasis(p)) * p.dir, p.symbol)
}
function book(a, t, amount) {
  const { symbol } = a.r
  const key = day(t, symbol)
  a.balance = round(a.balance + amount, symbol)
  a.pnl[key] = round((a.pnl[key] || 0) + amount, symbol)
}
function trail(a, equity) {
  if (a.r.mode === 'Static') return
  a.high = Math.max(a.high, equity)
  const limit = a.r.prop?.uncappedTrail === true ? Infinity : a.r.cash + a.r.lock
  const next = round(Math.min(limit, a.high - a.r.loss))
  // A payout can permanently lock the floor above the ordinary trailing value.
  a.floor = a.r.prop ? Math.max(a.floor, next) : next
}
function endSession(a) {
  trail(a, a.balance)
  syncSize(a)
  syncDaily(a)
}
function crossedSession(a, t) {
  return a.r.prop && a.lastBarTime != null && day(t) > day(a.lastBarTime)
}
function setOrderTime(a, t) {
  // A paused ticket can be the first event of a new day. Commit settlement
  // only once the order has passed validation, never on a rejected click.
  if (crossedSession(a, t)) endSession(a)
  a.lastBarTime = t
}

export function orderBlock(a, t = a.lastBarTime) {
  if (a.status !== 'In progress')
    return a.r.prop ? 'This account has ended.' : 'This evaluation has ended.'
  if (!a.r.prop) return ''
  if (expired(a, t)) return 'This account has expired.'
  if (a.open && crossedSession(a, t)) return 'Advance replay to settle the previous position.'
  const reason = !a.open && dailyProtection(a, t)
  if (reason) return reason + ' · trading resumes at 18:00 ET.'
  if (afterClose(t, a.r.prop.cutoff)) return 'Session cutoff · trading resumes at 18:00 ET.'
  return ''
}
function requireTrading(a, t) {
  const block = orderBlock(a, t)
  if (block) throw Error(block)
}
// A reversal closes the old side first. Its order quantity can therefore
// exceed the account limit, but the resulting exposure never can.
export function orderCapacity(a, symbol, dir) {
  const p = a.open
  return p?.symbol === symbol ? a.r.max - p.qty * p.dir * dir : a.r.max
}
// Legacy futures accounts can switch between micros. Each E-mini can
// only fill orders and advance the risk clock for its own account.
const sameFuturesFeed = (a, symbol) =>
  a.r.symbol === symbol || (!isMini(a.r.symbol) && !isMini(symbol))
function validateOrder(a, o, t) {
  if (
    typeof o.symbol !== 'string' ||
    !Object.hasOwn(point, o.symbol) ||
    ![1, -1].includes(o.dir) ||
    !Number.isSafeInteger(o.qty) ||
    o.qty < 1
  )
    throw Error('Invalid order size, symbol or direction.')
  const capacity = crossedSession(a, t) ? sizeAtClose(a) : orderCapacity(a, o.symbol, o.dir)
  if (o.qty > capacity)
    throw Error('Maximum position size is ' + (a.open ? a.r.max : capacity) + '.')
  if ((isExtra(o.symbol) || isExtra(a.r.symbol)) && (!a.r.classic || a.r.symbol !== o.symbol))
    throw Error('FX and crypto require a classic account for the selected symbol.')
  if (!sameFuturesFeed(a, o.symbol)) {
    const symbol = isMini(o.symbol) ? o.symbol : a.r.symbol
    throw Error(symbol + ' requires its own replay account.')
  }
  if (![o.sl, o.tp].every((v) => Number.isFinite(v) && v >= 0 && v === tick(v, o.symbol)))
    throw Error('Use increments of ' + market(o.symbol).tick + '.')
  if (o.limit != null && o.stopEntry != null) throw Error('Choose a limit or a stop entry.')
  for (const [type, price] of [
    ['limit', o.limit],
    ['stop', o.stopEntry],
  ]) {
    if (price != null && (!Number.isFinite(price) || price <= 0 || tick(price, o.symbol) !== price))
      throw Error('Invalid ' + type + ' price.')
  }
  const trigger = o.limit ?? o.stopEntry
  if (trigger != null && (o.dir > 0 ? o.sl : o.tp) >= trigger)
    throw Error('Stop and target prices must be positive.')
}
export function place(a, o) {
  requireTrading(a)
  if (a.open || a.pending) throw Error('Close or cancel the current order first.')
  validateOrder(a, o, a.lastBarTime)
  a.pending = { ...o }
}

// Price fields and position drawings pin their exits to the submitted prices.
// Distance fields (and older saves) measure from the actual fill instead.
export function orderExits(o, fill = o.limit ?? o.stopEntry) {
  const trigger = o.limit ?? o.stopEntry ?? fill
  const exit = (fixed, distance) => {
    const anchor = fixed ? trigger : fill
    return anchor != null && distance ? tick(anchor + o.dir * distance, o.symbol) : null
  }
  return { stop: exit(o.fixedSL, -o.sl), target: exit(o.fixedTP, o.tp) }
}

export const executableLimit = (o, mark) => o.limit != null && (o.limit - mark) * o.dir >= 0

function validateMark(mark, symbol) {
  if (!Number.isFinite(mark) || mark <= 0 || tick(mark, symbol) !== mark)
    throw Error('A valid market price is required.')
}

// Accept a limit at the displayed quote or better immediately. A resting order
// must wait for new replay data and may never consume the already visible wick.
export function submitEntry(a, o, mark, time) {
  if (o.limit == null && o.stopEntry == null) return executeMarket(a, o, mark, time)
  requireTrading(a, time)
  if (a.open || a.pending) throw Error('Close or cancel the current order first.')
  validateOrder(a, o, time)
  validateMark(mark, o.symbol)
  if (!Number.isSafeInteger(time) || time < 0 || time < a.lastBarTime)
    throw Error('Invalid or stale replay time.')
  if (o.stopEntry != null && (o.stopEntry - mark) * o.dir <= 0)
    throw Error('A buy stop must be above market and a sell stop below it.')
  if (!executableLimit(o, mark)) {
    setOrderTime(a, time)
    a.pending = { ...o }
    return null
  }
  const { stop, target } = orderExits(o, mark)
  const sl = stop == null ? 0 : tick((mark - stop) * o.dir, o.symbol)
  const tp = target == null ? 0 : tick((target - mark) * o.dir, o.symbol)
  if ((stop != null && sl <= 0) || (target != null && tp <= 0))
    throw Error('The market has already crossed an exit. Adjust the bracket.')
  const fill = executeMarket(a, { ...o, limit: null, sl, tp }, mark, time)
  if (a.open) a.open.limit = o.limit
  return fill
}

function enter(a, o, entry, start) {
  a.open = {
    ...o,
    entry,
    start,
    ...orderExits(o, entry),
  }
  // Only a filled position can own reduce-only orders.
  delete a.open.exitTargets
  if (o.entryView) {
    const { planNotes, ...view } = o.entryView
    a.open.entryView = { ...view, initialStop: a.open.stop, initialTarget: a.open.target }
    if (planNotes?.note) a.open.note = planNotes.note
    if (planNotes?.review) a.open.review = structuredClone(planNotes.review)
  }
  book(a, start, -o.qty * a.r.fee)
}
// A manual reduction cancels the farthest limits first, reserving a contract
// for the final TP if present. Never change a previously submitted array.
function clipTargets(targets, available) {
  const kept = []
  for (const { price, qty } of targets) {
    if (available <= 0) break
    kept.push({ price, qty: Math.min(qty, available) })
    available -= qty
  }
  return kept
}
function close(a, t, price, why, { qty = a.open.qty, price: filledLimit } = {}) {
  const { basis, exitTargets, ...p } = a.open
  const total = tradeValue(a.open, price)
  const gross = qty === p.qty ? total : round((total * qty) / p.qty, p.symbol)
  const fee = round(qty * a.r.fee, p.symbol)
  book(a, t, gross - fee)
  a.trades.push({
    ...p,
    ...(filledLimit && { target: filledLimit }),
    qty,
    exit: price,
    end: t,
    gross,
    net: round(gross - 2 * fee, p.symbol),
    why,
  })
  if (qty === p.qty) {
    a.open = null
    if (a.r.prop) delete a.lastMark
  } else {
    // A weighted entry can split a cent across contracts. Leave any rounding
    // difference with the remaining position so realized + unrealized reconciles.
    p.qty -= qty
    p.basis = round(price * point[p.symbol] * p.qty - p.dir * (total - gross), p.symbol)
    if (exitTargets?.length) {
      const remaining = filledLimit
        ? exitTargets.slice(1)
        : clipTargets(exitTargets, p.qty - (p.target ? 1 : 0))
      if (remaining.length) p.exitTargets = remaining
    }
    a.open = p
  }
}
function fail(a, reason) {
  a.status = 'Failed'
  a.reason = reason
  a.pending = null
}
function pauseDay(a, t, reason) {
  a.dailyLock = { day: day(t), reason }
  a.pending = null
}
function dailyLoss(a) {
  const prop = a.r.prop
  return prop?.firm === 'lucid' && !prop.contract && prop.dailyAction !== 'fail' ? 0 : a.r.daily
}
function profitStop(a) {
  const stop = a.r.prop?.profitStop
  return stop > 0 ? stop : 0
}
function dailyProtection(a, t) {
  const key = day(t)
  if (a.r.prop && a.dailyLock?.day === key) return a.dailyLock.reason
  const pnl = a.pnl[key] || 0
  const loss = dailyLoss(a)
  if (loss && pnl <= -loss) return 'Daily loss limit'
  const stop = profitStop(a)
  return stop && pnl >= stop ? 'Daily profit stop' : ''
}
export function evaluationCheck(a) {
  if (a.r.prop?.firm !== 'oneup' || funded(a) || !a.r.prop.contract) return ''
  const profits = Object.values(a.pnl)
    .filter((v) => v > 0)
    .map((v) => Math.round(v * 100))
    .sort((a, b) => b - a)
  const rest = profits.slice(1, 4).reduce((sum, v) => sum + v, 0)
  return rest * 100 < (profits[0] ?? 0) * 80
    ? 'Your next three best days must total at least 80% of your best day.'
    : ''
}
function check(a, t) {
  // Open risk uses equity. A profitable position may trail the floor above cash.
  if (a.open) return
  if (a.balance <= a.floor) return fail(a, 'Drawdown limit')
  if (a.status !== 'In progress') return
  const prop = a.r.prop
  const reason = dailyProtection(a, t)
  if (reason) {
    if (
      !prop ||
      (reason === 'Daily loss limit' &&
        (prop.dailyAction === 'fail' || (prop.firm === 'tpt' && a.balance < a.r.cash)))
    )
      return fail(a, reason)
    pauseDay(a, t, reason)
    // A profit stop can itself supply the last qualifying evaluation trade.
    if (reason !== 'Daily profit stop') return
  }
  if (funded(a) || a.pending) return
  const m = metrics(a, 0)
  if (m.net >= m.needed && m.days >= a.r.days && !evaluationCheck(a)) a.status = 'Passed'
}
function riskFloor(a, t) {
  if (a.r.classic) return -Infinity
  const daily = dailyLoss(a)
  return daily ? Math.max(a.floor, round(a.balance - (a.pnl[day(t)] || 0) - daily)) : a.floor
}
function riskCeiling(a, t) {
  const stop = profitStop(a)
  return stop ? round(a.balance - (a.pnl[day(t)] || 0) + stop) : Infinity
}
function liquidate(a, t, price, profit = false) {
  const daily = !profit && riskFloor(a, t) > a.floor
  close(a, t, price, profit ? 'Daily profit stop' : 'Risk limit')
  if (!a.r.prop) return fail(a, daily ? 'Daily loss limit' : 'Drawdown limit')
  // The closing fee can push a soft loss through the hard floor, or take
  // realized P&L back below an already touched profit stop.
  if (profit) pauseDay(a, t, 'Daily profit stop')
  check(a, t)
}
function protectMark(a, t, mark) {
  const equity = markedEquity(a, unrealized(a, mark))
  if (equity <= riskFloor(a, t)) liquidate(a, t, mark)
  else if (equity >= riskCeiling(a, t)) liquidate(a, t, mark, true)
  else if (a.r.mode === 'Intraday') trail(a, equity)
}
// First tradable tick that reaches the equity threshold, including all fees
// already booked and the exact remaining basis after partial exits.
function riskPrice(a, level, direction) {
  const p = a.open
  const cost = point[p.symbol] * p.qty
  const threshold = round(costBasis(p) + p.dir * (level - a.balance), p.symbol) / cost
  const increment = market(p.symbol).tick
  const quantize = direction > 0 ? Math.ceil : Math.floor
  return quantize(threshold / increment) * increment
}

// Market orders use only the last revealed quote. Repeated clicks while
// paused share a timestamp, but the displayed candle cannot hit new brackets.
export function executeMarket(a, order, mark, time) {
  requireTrading(a, time)
  if (a.pending) throw Error('Cancel the working order first.')
  if (order.limit != null || order.stopEntry != null) throw Error('Expected a market order.')
  const { symbol, dir, qty, sl = 0, tp = 0 } = order
  const o = { symbol, dir, qty, sl, tp }
  validateOrder(a, o, time)
  validateMark(mark, symbol)
  const p = a.open
  if (!Number.isSafeInteger(time) || time < 0 || time < a.lastBarTime || time < p?.start)
    throw Error('Invalid or stale replay time.')
  if (p && p.symbol !== symbol) throw Error('Close ' + p.symbol + ' before trading ' + symbol + '.')
  const adding = p?.dir === dir
  const closed = p && !adding ? Math.min(qty, p.qty) : 0
  let opened = qty - closed
  if (opened && (dir > 0 ? sl : tp) >= mark) throw Error('Stop and target prices must be positive.')
  if (adding && tp)
    validateFinalTarget(p, tick(mark + tp * dir, symbol), p.exitTargets, p.qty + qty)

  setOrderTime(a, time)
  // An add or reversal must not trade through a protection at this quote.
  if (p && a.r.prop) {
    protectMark(a, time, mark)
    if (!a.open) return { action: 'close', closed: p.qty, opened: 0, price: mark, time }
  }
  if (closed) {
    close(a, time, mark, opened ? 'Reverse' : closed === p.qty ? 'Flatten' : 'Reduce', {
      qty: closed,
    })
    // The closing leg alone can finish an evaluation. Never reopen it.
    if (!a.r.classic && !a.open) {
      check(a, time)
      if (orderBlock(a, time)) opened = 0
    }
  }
  if (adding) {
    const total = p.qty + qty
    p.basis = round(costBasis(p) + mark * point[symbol] * qty, symbol)
    p.entry = (p.entry * p.qty + mark * qty) / total
    p.qty = total
    // Existing absolute levels (including amended stops) survive a scale-in.
    if (sl) {
      p.sl = sl
      p.stop = tick(mark - sl * dir, symbol)
    }
    if (tp) {
      p.tp = tp
      p.target = tick(mark + tp * dir, symbol)
    }
    book(a, time, -qty * a.r.fee)
  } else if (opened) {
    enter(
      a,
      { ...o, qty: opened, ...(order.entryView && { entryView: order.entryView }) },
      mark,
      time,
    )
  }

  if (!a.r.classic && a.open) protectMark(a, time, mark)
  else if (!a.r.classic && a.r.mode === 'Intraday') trail(a, a.balance)
  if (a.r.prop && a.open) a.lastMark = mark
  const action = !p
    ? 'open'
    : adding
      ? 'add'
      : opened
        ? 'reverse'
        : closed === p.qty
          ? 'close'
          : 'reduce'
  return { action, closed, opened, price: mark, time }
}

export function reducePosition(a, mark, qty, time) {
  const p = a.open
  if (!p) throw Error('There is no open position to reduce.')
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > p.qty)
    throw Error('Enter a whole quantity from 1 to ' + p.qty + '.')
  return executeMarket(a, { symbol: p.symbol, dir: -p.dir, qty }, mark, time)
}

function validateFinalTarget(p, target, exits = p.exitTargets, size = p.qty) {
  if (!target || !exits?.length) return
  if ((target - exits.at(-1).price) * p.dir <= 0)
    throw Error('Each exit limit must be closer than the final take profit.')
  if (exits.reduce((total, row) => total + row.qty, 0) >= size)
    throw Error('Leave at least one unit for the final take profit or remove it.')
}

// Replace the entire ladder atomically. The replay clock has already consumed
// the displayed wick, so only a new print can fill a resting limit.
export function setExitTargets(a, mark, targets) {
  const p = a.open
  requireTrading(a, a.lastBarTime ?? p?.start)
  if (!p || p.exitNext || a.pending) throw Error('There is no editable position.')
  validateMark(mark, p.symbol)
  if (!Array.isArray(targets)) throw Error('Provide a list of exit limits.')
  const exits = []
  const prices = new Set()
  let available = p.qty
  for (const row of targets) {
    const { price, qty } = row ?? {}
    if (!Number.isSafeInteger(qty) || qty < 1)
      throw Error('Each exit quantity must be a positive whole number.')
    if (qty > available) throw Error('Exit quantities exceed the open position size.')
    if (!Number.isFinite(price) || price <= 0 || tick(price, p.symbol) !== price)
      throw Error('Use positive exit prices in increments of ' + market(p.symbol).tick + '.')
    if ((price - mark) * p.dir <= 0)
      throw Error(
        p.dir > 0 ? 'Sell limits must be above market.' : 'Buy limits must be below market.',
      )
    if (prices.has(price)) throw Error('Combine exit quantities at the same price.')
    prices.add(price)
    available -= qty
    exits.push({ price, qty })
  }
  exits.sort((x, y) => (x.price - y.price) * p.dir)
  validateFinalTarget(p, p.target, exits)
  if (exits.length) p.exitTargets = exits
  else delete p.exitTargets
  // Old saves may predate the clock and the quote used for sparse session settlement.
  a.lastBarTime ??= p.start
  if (a.r.prop) a.lastMark ??= mark
  return true
}

// With no position or working order, only the first close can change the
// trailing floor. Empty days never count toward the evaluation minimum.
export function skipFlat(a, from, to) {
  if (a.status !== 'In progress' || a.open || a.pending)
    throw Error('Finish the current order or position before skipping days.')
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    to <= from ||
    from < a.lastBarTime
  )
    throw Error('Rewind in a separate session.')
  if (expired(a, to)) return expire(a, to)
  if (!a.r.classic && (day(to) > day(from) || afterClose(to, a.r.prop?.cutoff))) {
    endSession(a)
    check(a, from)
  }
  a.lastBarTime = to
}

function expire(a, t, open) {
  // Never use a later session or a post-deadline quote to settle the trade.
  // Expiry ends the attempt even if the forced exit reaches its target.
  if (a.open) {
    const exact = t === a.r.prop.expiresAt && !crossedSession(a, t)
    close(a, exact ? t : a.lastBarTime, exact ? open : a.lastMark, 'Account expired')
  }
  a.lastBarTime = t
  fail(a, 'Account expired')
}
function closeAtCutoff(a, t, price) {
  a.pending = null
  if (a.open) protectMark(a, t, price)
  if (a.open) close(a, t, price, 'Session close')
  endSession(a)
  check(a, t)
}

function processExits(a, b, touchedLimit, touchedStop) {
  const t = b.time
  const d = a.open.dir
  // The opposite wick may predate an intrabar entry. Only the close confirms a reversal.
  let first = touchedLimit || touchedStop ? a.open.entry : b.open
  const worse = d > 0 ? Math.min : Math.max
  const bad = touchedStop ? worse(first, b.close) : d > 0 ? b.low : b.high
  const good = touchedLimit ? b.close : d > 0 ? b.high : b.low

  // A known opening fill precedes either wick. Otherwise resolve ambiguous
  // candles against the position and reprice both risk limits after each fill.
  while (a.open) {
    const p = a.open
    const breach = riskPrice(a, riskFloor(a, t), -d)
    const ceiling = riskCeiling(a, t)
    const profit = ceiling === Infinity ? null : riskPrice(a, ceiling, d)
    if (profit != null && (first - profit) * d >= 0) return liquidate(a, t, first, true)
    if (p.exitNext) return close(a, t, b.open, 'Flatten')

    const partial = p.exitTargets?.[0]
    const target = partial?.price ?? p.target
    const hit = target != null && (good - target) * d >= 0
    const gap = hit && (first - target) * d >= 0
    if (!gap) {
      const stop = p.stop != null && (bad - p.stop) * d <= 0
      const atLimit = (bad - breach) * d <= 0
      if (stop && (!atLimit || (p.stop - breach) * d >= 0))
        return close(a, t, worse(p.stop, first), 'Stop')
      if (atLimit) return liquidate(a, t, worse(breach, first))
      if (profit != null && (good - profit) * d >= 0 && (!hit || (target - profit) * d >= 0))
        return liquidate(a, t, profit, true)
      if (!hit) return
    }

    if (!gap) first = target
    close(a, t, first, gap ? 'Target gap' : 'Target', partial)
    // The commission alone can breach the floor before a second limit fills
    // at this same opening price. Intraday trailing still uses the bar close.
    if (a.open && !a.r.classic && markedEquity(a, unrealized(a, first)) <= riskFloor(a, t))
      return liquidate(a, t, first)
  }
}

// Limits, stops and legacy queued market orders become eligible on the next bar.
export function processBar(a, b, endDay = false, endRange = false, reason = 'Data boundary') {
  if (a.status !== 'In progress') return
  if (!sameFuturesFeed(a, b.symbol)) return
  const t = b.time,
    tracked = a.open || a.pending
  if (tracked && tracked.symbol !== b.symbol) return
  // An FX/crypto UTC date rollover only changes the P&L ledger. A real
  // break in the data still ends the order or position via endRange.
  const sessionClose = endDay && !isExtra(b.symbol)
  // Replaying the displayed bar must never fill a newly placed or amended order.
  if (a.lastBarTime != null && t <= a.lastBarTime) return
  if (expired(a, t)) return expire(a, t, b.open)
  // A sparse feed may jump past the entire cutoff window. Only the previous
  // session's last known quote can settle that day's position and fees.
  if (crossedSession(a, t)) {
    closeAtCutoff(a, a.lastBarTime, a.lastMark)
    if (a.status !== 'In progress') return
  }
  a.lastBarTime = t
  // A bar starts at its timestamp. Nothing after its opening print can
  // influence a forced close or fill a working order once trading stops.
  if (afterClose(t, a.r.prop?.cutoff)) return closeAtCutoff(a, t, b.open)
  if (a.r.prop && a.pending && (orderBlock(a, t) || a.pending.qty > a.r.max)) a.pending = null
  const o = a.pending
  let touchedLimit = false,
    touchedStop = false
  if (o) {
    const trigger = o.limit ?? o.stopEntry
    // Buy stops and sell limits trigger upwards. Sell stops and buy limits trigger downwards.
    const up = o.stopEntry != null ? o.dir > 0 : o.dir < 0
    if (trigger == null || (up ? b.high >= trigger : b.low <= trigger)) {
      const atOpen = trigger == null || (up ? b.open >= trigger : b.open <= trigger)
      const entry = atOpen ? b.open : trigger
      touchedLimit = !atOpen && o.limit != null
      touchedStop = !atOpen && o.stopEntry != null
      enter(a, o, entry, t)
      a.pending = null
    }
  }
  if (a.open) processExits(a, b, touchedLimit, touchedStop)
  if (sessionClose || endRange) {
    if (a.open) close(a, t, b.close, sessionClose ? 'Session close' : reason)
    a.pending = null
  }
  if (a.r.classic) return
  if (a.r.prop && a.open) a.lastMark = b.close
  if (sessionClose) endSession(a)
  if (a.r.mode === 'Intraday') trail(a, markedEquity(a, unrealized(a, b.close)))
  check(a, t)
}

// A replacement bracket takes effect on the next bar. It cannot retroactively trigger.
export function amend(a, mark, stop, target) {
  requireTrading(a)
  const p = a.open
  if (!p || p.exitNext) throw Error('There is no editable position.')
  if (![stop, target].every((x) => Number.isFinite(x) && x >= 0 && tick(x, p.symbol) === x))
    throw Error('Use increments of ' + market(p.symbol).tick + ' or zero.')
  if (stop && (mark - stop) * p.dir <= 0)
    throw Error('The stop must be on the loss side of the current price.')
  if (target && (target - mark) * p.dir <= 0)
    throw Error('The target must be on the profit side of the current price.')
  validateFinalTarget(p, target)
  p.stop = stop || null
  p.target = target || null
}

// Keep only completed historical bars plus the partially revealed current candle.
export function incrementalSeries(a, n = 1100, symbol) {
  let prev = -1,
    step = 0,
    rows = []
  return (t, size) => {
    t = Math.floor(t)
    if (step !== size || t < prev || prev < 0 || t - prev > size * n) {
      rows = series(a, t, size, n, symbol)
      step = size
    } else {
      const end = lower(a, t + 1, 6)
      for (let i = lower(a, prev + 1, 6); i < end; i++) {
        const b = bar(a, i, symbol),
          last = rows.at(-1),
          time = bucket(b.time, size, symbol)
        if (last?.time === time) {
          rows[rows.length - 1] = extend({ ...last }, b)
        } else rows.push({ ...b, time })
      }
      if (rows.length > n) rows = rows.slice(-n)
    }
    prev = t
    return rows.slice()
  }
}
