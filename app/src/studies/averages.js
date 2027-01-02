// Each study is a price overlay. A fixed recipe (no period) has no length control.
function average(id, name, alias, period, help, calc, options) {
  return { id, name, alias, ...(period && { period }), help, calc, overlay: true, ...options }
}

const finite = Number.isFinite
const unit = (v) => Math.min(1, Math.max(0, v))
const alpha = (n) => 2 / (n + 1)

// Never feed a warm-up NaN back into a recursive calculation.
function follow(t, price, gain, seed = price) {
  const prior = t.prev('level')
  const value =
    !finite(price) || !finite(gain) ? NaN : finite(prior) ? prior + gain * (price - prior) : seed
  return t.put('level', value)
}

// Absolute CMO / 100 and Kaufman's efficiency ratio are the same statistic.
function efficiency(t, n) {
  const x = t.b().close
  const path = t.sum('path', Math.abs(x - t.b(1).close), n)
  return path === 0 ? 0 : unit(Math.abs(x - t.b(n).close) / path)
}

function fractalAverage(t, n) {
  const half = Math.ceil(n / 2)
  const { high, low, close } = t.b()
  const top = t.highest('high', high, half)
  const bottom = t.lowest('low', low, half)
  const oldTop = t.lag('oldHigh', top, half)
  const oldBottom = t.lag('oldLow', bottom, half)
  const span = Math.max(top, oldTop) - Math.min(bottom, oldBottom)
  const parts = top - bottom + (oldTop - oldBottom)
  // Two disjoint flat halves can have a nonzero joint range (a price step).
  const dimension = parts === 0 ? 1 : Math.log2((2 * parts) / span)
  const gain = Math.exp(-4.6 * unit(dimension - 1))
  return follow(t, close, gain)
}

function directionalAverage(t, n) {
  const delta = t.b().close - t.b(1).close
  const up = t.rma('up', Math.max(delta, 0), n)
  const down = t.rma('down', Math.max(-delta, 0), n)
  const moves = up + down
  const plus = t.rma('plus', moves === 0 ? 0 : up / moves, n)
  const minus = t.rma('minus', moves === 0 ? 0 : down / moves, n)
  const total = plus + minus
  const strength = t.rma('strength', total === 0 ? 0 : Math.abs(plus - minus) / total, n)
  const high = t.highest('max', strength, n)
  const low = t.lowest('min', strength, n)
  const weight = high === low ? strength : (strength - low) / (high - low)
  return follow(t, t.b().close, weight / n)
}

function naturalAverage(t, n) {
  let total = 0,
    weighted = 0
  for (let k = 0; k < n; k++) {
    const x = t.b(k).close,
      y = t.b(k + 1).close
    const move = x > 0 && y > 0 ? Math.abs(Math.log(x / y)) : NaN
    total += move
    weighted += move * (Math.sqrt(k + 1) - Math.sqrt(k))
  }
  return follow(t, t.b().close, total === 0 ? 0 : weighted / total)
}

function trackingAverage(t, n) {
  const x = t.b().close
  const previous = t.prev('level')
  const error = x - (finite(previous) ? previous : x)
  const bias = t.ema('error', error, n)
  const size = t.ema('size', Math.abs(error), n)
  const nextGain = size === 0 ? 0 : unit(Math.abs(bias) / size)
  const gain = t.prev('gain')
  t.put('gain', nextGain)
  return follow(t, x, finite(gain) ? gain : alpha(n))
}

function oneEuro(t, n) {
  // Frequency in cycles per bar. Normalize speed by ATR to keep the gain
  // comparable for instruments quoted in different price units.
  const x = t.b().close
  const speed = t.ema('velocity', x - t.b(1).close, 3)
  const scale = t.rma('scale', t.tr(), n)
  const cutoff = 1 / n + 0.25 * (scale === 0 ? 0 : Math.abs(speed) / scale)
  return follow(t, x, 1 / (1 + 1 / (2 * Math.PI * cutoff)))
}

const adaptive = [
  average(
    'rma',
    'Wilder’s Smoothed Moving Average',
    'RMA SMMA Wilders',
    14,
    'Starts with the mean of N closes. Each new close replaces 1/N of the previous value.',
    (t, n) => t.rma('wilder', t.b().close, n),
  ),
  average(
    'kama',
    'Kaufman Adaptive Moving Average',
    'KAMA',
    10,
    'Starts at the first N-close mean. Squares a blend of 2- and 30-bar EMA speeds, accelerating when net travel approaches total travel.',
    (t, n) => {
      const x = t.b().close
      const seed = t.sma('seed', x, n)
      const er = efficiency(t, n)
      const gain = (alpha(30) + er * (alpha(2) - alpha(30))) ** 2
      return follow(t, x, finite(er) ? gain : 0, seed)
    },
  ),
  average(
    'mcginley',
    'McGinley Dynamic',
    'MD',
    14,
    'Adjusts speed by the fourth power of close divided by the previous line. Uses 0.6 × length and caps the update at the close for sharp drops or a zero crossing.',
    (t, n) => {
      const x = t.b().close
      const prior = t.prev('level')
      const ratio = prior === 0 ? 0 : x / prior
      return follow(t, x, ratio > 0 ? Math.min(1, 1 / (0.6 * n * ratio ** 4)) : 1)
    },
  ),
  average(
    'vidya',
    'Variable Index Dynamic Average',
    'VIDYA',
    14,
    'Chande’s momentum version scales EMA speed by absolute N-bar CMO divided by 100. Balanced moves hold the line still.',
    (t, n) => follow(t, t.b().close, alpha(n) * efficiency(t, n)),
  ),
  average(
    'vidya-1992',
    'Chande VIDYA (1992)',
    'Volatility Ratio Average',
    9,
    'The original volatility approach uses 0.2 × N-bar close deviation divided by 30-bar deviation. Gain is capped at one.',
    (t, n) => {
      const x = t.b().close
      const short = t.sd('short', x, n)
      const long = t.sd('long', x, 30)
      return follow(t, x, long === 0 ? 0 : unit((0.2 * short) / long))
    },
    { max: 29 },
  ),
  average(
    'frama',
    'Fractal Adaptive Moving Average',
    'FRAMA',
    16,
    'Compares the high–low ranges of two halves with the full range. Overlapping ranges slow the line. Uses closes, exponent −4.6 and rounds odd lengths up.',
    fractalAverage,
    { min: 4 },
  ),
  average(
    'vhf-ma',
    'Vertical Horizontal Adaptive Average',
    'VHF MA',
    28,
    'Squares the ratio of the closing range to total travel across N closes. Directional runs get the most weight.',
    (t, n) => {
      const x = t.b().close
      const span = t.highest('high', x, n) - t.lowest('low', x, n)
      const path = t.sum('moves', Math.abs(x - t.b(1).close), n - 1)
      return follow(t, x, path === 0 ? 0 : unit(span / path) ** 2)
    },
    { min: 3 },
  ),
  average(
    'trama',
    'Trend Regularity Adaptive Moving Average',
    'TRAMA',
    50,
    'The squared fraction of bars breaking the previous N-bar high or low controls how fast the line follows price.',
    (t, n) => {
      const { high, low, close } = t.b()
      const top = t.highest('high', t.b(1).high, n)
      const bottom = t.lowest('low', t.b(1).low, n)
      const event = finite(top + bottom + high + low) ? Number(high > top || low < bottom) : NaN
      const rate = t.sma('rate', event, n)
      return follow(t, close, rate ** 2)
    },
  ),
  average(
    'adxvma',
    'Directional Movement Variable Average',
    'ADXVMA',
    6,
    'Smooths up and down close changes into a directional strength index. Its position in the recent range sets a gain up to 1/N. Steady strength uses its own value.',
    directionalAverage,
  ),
  average(
    'cma',
    'Uhl Corrected Moving Average',
    'CMA',
    35,
    'Tracks the simple mean only when it moves over one window standard deviation from the line. Larger displacements receive more weight.',
    (t, n) => {
      const x = t.b().close
      const mean = t.sma('mean', x, n)
      const sd = t.sd('sd', x, n)
      const distance = Math.abs(mean - t.prev('level'))
      return follow(t, mean, distance > sd ? 1 - (sd / distance) ** 2 : 0)
    },
  ),
  average(
    'ver-ma',
    'Bryant Variable Efficiency Average',
    'VER MA',
    14,
    'Uses Bryant’s variable efficiency ratio with trend parameter +1. EMA speed is multiplied by (efficiency + 0.5) squared, capped at one.',
    (t, n) => follow(t, t.b().close, unit(alpha(n) * (efficiency(t, n) + 0.5) ** 2)),
  ),
  average(
    'aema',
    'Apirine Adaptive Exponential Average',
    'AEMA',
    20,
    'Speeds up the EMA near either edge of the N-bar high–low range. The close at an extreme doubles the usual gain, capped at one.',
    (t, n) => {
      const { high, low, close } = t.b()
      const top = t.highest('high', high, n)
      const bottom = t.lowest('low', low, n)
      const edge = top === bottom ? 0 : Math.abs(close - bottom - (top - close)) / (top - bottom)
      return follow(t, close, unit(alpha(n) * (1 + edge)))
    },
  ),
  average(
    'vama',
    'Volatility Adjusted Moving Average',
    'VAMA',
    50,
    'Offsets the EMA by the midpoint of the highest and lowest close deviations over N bars. A one-sided price shock shifts the baseline.',
    (t, n) => {
      const x = t.b().close
      const mean = t.ema('mean', x, n)
      const high = t.highest('high', x - mean, n)
      const low = t.lowest('low', x - mean, n)
      return mean + (high + low) / 2
    },
  ),
  average(
    'nma',
    'Sloman Natural Moving Average',
    'NMA',
    20,
    'Recent absolute log returns increase the gain more than old moves, using successive square-root differences. Requires positive prices.',
    naturalAverage,
  ),
  average(
    'arrses',
    'Trigg–Leach Adaptive Smoothing',
    'ARRSES',
    10,
    'Uses the ratio of smoothed signed error magnitude to smoothed absolute error as the next gain. Persistent forecast misses speed up the line.',
    trackingAverage,
  ),
  average(
    'one-euro',
    'One Euro Filter',
    '1€',
    20,
    'Low-pass filter with a minimum cutoff of 1/N cycles per bar. Adds 0.25 times the absolute three-bar EMA of price change divided by Wilder ATR.',
    oneEuro,
  ),
  average(
    'dynamic-sma',
    'Volatility Adaptive Window Average',
    'Dynamic SMA',
    14,
    'Applies Chande and Kroll’s dynamic momentum lookback to a simple mean. Five-bar volatility above its ten-bar average shortens the window. Length ranges from half to twice N.',
    (t, n) => {
      const sd = t.sd('volatility', t.b().close, 5)
      const normal = t.sma('normal', sd, 10)
      if (!finite(normal)) return NaN
      const ratio = sd === 0 ? (normal === 0 ? 1 : 2) : normal / sd
      const length = Math.max(2, Math.round(n * Math.max(0.5, Math.min(2, ratio))))
      let sum = 0
      for (let k = 0; k < length; k++) sum += t.b(k).close
      return sum / length
    },
  ),
]

// Cascading three generalized DEMA stages gives the six-pole Tillson T3.
function tillson(t, n) {
  let x = t.b().close
  for (let i = 0; i < 3; i++) {
    const first = t.ema('a' + i, x, n)
    const second = t.ema('b' + i, first, n)
    x = first + 0.7 * (first - second)
  }
  return x
}

function tema(t, key, x, n) {
  const first = t.ema(key + '1', x, n)
  const second = t.ema(key + '2', first, n)
  const third = t.ema(key + '3', second, n)
  return third + 3 * (first - second)
}

function linearMean(t, n) {
  let sum = 0
  for (let k = 0; k < n; k++) sum += (n - k) * t.b(k).close
  return (sum * 2) / (n * (n + 1))
}

function tripleHull(t, n) {
  const x =
    3 * linearMean(t, Math.floor(n / 3)) - linearMean(t, Math.floor(n / 2)) - linearMean(t, n)
  const values = t.prev('buffer', [])
  const next = [x, ...values.slice(0, n - 1)]
  t.put('buffer', next)
  if (next.length < n) return NaN
  let sum = 0
  for (let k = 0; k < n; k++) sum += (n - k) * next[k]
  return (sum * 2) / (n * (n + 1))
}

const lowLag = [
  average(
    'zlema',
    'Zero Lag Exponential Moving Average',
    'ZLEMA',
    20,
    'Feeds the EMA the close plus its change since floor((N − 1) / 2) bars ago. Can overshoot after gaps.',
    (t, n) => t.ema('lead', 2 * t.b().close - t.b(Math.floor((n - 1) / 2)).close, n),
    { min: 3 },
  ),
  average(
    't3',
    'Tillson T3 Moving Average',
    'T3',
    5,
    'Three generalized double-EMA stages with a fixed factor of 0.7 smooth small changes while compensating for lag.',
    tillson,
  ),
  average(
    'rema',
    'Regularized Exponential Moving Average',
    'REMA',
    20,
    'Balances an EMA update with the continuation of the previous slope. A regularization weight of 0.5 resists sudden changes of direction.',
    (t, n) => {
      const x = t.b().close
      const prior = t.prev('level')
      const older = t.prev('older')
      t.put('older', prior)
      const momentum = finite(older) ? prior - older : 0
      return t.put(
        'level',
        finite(prior) ? prior + (alpha(n) * (x - prior) + 0.5 * momentum) / 1.5 : x,
      )
    },
  ),
  average(
    'ahrens',
    'Ahrens Moving Average',
    'AHMA',
    20,
    'Adds 1/N of the gap between the close and the midpoint of the previous and N-bars-ago averages. Starts from the first close.',
    (t, n) => {
      const x = t.b().close
      const prior = t.prev('level')
      const older = t.lag('old', prior, n - 1)
      const count = t.put('count', finite(x) ? t.prev('count', 0) + 1 : 0)
      const reference = count > n ? (older + prior) / 2 : prior
      return t.put('level', finite(prior) ? prior + (x - reference) / n : x)
    },
  ),
  average(
    'ehma',
    'Exponential Hull Moving Average',
    'EHMA',
    24,
    'Smooths twice the half-length EMA minus the full EMA with an EMA of rounded square-root length. The exponential stages retain older moves.',
    (t, n) => {
      const x = t.b().close
      const fast = t.ema('fast', x, Math.floor(n / 2))
      const slow = t.ema('slow', x, n)
      return t.ema('finish', 2 * fast - slow, Math.round(Math.sqrt(n)))
    },
    { min: 4 },
  ),
  average(
    'thma',
    'Triple Hull Moving Average',
    'THMA',
    18,
    'Combines linear weighted means of one-third, half and full length with coefficients 3, −1 and −1. A full-length weighted mean smooths the result.',
    tripleHull,
    { min: 6 },
  ),
  average(
    'zltema',
    'Zero Lag Triple Exponential Average',
    'ZLTEMA',
    20,
    'Adds the difference between a triple exponential average and its second pass back to the first pass. Sharp turns can overshoot.',
    (t, n) => {
      const first = tema(t, 'first', t.b().close, n)
      return 2 * first - tema(t, 'second', first, n)
    },
  ),
  average(
    'dma',
    'Brown Double Moving Average',
    'DMA',
    10,
    'Estimates the current level of a linear trend by doubling the simple mean and subtracting a second simple mean of it. Needs 2N − 1 bars.',
    (t, n) => {
      const first = t.sma('first', t.b().close, n)
      return 2 * first - t.sma('second', first, n)
    },
  ),
  average(
    'dsema',
    'Double Smoothed Exponential Average',
    'DSEMA',
    10,
    'Applies an EMA twice in series with no lag correction. The two stages damp rapid reversals and give the most weight to intermediate bars.',
    (t, n) => t.ema('second', t.ema('first', t.b().close, n), n),
  ),
]

// Build normalized weights once per stream, in chronological order.
// The filters below always plot on the last bar, even for symmetric weights.
function weighted(makeWeights) {
  return (t, n) => {
    let weights = t.prev('weights', null)
    if (!weights) {
      const raw = makeWeights(n)
      const total = raw.reduce((sum, w) => sum + w, 0)
      weights = raw.map((w) => w / total)
    }
    t.put('weights', weights)
    if (t.i + 1 < weights.length) return NaN
    let value = 0
    for (let i = 0; i < weights.length; i++) value += weights[i] * t.b(weights.length - i - 1).close
    return value
  }
}

function fibonacci(n) {
  const weights = [1, 1]
  for (let i = 2; i < n; i++) weights.push(weights[i - 1] + weights[i - 2])
  return weights
}

function binomial(n) {
  const row = [1]
  for (let i = 1; i < n; i++) row.push((row[i - 1] * (n - i)) / i)
  return row
}

function henderson(n) {
  const half = Math.floor(n / 2)
  const b = (half + 2) ** 2
  return Array.from({ length: 2 * half + 1 }, (_, i) => {
    const k2 = (i - half) ** 2
    return ((half + 1) ** 2 - k2) * (b - k2) * ((half + 3) ** 2 - k2) * (3 * b - 16 - 11 * k2)
  })
}

function timeAverage(t, n) {
  // Left endpoint integration: price at the current timestamp has no
  // elapsed time yet. No assumed candle duration is needed.
  const dt = t.b().time - t.b(1).time
  const area = t.sum('area', dt > 0 ? t.b(1).close * dt : NaN, n)
  return finite(t.b().close) ? area / (t.b().time - t.b(n).time) : NaN
}

function inverseVariance(t, n) {
  const x = t.b().close
  const sd = t.sd('sd', x - t.b(1).close, 5)
  const w = sd === 0 ? 0 : 1 / (sd * sd)
  const weight = t.sum('weight', w, n)
  const value = t.sum('value', w * x, n)
  const exact = t.sum('zero', Number(sd === 0), n)
  const exactValue = t.sum('zeroValue', sd === 0 ? x : 0, n)
  if (!finite(weight)) return NaN
  return exact > 0 ? exactValue / exact : value / weight
}

const weightedMeans = [
  average(
    'alma',
    'Arnaud Legoux Moving Average',
    'ALMA',
    9,
    'Gaussian weights peak toward the most recent close. Uses offset 0.85 without rounding the center, and sigma 6.',
    weighted((n) =>
      Array.from({ length: n }, (_, i) => Math.exp(-0.5 * (((i - 0.85 * (n - 1)) * 6) / n) ** 2)),
    ),
  ),
  average(
    'tma',
    'Triangular Moving Average',
    'TMA TRIMA',
    20,
    'Weights the center of the trailing N closes most. Even lengths have a two-bar peak. The line stays on the latest bar.',
    (t, n) => t.sma('outer', t.sma('inner', t.b().close, Math.ceil(n / 2)), Math.floor(n / 2) + 1),
    { min: 3 },
  ),
  average(
    'fwma',
    'Fibonacci Weighted Moving Average',
    'FWMA',
    10,
    'Uses successive Fibonacci weights starting with 1, 1 at the oldest closes. The latest close receives the largest weight.',
    weighted(fibonacci),
    { min: 3 },
  ),
  average(
    'pwma',
    'Pascal Weighted Moving Average',
    'PWMA',
    10,
    'Uses the N coefficients of a row of Pascal’s triangle. Binomial weights strongly suppress alternating price moves.',
    weighted(binomial),
    { min: 3 },
  ),
  average(
    'sinwma',
    'Sine Weighted Moving Average',
    'SINWMA',
    14,
    'Weights N closes by a half sine wave sampled inside its endpoints. Both ends taper gradually toward zero.',
    weighted((n) => Array.from({ length: n }, (_, i) => Math.sin((Math.PI * (i + 1)) / (n + 1)))),
    { min: 3 },
  ),
  average(
    'spencer',
    'Spencer 15-Point Moving Average',
    'Spencer MA',
    undefined,
    'Classical symmetric trend filter with small negative outer weights. Estimates the trend seven bars ago and plots it when all 15 observations are known.',
    weighted(() => [-3, -6, -5, 3, 21, 46, 67, 74, 67, 46, 21, 3, -5, -6, -3]),
  ),
  average(
    'henderson',
    'Henderson Moving Average',
    'Henderson MA',
    13,
    'Smooths irregular moves while preserving cubic trends at the center of the window. Plots on the last bar, rounding even lengths up to odd.',
    weighted(henderson),
    { min: 5, max: 249 },
  ),
  average(
    'rwma',
    'Range Weighted Moving Average',
    'RWMA',
    20,
    'Weights each close by its candle’s high–low range. Falls back to the simple mean if all candles have zero range.',
    (t, n) => {
      const { high, low, close } = t.b()
      const weight = high - low
      const total = t.sum('total', weight, n)
      const sum = t.sum('sum', close * weight, n)
      const mean = t.sma('mean', close, n)
      return total === 0 ? mean : sum / total
    },
  ),
  average(
    'ivwma',
    'Inverse Variance Weighted Average',
    'IVWMA',
    20,
    'Favors quiet intervals using inverse five-bar variance of price changes. If any variance is zero, averages those closes alone.',
    inverseVariance,
  ),
  average(
    'twap',
    'Rolling Time Weighted Average Price',
    'TWAP',
    20,
    'Holds each previous close until the next timestamp, including market gaps. Averages the last N completed intervals in proportion to elapsed seconds.',
    timeAverage,
  ),
  average(
    'gma',
    'Geometric Moving Average',
    'GMA',
    20,
    'Exponentiates the average log close. Doubling and halving have equal and opposite effects. Requires positive prices.',
    (t, n) => Math.exp(t.sma('logs', t.b().close > 0 ? Math.log(t.b().close) : NaN, n)),
  ),
  average(
    'harmonic',
    'Harmonic Moving Average',
    'Harmonic Mean',
    20,
    'The effective price for buying the same cash amount each bar. Lower prices have more influence. Requires positive closes.',
    (t, n) => 1 / t.sma('inverse', t.b().close > 0 ? 1 / t.b().close : NaN, n),
  ),
  average(
    'qma',
    'Quadratic Moving Average',
    'QMA RMS',
    20,
    'Root mean square of nonnegative closes. Emphasizes price spikes, with a larger premium over the simple mean during volatile periods.',
    (t, n) => Math.sqrt(t.sma('power', t.b().close >= 0 ? t.b().close ** 2 : NaN, n)),
  ),
]

const ascending = (a, b) => a - b
function quantile(values, p) {
  const pos = (values.length - 1) * p
  const i = Math.floor(pos)
  return values[i] + (pos - i) * (values[Math.ceil(pos)] - values[i])
}
const median = (values) => quantile(values, 0.5)

function ordered(read) {
  return (t, n) => {
    if (t.i + 1 < n) return NaN
    const values = []
    for (let k = 0; k < n; k++) {
      const x = t.b(k).close
      if (!finite(x)) return NaN
      values.push(x)
    }
    return read(values.sort(ascending), n, t.b().close)
  }
}

function mad(values, center) {
  return median(values.map((x) => Math.abs(x - center)).sort(ascending))
}

function biweight(values) {
  const center = median(values)
  const scale = 6 * mad(values, center)
  if (scale === 0) return center
  let sum = 0,
    total = 0
  for (const x of values) {
    const u = (x - center) / scale
    if (Math.abs(u) >= 1) continue
    const weight = (1 - u * u) ** 2
    sum += weight * (x - center)
    total += weight
  }
  return center + sum / total
}

function huber(values) {
  let center = median(values)
  const limit = 1.345 * 1.4826 * mad(values, center)
  if (limit === 0) return center
  // Newton steps for the zero of the sum of clipped deviations.
  for (let pass = 0; pass < 8; pass++) {
    let residual = 0,
      inside = 0
    for (const x of values) {
      const delta = x - center
      if (Math.abs(delta) <= limit) inside++
      residual += Math.min(limit, Math.max(-limit, delta))
    }
    if (!inside || Math.abs(residual) < limit * 1e-10) break
    center += residual / inside
  }
  return center
}

function halfSampleMode(values, n) {
  let start = 0
  while (n > 3) {
    const half = Math.ceil(n / 2)
    let best = start
    for (let i = start + 1; i <= start + n - half; i++) {
      if (values[i + half - 1] - values[i] < values[best + half - 1] - values[best]) best = i
    }
    start = best
    n = half
  }
  const a = values[start],
    b = values[start + 1],
    c = values[start + 2]
  if (n === 2 || b - a < c - b) return (a + b) / 2
  return b - a > c - b ? (b + c) / 2 : b
}

function medianOfMeans(t, n) {
  if (t.i + 1 < n) return NaN
  const blocks = []
  for (let i = 0; i < 5; i++) {
    const from = Math.floor((i * n) / 5)
    const to = Math.floor(((i + 1) * n) / 5)
    let sum = 0
    for (let k = from; k < to; k++) sum += t.b(k).close
    if (!finite(sum)) return NaN
    blocks.push(sum / (to - from))
  }
  return median(blocks.sort(ascending))
}

// These short running medians are applied to derived series. Sort copies
// only, since the chronological samples must survive the next preview.
function runningMedian(t, key, x, n) {
  const window = [x, ...t.prev(key, []).slice(0, n - 1)]
  t.put(key, window)
  if (window.length !== n || !window.every(finite)) return NaN
  return median(window.slice().sort(ascending))
}

function smooth4253(t) {
  const four = runningMedian(t, 'four', t.b().close, 4)
  const two = runningMedian(t, 'two', four, 2)
  const five = runningMedian(t, 'five', two, 5)
  const three = runningMedian(t, 'three', five, 3)
  return (three + 2 * t.lag('middle', three, 1) + t.lag('oldest', three, 2)) / 4
}

const robust = [
  average(
    'median',
    'Moving Median',
    'Median Filter',
    15,
    'Middle close in sorted order. Even windows average the middle pair. A brief spike has limited influence.',
    ordered(median),
    { min: 3 },
  ),
  average(
    'trimean',
    'Tukey Trimean',
    'Trimean',
    20,
    'Blends the median with each interpolated quartile in weights 2, 1 and 1. Tracks the middle half of recent prices.',
    ordered((v) => (quantile(v, 0.25) + 2 * median(v) + quantile(v, 0.75)) / 4),
    { min: 4 },
  ),
  average(
    'trimmed',
    'Trimmed Moving Average',
    'Trimmed Mean',
    20,
    'Discards the lowest and highest 10% of closes, rounding each count down. Averages the remaining prices.',
    ordered((v, n) => {
      const cut = Math.floor(n / 10)
      let sum = 0
      for (let i = cut; i < n - cut; i++) sum += v[i]
      return sum / (n - 2 * cut)
    }),
    { min: 10 },
  ),
  average(
    'winsorized',
    'Winsorized Moving Average',
    'Winsorized Mean',
    20,
    'Replaces each outer 10% of closes with its nearest retained price before averaging. Counts round down.',
    ordered((v, n) => {
      const cut = Math.floor(n / 10)
      let sum = 0
      for (const x of v) sum += Math.max(v[cut], Math.min(x, v[n - 1 - cut]))
      return sum / n
    }),
    { min: 10 },
  ),
  average(
    'biweight',
    'Tukey Biweight Average',
    'Bisquare',
    21,
    'Downweights prices far from the median. Prices at least six median absolute deviations away receive no weight. Zero spread returns the median.',
    ordered(biweight),
    { min: 3 },
  ),
  average(
    'huber',
    'Huber Moving Average',
    'Huber Location',
    21,
    'Fits a center with capped influence beyond 1.345 robust standard deviations. Uses 1.4826 times median absolute deviation and up to eight iterations.',
    ordered(huber),
    { min: 3 },
  ),
  average(
    'hodges-lehmann',
    'Hodges–Lehmann Moving Average',
    'Pseudomedian',
    9,
    'Median of all unordered pairs’ mean closes, including each close paired with itself. Resists isolated gaps.',
    ordered((v, n) => {
      const pairs = []
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) pairs.push((v[i] + v[j]) / 2)
      return median(pairs.sort(ascending))
    }),
    { min: 3, max: 21 },
  ),
  average(
    'hampel',
    'Hampel Filter',
    'Hampel Identifier',
    11,
    'Keeps the current close unless it lies more than three robust standard deviations from the trailing median. Replaces spikes with the median. Scale is 1.4826 × MAD.',
    ordered((v, n, x) => {
      const center = median(v)
      return Math.abs(x - center) > 3 * 1.4826 * mad(v, center) ? center : x
    }),
    { min: 3 },
  ),
  average(
    'hsm',
    'Half-Sample Mode',
    'HSM',
    25,
    'Repeatedly narrows to the tightest half of recent closes to locate the densest price cluster. Equal-width intervals favor the lower one.',
    ordered(halfSampleMode),
    { min: 4 },
  ),
  average(
    'median-means',
    'Median of Means',
    'MoM Estimate',
    25,
    'Splits N bars as evenly as possible into five consecutive blocks. Takes the median of the five block averages to resist short bursts.',
    medianOfMeans,
    { min: 10 },
  ),
  average(
    '4253h',
    '4253H Resistant Smoother',
    'Running Medians',
    undefined,
    'Applies running medians of length 4, 2, 5 and 3, then a 1–2–1 weighted mean. The result appears six bars after its center.',
    smooth4253,
  ),
]

function rangeFilter(t, n) {
  const x = t.b().close
  const movement = t.ema('move', Math.abs(x - t.b(1).close), n)
  const radius = 3 * t.ema('range', movement, 2 * n - 1)
  const prior = t.prev('level')
  const filtered = finite(prior + radius) ? Math.min(x + radius, Math.max(x - radius, prior)) : x
  t.put('level', filtered)
  return finite(radius) ? filtered : NaN
}

function dampedHolt(t, n) {
  const x = t.b().close
  const prior = t.prev('level')
  const slope = 0.9 * t.prev('slope', 0)
  const error = finite(prior) ? x - (prior + slope) : 0
  const change = alpha(n) * error
  t.put('slope', finite(prior + x) ? slope + 0.1 * change : 0)
  return t.put('level', finite(prior) ? prior + slope + change : x)
}

function holtWinters(t, n) {
  const x = t.b().close
  const last = t.prev('motion', null)
  const a = alpha(n),
    b = a / 2
  let next = null
  if (finite(x) && last) {
    const predicted = last.level + last.speed + 0.5 * last.accel
    const level = predicted + a * (x - predicted)
    const speed = (1 - b) * (last.speed + last.accel) + b * (level - last.level)
    const accel = (1 - b) * last.accel + b * (speed - last.speed)
    next = { level, speed, accel }
  } else if (finite(x)) {
    next = { level: x, speed: 0, accel: 0 }
  }
  t.put('motion', next)
  return next ? next.level + next.speed + 0.5 * next.accel : NaN
}

function brown(t, n) {
  const first = t.ema('first', t.b().close, n)
  const second = t.ema('second', first, n)
  const third = t.ema('third', second, n)
  const a = alpha(n)
  const level = third + 3 * (first - second)
  const advance = (3 - 2 * a) * (first - second) - (2 - a) * (second - third)
  return level + (a * advance) / (1 - a) ** 2
}

function kuwahara(t, n) {
  const x = t.b().close
  const mean = t.sma('mean', x, n)
  const sd = t.sd('sd', x, n)
  const oldMean = t.lag('oldMean', mean, n - 1)
  const oldSd = t.lag('oldSd', sd, n - 1)
  if (!finite(sd + oldSd)) return NaN
  return sd <= oldSd ? mean : oldMean
}

function medianHybrid(t, n) {
  const recent = t.sma('recent', t.b().close, n)
  const middle = t.b(n).close
  const old = t.sma('old', t.b(n + 1).close, n)
  return Math.max(Math.min(old, recent), Math.min(middle, Math.max(old, recent)))
}

function cumulative(t) {
  const x = t.b().close
  const previous = t.prev('level')
  const count = t.put('count', finite(x) ? t.prev('count', 0) + 1 : 0)
  return t.put('level', count > 1 ? previous + (x - previous) / count : x)
}

const filters = [
  average(
    'range-filter',
    'Range Filter',
    'Range Filter MA',
    20,
    'Holds the line until price moves more than three smoothed absolute changes away. Smooths with consecutive N and 2N − 1 EMAs.',
    rangeFilter,
  ),
  average(
    'holt',
    'Damped Holt Smoothing',
    'Holt Linear',
    12,
    'Updates the level at EMA speed and the slope with weight 0.1. Carries 90% of the slope into the next bar to limit extrapolation.',
    dampedHolt,
  ),
  average(
    'hwma',
    'Holt–Winters Moving Average',
    'HWMA',
    9,
    'Projects one bar from smoothed level, velocity and acceleration. Uses EMA gain for level and half that gain for velocity and acceleration. No seasonal term.',
    holtWinters,
  ),
  average(
    'brown',
    'Brown Quadratic Smoothing',
    'Triple Exponential Forecast',
    12,
    'Three EMA passes estimate a local quadratic trend. Plots its one-bar forecast on the bar that made it. Rapid turns can overshoot.',
    brown,
    { min: 5 },
  ),
  average(
    'kuwahara',
    'Kuwahara Filter',
    'Edge Preserving Smoother',
    7,
    'Compares two N-bar windows sharing their middle boundary bar. Uses the mean of the quieter window, preferring the recent one on ties. Delay is N − 1 bars.',
    kuwahara,
  ),
  average(
    'median-hybrid',
    'FIR Median Hybrid Filter',
    'FMH',
    5,
    'Takes the median of a center close and the N-bar means on either side. Preserves step changes with an N-bar reporting delay.',
    medianHybrid,
  ),
  average(
    'cumulative',
    'Cumulative Moving Average',
    'Running Mean',
    undefined,
    'Equal-weight mean of closes since the start of the loaded history. Each new price has progressively less influence. A missing close restarts the count.',
    cumulative,
  ),
]

function guppy(t) {
  const x = t.b().close
  const group = (lengths) => lengths.map((n) => t.ema('ema' + n, x, n))
  const fast = group([3, 5, 8, 10, 12, 15])
  const slow = group([30, 35, 40, 45, 50, 60])
  return finite(x)
    ? [Math.max(...fast), Math.min(...fast), Math.max(...slow), Math.min(...slow)]
    : NaN
}

function rainbow(t) {
  let x = t.b().close
  let high = -Infinity,
    low = Infinity,
    sum = 0
  for (let i = 0; i < 10; i++) {
    x = t.sma('layer' + i, x, 2)
    high = Math.max(high, x)
    low = Math.min(low, x)
    sum += x
  }
  return finite(sum) ? [sum / 10, high, low] : NaN
}

const ensembles = [
  average(
    'gmma',
    'Guppy Multiple Moving Average Ribbons',
    'GMMA Ribbons',
    undefined,
    'Outlines the short EMA group (3, 5, 8, 10, 12, 15) and long group (30, 35, 40, 45, 50, 60). Watch for separation or compression of the two ribbons.',
    guppy,
    { lines: ['Fast high', 'Fast low', 'Slow high', 'Slow low'] },
  ),
  average(
    'rainbow',
    'Widner Rainbow Moving Average',
    'Rainbow MA',
    undefined,
    'Mean and outer edges of ten successive two-bar simple averages. The ribbon widens as fast layers pull away from slow ones.',
    rainbow,
    { lines: ['Mean', 'High', 'Low'] },
  ),
  average(
    'fibonacci-ema',
    'Fibonacci EMA Composite',
    'Fibonacci Ribbon Mean',
    undefined,
    'Equally blends EMAs with Fibonacci lengths 2, 3, 5, 8, 13, 21, 34 and 55. Short horizons respond quickly while long horizons retain earlier moves.',
    (t) => {
      let sum = 0
      for (const n of [2, 3, 5, 8, 13, 21, 34, 55]) sum += t.ema('ema' + n, t.b().close, n)
      return sum / 8
    },
  ),
]

export default [...adaptive, ...lowLag, ...weightedMeans, ...robust, ...filters, ...ensembles]
