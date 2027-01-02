// The newest observation has age zero. Every curve contributes just its
// right endpoint. A forecast for the current bar uses offset 1 throughout.
const finite = Number.isFinite
const logPrice = (p) => (p > 0 ? Math.log(p) : NaN)
const zero = { levels: [0] }
const price = { overlay: true }
const channel = { ...price, lines: ['Fit', 'Upper', 'Lower'] }
const symmetric = (center, width) =>
  finite(center) && finite(width) ? [center, center + width, center - width] : NaN

function study(id, name, help, calc, options) {
  return { id, name, help, period: 30, min: 3, calc, ...options }
}

// Subtract a local reference price first. This keeps small tick variations
// on a large index out of the cancellation in sum(y^2) - sum(y)^2 / n.
function trend(t, n, start = 0, field = 'close', log = false) {
  const h = (n - 1) / 2
  const xx = (n * (n * n - 1)) / 12
  const last = t.b(start)[field]
  const base = log ? logPrice(last) : last
  let sum = 0,
    xy = 0,
    yy = 0
  for (let k = 0; k < n; k++) {
    const p = t.b(start + k)[field]
    const y = (log ? logPrice(p) : p) - base
    sum += y
    xy += (h - k) * y
    yy += y * y
  }
  const mean = sum / n
  const slope = xy / xx
  const sst = Math.max(0, yy - sum * mean)
  const sse = residualSS(sst, slope * xy)
  return { base, h, mean, xx, slope, sst, sse, end: base + (mean + h * slope) }
}

function residualSS(total, explained) {
  const diff = total - explained
  return diff <= 1e-12 * total ? 0 : diff
}

const residual = (t, f, k) => t.b(k).close - f.base - (f.mean + (f.h - k) * f.slope)
const leverage = (f, n, k) => 1 / n + (f.h - k) ** 2 / f.xx
const stderr = (f, n) => Math.sqrt(f.sse / (n - 2))
const rSquared = (f) => (f.sst === 0 ? 0 : 1 - f.sse / f.sst)

function linearStudy(id, name, help, read, options) {
  return study(
    id,
    name,
    help,
    (t, n) => {
      if (t.i + 1 < n) return NaN
      const f = trend(t, n)
      return finite(f.sse) ? read(f, n, t) : NaN
    },
    options,
  )
}

// Weighted, centered cross-products for one or two predictors plus intercept.
// Zero weights drop observations. If predictor two adds no rank, use one.
class Moments {
  w = 0
  x = 0
  y = 0
  z = 0
  xx = 0
  xy = 0
  yy = 0
  xz = 0
  yz = 0
  zz = 0

  add(x, y, z = 0, w = 1) {
    if (w === 0) return
    const dx = x - this.x,
      dy = y - this.y,
      dz = z - this.z
    const next = this.w + w
    const scale = w * (this.w / next)
    this.xx += scale * dx * dx
    this.xy += scale * dx * dy
    this.yy += scale * dy * dy
    this.xz += scale * dx * dz
    this.yz += scale * dy * dz
    this.zz += scale * dz * dz
    this.x += (w / next) * dx
    this.y += (w / next) * dy
    this.z += (w / next) * dz
    this.w = next
  }

  solve() {
    if (this.xx === 0 && this.zz > 0) {
      const b = this.yz / this.zz
      return { a: 0, b, c: this.y - b * this.z }
    }
    const det = this.xx * this.zz - this.xz ** 2
    const b = det > 1e-10 * this.xx * this.zz ? (this.yz * this.xx - this.xy * this.xz) / det : 0
    const a = this.xx === 0 ? 0 : (this.xy - b * this.xz) / this.xx
    return { a, b, c: this.y - a * this.x - b * this.z }
  }
}

function weightedLine(t, n, weight, quadratic = false) {
  const m = new Moments()
  const ref = t.b().close
  for (let k = 0; k < n; k++) {
    m.add(-k, t.b(k).close - ref, quadratic ? k * k : 0, weight(k))
  }
  const { a, c } = m.solve()
  return { slope: a, end: m.xx > 0 ? ref + c : NaN }
}

function projection(t, n) {
  const high = trend(t, n, 0, 'high').slope
  const low = trend(t, n, 0, 'low').slope
  let upper = -Infinity,
    lower = Infinity
  for (let k = 0; k < n; k++) {
    const b = t.b(k)
    upper = Math.max(upper, b.high + k * high)
    lower = Math.min(lower, b.low + k * low)
  }
  return { upper, lower }
}

function forecast(t, n) {
  const f = trend(t, n, 1)
  return f.end + f.slope
}

const linear = [
  linearStudy(
    'linear',
    'Linear Regression',
    'Current endpoint of the least-squares line through the last N closes. Each closed bar retains its own fit.',
    (f) => f.end,
    { ...price, alias: 'LSMA Least Squares Moving Average', min: 2 },
  ),
  linearStudy(
    'tsf',
    'Time Series Forecast',
    'Extends the current linear fit one bar ahead. The estimate for the next close is drawn on the bar that made it.',
    (f) => f.end + f.slope,
    { ...price, alias: 'TSF', min: 2 },
  ),
  linearStudy(
    'slope',
    'Linear Regression Slope',
    'Fitted change in price points per bar. Positive slopes point up.',
    (f) => f.slope,
    { ...zero, alias: 'LRS' },
  ),
  linearStudy(
    'r-squared',
    'Linear Regression R²',
    'Fraction of close variation explained by a straight time trend, from 0 to 1. Flat windows read zero.',
    (f) => rSquared(f),
    { levels: [0.5], alias: 'R2 Coefficient of Determination' },
  ),
  linearStudy(
    'standard-error',
    'Standard Error of Regression',
    'Typical distance from a linear trend in points, using N − 2 residual degrees of freedom.',
    stderr,
    { alias: 'STEYX' },
  ),
  study(
    'forecast-oscillator',
    'Chande Forecast Oscillator',
    'Actual close minus the one-bar forecast made at the prior close, as a percentage of the current close. Positive values beat the forecast.',
    (t, n) => {
      const p = t.b().close
      return p === 0 ? NaN : (100 * (p - forecast(t, n))) / p
    },
    { ...zero, histogram: true, alias: 'CFO' },
  ),
  study(
    'studentized',
    'Studentized Forecast Error',
    'Surprise in units of one-step prediction error from the previous linear fit. Includes forecast leverage. Blank if the fit has no noise.',
    (t, n) => {
      const f = trend(t, n, 1)
      const scale = stderr(f, n) * Math.sqrt(1 + leverage(f, n, -1))
      return scale > 0 ? (t.b().close - f.end - f.slope) / scale : NaN
    },
    { levels: [-2, 0, 2] },
  ),
  linearStudy(
    'channel',
    'Linear Regression Channel',
    'Linear endpoint with bands two root-mean-square close residuals away. Measures scatter around the fitted line.',
    (f, n) => symmetric(f.end, 2 * Math.sqrt(f.sse / n)),
    channel,
  ),
  linearStudy(
    'raff',
    'Raff Regression Channel',
    'Symmetric rails use the largest high or low excursion from the fitted line anywhere in the window.',
    (f, n, t) => {
      let width = 0
      for (let k = 0; k < n; k++) {
        const value = f.end - k * f.slope
        width = Math.max(width, t.b(k).high - value, value - t.b(k).low)
      }
      return symmetric(f.end, width)
    },
    channel,
  ),
  linearStudy(
    'confidence',
    'Trend Confidence Bands',
    'Uncertainty of the fitted mean at the endpoint. Bands use 1.96 standard errors under independent noise, a large-sample approximation.',
    (f, n) => symmetric(f.end, 1.96 * stderr(f, n) * Math.sqrt(leverage(f, n, 0))),
    channel,
  ),
  study(
    'prediction',
    'Linear Prediction Interval',
    'Current bar forecast from the prior N closes with 1.96 prediction errors on either side. Approximate under independent noise.',
    (t, n) => {
      const f = trend(t, n, 1)
      return symmetric(f.end + f.slope, 1.96 * stderr(f, n) * Math.sqrt(1 + leverage(f, n, -1)))
    },
    { ...price, lines: ['Forecast', 'Upper', 'Lower'] },
  ),
  study(
    'standard-error-bands',
    'Standard Error Bands',
    'Three-bar averages of the regression endpoint and its residual standard error. Rails are two smoothed errors from the smoothed fit.',
    (t, n) => {
      const f = trend(t, n)
      const center = t.sma('center', f.end, 3)
      const error = t.sma('error', stderr(f, n), 3)
      return symmetric(center, 2 * error)
    },
    { ...channel, alias: 'SEB' },
  ),
  study(
    'projection',
    'Projection Bands',
    'Projects each high and low to today using separate high and low regression slopes. The outermost projections form the bounds.',
    (t, n) => {
      const { upper, lower } = projection(t, n)
      return finite(upper + lower) ? [upper, lower] : NaN
    },
    { ...price, lines: ['Upper', 'Lower'] },
  ),
  study(
    'projection-oscillator',
    'Projection Oscillator',
    'Position of the close between slope-projected low and high extremes on a 0–100 scale. Collapsed bands read 50.',
    (t, n) => {
      const { upper, lower } = projection(t, n)
      return upper === lower ? 50 : (100 * (t.b().close - lower)) / (upper - lower)
    },
    { levels: [20, 80] },
  ),
]

// On an equally spaced grid, 1, x, x² - E[x²] and x³ - x E[x⁴]/E[x²]
// are mutually orthogonal. No matrix inversion or high powers of price.
function polynomial(t, n, f) {
  const u = (n * n - 1) / 12,
    v = (3 * n * n - 7) / 20
  let qq = 0,
    cc = 0,
    qy = 0,
    cy = 0
  for (let k = 0; k < n; k++) {
    const x = f.h - k,
      y = t.b(k).close - f.base
    const q = x * x - u,
      c = x * (x * x - v)
    qq += q * q
    cc += c * c
    qy += q * y
    cy += c * y
  }
  const q = qy / qq,
    c = cc === 0 ? 0 : cy / cc
  const quadratic = f.end + q * (f.h ** 2 - u)
  const cubic = quadratic + c * f.h * (f.h ** 2 - v)
  return { quadratic, cubic, acceleration: 2 * q, gain: q * qy + c * cy }
}

function logTime(t, n, power) {
  const m = new Moments()
  for (let k = 0; k < n; k++) {
    const p = t.b(k).close
    m.add(Math.log((n - k) / n), power ? logPrice(p) : p)
  }
  const { c } = m.solve()
  return power ? Math.exp(c) : c
}

// All possible cuts in one pass. Each half uses its own intercept and slope.
// x is age, so projecting either segment to age zero gives its intercept.
function segment(count, x, y, xy, yy) {
  const cov = xy - (x * y) / count
  const slope = (12 * cov) / (count * (count * count - 1))
  const sse = residualSS(yy - (y * y) / count, cov * slope)
  return { end: (y - slope * x) / count, sse }
}

function brokenLine(f, n, t) {
  const min = Math.max(3, Math.ceil(n / 5))
  const sum = n * f.mean
  const xy = f.h * sum - f.slope * f.xx
  const yy = f.sst + f.mean * sum
  let sy = 0,
    sxy = 0,
    syy = 0,
    best = Infinity,
    result = NaN
  for (let i = 1; i <= n - min; i++) {
    const y = t.b(i - 1).close - f.base
    sy += y
    sxy += (i - 1) * y
    syy += y * y
    if (i < min) continue
    const x = (i * (i - 1)) / 2
    const recent = segment(i, x, sy, sxy, syy)
    const old = segment(n - i, n * f.h - x, sum - sy, xy - sxy, yy - syy)
    if (recent.sse + old.sse < best) {
      best = recent.sse + old.sse
      result = [f.base + recent.end, f.base + old.end]
    }
  }
  return result
}

function recursiveLS(t, n) {
  const p = t.b().close
  const prev = t.prev('rls', null)
  const decay = (n - 1) / (n + 1)
  const w = 1 + decay * (prev?.w ?? 0)
  const dx = 1 - (prev?.x ?? 0)
  const dy = p - (prev?.y ?? p)
  const x = -dx + dx / w,
    y = p - dy + dy / w
  const xx = decay * (prev?.xx ?? 0) + dx * dx * (1 - 1 / w)
  const xy = decay * (prev?.xy ?? 0) + dx * dy * (1 - 1 / w)
  t.put('rls', finite(p) ? { w, x, y, xx, xy } : null)
  return xx > 0 ? y - (x * xy) / xx : NaN
}

// These are local Float64Array scratch buffers. Their native numeric sort
// keeps the robust studies inexpensive without mutating any stored series.
function median(values) {
  values.sort()
  const half = values.length >> 1
  return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2
}

function theilSen(t, n) {
  if (t.i + 1 < n) return NaN
  const m = Math.min(17, n)
  const ages = [],
    values = []
  const slopes = new Float64Array((m * (m - 1)) / 2)
  let pair = 0
  for (let i = 0; i < m; i++) {
    const k = Math.round((i * (n - 1)) / (m - 1))
    const p = t.b(k).close
    if (!finite(p)) return NaN
    for (let j = 0; j < i; j++) slopes[pair++] = (values[j] - p) / (k - ages[j])
    ages.push(k)
    values.push(p)
  }
  const slope = median(slopes)
  const intercepts = new Float64Array(m)
  for (let i = 0; i < m; i++) intercepts[i] = values[i] + slope * ages[i]
  const end = median(intercepts)
  for (let i = 0; i < m; i++) intercepts[i] = Math.abs(intercepts[i] - end)
  return symmetric(end, 2 * 1.4826 * median(intercepts))
}

function absoluteResiduals(t, n, fit) {
  const values = new Float64Array(n)
  for (let k = 0; k < n; k++) values[k] = Math.abs(t.b(k).close - fit.end + k * fit.slope)
  return values
}

function huber(f, n, t) {
  if (f.sse === 0) return f.end
  let fit = f
  for (let pass = 0; pass < 2; pass++) {
    const errors = absoluteResiduals(t, n, fit)
    const limit = 1.345 * 1.4826 * median(errors.slice())
    if (limit === 0) break
    fit = weightedLine(t, n, (k) => (errors[k] <= limit ? 1 : limit / errors[k]))
  }
  return fit.end
}

const curves = [
  study(
    'log-channel',
    'Logarithmic Regression Channel',
    'Linear fit of log close against time, mapped back to price. Bands are two log residual RMS units away. Requires positive prices.',
    (t, n) => {
      const f = trend(t, n, 0, 'close', true)
      const width = 2 * Math.sqrt(f.sse / n)
      if (!finite(width)) return NaN
      return [Math.exp(f.end), Math.exp(f.end + width), Math.exp(f.end - width)]
    },
    { ...channel, alias: 'Exponential Regression' },
  ),
  study(
    'clenow',
    'Clenow Momentum',
    'Compounds the fitted log-price slope over 252 bars, in percent, then weights by log-fit R². Annualized only on daily trading bars. Requires positive closes.',
    (t, n) => {
      const f = trend(t, n, 0, 'close', true)
      const score = 100 * Math.expm1(252 * f.slope) * rSquared(f)
      return finite(score) ? score : NaN
    },
    { ...zero, period: 90 },
  ),
  study(
    'log-time',
    'Log-Time Regression',
    'Fits price to the logarithm of bar number, from 1 to N. Models a strong early move that gradually levels off.',
    (t, n) => logTime(t, n, false),
    price,
  ),
  study(
    'power',
    'Power Law Regression',
    'Fits log price against log bar number from 1 to N. The endpoint follows power-law growth or decline. Requires positive closes.',
    (t, n) => logTime(t, n, true),
    price,
  ),
  linearStudy(
    'quadratic',
    'Quadratic Regression',
    'Fits a parabola to closing prices. The endpoint allows a constant acceleration over the window.',
    (f, n, t) => polynomial(t, n, f).quadratic,
    { ...price, min: 4 },
  ),
  linearStudy(
    'cubic',
    'Cubic Regression',
    'Endpoint of a third-degree polynomial fit. Allows curvature to change sign once inside the window.',
    (f, n, t) => polynomial(t, n, f).cubic,
    { ...price, min: 5 },
  ),
  linearStudy(
    'acceleration',
    'Regression Acceleration',
    'Second derivative of the fitted parabola, in points per bar squared. Positive means the slope is increasing.',
    (f, n, t) => polynomial(t, n, f).acceleration,
    { ...zero, histogram: true, min: 4 },
  ),
  study(
    'hinge',
    'Segmented Trend Slopes',
    'Slope before and after the midpoint, in points per bar. Both fitted lines must meet at the midpoint.',
    (t, n) => {
      const m = new Moments()
      for (let k = 0; k < n; k++) {
        const x = (n - 1) / 2 - k
        m.add(x, t.b(k).close - t.b().close, Math.max(0, x))
      }
      const { a, b } = m.solve()
      return finite(a + b) ? [a, a + b] : NaN
    },
    { ...zero, lines: ['Earlier', 'Recent'], min: 6 },
  ),
  linearStudy(
    'break',
    'Two-Regime Regression',
    'Fits two separate lines at the split with least squared error. Compares the recent endpoint to the old trend extended to today. Each side needs at least 20% of N and three bars.',
    brokenLine,
    { ...price, lines: ['Recent fit', 'Old projection'], min: 8, period: 50 },
  ),
  study(
    'volume-weighted',
    'Volume Weighted Regression',
    'Least-squares line weighting each close by traded volume. Needs at least two bars with positive volume.',
    (t, n) => (t.i + 1 < n ? NaN : weightedLine(t, n, (k) => Math.max(0, t.b(k).volume)).end),
    price,
  ),
  study(
    'recursive',
    'Recursive Least Squares',
    'Fits a line to all closes with exponential forgetting. Each bar retains (N − 1)/(N + 1) of prior weight. Starts on the second close.',
    recursiveLS,
    { ...price, alias: 'RLS' },
  ),
  linearStudy(
    'huber',
    'Huber Regression',
    'Reduces the pull of large residuals. Approximates a robust fit with two reweighting passes at 1.345 times the scaled median absolute residual.',
    huber,
    { ...price, min: 5 },
  ),
  study(
    'theil-sen',
    'Theil–Sen Channel',
    'Median pair slope and median intercept, with bands at two scaled median absolute residuals. Samples 17 evenly spaced bars for longer windows.',
    theilSen,
    { ...channel, min: 5 },
  ),
]

// Kernels are truncated at N bars and never evaluate a future sample.
// The immutable weights depend only on the study instance's fixed period.
const gaussian = (u) => Math.exp(-0.5 * u * u)
const rational = (u) => 1 / (1 + 0.5 * u * u)
const tricube = (u) => (1 - u ** 3) ** 3

function weights(t, n, kernel, scale) {
  const prior = t.prev('weights', null)
  return t.put('weights', prior ?? Array.from({ length: n }, (_, k) => kernel((k * scale) / n)))
}

function kernelMean(t, n, w, envelope = false) {
  if (t.i + 1 < n) return NaN
  const p = t.b().close
  let sum = 0,
    mass = 0,
    squares = 0
  for (let k = 0; k < n; k++) {
    const y = t.b(k).close - p
    mass += w[k]
    sum += w[k] * y
    squares += w[k] * y * y
  }
  const mean = sum / mass
  return envelope
    ? symmetric(p + mean, 2 * Math.sqrt(Math.max(0, squares / mass - mean * mean)))
    : p + mean
}

function lowess(t, n) {
  const w = weights(t, n, tricube, 1)
  if (t.i + 1 < n) return NaN
  const fit = weightedLine(t, n, (k) => w[k])
  const errors = absoluteResiduals(t, n, fit)
  const cutoff = 6 * median(errors.slice())
  if (cutoff === 0) return fit.end
  const robust = weightedLine(t, n, (k) =>
    errors[k] < cutoff ? w[k] * (1 - (errors[k] / cutoff) ** 2) ** 2 : 0,
  )
  return finite(robust.end) ? robust.end : fit.end
}

function bilateral(t, n) {
  const w = weights(t, n, gaussian, 3)
  if (t.i + 1 < n) return NaN
  let changes = 0
  for (let k = 1; k < n; k++) changes += (t.b(k - 1).close - t.b(k).close) ** 2
  const p = t.b().close
  if (changes === 0) return p
  let sum = 0,
    mass = 0
  for (let k = 0; k < n; k++) {
    const diff = t.b(k).close - p
    const weight = w[k] * Math.exp((-diff * diff * (n - 1)) / (8 * changes))
    mass += weight
    sum += weight * diff
  }
  return p + sum / mass
}

// Solve K w = k with a constant-mean constraint (ordinary kriging).
// Build the Cholesky factor once per instance on at most 16 support points.
function krigingWeights(n) {
  const m = Math.min(16, n)
  const ages = Array.from({ length: m }, (_, i) => 1 + Math.round((i * (n - 1)) / (m - 1)))
  const kernel = (d) => gaussian((d * 5) / n)
  const L = []
  for (let i = 0; i < m; i++) {
    const row = []
    for (let j = 0; j <= i; j++) {
      let v = i === j ? 1.04 : kernel(ages[i] - ages[j])
      for (let r = 0; r < j; r++) v -= row[r] * (i === j ? row[r] : L[j][r])
      row.push(i === j ? Math.sqrt(v) : v / L[j][j])
    }
    L.push(row)
  }
  function solve(rhs) {
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < i; j++) rhs[i] -= L[i][j] * rhs[j]
      rhs[i] /= L[i][i]
    }
    for (let i = m - 1; i >= 0; i--) {
      for (let j = i + 1; j < m; j++) rhs[i] -= L[j][i] * rhs[j]
      rhs[i] /= L[i][i]
    }
    return rhs
  }
  const w = solve(ages.map(kernel))
  const z = solve(Array(m).fill(1))
  const sum = (a) => a.reduce((x, y) => x + y, 0)
  const correction = (1 - sum(w)) / sum(z)
  return ages.map((k, i) => [k, w[i] + correction * z[i]])
}

function kriging(t, n) {
  const support = t.put('support', t.prev('support', null) ?? krigingWeights(n))
  if (t.i < n) return NaN
  const p = t.b(1).close
  let result = p
  for (const [k, w] of support) result += w * (t.b(k).close - p)
  return result
}

const change = (t, k) => t.b(k).close - t.b(k + 1).close

function kernelAR(t, n) {
  if (t.i < n + 2) return NaN
  const query = change(t, 1)
  let squares = 0
  for (let k = 1; k <= n; k++) squares += change(t, k + 1) ** 2
  if (squares === 0) return t.b(1).close + query / n
  let sum = 0,
    mass = 0
  const bandwidth = 0.5 * Math.sqrt(squares / n)
  for (let k = 1; k <= n; k++) {
    const w = rational((change(t, k + 1) - query) / bandwidth)
    sum += w * change(t, k)
    mass += w
  }
  return t.b(1).close + sum / mass
}

function analog(t, n) {
  if (t.i < n + 7) return NaN
  const x = change(t, 1),
    y = change(t, 2),
    z = change(t, 3)
  const dist = Array(5).fill(Infinity),
    moves = Array(5)
  for (let k = 4; k < n + 4; k++) {
    const d =
      (x - change(t, k + 1)) ** 2 + (y - change(t, k + 2)) ** 2 + (z - change(t, k + 3)) ** 2
    if (!finite(d)) return NaN
    if (d >= dist[4]) continue
    let j = 4
    while (j > 0 && d < dist[j - 1]) {
      dist[j] = dist[j - 1]
      moves[j] = moves[j - 1]
      j--
    }
    dist[j] = d
    moves[j] = change(t, k)
  }
  return t.b(1).close + moves.reduce((a, b) => a + b, 0) / 5
}

const kernels = [
  study(
    'gaussian',
    'Nadaraya–Watson Envelope',
    'One-sided Gaussian kernel mean with bandwidth N/3. Bands use twice the weighted price deviation about that mean. Closed points stay fixed.',
    (t, n) => kernelMean(t, n, weights(t, n, gaussian, 3), true),
    { ...channel, alias: 'Gaussian Kernel Regression' },
  ),
  study(
    'rational-quadratic',
    'Rational Quadratic Regression',
    'One-sided Nadaraya–Watson fit with a heavy-tailed rational quadratic kernel. Shape 1, length scale N/4, truncated after N observations.',
    (t, n) => kernelMean(t, n, weights(t, n, rational, 4)),
    { ...price, alias: 'RQ Kernel' },
  ),
  study(
    'local-linear',
    'Local Linear Kernel Regression',
    'Gaussian-weighted local line evaluated at the current close. Bandwidth N/3. The slope corrects the lag of a one-sided mean on a steady trend.',
    (t, n) => {
      const w = weights(t, n, gaussian, 3)
      return t.i + 1 < n ? NaN : weightedLine(t, n, (k) => w[k]).end
    },
    price,
  ),
  study(
    'loess',
    'Quadratic LOESS',
    'Local parabola fitted with tricube weights that taper to zero at age N. Preserves smooth acceleration at the right edge.',
    (t, n) => {
      const w = weights(t, n, tricube, 1)
      return t.i + 1 < n ? NaN : weightedLine(t, n, (k) => w[k], true).end
    },
    { ...price, min: 5 },
  ),
  study(
    'lowess',
    'Robust LOWESS',
    'One-sided tricube-weighted line with one bisquare reweighting pass. Residuals beyond six median absolute residuals get zero weight.',
    lowess,
    { ...price, min: 6 },
  ),
  study(
    'bilateral',
    'Bilateral Price Filter',
    'Favors closes near the current bar in both time and price. Gaussian scales are N/3 bars and twice the RMS close change, so large jumps retain their edges.',
    bilateral,
    price,
  ),
  study(
    'gaussian-process',
    'Gaussian Process Forecast',
    'One-bar ordinary kriging estimate using prior closes, a Gaussian length scale of N/5 and noise variance 4% of signal variance. Approximates long windows with 16 evenly spaced samples.',
    kriging,
    { ...price, alias: 'GPR' },
  ),
  study(
    'kernel-ar',
    'Kernel Autoregression',
    'Predicts the current move from past moves following a similar point change. Rational quadratic weights use half the RMS lagged change as bandwidth.',
    kernelAR,
    { ...price, min: 8, period: 60 },
  ),
  study(
    'analog',
    'Nearest Neighbor Forecast',
    'Matches the last three closed price changes against N older patterns by Euclidean distance. Adds the mean follow-through of the five closest matches to the prior close.',
    analog,
    { ...price, min: 10, period: 80, alias: 'KNN' },
  ),
]

function errors(t, n, f) {
  const e = new Float64Array(n)
  for (let k = 0; k < n; k++) e[k] = residual(t, f, k)
  return e
}

function cross(a, lag) {
  let total = 0
  for (let k = lag; k < a.length; k++) total += a[k] * a[k - lag]
  return total
}

// Bartlett long-run covariance sum, before division by the sample count.
function bartlett(a, lags) {
  let total = cross(a, 0)
  for (let k = 1; k <= lags; k++) total += 2 * (1 - k / (lags + 1)) * cross(a, k)
  return total
}

function durbinWatson(f, n, t) {
  if (!f.sse) return NaN
  let sum = 0
  for (let k = 1; k < n; k++) sum += (change(t, k - 1) - f.slope) ** 2
  return sum / f.sse
}

function breuschGodfrey(f, n, t) {
  if (!f.sse) return NaN
  const m = new Moments()
  let lag = 0
  for (let k = n - 1; k >= 0; k--) {
    const e = residual(t, f, k)
    m.add(k, e, lag)
    lag = e
  }
  const { a, b } = m.solve()
  return (n * (a * m.xy + b * m.yz)) / m.yy
}

function breuschPagan(f, n, t) {
  if (!f.sse) return NaN
  const m = new Moments()
  for (let k = 0; k < n; k++) m.add(k, residual(t, f, k) ** 2)
  return m.yy > 0 ? (n * m.xy ** 2) / (m.xx * m.yy) : NaN
}

function chow(f, n, t) {
  const count = Math.floor(n / 2)
  const split = trend(t, count).sse + trend(t, n - count, count).sse
  return split > 0 ? (Math.max(0, f.sse - split) * (n - 4)) / (2 * split) : NaN
}

function curvatureTest(f, n, t) {
  const { gain } = polynomial(t, n, f)
  const rest = residualSS(f.sse, gain)
  return rest > 0 ? (gain * (n - 4)) / (2 * rest) : NaN
}

function slopeT(f, n, t) {
  if (!f.sse) return NaN
  const scores = errors(t, n, f)
  for (let k = 0; k < n; k++) scores[k] *= f.h - k
  const variance = (bartlett(scores, 3) * n) / (n - 2)
  return variance > 0 ? (f.slope * f.xx) / Math.sqrt(variance) : NaN
}

function kpss(f, n, t) {
  if (!f.sse) return NaN
  const e = errors(t, n, f)
  let running = 0,
    sum = 0
  for (let k = n - 1; k >= 0; k--) {
    running += e[k]
    sum += running ** 2
  }
  const lags = Math.floor(4 * (n / 100) ** 0.25)
  const variance = bartlett(e, lags)
  return variance > 0 ? sum / (n * variance) : NaN
}

function adf(t, n) {
  if (t.i < n + 1) return NaN
  const m = new Moments()
  for (let k = 0; k < n; k++) m.add(t.b(k + 1).close - t.b().close, change(t, k), change(t, k + 1))
  const { a, b } = m.solve()
  const partial = m.xx - m.xz ** 2 / m.zz
  const sse = residualSS(m.yy, a * m.xy + b * m.yz)
  return partial > 1e-10 * m.xx && sse > 0 ? a * Math.sqrt((partial * (n - 3)) / sse) : NaN
}

function predictiveR2(f, n, t) {
  if (!f.sst) return NaN
  let press = 0
  for (let k = 0; k < n; k++) press += (residual(t, f, k) / (1 - leverage(f, n, k))) ** 2
  return 1 - press / f.sst
}

function cooksDistance(f, n, t) {
  const h = leverage(f, n, 0)
  return f.sse ? ((residual(t, f, 0) / (1 - h)) ** 2 * h * (n - 2)) / (2 * f.sse) : NaN
}

function cusum(f, n, t) {
  if (!f.sse) return NaN
  let running = 0,
    peak = 0
  for (let k = n - 1; k >= 0; k--) {
    running += residual(t, f, k)
    peak = Math.max(peak, Math.abs(running))
  }
  return peak / (Math.sqrt(n) * stderr(f, n))
}

// Starting with the two oldest bars, expand the fit one observation at
// a time. Standardize each new residual by its one-step leverage.
function harveyCollier(f, n, t) {
  if (!f.sse) return NaN
  let sum = 0,
    xy = 0,
    mean = 0,
    ss = 0
  for (let j = 0; j < n; j++) {
    const y = t.b(n - 1 - j).close - f.base
    if (j >= 2) {
      const xx = (j * (j * j - 1)) / 12
      const slope = (xy - ((j - 1) * sum) / 2) / xx
      const x = (j + 1) / 2
      const e = (y - sum / j - slope * x) / Math.sqrt(1 + 1 / j + (x * x) / xx)
      const delta = e - mean
      mean += delta / (j - 1)
      ss += delta * (e - mean)
    }
    sum += y
    xy += j * y
  }
  return ss > 0 ? mean * Math.sqrt(((n - 2) * (n - 3)) / ss) : NaN
}

const diagnostics = [
  linearStudy(
    'durbin-watson',
    'Durbin–Watson Statistic',
    'Serial dependence of linear trend residuals. Below 2 suggests persistence, above 2 suggests alternation. Blank on an exact fit.',
    durbinWatson,
    { levels: [2], min: 5, alias: 'DW' },
  ),
  linearStudy(
    'breusch-godfrey',
    'Breusch–Godfrey LM',
    'N times R² from regressing trend residuals on time and their first lag, initialized at zero. Large values suggest remaining serial dependence.',
    breuschGodfrey,
    { min: 8, period: 50 },
  ),
  linearStudy(
    'breusch-pagan',
    'Breusch–Pagan Statistic',
    'Studentized version using N times R² from a regression of squared trend residuals on time. Large values suggest changing scatter.',
    breuschPagan,
    { min: 6, alias: 'Koenker BP' },
  ),
  linearStudy(
    'chow',
    'Chow Break Test',
    'F statistic comparing a single line to separate lines before and after the midpoint. Higher values favor a shift in slope or level. Blank for exact split fits.',
    chow,
    { min: 8, period: 40 },
  ),
  linearStudy(
    'curvature-test',
    'Polynomial Lack-of-Fit Test',
    'Partial F statistic for adding quadratic and cubic terms to a straight trend. Higher values favor curvature. Blank on an exact cubic fit.',
    curvatureTest,
    { min: 8 },
  ),
  linearStudy(
    'slope-t',
    'Newey–West Slope t-Statistic',
    'Signed slope in robust standard errors. Uses three Bartlett lags and an N/(N − 2) variance correction. Larger magnitudes indicate stronger fitted trends.',
    slopeT,
    { ...zero, min: 8, alias: 'HAC Trend' },
  ),
  linearStudy(
    'kpss',
    'KPSS Trend Stationarity',
    'Large values weigh against stationarity around a linear trend. Bartlett lag count is 4 × (N/100) to the quarter power, rounded down. Raw statistic only.',
    kpss,
    { min: 12, period: 60 },
  ),
  study(
    'adf',
    'Augmented Dickey–Fuller',
    'Unit root t-statistic on N price changes with an intercept, one lagged change and no trend. More negative values favor mean reversion. Uses nonstandard critical values.',
    adf,
    { ...zero, min: 10, period: 60, alias: 'ADF' },
  ),
  linearStudy(
    'press',
    'Predicted R²',
    'Leave-one-out fit score, 1 − PRESS divided by total variation. Negative values indicate large omitted-point errors. This is a within-window diagnostic.',
    predictiveR2,
    { ...zero, min: 4, alias: 'PRESS' },
  ),
  linearStudy(
    'cook',
    'Cook’s Distance',
    'Influence of the newest close on the fitted line. Larger values mean dropping that observation would change the fit more.',
    cooksDistance,
    { min: 4 },
  ),
  linearStudy(
    'cusum',
    'OLS CUSUM Test',
    'Largest absolute cumulative trend residual divided by residual standard error times √N. Large readings suggest a sustained departure from the line.',
    cusum,
    { min: 6 },
  ),
  linearStudy(
    'harvey-collier',
    'Harvey–Collier Linearity Test',
    'Expands a line from the oldest two closes and tests the mean of its standardized one-step errors. A large absolute t-statistic suggests a nonlinear path.',
    harveyCollier,
    { ...zero, min: 8 },
  ),
]

// For forecasts, fit rows ending at ages 1..N and reserve row 0. Modeling
// levels relative to the prior close keeps the intercept well conditioned.
function autoregression(t, n, order = 1, difference = false) {
  const ref = t.b(1).close
  const y = difference ? (k) => change(t, k) : (k) => t.b(k).close - ref
  const m = new Moments()
  for (let k = 1; k <= n; k++) m.add(y(k + 1), y(k), order === 2 ? y(k + 2) : 0)
  const { a, b, c } = m.solve()
  return ref + c + a * y(1) + (order === 2 ? b * y(2) : 0)
}

function thresholdAR(t, n) {
  if (t.i < n + 2) return NaN
  const query = change(t, 1)
  const positiveRegime = query >= 0
  const all = new Moments(),
    group = new Moments()
  for (let k = 1; k <= n; k++) {
    const x = change(t, k + 1),
      y = change(t, k)
    if (!finite(x) || !finite(y)) return NaN
    all.add(x, y)
    if (positiveRegime === x >= 0) group.add(x, y)
  }
  const { a, c } = (group.w >= 3 ? group : all).solve()
  return t.b(1).close + c + a * query
}

// Two-stage conditional least squares, with a short AR(2) proxy for the
// unobserved innovations. Both stages use only completed bars.
function arima(t, n) {
  if (t.i < n + 4) return NaN
  const initial = new Moments()
  for (let k = 1; k <= n + 1; k++) initial.add(change(t, k + 1), change(t, k), change(t, k + 2))
  const fit = initial.solve()
  // An exact first-stage fit leaves no innovation predictor to estimate.
  if (residualSS(initial.yy, fit.a * initial.xy + fit.b * initial.yz) === 0) {
    return autoregression(t, n, 1, true)
  }
  const error = (k) => change(t, k) - fit.c - fit.a * change(t, k + 1) - fit.b * change(t, k + 2)
  const final = new Moments()
  for (let k = 1; k <= n; k++) final.add(change(t, k + 1), change(t, k), error(k + 1))
  const { a, b, c } = final.solve()
  return t.b(1).close + c + a * change(t, 1) + b * error(1)
}

function halfLife(t, n) {
  const ref = t.b().close
  const m = new Moments()
  for (let k = 0; k < n; k++) m.add(t.b(k + 1).close - ref, t.b(k).close - ref)
  const phi = m.xy / m.xx
  return phi > 0 && phi < 1 ? -Math.LN2 / Math.log(phi) : NaN
}

// Constant velocity state. Normalize observation variance to one and add
// a random acceleration with loading [1/2, 1] each time step.
function kalman(t, n) {
  const p = t.b().close
  const s = t.prev('kalman', null)
  if (!s || !finite(p)) {
    t.put('kalman', finite(p) ? { level: p, speed: 0, xx: 1, xy: 0, yy: 1 } : null)
    return p
  }
  const q = (4 / n) ** 4
  const xx = s.xx + 2 * s.xy + s.yy + q / 4
  const xy = s.xy + s.yy + q / 2
  const estimate = s.level + s.speed
  const innovation = (p - estimate) / (1 + xx)
  const level = estimate + xx * innovation
  const speed = s.speed + xy * innovation
  t.put('kalman', {
    level,
    speed,
    xx: xx / (1 + xx),
    xy: xy / (1 + xx),
    yy: s.yy + q - (xy * xy) / (1 + xx),
  })
  return level
}

function theta(t, n) {
  if (t.i < n) return NaN
  const alpha = 2 / (n + 1)
  const f = trend(t, n, 1)
  let level = t.b(n).close
  for (let k = n - 1; k >= 1; k--) level += alpha * (t.b(k).close - level)
  return level + (0.5 * f.slope * (1 - (1 - alpha) ** n)) / alpha
}

function adaptive(t, n) {
  const [a, b, c, power] = t.prev('nlms', [0, 0, 0, 0])
  const x = change(t, 1),
    y = change(t, 2),
    z = change(t, 3)
  const estimate = a * x + b * y + c * z
  const error = change(t, 0) - estimate
  const alpha = 2 / (n + 1)
  const energy = x * x + y * y + z * z
  const scale = power + alpha * (energy - power)
  const gain = energy > 0 ? (alpha * error) / (energy + scale) : 0
  t.put('nlms', finite(error) ? [a + gain * x, b + gain * y, c + gain * z, scale] : [0, 0, 0, 0])
  return t.b(1).close + estimate
}

function gapModel(t, n) {
  const m = new Moments()
  for (let k = 1; k <= n; k++) {
    const { open, close } = t.b(k)
    m.add(open - t.b(k + 1).close, close - open)
  }
  const { a, c } = m.solve()
  const open = t.b().open
  return open + c + a * (open - t.b(1).close)
}

function pressureModel(t, n) {
  const m = new Moments()
  const location = ({ close, high, low }) =>
    high === low ? 0 : (2 * close - high - low) / (high - low)
  for (let k = 1; k <= n; k++) m.add(location(t.b(k + 1)), change(t, k))
  const { a, c } = m.solve()
  return t.b(1).close + c + a * location(t.b(1))
}

const models = [
  study(
    'ar1',
    'AR(1) Forecast',
    'Estimates the current price from the prior close using N completed pairs and a fitted intercept. A constant predictor falls back to the sample response mean.',
    (t, n) => autoregression(t, n),
    { ...price, alias: 'First Order Autoregression', min: 5 },
  ),
  study(
    'ar2',
    'AR(2) Forecast',
    'Predicts price from the last two closes with an intercept fitted on N completed observations. Drops a redundant second lag.',
    (t, n) => autoregression(t, n, 2),
    { ...price, alias: 'Second Order Autoregression', min: 6 },
  ),
  study(
    'arima-110',
    'ARIMA(1,1,0) Forecast',
    'Regresses point changes on their prior change with a fitted drift. Adds the projected change to the last closed price.',
    (t, n) => autoregression(t, n, 1, true),
    { ...price, min: 5 },
  ),
  study(
    'arima-111',
    'ARIMA(1,1,1) Forecast',
    'Predicts the next point change from drift, the last change and its estimated innovation. Two-stage approximation uses AR(2) residuals as innovations.',
    arima,
    { ...price, min: 10, period: 50 },
  ),
  study(
    'threshold-ar',
    'Threshold Autoregression',
    'Fits different change dynamics following negative and nonnegative moves. Uses the pooled line when the selected regime contains fewer than three pairs.',
    thresholdAR,
    { ...price, alias: 'SETAR', min: 8, period: 50 },
  ),
  study(
    'half-life',
    'Mean Reversion Half-Life',
    'Bars for an estimated price deviation to halve. Uses −ln(2)/ln(φ) from N AR(1) pairs. Blank outside the monotone mean-reverting range 0 < φ < 1.',
    halfLife,
    { alias: 'Ornstein Uhlenbeck OU', min: 5, period: 60 },
  ),
  study(
    'kalman-trend',
    'Kalman Local Linear Trend',
    'Filters price and velocity jointly, plotting the updated price level. Acceleration variance divided by observation variance is (4/N)⁴. Larger N smooths more.',
    kalman,
    price,
  ),
  study(
    'theta',
    'Theta Method Forecast',
    'Nonseasonal one-step forecast combining a straight trend and a smoothed theta-2 line. Smoothing gain is fixed at 2/(N+1) over the previous N closes.',
    theta,
    price,
  ),
  study(
    'nlms',
    'Adaptive Linear Predictor',
    'Learns from one-step errors using the last three changes. Normalized LMS gain is 2/(N+1), damped by smoothed input energy. Larger N adapts more slowly.',
    adaptive,
    { ...price, alias: 'NLMS' },
  ),
  study(
    'gap',
    'Gap Response Forecast',
    'Estimates the close at the open. Fits open-to-close change against opening gap on N completed bars, then applies the fitted response to the new gap.',
    gapModel,
    { ...price, min: 5 },
  ),
  study(
    'close-location',
    'Close Location Forecast',
    'Fits the next point change to the prior close’s position within its candle range. Uses N completed pairs and treats a flat candle as neutral.',
    pressureModel,
    { ...price, min: 5 },
  ),
]

// Score genuinely prior forecasts. Each score needs N training closes and
// then N one-bar errors. Prediction bands lag the errors one additional bar.
function direction(t, n) {
  const expected = forecast(t, n) - t.b(1).close
  const actual = change(t, 0)
  const product = expected * actual
  const wins = t.sum('wins', finite(product) ? Number(product > 0) : NaN, n)
  const count = t.sum('calls', finite(product) ? Number(product !== 0) : NaN, n)
  return count > 0 ? (100 * wins) / count : NaN
}

function theilU(t, n) {
  const previous = t.b(1).close
  const error = t.b().close - forecast(t, n)
  const model = t.sum('model', previous ? (error / previous) ** 2 : NaN, n)
  const naive = t.sum('naive', previous ? (change(t, 0) / previous) ** 2 : NaN, n)
  return naive > 0 ? Math.sqrt(model / naive) : NaN
}

function tracking(t, n) {
  const error = t.b().close - forecast(t, n)
  const bias = t.sum('bias', error, n)
  const mae = t.sma('absolute', Math.abs(error), n)
  return mae === 0 ? 0 : bias / mae
}

function calibration(t, n) {
  const x = forecast(t, n) - t.b(1).close
  const y = change(t, 0)
  const sx = t.sum('x', x, n),
    sy = t.sum('y', y, n)
  const xx = t.sum('xx', x * x, n),
    xy = t.sum('xy', x * y, n)
  const centered = xx - (sx * sx) / n
  return centered > 1e-12 * xx ? (xy - (sx * sy) / n) / centered : NaN
}

function empiricalBands(t, n) {
  const prediction = forecast(t, n)
  const error = t.b().close - prediction
  const prev = t.prev('errors', [])
  t.put('errors', finite(error) ? [...prev.slice(1 - n), error] : [])
  if (prev.length < n || !finite(prediction)) return NaN
  const sorted = new Float64Array(prev).sort()
  const rank = Math.floor((n + 1) / 20)
  return [prediction, prediction + sorted[n - rank], prediction + sorted[rank - 1]]
}

function blend(t, n) {
  const prediction = forecast(t, n)
  const p = t.b(1).close
  const model = t.sum('model', (t.b().close - prediction) ** 2, n)
  const naive = t.sum('naive', (t.b().close - p) ** 2, n)
  const old = t.prev('weight')
  t.put('weight', model + naive === 0 ? 0.5 : naive / (model + naive))
  return p + old * (prediction - p)
}

const scoring = [
  study(
    'direction',
    'Forecast Direction Accuracy',
    'Percent of the last N one-step linear forecasts with the correct direction from the previous close. Omits unchanged forecasts and unchanged closes.',
    direction,
    { levels: [50] },
  ),
  study(
    'theil-u',
    'Theil’s U2',
    'RMS relative error of one-step linear forecasts divided by that of repeating the last close, over N forecasts. Below 1 favors the trend model.',
    theilU,
    { levels: [1] },
  ),
  study(
    'tracking',
    'Forecast Tracking Signal',
    'Sum of actual minus forecast errors divided by mean absolute error over N one-step linear forecasts. Persistent positive readings indicate underprediction.',
    tracking,
    { ...zero, histogram: true },
  ),
  study(
    'calibration',
    'Forecast Calibration Slope',
    'Mincer–Zarnowitz slope of realized changes on N one-step linear forecast changes with an intercept. Near 1 suggests appropriate scale. Negative means reversed direction.',
    calibration,
    { levels: [0, 1] },
  ),
  study(
    'empirical',
    'Empirical Forecast Interval',
    'Adds lower and upper signed error quantiles from N prior linear forecasts to today’s estimate. Uses symmetric ranks near 5% and 95%. Coverage can shift with market conditions.',
    empiricalBands,
    { ...price, lines: ['Forecast', 'Upper', 'Lower'], min: 19, period: 40 },
  ),
  study(
    'blend',
    'Adaptive Forecast Combination',
    'Blends a linear forecast with the previous close. Inverse squared-error weighting favors the model with smaller errors over N completed forecasts.',
    blend,
    price,
  ),
]

export default [...linear, ...curves, ...kernels, ...diagnostics, ...models, ...scoring]
