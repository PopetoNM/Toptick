// All volume below belongs to whole chart bars. Price signs, close location and
// candle patterns are proxies. No study assumes access to individual trades.
const finite = Number.isFinite
const span = (b) => b.high - b.low
const mid = (b) => (b.high + b.low) / 2
const typical = (b) => (b.high + b.low + b.close) / 3
const turnover = (b) => Math.abs(typical(b)) * b.volume
const change = (t) => t.b().close - t.b(1).close
const divide = (x, y) => (finite(y) && y !== 0 ? x / y : NaN)
const pct = (x, y) => 100 * divide(x, y)
const relativeChange = (t) => divide(change(t), Math.abs(t.b(1).close))
const clv = (c, h, l) => (h === l ? 0 : (2 * c - h - l) / (h - l))
const fraction = (n, k) => Math.max(1, Math.round(n * k))
const priorVolume = (t, n) => t.sma('prior-volume', t.b(1).volume, n)
const priorRange = (t, n) => t.sma('prior-range', span(t.b(1)), n)
const logReturn = (a, b) => (a > 0 && b > 0 ? Math.log(a / b) : NaN)

function weighted(t, key, x, n, exponential = false) {
  const v = t.b().volume
  const total = exponential ? t.ema(key + '-v', v, n) : t.sum(key + '-v', v, n)
  const amount = exponential ? t.ema(key + '-x', x * v, n) : t.sum(key + '-x', x * v, n)
  return divide(amount, total)
}

function flowForce(t) {
  const b = t.b(),
    p = t.b(1)
  const last = t.prev('direction', 0)
  const sign = t.put('direction', Math.sign(typical(b) - typical(p)) || last)
  const previousRange = sign === last ? t.prev('range', 0) : span(p)
  const base = finite(previousRange) ? previousRange : 0
  const total = t.put('range', base + span(b))
  return total > 0 ? 200 * b.volume * sign * (1 - span(b) / total) : 0
}

const oscillators = [
  {
    id: 'chaikin-oscillator',
    name: 'Chaikin Oscillator',
    alias: 'ADOSC',
    help: 'Fast minus slow EMA of the accumulation/distribution line. Close location estimates pressure. Fast length is 30% of the selected slow length (3 and 10 by default).',
    period: 10,
    levels: [0],
    calc(t, n) {
      const { high, low, close, volume } = t.b()
      const previous = t.prev('ad')
      const ad = t.put('ad', (finite(previous) ? previous : 0) + volume * clv(close, high, low))
      return t.ema('fast', ad, fraction(n, 0.3)) - t.ema('slow', ad, n)
    },
  },
  {
    id: 'klinger',
    name: 'Klinger Volume Oscillator',
    alias: 'KVO',
    help: 'Estimated volume force uses typical-price direction and range accumulated through the trend. Ties hold direction. Fast and slow EMAs default to 34 and 55, scaled with slow length. Signal is a 13-bar EMA.',
    period: 55,
    lines: ['KVO', 'Signal'],
    levels: [0],
    calc(t, n) {
      const force = flowForce(t)
      const kvo = t.ema('fast', force, fraction(n, 34 / 55)) - t.ema('slow', force, n)
      return [kvo, t.ema('signal', kvo, 13)]
    },
  },
  {
    id: 'ease',
    name: 'Ease of Movement',
    alias: 'EMV EOM',
    help: 'Arms’ midpoint change times high–low range per million volume units, averaged over the window. Large moves on light volume stand out. Excludes zero-volume bars from the average.',
    period: 14,
    levels: [0],
    calc(t, n) {
      const b = t.b()
      const raw = b.volume === 0 ? 0 : divide(1e6 * (mid(b) - mid(t.b(1))) * span(b), b.volume)
      const sum = t.sum('ease', raw, n)
      const count = t.sum('active', Number(b.volume > 0), n)
      return t.i >= n ? divide(sum, count) : NaN
    },
  },
  {
    id: 'vfi',
    name: 'Volume Flow Indicator',
    alias: 'VFI',
    help: 'Katsanos-style flow estimate. Ignore typical-price changes within 0.2 times price times 30-bar log volatility. Cap volume at 2.5 times the prior mean, divide the signed sum by that mean and compare with a 5-bar EMA.',
    period: 130,
    lines: ['VFI', 'Signal'],
    levels: [0],
    calc(t, n) {
      const b = t.b()
      const x = typical(b),
        y = typical(t.b(1))
      const threshold = 0.2 * Math.abs(b.close) * t.sd('volatility', logReturn(x, y), 30)
      const mean = priorVolume(t, n)
      const sign = !finite(threshold) ? NaN : Math.abs(x - y) > threshold ? Math.sign(x - y) : 0
      const flow = sign * Math.min(b.volume, 2.5 * mean)
      const vfi = divide(t.sum('flow', flow, n), mean)
      const signal = t.ema('signal', vfi, 5)
      return finite(vfi) ? [vfi, signal] : NaN
    },
  },
  {
    id: 'fve',
    name: 'Finite Volume Elements',
    alias: 'FVE',
    help: 'Estimate signed participation from close minus midpoint plus the change in typical price. Ignore moves within 0.3% of the close. Signed volume is shown as a percent of window volume.',
    period: 22,
    levels: [0],
    calc(t, n) {
      const b = t.b()
      const move = b.close - mid(b) + typical(b) - typical(t.b(1))
      const sign = !finite(move)
        ? NaN
        : Math.abs(move) > 0.003 * Math.abs(b.close)
          ? Math.sign(move)
          : 0
      return pct(t.sum('net', sign * b.volume, n), t.sum('total', b.volume, n))
    },
  },
  {
    id: 'twiggs',
    name: 'Twiggs Money Flow',
    alias: 'TMF',
    help: 'Estimates pressure from the close within the range extended to the prior close. Wilder-smoothed pressure volume divided by Wilder-smoothed volume. Flat ranges add zero pressure.',
    period: 21,
    levels: [0],
    calc(t, n) {
      const { high, low, close, volume } = t.b()
      const p = t.b(1).close
      const position = clv(close, Math.max(high, p), Math.min(low, p))
      return divide(
        t.rma('weighted', volume * position, n),
        t.rma('weight', finite(position) ? volume : NaN, n),
      )
    },
  },
  {
    id: 'wvad',
    name: 'Williams Variable Accumulation Distribution',
    alias: 'WVAD',
    help: 'Rolling sum of volume times signed candle body divided by range. Estimates directional pressure within bars. Flat candles add zero.',
    period: 24,
    levels: [0],
    calc(t, n) {
      const b = t.b()
      return t.sum('flow', span(b) === 0 ? 0 : (b.volume * (b.close - b.open)) / span(b), n)
    },
  },
  {
    id: 'vzo',
    name: 'Volume Zone Oscillator',
    alias: 'VZO',
    help: 'EMA of estimated directional volume divided by volume EMA in percent. Higher closes count positive, lower closes negative and unchanged closes neutral.',
    period: 14,
    levels: [-40, 0, 40],
    calc(t, n) {
      const v = t.b().volume
      return pct(t.ema('directional', Math.sign(change(t)) * v, n), t.ema('all', t.i ? v : NaN, n))
    },
  },
  {
    id: 'volume-ratio',
    name: 'Volume Ratio',
    alias: 'VR',
    help: 'Up-close volume as a percentage of down-close volume. Unchanged closes split equally. 100 means balanced participation. Blank with no denominator.',
    period: 26,
    levels: [100],
    calc(t, n) {
      const v = t.b().volume
      const rising = (1 + Math.sign(change(t))) / 2
      return pct(t.sum('up', v * rising, n), t.sum('down', v * (1 - rising), n))
    },
  },
  {
    id: 'volume-oscillator',
    name: 'Absolute Volume Oscillator',
    alias: 'AVO',
    help: 'Short minus long simple average volume in chart volume units. The short window is half the selected length. Positive values indicate expanding activity.',
    period: 20,
    levels: [0],
    histogram: true,
    calc(t, n) {
      const v = t.b().volume
      return t.sma('short', v, fraction(n, 0.5)) - t.sma('long', v, n)
    },
  },
  {
    id: 'vw-rsi',
    name: 'Volume Weighted RSI',
    alias: 'VWRSI',
    help: 'Wilder-smoothed gains as a share of all absolute close movement, weighting each move by its volume. A motionless window has no ratio.',
    period: 14,
    levels: [30, 70],
    calc(t, n) {
      const move = change(t) * t.b().volume
      return pct(t.rma('gains', Math.max(0, move), n), t.rma('movement', Math.abs(move), n))
    },
  },
  {
    id: 'vw-macd',
    name: 'Volume Weighted MACD',
    alias: 'VWMACD',
    help: 'Spread between two exponential volume-weighted closes. Each divides smoothed close × volume by smoothed volume. Lengths scale as 12 and 26 with a fixed 9-bar signal EMA.',
    period: 26,
    lines: ['VW MACD', 'Signal'],
    levels: [0],
    calc(t, n) {
      const c = t.b().close
      const value =
        weighted(t, 'fast', c, fraction(n, 12 / 26), true) - weighted(t, 'slow', c, n, true)
      const signal = t.ema('signal', value, 9)
      return finite(value) ? [value, signal] : NaN
    },
  },
  {
    id: 'vpci',
    name: 'Volume Price Confirmation Indicator',
    alias: 'VPCI',
    help: 'Dormeier’s long VWMA minus SMA, scaled by the short VWMA/SMA ratio and short-to-long average volume. Short length is a quarter of the long length. Signal uses an 8-bar VWMA.',
    period: 20,
    lines: ['VPCI', 'Signal'],
    levels: [0],
    calc(t, n) {
      const { close, volume } = t.b()
      const short = fraction(n, 0.25)
      const confirmation = weighted(t, 'long', close, n) - t.sma('baseline', close, n)
      const ratio = divide(weighted(t, 'short', close, short), t.sma('recent', close, short))
      const multiplier = divide(t.sma('v-short', volume, short), t.sma('v-long', volume, n))
      const value = confirmation * ratio * multiplier
      const signal = weighted(t, 'signal', value, 8)
      return finite(signal) ? [value, signal] : NaN
    },
  },
  {
    id: 'evwma',
    name: 'Elastic Volume Weighted MA',
    alias: 'EVWMA',
    help: 'Moves toward each close by the fraction of rolling volume traded on that bar. Starts at the first positive-volume window’s weighted close. Blank while the entire window is inactive.',
    period: 20,
    overlay: true,
    calc(t, n) {
      const { close, volume } = t.b()
      const sum = t.sum('volume', volume, n)
      const seed = divide(t.sum('amount', close * volume, n), sum)
      const last = t.prev('average')
      const next = finite(last) ? last + divide(volume, sum) * (close - last) : seed
      return t.put('average', next)
    },
  },
  {
    id: 'arms-vama',
    name: 'Arms Volume Adjusted MA',
    alias: 'VAMA',
    help: 'Averages closes over a volume budget of 0.67 times the last N bars’ total volume. Works backward, using only the required part of the oldest bar. Faster during bursts.',
    period: 20,
    overlay: true,
    calc(t, n) {
      const budget = 0.67 * t.sum('volume', t.b().volume, n)
      if (!(budget > 0)) return NaN
      let left = budget,
        value = 0
      for (let j = 0; j < n && left > 0; j++) {
        const b = t.b(j)
        const weight = Math.min(left, b.volume)
        value += b.close * weight
        left -= weight
      }
      return value / budget
    },
  },
  {
    id: 'facilitation',
    name: 'Market Facilitation Index',
    alias: 'BW MFI',
    help: 'Bill Williams’ high–low range per million units of bar volume. Higher values indicate greater range for the same activity. Blank on zero volume.',
    calc(t) {
      return divide(1e6 * span(t.b()), t.b().volume)
    },
  },
  {
    id: 'pvr',
    name: 'Price Volume Rank',
    alias: 'PVR',
    help: '1 means price and volume rise, 2 price rises on lighter volume, 3 both fall and 4 price falls on heavier volume. Ties read zero.',
    calc(t) {
      const d = change(t),
        v = t.b().volume - t.b(1).volume
      if (!finite(d + v)) return NaN
      if (!d || !v) return 0
      return d > 0 ? (v > 0 ? 1 : 2) : v < 0 ? 3 : 4
    },
  },
  {
    id: 'wave',
    name: 'Weis Wave Volume Estimate',
    help: 'Signed volume accumulated during a close-to-close wave. N consecutive opposite closes confirm a turn. A new wave starts on confirmation and earlier bars stay put. Flat closes interrupt a reversal.',
    period: 3,
    levels: [0],
    histogram: true,
    calc(t, n) {
      const sign = Math.sign(change(t)) || 0
      const run = t.prev('run', 0)
      const streak = t.put('run', sign === Math.sign(run) ? run + sign : sign)
      const old = t.prev('wave', 0)
      const dir = t.put('wave', old && Math.abs(streak) < n ? old : sign)
      const previous = t.prev('sum')
      return t.put('sum', (old === dir && finite(previous) ? previous : 0) + dir * t.b().volume)
    },
  },
]

// Center paired samples online. This avoids subtracting two large raw moments
// on high-price, low-volatility instruments. Index j runs from newest to oldest.
function pairs(t, n, x, y, include) {
  if (t.i + 1 < n) return null
  let count = 0,
    mx = 0,
    my = 0,
    xx = 0,
    xy = 0,
    yy = 0
  for (let j = 0; j < n; j++) {
    if (include && !include(t.b(j))) continue
    const a = x(t, j),
      b = y(t, j)
    if (!finite(a) || !finite(b)) return null
    const dx = a - mx,
      dy = b - my
    count++
    mx += dx / count
    my += dy / count
    xx += dx * (a - mx)
    xy += dx * (b - my)
    yy += dy * (b - my)
  }
  return count >= 2 ? { mx, my, xx, xy, yy } : null
}

function correlation(t, n, x, y) {
  const sums = pairs(t, n, x, y)
  if (!sums || !(sums.xx > 0 && sums.yy > 0)) return NaN
  return Math.min(1, Math.max(-1, sums.xy / Math.sqrt(sums.xx * sums.yy)))
}

const volumeAt = (t, j) => t.b(j).volume
const pointsAt = (t, j) => t.b(j).close - t.b(j + 1).close
const returnAt = (t, j) => divide(pointsAt(t, j), Math.abs(t.b(j + 1).close))
const magnitudeAt = (t, j) => Math.abs(returnAt(t, j))
const logVolumeAt = (t, j) => Math.log1p(t.b(j).volume)

// Regress this return on lagged return and estimated signed turnover with
// an intercept. Partial out the lagged return before fitting the flow term.
function reversalSlope(t, n) {
  if (t.i < n + 1) return NaN
  let mx = 0,
    my = 0,
    mz = 0,
    xx = 0,
    xy = 0,
    xz = 0,
    yz = 0,
    zz = 0
  for (let j = 0; j < n; j++) {
    const x = returnAt(t, j + 1)
    const y = returnAt(t, j)
    const z = (Math.sign(x) * turnover(t.b(j + 1))) / 1e6
    const dx = x - mx,
      dy = y - my,
      dz = z - mz
    mx += dx / (j + 1)
    my += dy / (j + 1)
    mz += dz / (j + 1)
    xx += dx * (x - mx)
    xy += dx * (y - my)
    xz += dx * (z - mz)
    yz += dy * (z - mz)
    zz += dz * (z - mz)
  }
  if (!(xx > 0)) return NaN
  const residual = zz - (xz * xz) / xx
  return residual > 1e-12 * zz ? (1e4 * (yz - (xz * xy) / xx)) / residual : NaN
}

// Approximate 2*Phi(z)-1 with the normal tail polynomial (A&S 26.2.17).
function normalBalance(z) {
  if (z === 0) return 0
  const u = 1 / (1 + 0.2316419 * Math.abs(z))
  const series =
    u * (0.31938153 + u * (-0.356563782 + u * (1.781477937 + u * (-1.821255978 + 1.330274429 * u))))
  return Math.sign(z) * (1 - (2 * series * Math.exp(-0.5 * z * z)) / Math.sqrt(2 * Math.PI))
}

const liquidity = [
  {
    id: 'turnover',
    name: 'Estimated Traded Value',
    help: 'Absolute typical price times bar volume. A turnover estimate in price × volume units. Excludes contract multipliers, currency conversion and trade-level pricing.',
    calc(t) {
      return turnover(t.b())
    },
  },
  {
    id: 'amihud',
    name: 'Amihud Illiquidity Estimate',
    alias: 'ILLIQ',
    help: 'Average absolute return in basis points per million units of typical-price turnover. Higher readings suggest more price movement per unit of activity. Omits zero-turnover bars and contract multipliers.',
    period: 20,
    calc(t, n) {
      const amount = turnover(t.b())
      const move = Math.abs(relativeChange(t))
      const valid = amount > 0 && finite(move)
      const sum = t.sum('ratios', valid ? (1e10 * move) / amount : 0, n)
      const count = t.sum('included', Number(valid), n)
      return t.i >= n ? divide(sum, count) : NaN
    },
  },
  {
    id: 'amivest',
    name: 'Amivest Liquidity Ratio',
    help: 'Total bar volume per percentage point of absolute close movement across the window. Higher means more activity for the same price travel. Blank if prices never move.',
    period: 20,
    calc(t, n) {
      return divide(
        t.sum('units', t.b().volume, n),
        t.sum('travel', 100 * Math.abs(relativeChange(t)), n),
      )
    },
  },
  {
    id: 'kyle',
    name: 'Kyle Lambda Estimate',
    help: 'Regression slope of close-to-close point change on volume signed by candle body, with an intercept. Reports points per 1,000 volume units. Candle direction only estimates trade direction.',
    period: 30,
    levels: [0],
    calc(t, n) {
      const s = pairs(
        t,
        n,
        (t, j) => {
          const b = t.b(j)
          return b.volume * Math.sign(b.close - b.open)
        },
        pointsAt,
      )
      return s ? 1000 * divide(s.xy, s.xx) : NaN
    },
  },
  {
    id: 'reversal-impact',
    name: 'Pástor–Stambaugh Reversal Estimate',
    help: 'Next-bar return sensitivity to prior signed turnover, controlling for prior return. Negative suggests reversal. Uses raw returns, close signs and typical-price turnover without multipliers. Units are basis points per million.',
    period: 60,
    min: 5,
    levels: [0],
    calc: reversalSlope,
  },
  {
    id: 'roll-impact',
    name: 'Roll Impact Estimate',
    help: 'Twice the square root of negative lag-one covariance of point changes, per million units of mean typical-price turnover. Estimates friction without a contract multiplier. Blank for nonnegative covariance.',
    period: 30,
    calc(t, n) {
      const s = pairs(t, n, pointsAt, (t, j) => pointsAt(t, j + 1))
      const mean = t.sma('turnover', turnover(t.b()), n)
      return s?.xy < 0 ? divide(2e6 * Math.sqrt(-s.xy / n), mean) : NaN
    },
  },
  {
    id: 'bulk-classification',
    name: 'Bulk Volume Classification Estimate',
    alias: 'BVC',
    help: 'Maps close changes divided by their rolling standard deviation through a normal distribution. Net and absolute estimated imbalances are percentages of window volume. Uses whole bars and counts flat windows as neutral.',
    period: 20,
    lines: ['Net %', 'Absolute %'],
    levels: [0],
    calc(t, n) {
      const d = change(t),
        v = t.b().volume
      const sd = t.sd('move', d, n)
      const estimated = v * (sd === 0 ? 0 : normalBalance(d / sd))
      const signed = t.sum('signed', estimated, n)
      const unsigned = t.sum('unsigned', Math.abs(estimated), n)
      const total = t.sum('total', v, n)
      return total > 0 && finite(signed) ? [pct(signed, total), pct(unsigned, total)] : NaN
    },
  },
  {
    id: 'vw-volatility',
    name: 'Volume Weighted Realized Volatility',
    help: 'Root mean square of bar log returns in basis points, weighted by bar volume. Emphasizes price shocks on busy bars. No annualization.',
    period: 20,
    calc(t, n) {
      const r = logReturn(t.b().close, t.b(1).close)
      return 1e4 * Math.sqrt(weighted(t, 'risk', r * r, n))
    },
  },
  {
    id: 'volume-return-premium',
    name: 'Volume Return Premium',
    help: 'Volume-weighted minus equal-weight mean bar return in basis points. Positive means the more active bars outperformed the average bar.',
    period: 20,
    levels: [0],
    calc(t, n) {
      const r = relativeChange(t)
      return 1e4 * (weighted(t, 'return', r, n) - t.sma('equal', r, n))
    },
  },
  {
    id: 'volume-volatility',
    name: 'Volume and Volatility Correlation',
    help: 'Pearson correlation of log(1 + volume) with absolute bar returns. Positive readings associate higher activity with larger percentage moves.',
    period: 30,
    min: 3,
    levels: [0],
    calc(t, n) {
      return correlation(t, n, logVolumeAt, magnitudeAt)
    },
  },
  {
    id: 'volume-lead-lag',
    name: 'Volume Lead and Lag',
    help: 'Compares whether log(1 + volume) correlates with the following absolute return or follows the preceding absolute return. Each pair ends at or before the current bar.',
    period: 30,
    min: 3,
    lines: ['Volume leads', 'Volume lags'],
    levels: [0],
    calc(t, n) {
      const lead = correlation(t, n, (t, j) => logVolumeAt(t, j + 1), magnitudeAt)
      const lag = correlation(t, n, logVolumeAt, (t, j) => magnitudeAt(t, j + 1))
      return finite(lead) && finite(lag) ? [lead, lag] : NaN
    },
  },
  {
    id: 'unchanged',
    name: 'Unchanged Close Participation',
    help: 'Percent of volume traded on unchanged closes alongside their share of active bars. A larger volume share suggests unusually heavy activity without net progress.',
    period: 20,
    lines: ['Volume %', 'Active bars %'],
    calc(t, n) {
      const v = t.b().volume
      const flat = change(t) === 0 && v > 0
      const share = pct(t.sum('stalled', flat ? v : 0, n), t.sum('total', v, n))
      const frequency = pct(t.sum('count', Number(flat), n), t.sum('active', Number(v > 0), n))
      return t.i >= n && finite(share) ? [share, frequency] : NaN
    },
  },
  {
    id: 'volatility-share',
    name: 'High Volume Variance Share',
    help: 'Share of squared close returns attributable to above-average volume bars, compared with their share of volume. Uses the same window for the volume threshold and both percentages.',
    period: 30,
    lines: ['Squared return %', 'Volume %'],
    calc(t, n) {
      const avg = t.sma('mean', t.b().volume, n)
      if (!(avg > 0) || t.i < n) return NaN
      let variance = 0,
        active = 0,
        volume = 0
      for (let j = 0; j < n; j++) {
        const v = t.b(j).volume,
          r2 = returnAt(t, j) ** 2
        variance += r2
        if (v > avg) {
          active += r2
          volume += v
        }
      }
      return variance > 0 ? [pct(active, variance), pct(volume, n * avg)] : NaN
    },
  },
]

// Pattern scores describe observable candle conditions. Use previously closed
// bars for the benchmarks so the bar under test cannot move its own threshold.
function effort(t, n) {
  const b = t.b()
  const activity = divide(b.volume, priorVolume(t, n))
  const spread = divide(span(b), priorRange(t, n))
  return { activity, spread, location: clv(b.close, b.high, b.low) }
}

function extremes(t, n) {
  return [t.highest('ceiling', t.b(1).high, n), t.lowest('floor', t.b(1).low, n)]
}

const patterns = [
  {
    id: 'effort-result',
    name: 'VSA Effort vs Result',
    help: 'Compares volume and absolute close movement as multiples of their respective prior means. Heavy effort with little progress can flag a contested move.',
    period: 20,
    lines: ['Effort', 'Result'],
    levels: [1],
    calc(t, n) {
      const effort = divide(t.b().volume, priorVolume(t, n))
      const result = divide(Math.abs(change(t)), t.sma('prior-move', Math.abs(pointsAt(t, 1)), n))
      return finite(effort) && finite(result) ? [effort, result] : NaN
    },
  },
  {
    id: 'no-demand-supply',
    name: 'VSA No Demand or Supply',
    help: 'Pattern estimate on a below-average range with volume lighter than both preceding bars. An up close off the high suggests no demand (−1). A down close off the low suggests no supply (+1).',
    period: 20,
    histogram: true,
    levels: [0],
    calc(t, n) {
      const b = t.b()
      const avg = priorRange(t, n)
      if (!finite(avg)) return NaN
      if (!(b.volume > 0 && b.volume < Math.min(t.b(1).volume, t.b(2).volume) && span(b) < avg))
        return 0
      if (change(t) > 0 && b.close < b.high) return -1
      return change(t) < 0 && b.close > b.low ? 1 : 0
    },
  },
  {
    id: 'churn',
    name: 'VSA High Volume Churn',
    help: 'Estimates congestion when volume per range point exceeds all prior N bars and volume exceeds its prior mean. Score is the multiple of prior average volume. Flat bars are excluded.',
    period: 20,
    levels: [1],
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const density = span(p) > 0 ? p.volume / span(p) : 0
      const peak = t.highest('density', density, n)
      const avg = priorVolume(t, n)
      if (!(avg > 0)) return NaN
      return b.volume > avg && divide(b.volume, span(b)) > peak ? b.volume / avg : 0
    },
  },
  {
    id: 'stopping',
    name: 'VSA Stopping Volume',
    help: 'Estimated stall after two consecutive moves in one direction. The third move trades at least 1.5 times prior mean volume and closes in the opposite half of its range. Positive after a decline, negative after a rally.',
    period: 20,
    min: 3,
    levels: [0],
    histogram: true,
    calc(t, n) {
      const b = t.b()
      const activity = divide(b.volume, priorVolume(t, n))
      if (!finite(activity)) return NaN
      const dir = Math.sign(change(t))
      const sustained = dir * pointsAt(t, 1) > 0 && dir * pointsAt(t, 2) > 0
      return activity >= 1.5 && sustained && dir * (b.close - mid(b)) < 0 ? -dir * activity : 0
    },
  },
  {
    id: 'shakeout',
    name: 'VSA Shakeout and Upthrust',
    help: 'Failed range break on above-average volume. Positive marks a new low and recovery into the upper half, negative a new high and retreat into the lower half. Requires a close back inside the prior range. Magnitude is relative volume.',
    period: 20,
    levels: [0],
    histogram: true,
    calc(t, n) {
      const b = t.b()
      const [high, low] = extremes(t, n)
      const v = divide(b.volume, priorVolume(t, n))
      if (!finite(v) || !finite(high + low)) return NaN
      if (v <= 1 || b.close < low || b.close > high) return 0
      if (b.low < low && b.close > mid(b)) return v
      return b.high > high && b.close < mid(b) ? -v : 0
    },
  },
  {
    id: 'climax',
    name: 'VSA Volume Climax',
    help: 'Estimates directional extremes when range × volume sets a new N-bar high and both inputs beat prior means. Closing in the top or bottom quarter sets the sign. Magnitude is relative range times relative volume.',
    period: 20,
    levels: [0],
    histogram: true,
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const { activity, spread, location } = effort(t, n)
      const peak = t.highest('product', span(p) * p.volume, n)
      if (!finite(activity + spread)) return NaN
      if (activity <= 1 || spread <= 1 || Math.abs(location) < 0.5 || span(b) * b.volume <= peak)
        return 0
      return Math.sign(location) * activity * spread
    },
  },
  {
    id: 'retest',
    name: 'VSA Low Volume Test',
    help: 'After a bar above its prior average volume, a quieter, narrower bar revisits its low (+1) or high (−1), then closes in the opposite half. An estimate of a low-participation retest.',
    period: 20,
    levels: [0],
    histogram: true,
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const avg = t.sma('baseline', t.b(2).volume, n)
      if (!finite(avg)) return NaN
      if (!(p.volume > avg && b.volume > 0 && b.volume < avg && span(b) < span(p))) return 0
      if (b.low <= p.low && b.close > mid(b) && b.close > p.low) return 1
      return b.high >= p.high && b.close < mid(b) && b.close < p.high ? -1 : 0
    },
  },
  {
    id: 'pocket-pivot',
    name: 'Pocket Pivot Volume',
    help: 'On an advancing close, compare volume with the heaviest down-close bar in the prior window. Above 1 meets the volume criterion alone. Blank without a down bar of positive volume.',
    period: 10,
    levels: [1],
    calc(t, n) {
      const peak = t.highest('down', pointsAt(t, 1) < 0 ? t.b(1).volume : 0, n)
      if (t.i <= n || !(peak > 0)) return NaN
      return change(t) > 0 ? t.b().volume / peak : 0
    },
  },
  {
    id: 'distribution-count',
    name: 'Accumulation and Distribution Count',
    help: 'Counts advances and declines of at least 0.2% on higher volume than the previous bar. A bar-based estimate of accumulation and distribution frequency.',
    period: 25,
    lines: ['Advances', 'Declines'],
    calc(t, n) {
      const more = t.b().volume > t.b(1).volume
      const r = relativeChange(t)
      const up = t.sum('advances', finite(r) ? Number(more && r >= 0.002) : NaN, n)
      const down = t.sum('declines', finite(r) ? Number(more && r <= -0.002) : NaN, n)
      return finite(up) ? [up, down] : NaN
    },
  },
  {
    id: 'breakout-share',
    name: 'Breakout Volume Share',
    help: 'Window volume percentages on closes above the preceding N-bar high or below the preceding N-bar low. Each breakout compares against its own trailing range.',
    period: 20,
    lines: ['Above %', 'Below %'],
    calc(t, n) {
      const { close, volume } = t.b()
      const [high, low] = extremes(t, n)
      const total = t.sum('total', volume, n)
      const up = t.sum('up', finite(high) ? (close > high ? volume : 0) : NaN, n)
      const down = t.sum('down', finite(low) ? (close < low ? volume : 0) : NaN, n)
      return total > 0 && finite(up + down) ? [pct(up, total), pct(down, total)] : NaN
    },
  },
  {
    id: 'candle-anatomy',
    name: 'Volume Weighted Candle Anatomy',
    help: 'Average percentages of bar range occupied by the body and each wick, weighted by bar volume. Omits flat bars. Measures candle shape without assigning trades to prices.',
    period: 20,
    lines: ['Body %', 'Upper wick %', 'Lower wick %'],
    calc(t, n) {
      const b = t.b()
      const weight = span(b) > 0 ? b.volume / span(b) : 0
      const total = t.sum('total', weight * span(b), n)
      const body = t.sum('body', weight * Math.abs(b.close - b.open), n)
      const upper = t.sum('upper', weight * (b.high - Math.max(b.open, b.close)), n)
      const lower = t.sum('lower', weight * (Math.min(b.open, b.close) - b.low), n)
      return total > 0 ? [pct(body, total), pct(upper, total), pct(lower, total)] : NaN
    },
  },
  {
    id: 'inside-outside',
    name: 'Inside and Outside Bar Volume',
    help: 'Share of rolling volume on bars contained in the preceding range and bars extending beyond both prior extremes. Equal ranges count as inside.',
    period: 20,
    lines: ['Inside %', 'Outside %'],
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const inside = t.sum('in', b.high <= p.high && b.low >= p.low ? b.volume : 0, n)
      const outside = t.sum('out', b.high > p.high && b.low < p.low ? b.volume : 0, n)
      const total = t.sum('volume', b.volume, n)
      return t.i >= n && total > 0 ? [pct(inside, total), pct(outside, total)] : NaN
    },
  },
  {
    id: 'reversal-share',
    name: 'Reversal Volume Share',
    help: 'Percentage of participating volume on bars that reverse the previous close direction. Comparisons involving an unchanged close are excluded. Below 50 favors continuation.',
    period: 20,
    levels: [50],
    calc(t, n) {
      const product = change(t) * pointsAt(t, 1)
      const v = t.b().volume
      const reversed = t.sum('reverse', product < 0 ? v : 0, n)
      const included = t.sum('eligible', Math.abs(product) > 0 ? v : 0, n)
      return t.i > n ? pct(reversed, included) : NaN
    },
  },
  {
    id: 'directional-expansion',
    name: 'Range Expansion Volume Balance',
    help: 'Volume-weighted difference between upward and downward extensions beyond the prior bar, divided by total weighted extension. Outside bars can contribute to both sides. Values run from −100 to +100.',
    period: 14,
    levels: [0],
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const up = t.sum('upper', b.volume * Math.max(0, b.high - p.high), n)
      const down = t.sum('lower', b.volume * Math.max(0, p.low - b.low), n)
      return pct(up - down, up + down)
    },
  },
  {
    id: 'break-confirmation',
    name: 'OBV Breakout Confirmation',
    help: 'Compares the close and on-balance volume with their own preceding N-bar extremes. +1 and −1 mark new highs and lows. Matching signs indicate confirmation and a lone break flags disagreement.',
    period: 20,
    levels: [0],
    lines: ['Price break', 'OBV break'],
    calc(t, n) {
      const c = t.b().close
      const prior = t.prev('obv', 0)
      const current = t.put(
        'obv',
        (finite(prior) ? prior : 0) + (Math.sign(change(t)) || 0) * t.b().volume,
      )
      const h = t.highest('price-high', t.b(1).close, n)
      const l = t.lowest('price-low', t.b(1).close, n)
      const vh = t.highest('volume-high', prior, n)
      const vl = t.lowest('volume-low', prior, n)
      if (!finite(h + l + vh + vl)) return NaN
      return [Number(c > h) - Number(c < l), Number(current > vh) - Number(current < vl)]
    },
  },
]

function orderedVolumes(t, n, offset = 0) {
  const values = new Float64Array(n)
  for (let j = 0; j < n; j++) values[j] = t.b(j + offset).volume
  return values.sort()
}

function median(values) {
  const half = values.length >> 1
  return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2
}

const dynamics = [
  {
    id: 'volume-z',
    name: 'Volume Z-Score',
    help: 'Current volume in population standard deviations from the preceding N bars. The current bar is excluded from both estimates. Blank after constant volume.',
    period: 30,
    levels: [-2, 0, 2],
    calc(t, n) {
      return divide(t.b().volume - priorVolume(t, n), t.sd('deviation', t.b(1).volume, n))
    },
  },
  {
    id: 'volume-mad',
    name: 'Robust Volume Envelope',
    help: 'Current volume against the prior median and bands at two robust standard deviations (1.4826 times median absolute deviation). Lower band floors at zero. Resists isolated spikes.',
    period: 30,
    lines: ['Volume', 'Median', 'Upper', 'Lower'],
    calc(t, n) {
      if (t.i < n) return NaN
      const samples = orderedVolumes(t, n, 1)
      const center = median(samples)
      for (let j = 0; j < n; j++) samples[j] = Math.abs(samples[j] - center)
      const width = 2 * 1.4826 * median(samples.sort())
      return [t.b().volume, center, center + width, Math.max(0, center - width)]
    },
  },
  {
    id: 'volume-percentile',
    name: 'Volume Percentile Rank',
    help: 'Percent of the preceding N bars with less volume than this bar. Equal volumes contribute half. A value of 90 marks unusually high activity.',
    period: 50,
    levels: [10, 50, 90],
    calc(t, n) {
      if (t.i < n) return NaN
      const v = t.b().volume
      let rank = 0
      for (let j = 1; j <= n; j++) rank += (1 + Math.sign(v - t.b(j).volume)) / 2
      return pct(rank, n)
    },
  },
  {
    id: 'volume-cv',
    name: 'Volume Coefficient of Variation',
    help: 'Population standard deviation of volume divided by average volume, in percent. Higher values indicate less consistent participation across bars.',
    period: 20,
    calc(t, n) {
      const v = t.b().volume
      return pct(t.sd('deviation', v, n), t.sma('mean', v, n))
    },
  },
  {
    id: 'volume-shape',
    name: 'Volume Skewness and Kurtosis',
    help: 'Population skewness and excess kurtosis of bar volumes. Positive skew signals a longer high-volume tail. High excess kurtosis highlights extreme readings.',
    period: 50,
    min: 4,
    levels: [0],
    lines: ['Skewness', 'Excess kurtosis'],
    calc(t, n) {
      const v = t.b().volume
      const mean = t.sma('mean', v, n),
        sd = t.sd('sd', v, n)
      if (!(sd > 0)) return NaN
      let third = 0,
        fourth = 0
      for (let j = 0; j < n; j++) {
        const z = (t.b(j).volume - mean) / sd
        third += z ** 3
        fourth += z ** 4
      }
      return [third / n, fourth / n - 3]
    },
  },
  {
    id: 'volume-entropy',
    name: 'Volume Entropy',
    help: 'Shannon entropy of each bar’s share of total volume as a percentage of maximum entropy. 100 means evenly distributed and zero means all activity occurred on one bar.',
    period: 20,
    calc(t, n) {
      const v = t.b().volume
      const total = t.sum('total', v, n)
      const terms = t.sum('terms', v > 0 ? v * Math.log(v) : 0, n)
      return total > 0
        ? Math.min(100, Math.max(0, pct(Math.log(total) - terms / total, Math.log(n))))
        : NaN
    },
  },
  {
    id: 'half-volume',
    name: 'Half Volume Bar Count',
    help: 'Minimum number of the busiest bars needed to account for half the window’s volume. Low counts identify concentrated bursts even when separated in time.',
    period: 30,
    calc(t, n) {
      const total = t.sum('total', t.b().volume, n)
      if (!(total > 0)) return NaN
      const sorted = orderedVolumes(t, n)
      let used = 0
      for (let k = 1; k <= n; k++) {
        used += sorted[n - k]
        if (used >= total * (0.5 - Number.EPSILON * n)) return k
      }
      return NaN
    },
  },
  {
    id: 'volume-peak-age',
    name: 'Volume Peak Age',
    help: 'Bars elapsed since the highest volume in the current window. Zero marks a fresh peak or tie. Blank when the entire window has no activity.',
    period: 30,
    calc(t, n) {
      const peak = t.highest('peak', t.b().volume, n)
      if (!(peak > 0)) return NaN
      for (let j = 0; j < n; j++) if (t.b(j).volume === peak) return j
      return NaN
    },
  },
  {
    id: 'volume-clock',
    name: 'Volume Clock Drift',
    help: 'Greatest gap between cumulative volume share and elapsed bar share within the window, in percentage points. Positive values mark front-loaded volume and negative values mark back-loaded volume.',
    period: 30,
    levels: [0],
    calc(t, n) {
      const total = t.sum('total', t.b().volume, n)
      if (!(total > 0)) return NaN
      let cumulative = 0,
        largest = 0
      for (let j = n - 1; j > 0; j--) {
        cumulative += t.b(j).volume
        const difference = cumulative / total - (n - j) / n
        if (Math.abs(difference) > Math.abs(largest)) largest = difference
      }
      return largest * 100
    },
  },
  {
    id: 'volume-persistence',
    name: 'Volume Autocorrelation',
    help: 'Lag-one Pearson correlation across N pairs of consecutive bar volumes. Positive means large bars tend to follow large bars. Negative means alternating activity.',
    period: 30,
    min: 3,
    levels: [0],
    calc(t, n) {
      return correlation(t, n, volumeAt, (t, j) => volumeAt(t, j + 1))
    },
  },
  {
    id: 'volume-slope',
    name: 'Volume Trend Slope',
    help: 'Linear regression slope of volume through time as a percent of mean volume per bar. Positive means the window’s activity is trending higher.',
    period: 20,
    levels: [0],
    calc(t, n) {
      const s = pairs(t, n, (t, j) => -j, volumeAt)
      return s ? pct(s.xy / s.xx, s.my) : NaN
    },
  },
  {
    id: 'volume-streak',
    name: 'Volume Expansion Streak',
    help: 'Consecutive increases in bar volume count upward. Decreases count downward. An equal volume resets the run.',
    levels: [0],
    histogram: true,
    calc(t) {
      const direction = Math.sign(t.b().volume - t.b(1).volume)
      const last = t.prev('streak', 0)
      const next = direction === Math.sign(last) ? last + direction : direction
      return t.put('streak', next)
    },
  },
  {
    id: 'volume-acceleration',
    name: 'Volume Acceleration',
    help: 'EMA of the second difference of volume in units per bar squared. Positive readings indicate faster expansion or a slowing contraction.',
    period: 5,
    levels: [0],
    histogram: true,
    calc(t, n) {
      return t.ema('acceleration', t.b().volume - 2 * t.b(1).volume + t.b(2).volume, n)
    },
  },
  {
    id: 'volume-variance-ratio',
    name: 'Volume Variance Ratio',
    help: 'Variance of five-bar changes in log(1 + volume) divided by five times one-bar change variance over the same N endpoints. Below 1 suggests mean reversion in activity.',
    period: 50,
    min: 5,
    levels: [1],
    calc(t, n) {
      const now = logVolumeAt(t, 0)
      const short = t.sd('short', now - logVolumeAt(t, 1), n)
      const long = t.sd('long', now - logVolumeAt(t, 5), n)
      return divide(long * long, 5 * short * short)
    },
  },
  {
    id: 'volume-cusum',
    name: 'Volume Shift CUSUM',
    help: 'Two-sided cumulative sum of volume surprises relative to the preceding window. Deducts half a standard deviation per bar. Crossing ±5 flags a shift and resets that side on the next bar.',
    period: 30,
    lines: ['Increase', 'Decrease'],
    levels: [-5, 0, 5],
    calc(t, n) {
      const mean = priorVolume(t, n),
        sd = t.sd('sd', t.b(1).volume, n)
      const z = divide(t.b().volume - mean, sd)
      const previousUp = t.prev('up', 0),
        previousDown = t.prev('down', 0)
      const up = t.put(
        'up',
        finite(z) ? Math.max(0, (previousUp >= 5 ? 0 : previousUp) + z - 0.5) : 0,
      )
      const down = t.put(
        'down',
        finite(z) ? Math.min(0, (previousDown <= -5 ? 0 : previousDown) + z + 0.5) : 0,
      )
      return finite(z) ? [up, down] : NaN
    },
  },
  {
    id: 'volume-runs',
    name: 'Volume Runs Test',
    help: 'Standardized count of runs above and below median volume. Ignores ties. Negative values indicate clustering and positive values indicate alternation. Uses the Wald–Wolfowitz runs variance.',
    period: 40,
    min: 5,
    levels: [-2, 0, 2],
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const center = median(orderedVolumes(t, n))
      let high = 0,
        low = 0,
        previous = 0,
        runs = 0
      for (let j = 0; j < n; j++) {
        const sign = Math.sign(t.b(j).volume - center)
        if (!sign) continue
        if (sign > 0) high++
        else low++
        if (previous !== sign) runs++
        previous = sign
      }
      const count = high + low
      if (!high || !low || count <= 2) return NaN
      const base = (2 * high * low) / count
      const variance = (base * (base - 1)) / (count - 1)
      return divide(runs - 1 - base, Math.sqrt(variance))
    },
  },
  {
    id: 'burst-persistence',
    name: 'Volume Burst Persistence',
    help: 'Percent of above-average bars followed by another above-average bar versus the unconditional frequency. Uses the same N-bar mean throughout. Only completed pairs enter the first percentage.',
    period: 30,
    min: 3,
    lines: ['After burst %', 'All bars %'],
    calc(t, n) {
      const avg = t.sma('mean', t.b().volume, n)
      if (!(avg > 0)) return NaN
      let opportunities = 0,
        follows = 0
      for (let j = 1; j < n; j++) {
        if (t.b(j).volume <= avg) continue
        opportunities++
        if (t.b(j - 1).volume > avg) follows++
      }
      return opportunities
        ? [pct(follows, opportunities), pct(opportunities + Number(t.b().volume > avg), n)]
        : NaN
    },
  },
  {
    id: 'record-frequency',
    name: 'Volume Record Frequency',
    help: 'Percentages of bars setting a fresh high or low in volume against their preceding N bars, counted over N comparisons. Ties are excluded.',
    period: 20,
    lines: ['New highs %', 'New lows %'],
    calc(t, n) {
      const p = t.b(1).volume,
        v = t.b().volume
      const high = t.highest('high', p, n),
        low = t.lowest('low', p, n)
      const upper = t.sma('upper', finite(high) ? 100 * Number(v > high) : NaN, n)
      const lower = t.sma('lower', finite(low) ? 100 * Number(v < low) : NaN, n)
      return finite(upper + lower) ? [upper, lower] : NaN
    },
  },
]

const confirmation = [
  {
    id: 'volume-elasticity',
    name: 'Range Elasticity of Volume',
    help: 'Slope of log volume on log high–low range with an intercept. A value of 1 suggests roughly 1% more volume per 1% more range. Excludes bars with zero range or volume.',
    period: 30,
    min: 3,
    levels: [0, 1],
    calc(t, n) {
      const s = pairs(
        t,
        n,
        (t, j) => Math.log(span(t.b(j))),
        (t, j) => Math.log(t.b(j).volume),
        (b) => b.volume > 0 && span(b) > 0,
      )
      return s ? divide(s.xy, s.xx) : NaN
    },
  },
  {
    id: 'up-down-size',
    name: 'Up and Down Bar Volume Intensity',
    help: 'Average volume per advancing close and per declining close. Comparing averages removes the effect of unequal bar counts. Excludes unchanged closes.',
    period: 20,
    lines: ['Mean up', 'Mean down'],
    calc(t, n) {
      const v = t.b().volume,
        d = change(t)
      const up = divide(t.sum('up', d > 0 ? v : 0, n), t.sum('up-bars', Number(d > 0), n))
      const down = divide(t.sum('down', d < 0 ? v : 0, n), t.sum('down-bars', Number(d < 0), n))
      return t.i >= n && finite(up + down) ? [up, down] : NaN
    },
  },
  {
    id: 'size-pressure',
    name: 'Heavy and Light Volume Pressure',
    help: 'Compares estimated net up-close volume percentages on bars above the window mean volume versus the rest. Opposite signs suggest the busiest bars lean against quieter activity.',
    period: 30,
    lines: ['Heavy %', 'Light %'],
    levels: [0],
    calc(t, n) {
      const avg = t.sma('mean', t.b().volume, n)
      if (t.i < n || !(avg > 0)) return NaN
      let heavy = 0,
        light = 0,
        signedHeavy = 0,
        signedLight = 0
      for (let j = 0; j < n; j++) {
        const v = t.b(j).volume
        const signed = Math.sign(pointsAt(t, j)) * v
        if (v > avg) {
          heavy += v
          signedHeavy += signed
        } else {
          light += v
          signedLight += signed
        }
      }
      return heavy && light ? [pct(signedHeavy, heavy), pct(signedLight, light)] : NaN
    },
  },
  {
    id: 'volume-efficiency',
    name: 'Volume Weighted Directional Efficiency',
    help: 'Signed close movement times volume, summed and divided by total volume-weighted true range. Near ±100 means most of the available range on active bars became directional progress.',
    period: 20,
    levels: [0],
    calc(t, n) {
      const v = t.b().volume
      return pct(t.sum('net', change(t) * v, n), t.sum('travel', t.tr() * v, n))
    },
  },
  {
    id: 'follow-through',
    name: 'Volume Weighted Follow-Through',
    help: 'Mean next-bar return in the direction of the prior close change, weighted by that prior bar’s volume. Positive basis points suggest continuation. Ignores prior flat closes and uses only observed pairs.',
    period: 20,
    levels: [0],
    calc(t, n) {
      const sign = Math.sign(pointsAt(t, 1))
      const weight = t.b(1).volume * Math.abs(sign)
      return (
        1e4 *
        divide(t.sum('aligned', sign * relativeChange(t) * weight, n), t.sum('weight', weight, n))
      )
    },
  },
  {
    id: 'gap-response',
    name: 'Opening Gap Volume Response',
    help: 'Shares of total window volume trading on bars that extend the gap from prior close to open, or close through the prior close. Both read zero when there are no gaps.',
    period: 30,
    lines: ['Extended %', 'Filled %'],
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const gap = b.open - p.close
      const extended = t.sum('extended', gap * (b.close - b.open) > 0 ? b.volume : 0, n)
      const filled = t.sum('filled', gap && gap * change(t) <= 0 ? b.volume : 0, n)
      const total = t.sum('total', b.volume, n)
      return t.i >= n && total > 0 ? [pct(extended, total), pct(filled, total)] : NaN
    },
  },
  {
    id: 'pullback',
    name: 'Pullback Volume Ratio',
    help: 'Average volume on countertrend bars divided by average volume on trend bars. Each trend is the preceding N-bar close change. Below 1 suggests lighter participation on pullbacks. Excludes flat comparisons.',
    period: 20,
    levels: [1],
    calc(t, n) {
      const aligned = (t.b(1).close - t.b(n + 1).close) * change(t)
      const v = t.b().volume
      const withTrend = divide(
        t.sum('with', aligned > 0 ? v : 0, n),
        t.sum('trending', Number(aligned > 0), n),
      )
      const against = divide(
        t.sum('against', aligned < 0 ? v : 0, n),
        t.sum('pullbacks', Number(aligned < 0), n),
      )
      return t.i >= 2 * n ? divide(against, withTrend) : NaN
    },
  },
  {
    id: 'price-acceptance',
    name: 'Close Retention on High Volume',
    help: 'On above-average volume bars, percent of candle body progress still held one close later. A negative reading means reversals more than erased the original bodies. Weights point moves by originating volume.',
    period: 20,
    levels: [0, 100],
    calc(t, n) {
      const avg = priorVolume(t, n)
      if (!(avg > 0)) return NaN
      let retained = 0,
        original = 0
      for (let j = 1; j <= n; j++) {
        const b = t.b(j)
        if (b.volume <= avg) continue
        const body = b.close - b.open
        original += Math.abs(body) * b.volume
        retained += (t.b(j - 1).close - b.open) * Math.sign(body) * b.volume
      }
      return pct(retained, original)
    },
  },
  {
    id: 'peak-range',
    name: 'Highest Volume Bar Range',
    help: 'High and low of the busiest bar in the preceding window. The latest tie wins. These fixed candle boundaries can act as reference levels for the current bar.',
    period: 20,
    overlay: true,
    lines: ['High', 'Low'],
    calc(t, n) {
      const peak = t.highest('peak', t.b(1).volume, n)
      if (!(peak > 0)) return NaN
      for (let j = 1; j <= n; j++) {
        const b = t.b(j)
        if (b.volume === peak) return [b.high, b.low]
      }
      return NaN
    },
  },
]

// Keep advancing every rolling key even on malformed bars. A missing input
// must not look like a neutral pattern or leave only half a pair on screen.
function withBarCheck(study) {
  return {
    ...study,
    calc(t, n) {
      const result = study.calc(t, n)
      const { open, high, low, close, volume } = t.b()
      if (!finite(open + high + low + close + volume) || volume < 0) return NaN
      if (Array.isArray(result) && !result.every(finite)) return NaN
      return result
    },
  }
}

export default [...oscillators, ...liquidity, ...patterns, ...dynamics, ...confirmation].map(
  withBarCheck,
)
