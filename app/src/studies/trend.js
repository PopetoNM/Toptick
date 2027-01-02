// Stateful values here are snapshots of the last closed bar. A preview may
// compute a replacement, but never edits the arrays or objects in the tape.
const { abs, max, min, sign, sqrt } = Math
const finite = Number.isFinite
const plot = (...values) => (values.every(finite) ? values : NaN)
const ratio = (x, y, flat = 0) => (!finite(x) || !finite(y) ? NaN : y === 0 ? flat : x / y)
// Adding up to 250 decimal prices can move an otherwise identical mean by
// a few ulps. Do not turn that rounding noise into a crossover or a streak.
function gap(a, b) {
  const d = a - b
  return abs(d) <= 128 * Number.EPSILON * max(abs(a), abs(b)) ? 0 : d
}
const midpoint = (b) => (b.high + b.low) / 2
const atr = (t, n) => t.rma('atr', t.tr(), n)
const valid = (b) => finite(b.open) && finite(b.high) && finite(b.low) && finite(b.close)

function directional(t, n) {
  const b = t.b()
  const p = t.b(1)
  const up = b.high - p.high
  const down = p.low - b.low
  // There is no directional move on the first candle. Align all three seeds.
  const ready = finite(up + down)
  const plus = t.rma('plus', ready ? (up > down ? max(0, up) : 0) : NaN, n)
  const minus = t.rma('minus', ready ? (down > up ? max(0, down) : 0) : NaN, n)
  const range = t.rma('range', ready ? t.tr() : NaN, n)
  return [ratio(100 * plus, range), ratio(100 * minus, range)]
}

function strength(t, n) {
  const [plus, minus] = directional(t, n)
  return t.rma('dx', ratio(100 * abs(plus - minus), plus + minus), n)
}

function baseline(t, key, n) {
  const hi = t.highest(key + 'H', t.b().high, n)
  const lo = t.lowest(key + 'L', t.b().low, n)
  return (hi + lo) / 2
}

function ichimoku(t) {
  const fast = baseline(t, 'fast', 9)
  const slow = baseline(t, 'slow', 26)
  const a = t.lag('a', (fast + slow) / 2, 26)
  const b = t.lag('b', baseline(t, 'span', 52), 26)
  return [fast, slow, a, b]
}

function alligator(t) {
  const x = midpoint(t.b())
  const jaw = t.lag('j', t.rma('jaw', x, 13), 8)
  const teeth = t.lag('t', t.rma('teeth', x, 8), 5)
  const lips = t.lag('l', t.rma('lips', x, 5), 3)
  return [jaw, teeth, lips]
}

const direction = [
  {
    id: 'dmi',
    name: 'Directional Movement Index',
    alias: 'DMI +DI −DI',
    period: 14,
    lines: ['+DI', '−DI'],
    levels: [20],
    help: 'Wilder averages of upward and downward range expansion as percentages of true range. The higher line shows direction. Tied moves contribute to neither side.',
    calc(t, n) {
      return plot(...directional(t, n))
    },
  },
  {
    id: 'adx',
    name: 'Average Directional Index',
    alias: 'ADX',
    period: 14,
    levels: [20, 25, 50],
    help: 'Wilder average of the absolute gap between the directional indexes divided by their sum, in percent. Higher values indicate a stronger trend in either direction.',
    calc: strength,
  },
  {
    id: 'adxr',
    name: 'Average Directional Index Rating',
    alias: 'ADXR',
    period: 14,
    levels: [20, 25],
    help: 'Mean of the current ADX and its value N bars ago. High readings favor sustained trends.',
    calc(t, n) {
      const now = strength(t, n)
      return (now + t.lag('oldAdx', now, n)) / 2
    },
  },
  {
    id: 'vortex',
    name: 'Vortex Indicator',
    alias: 'VI',
    period: 14,
    lines: ['VI+', 'VI−'],
    levels: [1],
    help: 'Sums the distances from the prior low to the high and prior high to the low, each divided by summed true range. The higher line indicates direction.',
    calc(t, n) {
      const b = t.b()
      const p = t.b(1)
      const plus = t.sum('up', abs(b.high - p.low), n)
      const minus = t.sum('down', abs(b.low - p.high), n)
      const range = t.sum('tr', t.i ? t.tr() : NaN, n)
      return plot(ratio(plus, range), ratio(minus, range))
    },
  },
  {
    id: 'aroon',
    name: 'Aroon',
    lines: ['Up', 'Down'],
    period: 25,
    levels: [30, 70],
    help: 'Recency of the highest high and lowest low over N intervals. The current bar scores 100, N bars ago scores 0. Ties use the latest bar.',
    calc(t, n) {
      if (t.i < n) return NaN
      let high = 0,
        low = 0
      for (let k = 1; k <= n; k++) {
        const b = t.b(k)
        if (!valid(b)) return NaN
        if (b.high > t.b(high).high) high = k
        if (b.low < t.b(low).low) low = k
      }
      return [(100 * (n - high)) / n, (100 * (n - low)) / n]
    },
  },
  {
    id: 'rwi',
    name: 'Random Walk Index',
    alias: 'RWI',
    period: 14,
    lines: ['High', 'Low'],
    levels: [1],
    help: 'Strongest high-to-low advance and low-to-high decline across 2 to N bars. A reading above one exceeds the mean true range scaled by the square root of the span.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const { high, low } = t.b()
      let total = t.tr(),
        up = -Infinity,
        down = -Infinity
      for (let k = 2; k <= n; k++) {
        total += t.tr(k - 1)
        const scale = total / sqrt(k)
        up = max(up, ratio(high - t.b(k - 1).low, scale))
        down = max(down, ratio(t.b(k - 1).high - low, scale))
      }
      return plot(up, down)
    },
  },
  {
    id: 'extreme-point',
    name: 'Wilder Extreme Point Rule',
    period: 14,
    lines: ['Trigger', 'Confirmed'],
    levels: [0],
    help: 'The first directional reading or a cross arms a break of that candle’s high (+1) or low (−1). The confirmed direction changes on a subsequent break. A new cross replaces the pending trigger.',
    calc(t, n) {
      const [plus, minus] = directional(t, n)
      const d = sign(plus - minus)
      const { high, low } = t.b()
      const prev = t.prev('rule', null)
      let { side = 0, trigger = 0, price, confirmed = 0 } = prev ?? {}
      if (d && d !== side) {
        side = trigger = d
        price = d > 0 ? high : low
      } else if ((trigger === 1 && high > price) || (trigger === -1 && low < price)) {
        confirmed = trigger
        trigger = 0
      }
      t.put('rule', { side, trigger, price, confirmed })
      return finite(d) ? [trigger, confirmed] : NaN
    },
  },
  {
    id: 'psar',
    name: 'Parabolic SAR',
    alias: 'PSAR Stop and Reverse',
    overlay: true,
    help: 'Starts in the direction of the first close change. The stop accelerates from 0.02 to 0.20 in steps of 0.02 at new extremes. A breach reverses the trail.',
    calc(t) {
      const b = t.b(),
        p = t.b(1),
        old = t.prev('sar', null)
      let state = null
      if (valid(b) && valid(p)) {
        let up = old?.up ?? b.close >= p.close
        let af = old?.af ?? 0.02
        let extreme = old?.extreme ?? (up ? b.high : b.low)
        let stop = old?.stop ?? (up ? p.low : p.high)
        stop += af * (extreme - stop)
        if (up ? b.low < stop : b.high > stop) {
          stop = up ? max(extreme, b.high) : min(extreme, b.low)
          up = !up
          af = 0.02
          extreme = up ? b.high : b.low
        } else if (up ? b.high > extreme : b.low < extreme) {
          extreme = up ? b.high : b.low
          af = min(0.2, af + 0.02)
        }
        const q = valid(t.b(2)) ? t.b(2) : p
        stop = up ? min(stop, p.low, q.low) : max(stop, p.high, q.high)
        state = { up, af, extreme, stop }
      }
      t.put('sar', state)
      return state?.stop ?? NaN
    },
  },
  {
    id: 'ichimoku',
    name: 'Ichimoku Cloud',
    alias: 'Ichimoku Kinko Hyo',
    overlay: true,
    lines: ['Tenkan', 'Kijun', 'Span A', 'Span B'],
    help: 'Current 9 and 26 bar range midpoints with cloud spans calculated 26 bars earlier. Span A averages those midpoints and B uses 52 bars. No backfilled Chikou or future candles.',
    calc(t) {
      const [fast, slow, a, b] = ichimoku(t)
      return plot(fast, slow, a, b)
    },
  },
  {
    id: 'alligator',
    name: 'Williams Alligator',
    overlay: true,
    lines: ['Jaw', 'Teeth', 'Lips'],
    help: 'Wilder averages of the bar midpoint over 13, 8 and 5 bars, displayed 8, 5 and 3 bars later. Separation in order indicates a trend.',
    calc(t) {
      return plot(...alligator(t))
    },
  },
  {
    id: 'gator',
    name: 'Gator Oscillator',
    lines: ['Jaw–Teeth', 'Teeth–Lips'],
    levels: [0],
    help: 'Absolute gaps of the displayed Williams Alligator lines. Jaw to teeth appears above zero and teeth to lips below. Expansion on both sides signals increasing separation.',
    calc(t) {
      const [jaw, teeth, lips] = alligator(t)
      return plot(abs(jaw - teeth), -abs(teeth - lips))
    },
  },
]

// The two envelopes trail independently. A reversal tests yesterday's
// opposite envelope before selecting today's active stop.
function envelope(t, center, width) {
  const prior = t.prev('envelope', null)
  let state = null
  if (finite(center) && finite(width)) {
    let lower = center - width,
      upper = center + width
    let side = prior?.side ?? 1
    if (prior) {
      if (center > prior.lower) lower = max(lower, prior.lower)
      if (center < prior.upper) upper = min(upper, prior.upper)
      if (side > 0 && center < prior.lower) side = -1
      else if (side < 0 && center > prior.upper) side = 1
    }
    state = { side, lower, upper }
  }
  t.put('envelope', state)
  return state ? (state.side > 0 ? state.lower : state.upper) : NaN
}

function halfTrend(t, n) {
  const { high, low, close } = t.b()
  const highMean = t.sma('highMean', high, n)
  const lowMean = t.sma('lowMean', low, n)
  const top = t.highest('high', high, n)
  const bottom = t.lowest('low', low, n)
  const prev = t.prev('half', null)
  let state = null
  if (finite(bottom)) {
    let { up = close >= t.b(n - 1).close, pivot = up ? bottom : top, line = pivot } = prev ?? {}
    pivot = up ? max(pivot, bottom) : min(pivot, top)
    const reverse = up
      ? highMean < pivot && close < t.b(1).low
      : lowMean > pivot && close > t.b(1).high
    if (reverse) {
      // The first point on the new leg joins the previous leg.
      up = !up
      pivot = up ? bottom : top
    } else {
      line = up ? max(line, pivot) : min(line, pivot)
    }
    state = { up, pivot, line }
  }
  t.put('half', state)
  return state?.line ?? NaN
}

const trails = [
  {
    id: 'chandelier',
    name: 'Chandelier Exit',
    alias: 'CE',
    period: 22,
    overlay: true,
    lines: ['Long exit', 'Short exit'],
    help: 'Long exits sit three Wilder ATRs below the highest high of the window. Short exits sit three ATRs above the lowest low. Levels can loosen as the range changes.',
    calc(t, n) {
      const width = 3 * atr(t, n)
      return plot(t.highest('high', t.b().high, n) - width, t.lowest('low', t.b().low, n) + width)
    },
  },
  {
    id: 'chande-kroll',
    name: 'Chande Kroll Stop',
    alias: 'CKS',
    period: 10,
    overlay: true,
    lines: ['From highs', 'From lows'],
    help: 'Subtract one Wilder ATR from the N-bar high and add one to the N-bar low. Retain the highest first level and the lowest second level over nine bars.',
    calc(t, n) {
      const width = atr(t, n)
      const long = t.highest('high', t.b().high, n) - width
      const short = t.lowest('low', t.b().low, n) + width
      return plot(t.highest('up', long, 9), t.lowest('down', short, 9))
    },
  },
  {
    id: 'atr-stop',
    name: 'ATR Trailing Stop',
    period: 21,
    overlay: true,
    help: 'Trails the close by three Wilder ATRs, tightening only in the trend direction. A close through the last stop switches sides. The initial side follows the last close change.',
    calc(t, n) {
      const { close } = t.b()
      const width = 3 * atr(t, n)
      const old = t.prev('trail', null)
      let state = null
      if (finite(width)) {
        const up = old ? (close === old.stop ? old.up : close > old.stop) : close >= t.b(1).close
        let stop = up ? close - width : close + width
        if (up === old?.up) stop = up ? max(old.stop, stop) : min(old.stop, stop)
        state = { up, stop }
      }
      t.put('trail', state)
      return state?.stop ?? NaN
    },
  },
  {
    id: 'safezone',
    name: 'Elder SafeZone Stop',
    period: 10,
    overlay: true,
    lines: ['Long stop', 'Short stop'],
    help: 'Measures the average size of lower lows and higher highs separately on the prior N changes. Offsets the prior low and high by twice those amounts, then tightens over three bars.',
    calc(t, n) {
      const p = t.b(1),
        q = t.b(2)
      const down = max(0, q.low - p.low)
      const up = max(0, p.high - q.high)
      const d = t.sum('d', down, n),
        u = t.sum('u', up, n)
      const dc = t.sum('dc', sign(down), n),
        uc = t.sum('uc', sign(up), n)
      const sell = t.highest('sell', p.low - 2 * ratio(d, dc), 3)
      const buy = t.lowest('buy', p.high + 2 * ratio(u, uc), 3)
      return plot(sell, buy)
    },
  },
  {
    id: 'devstop',
    name: 'Kase DevStops',
    period: 30,
    overlay: true,
    lines: ['Warning', 'Dev 1', 'Dev 2', 'Dev 3'],
    help: 'Trails the extreme since the 10/21 EMA cross by the mean two-bar true range plus 0, 1, 2.2 or 3.6 population deviations. Wider levels allow larger reversals.',
    calc(t, n) {
      const { high, low, close } = t.b()
      const p = t.b(1),
        ref = t.b(2).close
      const range = max(high, p.high, ref) - min(low, p.low, ref)
      const avg = t.sma('avg', range, n)
      const sd = t.sd('sd', range, n)
      const up = t.ema('fast', close, 10) >= t.ema('slow', close, 21)
      const prev = t.prev('leg', null)
      let extreme = up ? high : low
      if (up === prev?.up) extreme = up ? max(high, prev.extreme) : min(low, prev.extreme)
      t.put('leg', finite(extreme) ? { up, extreme } : null)
      const stop = (k) => extreme + (up ? -1 : 1) * (avg + k * sd)
      return plot(stop(0), stop(1), stop(2.2), stop(3.6))
    },
  },
  {
    id: 'ott',
    name: 'Optimized Trend Tracker',
    alias: 'OTT',
    period: 2,
    overlay: true,
    lines: ['Support', 'OTT'],
    help: 'A variable average adapts to absolute nine-bar Chande momentum. Its 1.4% trail is offset halfway back by 0.7% and displayed two bars later. Compare support with the delayed tracker.',
    calc(t, n) {
      const { close } = t.b()
      const move = close - t.b(1).close
      const net = t.sum('net', move, 9)
      const travel = t.sum('travel', abs(move), 9)
      const alpha = (2 * ratio(abs(net), travel)) / (n + 1)
      const old = t.prev('var', NaN)
      const support = !finite(alpha) ? NaN : finite(old) ? old + alpha * (close - old) : close
      t.put('var', support)
      const stop = envelope(t, support, 0.014 * abs(support))
      const tracker = stop + sign(support - stop) * 0.007 * abs(stop)
      return plot(support, t.lag('ott', tracker, 2))
    },
  },
  {
    id: 'halftrend',
    name: 'HalfTrend',
    period: 2,
    overlay: true,
    help: 'Trails rising window lows or falling highs. Reversal needs the opposing average to clear the pivot and a close outside the prior bar. The first window sets the initial direction.',
    calc: halfTrend,
  },
  {
    id: 'gann-hilo',
    name: 'Gann HiLo Activator',
    period: 3,
    overlay: true,
    help: 'A close outside the prior average highs or lows selects the opposite average as the active stop. Keeps the last direction between the averages.',
    calc(t, n) {
      const { close } = t.b()
      const high = t.sma('high', t.b(1).high, n),
        low = t.sma('low', t.b(1).low, n)
      const prev = t.prev('side', 0)
      const side = close > high ? 1 : close < low ? -1 : prev || sign(close - (high + low) / 2)
      t.put('side', side)
      return side < 0 ? high : low
    },
  },
  {
    id: 'nrtr',
    name: 'Nick Rypock Trailing Reverse',
    alias: 'NRTR',
    overlay: true,
    help: 'A 2% reversal from the best closing price in the current leg flips the trailing level. Starts long and resets the extreme to the reversal close.',
    calc(t) {
      const { close } = t.b()
      const prev = t.prev('leg', null)
      let up = prev?.up ?? true
      let best = prev?.best ?? close
      if (prev && (up ? close < prev.stop : close > prev.stop)) {
        up = !up
        best = close
      } else best = up ? max(best, close) : min(best, close)
      const stop = best + (up ? -1 : 1) * 0.02 * abs(best)
      t.put('leg', finite(stop) ? { up, best, stop } : null)
      return stop
    },
  },
  {
    id: 'trend-magic',
    name: 'Trend Magic',
    period: 20,
    overlay: true,
    help: 'The sign of CCI selects a rising floor below lows or a falling ceiling above highs. The offset is the five-bar mean true range. A sign change resets the trail.',
    calc(t, n) {
      const { high, low, close } = t.b()
      const typical = (high + low + close) / 3
      // Only the sign of CCI matters. Its deviation denominator is nonnegative.
      const bias = gap(typical, t.sma('basis', typical, n))
      const width = t.sma('width', t.tr(), 5)
      const old = t.prev('magic', null)
      const up = bias >= 0
      let stop = up ? low - width : high + width
      if (up === old?.up) stop = up ? max(old.stop, stop) : min(old.stop, stop)
      const ready = finite(bias) && finite(stop)
      t.put('magic', ready ? { up, stop } : null)
      return ready ? stop : NaN
    },
  },
  {
    id: 'pmax',
    name: 'Profit Maximizer',
    alias: 'PMax',
    period: 10,
    overlay: true,
    lines: ['EMA', 'PMax'],
    help: 'A moving stop three Wilder ATRs from the EMA of bar midpoints. A crossing by the EMA switches the active stop. The period applies to both averages.',
    calc(t, n) {
      const basis = t.ema('mid', midpoint(t.b()), n)
      return plot(basis, envelope(t, basis, 3 * atr(t, n)))
    },
  },
]

// Trend strength, persistence and directional quality
function trendQuality(t, n) {
  const close = t.b().close
  const spread = t.ema('fast', close, 7) - t.ema('slow', close, 15)
  const prev = t.prev('leg', null)
  const direction = sign(spread) || prev?.direction || 0
  const reset = direction !== prev?.direction || !valid(t.b(1)) || !valid(t.b())
  const cumulative = reset ? 0 : prev.cumulative + (close - t.b(1).close)
  const trend = reset ? 0 : prev.trend + 0.2 * (cumulative - prev.trend)
  t.put('leg', { direction, cumulative, trend })
  const noise = t.sma('noise', abs(cumulative - trend), n)
  return ratio(trend, 2 * noise)
}

function swingIndex(t, n) {
  const { high, low, open, close } = t.b()
  const p = t.b(1)
  const a = abs(high - p.close),
    b = abs(low - p.close),
    c = high - low
  const priorBody = p.close - p.open
  const range = (c >= max(a, b) ? c : max(a, b) - min(a, b) / 2) + abs(priorBody) / 4
  const displacement = close - p.close + (close - open) / 2 + priorBody / 4
  const limit = 3 * atr(t, n)
  const step = 50 * ratio(displacement, range) * ratio(max(a, b), limit)
  const sum = t.prev('asi', 0) + (finite(step) ? step : 0)
  t.put('asi', sum)
  return finite(step) ? sum : NaN
}

const quality = [
  {
    id: 'tii',
    name: 'Trend Intensity Index',
    alias: 'TII',
    period: 60,
    levels: [20, 50, 80],
    help: 'Percentage of absolute deviations from the N-bar simple average that lie above it. Uses the latest half-window of deviations. A flat window reads 50.',
    calc(t, n) {
      const x = t.b().close
      const deviation = gap(x, t.sma('avg', x, n))
      const length = Math.ceil(n / 2)
      const pos = t.sum('pos', max(0, deviation), length)
      const all = t.sum('all', abs(deviation), length)
      return ratio(100 * pos, all, 50)
    },
  },
  {
    id: 'q-indicator',
    name: 'Trend Quality Indicator',
    alias: 'Q Indicator Sepiashvili',
    period: 250,
    levels: [-3, -1, 0, 1, 3],
    help: 'Resets cumulative close change at 7/15 EMA crosses. Divides its nine-bar EMA by twice the N-bar mean absolute tracking error. Large magnitudes indicate smoother trends.',
    calc: trendQuality,
  },
  {
    id: 'tdi',
    name: 'Trend Detection Index',
    alias: 'Pee TDI',
    period: 20,
    lines: ['Detection', 'Direction'],
    levels: [0],
    help: 'Compares the magnitude of summed N-bar momentum with the previous window’s total absolute momentum. Positive detection favors a trend, with direction given by the signed sum.',
    calc(t, n) {
      const momentum = t.b().close - t.b(n).close
      const direction = t.sum('direction', momentum, n)
      const prior = t.lag('lag', t.sum('total', abs(momentum), n), n)
      return plot(abs(direction) - prior, direction)
    },
  },
  {
    id: 'ttf',
    name: 'Trend Trigger Factor',
    alias: 'TTF',
    period: 15,
    levels: [-100, 0, 100],
    help: 'Compares the new high above the prior low with the prior high above the new low across adjacent N-bar windows. Readings beyond ±100 favor a directional move.',
    calc(t, n) {
      const h = t.highest('high', t.b().high, n)
      const l = t.lowest('low', t.b().low, n)
      const buy = h - t.lag('oldLow', l, n)
      const sell = t.lag('oldHigh', h, n) - l
      return ratio(200 * (buy - sell), buy + sell)
    },
  },
  {
    id: 'tcf',
    name: 'Trend Continuation Factor',
    alias: 'TCF',
    period: 35,
    lines: ['+TCF', '−TCF'],
    levels: [0],
    help: 'Subtracts the cumulative opposing streak from each directional change before summing over N bars. A positive line indicates sustained movement in that direction.',
    calc(t, n) {
      const change = t.b().close - t.b(1).close
      const up = max(0, change),
        down = max(0, -change)
      const priorUp = t.prev('priorUp', 0),
        priorDown = t.prev('priorDown', 0)
      const rising = t.put('priorUp', up > 0 ? priorUp + up : 0)
      const falling = t.put('priorDown', down > 0 ? priorDown + down : 0)
      return plot(t.sum('plus', up - falling, n), t.sum('minus', down - rising, n))
    },
  },
  {
    id: 'vhf',
    name: 'Vertical Horizontal Filter',
    alias: 'VHF',
    period: 28,
    min: 3,
    help: 'Range of the last N closes divided by the distance traveled between those closes. Values near one indicate a direct move, values near zero indicate congestion.',
    calc(t, n) {
      const x = t.b().close
      const span = t.highest('h', x, n) - t.lowest('l', x, n)
      const travel = t.sum('travel', abs(x - t.b(1).close), n - 1)
      return ratio(span, travel)
    },
  },
  {
    id: 'pfe',
    name: 'Polarized Fractal Efficiency',
    alias: 'PFE',
    period: 10,
    levels: [-50, 0, 50],
    help: 'Five-bar EMA of signed straight-line distance as a percentage of path length over N moves. Counts each bar as one horizontal unit and each price point as one vertical unit.',
    calc(t, n) {
      const x = t.b().close
      const net = x - t.b(n).close
      const length = t.sum('path', Math.hypot(x - t.b(1).close, 1), n)
      return t.ema('pfe', (sign(net) * 100 * Math.hypot(net, n)) / length, 5)
    },
  },
  {
    id: 'tdfi',
    name: 'Trend Direction Force Index',
    alias: 'TDFI',
    period: 13,
    levels: [-0.05, 0, 0.05],
    help: 'Weights the cubed mean slope of a single and double EMA by their absolute separation. Scales by peak force over three periods. Near zero suggests weak direction.',
    calc(t, n) {
      const first = t.ema('first', t.b().close, n)
      const second = t.ema('second', first, n)
      const mid = (first + second) / 2
      const speed = mid - t.lag('last', mid, 1)
      const force = abs(first - second) * speed ** 3
      return ratio(force, t.highest('peak', abs(force), 3 * n))
    },
  },
  {
    id: 'chande-score',
    name: 'Chande Trend Score',
    period: 10,
    levels: [0],
    histogram: true,
    help: 'Compares the current close with each close N through 2N bars back. Each equal or higher comparison adds one and each lower one subtracts one.',
    calc(t, n) {
      if (t.i < 2 * n) return NaN
      const x = t.b().close
      let score = 0
      for (let k = n; k <= 2 * n; k++) {
        const old = t.b(k).close
        if (!finite(old)) return NaN
        score += x >= old ? 1 : -1
      }
      return score
    },
  },
  {
    id: 'asi',
    name: 'ATR-Scaled Accumulative Swing Index',
    alias: 'Wilder ASI',
    period: 14,
    help: 'Running sum of Wilder swing values, combining the close change and both candle bodies. Uses three Wilder ATRs for the move limit because exchange limits vary by market.',
    calc: swingIndex,
  },
  {
    id: 'vqi',
    name: 'Volatility Quality Index',
    alias: 'VQI',
    lines: ['VQI', 'Fast', 'Slow'],
    help: 'Accumulates price moves weighted by agreement of body direction and close change relative to their ranges. Compare the total with its 9 and 200 bar simple averages.',
    calc(t) {
      const { high, low, close, open } = t.b()
      const delta = valid(t.b(1)) ? close - t.b(1).close : 0
      const body = close - open
      const quality = (ratio(delta, t.tr()) + ratio(body, high - low)) / 2
      const previous = t.prev('vqi', 0)
      const value = previous + (quality * abs(body + delta)) / 2
      t.put('vqi', finite(value) ? value : previous)
      return plot(value, t.sma('fast', value, 9), t.sma('slow', value, 200))
    },
  },
  {
    id: 'dti',
    name: 'Blau Directional Trend Index',
    alias: 'DTI',
    period: 14,
    levels: [-40, 0, 40],
    help: 'Net expansion of highs and lows divided by its absolute movement, both passed through successive N, 10 and 5 bar EMAs. Sign indicates direction and magnitude indicates consistency.',
    calc(t, n) {
      const { high, low } = t.b()
      const p = t.b(1)
      const change = max(0, high - p.high) - max(0, p.low - low)
      const smooth = (key, x) => t.ema(key + '3', t.ema(key + '2', t.ema(key + '1', x, n), 10), 5)
      return ratio(100 * smooth('net', change), smooth('total', abs(change)))
    },
  },
  {
    id: 'mmi',
    name: 'Market Meanness Index',
    alias: 'MMI',
    period: 50,
    min: 4,
    max: 150,
    levels: [75],
    help: 'Percentage of adjacent closes where the older close is above the window median and drops, or below it and rises. High readings favor mean reversion.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const sorted = Array.from({ length: n }, (_, k) => t.b(k).close)
      if (!sorted.every(finite)) return NaN
      sorted.sort((a, b) => a - b)
      const median = (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2
      let toward = 0
      for (let k = 1; k < n; k++) {
        const old = t.b(k).close
        if ((old - median) * (old - t.b(k - 1).close) > 0) toward++
      }
      return (100 * toward) / (n - 1)
    },
  },
]

// Multi-condition filters
function template(t) {
  const x = t.b().close
  const a = t.sma('50', x, 50)
  const b = t.sma('150', x, 150)
  const c = t.sma('200', x, 200)
  const past = t.lag('past', c, 21)
  const high = t.highest('high', t.b().high, 252)
  const low = t.lowest('low', t.b().low, 252)
  if (!finite(low + high + past)) return NaN
  return [
    gap(x, max(b, c)) > 0,
    gap(b, c) > 0,
    gap(c, past) > 0,
    gap(a, max(b, c)) > 0,
    gap(x, a) > 0,
    x >= 1.3 * low,
    x >= 0.75 * high,
  ].filter(Boolean).length
}

const filters = [
  {
    id: 'impulse',
    name: 'Elder Impulse System',
    period: 13,
    levels: [0],
    histogram: true,
    help: 'Scores +1 when the EMA and the 12/26/9 MACD histogram both rise, −1 when both fall and zero when they disagree.',
    calc(t, n) {
      const close = t.b().close
      const ema = t.ema('ema', close, n)
      const macd = t.ema('fast', close, 12) - t.ema('slow', close, 26)
      const hist = macd - t.ema('signal', macd, 9)
      const a = sign(ema - t.lag('oldEma', ema, 1))
      const b = sign(hist - t.lag('oldHist', hist, 1))
      return t.i ? (a === b ? a : 0) : NaN
    },
  },
  {
    id: 'ttm-trend',
    name: 'TTM Trend',
    period: 6,
    levels: [0],
    histogram: true,
    help: 'Compares the close with the simple average of the last N high-low midpoints. Positive bars closed above the reference and negative bars below it.',
    calc(t, n) {
      return sign(gap(t.b().close, t.sma('midpoint', midpoint(t.b()), n)))
    },
  },
  {
    id: 'braid',
    name: 'Braid Filter',
    period: 3,
    levels: [0],
    lines: ['Signed spread', 'Upper', 'Lower'],
    help: 'Measures the spread of close, open and close EMAs of lengths N, N+3 and N+17. The fast versus middle EMA sets the sign. Movement outside ±40% of 14-bar ATR suggests separation.',
    calc(t, n) {
      const { open, close } = t.b()
      const a = t.ema('a', close, n)
      const b = t.ema('b', open, n + 3)
      const c = t.ema('c', close, n + 17)
      const limit = 0.4 * atr(t, 14)
      return plot(sign(a - b) * (max(a, b, c) - min(a, b, c)), limit, -limit)
    },
  },
  {
    id: 'stage',
    name: 'Weinstein Price Stages',
    period: 30,
    levels: [1, 2, 3, 4],
    help: 'Price-only stage estimate for weekly bars. An advance (2) or decline (4) requires the close and four-bar SMA slope to agree. Mixed readings after a decline mark a base (1), after an advance a top (3).',
    calc(t, n) {
      const close = t.b().close
      const basis = t.sma('basis', close, n)
      const slope = gap(basis, t.lag('prior', basis, 4))
      const prev = t.prev('stage', 1)
      const stage =
        gap(close, basis) > 0 && slope > 0
          ? 2
          : gap(close, basis) < 0 && slope < 0
            ? 4
            : prev === 2 || prev === 3
              ? 3
              : 1
      t.put('stage', stage)
      return finite(slope) ? stage : NaN
    },
  },
  {
    id: 'template',
    name: 'Minervini Price Template',
    alias: 'Trend Template',
    levels: [0, 7],
    help: 'Counts seven price tests on daily bars. Checks the 50/150/200 SMA stack, close above those averages, 200 SMA rising over 21 bars, and close at least 30% above the 252-bar low and within 25% of its high. Excludes relative strength rank.',
    calc: template,
  },
  {
    id: 'didi',
    name: 'Didi Index',
    lines: ['Fast', 'Slow'],
    levels: [0],
    help: 'Percentage deviations of the three and twenty bar simple averages from the eight-bar average. Watch for both curves separating from zero in opposite directions.',
    calc(t) {
      const x = t.b().close
      const a = t.sma('a', x, 3),
        b = t.sma('b', x, 8),
        c = t.sma('c', x, 20)
      return plot(ratio(100 * (a - b), b), ratio(100 * (c - b), b))
    },
  },
  {
    id: 'wae',
    name: 'Waddah Attar Explosion',
    alias: 'WAE',
    period: 20,
    lines: ['Rise', 'Fall', 'Explosion', 'Dead zone'],
    help: 'Splits 150 times the change in 20/40 MACD into rising and falling force. Compare with the N-bar Bollinger width at two deviations and a dead zone of 3.7 times the 100-bar Wilder ATR.',
    calc(t, n) {
      const x = t.b().close
      const macd = t.ema('fast', x, 20) - t.ema('slow', x, 40)
      const force = 150 * (macd - t.lag('last', macd, 1))
      return plot(max(force, 0), max(-force, 0), 4 * t.sd('width', x, n), 3.7 * atr(t, 100))
    },
  },
  {
    id: 'bbtrend',
    name: 'Bollinger Band Trend',
    alias: 'BBTrend',
    period: 50,
    min: 21,
    levels: [0],
    histogram: true,
    help: 'Compares 20 and N bar Bollinger bands at two deviations. Absolute lower-band separation minus upper-band separation, as a percent of the short basis. Positive favors an uptrend.',
    calc(t, n) {
      const x = t.b().close
      const a = t.sma('a', x, 20),
        b = t.sma('b', x, n)
      const w = 2 * t.sd('w', x, 20),
        v = 2 * t.sd('v', x, n)
      const lower = abs(a - w - (b - v))
      const upper = abs(a + w - (b + v))
      return ratio(100 * (lower - upper), a)
    },
  },
  {
    id: 'ravi',
    name: 'Range Action Verification Index',
    alias: 'RAVI',
    period: 65,
    min: 8,
    levels: [1, 3],
    help: 'Absolute separation of seven-bar and N-bar simple averages as a percentage of the longer average. A rise signals increasing trend strength in either direction.',
    calc(t, n) {
      const x = t.b().close
      const a = t.sma('fast', x, 7),
        b = t.sma('slow', x, n)
      return abs(ratio(100 * (a - b), b))
    },
  },
  {
    id: 'trendilo',
    name: 'Trendilo',
    period: 50,
    levels: [0],
    lines: ['Trend', 'Upper RMS', 'Lower RMS'],
    help: 'Gaussian weighted mean of one-bar price changes as percentages of the current close. Uses ALMA offset 0.85 and sigma 6. Moves beyond the rolling root mean square mark stronger trends.',
    calc(t, n) {
      let total = 0,
        weight = 0
      if (t.i >= n) {
        const center = 0.15 * (n - 1)
        for (let k = 0; k < n; k++) {
          const w = Math.exp(-0.5 * (((k - center) * 6) / n) ** 2)
          const c = t.b(k).close
          total += w * ratio(100 * (c - t.b(k + 1).close), c)
          weight += w
        }
      }
      const trend = weight ? total / weight : NaN
      const rms = sqrt(t.sma('energy', trend * trend, n))
      return plot(trend, rms, -rms)
    },
  },
]

// Swing stops and trend-following position models
function ratchet(t, n) {
  const { high, low, close } = t.b()
  const upper = t.highest('high', high, 10)
  const lower = t.lowest('low', low, 10)
  const distance = atr(t, n)
  const average = t.ema('average', close, 20)
  const prior = t.prev('ratchet', null)
  let state = null
  if (finite(lower + distance)) {
    const up = prior ? (prior.up ? close >= prior.stop : close > prior.stop) : close >= average
    const age = up === prior?.up ? prior.age + 1 : 0
    const step = age * 0.1 * distance
    let stop = up ? min(close, lower + step) : max(close, upper - step)
    if (age) stop = up ? max(prior.stop, stop) : min(prior.stop, stop)
    state = { up, age, stop }
  }
  t.put('ratchet', state)
  return state?.stop ?? NaN
}

function countBack(t, n) {
  if (t.i < n - 1) return NaN
  let hi = 0,
    lo = 0
  for (let k = 1; k < n; k++) {
    if (!valid(t.b(k))) return NaN
    if (t.b(k).high > t.b(hi).high) hi = k
    if (t.b(k).low < t.b(lo).low) lo = k
  }
  const up = hi < lo || (hi === lo && t.b().close >= midpoint(t.b()))
  const start = up ? hi : lo
  let stop = up ? t.b(start).low : t.b(start).high
  let count = 1
  for (let k = start + 1; k < n; k++) {
    const value = up ? t.b(k).low : t.b(k).high
    if (up ? value < stop : value > stop) {
      stop = value
      if (++count === 3) return stop
    }
  }
  return NaN
}

function fractal(t) {
  const mid = t.b(2)
  let high = true,
    low = true
  for (const k of [0, 1, 3, 4]) {
    high = high && mid.high > t.b(k).high
    low = low && mid.low < t.b(k).low
  }
  return { high: high ? mid.high : NaN, low: low ? mid.low : NaN }
}

function fractalStop(t) {
  const { high, low } = fractal(t)
  const { close } = t.b()
  const last = t.prev('fractal', null)
  const top = finite(high) ? high : last?.top
  const bottom = finite(low) ? low : last?.bottom
  let up = last?.up
  if (up == null) {
    if (finite(top) && finite(bottom)) up = close >= (top + bottom) / 2
    else if (finite(top) || finite(bottom)) up = finite(bottom)
  }
  let stop = last?.stop
  if (finite(stop) && (up ? close < stop : close > stop)) {
    up = !up
    stop = NaN
  }
  if (up && bottom <= close) stop = finite(stop) ? max(stop, bottom) : bottom
  if (up === false && top >= close) stop = finite(stop) ? min(stop, top) : top
  t.put('fractal', { top, bottom, up, stop })
  return stop ?? NaN
}

function turtle(t, n) {
  const x = t.b().close
  const p = t.b(1)
  const entryHigh = t.highest('entryH', p.high, n)
  const entryLow = t.lowest('entryL', p.low, n)
  const exitHigh = t.highest('exitH', p.high, Math.floor(n / 2))
  const exitLow = t.lowest('exitL', p.low, Math.floor(n / 2))
  const unit = t.lag('priorAtr', atr(t, 20), 1)
  const prev = t.prev('position', null)
  let position = prev
  if (prev) {
    const { side, price, size, range } = prev
    const move = side * (x - price)
    if ((side > 0 ? x < exitLow : x > exitHigh) || move <= -2 * range) position = null
    else if (size < 4 && move >= range / 2) {
      position = { side, size: size + 1, price: x, range }
    }
  }
  if (!position && unit > 0 && (x > entryHigh || x < entryLow)) {
    position = { side: x > entryHigh ? 1 : -1, size: 1, price: x, range: unit }
  }
  t.put('position', position)
  return finite(entryHigh + unit) ? (position ? position.side * position.size : 0) : NaN
}

const systems = [
  {
    id: 'ratchet',
    name: 'LeBeau ATR Ratchet',
    period: 14,
    overlay: true,
    help: 'Starts on the side of the 20 EMA. Tightens the ten-bar low or high by 0.1 Wilder ATR per bar in the leg, capped at the close. A close through the stop starts a new leg.',
    calc: ratchet,
  },
  {
    id: 'abraham',
    name: 'Abraham Trend Trader',
    period: 21,
    overlay: true,
    help: 'Offsets the highest and lowest closes by three weighted mean true ranges. A close through a prior threshold switches to the opposite threshold. Recent ranges carry more weight.',
    calc(t, n) {
      const x = t.b().close
      const h = t.highest('h', x, n)
      const l = t.lowest('l', x, n)
      let total = 0
      if (t.i >= n - 1) {
        for (let k = 0; k < n; k++) total += (n - k) * t.tr(k)
      }
      const width = (6 * total) / (n * (n + 1))
      const lower = h - width,
        upper = l + width
      const old = t.prev('threshold', null)
      // When the thresholds overlap, only the active one can reverse the leg.
      const up = old ? (old.up ? x >= old.lower : x > old.upper) : x >= t.b(1).close
      t.put('threshold', finite(lower) ? { up, lower, upper } : null)
      return up ? lower : upper
    },
  },
  {
    id: 'count-back',
    name: 'Guppy Count Back Line',
    alias: 'CBL',
    period: 30,
    min: 3,
    overlay: true,
    help: 'From the more recent window extreme, count back to the third progressively lower low or higher high, including the extreme bar. Blank if the window contains too few steps.',
    calc: countBack,
  },
  {
    id: 'fractal-stop',
    name: 'Williams Fractal Trailing Stop',
    overlay: true,
    help: 'Tightens to confirmed five-bar pivot lows in an up leg and highs in a down leg. A close through the trail reverses the search. Each pivot needs two later bars before use.',
    calc: fractalStop,
  },
  {
    id: 'gann-swing',
    name: 'Gann Swing Oscillator',
    period: 2,
    levels: [0],
    histogram: true,
    help: 'N rising high bars without lower lows set an up swing. N falling low bars without higher highs set a down swing. Inside bars are skipped and outside bars follow their close relative to the midpoint.',
    calc(t, n) {
      const b = t.b()
      const prev = t.prev('swing', null)
      const h = b.high > prev?.high,
        l = b.low < prev?.low
      const d = h && l ? sign(b.close - midpoint(b)) : Number(h) - Number(l)
      let { run = 0, side = 0 } = prev ?? {}
      if (d) run = sign(run) === d ? run + d : d
      if (abs(run) >= n) side = sign(run)
      const reference = h || l || !prev ? { run, side, high: b.high, low: b.low } : prev
      t.put('swing', valid(b) ? reference : null)
      return t.i >= n ? side : NaN
    },
  },
  {
    id: 'turtle',
    name: 'Turtle Breakout Units',
    period: 20,
    min: 4,
    levels: [-4, 0, 4],
    histogram: true,
    help: 'Signed model units at closing prices. Enter on an N-bar breakout and add at most once per bar after each half ATR, up to four units. Exit on a half-window break or two ATR loss from the last add. Freezes prior 20-bar ATR at entry.',
    calc: turtle,
  },
]

// Trend continuation and exhaustion setups. Signed series use positive for
// upward moves, except where a setup explicitly counts exhaustion of a leg.
function rsi(t, n) {
  const change = t.b().close - t.b(1).close
  const up = t.rma('gain', max(0, change), n)
  const down = t.rma('loss', max(0, -change), n)
  return ratio(100 * up, up + down, 50)
}

function failureSwing(t, n) {
  const x = rsi(t, n)
  const prior = t.prev('swing', null)
  let state = null,
    result = 0
  if (x <= 30 || x >= 70) {
    state = { side: x <= 30 ? 1 : -1 }
  } else if (prior) {
    // Mirror bearish setups so both directions share the same state machine.
    const { side, peak, retraced } = prior
    const level = side * x
    if (retraced && level > peak) result = side
    else if (!finite(peak) || level > peak) state = { side, peak: level }
    else state = { side, peak, retraced: retraced || level < peak }
  }
  t.put('swing', state)
  return finite(x) ? result : NaN
}

function sequential(t) {
  const { close } = t.b()
  const direction = sign(close - t.b(4).close)
  const prev = t.prev('sequence', null)
  let { run = 0, side = 0, count = 0, eighth } = prev ?? {}
  run = !direction ? 0 : direction === sign(run) ? run + direction : direction
  if (abs(run) === 9) {
    side = direction
    count = 0
  }
  if (side && (side > 0 ? close >= t.b(2).high : close <= t.b(2).low)) {
    // Defer thirteen until its extreme also reaches the eighth qualifying close.
    if (count < 12 || (side > 0 ? t.b().high >= eighth : t.b().low <= eighth)) count++
    if (count === 8) eighth = close
  }
  const countdown = count * side
  if (count === 13) {
    side = 0
    count = 0
  }
  t.put('sequence', { run, side, count, eighth })
  return t.i < 12 ? NaN : countdown
}

function wiseMen(t) {
  const b = t.b()
  const [jaw, teeth, lips] = alligator(t)
  const mid = midpoint(b)
  const ao = t.sma('quick', mid, 5) - t.sma('slow', mid, 34)
  const change = sign(ao - t.lag('oldAo', ao, 1))
  const prior = t.prev('count', 0)
  const count = t.put('count', !change ? 0 : sign(prior) === change ? prior + change : change)
  const bull = b.high < min(jaw, teeth, lips) && b.low < t.b(1).low && b.close > mid
  const bear = b.low > max(jaw, teeth, lips) && b.high > t.b(1).high && b.close < mid
  const swing = fractal(t)
  const old = t.prev('pending', null)
  const up = b.high > old?.high && old.high > teeth
  const down = b.low < old?.low && old.low < teeth
  // A pivot is armed only after its two right-hand candles are observed.
  const high = finite(swing.high) ? swing.high : b.high > old?.high ? NaN : old?.high
  const low = finite(swing.low) ? swing.low : b.low < old?.low ? NaN : old?.low
  t.put('pending', { high, low })
  return finite(change)
    ? [Number(bull) - Number(bear), abs(count) === 3 ? sign(count) : 0, Number(up) - Number(down)]
    : NaN
}

function holyGrail(t, n) {
  const { high, low, close } = t.b()
  const adx = strength(t, 14)
  const oldAdx = t.lag('oldAdx', adx, 1)
  const basis = t.ema('basis', close, n)
  const prior = t.prev('grail', 0)
  let armed = prior,
    result = 0
  if (prior && (prior > 0 ? low <= basis : high >= basis)) {
    result = prior
    armed = 0
  } else if (adx > 30 && adx > oldAdx) {
    if (low > basis) armed = 1
    else if (high < basis) armed = -1
  }
  t.put('grail', armed)
  return finite(oldAdx) ? result : NaN
}

function pullback(t, n) {
  const b = t.b(),
    p = t.b(1)
  const basis = t.ema('ema', b.close, n)
  const dir = sign(basis - t.lag('lag', basis, 1))
  const prior = t.prev('sequence', null)
  const same = dir && dir === prior?.dir
  const best = same ? prior.best : dir > 0 ? p.high : p.low
  let count = same ? prior.count : 0
  let paused = same ? prior.paused : false
  let result = 0
  if (dir) {
    const attempt = dir > 0 ? b.high > p.high : b.low < p.low
    if (!attempt) paused = true
    else if (paused) {
      count++
      result = dir * count
      paused = false
    }
    if (dir > 0 ? b.high > best : b.low < best) count = 0
  }
  const extreme = dir > 0 ? max(b.high, best) : min(b.low, best)
  t.put('sequence', { dir, best: extreme, count, paused })
  return t.i ? result : NaN
}

function doubleRepo(t) {
  const x = t.b().close
  const dma = t.lag('shift', t.sma('average', x, 3), 3)
  const direction = sign(gap(x, dma))
  const prior = t.prev('thrust', null)
  let { run = 0, armed = 0, crossed = false, age = 0 } = prior ?? {}
  let result = 0
  if (armed) {
    age++
    if (age > 8) armed = 0
    else if (direction === armed) crossed = true
    else if (crossed && direction === -armed) {
      result = direction
      armed = 0
    }
  }
  if (abs(run) >= 8 && direction === -sign(run)) {
    armed = sign(run)
    age = 0
    crossed = false
  }
  run = direction ? (direction === sign(run) ? run + direction : direction) : 0
  t.put('thrust', { run, armed, crossed, age })
  return t.i >= 15 ? result : NaN
}

const pulse = { histogram: true, levels: [0] }
const setups = [
  {
    id: 'countdown',
    name: 'DeMark Countdown',
    alias: 'TD Sequential 13',
    histogram: true,
    levels: [-13, 0, 13],
    help: 'Nine closes on one side of the close four bars back start a nonconsecutive count against highs or lows two bars back. Positive counts track rises. Bar 13 must reach the eighth qualifying close. A new nine restarts the count.',
    calc: sequential,
  },
  {
    id: 'wise-men',
    name: 'Williams Three Wise Men',
    lines: ['Divergence', 'AO run', 'Fractal'],
    levels: [0],
    help: 'Three independent directional markers for a divergent bar outside the Alligator, the third consecutive rise or fall of the 5/34 Awesome Oscillator, and a confirmed fractal break beyond the teeth. Simultaneous opposite breaks cancel.',
    calc: wiseMen,
  },
  {
    id: 'grail',
    name: 'Raschke Holy Grail Pullback',
    period: 20,
    ...pulse,
    help: 'A bar clear of the EMA with rising 14-bar ADX above 30 arms a pullback. The first subsequent touch marks the original direction. Shows the setup before any entry confirmation.',
    calc: holyGrail,
  },
  {
    id: 'cardwell',
    name: 'Cardwell RSI Range Shift',
    period: 14,
    ...pulse,
    help: 'Wilder RSI above 60 establishes a bullish range, below 40 a bearish range. Holds the last range between 40 and 60, starting at zero.',
    calc(t, n) {
      const x = rsi(t, n)
      const prev = t.prev('range', 0)
      const side = t.put('range', x > 60 ? 1 : x < 40 ? -1 : prev)
      return finite(x) ? side : NaN
    },
  },
  {
    id: 'failure-swing',
    name: 'Wilder RSI Failure Swing',
    period: 14,
    ...pulse,
    help: 'After RSI leaves 30 or 70, waits for a pullback inside the neutral range and a break of the rebound extreme. +1 marks a bullish break, −1 a bearish break.',
    calc: failureSwing,
  },
  {
    id: 'stochastic-pop',
    name: 'Stochastic Pop',
    period: 14,
    ...pulse,
    help: 'An upward cross of 80 or downward cross of 20 by three-bar smoothed stochastic %K signals a breakout when 14-bar ADX is below 20. The period sets the stochastic range.',
    calc(t, n) {
      const h = t.highest('h', t.b().high, n),
        l = t.lowest('l', t.b().low, n)
      const k = t.sma('k', ratio(100 * (t.b().close - l), h - l, 50), 3)
      const old = t.lag('past', k, 1)
      const adx = strength(t, 14)
      if (!finite(old + adx)) return NaN
      return adx >= 20 ? 0 : k > 80 && old <= 80 ? 1 : k < 20 && old >= 20 ? -1 : 0
    },
  },
  {
    id: 'band-walk',
    name: 'Bollinger Band Walk',
    period: 20,
    ...pulse,
    help: 'Counts consecutive closes in the outer zone more than one standard deviation above or below the mean. Positive counts walk the upper side and negative counts the lower side.',
    calc(t, n) {
      const x = t.b().close
      const deviation = gap(x, t.sma('mean', x, n))
      const sd = t.sd('sd', x, n)
      const d = abs(deviation) > sd ? sign(deviation) : 0
      const prev = t.prev('streak', 0)
      const streak = t.put('streak', d && d === sign(prev) ? prev + d : d)
      return finite(sd) ? streak : NaN
    },
  },
  {
    id: 'cross-age',
    name: 'Golden and Death Cross Age',
    ...pulse,
    help: 'Counts bars since the 50-bar SMA moved above or below the 200-bar SMA. Positive for golden crosses and negative for death crosses. Begins with the first observed ordering.',
    calc(t) {
      const x = t.b().close
      const side = sign(gap(t.sma('fast', x, 50), t.sma('slow', x, 200)))
      const prev = t.prev('age', 0)
      const age = t.put('age', !side ? 0 : side === sign(prev) ? prev + side : side)
      return finite(side) ? age : NaN
    },
  },
  {
    id: 'pullback',
    name: 'High 1 / Low 1 Pullback Count',
    alias: 'Brooks H1 H2 L1 L2',
    period: 20,
    ...pulse,
    help: 'Uses EMA slope for trend. In a rising leg, numbers the first higher high after each pause until the leg sets a new high. Mirrors lower lows in a falling leg. A slope change restarts the count.',
    calc: pullback,
  },
  {
    id: 'smash',
    name: 'Williams Smash Day',
    ...pulse,
    help: 'A close below the prior low followed by a break of the closing bar’s high signals +1. A close above the prior high followed by a break of its low signals −1. Checks only the next bar.',
    calc(t) {
      if (t.i < 2) return NaN
      const b = t.b(),
        p = t.b(1),
        q = t.b(2)
      return p.close < q.low && b.high > p.high ? 1 : p.close > q.high && b.low < p.low ? -1 : 0
    },
  },
  {
    id: 'above-average',
    name: 'Time Above Moving Average',
    period: 50,
    levels: [25, 50, 75],
    help: 'Percentage of the last N closes above their own N-bar simple average. A close exactly on the average contributes half a bar.',
    calc(t, n) {
      const x = t.b().close
      const side = sign(gap(x, t.sma('basis', x, n)))
      return t.sma('share', 50 * (1 + side), n)
    },
  },
  {
    id: 'connors-pullback',
    name: 'Connors RSI-2 Pullback',
    ...pulse,
    help: 'Above the 200 SMA a two-bar RSI below 5 starts a long setup until price closes above the five-bar SMA. Below the 200 SMA the reverse uses RSI above 95. Losing the long-term trend also ends the setup.',
    calc(t) {
      const x = t.b().close
      const trend = t.sma('trend', x, 200)
      const exit = t.sma('exit', x, 5)
      const strength = rsi(t, 2)
      const old = t.prev('side', 0)
      let side = 0
      if (x > trend && x <= exit && (strength < 5 || old > 0)) side = 1
      if (x < trend && x >= exit && (strength > 95 || old < 0)) side = -1
      t.put('side', side)
      return finite(trend) ? side : NaN
    },
  },
  {
    id: 'double-repo',
    name: 'DiNapoli Double RePo',
    alias: 'Double Repenetration',
    ...pulse,
    help: 'After eight closes on one side of the three-bar average displaced three bars, looks for a cross, a return and a second cross against the trend within eight bars. The mark follows the second cross.',
    calc: doubleRepo,
  },
  {
    id: 'sanyaku',
    name: 'Ichimoku Three Signals',
    alias: 'Sanyaku Koten Gyakuten',
    ...pulse,
    help: 'Requires agreement of the 9/26 line cross direction, price outside the 26-bar delayed cloud and today’s close beyond the candle 26 bars ago. +1 is bullish alignment, −1 bearish, zero mixed.',
    calc(t) {
      const [fast, slow, a, b] = ichimoku(t)
      if (!finite(fast + slow + a + b) || !valid(t.b(26))) return NaN
      const x = t.b().close,
        then = t.b(26)
      return fast > slow && x > max(a, b, then.high)
        ? 1
        : fast < slow && x < min(a, b, then.low)
          ? -1
          : 0
    },
  },
]

// Even on a gap, advance every smoother and rolling window exactly once.
// A delayed series or an existing stop must not paint an invalid input bar.
const studies = [...direction, ...trails, ...quality, ...filters, ...systems, ...setups]
export default studies.map(({ calc, ...metadata }) => ({
  ...metadata,
  calc(t, n) {
    const value = calc(t, n)
    return valid(t.b()) ? value : NaN
  },
}))
