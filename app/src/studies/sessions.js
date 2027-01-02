import { day } from '../engine.js'
import { DAY } from '../intervals.js'
import { isExtra } from '../markets.js'

const H = 3600
const bell = 9.5 * H
const half = 10 * H
const balance = 10.5 * H
const normalClose = 16 * H
const finite = Number.isFinite
const span = (a) => a.high - a.low
const mid = (a) => (a.high + a.low) / 2
const pivot = (a) => (a.high + a.low + a.close) / 3
const ratio = (x, y) => (y > 0 ? x / y : NaN)
const pct = (x, y) => 100 * ratio(x, y)
const move = (a) => pct(a.close - a.open, a.open)
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b)
  const k = q * (sorted.length - 1)
  const i = Math.floor(k)
  return sorted[i] + (k - i) * (sorted[Math.ceil(k)] - sorted[i])
}

// Trading date midnight is six hours AFTER the futures roll. The same
// subtraction gives seconds since midnight UTC on the other feeds.
function clock(t) {
  const b = t.b()
  const date = day(b.time, t.symbol)
  const was = t.prev('clock', null)
  const fresh = date !== was?.date
  const x = b.time - date * DAY
  const start = isExtra(t.symbol) ? 0 : -6 * H
  // The runner supplies no interval. Long gaps must never increase the
  // inferred candle width or make an incomplete close look complete.
  const delta = fresh ? Infinity : x - was.x
  const step = Math.min(was?.step ?? Infinity, delta > 0 ? delta : Infinity)
  return t.put('clock', { date, x, start, step, fresh, weekday: (date + 4) % 7 })
}

// Recent US equity calendar in the feed's ET wall clock. A holiday can
// still have Globex prints. Do not treat those as a new cash reference.
function goodFriday(year) {
  // Gregorian computus, returning the trading-day number two days before Easter.
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) - 1) / 86400000
}

function closeTime({ date, weekday }) {
  if (weekday === 0 || weekday === 6) return 0
  const stamp = new Date(date * 86400000)
  const y = stamp.getUTCFullYear()
  const m = stamp.getUTCMonth() + 1
  const d = stamp.getUTCDate()
  const mon = weekday === 1
  const fri = weekday === 5
  const observed = (n) => d === n || (fri && d === n - 1) || (mon && d === n + 1)
  if (
    (m === 1 && (d === 1 || (mon && d === 2) || (mon && y >= 1998 && d >= 15 && d <= 21))) ||
    (m === 2 && mon && d >= 15 && d <= 21) ||
    ((m === 3 || m === 4) && date === goodFriday(y)) ||
    (m === 5 && mon && d >= 25) ||
    (m === 6 && y >= 2022 && observed(19)) ||
    (m === 7 && observed(4)) ||
    (m === 9 && mon && d <= 7) ||
    (m === 11 && weekday === 4 && d >= 22 && d <= 28) ||
    (m === 12 && observed(25)) ||
    (y === 2025 && m === 1 && d === 9) ||
    (y === 2018 && m === 12 && d === 5) ||
    (y === 2012 && m === 10 && (d === 29 || d === 30))
  )
    return 0
  if ((m === 7 && d === 3) || (m === 11 && fri && d >= 23 && d <= 29) || (m === 12 && d === 24))
    return 13 * H
  return normalClose
}

// Do not carry yesterday's reference across a missing ordinary trading
// day. Dates with no cash session can be absent even on the futures tape.
function adjacent(symbol, previous, current) {
  if (current === previous + 1) return true
  if (current <= previous || current - previous > 5 || symbol === 'BTCUSDT') return false
  for (let date = previous + 1; date < current; date++) {
    const weekday = (date + 4) % 7
    if (isExtra(symbol) ? weekday > 0 && weekday < 6 : closeTime({ date, weekday })) return false
  }
  return true
}

function extend(a, b, x) {
  return {
    open: a?.open ?? b.open,
    high: a ? Math.max(a.high, b.high) : b.high,
    low: a ? Math.min(a.low, b.low) : b.low,
    close: b.close,
    volume: (a?.volume ?? 0) + b.volume,
    first: a?.first ?? x,
    last: x,
    highAt: !a || b.high > a.high ? x : a.highAt,
    lowAt: !a || b.low < a.low ? x : a.lowAt,
    gap: a ? Math.max(a.gap, x - a.last) : 0,
    count: (a?.count ?? 0) + 1,
  }
}

// A fixed interval must start at its boundary and use candles that fit.
// Allow sparse prints on seconds charts, never split a straddling OHLC.
function fits(a, from, to, step) {
  return (
    a?.first === from &&
    step > 0 &&
    (to - from) % step === 0 &&
    a.gap <= Math.max(step, 60) &&
    a.last + step === to
  )
}

function fullDay(a, s) {
  if (!a || a.first !== s.start) return false
  // A single roll-aligned bar followed by another roll is a daily input.
  if (!finite(s.step)) return s.x === s.start && a.count === 1
  const end = s.start === 0 ? DAY : 17 * H
  return s.step <= 12 * H && a.last + s.step >= end && a.gap <= Math.max(s.step, 15 * 60)
}

// Previous observed session, including a weekend or long holiday weekend.
// A truncated day invalidates the reference instead of silently reusing
// an older high or close. Only roll the bounded history on a new date.
function trading(t, s) {
  const old = t.prev('trading', null)
  const prior = s.fresh
    ? old && adjacent(t.symbol, old.date, s.date) && fullDay(old.live, s)
      ? old.live
      : null
    : old.prior
  const previous = s.fresh ? null : old.live
  const live = extend(previous, t.b(), s.x)
  if (s.start < 0 && previous && finite(s.step)) {
    // Older index-futures tapes pause 16:15–16:30. Some archives also
    // print just before the roll after the 17:00 maintenance break.
    const lastEnd = previous.last + s.step
    if (lastEnd >= 17 * H || (lastEnd === 16.25 * H && s.x === 16.5 * H)) live.gap = previous.gap
  }
  return t.put('trading', { date: s.date, live, prior })
}

function windowOf(t, s, key, from, to) {
  const old = t.prev(key, null)
  const fresh = old?.date !== s.date
  const prior = fresh
    ? old && adjacent(t.symbol, old.date, s.date) && fits(old.live, from, old.to, s.step)
      ? old.live
      : null
    : old.prior
  let live = fresh ? null : old.live
  if (s.x >= from && s.x < to) live = extend(live, t.b(), s.x)
  const done = s.x >= to && fits(live, from, to, s.step) ? live : null
  return t.put(key, { date: s.date, live, prior, done, to, fresh })
}

// Once-per-observation statistics. Arrays and summaries already stored on
// tape are immutable, even during repeated previews of the closing bar.
function history(t, key, event, observation, n, summarize) {
  const old = t.prev(key, null)
  if (!event) return t.put(key, old)?.value
  const rows = observation == null ? [] : [...(old?.rows ?? []).slice(1 - n), observation]
  const value = rows.length === n ? summarize(rows) : undefined
  return t.put(key, { rows, value }).value
}

const nDays = { period: 10, max: 100 }
const rollHelp = ' Trading days start at 18:00 ET on futures and 00:00 UTC elsewhere.'
const cashHelp = ' US index futures only, ET. Use aligned intraday bars.'
function daily(meta, calc, summarize) {
  return {
    ...meta,
    help: meta.help + rollHelp,
    calc(t, n) {
      const s = clock(t)
      const { live, prior } = trading(t, s)
      const stat = summarize
        ? history(t, 'days', s.fresh && !!prior, prior, n, summarize)
        : undefined
      return calc({ t, s, live, prior, stat, n })
    },
  }
}

function cash(meta, calc) {
  return {
    ...meta,
    cashOnly: true,
    help: meta.help + cashHelp,
    calc(t, n) {
      if (isExtra(t.symbol)) return NaN
      const s = clock(t)
      const end = t.put('end', s.fresh ? closeTime(s) : t.prev('end'))
      if (!end) return NaN
      const rth = windowOf(t, s, 'rth', bell, end)
      const active =
        s.x >= bell &&
        s.x < end &&
        rth.live?.first === bell &&
        (!finite(s.step) || ((end - bell) % s.step === 0 && rth.live.gap <= Math.max(s.step, 60)))
      return calc({
        t,
        s,
        n,
        end,
        active,
        live: rth.live,
        prior: rth.prior,
        fresh: rth.fresh,
        done: rth.done,
      })
    },
  }
}

const price = (meta, lines) => ({ ...meta, lines, overlay: true })
const ladder = ['Pivot', 'R1', 'S1', 'R2', 'S2']
function levels(meta, lines, calc) {
  return daily(price(meta, lines), ({ prior, live, s }) => (prior ? calc(prior, live, s) : NaN))
}
function floor(a, p) {
  return [p, 2 * p - a.low, 2 * p - a.high, p + span(a), p - span(a)]
}
function central(a) {
  const p = pivot(a)
  const r = Math.abs(p - mid(a))
  return [p, p + r, p - r]
}

const pivots = [
  levels(
    {
      id: 'floor',
      name: 'Classic Floor Pivots',
      alias: 'Traditional Pivot Points PP',
      help: 'Prior trading day HLC mean, first reflected support and resistance, then a full range either side.',
    },
    ladder,
    (a) => floor(a, pivot(a)),
  ),
  levels(
    {
      id: 'fib',
      name: 'Fibonacci Pivots',
      help: 'Prior HLC mean with support and resistance at 38.2% and 61.8% of the prior trading range.',
    },
    ladder,
    (a) => {
      const p = pivot(a),
        r = span(a)
      return [p, p + 0.382 * r, p - 0.382 * r, p + 0.618 * r, p - 0.618 * r]
    },
  ),
  levels(
    {
      id: 'woodie',
      name: 'Woodie Pivots',
      help: 'Uses the prior high and low plus twice today’s opening price, divided by four. Requires the session open.',
    },
    ladder,
    (a, b, s) => (b.first === s.start ? floor(a, (a.high + a.low + 2 * b.open) / 4) : NaN),
  ),
  levels(
    {
      id: 'demark',
      name: 'DeMark Pivots',
      alias: 'DM Pivot Points',
      help: 'Prior down days double the low, up days double the high and dojis double the close. Plots the conditional pivot and projected extremes.',
    },
    ['Pivot', 'Resistance', 'Support'],
    (a) => {
      const extra = a.open > a.close ? a.low : a.open < a.close ? a.high : a.close
      const x = a.high + a.low + a.close + extra
      return [x / 4, x / 2 - a.low, x / 2 - a.high]
    },
  ),
  levels(
    {
      id: 'camarilla',
      name: 'Camarilla Pivots',
      help: 'Prior close plus and minus 1.1 times a quarter and half of the prior range. The inner pair marks reversal levels, the outer pair breakout levels.',
    },
    ['H3', 'L3', 'H4', 'L4'],
    (a) => {
      const d = (1.1 * span(a)) / 4
      return [a.close + d, a.close - d, a.close + 2 * d, a.close - 2 * d]
    },
  ),
  levels(
    {
      id: 'cpr',
      name: 'Central Pivot Range',
      alias: 'CPR',
      help: 'Prior HLC mean flanked by the high–low midpoint and its reflection through the pivot. Top and bottom are sorted by price.',
    },
    ['Pivot', 'Top', 'Bottom'],
    central,
  ),
  levels(
    {
      id: 'r-breaker',
      name: 'R-Breaker Levels',
      help: 'Breakouts beyond prior setup bands and reversal entry prices inside them. Uses setup, reversal and breakout coefficients 0.35, 0.07 and 0.25.',
    },
    ['Buy break', 'Sell break', 'Sell reversal', 'Buy reversal'],
    (a) => {
      const hi = a.high + 0.35 * (a.close - a.low),
        lo = a.low - 0.35 * (a.high - a.close)
      const r = 0.25 * (hi - lo),
        d = (0.07 * span(a)) / 2
      return [hi + r, lo - r, mid(a) + d, mid(a) - d]
    },
  ),
  daily(
    price(
      {
        id: 'dual-thrust',
        name: 'Dual Thrust',
        period: 4,
        max: 100,
        help: 'Adds and subtracts half the larger of highest high minus lowest close or highest close minus lowest low over N completed days from today’s open.',
      },
      ['Upper trigger', 'Lower trigger'],
    ),
    ({ live, s, stat }) =>
      live.first === s.start && finite(stat) ? [live.open + stat, live.open - stat] : NaN,
    (rows) =>
      Math.max(
        Math.max(...rows.map((a) => a.high)) - Math.min(...rows.map((a) => a.close)),
        Math.max(...rows.map((a) => a.close)) - Math.min(...rows.map((a) => a.low)),
      ) / 2,
  ),
  daily(
    price(
      {
        id: 'stretch',
        name: 'Crabel Stretch',
        ...nDays,
        help: 'Mean distance from each of the past N opens to the nearer daily extreme, projected above and below today’s open.',
      },
      ['Buy stretch', 'Sell stretch'],
    ),
    ({ live, s, stat }) =>
      live.first === s.start && finite(stat) ? [live.open + stat, live.open - stat] : NaN,
    (rows) => mean(rows.map((a) => Math.min(a.high - a.open, a.open - a.low))),
  ),
  daily(
    {
      id: 'cpr-migration',
      name: 'CPR Migration',
      lines: ['Center shift', 'Width change'],
      levels: [0],
      help: 'Change in the central pivot and in the full width of its band since the previous session, in price points. Positive width change means expansion.',
    },
    ({ t, s, prior }) => {
      const now = prior ? central(prior) : null
      const prev = t.put('previous', s.fresh ? t.prev('central', null) : t.prev('previous', null))
      t.put('central', now)
      return now && prev ? [now[0] - prev[0], now[1] - now[2] - prev[1] + prev[2]] : NaN
    },
  ),
  daily(
    price(
      {
        id: 'virgin-cpr',
        name: 'Untested Central Pivot Range',
        alias: 'Virgin CPR',
        help: 'Shows yesterday’s CPR only if yesterday never traded into it. Retires the zone on the first overlap today.',
      },
      ['Top', 'Bottom'],
    ),
    ({ t, s, live, prior }) => {
      const prev = t.put('yesterday', s.fresh ? t.prev('current', null) : t.prev('yesterday', null))
      t.put('current', prior ? central(prior) : null)
      if (!prev || !prior || live.first !== s.start) return NaN
      const untouched = (a) => a.low > prev[1] || a.high < prev[2]
      return untouched(prior) && untouched(live) ? [prev[1], prev[2]] : NaN
    },
  ),
]

const averageRange = (rows) => mean(rows.map(span))
const fromOpen = ({ s, live }) => live.first === s.start
const sessionStudies = [
  levels(
    {
      id: 'prior-range',
      name: 'Previous Trading Day Range',
      alias: 'PDH PDL',
      help: 'High, low and midpoint of the last completed trading day. A partial first day supplies no reference.',
    },
    ['High', 'Low', 'Midpoint'],
    (a) => [a.high, a.low, mid(a)],
  ),
  daily(
    {
      id: 'adr',
      name: 'Average Daily Range',
      alias: 'ADR',
      ...nDays,
      lines: ['Today', 'ADR'],
      help: 'Developing high minus low in points against the average of N completed trading days. Overnight opening gaps are excluded.',
    },
    (c) => (fromOpen(c) && finite(c.stat) ? [span(c.live), c.stat] : NaN),
    averageRange,
  ),
  daily(
    price(
      {
        id: 'adr-limits',
        name: 'ADR Exhaustion Levels',
        ...nDays,
        help: 'Today’s low plus the past N days’ average range and today’s high minus that range. The boundaries meet when one average range has traded.',
      },
      ['From low', 'From high'],
    ),
    (c) => (fromOpen(c) && finite(c.stat) ? [c.live.low + c.stat, c.live.high - c.stat] : NaN),
    averageRange,
  ),
  daily(
    price(
      {
        id: 'excursions',
        name: 'Opening Excursion Percentiles',
        period: 20,
        max: 100,
        help: 'Median and 90th percentile upside and downside distances from the open over N prior trading days, projected from today’s open.',
      },
      ['Median up', 'Median down', '90th up', '90th down'],
    ),
    (c) => (fromOpen(c) && c.stat ? c.stat.map((x) => c.live.open + x) : NaN),
    (rows) => {
      const up = rows.map((a) => a.high - a.open),
        down = rows.map((a) => a.open - a.low)
      return [quantile(up, 0.5), -quantile(down, 0.5), quantile(up, 0.9), -quantile(down, 0.9)]
    },
  ),
  daily(
    {
      id: 'overlap',
      name: 'Prior Range Coverage',
      levels: [0, 50, 100],
      help: 'Percent of the previous trading range revisited by today’s running high–low span. Blank after a flat day.',
    },
    (c) => {
      const { prior: a, live: b } = c
      return a && fromOpen(c)
        ? pct(Math.max(0, Math.min(a.high, b.high) - Math.max(a.low, b.low)), span(a))
        : NaN
    },
  ),
  daily(
    {
      id: 'range-rank',
      name: 'Daily Range Percentile',
      period: 20,
      max: 100,
      levels: [10, 50, 90],
      help: 'Percent of the past N daily ranges smaller than today’s range so far. Equal ranges count half.',
    },
    (c) => {
      if (!fromOpen(c) || !c.stat) return NaN
      const r = span(c.live)
      let count = 0
      for (const x of c.stat) count += x < r ? 1 : x === r ? 0.5 : 0
      return pct(count, c.n)
    },
    (rows) => rows.map(span),
  ),
  daily(
    price(
      {
        id: 'week-anchor',
        name: 'First Trading Day of Week',
        alias: 'Monday range',
        help: 'Extends the opening day’s extremes for the rest of the week. Requires a complete first day and either a Monday start or an observed week change.',
      },
      ['Week opening high', 'Week opening low'],
    ),
    ({ t, s, prior }) => {
      const week = Math.floor((s.date - 4) / 7)
      const old = t.prev('week', null)
      let state = old
      if (week !== old?.week) state = { week, valid: s.weekday === 1 || week === old?.week + 1 }
      else if (s.fresh && !old.locked)
        state = { ...old, locked: true, anchor: old.valid ? prior : null }
      const a = t.put('week', state).anchor
      return a ? [a.high, a.low] : NaN
    },
  ),
  daily(
    {
      id: 'extreme-age',
      name: 'Time Since Session Extremes',
      lines: ['High age', 'Low age'],
      help: 'Minutes since the bar that first printed each current trading-day extreme. Equal retests do not restart the clock.',
    },
    (c) => (fromOpen(c) ? [(c.s.x - c.live.highAt) / 60, (c.s.x - c.live.lowAt) / 60] : NaN),
  ),
  daily(
    {
      id: 'path',
      name: 'Session Directional Efficiency',
      levels: [-100, 0, 100],
      help: 'Signed change from the open divided by the sum of absolute close moves since the open, in percent. A straight rise scores +100.',
    },
    (c) => {
      const { t, s, live } = c
      const path = t.put(
        'path',
        (s.fresh ? 0 : t.prev('path')) +
          Math.abs(live.close - (s.fresh ? live.open : t.b(1).close)),
      )
      return fromOpen(c) ? pct(live.close - live.open, path) : NaN
    },
  ),
  daily(
    {
      id: 'open-crossings',
      name: 'Session Open Crossings',
      help: 'Counts changes of side around today’s open using bar closes. A close exactly on the open keeps the last nonzero side.',
    },
    (c) => {
      const { t, s, live } = c
      const side = Math.sign(live.close - live.open)
      const before = s.fresh ? 0 : t.prev('side')
      t.put('side', side || before)
      const count = t.put(
        'crossings',
        (s.fresh ? 0 : t.prev('crossings')) + Number(side * before < 0),
      )
      return fromOpen(c) ? count : NaN
    },
  ),
  daily(
    {
      id: 'open-acceptance',
      name: 'Session Open Acceptance',
      levels: [-100, 0, 100],
      help: 'Share of observed bar closes above the trading-day open minus the share below, in percentage points. Ties are neutral.',
    },
    (c) => {
      const { t, s, live } = c
      const votes = t.put(
        'votes',
        (s.fresh ? 0 : t.prev('votes')) + Math.sign(live.close - live.open),
      )
      return fromOpen(c) ? pct(votes, live.count) : NaN
    },
  ),
  daily(
    {
      id: 'adverse-swings',
      name: 'Session Run-up and Drawdown',
      lines: ['Run-up', 'Drawdown'],
      levels: [0],
      help: 'Largest gain from an earlier trough and largest loss from an earlier peak, in points. Uses the session open then successive closes to preserve order.',
    },
    (c) => {
      const { t, s, live } = c
      const old = s.fresh ? { hi: live.open, lo: live.open, up: 0, down: 0 } : t.prev('swings')
      const { up, down } = t.put('swings', {
        hi: Math.max(old.hi, live.close),
        lo: Math.min(old.lo, live.close),
        up: Math.max(old.up, live.close - old.lo),
        down: Math.min(old.down, live.close - old.hi),
      })
      return fromOpen(c) ? [up, down] : NaN
    },
  ),
  daily(
    {
      id: 'realized',
      name: 'Session Realized Volatility',
      lines: ['Total %', 'Upside %', 'Downside %'],
      help: 'Square root of summed squared log returns since the open, in percent. Also splits positive and negative moves. Depends on chart frequency.',
    },
    (c) => {
      const { t, s, live } = c
      const a = s.fresh ? live.open : t.b(1).close
      const r = a > 0 && live.close > 0 ? Math.log(live.close / a) : NaN
      const up = t.put('up', (s.fresh ? 0 : t.prev('up')) + Math.max(0, r) ** 2)
      const down = t.put('down', (s.fresh ? 0 : t.prev('down')) + Math.min(0, r) ** 2)
      return fromOpen(c) ? [up + down, up, down].map((v) => 100 * Math.sqrt(v)) : NaN
    },
  ),
  daily(
    {
      id: 'return-split',
      name: 'Trading Day Return Attribution',
      lines: ['Opening gap %', 'From open %', 'Total %'],
      levels: [0],
      help: 'Splits the return since the previous trading close into the gap at the roll and the move since opening. Both use the previous close as denominator.',
    },
    (c) => {
      const { prior: a, live: b } = c
      return a && fromOpen(c)
        ? [b.open - a.close, b.close - b.open, b.close - a.close].map((v) => pct(v, a.close))
        : NaN
    },
  ),
  daily(
    {
      id: 'weekday',
      name: 'Day of Week Seasonality',
      period: 6,
      max: 52,
      lines: ['Mean %', 'Median %'],
      levels: [0],
      help: 'Mean and median open-to-close percent return over N previous occurrences of this trading weekday. Sunday evening belongs to Monday on futures.',
    },
    ({ t, s, prior, n }) => {
      const prev = t.prev('weekday', null)
      let slots = t.prev('returns', [])
      if (s.fresh && prior && finite(move(prior))) {
        slots = slots.slice()
        slots[prev] = [...(slots[prev] ?? []).slice(1 - n), move(prior)]
      }
      t.put('weekday', s.weekday)
      t.put('returns', slots)
      const a = slots[s.weekday]
      return t.put(
        'bias',
        s.fresh ? (a?.length === n ? [mean(a), quantile(a, 0.5)] : NaN) : t.prev('bias'),
      )
    },
  ),
]

// Use at most 24 independent histories. Advance a slot only when a later
// timestamp establishes that the hour closed, never on a developing preview.
function hourly(meta, summarize, read) {
  return {
    ...meta,
    period: 10,
    max: 60,
    help:
      meta.help +
      ' Uses completed clock hours in ET on futures and UTC elsewhere. Use bars that divide an hour.',
    calc(t, n) {
      const s = clock(t)
      const hour = Math.floor(s.x / H) * H
      const slot = (hour / H + 24) % 24
      const old = t.prev('hour', null)
      const fresh = s.fresh || old.hour !== hour
      let slots = t.prev('slots', [])
      if (fresh && old && fits(old.live, old.hour, old.hour + H, s.step)) {
        const rows = [...(slots[old.slot]?.rows ?? []).slice(1 - n), old.live]
        slots = slots.slice()
        slots[old.slot] = { rows, stat: rows.length === n ? summarize(rows) : undefined }
      }
      t.put('slots', slots)
      const live = extend(fresh ? null : old.live, t.b(), s.x)
      t.put('hour', { live, slot, hour })
      const stat = slots[slot]?.stat
      return live.first === hour && stat != null && H % s.step === 0 ? read(live, stat) : NaN
    },
  }
}

const seasonal = [
  hourly(
    {
      id: 'hour-bias',
      name: 'Hour of Day Drift',
      lines: ['Mean %', 'Lower quartile', 'Upper quartile'],
      levels: [0],
      help: 'Average and middle half of opening-to-closing returns in the last N instances of this hour.',
    },
    (rows) => {
      const r = rows.map(move)
      return [mean(r), quantile(r, 0.25), quantile(r, 0.75)]
    },
    (a, stat) => stat,
  ),
  hourly(
    {
      id: 'hour-volume',
      name: 'Hourly Volume Budget',
      levels: [50, 100],
      help: 'Accumulated volume in this hour as a percent of the mean total volume in the last N matching hours. Reaching 100 early signals heavy activity.',
    },
    (rows) => mean(rows.map((a) => a.volume)),
    (a, stat) => pct(a.volume, stat),
  ),
  hourly(
    {
      id: 'hour-volatility',
      name: 'Hourly Range Surprise',
      levels: [-1, 0, 1, 2],
      help: 'Current high–low span relative to the mean and population deviation of N past full spans for this hour. Early values often start negative.',
    },
    (rows) => {
      const avg = averageRange(rows)
      return [avg, Math.sqrt(mean(rows.map((a) => (span(a) - avg) ** 2)))]
    },
    (a, [avg, sd]) => ratio(span(a) - avg, sd),
  ),
]

function gapStudy(meta, read) {
  return cash(meta, (c) => {
    if (!c.active || !c.prior) return NaN
    const a = c.live
    const gap = a.open - c.prior.close
    const sign = Math.sign(gap)
    const retrace = sign > 0 ? a.open - a.low : a.high - a.open
    return read({ ...c, gap, sign, retrace, filled: sign !== 0 && retrace >= Math.abs(gap) })
  })
}

// At the next observed cash session we know both the final cash range and
// the reference it opened against, including through a no-trade holiday.
function previousPair({ t, fresh, prior }) {
  const before = t.prev('base', null)
  t.put('base', prior)
  return fresh && before && prior ? { before, prior, gap: prior.open - before.close } : null
}

const gaps = [
  cash(
    price(
      {
        id: 'cash-reference',
        name: 'Prior Cash Session Levels',
        alias: 'RTH OHLC',
        help: 'Previous regular-session high, low, open and last bar close, extended through the next trading day. Uses 09:30–16:00 or a scheduled 13:00 close.',
      },
      ['High', 'Low', 'Open', 'Close'],
    ),
    ({ prior: a }) => (a ? [a.high, a.low, a.open, a.close] : NaN),
  ),
  gapStudy(
    price(
      {
        id: 'opening-gap',
        name: 'Cash Opening Gap',
        alias: 'RTH gap',
        help: 'Previous cash close, 09:30 open and halfway fill price, held through cash hours. Uses the last pre-close bar, not an official settlement.',
      },
      ['Prior close', 'Half fill', 'Open'],
    ),
    ({ live, prior }) => [prior.close, (prior.close + live.open) / 2, live.open],
  ),
  gapStudy(
    {
      id: 'gap-size',
      name: 'Opening Gap vs Prior Range',
      levels: [-100, 0, 100],
      histogram: true,
      help: 'Signed 09:30 gap from the previous cash close as a percent of that cash session’s full high–low range.',
    },
    ({ gap, prior }) => pct(gap, span(prior)),
  ),
  gapStudy(
    {
      id: 'gap-class',
      name: 'Full and Partial Gaps',
      histogram: true,
      levels: [-2, 0, 2],
      help: 'A 09:30 open beyond the previous cash extremes scores ±2. A gap within them scores ±1. The sign follows the gap from the last cash close.',
    },
    ({ sign, live, prior }) => sign * (live.open > prior.high || live.open < prior.low ? 2 : 1),
  ),
  gapStudy(
    {
      id: 'gap-progress',
      name: 'Gap Fill Progress',
      lines: ['Best fill %', 'Current %'],
      levels: [0, 50, 100],
      help: 'Deepest retracement toward the prior cash close, capped at 100%, and uncapped progress at the current close. Negative values mean continuation.',
    },
    ({ live, gap, retrace }) =>
      gap
        ? [Math.min(100, pct(retrace, Math.abs(gap))), (100 * (live.open - live.close)) / gap]
        : NaN,
  ),
  gapStudy(
    {
      id: 'gap-time',
      name: 'Time to Gap Fill',
      help: 'Minutes since 09:30 until the first bar reaching the previous cash close. Freezes at that bar’s opening minute. Blank for zero gaps.',
    },
    ({ t, s, gap, filled }) => {
      const elapsed = (s.x - bell) / 60
      const old = s.x === bell ? null : t.prev('hit', null)
      const hit = t.put('hit', old ?? (filled ? elapsed : null))
      return gap ? (hit ?? elapsed) : NaN
    },
  ),
  gapStudy(
    {
      id: 'gap-risk',
      name: 'Gap Fade Adverse Excursion',
      help: 'Largest point move away from the previous cash close since 09:30, measured from the open. Stops before the fill bar because its intrabar order is unknown.',
    },
    ({ t, s, gap, sign, live, filled }) => {
      const adverse = sign > 0 ? live.high - live.open : live.open - live.low
      const old = s.x === bell ? 0 : t.prev('worst', 0)
      const worst = t.put('worst', filled ? old : adverse)
      return gap ? worst : NaN
    },
  ),
  cash(
    {
      id: 'fill-rate',
      name: 'Historical Gap Fill Rate',
      period: 20,
      max: 100,
      levels: [0, 50, 100],
      help: 'Percent of the last N nonzero cash gaps that reached the preceding cash close during regular hours. Excludes the developing session.',
    },
    (c) => {
      const p = previousPair(c)
      const hit =
        p && p.gap !== 0
          ? Number(p.gap > 0 ? p.prior.low <= p.before.close : p.prior.high >= p.before.close)
          : null
      return history(c.t, 'fills', hit !== null, hit, c.n, (rows) => 100 * mean(rows)) ?? NaN
    },
  ),
  cash(
    {
      id: 'gap-follow',
      name: 'Gap Continuation Bias',
      ...nDays,
      lines: ['Continuation %', 'Reversal %'],
      levels: [0, 50, 100],
      help: 'Of N previous nonzero cash gaps, percent closing farther in the gap direction versus back through the prior cash close. Partial fades count toward neither.',
    },
    (c) => {
      const p = previousPair(c)
      let outcome = null
      if (p && p.gap !== 0) {
        const signed = Math.sign(p.gap) * (p.prior.close - p.prior.open)
        outcome = signed > 0 ? 1 : signed < -Math.abs(p.gap) ? -1 : 0
      }
      return (
        history(c.t, 'outcomes', outcome !== null, outcome, c.n, (rows) =>
          [1, -1].map((side) => pct(rows.filter((x) => x === side).length, c.n)),
        ) ?? NaN
      )
    },
  ),
  cash(
    price(
      {
        id: 'gap-targets',
        name: 'Outstanding Cash Gap Targets',
        period: 10,
        max: 60,
        help: 'Nearest untraded gap closes above and below price from the past N observed openings, including today. Only a regular-hours bar containing a target retires it.',
      },
      ['Above', 'Below'],
    ),
    ({ t, s, active, live, prior, n }) => {
      let list = t.prev('targets', [])
      if (active && s.x === bell)
        list = [...list.slice(1 - n), prior && prior.close !== live.open ? prior.close : null]
      let above = NaN,
        below = NaN
      if (active) {
        const { high, low, close } = t.b()
        let copy = false
        for (let i = 0; i < list.length; i++) {
          const price = list[i]
          if (price === null) continue
          if (price >= low && price <= high) {
            if (!copy) list = list.slice()
            copy = true
            list[i] = null
          } else if (price > close && !(above < price)) above = price
          else if (price < close && !(below > price)) below = price
        }
      }
      t.put('targets', list)
      return active ? [above, below] : NaN
    },
  ),
  cash(
    {
      id: 'return-attribution',
      name: 'Overnight vs Cash Returns',
      period: 20,
      max: 100,
      lines: ['Overnight %', 'Cash %'],
      levels: [0],
      help: 'Separately compounds prior cash close to 09:30 open returns and open to cash close returns across N completed sessions.',
    },
    (c) => {
      const p = previousPair(c)
      const row =
        p && p.before.close > 0 && p.prior.open > 0
          ? [p.prior.open / p.before.close, p.prior.close / p.prior.open]
          : null
      return (
        history(c.t, 'returns', c.fresh, row, c.n, (rows) =>
          [0, 1].map((i) => 100 * (rows.reduce((v, r) => v * r[i], 1) - 1)),
        ) ?? NaN
      )
    },
  ),
]

function overnight(meta, read) {
  return cash(meta, (c) => {
    const night = windowOf(c.t, c.s, 'night', -6 * H, bell)
    return read({ ...c, night: night.done })
  })
}

const globex = [
  overnight(
    price(
      {
        id: 'overnight',
        name: 'Overnight Range Levels',
        alias: 'ONH ONL Globex',
        help: '18:00 to just before 09:30 high, midpoint and low, frozen for regular hours. Requires coverage from the evening roll.',
      },
      ['ON high', 'Midpoint', 'ON low'],
    ),
    ({ active, night }) => (active && night ? [night.high, mid(night), night.low] : NaN),
  ),
  overnight(
    {
      id: 'overnight-inventory',
      name: 'Overnight Inventory',
      levels: [-100, 0, 100],
      help: 'Overnight bar volume closing above minus below the previous cash close as a percent of overnight volume. A positioning proxy, not actual holdings.',
    },
    ({ t, s, active, prior, night }) => {
      const b = t.b()
      const value = t.put(
        'vote',
        (s.fresh ? 0 : t.prev('vote', 0)) +
          (s.x < bell && prior ? Math.sign(b.close - prior.close) * b.volume : 0),
      )
      return active && night && prior ? pct(value, night.volume) : NaN
    },
  ),
  overnight(
    {
      id: 'overnight-share',
      name: 'Overnight Range vs Cash',
      lines: ['Overnight %', 'Today’s cash %'],
      levels: [100],
      help: 'The completed overnight range and the developing cash range, each as a percent of the prior cash range.',
    },
    ({ active, prior, night, live }) =>
      active && prior && night
        ? [pct(span(night), span(prior)), pct(span(live), span(prior))]
        : NaN,
  ),
  overnight(
    {
      id: 'overnight-tests',
      name: 'Overnight Extreme Tests',
      levels: [-1, 0, 1, 2],
      help: 'Which overnight extremes have been touched since 09:30. +1 high only, −1 low only, 0 neither, 2 both. No order assumed on a two-sided bar.',
    },
    ({ active, night, live }) => {
      if (!active || !night || !span(night)) return NaN
      const hi = live.high >= night.high,
        lo = live.low <= night.low
      return hi && lo ? 2 : Number(hi) - Number(lo)
    },
  ),
  overnight(
    {
      id: 'night-retracement',
      name: 'Overnight Move Retracement',
      levels: [0, 50, 100],
      help: 'Percent of the 18:00 to pre-bell net move retraced at the current cash close. A return to the Globex open reads 100. Continuation is negative.',
    },
    ({ active, night, live }) =>
      active && night && night.close !== night.open
        ? (100 * (night.close - live.close)) / (night.close - night.open)
        : NaN,
  ),
]

function opening(meta, read, cutoff = half) {
  return cash(meta, (c) => {
    const range = windowOf(c.t, c.s, 'opening', bell, cutoff)
    const after = windowOf(c.t, c.s, 'after', cutoff, c.end)
    const ready = c.active && range.done && after.live?.first === cutoff
    const result = read({
      ...c,
      range: range.done,
      previous: range.prior,
      after: after.live,
      ready,
    })
    return ready ? result : NaN
  })
}
const position = (x, r) => (x > r.high ? 1 : x < r.low ? -1 : 0)
const openingRange = [
  opening(
    price(
      {
        id: 'or-projection',
        name: 'Opening Range Extensions',
        alias: 'ORB',
        help: 'After 10:00, projects half and one full 09:30–10:00 range above its high and below its low. The 10:00 bar is excluded from the range.',
      },
      ['Half up', 'Half down', 'Full up', 'Full down'],
    ),
    ({ range: r }) =>
      r ? [r.high + span(r) / 2, r.low - span(r) / 2, r.high + span(r), r.low - span(r)] : NaN,
  ),
  opening(
    {
      id: 'or-break',
      name: 'Opening Range Breakout',
      alias: 'ORB',
      histogram: true,
      levels: [-1, 0, 1],
      help: 'First close beyond the 09:30–10:00 high (+1) or low (−1) on each excursion. Another break needs a return inside or a change of side.',
    },
    ({ t, ready, range }) => {
      if (!ready) return NaN
      const side = position(t.b().close, range)
      return side === position(t.b(1).close, range) ? 0 : side
    },
  ),
  opening(
    {
      id: 'or-failure',
      name: 'Opening Range Rejections',
      levels: [0],
      lines: ['High rejections', 'Low rejections'],
      help: 'Counts excursions past each 09:30–10:00 extreme that close back inside, including wick-only breaks. Consecutive closes outside count as a single excursion.',
    },
    ({ t, s, ready, range: r }) => {
      const b = t.b()
      const old = s.x === half ? [false, false, 0, 0] : t.prev('tests', [false, false, 0, 0])
      const hi = ready && (old[0] || b.high > r.high)
      const lo = ready && (old[1] || b.low < r.low)
      const inside = ready && !position(b.close, r)
      const state = t.put('tests', [
        hi && !inside,
        lo && !inside,
        old[2] + Number(hi && inside),
        old[3] + Number(lo && inside),
      ])
      return [state[2], state[3]]
    },
  ),
  opening(
    {
      id: 'or-acceptance',
      name: 'Opening Range Acceptance',
      lines: ['Above %', 'Inside %', 'Below %'],
      levels: [50],
      help: 'Distribution of bar closes from 10:00 onward relative to the first half-hour range. A close on either edge counts as inside.',
    },
    ({ t, s, ready, range }) => {
      const totals = s.x === half ? [0, 0, 0] : t.prev('counts', [0, 0, 0]).slice()
      if (ready) totals[1 - position(t.b().close, range)]++
      t.put('counts', totals)
      return ready ? totals.map((x) => pct(x, totals[0] + totals[1] + totals[2])) : NaN
    },
  ),
  opening(
    {
      id: 'or-participation',
      name: 'Opening Range Participation',
      ...nDays,
      lines: ['Volume %', 'Range %'],
      levels: [100],
      help: 'First half-hour volume and range as percentages of their respective means over the past N openings. A wide range with low relative volume stands out.',
    },
    ({ t, n, fresh, range: r, previous }) => {
      const stat = history(t, 'openings', fresh, previous, n, (rows) => [
        mean(rows.map((a) => a.volume)),
        averageRange(rows),
      ])
      return r && stat ? [pct(r.volume, stat[0]), pct(span(r), stat[1])] : NaN
    },
  ),
  opening(
    {
      id: 'or-drive',
      name: 'Opening Drive Strength',
      lines: ['Net drive', 'Closing location'],
      levels: [-100, 0, 100],
      help: 'First half-hour net change as a percent of that range, alongside its close location from −100 at the low to +100 at the high.',
    },
    ({ range: r }) =>
      r ? [pct(r.close - r.open, span(r)), pct(2 * (r.close - mid(r)), span(r))] : NaN,
  ),
  opening(
    {
      id: 'or-follow',
      name: 'Opening Breakout Hold Rate',
      period: 20,
      max: 100,
      levels: [0, 50, 100],
      help: 'Percent of N prior sessions with a close outside the first half-hour range that finished the day beyond the same edge as the first closing breakout.',
    },
    ({ t, s, n, fresh, ready, range, prior, previous }) => {
      const old = t.prev('breakout', 0)
      const side = fresh ? 0 : old
      t.put('breakout', side || (ready ? position(t.b().close, range) : 0))
      const sample =
        fresh && old && prior && previous ? Number(position(prior.close, previous) === old) : null
      return history(t, 'holds', sample !== null, sample, n, (rows) => 100 * mean(rows)) ?? NaN
    },
  ),
]

const initialBalance = [
  opening(
    price(
      {
        id: 'ib',
        name: 'Initial Balance Levels',
        alias: 'IBH IBL',
        help: 'First regular hour high, low and midpoint, locked at 10:30. Later bars cannot move the levels.',
      },
      ['IB high', 'IB low', 'IB mid'],
    ),
    ({ range: r }) => (r ? [r.high, r.low, mid(r)] : NaN),
    balance,
  ),
  opening(
    {
      id: 'ib-extension',
      name: 'Initial Balance Range Extension',
      alias: 'IBRE',
      lines: ['Upside', 'Downside'],
      levels: [-1, 0, 1],
      help: 'Largest post-10:30 push beyond each first-hour extreme, in multiples of the initial balance width. Downside plots below zero.',
    },
    ({ ready, range: r, after: a }) =>
      ready
        ? [ratio(Math.max(0, a.high - r.high), span(r)), ratio(Math.min(0, a.low - r.low), span(r))]
        : NaN,
    balance,
  ),
  opening(
    {
      id: 'ib-share',
      name: 'Initial Balance Concentration',
      lines: ['Range %', 'Volume %'],
      levels: [50, 100],
      help: 'How much of the cash session’s range and volume so far came from 09:30–10:30. A high range share with falling volume share signals limited extension.',
    },
    ({ range: r, live }) => (r ? [pct(span(r), span(live)), pct(r.volume, live.volume)] : NaN),
    balance,
  ),
  opening(
    {
      id: 'ib-rotation',
      name: 'Initial Balance Rotation',
      alias: 'A B brackets',
      levels: [0],
      lines: ['High shift', 'Low shift'],
      help: 'Second half-hour high and low minus their first half-hour counterparts, in points. Matching signs indicate migration and opposing signs expansion or contraction.',
    },
    ({ t, s }) => {
      const a = windowOf(t, s, 'first', bell, half).done
      const b = windowOf(t, s, 'second', half, balance).done
      return a && b ? [b.high - a.high, b.low - a.low] : NaN
    },
    balance,
  ),
  opening(
    {
      id: 'ib-distribution',
      name: 'Initial Balance Day Types',
      period: 20,
      max: 100,
      lines: ['No break %', 'Up only %', 'Down only %', 'Both %'],
      help: 'Frequencies over N prior cash sessions of staying inside the first hour, extending only up, only down or through both extremes. Touches are not breaks.',
    },
    ({ t, n, fresh, previous: r, prior: a }) => {
      const type = a && r ? Number(a.high > r.high) + 2 * Number(a.low < r.low) : null
      return (
        history(t, 'types', fresh, type, n, (rows) =>
          [0, 1, 2, 3].map((i) => pct(rows.filter((x) => x === i).length, n)),
        ) ?? NaN
      )
    },
    balance,
  ),
  opening(
    {
      id: 'ib-mid-return',
      name: 'Initial Balance Midpoint Return',
      lines: ['From above', 'From below'],
      levels: [0, 1],
      help: 'After trading beyond a first-hour edge, a subsequent bar reaching or crossing the midpoint sets that side to 1. Same-bar returns are excluded.',
    },
    ({ t, s, range: r, ready }) => {
      const b = t.b()
      const old = s.x === balance ? [false, false, 0, 0] : t.prev('midpoint', [false, false, 0, 0])
      const next = t.put(
        'midpoint',
        ready
          ? [
              old[0] || b.high > r.high,
              old[1] || b.low < r.low,
              old[2] || Number(old[0] && b.low <= mid(r)),
              old[3] || Number(old[1] && b.high >= mid(r)),
            ]
          : old,
      )
      return [next[2], next[3]]
    },
    balance,
  ),
]

function correlation(rows) {
  const x = mean(rows.map((r) => r[0])),
    y = mean(rows.map((r) => r[1]))
  let xx = 0,
    yy = 0,
    xy = 0
  for (const [a, b] of rows) {
    xx += (a - x) ** 2
    yy += (b - y) ** 2
    xy += (a - x) * (b - y)
  }
  return ratio(xy, Math.sqrt(xx * yy))
}

// A checkpoint sees only bars ending at or before it. Freeze one observation
// every 30 minutes. Only completed normal days can train the comparisons.
function checkpoints(meta, compare, read) {
  return cash({ ...meta, ...nDays }, (c) => {
    const { t, s, n, prior, active, end, fresh } = c
    const old = t.prev('snapshots', [])
    const complete =
      prior &&
      old.length === 12 &&
      prior.last + s.step === normalClose &&
      old.filter(Boolean).length === 12
    const stat = history(
      t,
      'regular',
      fresh && complete,
      complete ? { marks: old, final: prior } : null,
      n,
      (rows) => rows[0].marks.map((_, i) => compare(rows, i)),
    )
    let marks = fresh ? [] : old
    // Take the *previous* cumulative snapshot on 10:00 ... 15:30.
    // This also works when 09:30 is the very first 30-minute candle
    // and its duration becomes observable only on the next step.
    if (active && s.x > bell && (H / 2) % s.step === 0 && (s.x - bell) % (H / 2) === 0) {
      marks = marks.slice()
      marks[(s.x - bell) / (H / 2) - 1] = t.prev('rth').live
    }
    t.put('snapshots', marks)
    if (!active || end !== normalClose || !stat) return NaN
    const i = Math.floor((s.x - bell) / (H / 2)) - 1
    return marks[i] ? read(marks[i], stat[i]) : NaN
  })
}

const timing = [
  cash(
    price(
      {
        id: 'checkpoints',
        name: 'Futures Clock Opens',
        help: 'Exact bar opens at midnight, 03:00, 08:30, the 09:30 cash bell and the start of the final cash hour. Missing timestamps stay blank.',
      },
      ['Midnight', '03:00', '08:30', '09:30', 'Final hour'],
    ),
    ({ t, s, end }) => {
      const times = [0, 3 * H, 8.5 * H, bell, end - H]
      const before = s.fresh ? times.map(() => NaN) : t.prev('marks')
      const index = times.indexOf(s.x)
      const marks = index === -1 ? before : before.map((v, i) => (i === index ? t.b().open : v))
      return t.put('marks', marks)
    },
  ),
  cash(
    {
      id: 'event-windows',
      name: 'US Announcement Windows',
      lines: ['08:30', '10:00', '14:00'],
      levels: [0],
      help: 'Net points in the 15 minutes starting at each common release time. Values appear only after each window. No assumption that news actually occurred.',
    },
    ({ t, s, end }) =>
      [8.5 * H, 10 * H, 14 * H].map((time, i) => {
        const a = windowOf(t, s, 'release' + i, time, time + 900).done
        return time < end && a ? a.close - a.open : NaN
      }),
  ),
  opening(
    {
      id: 'bell-shock',
      name: 'Cash Bell Expansion',
      lines: ['Range multiple', 'Volume multiple'],
      levels: [1],
      help: 'Compares the first cash half hour to 09:00–09:30. Read 2 as twice the pre-bell range or volume.',
    },
    ({ t, s, range }) => {
      const a = windowOf(t, s, 'pre', 9 * H, bell).done
      return range && a ? [ratio(span(range), span(a)), ratio(range.volume, a.volume)] : NaN
    },
  ),
  cash(
    {
      id: 'lunch',
      name: 'Midday Compression',
      lines: ['Range %', 'Volume %'],
      levels: [100],
      help: '11:30–13:30 range and volume as percentages of the preceding two hours from the cash open. Shown after lunch on full trading days.',
    },
    ({ t, s, end, active }) => {
      const a = windowOf(t, s, 'morning', bell, 11.5 * H).done
      const b = windowOf(t, s, 'midday', 11.5 * H, 13.5 * H).done
      return active && end === normalClose && a && b
        ? [pct(span(b), span(a)), pct(b.volume, a.volume)]
        : NaN
    },
  ),
  cash(
    {
      id: 'intraday-legs',
      name: 'Cash Session Return Legs',
      lines: ['Open to noon', 'Noon to 15:00', 'Final hour'],
      levels: [0],
      help: 'Net moves in points for the morning, early afternoon and final hour of a normal cash day. Each leg develops until its own cutoff.',
    },
    ({ t, s, end, active }) => {
      const times = [bell, 12 * H, 15 * H, normalClose]
      return times.slice(0, -1).map((from, i) => {
        const r = windowOf(t, s, 'leg' + i, from, times[i + 1])
        const a = s.x < r.to ? r.live : r.done
        return active && end === normalClose && a?.first === from && (r.to - from) % s.step === 0
          ? a.close - a.open
          : NaN
      })
    },
  ),
  cash(
    {
      id: 'closing-ramp',
      name: 'Closing Imbalance Window',
      lines: ['Price move %', 'Volume share %'],
      levels: [0],
      help: 'From ten minutes before the cash close, shows net points as a percent of cash range and final-window volume as a percent of cash volume so far. No auction order data.',
    },
    ({ t, s, end, active, live }) => {
      const from = end - 600
      const a = windowOf(t, s, 'auction', from, end).live
      return active && a?.first === from && 600 % s.step === 0
        ? [pct(a.close - a.open, span(live)), pct(a.volume, live.volume)]
        : NaN
    },
  ),
  cash(
    {
      id: 'intraday-momentum',
      name: 'First vs Last Half Hour',
      period: 20,
      min: 3,
      max: 100,
      levels: [-1, 0, 1],
      help: 'Pearson correlation across N past regular days between prior cash close to 10:00 return and 15:30 to close return. Positive values indicate aligned moves.',
    },
    (c) => {
      const { t, s, fresh, n } = c
      const p = previousPair(c)
      const first = windowOf(t, s, 'first', bell, half).prior
      const last = windowOf(t, s, 'last', 15.5 * H, normalClose).prior
      const normal = p && p.prior.last + s.step === normalClose
      const row =
        normal && first && last && p.before.close > 0 && last.open > 0
          ? [first.close / p.before.close - 1, move(last)]
          : null
      return history(t, 'pairs', fresh && !!row, row, n, correlation) ?? NaN
    },
  ),
  cash(
    {
      id: 'extreme-clock',
      name: 'Typical Cash Extreme Times',
      ...nDays,
      lines: ['High minute', 'Low minute', 'Elapsed'],
      help: 'Median first high and low times of N prior full cash days in minutes after 09:30. Compare with today’s elapsed minutes.',
    },
    ({ t, s, n, fresh, prior, active, end }) => {
      const normal = prior && prior.last + s.step === normalClose
      const times = history(t, 'times', fresh && normal, prior, n, (rows) =>
        ['highAt', 'lowAt'].map((key) =>
          quantile(
            rows.map((a) => (a[key] - bell) / 60),
            0.5,
          ),
        ),
      )
      return active && end === normalClose && times ? [...times, (s.x - bell) / 60] : NaN
    },
  ),
  checkpoints(
    {
      id: 'volume-pace',
      name: 'Time-Matched Cash Volume',
      levels: [50, 100, 150],
      help: 'Cumulative volume through the last completed half hour as a percent of the mean at the same time on N past full cash days. Excludes short days.',
    },
    (rows, i) => {
      const avg = mean(rows.map((r) => r.marks[i].volume))
      return avg
    },
    (mark, avg) => pct(mark.volume, avg),
  ),
  checkpoints(
    price(
      {
        id: 'remaining-range',
        name: 'Remaining Cash Range Estimate',
        help: 'At each half hour, add the mean remaining high extension to the current high and subtract the mean remaining low extension from the low. Uses N previous full cash days.',
      },
      ['Estimated high', 'Estimated low'],
    ),
    (rows, i) => {
      const up = mean(rows.map((r) => r.final.high - r.marks[i].high))
      const down = mean(rows.map((r) => r.marks[i].low - r.final.low))
      return [up, down]
    },
    (mark, [up, down]) => [mark.high + up, mark.low - down],
  ),
]

export default [
  ...pivots,
  ...sessionStudies,
  ...seasonal,
  ...gaps,
  ...globex,
  ...openingRange,
  ...initialBalance,
  ...timing,
]

// Share the feed clock and alignment checks with the ICT session studies.
export { cash, clock, windowOf }
