// One observation is one chart bar. No assumption about bars per year or sessions.
const { abs, exp, log, max, min, PI, sqrt } = Math
const finite = Number.isFinite
const sq = (x) => x * x
const ratio = (x, y) => (y > 0 && finite(x) && finite(y) ? x / y : NaN)
function logRatio(x, y) {
  if (!(x > 0 && y > 0 && finite(x) && finite(y))) return NaN
  const quotient = x / y
  return finite(quotient) && quotient > 0 ? log(quotient) : log(x) - log(y)
}
const ret = (t, k = 0) => 100 * logRatio(t.b(k).close, t.b(k + 1).close)
const range = (b) => b.high - b.low
const logRange = (b) => logRatio(b.high, b.low)
const sampleVariance = (sd, n) => (sq(sd) * n) / (n - 1)
const hv = (t, key, n) => sqrt(sampleVariance(t.sd(key, ret(t), n), n))
const span = (t, n) => t.highest('high', t.b().high, n) - t.lowest('low', t.b().low, n)

function rvi(t, field, n = 14) {
  const x = t.b()[field]
  const dev = t.sd(field + 'Dev', x, 10)
  const zero = finite(dev) ? 0 : NaN
  const up = t.rma(field + 'Up', x > t.b(1)[field] ? dev : zero, n)
  const down = t.rma(field + 'Down', x < t.b(1)[field] ? dev : zero, n)
  return up + down === 0 ? 50 : 100 * ratio(up, up + down)
}

// Linear least-squares fit at the most recent point. Index 0 is the newest.
function endpoint(t, x, n) {
  const points = t.put('fit', finite(x) ? [x, ...t.prev('fit', []).slice(0, n - 1)] : [])
  if (points.length < n) return NaN
  let sum = 0,
    moment = 0
  for (let k = 0; k < n; k++) {
    sum += points[k]
    moment += k * points[k]
  }
  return (sum - (6 * (moment - (sum * (n - 1)) / 2)) / (n + 1)) / n
}

// Midrank against the preceding observations. A constant series is neutral.
function percentile(t, x, n) {
  const history = t.prev('history', [])
  t.put('history', finite(x) ? [x, ...history.slice(0, n - 1)] : [])
  if (history.length < n || !finite(x)) return NaN
  let rank = 0
  for (const y of history) rank += y < x ? 1 : y === x ? 0.5 : 0
  return (100 * rank) / n
}

const ranges = [
  {
    id: 'true-range',
    name: 'True Range',
    alias: 'TR',
    help: 'Distance in points between the extremes of this bar and the previous close. The first bar uses high minus low.',
    calc: (t) => t.tr(),
  },
  {
    id: 'normalized-atr',
    name: 'Normalized ATR',
    alias: 'NATR ATRP',
    period: 14,
    help: 'Wilder average true range as a percentage of the current close. Compare typical movement across price levels.',
    calc: (t, n) => 100 * ratio(t.rma('atr', t.tr(), n), t.b().close),
  },
  {
    id: 'average-range',
    name: 'Average Bar Range',
    alias: 'ADR Average Daily Range',
    period: 20,
    help: 'Mean high minus low in points, excluding gaps. On a daily chart this gives average daily range.',
    calc: (t, n) => t.sma('range', range(t.b()), n),
  },
  {
    id: 'chaikin',
    name: 'Chaikin Volatility',
    alias: 'CHV',
    period: 10,
    levels: [0],
    help: 'Percent change over the selected length in the 10-bar EMA of high minus low. Positive means ranges expanded.',
    calc(t, n) {
      const avg = t.ema('range', range(t.b()), 10)
      return 100 * (ratio(avg, t.lag('prior', avg, n)) - 1)
    },
  },
  {
    id: 'mass',
    name: 'Mass Index',
    alias: 'Dorsey MI',
    period: 25,
    levels: [26.5, 27],
    help: 'Sum of the 9-bar range EMA divided by its own 9-bar EMA. The classic 27 and 26.5 reversal-bulge guides apply at length 25.',
    calc(t, n) {
      const avg = t.ema('range', range(t.b()), 9)
      return t.sum('mass', ratio(avg, t.ema('smooth', avg, 9)), n)
    },
  },
  {
    id: 'relative-volatility',
    name: 'Relative Volatility Index',
    alias: 'Dorsey RVI',
    period: 14,
    levels: [30, 50, 70],
    help: 'Share of 10-bar close deviation assigned to rising closes, smoothed with Wilder averages. Unchanged closes add neither side. Flat reads 50.',
    calc: (t, n) => rvi(t, 'close', n),
  },
  {
    id: 'inertia',
    name: 'Inertia',
    alias: 'Dorsey',
    period: 20,
    levels: [50],
    help: 'Regression endpoint of the average high and low Relative Volatility Indices (10-bar deviation, 14-bar Wilder smoothing). Above 50 favors upward movement.',
    calc(t, n) {
      return endpoint(t, (rvi(t, 'high') + rvi(t, 'low')) / 2, n)
    },
  },
  {
    id: 'schwager',
    name: 'Schwager Volatility Ratio',
    alias: 'VR',
    period: 14,
    levels: [0.5],
    help: 'Current true range divided by the full range of the window including its starting close. Above 0.5, one bar covers more than half the span.',
    calc(t, n) {
      const anchor = t.b(n).close
      const high = t.highest('high', t.b().high, n)
      const low = t.lowest('low', t.b().low, n)
      return ratio(t.tr(), max(high, anchor) - min(low, anchor))
    },
  },
  {
    id: 'thermometer',
    name: 'Elder Market Thermometer',
    period: 22,
    lines: ['Extension', 'EMA'],
    help: 'Larger of the extensions above the prior high or below the prior low, in points, with its EMA. Inside bars read zero.',
    calc(t, n) {
      const x = max(0, t.b().high - t.b(1).high, t.b(1).low - t.b().low)
      const avg = t.ema('extension', x, n)
      return finite(x) ? [x, avg] : NaN
    },
  },
  {
    id: 'gapo',
    name: 'Gopalakrishnan Range Index',
    alias: 'GAPO',
    period: 14,
    help: 'Log of the high-low span in points divided by log of the bar count. Larger readings mean wider swings on the same instrument.',
    calc: (t, n) => logRatio(span(t, n), 1) / log(n),
  },
  {
    id: 'extreme-range',
    name: 'Narrow and Wide Range',
    alias: 'NR7 WR7',
    period: 7,
    histogram: true,
    help: 'Marks a strictly narrowest high-low range with −1 and a strictly widest range with +1. Ties and intermediate bars read zero.',
    calc(t, n) {
      const last = range(t.b(1))
      const high = t.highest('largest', last, n - 1)
      const low = t.lowest('smallest', last, n - 1)
      const x = range(t.b())
      if (!finite(x + high + low)) return NaN
      return x < low ? -1 : x > high ? 1 : 0
    },
  },
  {
    id: 'range-overlap',
    name: 'Range Overlap',
    period: 10,
    help: 'Average percentage of the combined high-low span shared by consecutive bars. Disjoint bars read zero and identical bars read 100.',
    calc(t, n) {
      const a = t.b(),
        b = t.b(1)
      const width = max(a.high, b.high) - min(a.low, b.low)
      const shared = max(0, min(a.high, b.high) - max(a.low, b.low))
      return t.sma('overlap', width === 0 ? 100 : (100 * shared) / width, n)
    },
  },
  {
    id: 'gap-share',
    name: 'Gap Share of True Range',
    period: 14,
    help: 'Percent of total true range extending beyond each bar’s high-low range to the prior close. Fully retraced gaps contribute zero.',
    calc(t, n) {
      const tr = t.tr()
      const extra = t.sum('outside', finite(t.b(1).close) ? tr - range(t.b()) : NaN, n)
      return 100 * ratio(extra, t.sum('total', tr, n))
    },
  },
  {
    id: 'gap-atr',
    name: 'Opening Gap in ATRs',
    period: 14,
    levels: [-1, 0, 1],
    histogram: true,
    help: 'Open minus the previous close in units of the prior Wilder ATR. Compares every bar opening with recent typical movement.',
    calc(t, n) {
      const prior = t.prev('prior')
      t.put('prior', t.rma('atr', t.tr(), n))
      return ratio(t.b().open - t.b(1).close, prior)
    },
  },
  {
    id: 'range-surprise',
    name: 'True Range Z-Score',
    period: 20,
    levels: [0, 2],
    help: 'Current true range in standard deviations above or below the mean of the preceding bars. Excludes this bar from the baseline.',
    calc(t, n) {
      const last = t.tr(1)
      return ratio(t.tr() - t.sma('mean', last, n), t.sd('dev', last, n))
    },
  },
  {
    id: 'vix-fix',
    name: 'Williams Vix Fix',
    alias: 'WVF Inverted Vix Fix',
    period: 22,
    lines: ['Vix Fix', 'Inverted'],
    help: 'Percent fall from the highest close to the low and percent rise from the lowest close to the high. Uses only this chart’s prices.',
    calc(t, n) {
      const { close, high, low } = t.b()
      const peak = t.highest('peak', close, n)
      const floor = t.lowest('floor', close, n)
      if (!(floor > 0 && finite(high) && finite(low))) return NaN
      return [(100 * (peak - low)) / peak, (100 * (high - floor)) / floor]
    },
  },
]

const compression = [
  {
    id: 'atr-ratio',
    name: 'ATR Expansion Ratio',
    period: 7,
    levels: [1],
    help: 'Wilder ATR divided by a slower ATR using four times the length. Below one indicates contraction.',
    calc: (t, n) => ratio(t.rma('fast', t.tr(), n), t.rma('slow', t.tr(), 4 * n)),
  },
  {
    id: 'squeeze-ratio',
    name: 'Bollinger–Keltner Squeeze Ratio',
    alias: 'BB KC',
    period: 20,
    levels: [1],
    help: 'Bollinger width (±2 close deviations) divided by Keltner width (±1.5 Wilder ATR). Below one the Bollinger bands are narrower, regardless of centers.',
    calc: (t, n) => ratio(2 * t.sd('dev', t.b().close, n), 1.5 * t.rma('atr', t.tr(), n)),
  },
  {
    id: 'bandwidth-percentile',
    name: 'Bollinger BandWidth Percentile',
    alias: 'BBWP',
    period: 13,
    levels: [10, 90],
    help: 'Ranks close deviation relative to the moving average against the previous 100 widths. Low percentiles indicate compression. Ties count half.',
    calc(t, n) {
      const { close } = t.b()
      return percentile(t, ratio(t.sd('dev', close, n), t.sma('basis', close, n)), 100)
    },
  },
  {
    id: 'range-compression',
    name: 'Range Compression Ratio',
    period: 10,
    levels: [1],
    help: 'High-low span divided by the span of the immediately preceding, non-overlapping window of equal length. Below one means a tighter range.',
    calc(t, n) {
      const width = span(t, n)
      return ratio(width, t.lag('prior', width, n))
    },
  },
  {
    id: 'hv-ratio',
    name: 'Historical Volatility Ratio',
    alias: 'HVR Raschke',
    period: 6,
    max: 99,
    levels: [0.5, 1],
    help: 'Short sample deviation of close log returns divided by its 100-bar counterpart. A reading of 0.5 means half the longer volatility.',
    calc: (t, n) => ratio(hv(t, 'short', n), hv(t, 'long', 100)),
  },
  {
    id: 'hv-rank',
    name: 'Historical Volatility Rank and Percentile',
    alias: 'HVP HVR',
    period: 20,
    lines: ['Rank', 'Percentile'],
    levels: [10, 90],
    help: 'Position of log-return volatility in the latest 100-value min–max range and percentile versus the prior 100 values. Constant ranges read 50, ties count half.',
    calc(t, n) {
      const x = hv(t, 'vol', n)
      const high = t.highest('max', x, 100),
        low = t.lowest('min', x, 100)
      const p = percentile(t, x, 100)
      return finite(p) ? [high === low ? 50 : (100 * (x - low)) / (high - low), p] : NaN
    },
  },
  {
    id: 'vol-of-vol',
    name: 'Volatility of Volatility',
    alias: 'VoV',
    period: 20,
    help: 'Population deviation of rolling log-return volatility over the same length, in percentage points per bar. Larger readings mean volatility is less stable.',
    calc: (t, n) => t.sd('vov', hv(t, 'vol', n), n),
  },
]

const park = (b) => sq(logRange(b)) / (4 * Math.LN2)
const gk = (b) => 0.5 * sq(logRange(b)) - (2 * Math.LN2 - 1) * sq(logRatio(b.close, b.open))
const rs = (b) =>
  logRatio(b.high, b.open) * logRatio(b.high, b.close) +
  logRatio(b.low, b.open) * logRatio(b.low, b.close)
const gap = (t) => logRatio(t.b().open, t.b(1).close)

function median(values) {
  values.sort((a, b) => a - b)
  const i = values.length >> 1
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2
}

const estimators = [
  {
    id: 'historical',
    name: 'Historical Volatility',
    alias: 'HV Close-to-Close',
    period: 20,
    help: 'Sample standard deviation of close-to-close log returns in percent per bar. Uses the sample mean and N−1 divisor.',
    calc: (t, n) => hv(t, 'vol', n),
  },
  {
    id: 'realized',
    name: 'Realized Volatility',
    alias: 'RV Quadratic Variation',
    period: 20,
    help: 'Square root of summed squared close-to-close log returns. Measures total movement over the window in percent, without subtracting drift.',
    calc: (t, n) => sqrt(t.sum('rv', sq(ret(t)), n)),
  },
  {
    id: 'parkinson',
    name: 'Parkinson Volatility',
    period: 20,
    help: 'Estimates percent volatility per bar from squared log high-low ranges. Assumes negligible drift and excludes opening gaps.',
    calc: (t, n) => 100 * sqrt(t.sma('variance', park(t.b()), n)),
  },
  {
    id: 'garman-klass',
    name: 'Garman–Klass Volatility',
    alias: 'GK',
    period: 20,
    help: 'Estimates percent volatility per bar from squared log ranges with an open-to-close correction. Assumes negligible drift and no opening jumps.',
    calc: (t, n) => 100 * sqrt(t.sma('variance', gk(t.b()), n)),
  },
  {
    id: 'rogers-satchell',
    name: 'Rogers–Satchell Volatility',
    alias: 'RS',
    period: 20,
    help: 'Uses log extremes relative to both open and close. Estimates percent volatility per bar allowing for drift within bars. Excludes opening gaps.',
    calc: (t, n) => 100 * sqrt(t.sma('variance', rs(t.b()), n)),
  },
  {
    id: 'yang-zhang',
    name: 'Yang–Zhang Volatility',
    alias: 'YZ',
    period: 20,
    help: 'Combines sample gap variance with a length-weighted blend of open-to-close variance and Rogers–Satchell variance. Percent per bar.',
    calc(t, n) {
      const k = 0.34 / (1.34 + (n + 1) / (n - 1))
      const outside = sampleVariance(t.sd('gap', gap(t), n), n)
      const inside = sampleVariance(t.sd('body', logRatio(t.b().close, t.b().open), n), n)
      const driftFree = t.sma('rs', rs(t.b()), n)
      return 100 * sqrt(outside + k * inside + (1 - k) * driftFree)
    },
  },
  {
    id: 'gk-yz',
    name: 'Garman–Klass–Yang–Zhang Volatility',
    alias: 'GKYZ',
    period: 20,
    help: 'Adds squared prior-close to open log gaps to Garman–Klass variance before averaging. Captures gaps under a zero-drift assumption, in percent per bar.',
    calc: (t, n) => 100 * sqrt(t.sma('variance', sq(gap(t)) + gk(t.b()), n)),
  },
  {
    id: 'absolute-return',
    name: 'Absolute Return Volatility',
    period: 20,
    help: 'Mean absolute log return scaled by √(π/2) for zero-mean Gaussian returns. Estimates percent volatility per bar with less weight on outliers than squared returns.',
    calc: (t, n) => sqrt(PI / 2) * t.sma('absolute', abs(ret(t)), n),
  },
  {
    id: 'mad-vol',
    name: 'Median Absolute Deviation Volatility',
    alias: 'MAD Robust Volatility',
    period: 20,
    help: 'Median absolute distance from the median log return, divided by 0.67449. Robust estimate of percent volatility per bar under normal returns.',
    calc(t, n) {
      if (t.i < n) return NaN
      const returns = []
      for (let i = 0; i < n; i++) {
        const r = ret(t, i)
        if (!finite(r)) return NaN
        returns.push(r)
      }
      const center = median(returns)
      return median(returns.map((x) => abs(x - center))) / 0.6744897501960817
    },
  },
  {
    id: 'gap-body',
    name: 'Gap and Intrabar Volatility',
    period: 20,
    lines: ['Gap', 'Intrabar'],
    help: 'Root mean square log moves from prior close to open and from open to close, in percent per bar. Separates opening risk from trading within bars.',
    calc(t, n) {
      const outside = t.sma('gap', sq(gap(t)), n)
      const inside = t.sma('body', sq(logRatio(t.b().close, t.b().open)), n)
      return finite(outside + inside) ? [100 * sqrt(outside), 100 * sqrt(inside)] : NaN
    },
  },
  {
    id: 'range-close-ratio',
    name: 'Range to Close Volatility Ratio',
    period: 20,
    levels: [1],
    help: 'Parkinson volatility divided by root mean square close log return. High readings suggest substantial intrabar excursions relative to moves between closes.',
    calc(t, n) {
      return sqrt(ratio(t.sma('range', park(t.b()), n), t.sma('close', sq(ret(t) / 100), n)))
    },
  },
]

const noise = [
  {
    id: 'realized-kernel',
    name: 'Bartlett Realized Kernel',
    alias: 'HAC Volatility',
    period: 30,
    min: 4,
    help: 'Window volatility in percent including return autocovariances at lags 1–3 with Bartlett weights ¾, ½ and ¼. Accounts for short-term price reversals.',
    calc(t, n) {
      const r = ret(t)
      const rv = t.sum('rv', sq(r), n)
      let variance = rv
      for (let k = 1; k <= 3; k++) {
        const cross = t.sum('cov' + k, r * ret(t, k), n - k)
        variance += 2 * (1 - k / 4) * cross
      }
      return sqrt(max(0, variance))
    },
  },
  {
    id: 'two-scale',
    name: 'Two-Scale Realized Volatility',
    alias: 'TSRV',
    period: 30,
    min: 4,
    help: 'Combines staggered returns spaced about √N bars apart with one-bar returns to correct price noise. Window percent volatility with finite-sample adjustment. Negative variance reads zero.',
    calc(t, n) {
      const k = Math.round(sqrt(n))
      const long = 100 * logRatio(t.b().close, t.b(k).close)
      const coarse = t.sum('sparse', sq(long), n - k + 1) / k
      const fine = t.sum('fine', sq(ret(t)), n)
      const weight = (n - k + 1) / (k * n)
      return sqrt(max(0, (coarse - weight * fine) / (1 - weight)))
    },
  },
  {
    id: 'pre-averaged',
    name: 'Pre-Averaged Realized Volatility',
    alias: 'PARV',
    period: 30,
    min: 4,
    help: 'Triangular 1–2–1 smoothing reduces one-bar noise. Corrects variance for estimated noise and window edges. Negative estimates read zero. Percent over the window.',
    calc(t, n) {
      // Squared weights sum to 6. The squared differences of the padded
      // weights sum to 4, so subtract twice the one-bar variance for noise.
      const filtered = ret(t) + 2 * ret(t, 1) + ret(t, 2)
      const smooth = t.sma('filtered', sq(filtered), n - 2)
      const raw = t.sma('raw', sq(ret(t)), n)
      return sqrt(max(0, (n * (smooth - 2 * raw)) / 4))
    },
  },
]

// E[|Z|^p] for standard normal Z, 2^(p/2) Γ((p+1)/2) / √π.
const mu23 = 0.8023805748753308
const mu43 = 0.8308609250295592
const bv = (t, n) => ((n * PI) / 2) * t.sma('pairs', abs(ret(t) * ret(t, 1)), n - 1)
const tripower = (t, n, p, mu) => {
  const product = abs(ret(t) * ret(t, 1) * ret(t, 2))
  return t.sma('triples', product ** p, n - 2) / mu ** 3
}

const variation = [
  {
    id: 'meilijson',
    name: 'Meilijson Volatility',
    period: 20,
    help: 'Combines four estimates from log OHLC excursions after reflecting down bars. Percent volatility per bar under driftless Brownian motion, excluding gaps.',
    calc(t, n) {
      const { high, low, open, close } = t.b()
      const a = logRatio(high, max(open, close))
      const b = logRatio(min(open, close), low)
      const c = abs(logRatio(close, open))
      const v1 = 2 * (sq(a) + sq(b))
      const v2 = sq(c)
      const v3 = 2 * (a + b) * c
      const v4 = (a * b) / (2 * Math.LN2 - 1.25)
      const variance = 0.27352 * v1 + 0.160358 * v2 + 0.365212 * v3 + 0.20091 * v4
      return 100 * sqrt(t.sma('variance', variance, n))
    },
  },
  {
    id: 'bipower',
    name: 'Realized Bipower Variation',
    alias: 'BPV BV',
    period: 20,
    help: 'Adjacent absolute log-return products scaled by π/2 and adjusted for the missing pair. Estimates continuous window variance in squared percent, dampening isolated jumps.',
    calc: bv,
  },
  {
    id: 'tripower',
    name: 'Realized Tripower Variation',
    alias: 'TPV',
    period: 20,
    min: 3,
    help: 'Products of three adjacent absolute log returns raised to power ⅔, normalized for Gaussian increments. Estimates continuous variance in squared percent with reduced jump sensitivity.',
    calc: (t, n) => n * tripower(t, n, 2 / 3, mu23),
  },
  {
    id: 'range-bipower',
    name: 'Range Bipower Variation',
    alias: 'RBV',
    period: 20,
    help: 'Brownian-scaled products of consecutive log high-low ranges (π/8). Estimates continuous variance within bars in squared percent over the window, excluding opening gaps.',
    calc(t, n) {
      const pair = 10000 * logRange(t.b()) * logRange(t.b(1))
      return ((n * PI) / 8) * t.sma('pairs', pair, n - 1)
    },
  },
  {
    id: 'min-rv',
    name: 'Minimum Realized Variance',
    alias: 'MinRV',
    period: 20,
    help: 'Uses the smaller absolute log return of each adjacent pair. Gaussian scaling converts the squared minima to a jump-resistant window variance in squared percent.',
    calc(t, n) {
      const lower = min(abs(ret(t)), abs(ret(t, 1)))
      return ((n * PI) / (PI - 2)) * t.sma('min', sq(lower), n - 1)
    },
  },
  {
    id: 'med-rv',
    name: 'Median Realized Variance',
    alias: 'MedRV',
    period: 20,
    min: 3,
    help: 'Uses the median absolute log return of each consecutive triple to suppress isolated jumps. Gaussian-scaled window variance in squared percent.',
    calc(t, n) {
      const a = abs(ret(t)),
        b = abs(ret(t, 1)),
        c = abs(ret(t, 2))
      const mid = max(min(a, b), min(max(a, b), c))
      return ((n * PI) / (PI + 6 - 4 * sqrt(3))) * t.sma('med', sq(mid), n - 2)
    },
  },
  {
    id: 'quarticity',
    name: 'Realized Quarticity',
    alias: 'RQ',
    period: 20,
    help: 'Sum of fourth powers of percent log returns times N/3. Estimates integrated squared variance in percent to the fourth power. Highly sensitive to large moves.',
    calc: (t, n) => (n / 3) * t.sum('fourth', ret(t) ** 4, n),
  },
  {
    id: 'tripower-quarticity',
    name: 'Tripower Quarticity',
    alias: 'TQ',
    period: 20,
    min: 3,
    help: 'Gaussian-scaled products of three consecutive absolute log returns to power 4/3. Estimates integrated squared variance in percent to the fourth power while dampening isolated jumps.',
    calc: (t, n) => sq(n) * tripower(t, n, 4 / 3, mu43),
  },
  {
    id: 'semivariance',
    name: 'Realized Semivariance',
    alias: 'RSV Upside Downside',
    period: 20,
    lines: ['Upside', 'Downside'],
    help: 'Sums squared positive and negative close log returns separately in squared percent. The larger side contributed more to window variance.',
    calc(t, n) {
      const r = ret(t)
      const up = t.sum('up', sq(max(r, 0)), n)
      const down = t.sum('down', sq(min(r, 0)), n)
      return finite(up + down) ? [up, down] : NaN
    },
  },
  {
    id: 'duvol',
    name: 'Down-to-Up Volatility',
    alias: 'DUVOL',
    period: 30,
    min: 4,
    levels: [0],
    help: 'Split log returns below and at or above their mean. Log ratio of downside to upside squared sums, each divided by group size minus one. Positive favors downside risk.',
    calc(t, n) {
      const mean = t.sma('mean', ret(t), n)
      if (!finite(mean)) return NaN
      let down = 0,
        up = 0,
        count = 0
      for (let k = 0; k < n; k++) {
        const r = ret(t, k)
        if (r < mean) {
          down += sq(r)
          count++
        } else up += sq(r)
      }
      return count >= 2 && n - count >= 2 ? logRatio(down / (count - 1), up / (n - count - 1)) : NaN
    },
  },
  {
    id: 'realized-skew',
    name: 'Realized Skewness',
    alias: 'RSkew',
    period: 20,
    levels: [0],
    help: 'Sum of cubed log returns scaled by √N and divided by realized variance to power 3/2. Measures asymmetry around zero. Negative means large down moves dominate.',
    calc(t, n) {
      const r = ret(t)
      return ratio(sqrt(n) * t.sum('third', r ** 3, n), t.sum('rv', sq(r), n) ** 1.5)
    },
  },
  {
    id: 'realized-kurtosis',
    name: 'Realized Kurtosis',
    alias: 'RKurt',
    period: 20,
    levels: [3],
    help: 'N times the sum of fourth powers of log returns divided by squared realized variance. High values indicate movement concentrated in few bars. No mean subtraction.',
    calc(t, n) {
      const r = ret(t)
      return ratio(n * t.sum('fourth', r ** 4, n), sq(t.sum('rv', sq(r), n)))
    },
  },
  {
    id: 'largest-move',
    name: 'Largest Move Variance Share',
    period: 20,
    help: 'Percent of total squared log returns accounted for by the largest absolute move. Near 100 means one bar dominates the volatility estimate.',
    calc(t, n) {
      const v = sq(ret(t))
      return 100 * ratio(t.highest('largest', v, n), t.sum('rv', v, n))
    },
  },
  {
    id: 'log-variance',
    name: 'Realized Log Variance',
    alias: 'Neuberger LV',
    period: 20,
    help: 'Twice the sum of simple returns minus log returns in squared percent. This variance-swap measure gives more weight to positive jumps than equal-sized negative log moves.',
    calc(t, n) {
      const r = ret(t) / 100
      return 20000 * t.sum('log', Math.expm1(r) - r, n)
    },
  },
  {
    id: 'gamma-variance',
    name: 'Realized Gamma Swap Variance',
    period: 20,
    help: 'Squared log returns weighted by each closing price relative to the window’s starting close, in squared percent. Higher price levels carry more weight.',
    calc(t, n) {
      return ratio(t.sum('weighted', sq(ret(t)) * t.b().close, n), t.b(n).close)
    },
  },
]

const jumps = [
  {
    id: 'jump-variation',
    name: 'Realized Jump Variation',
    alias: 'Jump Variance',
    period: 30,
    lines: ['Total', 'Upside', 'Downside'],
    help: 'Positive excess of realized variance over bipower variation, in squared percent. Each side compares its semivariance with half the continuous estimate. Separate zero floors can prevent additivity.',
    calc(t, n) {
      const r = ret(t)
      const up = t.sum('up', sq(max(0, r)), n)
      const down = t.sum('down', sq(min(0, r)), n)
      const base = bv(t, n)
      if (!finite(up + down + base)) return NaN
      return [max(0, up + down - base), max(0, up - base / 2), max(0, down - base / 2)]
    },
  },
  {
    id: 'bns',
    name: 'Barndorff-Nielsen–Shephard Jump Test',
    alias: 'BNS',
    period: 60,
    min: 3,
    levels: [0, 1.645, 2.326],
    help: 'Ratio-form jump statistic comparing realized and bipower variation with tripower quarticity. Large positive scores suggest jumps. Guides use one-sided normal approximations for large samples.',
    calc(t, n) {
      const rv = t.sum('rv', sq(ret(t)), n)
      const continuous = bv(t, n)
      const tq = sq(n) * tripower(t, n, 4 / 3, mu43)
      const correction = max(1, ratio(tq, sq(continuous)))
      return (1 - ratio(continuous, rv)) / sqrt(((sq(PI / 2) + PI - 5) * correction) / n)
    },
  },
  {
    id: 'aj',
    name: 'Aït-Sahalia–Jacod Jump Ratio',
    alias: 'AJ Power Variation',
    period: 60,
    min: 4,
    levels: [1, 2],
    help: 'Fourth-power variation on two-bar returns divided by that on one-bar returns. Uses complete non-overlapping pairs from the newest bar. Near 1 favors jumps, near 2 continuous diffusion in large samples.',
    calc(t, n) {
      const count = n - (n % 2)
      if (t.i < count) return NaN
      let coarse = 0,
        fine = 0
      for (let k = 0; k < count; k += 2) {
        const a = ret(t, k),
          b = ret(t, k + 1)
        coarse += (a + b) ** 4
        fine += a ** 4 + b ** 4
      }
      return ratio(coarse, fine)
    },
  },
  {
    id: 'lee-mykland',
    name: 'Lee–Mykland Local Jump Score',
    alias: 'LM',
    period: 30,
    levels: [-3, 0, 3],
    histogram: true,
    help: 'Current log return in units of local volatility estimated from preceding bipower products with π/2 scaling. Guides mark ±3 local deviations, without multiple-test adjustment.',
    calc(t, n) {
      const prior = t.sma('prior', abs(ret(t, 1) * ret(t, 2)), n - 1)
      return ratio(ret(t), sqrt((PI / 2) * prior))
    },
  },
  {
    id: 'threshold-rv',
    name: 'Truncated Realized Variance',
    alias: 'Threshold RV',
    period: 30,
    lines: ['At or below', 'Above threshold'],
    help: 'Splits squared percent log returns at three times each bar’s preceding 20-bar root mean square return. The second line isolates unusually large moves.',
    calc(t, n) {
      const threshold = 9 * t.sma('baseline', sq(ret(t, 1)), 20)
      const r2 = sq(ret(t))
      const quiet = finite(threshold + r2) ? (r2 <= threshold ? r2 : 0) : NaN
      const small = t.sum('small', quiet, n)
      const large = t.sum('large', r2 - quiet, n)
      return finite(small + large) ? [small, large] : NaN
    },
  },
]

// Stable covariance, including small returns relative to the price level.
function correlation(t, n, pair) {
  if (t.i < n) return NaN
  let mx = 0,
    my = 0,
    xx = 0,
    xy = 0,
    yy = 0
  for (let k = 0; k < n; k++) {
    const [x, y] = pair(t, k)
    const dx = x - mx,
      dy = y - my
    mx += dx / (k + 1)
    my += dy / (k + 1)
    xx += dx * (x - mx)
    yy += dy * (y - my)
    xy += dx * (y - my)
  }
  return min(1, max(-1, ratio(xy, sqrt(xx * yy))))
}

const diagnostics = [
  {
    id: 'persistence',
    name: 'Volatility Persistence',
    period: 40,
    levels: [0],
    help: 'Correlation of adjacent absolute log returns. Positive readings indicate clustering of large or small moves.',
    calc: (t, n) => correlation(t, n, (t, k) => [abs(ret(t, k + 1)), abs(ret(t, k))]),
  },
  {
    id: 'leverage',
    name: 'Volatility Leverage Effect',
    period: 40,
    levels: [0],
    help: 'Correlation of each prior log return with the following squared return. Negative values mean larger moves tend to follow declines.',
    calc: (t, n) => correlation(t, n, (t, k) => [ret(t, k + 1), sq(ret(t, k))]),
  },
  {
    id: 'gap-response',
    name: 'Gap and Intrabar Correlation',
    period: 30,
    levels: [0],
    help: 'Correlation of the opening log gap with the same bar’s open-to-close log move. A negative value indicates gaps tend to reverse.',
    calc(t, n) {
      return correlation(t, n, (t, k) => {
        const { open, close } = t.b(k)
        return [logRatio(open, t.b(k + 1).close), logRatio(close, open)]
      })
    },
  },
  {
    id: 'variance-break',
    name: 'Cumulative Squares Variance Break',
    alias: 'Inclán–Tiao ICSS CUSUM',
    period: 60,
    levels: [1.358],
    help: 'Maximum gap between cumulative squared log-return share and elapsed bar share, scaled by √(N/2). The 1.358 guide assumes independent normal returns with constant variance.',
    calc(t, n) {
      const rv = t.sum('rv', sq(ret(t)), n)
      if (!(rv > 0)) return NaN
      let cumulative = 0,
        largest = 0
      for (let k = 0; k < n - 1; k++) {
        cumulative += sq(ret(t, k))
        largest = max(largest, abs(cumulative / rv - (k + 1) / n))
      }
      return largest * sqrt(n / 2)
    },
  },
  {
    id: 'arch-lm',
    name: 'Engle ARCH Test',
    alias: 'ARCH LM',
    period: 60,
    min: 4,
    levels: [3.841],
    help: 'N times R² from a regression of squared log returns on a constant and one lag. Assumes zero mean returns. The 3.841 guide is the asymptotic 5% chi-square threshold.',
    calc(t, n) {
      const corr = correlation(t, n, (t, k) => [sq(ret(t, k + 1)), sq(ret(t, k))])
      return n * sq(corr)
    },
  },
  {
    id: 'mcleod-li',
    name: 'McLeod–Li Volatility Test',
    alias: 'Ljung–Box Squared Returns',
    period: 60,
    min: 10,
    levels: [11.07],
    help: 'Ljung–Box statistic for five lags of squared log returns, assuming zero mean returns. Above the approximate 5% guide suggests volatility dependence.',
    calc(t, n) {
      if (t.i < n) return NaN
      // An incremental mean preserves identical nonzero squares exactly.
      const centered = []
      let mean = 0,
        total = 0
      for (let k = 0; k < n; k++) {
        const x = sq(ret(t, k))
        centered.push(x)
        mean += (x - mean) / (k + 1)
      }
      for (let k = 0; k < n; k++) {
        centered[k] -= mean
        total += sq(centered[k])
      }
      if (!(total > 0)) return NaN
      let q = 0
      for (let lag = 1; lag <= 5; lag++) {
        let cross = 0
        for (let k = lag; k < n; k++) cross += centered[k] * centered[k - lag]
        q += sq(cross / total) / (n - lag)
      }
      return n * (n + 2) * q
    },
  },
  {
    id: 'sign-bias',
    name: 'Volatility Sign Bias',
    alias: 'Engle–Ng',
    period: 60,
    min: 4,
    levels: [-1.96, 0, 1.96],
    help: 'Regression t-score of squared log returns on a prior decline flag. Positive means larger variance after declines. Uses raw returns without a fitted volatility model.',
    calc(t, n) {
      const r = correlation(t, n, (t, k) => {
        const prior = ret(t, k + 1)
        return [finite(prior) ? Number(prior < 0) : NaN, sq(ret(t, k))]
      })
      return r * sqrt(ratio(n - 2, 1 - sq(r)))
    },
  },
]

// These are fixed-coefficient filters, not parameters fitted to the chart.
// Seed each variance-targeted recursion with one complete rolling window.
function targeted(t, n, update) {
  const x = ret(t)
  const target = t.sma('target', sq(x), n)
  const last = t.prev('forecast')
  const estimate = !finite(target) || !finite(last) ? target : update(last, target, x)
  return sqrt(t.put('forecast', estimate))
}

const models = [
  {
    id: 'ewma',
    name: 'EWMA Volatility',
    alias: 'RiskMetrics',
    help: 'Next-bar percent volatility using fixed decay 0.94 on variance and 0.06 on the latest squared log return. Starts with the first squared return.',
    calc(t) {
      const r2 = sq(ret(t))
      const prior = t.prev('variance')
      return sqrt(t.put('variance', finite(prior) ? 0.94 * prior + 0.06 * r2 : r2))
    },
  },
  {
    id: 'garch',
    name: 'GARCH(1,1) Volatility',
    period: 60,
    help: 'Next-bar percent volatility. Fixed variance weights of 4% on the rolling mean square log return, 6% on the latest square and 90% on the prior forecast.',
    calc: (t, n) => targeted(t, n, (last, target, x) => 0.04 * target + 0.06 * sq(x) + 0.9 * last),
  },
  {
    id: 'gjr-garch',
    name: 'GJR-GARCH Volatility',
    alias: 'Glosten Jagannathan Runkle',
    period: 60,
    help: 'Next-bar percent volatility with stronger response to declines. Fixed variance weights of 4% on rolling mean square return, 90% on prior forecast and 9% on negative or 3% on other squared log returns.',
    calc: (t, n) =>
      targeted(
        t,
        n,
        (last, target, x) => 0.04 * target + (x < 0 ? 0.09 : 0.03) * sq(x) + 0.9 * last,
      ),
  },
  {
    id: 'egarch',
    name: 'Exponential GARCH Volatility',
    alias: 'EGARCH Nelson',
    period: 60,
    help: 'Next-bar percent volatility. Log variance retains 94% and reverts toward rolling mean squared log returns. Standardized shocks capped at ±8 enter with 0.12 on centered magnitude and −0.06 on direction.',
    calc(t, n) {
      return targeted(t, n, (last, target, x) => {
        if (!(last > 0 && target > 0)) return target
        const z = max(-8, min(8, x / sqrt(last)))
        return exp(
          0.94 * log(last) + 0.06 * log(target) + 0.12 * (abs(z) - sqrt(2 / PI)) - 0.06 * z,
        )
      })
    },
  },
  {
    id: 'carr',
    name: 'Conditional Autoregressive Range',
    alias: 'CARR',
    period: 30,
    help: 'Next high-low range estimate in points. Uses fixed weights of 5% on mean range, 15% on the latest range and 80% on the prior estimate. Starts at the rolling mean.',
    calc(t, n) {
      const x = range(t.b())
      const mean = t.sma('mean', x, n)
      const prior = t.prev('estimate')
      return t.put('estimate', finite(prior) ? 0.05 * mean + 0.15 * x + 0.8 * prior : mean)
    },
  },
  {
    id: 'har-rv',
    name: 'Heterogeneous Autoregressive Volatility',
    alias: 'HAR-RV',
    help: 'Next-bar percent volatility from an equal-weight blend of 1-, 5- and 22-bar mean squared log returns. Fixed coefficients let short and longer horizons contribute together.',
    calc(t) {
      const v = sq(ret(t))
      return sqrt((v + t.sma('week', v, 5) + t.sma('month', v, 22)) / 3)
    },
  },
  {
    id: 'qlike',
    name: 'Variance Forecast Loss Difference',
    alias: 'QLIKE',
    period: 30,
    levels: [0],
    help: 'Mean QLIKE loss difference for prior 0.94-decay EWMA versus prior rolling mean square variance forecasts. Negative favors EWMA. Length controls the baseline and loss window.',
    calc(t, n) {
      const v = sq(ret(t))
      const old = t.prev('ewma')
      const baseline = t.prev('baseline')
      t.put('ewma', finite(old) ? 0.94 * old + 0.06 * v : v)
      t.put('baseline', t.sma('average', v, n))
      return t.sma('loss', logRatio(old, baseline) + ratio(v, old) - ratio(v, baseline), n)
    },
  },
  {
    id: 'signature',
    name: 'Volatility Signature Slope',
    period: 40,
    min: 8,
    levels: [0],
    help: 'Log-log slope of per-bar realized variance versus return spacing at 1, 2, 4 and 8 bars. Uses overlapping windows. A negative slope suggests extra variation at finer sampling.',
    calc(t, n) {
      let slope = 0
      for (let j = 0; j < 4; j++) {
        const k = 2 ** j
        const move = logRatio(t.b().close, t.b(k).close)
        const variance = t.sma('scale' + k, sq(move), n - k + 1) / k
        slope += (j - 1.5) * logRatio(variance, 1)
      }
      return slope / (5 * Math.LN2)
    },
  },
]

export default [
  ...ranges,
  ...compression,
  ...estimators,
  ...noise,
  ...variation,
  ...jumps,
  ...diagnostics,
  ...models,
]
