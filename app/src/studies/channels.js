// Price levels and channel events. A projected level uses only information
// available at the open of the bar it is drawn on. Descriptive bands may
// include the developing bar. Each study has its own stream state.
const finite = Number.isFinite
const limits = { overlay: true, lines: ['Upper', 'Lower'] }
const channel = { overlay: true, lines: ['Center', 'Upper', 'Lower'] }

function bands(center, above, below = above) {
  return finite(center + above + below) ? [center, center + above, center - below] : NaN
}

function priorRange(t, n) {
  const { high, low } = t.b(1)
  return [t.highest('ceiling', high, n), t.lowest('floor', low, n)]
}

function breakout(t, n) {
  const [high, low] = priorRange(t, n)
  const { close } = t.b()
  return finite(high + low + close) ? (close > high ? 1 : close < low ? -1 : 0) : NaN
}

// Classic envelopes
const classic = [
  {
    id: 'envelopes',
    name: 'Moving Average Envelopes',
    alias: 'MAE Percentage Bands',
    ...channel,
    period: 20,
    help: 'Fixed 2.5% offsets from the simple average close. The percentage stays constant as volatility changes.',
    calc(t, n) {
      const mean = t.sma('mean', t.b().close, n)
      return bands(mean, 0.025 * Math.abs(mean))
    },
  },
  {
    id: 'starc',
    name: 'STARC Bands',
    alias: 'Stoller Average Range Channels',
    ...channel,
    period: 6,
    help: 'Stoller channel around the simple average close. Length sets the average. Each side is two 15-bar Wilder ATRs away.',
    calc(t, n) {
      return bands(t.sma('mean', t.b().close, n), 2 * t.rma('atr', t.tr(), 15))
    },
  },
  {
    id: 'acceleration',
    name: 'Acceleration Bands',
    alias: 'ACCBANDS Headley',
    ...channel,
    period: 20,
    help: 'Expands highs and lows outward by four times the range divided by the sum of absolute high and low, then averages each side. The middle line is the simple average close.',
    calc(t, n) {
      const { high, low, close } = t.b()
      const scale = Math.abs(high) + Math.abs(low)
      const expansion = scale ? (4 * (high - low)) / scale : 0
      const upper = t.sma('upper', high + Math.abs(high) * expansion, n)
      const lower = t.sma('lower', low - Math.abs(low) * expansion, n)
      const center = t.sma('center', close, n)
      return finite(center + upper + lower) ? [center, upper, lower] : NaN
    },
  },
  {
    id: 'hurst',
    name: 'Hurst Cycle Channels',
    alias: 'Hurst displaced bands',
    overlay: true,
    lines: ['Slow upper', 'Slow lower', 'Fast upper', 'Fast lower'],
    period: 32,
    min: 8,
    help: 'Slow and half-length cycles use Wilder averages over half a cycle, delayed a quarter cycle. Slow rails span ±3 ATR and fast rails ±1 ATR, each using its own average length.',
    calc(t, n) {
      const slow = Math.floor(n / 2)
      const fast = Math.floor(n / 4)
      const a = t.lag('slowDelay', t.rma('slow', t.b().close, slow), fast)
      const b = t.lag('fastDelay', t.rma('fast', t.b().close, fast), Math.floor(fast / 2))
      const w = 3 * t.rma('slowAtr', t.tr(), slow)
      const v = t.rma('fastAtr', t.tr(), fast)
      return finite(a + b + w + v) ? [a + w, a - w, b + v, b - v] : NaN
    },
  },
  {
    id: 'kase',
    name: 'Kase Double Range Envelope',
    alias: 'DTR Double True Range',
    ...channel,
    period: 30,
    help: 'Uses the Kase double true range concept. Bands sit one mean two-bar true range plus one population deviation above and below the previous close.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b(2),
        base = t.b(3).close
      const span = Math.max(a.high, b.high, base) - Math.min(a.low, b.low, base)
      return bands(a.close, t.sma('mean', span, n) + t.sd('deviation', span, n))
    },
  },
  {
    id: 'high-low',
    name: 'High Low Moving Average Channel',
    alias: 'HILO MA Price Action Channel',
    ...limits,
    period: 10,
    help: 'Simple averages of bar highs and bar lows. A close outside clears the average extreme on that side.',
    calc(t, n) {
      const upper = t.sma('highs', t.b().high, n)
      const lower = t.sma('lows', t.b().low, n)
      return finite(upper + lower) ? [upper, lower] : NaN
    },
  },
]

// Open-based breakouts
const opening = [
  {
    id: 'williams',
    name: 'Williams Volatility Breakout',
    alias: 'Larry Williams range breakout',
    ...channel,
    help: 'Breakout levels at the open plus and minus half the preceding bar’s high-low range. Applies on the chart interval.',
    calc(t) {
      const { high, low } = t.b(1)
      return bands(t.b().open, 0.5 * (high - low))
    },
  },
  {
    id: 'swing-value',
    name: 'Greatest Swing Value Levels',
    alias: 'GSV Williams',
    ...channel,
    period: 10,
    help: 'Projects the average rally on down bars and average decline on up bars from this open. Uses prior bars only. An absent side falls back to its unconditional mean excursion.',
    calc(t, n) {
      const { high, low, open, close } = t.b(1)
      const up = high - open,
        down = open - low
      const bulls = t.sum('bulls', +(close > open), n)
      const bears = t.sum('bears', +(close < open), n)
      const rallies = t.sum('rallies', close < open ? up : 0, n)
      const declines = t.sum('declines', close > open ? down : 0, n)
      const avgUp = t.sma('up', up, n)
      const avgDown = t.sma('down', down, n)
      if (!finite(avgUp + avgDown)) return NaN
      return bands(t.b().open, bears ? rallies / bears : avgUp, bulls ? declines / bulls : avgDown)
    },
  },
  {
    id: 'parkinson-touch',
    name: 'Parkinson Touch Levels',
    ...limits,
    period: 20,
    help: 'Each level has a theoretical 10% one-sided touch probability from the open under driftless log Brownian motion. Volatility uses prior positive high-low ratios. Gaps are excluded.',
    calc(t, n) {
      const { high, low } = t.b(1)
      const variance = t.sma('hl', low > 0 ? Math.log(high / low) ** 2 : NaN, n) / (4 * Math.LN2)
      const factor = Math.exp(1.6448536269514722 * Math.sqrt(variance))
      const open = t.b().open
      return finite(factor) && open > 0 ? [open * factor, open / factor] : NaN
    },
  },
]

// Boxes, price reversals and crossing prices
const levels = [
  {
    id: 'darvas',
    name: 'Darvas Box',
    ...limits,
    period: 20,
    help: 'A lookback high starts a visible box. Three bars without a higher high confirm the top, then three without a lower low confirm the base. Edges freeze until a closing breakout. Blank between candidates.',
    calc(t, n) {
      const { high, low, close } = t.b()
      const peak = t.highest('peak', high, n)
      if (!finite(peak + low + close)) return NaN
      const prev = t.prev('box', null)
      // State 0 seeks a record, 1 confirms the roof, 2 the base, 3 is locked.
      let { top, bottom, state, age } = prev || { top: peak, bottom: low, state: 0, age: 0 }
      if (state === 3 && (close > top || close < bottom)) state = 0
      if (state === 0) {
        top = high
        bottom = low
        age = 0
        if (high === peak) state = 1
      } else if (state !== 3) {
        if (high > top) {
          top = high
          bottom = low
          state = 1
          age = 0
        } else {
          if (state === 2 && low < bottom) age = 0
          else age++
          bottom = Math.min(low, bottom)
          if (age === 3) {
            state++
            age = 0
          }
        }
      }
      t.put('box', { top, bottom, state, age })
      return state ? [top, bottom] : NaN
    },
  },
  {
    id: 'dynamic-breakout',
    name: 'Dynamic Breakout Channel',
    alias: 'Adaptive lookback',
    ...limits,
    period: 30,
    min: 4,
    help: 'Prior extremes over a length scaled by the previous to latest close deviation ratio. Length stays between half and twice the starting window, capped by available history.',
    calc(t, n) {
      const dev = t.sd('dispersion', t.b(1).close, n)
      const old = t.prev('lastDev')
      t.put('lastDev', dev)
      if (!finite(dev)) return NaN
      const ratio = old > 0 ? (dev ? old / dev : 2) : 1
      const span = t.put(
        'length',
        Math.max(Math.ceil(n / 2), Math.min(2 * n, t.prev('length', n) * ratio)),
      )
      let high = -Infinity,
        low = Infinity
      for (let k = 1; k <= Math.min(t.i, Math.round(span)); k++) {
        high = Math.max(high, t.b(k).high)
        low = Math.min(low, t.b(k).low)
      }
      return finite(high + low) ? [high, low] : NaN
    },
  },
  {
    id: 'line-break',
    name: 'Line Break Thresholds',
    alias: 'Three Line Break',
    ...limits,
    period: 3,
    max: 50,
    help: 'Close-only line break chart. A continuation clears the last line. A reversal must clear all of the last N lines. Shows the thresholds in force before this bar.',
    calc(t, n) {
      const { close } = t.b()
      if (!finite(close)) return NaN
      const lines = t.prev('lines', null)
      if (!lines) {
        t.put('lines', [[close, close]])
        return NaN
      }
      const [start, end] = lines[lines.length - 1]
      let upper = end,
        lower = end
      for (const [a, b] of lines) {
        if (end < start) upper = Math.max(upper, a, b)
        else lower = Math.min(lower, a, b)
      }
      if (close > upper || close < lower) {
        const continuation = end > start ? close > upper : close < lower
        const from = continuation ? end : start
        t.put('lines', [...lines.slice(1 - n), [from, close]])
      }
      return [upper, lower]
    },
  },
  {
    id: 'point-figure',
    name: 'Point and Figure Thresholds',
    alias: 'P&F Three Box Reversal',
    ...limits,
    period: 14,
    help: 'Close-only point and figure with a three-box reversal. A column keeps the Wilder ATR box size set at its start. Displays the next continuation and reversal prices before this close.',
    calc(t, n) {
      const atr = t.rma('atr', t.tr(1), n)
      const prev = t.b(1).close
      if (!finite(atr + prev + t.b().close)) return NaN
      let { edge, size, dir } = t.prev('column', { edge: prev, size: atr, dir: 0 })
      if (!size) size = atr
      const upper = edge + (dir < 0 ? 3 : 1) * size
      const lower = edge - (dir > 0 ? 3 : 1) * size
      const close = t.b().close
      const side = close >= upper ? 1 : close <= lower ? -1 : 0
      if (side && size > 0) {
        if (side === -dir && atr > 0) {
          edge += side * 3 * size
          size = atr
        }
        edge += side * Math.floor(Math.abs(close - edge) / size + 1e-10) * size
        dir = side
      }
      t.put('column', { edge, size, dir })
      return [upper, lower]
    },
  },
  {
    id: 'rsi-prices',
    name: 'Reverse RSI Bands',
    alias: 'RSI Price Levels',
    overlay: true,
    lines: ['RSI 50', 'RSI 70', 'RSI 30'],
    period: 14,
    help: 'Closing prices needed now for Wilder RSI to reach 50, 70 and 30. After a completely flat history all three collapse to the previous close.',
    calc(t, n) {
      const close = t.b(1).close
      const delta = close - t.b(2).close
      const gain = t.rma('up', Math.max(0, delta), n)
      const loss = t.rma('down', Math.max(0, -delta), n)
      if (!finite(gain + loss)) return NaN
      // Solve (old gains + positive move) / (old losses + negative move) = odds.
      return [1, 7 / 3, 3 / 7].map((odds) => {
        const change = (n - 1) * (odds * loss - gain)
        return close + (change >= 0 ? change : change / odds)
      })
    },
  },
  {
    id: 'macd-prices',
    name: 'MACD Crossing Prices',
    overlay: true,
    lines: ['Signal cross', 'Zero cross'],
    help: 'The closes that would make 12/26 MACD meet its 9-bar signal or reach zero on this bar. Uses prior EMA values.',
    calc(t) {
      const close = t.b(1).close
      const fast = t.ema('fast', close, 12),
        slow = t.ema('slow', close, 26)
      const signal = t.ema('signal', fast - slow, 9)
      const intercept = (11 / 13) * fast - (25 / 27) * slow
      const slope = 2 / 13 - 2 / 27
      return finite(signal) ? [(signal - intercept) / slope, -intercept / slope] : NaN
    },
  },
]

// Adaptive centers, spans and control limits
const adaptive = [
  {
    id: 'kaufman',
    name: 'Kaufman Error Bands',
    alias: 'KAMA Efficiency',
    ...channel,
    period: 10,
    help: 'Kaufman adaptive average with 2/30 smoothing bounds. Rails are twice the separate upside and downside root mean square tracking errors over the chosen efficiency window.',
    calc(t, n) {
      const close = t.b().close
      const path = t.sum('path', Math.abs(close - t.b(1).close), n)
      const er = path > 0 ? Math.abs(close - t.b(n).close) / path : 0
      const alpha = (2 / 31 + er * (2 / 3 - 2 / 31)) ** 2
      const last = t.prev('level', close)
      const center = t.put('level', finite(path + last) ? last + alpha * (close - last) : close)
      const error = finite(path) ? close - center : NaN
      const up = t.sma('up', Math.max(0, error) ** 2, n)
      const down = t.sma('down', Math.min(0, error) ** 2, n)
      return bands(center, 2 * Math.sqrt(up), 2 * Math.sqrt(down))
    },
  },
  {
    id: 'kalman',
    name: 'Kalman Prediction Bands',
    ...channel,
    period: 20,
    help: 'One-step local level estimate ±2 innovation deviations. Prior mean squared changes estimate observation noise. Process variance is one tenth as large.',
    calc(t, n) {
      const prev = t.b(1).close
      const noise = t.sma('noise', (prev - t.b(2).close) ** 2, n)
      if (!finite(noise + t.b().close)) return NaN
      const level = t.prev('estimate', prev)
      const prediction = t.prev('variance', noise) + 0.1 * noise
      const innovation = prediction + noise
      const gain = innovation ? prediction / innovation : 1
      t.put('estimate', level + gain * (t.b().close - level))
      t.put('variance', (1 - gain) * prediction)
      return bands(level, 2 * Math.sqrt(innovation))
    },
  },
  {
    id: 'fractal-span',
    name: 'Fractal Range Projection',
    ...channel,
    period: 32,
    min: 4,
    help: 'Projects a five-bar range around the previous close. Scales the mean bar range by 5 raised to a persistence estimate from full versus half-window spans. Odd lengths round down.',
    calc(t, n) {
      const half = Math.floor(n / 2)
      const { high, low, close } = t.b(1)
      const hi = t.highest('high', high, half)
      const lo = t.lowest('low', low, half)
      const oldHi = t.lag('oldHi', hi, half)
      const oldLo = t.lag('oldLo', lo, half)
      const range = t.sma('range', high - low, half * 2)
      const full = Math.max(hi, oldHi) - Math.min(lo, oldLo)
      const halves = (hi - lo + (oldHi - oldLo)) / 2
      if (!finite(full)) return NaN
      const h = halves > 0 ? Math.min(1, Math.max(0, Math.log2(full / halves))) : 0.5
      return bands(close, (range * 5 ** h) / 2)
    },
  },
  {
    id: 'decay',
    name: 'Decaying High Low Channel',
    ...limits,
    period: 10,
    help: 'Each extreme drifts toward the current close with the selected half-life in bars. A fresh high or low beyond a drifting edge immediately resets that side.',
    calc(t, n) {
      const { close, high, low } = t.b()
      const weight = 2 ** (-1 / n)
      const upper = Math.max(high, close + weight * (t.prev('upper', high) - close))
      const lower = Math.min(low, close + weight * (t.prev('lower', low) - close))
      return [t.put('upper', upper), t.put('lower', lower)]
    },
  },
  {
    id: 'multiscale',
    name: 'Multiscale Extreme Channel',
    ...limits,
    period: 20,
    help: 'Averages the highest highs and lowest lows across all trailing spans from one bar to the selected length. Levels shared by many spans have more influence.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      let high = -Infinity,
        low = Infinity,
        above = 0,
        below = 0
      for (let k = 0; k < n; k++) {
        const bar = t.b(k)
        high = Math.max(high, bar.high)
        low = Math.min(low, bar.low)
        above += high
        below += low
      }
      return [above / n, below / n]
    },
  },
  {
    id: 'xm-r',
    name: 'Individuals Control Limits',
    alias: 'XmR Shewhart',
    ...channel,
    period: 20,
    help: 'Process control limits around the previous close average. Three estimated deviations equal 2.66 times the mean absolute change between adjacent closes in that window.',
    calc(t, n) {
      const mean = t.sma('center', t.b(1).close, n)
      const movingRange = t.sma('mr', Math.abs(t.b(1).close - t.b(2).close), n - 1)
      return bands(mean, 2.66 * movingRange)
    },
  },
  {
    id: 'cusum',
    name: 'CUSUM Breakout Prices',
    alias: 'Page change detection',
    ...limits,
    period: 30,
    help: 'Close levels that would trigger a two-sided cumulative shift alarm. Standardizes moves by prior RMS change, allows 0.5 noise units per step, and resets both sums after a 4-unit alarm.',
    calc(t, n) {
      const close = t.b(1).close
      const scale = Math.sqrt(t.sma('power', (close - t.b(2).close) ** 2, n))
      if (!finite(scale + t.b().close)) return NaN
      const up = t.prev('upper', 0),
        down = t.prev('lower', 0)
      const z = scale > 0 ? (t.b().close - close) / scale : 0
      const rising = Math.max(0, up + z - 0.5)
      const falling = Math.max(0, down - z - 0.5)
      const reset = !scale || rising >= 4 || falling >= 4
      t.put('upper', reset ? 0 : rising)
      t.put('lower', reset ? 0 : falling)
      return [close + scale * (4.5 - up), close - scale * (4.5 - down)]
    },
  },
  {
    id: 'holt-interval',
    name: 'Holt Forecast Envelope',
    alias: 'Double exponential smoothing',
    ...channel,
    period: 30,
    min: 10,
    help: 'Projects a local level and trend with weights 0.3 and 0.1. Radius is the 90th percentile of prior absolute one-bar forecast errors over the chosen window.',
    calc(t, n) {
      const prior = t.b(1).close
      if (!finite(prior)) return NaN
      const level = t.prev('level', prior),
        slope = t.prev('slope', 0)
      const forecast = level + slope
      const updated = forecast + 0.3 * (prior - forecast)
      t.put('level', updated)
      const trend = t.put('slope', slope + 0.1 * (updated - level - slope))
      const old = t.prev('errors', [])
      const errors = [...old.slice(1 - n), Math.abs(prior - forecast)]
      t.put('errors', errors)
      if (t.i <= n) return NaN
      return bands(updated + trend, quantile([...errors].sort(ascending), 0.9))
    },
  },
]

const ascending = (a, b) => a - b

// Linear interpolation between order statistics (sample quantile type 7).
function quantile(sorted, p) {
  const x = (sorted.length - 1) * p
  const i = Math.floor(x)
  return sorted[i] + (x - i) * (sorted[Math.ceil(x)] - sorted[i])
}

function sortedCloses(t, n) {
  const values = []
  for (let k = 0; k < n; k++) values.push(t.b(k).close)
  return values.sort(ascending)
}

// For an expectile the relative weights switch at the fitted value. Sweep
// the sorted prices once, stopping at the split containing its weighted mean.
function expectile(values, p) {
  const size = values.length
  const origin = values[0]
  let left = 0,
    right = 0
  for (const x of values) right += x - origin
  for (let i = 0; i < size; i++) {
    const fit = ((1 - p) * left + p * right) / ((1 - p) * i + p * (size - i))
    if (fit <= values[i] - origin) return origin + fit
    left += values[i] - origin
    right -= values[i] - origin
  }
  return values[size - 1]
}

// Closed intervals include isolated touches. Process starts before ends
// at a tied price so a common point can also win.
function overlapZone(t, n) {
  const starts = [],
    ends = []
  for (let k = 0; k < n; k++) {
    const { high, low } = t.b(k)
    starts.push(low)
    ends.push(high)
  }
  starts.sort(ascending)
  ends.sort(ascending)
  let a = 0,
    b = 0,
    best = 0,
    top,
    bottom
  const distance = (x, y) => Math.abs((x + y) / 2 - t.b().close)
  while (a < n) {
    const start = starts[a++]
    while (ends[b] < start) b++
    const end = ends[b]
    if (a - b < best) continue
    if (a - b === best) {
      if (end - start < top - bottom) continue
      if (end - start === top - bottom && distance(start, end) >= distance(bottom, top)) continue
    }
    best = a - b
    top = end
    bottom = start
  }
  return [top, bottom]
}

const distribution = [
  {
    id: 'hampel',
    name: 'Hampel Bands',
    alias: 'MAD Median Absolute Deviation',
    ...channel,
    period: 21,
    min: 3,
    help: 'Median close plus and minus three robust deviations. Each deviation is 1.4826 times the median absolute distance to that median. Isolated spikes have limited influence.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const values = sortedCloses(t, n)
      const center = quantile(values, 0.5)
      const deviations = values.map((x) => Math.abs(x - center)).sort(ascending)
      return bands(center, 3 * 1.4826 * quantile(deviations, 0.5))
    },
  },
  {
    id: 'tukey',
    name: 'Tukey Fences',
    alias: 'Boxplot IQR',
    overlay: true,
    lines: ['Upper fence', 'Q3', 'Q1', 'Lower fence'],
    period: 40,
    min: 4,
    help: 'First and third quartiles of closes, with outlier fences extending 1.5 interquartile ranges beyond each quartile.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const values = sortedCloses(t, n)
      const q1 = quantile(values, 0.25),
        q3 = quantile(values, 0.75)
      const extra = 1.5 * (q3 - q1)
      return [q3 + extra, q3, q1, q1 - extra]
    },
  },
  {
    id: 'quantile',
    name: 'Quantile Price Channel',
    alias: 'Percentile Bands',
    ...channel,
    period: 50,
    min: 5,
    help: 'Median and interpolated 90th and 10th percentiles of recent closes. Shows the middle 80% of the empirical price distribution.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const values = sortedCloses(t, n)
      return [quantile(values, 0.5), quantile(values, 0.9), quantile(values, 0.1)]
    },
  },
  {
    id: 'shorth',
    name: 'Shortest Half Channel',
    alias: 'Shorth Highest Density Interval',
    ...channel,
    period: 30,
    min: 4,
    help: 'Narrowest interval containing at least half the closes. Center is their mean. Tied intervals favor the midpoint closest to the latest close.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const values = sortedCloses(t, n)
      const count = Math.ceil(n / 2)
      let best = Infinity,
        nearest = Infinity,
        start = 0
      for (let i = 0; i <= n - count; i++) {
        const lo = values[i],
          hi = values[i + count - 1]
        const d = Math.abs((hi + lo) / 2 - t.b().close)
        if (hi - lo < best || (hi - lo === best && d < nearest)) {
          best = hi - lo
          nearest = d
          start = i
        }
      }
      let sum = 0
      for (let i = start; i < start + count; i++) sum += values[i]
      return [sum / count, values[start + count - 1], values[start]]
    },
  },
  {
    id: 'expectile',
    name: 'Expectile Bands',
    ...limits,
    period: 30,
    help: 'Asymmetric least-squares levels. The upper weights misses above it nine times as much as misses below. The lower reverses those weights. Large excursions pull the rails outward.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const values = sortedCloses(t, n)
      return [expectile(values, 0.9), expectile(values, 0.1)]
    },
  },
  {
    id: 'coverage',
    name: 'Maximum Range Overlap Zone',
    ...limits,
    period: 20,
    help: 'Prices covered by the most high-low intervals in the window. Ties favor the widest shared interval, then the midpoint nearest the close. A shared point has zero width.',
    calc(t, n) {
      return t.i < n - 1 ? NaN : overlapZone(t, n)
    },
  },
  {
    id: 'geometric',
    name: 'Geometric Price Envelope',
    alias: 'Lognormal Bands',
    ...channel,
    period: 20,
    help: 'Geometric mean of positive closes multiplied and divided by the exponential of twice the log-price deviation. Equal proportional moves have equal log distance.',
    calc(t, n) {
      const price = t.b().close > 0 ? Math.log(t.b().close) : NaN
      const center = t.sma('mean', price, n)
      const width = 2 * t.sd('sigma', price, n)
      return finite(center + width)
        ? [Math.exp(center), Math.exp(center + width), Math.exp(center - width)]
        : NaN
    },
  },
]

// Volatility and path projections. Use prior changes in points unless a
// positive-price log model is explicitly indicated.
function change(t, k) {
  return t.b(k).close - t.b(k + 1).close
}

const projections = [
  {
    id: 'semivariance',
    name: 'Semivariance Price Bands',
    ...channel,
    period: 20,
    help: 'Previous close plus mean change. Each side uses twice the root mean squared deviation on that side of the drift, counting opposite deviations as zero.',
    calc(t, n) {
      const mean = t.sma('mean', change(t, 1), n)
      if (!finite(mean)) return NaN
      let up = 0,
        down = 0
      for (let k = 1; k <= n; k++) {
        const error = change(t, k) - mean
        if (error > 0) up += error * error
        else down += error * error
      }
      return bands(t.b(1).close + mean, 2 * Math.sqrt(up / n), 2 * Math.sqrt(down / n))
    },
  },
  {
    id: 'bipower',
    name: 'Bipower Jump Thresholds',
    alias: 'Realized Bipower Variation',
    ...limits,
    period: 30,
    help: 'Previous close ±3 continuous-move deviations. Estimates variance from adjacent absolute change products times π/2, reducing the effect of a single jump.',
    calc(t, n) {
      const product = Math.abs(change(t, 1) * change(t, 2))
      const size = 3 * Math.sqrt((Math.PI / 2) * t.sma('pair', product, n))
      const close = t.b(1).close
      return finite(size) ? [close + size, close - size] : NaN
    },
  },
  {
    id: 'yang-zhang',
    name: 'Yang–Zhang Price Bands',
    alias: 'YZ OHLC',
    ...channel,
    period: 20,
    help: 'Previous close multiplied and divided by exp(2σ). Yang–Zhang volatility combines open gaps, open-to-close variance and Rogers–Satchell ranges over prior positive bars.',
    calc(t, n) {
      const { high, low, open, close } = t.b(1)
      const gap = open > 0 && t.b(2).close > 0 ? Math.log(open / t.b(2).close) : NaN
      const bar = Math.log(close / open)
      const hi = Math.log(high / open),
        lo = Math.log(low / open)
      const rs = t.sma('rs', hi * (hi - bar) + lo * (lo - bar), n)
      const sample = n / (n - 1)
      const weight = 0.34 / (1.34 + (n + 1) / (n - 1))
      const variance =
        sample * (t.sd('gap', gap, n) ** 2 + weight * t.sd('bar', bar, n) ** 2) + (1 - weight) * rs
      const factor = Math.exp(2 * Math.sqrt(Math.max(0, variance)))
      return close > 0 && finite(factor) ? [close, close * factor, close / factor] : NaN
    },
  },
  {
    id: 'risk-cone',
    name: 'EWMA Price Cone',
    alias: 'RiskMetrics EWMA cone',
    overlay: true,
    lines: ['1 bar high', '1 bar low', '5 bars high', '5 bars low'],
    help: 'One and five-bar log-price ranges at ±1.96 deviations from the previous close. Uses 94% variance persistence and square-root time scaling. Positive prices only.',
    calc(t) {
      const close = t.b(1).close,
        last = t.b(2).close
      if (!(close > 0 && last > 0)) return NaN
      const shock = Math.log(close / last) ** 2
      const variance = t.put('variance', 0.94 * t.prev('variance', shock) + 0.06 * shock)
      const sd = 1.96 * Math.sqrt(variance)
      const one = Math.exp(sd),
        five = Math.exp(sd * Math.sqrt(5))
      return [close * one, close / one, close * five, close / five]
    },
  },
  {
    id: 'filtered-history',
    name: 'Filtered Historical Price Interval',
    alias: 'FHS',
    ...limits,
    period: 60,
    min: 10,
    help: 'Prior 95th and 5th percentiles of point changes scaled by each change’s preceding 14-bar ATR, then converted to prices using the latest completed ATR. Zero ATR gives a zero shock.',
    calc(t, n) {
      const atr = t.rma('atr', t.tr(1), 14)
      const last = t.prev('before')
      t.put('before', atr)
      if (!finite(last + atr)) return NaN
      const shock = last > 0 ? change(t, 1) / last : 0
      const values = [...t.prev('shocks', []).slice(1 - n), shock]
      t.put('shocks', values)
      if (values.length < n) return NaN
      const sorted = [...values].sort(ascending)
      const close = t.b(1).close
      return [close + atr * quantile(sorted, 0.95), close + atr * quantile(sorted, 0.05)]
    },
  },
  {
    id: 'tail-means',
    name: 'Expected Shortfall Price Levels',
    alias: 'Conditional VaR CVaR',
    ...limits,
    period: 60,
    min: 10,
    help: 'Projects the mean of the largest and smallest 10% of prior close changes from the previous close. Tail counts round up. Both tails can point the same way.',
    calc(t, n) {
      if (t.i <= n) return NaN
      const values = []
      for (let k = 1; k <= n; k++) values.push(change(t, k))
      values.sort(ascending)
      const count = Math.ceil(n / 10)
      let up = 0,
        down = 0
      for (let k = 0; k < count; k++) {
        up += values[n - 1 - k]
        down += values[k]
      }
      const close = t.b(1).close
      return [close + up / count, close + down / count]
    },
  },
  {
    id: 'excursions',
    name: 'Five-Bar Excursion Channel',
    alias: 'High Low Path Quantiles',
    ...limits,
    period: 40,
    min: 5,
    help: 'Measures the maximum rise and fall from each starting close over five subsequent bars. Projects the 80th percentile of each from the previous close using only completed overlapping paths.',
    calc(t, n) {
      if (t.i < n + 5) return NaN
      const up = [],
        down = []
      for (let k = 1; k <= n; k++) {
        const start = t.b(k + 5).close
        let peak = start,
          trough = start
        for (let j = k; j < k + 5; j++) {
          const { high, low } = t.b(j)
          peak = Math.max(high, peak)
          trough = Math.min(low, trough)
        }
        up.push(peak - start)
        down.push(start - trough)
      }
      const close = t.b(1).close
      return [
        close + quantile(up.sort(ascending), 0.8),
        close - quantile(down.sort(ascending), 0.8),
      ]
    },
  },
  {
    id: 'draw-ranges',
    name: 'Drawdown and Run-up Targets',
    ...limits,
    period: 20,
    help: 'Applies the largest trough-to-later-peak gain and peak-to-later-trough decline among prior closes to the last close. Respects the order of the extremes.',
    calc(t, n) {
      if (t.i < n) return NaN
      let peak = t.b(n).close,
        trough = peak,
        gain = 0,
        loss = 0
      for (let k = n - 1; k > 0; k--) {
        const close = t.b(k).close
        gain = Math.max(gain, close - trough)
        loss = Math.max(loss, peak - close)
        peak = Math.max(peak, close)
        trough = Math.min(trough, close)
      }
      const close = t.b(1).close
      return [close + gain, close - loss]
    },
  },
  {
    id: 'garch',
    name: 'GARCH Price Corridor',
    alias: 'GARCH(1,1)',
    ...channel,
    period: 60,
    help: 'Prior close ±2 forecast deviations in points. Fixed variance weights are 5% rolling long-run mean square change, 10% last squared change and 85% previous forecast.',
    calc(t, n) {
      const shock = change(t, 1) ** 2
      const base = t.sma('base', shock, n)
      if (!finite(base)) return NaN
      const variance = t.put(
        'variance',
        0.05 * base + 0.1 * shock + 0.85 * t.prev('variance', base),
      )
      return bands(t.b(1).close, 2 * Math.sqrt(variance))
    },
  },
  {
    id: 'gaps',
    name: 'Opening Gap Fill Levels',
    overlay: true,
    lines: ['Open', 'Typical fill', 'Full fill'],
    period: 40,
    help: 'Projects the mean fraction filled on previous same-direction gaps from close to open. Fills use intrabar extremes and cap at 100%. With no matching history the typical fill stays at the open.',
    calc(t, n) {
      if (t.i <= n) return NaN
      const { open } = t.b()
      const close = t.b(1).close
      let sum = 0,
        count = 0
      for (let k = 1; k <= n; k++) {
        const b = t.b(k)
        const gap = b.open - t.b(k + 1).close
        if ((open - close) * gap <= 0) continue
        const reach = gap > 0 ? b.open - b.low : b.high - b.open
        sum += Math.min(1, reach / Math.abs(gap))
        count++
      }
      return [open, count ? open + (close - open) * (sum / count) : open, close]
    },
  },
]

// Structural channels. These preserve price levels across several bars,
// even when the rolling high or low alone would have moved.
const boxes = [
  {
    id: 'two-touch',
    name: 'Two-Touch Channel',
    ...limits,
    period: 20,
    min: 3,
    help: 'Highest price reached or exceeded by at least two highs and lowest price reached or undercut by at least two lows. A single isolated extreme cannot set the edge.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      let firstHigh = -Infinity,
        firstLow = Infinity,
        secondHigh = -Infinity,
        secondLow = Infinity
      for (let k = 0; k < n; k++) {
        const { high, low } = t.b(k)
        secondHigh = Math.max(secondHigh, Math.min(firstHigh, high))
        secondLow = Math.min(secondLow, Math.max(firstLow, low))
        firstHigh = Math.max(firstHigh, high)
        firstLow = Math.min(firstLow, low)
      }
      return [secondHigh, secondLow]
    },
  },
  {
    id: 'narrow-box',
    name: 'Narrow Range Breakout Box',
    alias: 'NR7 measured move',
    overlay: true,
    lines: ['High', 'Low', 'Upper target', 'Lower target'],
    period: 7,
    help: 'Marks the last completed bar whose range was the smallest in its trailing window, including ties. One box height beyond either side gives expansion targets. Holds until the next qualifier.',
    calc(t, n) {
      const { high, low } = t.b(1)
      const span = high - low
      const min = t.lowest('narrow', span, n)
      if (span === min) return t.put('box', [high, low, high + span, low - span])
      return t.prev('box')
    },
  },
  {
    id: 'intersection',
    name: 'Range Intersection Channel',
    ...limits,
    help: 'Common prices shared by all bars since the last loss of overlap. Each bar tightens the zone. A bar wholly above or below restarts it with its own range.',
    calc(t) {
      const { high, low } = t.b()
      const upper = Math.min(high, t.prev('high', high))
      const lower = Math.max(low, t.prev('low', low))
      const reset = upper < lower
      return [t.put('high', reset ? high : upper), t.put('low', reset ? low : lower)]
    },
  },
  {
    id: 'balance',
    name: 'Fixed Range Breakout Ladder',
    alias: 'Range expansion targets',
    overlay: true,
    lines: ['High', 'Low', 'Upper target', 'Lower target'],
    period: 10,
    help: 'Freezes the range of N completed bars until a close outside starts a new N-bar balance. Targets extend half a box on either side. During formation the old levels remain visible.',
    calc(t, n) {
      const [high, low] = priorRange(t, n)
      if (!finite(high + low)) return NaN
      const building = t.prev('building', n)
      const width = high - low
      const box = building === n ? [high, low, high + width / 2, low - width / 2] : t.prev('box')
      t.put('box', box)
      const broken = t.b().close > box[0] || t.b().close < box[1]
      t.put('building', building > 0 && building < n ? building + 1 : broken ? 1 : 0)
      return box
    },
  },
]

const breakoutMeasures = [
  {
    id: 'excess',
    name: 'Channel Breakout Distance',
    alias: 'ATR penetration',
    period: 20,
    histogram: true,
    levels: [-1, 0, 1],
    help: 'Signed close beyond the prior channel in units of its Wilder ATR. Inside closes read zero. One unit means a full ATR past the broken edge. A zero ATR reads zero.',
    calc(t, n) {
      const [high, low] = priorRange(t, n)
      const atr = t.rma('atr', t.tr(1), n)
      const { close } = t.b()
      return atr === 0 ? 0 : (Math.max(0, close - high) - Math.max(0, low - close)) / atr
    },
  },
  {
    id: 'frequency',
    name: 'Channel Breakout Frequency',
    period: 20,
    lines: ['Up %', 'Down %'],
    help: 'Share of the last N bars closing above or below the extremes of their own preceding N bars. Consecutive record closes count separately.',
    calc(t, n) {
      const sign = breakout(t, n)
      const up = t.sum('up', Math.max(sign, 0), n),
        down = t.sum('down', Math.max(-sign, 0), n)
      return finite(up + down) ? [(100 * up) / n, (100 * down) / n] : NaN
    },
  },
  {
    id: 'rejection',
    name: 'Channel Rejection Depth',
    period: 20,
    lines: ['Upper', 'Lower'],
    help: 'Price points probed past each prior channel edge and given back by the close. A two-sided rejection can register on both lines. Gaps entirely outside count only the retraced portion.',
    calc(t, n) {
      const [top, bottom] = priorRange(t, n)
      const { high, low, close } = t.b()
      if (!finite(top + bottom)) return NaN
      return [Math.max(0, high - Math.max(close, top)), Math.max(0, Math.min(close, bottom) - low)]
    },
  },
  {
    id: 'hold',
    name: 'Breakout Holding Time',
    period: 20,
    histogram: true,
    levels: [0],
    help: 'Counts consecutive closes beyond the first broken channel edge. A return to that edge ends the run. Fresh records on the same side do not reset it. Downward runs are negative.',
    calc(t, n) {
      const [high, low] = priorRange(t, n)
      if (!finite(high + low)) return NaN
      const close = t.b().close
      const old = t.prev('run', 0),
        edge = t.prev('edge')
      const held = (close - edge) * old > 0
      const side = close > high ? 1 : close < low ? -1 : 0
      if (!held && side) t.put('edge', side > 0 ? high : low)
      return t.put('run', held ? old + Math.sign(old) : side)
    },
  },
  {
    id: 'excursion-path',
    name: 'Breakout Excursions',
    alias: 'Channel MFE MAE',
    period: 20,
    lines: ['Favorable', 'Adverse'],
    levels: [0],
    help: 'Best and worst moves in points after a channel breakout close, signed relative to its direction. Tracks the next ten bars without overlapping samples. The breakout bar’s wicks are excluded.',
    calc(t, n) {
      const side = breakout(t, n)
      if (!finite(side)) return NaN
      const { close, high, low } = t.b()
      const prev = t.prev('trade', null)
      if (prev && t.i - prev.start <= 10) {
        const a = prev.side * (high - prev.price),
          b = prev.side * (low - prev.price)
        const best = Math.max(prev.best, a, b),
          worst = Math.min(prev.worst, a, b)
        t.put('trade', { ...prev, best, worst })
        return [best, worst]
      }
      if (side) t.put('trade', { side, start: t.i, price: close, best: 0, worst: 0 })
      return [0, 0]
    },
  },
  {
    id: 'payoff',
    name: 'Five-Bar Breakout Payoff',
    period: 20,
    lines: ['Mean gain', 'Mean loss', 'Net mean'],
    levels: [0],
    help: 'Directional point changes five bars after the last 20 resolved channel breaks. Gains and losses use all resolved breaks as denominator. Overlaps count. Before the first result all lines read zero.',
    calc(t, n) {
      const signal = breakout(t, n)
      const side = t.lag('side', signal, 5)
      if (!finite(side)) return NaN
      const old = t.prev('outcomes', [])
      const sample = side
        ? t.put('outcomes', [...old.slice(-19), side * (t.b().close - t.b(5).close)])
        : old
      let up = 0,
        down = 0
      for (const x of sample) {
        up += Math.max(x, 0)
        down += Math.min(x, 0)
      }
      const count = sample.length || 1
      return [up / count, down / count, (up + down) / count]
    },
  },
  {
    id: 'clearance',
    name: 'Breakout Lookback Cleared',
    period: 60,
    histogram: true,
    levels: [0],
    help: 'Largest number of consecutive prior bars whose highs were all cleared by the close, or negative count for lows. A tie stops the count. Capped at the chosen length.',
    calc(t, n) {
      if (t.i < n) return NaN
      const close = t.b().close
      const side = close > t.b(1).high ? 1 : close < t.b(1).low ? -1 : 0
      if (!side) return 0
      let count = 1
      while (count < n) {
        const b = t.b(count + 1)
        if (side > 0 ? close <= b.high : close >= b.low) break
        count++
      }
      return side * count
    },
  },
  {
    id: 'consensus',
    name: 'Channel Breakout Consensus',
    alias: 'Donchian trend ribbon',
    period: 10,
    max: 125,
    levels: [-100, 0, 100],
    help: 'Each of four lookbacks at 1, 2, 4 and 8 times the selected length retains its last closing breakout direction. The average vote ranges from −100 to +100. Unbroken windows vote zero.',
    calc(t, n) {
      let sum = 0
      const close = t.b().close
      for (const factor of [1, 2, 4, 8]) {
        const high = t.highest('high' + factor, t.b(1).high, n * factor)
        const low = t.lowest('low' + factor, t.b(1).low, n * factor)
        const key = 'side' + factor
        sum += t.put(key, close > high ? 1 : close < low ? -1 : t.prev(key, 0))
      }
      return t.i < 8 * n ? NaN : 25 * sum
    },
  },
]

const structure = [
  {
    id: 'migration',
    name: 'Channel Range Migration',
    period: 20,
    lines: ['New above %', 'Shared %', 'New below %'],
    help: 'Splits the current N-bar span into percentages above, inside and below the preceding non-overlapping N-bar range. A flat window counts as a single point.',
    calc(t, n) {
      const high = t.highest('high', t.b().high, n),
        low = t.lowest('low', t.b().low, n)
      const prevHigh = t.lag('oldHigh', high, n),
        prevLow = t.lag('oldLow', low, n)
      if (!finite(high + low + prevHigh + prevLow)) return NaN
      const span = high - low
      const above = span
        ? (100 * Math.max(0, high - Math.max(low, prevHigh))) / span
        : high > prevHigh
          ? 100
          : 0
      const below = span
        ? (100 * Math.max(0, Math.min(high, prevLow) - low)) / span
        : low < prevLow
          ? 100
          : 0
      return [above, Math.max(0, 100 - above - below), below]
    },
  },
  {
    id: 'occupancy',
    name: 'Channel Edge Occupancy',
    period: 20,
    lines: ['Top quarter %', 'Bottom quarter %'],
    levels: [25, 50],
    help: 'Percentages of recent closes in the top and bottom quarters of the same high-low channel. Distinguishes sustained pressure from an isolated extreme. Flat ranges read zero.',
    calc(t, n) {
      const high = t.highest('high', t.b().high, n),
        low = t.lowest('low', t.b().low, n)
      if (!finite(high + low)) return NaN
      if (high === low) return [0, 0]
      const quarter = (high - low) / 4
      let up = 0,
        down = 0
      for (let k = 0; k < n; k++) {
        const { close } = t.b(k)
        if (close >= high - quarter) up++
        if (close <= low + quarter) down++
      }
      return [(100 * up) / n, (100 * down) / n]
    },
  },
  {
    id: 'rotations',
    name: 'Channel Rotation Count',
    period: 30,
    help: 'Counts completed trips between the bottom and top quarters of the current high-low range, using closes in time order. Repeated visits to the same edge count only once.',
    calc(t, n) {
      const high = t.highest('high', t.b().high, n),
        low = t.lowest('low', t.b().low, n)
      if (!finite(high + low)) return NaN
      const quarter = (high - low) / 4
      let edge = 0,
        trips = 0
      for (let k = n - 1; k >= 0; k--) {
        const { close } = t.b(k)
        const side = close >= high - quarter ? 1 : close <= low + quarter ? -1 : 0
        if (!side) continue
        if (edge === -side) trips++
        edge = side
      }
      return trips
    },
  },
  {
    id: 'expiry',
    name: 'Channel Expiry Exposure',
    period: 20,
    min: 3,
    lines: ['High at risk %', 'Low at risk %'],
    help: 'Share of the channel width that would disappear from each edge when the oldest bar leaves, before any new extremes. Distinguishes an expiring spike from a range supported by recent bars.',
    calc(t, n) {
      const high = t.highest('high', t.b().high, n - 1),
        low = t.lowest('low', t.b().low, n - 1)
      const oldest = t.b(n - 1)
      const top = Math.max(oldest.high, high),
        bottom = Math.min(oldest.low, low)
      const span = top - bottom
      if (!finite(span)) return NaN
      return span ? [(100 * (top - high)) / span, (100 * (low - bottom)) / span] : [0, 0]
    },
  },
  {
    id: 'false-break',
    name: 'Aged Extreme Reclaim',
    alias: 'Turtle Soup setup',
    period: 20,
    min: 5,
    histogram: true,
    levels: [0],
    help: 'A Turtle Soup style setup. A breach of a low last set at least four bars ago followed by a close back inside scores +1. A rejected high scores −1. Two-sided signals cancel.',
    calc(t, n) {
      const [high, low] = priorRange(t, n)
      if (!finite(high + low)) return NaN
      const { high: peak, low: trough, close } = t.b()
      if (close <= low || close >= high) return 0
      let bull = trough < low,
        bear = peak > high
      for (let k = 1; k <= 3; k++) {
        if (t.b(k).low === low) bull = false
        if (t.b(k).high === high) bear = false
      }
      return Number(bull) - Number(bear)
    },
  },
  {
    id: 'retests',
    name: 'Channel Retest Depth',
    period: 20,
    levels: [0, 50, 100],
    help: 'Deepest penetration back into a broken range over the ten bars following the latest closing breakout. Zero means no return, 100 a test of the far edge. A fresh break resets it.',
    calc(t, n) {
      const [high, low] = priorRange(t, n)
      if (!finite(high + low)) return NaN
      const b = t.b()
      const prev = t.prev('test', null)
      if (b.close > high || b.close < low) {
        t.put('test', { high, low, up: b.close > high, depth: 0, start: t.i })
        return 0
      }
      if (!prev || t.i - prev.start > 10 || prev.high === prev.low) return 0
      const distance = prev.up ? prev.high - b.low : b.high - prev.low
      const depth = Math.max(prev.depth, Math.min(100, (100 * distance) / (prev.high - prev.low)))
      t.put('test', { ...prev, depth })
      return depth
    },
  },
]

export default [
  ...classic,
  ...opening,
  ...levels,
  ...adaptive,
  ...distribution,
  ...projections,
  ...boxes,
  ...breakoutMeasures,
  ...structure,
]
