// Each window is scratch space for one calculation. Nothing sorted or transformed here
// is shared with the tape, another study, or a later preview of this candle.
const { abs, sqrt, exp, log, floor, ceil, min, max } = Math
const finite = Number.isFinite
const close = (t, i) => t.b(i).close
const change = (t, i) => close(t, i) - close(t, i + 1)
function returns(t, i) {
  const x = close(t, i)
  const y = close(t, i + 1)
  return x > 0 && y > 0 ? 10000 * Math.log1p((x - y) / y) : NaN
}

function read(t, n, source, offset = 0) {
  if (t.i < n + offset - 1) return
  const x = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    x[i] = source(t, i + offset)
    if (!finite(x[i])) return
  }
  return x
}

function sample(source, measure) {
  return (t, n) => {
    const x = read(t, n, source)
    return x ? measure(x) : NaN
  }
}

function prior(source, measure) {
  return (t, n) => {
    const now = source(t, 0)
    const x = read(t, n, source, 1)
    return x && finite(now) ? measure(x, now) : NaN
  }
}

function compare(source, measure) {
  return (t, n) => {
    const past = read(t, n, source, n)
    if (!past) return NaN
    const recent = read(t, n, source)
    return recent ? measure(recent, past) : NaN
  }
}

// Shift before summation so sub-point spread on a large price stays meaningful.
function mean(x) {
  let total = 0
  for (const v of x) total += v - x[0]
  return x[0] + total / x.length
}

function squares(x, center = mean(x)) {
  let s = 0
  for (const v of x) s += (v - center) ** 2
  return s
}

const sampleSD = (x) => sqrt(squares(x) / (x.length - 1))
const distances = (x, center) => x.map((v) => abs(v - center))
const ratio = (a, b) => (b > 0 ? a / b : NaN)
const normalMAD = 0.6744897501960817

// Linear interpolation at (N-1)p (Hyndman–Fan type 7). x must be sorted.
function quantile(x, p) {
  const pos = (x.length - 1) * p
  const lo = floor(pos)
  return x[lo] + (pos - lo) * (x[ceil(pos)] - x[lo])
}
const median = (x) => quantile(x, 0.5)
const mad = (x, center = median(x)) => median(distances(x, center).sort())
const iqr = (x) => quantile(x, 0.75) - quantile(x, 0.25)

// Sum of distances over unordered pairs. Each adjacent gap contributes once
// for every pair with one observation on either side of it.
function pairDistance(x) {
  let sum = 0
  for (let i = 1; i < x.length; i++) sum += i * (x.length - i) * (x[i] - x[i - 1])
  return sum
}

// Gaussian survival probability, z >= 0. Use the central power series near
// zero and Laplace’s continued fraction in the tail. Direct tail evaluation
// keeps the log terms in Anderson–Darling finite even for an isolated jump.
function upperTail(z) {
  const density = exp((-z * z) / 2) / sqrt(2 * Math.PI)
  if (z >= 2.5) {
    let fraction = 0
    for (let k = 64; k > 0; k--) fraction = k / (z + fraction)
    return density / (z + fraction)
  }
  let term = z,
    area = z
  for (let k = 3; k <= 65; k += 2) {
    term *= (z * z) / k
    area += term
    if (term <= area * Number.EPSILON) break
  }
  return 0.5 - density * area
}
const cdf = (z) => (z < 0 ? upperTail(-z) : 1 - upperTail(z))

function mahalanobis(t, n) {
  if (t.i < n) return NaN
  const body = (t, i) => close(t, i) - t.b(i).open
  const range = (t, i) => t.b(i).high - t.b(i).low
  const x = read(t, n, body, 1)
  const y = read(t, n, range, 1)
  if (!x || !y) return NaN
  const a = mean(x),
    b = mean(y)
  const xx = squares(x, a),
    yy = squares(y, b)
  let xy = 0
  for (let i = 0; i < n; i++) xy += (x[i] - a) * (y[i] - b)
  const det = xx * yy - xy * xy
  if (!(det > 1e-12 * xx * yy)) return NaN
  const dx = body(t, 0) - a,
    dy = range(t, 0) - b
  return sqrt(((n - 1) * (yy * dx * dx + xx * dy * dy - 2 * xy * dx * dy)) / det)
}

// The empirical likelihood multiplier is the zero of a decreasing score.
// Search only the half-interval with the sign of the sample mean.
function empiricalLikelihood(x) {
  const m = mean(x)
  if (!m) return 0
  let low = 0,
    high = 0
  for (const v of x) {
    low = min(low, v)
    high = max(high, v)
  }
  if (!low || !high) return NaN
  let left = m < 0 ? -1 / high : 0,
    right = m > 0 ? -1 / low : 0
  for (let i = 0; i < 36; i++) {
    const mid = (left + right) / 2
    let score = 0
    for (const v of x) score += v / (1 + mid * v)
    if (score > 0) left = mid
    else right = mid
  }
  const lambda = (left + right) / 2
  let total = 0
  for (const v of x) total += Math.log1p(lambda * v)
  return Math.sign(m) * sqrt(max(0, 2 * total))
}

const positioning = [
  {
    id: 'empirical-likelihood',
    name: 'Signed Empirical Likelihood Root',
    period: 30,
    min: 5,
    max: 120,
    levels: [0],
    help: 'Signed square root of the empirical likelihood ratio statistic for zero mean point change. The sign follows the sample mean. A nonzero mean needs both rising and falling moves.',
    calc: sample(change, empiricalLikelihood),
  },
  {
    id: 'kernel-density',
    name: 'Kernel Density at Close',
    alias: 'Gaussian KDE',
    period: 50,
    min: 5,
    help: 'Estimated density per price point at this close from the prior N closes. Uses Gaussian kernels and Silverman’s robust bandwidth, falling back to the sample deviation for a zero quartile spread.',
    calc: prior(close, (x, v) => {
      const sd = sampleSD(x),
        scale = iqr(x.sort()) / 1.34
      const h = 0.9 * min(sd, scale || sd) * x.length ** -0.2
      if (!h) return NaN
      let sum = 0
      for (const y of x) sum += exp(-0.5 * ((y - v) / h) ** 2)
      return sum / (sqrt(2 * Math.PI) * h * x.length)
    }),
  },
  {
    id: 'z-score',
    name: 'Price Z-Score',
    alias: 'Standard score',
    period: 20,
    levels: [-2, 0, 2],
    help: 'Distance of the close from the window mean in population standard deviations. Includes the current close. Flat windows are blank.',
    calc: sample(close, (x) => {
      const m = mean(x)
      return ratio(x[0] - m, sqrt(squares(x, m) / x.length))
    }),
  },
  {
    id: 'modified-z',
    name: 'Modified Z-Score',
    alias: 'Iglewicz Hoaglin',
    period: 31,
    min: 3,
    levels: [-3.5, 0, 3.5],
    help: 'Close minus median in units of normal-scaled median absolute deviation. Beyond ±3.5 suggests an outlier. Blank when the median deviation is zero.',
    calc: sample(close, (x) => {
      const now = x[0]
      const m = median(x.sort())
      return ratio(normalMAD * (now - m), mad(x, m))
    }),
  },
  {
    id: 'predictive-t',
    name: 'Studentized Price Change',
    alias: 'Prediction t score',
    period: 30,
    levels: [-2, 0, 2],
    help: 'Current point change minus the mean of the prior N changes, divided by their sample deviation times √(1 + 1/N). The surprise cannot widen its own baseline.',
    calc: prior(change, (x, v) => ratio(v - mean(x), sampleSD(x) * sqrt(1 + 1 / x.length))),
  },
  {
    id: 'percentile-rank',
    name: 'Price Percentile Rank',
    alias: 'Midrank',
    period: 50,
    levels: [10, 50, 90],
    help: 'Percent of the preceding N closes below this close. Ties count half, so an unchanged window reads 50.',
    calc: prior(close, (x, v) => {
      let rank = 0
      for (const y of x) rank += y < v ? 1 : y === v ? 0.5 : 0
      return (100 * rank) / x.length
    }),
  },
  {
    id: 'boxplot',
    name: 'Tukey Boxplot Excursion',
    period: 30,
    min: 4,
    levels: [-1.5, 0, 1.5],
    histogram: true,
    help: 'Signed distance beyond the prior close quartiles in interquartile ranges. Inside the box reads zero. ±1.5 marks the usual outlier fences.',
    calc: prior(close, (x, v) => {
      const q1 = quantile(x.sort(), 0.25),
        q3 = quantile(x, 0.75)
      return ratio(v - max(q1, min(v, q3)), q3 - q1)
    }),
  },
  {
    id: 'neighbour-distance',
    name: 'Price Nearest Neighbors',
    alias: 'kNN',
    period: 40,
    min: 5,
    lines: ['Nearest', 'Fifth nearest'],
    help: 'Point distances to the closest and fifth closest of the previous N closes. A small first value and large second value indicate an isolated revisit.',
    calc: prior(close, (x, v) => {
      const d = distances(x, v).sort()
      return [d[0], d[4]]
    }),
  },
  {
    id: 'conformal',
    name: 'Conformal Move Typicality',
    period: 50,
    min: 5,
    levels: [5, 50],
    help: 'Percent of point changes at least as far from the median as this one, including this change and ties. Low values flag unusual moves. Probability calibration assumes exchangeable observations.',
    calc: sample(change, (x) => {
      const now = x[0]
      const m = median(x.sort())
      const d = abs(now - m)
      let count = 0
      for (const v of x) if (abs(v - m) >= d) count++
      return (100 * count) / x.length
    }),
  },
  {
    id: 'crps',
    name: 'Continuous Ranked Probability Score',
    alias: 'CRPS',
    period: 30,
    help: 'Scores the prior N closes as an empirical forecast for this close. Mean absolute error minus half the mean pairwise distance. Smaller is better, in points.',
    calc: prior(close, (x, v) => mean(distances(x, v)) - pairDistance(x.sort()) / x.length ** 2),
  },
  {
    id: 'mahalanobis',
    name: 'Candle Mahalanobis Distance',
    period: 40,
    min: 4,
    help: 'Joint distance of signed candle body and high–low range from the prior N candles, using their sample covariance. Larger values flag unusual combinations. Blank if the covariance is singular.',
    calc: mahalanobis,
  },
  {
    id: 'grubbs',
    name: 'Grubbs Outlier Statistic',
    alias: 'Extreme studentized deviate',
    period: 30,
    min: 3,
    help: 'Largest absolute deviation of any point change from the mean, divided by sample standard deviation. Higher G means a more isolated extreme. Critical values depend on length.',
    calc: sample(change, (x) => {
      const m = mean(x)
      let largest = 0
      for (const v of x) largest = max(largest, abs(v - m))
      return ratio(largest, sampleSD(x))
    }),
  },
  {
    id: 'dixon',
    name: 'Dixon Q Outlier Ratios',
    period: 10,
    min: 3,
    max: 30,
    lines: ['Low gap', 'High gap'],
    help: 'Gap between the two lowest or two highest point changes divided by the full change range (r10). Near one means a single extreme dominates the range.',
    calc: sample(change, (x) => {
      x.sort()
      const i = x.length - 1,
        span = x[i] - x[0]
      return span > 0 ? [(x[1] - x[0]) / span, (x[i] - x[i - 1]) / span] : NaN
    }),
  },
  {
    id: 'chauvenet',
    name: 'Chauvenet Outlier Count',
    period: 50,
    min: 8,
    help: 'Number of log returns whose two-sided normal tail probability times N is below 0.5. Uses the window mean and population deviation in a single pass of rejection.',
    calc: sample(returns, (x) => {
      const m = mean(x),
        sd = sqrt(squares(x, m) / x.length)
      if (!sd) return 0
      let count = 0
      for (const v of x) if (2 * x.length * upperTail(abs(v - m) / sd) < 0.5) count++
      return count
    }),
  },
  {
    id: 'signed-rank',
    name: 'Wilcoxon Signed-Rank Balance',
    alias: 'Matched pairs rank biserial',
    period: 20,
    min: 3,
    levels: [0],
    help: 'Positive minus negative rank sums as a percent of total ranks. Ranks use move size in points, ignore zeros and average ties. Positive means larger moves favor gains.',
    calc: sample(change, (x) => {
      x.sort((a, b) => abs(a) - abs(b))
      let balance = 0,
        count = 0
      for (let i = 0; i < x.length; ) {
        if (!x[i]) {
          i++
          continue
        }
        let j = i,
          signs = 0
        while (j < x.length && abs(x[j]) === abs(x[i])) signs += Math.sign(x[j++])
        balance += (signs * (2 * count + j - i + 1)) / 2
        count += j - i
        i = j
      }
      return count ? (200 * balance) / (count * (count + 1)) : 0
    }),
  },
]

// Pairwise estimators use short bounded windows and typed arrays. Qn and Sn
// use their asymptotic Gaussian scaling, without finite-sample corrections.
function qScale(x) {
  const n = x.length
  const gaps = new Float64Array((n * (n - 1)) / 2)
  let k = 0
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) gaps[k++] = abs(x[i] - x[j])
  const h = floor(n / 2) + 1
  return 2.219144465985076 * gaps.sort()[(h * (h - 1)) / 2 - 1]
}

function sScale(x) {
  const n = x.length
  const d = new Float64Array(n)
  const centers = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) d[j] = abs(x[j] - x[i])
    centers[i] = d.sort()[floor(n / 2)]
  }
  return 1.1926 * centers.sort()[floor((n - 1) / 2)]
}

function biweight(x) {
  const m = median(x.sort()),
    scale = 9 * mad(x, m)
  if (!scale) return x[0] === x[x.length - 1] ? 0 : NaN
  let sum = 0,
    correction = 0
  for (const v of x) {
    const u2 = ((v - m) / scale) ** 2
    if (u2 >= 1) continue
    sum += (v - m) ** 2 * (1 - u2) ** 4
    correction += (1 - u2) * (1 - 5 * u2)
  }
  return ratio(sqrt(x.length * sum), abs(correction))
}

function shortest(x, k) {
  let start = 0,
    width = x[k - 1] - x[0]
  for (let i = 1; i <= x.length - k; i++) {
    const span = x[i + k - 1] - x[i]
    if (span < width) {
      start = i
      width = span
    }
  }
  return x.subarray(start, start + k)
}

function expectile(x, p) {
  // For a fixed split, the optimum is the weighted mean on either side.
  // The score is decreasing, so take the split containing that mean.
  const total = mean(x) * x.length
  let lower = 0
  for (let k = 1; k < x.length; k++) {
    lower += x[k - 1]
    const y = ((1 - p) * lower + p * (total - lower)) / ((1 - p) * k + p * (x.length - k))
    if (y <= x[k]) return max(x[k - 1], y)
  }
  return x[x.length - 1]
}

function otsu(x) {
  x.sort()
  const m = mean(x),
    total = squares(x, m)
  if (!total) return 0
  let partial = 0,
    best = 0
  for (let i = 1; i < x.length; i++) {
    partial += x[i - 1] - m
    if (x[i] === x[i - 1]) continue
    best = max(best, (x.length * partial ** 2) / (i * (x.length - i)))
  }
  return min(100, (100 * best) / total)
}

// For a fixed number of clipped observations the Huber scale equation
// is linear in 1/s². Test each possible split of the ordered residuals.
function huberScale(x) {
  const d = distances(x, median(x.sort())).sort()
  const target = x.length * 0.77846521617447 // E[min(Z², 1.5²)] for standard normal Z, times N
  let sum = 0
  for (let i = 0; i < d.length; i++) {
    sum += d[i] ** 2
    const weight = target - 2.25 * (d.length - 1 - i)
    if (weight <= 0) continue
    const s = sqrt(sum / weight)
    if (i === d.length - 1 || d[i + 1] >= 1.5 * s) return s
  }
  return 0
}

function medianInterval(x) {
  x.sort()
  const n = x.length
  // Equal-tailed sign interval. Exclude each further order statistic only
  // while the matching Binomial(N, 1/2) lower tail stays below 2.5%.
  let k = 0,
    mass = 2 ** -n,
    tail = 0
  while (tail + mass <= 0.025) {
    tail += mass
    mass *= (n - k) / (k + 1)
    k++
  }
  return [median(x), x[k - 1], x[n - k]]
}

const distribution = [
  {
    id: 'huber-scale',
    name: 'Huber M-Scale',
    period: 30,
    min: 4,
    help: 'Normal-calibrated spread of closes around the median in points. Clips residuals at ±1.5 scale units before squaring. Heavy concentration at the median can give zero.',
    calc: sample(close, huberScale),
  },
  {
    id: 'median-interval',
    name: 'Median Change Confidence Interval',
    period: 40,
    min: 6,
    levels: [0],
    lines: ['Median', 'Lower limit', 'Upper limit'],
    help: 'Exact equal-tailed sign interval for median one-bar point change. At least 95% coverage under independent, identically distributed continuous changes. Serial dependence can reduce coverage.',
    calc: sample(change, medianInterval),
  },
  {
    id: 'greenwood',
    name: 'Greenwood Spacing Statistic',
    period: 40,
    min: 4,
    help: 'Sum of squared gaps between sorted closes divided by squared price span. Near one means a single gap dominates. Even spacing gives 1/(N−1). Blank for a flat window.',
    calc: sample(close, (x) => {
      x.sort()
      let sum = 0
      for (let i = 1; i < x.length; i++) sum += (x[i] - x[i - 1]) ** 2
      return ratio(sum, (x[x.length - 1] - x[0]) ** 2)
    }),
  },
  {
    id: 'variance',
    name: 'Price Variance',
    period: 20,
    help: 'Mean squared deviation of closes from their window mean. Population variance in squared price points gives larger deviations more weight.',
    calc: sample(close, (x) => squares(x) / x.length),
  },
  {
    id: 'mean-deviation',
    name: 'Mean Absolute Deviation',
    alias: 'AAD',
    period: 20,
    help: 'Average absolute distance of closes from their mean in points. Each extra point adds the same amount of dispersion.',
    calc: sample(close, (x) => mean(distances(x, mean(x)))),
  },
  {
    id: 'mad',
    name: 'Median Absolute Deviation',
    alias: 'MAD',
    period: 21,
    help: 'Median absolute distance from the median close in points, without normal scaling. Large isolated moves have little influence.',
    calc: sample(close, (x) => mad(x.sort())),
  },
  {
    id: 'iqr',
    name: 'Interquartile Range',
    alias: 'IQR',
    period: 30,
    min: 4,
    help: 'Width in points of the central half of closing prices. Quartiles interpolate between neighboring sorted prices.',
    calc: sample(close, (x) => iqr(x.sort())),
  },
  {
    id: 'quartile-dispersion',
    name: 'Quartile Coefficient of Dispersion',
    alias: 'QCD',
    period: 30,
    min: 4,
    help: '100 × (Q3 − Q1) / (Q3 + Q1) for closing prices. Compares relative spread across price levels. Requires a positive lower quartile.',
    calc: sample(close, (x) => {
      const a = quantile(x.sort(), 0.25),
        b = quantile(x, 0.75)
      return a > 0 ? (100 * (b - a)) / (a + b) : NaN
    }),
  },
  {
    id: 'gmd',
    name: 'Gini Mean Difference',
    alias: 'GMD',
    period: 30,
    help: 'Average absolute price gap over every distinct pair of bars in the window. Read in points. Identical closes contribute zero.',
    calc: sample(close, (x) => (2 * pairDistance(x.sort())) / (x.length * (x.length - 1))),
  },
  {
    id: 'qn',
    name: 'Rousseeuw–Croux Qn Scale',
    alias: 'Qn',
    period: 25,
    min: 4,
    max: 60,
    help: 'Robust close spread in points. Takes pairwise distance number h(h−1)/2 in ascending order, h = floor(N/2) + 1. Uses the large-sample normal factor 2.2191.',
    calc: sample(close, qScale),
  },
  {
    id: 'sn',
    name: 'Rousseeuw–Croux Sn Scale',
    alias: 'Sn',
    period: 25,
    min: 4,
    max: 60,
    help: 'For each close take the upper median distance to all closes, including itself. The lower median of these distances times 1.1926 estimates spread in points, even for asymmetric data.',
    calc: sample(close, sScale),
  },
  {
    id: 'biweight',
    name: 'Biweight Midvariance Scale',
    alias: 'Tukey biweight midspread',
    period: 30,
    min: 5,
    help: 'Square root of Tukey’s biweight midvariance of closes in points. Weights taper to zero nine median absolute deviations from the median.',
    calc: sample(close, biweight),
  },
  {
    id: 'winsorized',
    name: 'Winsorized Standard Deviation',
    period: 30,
    min: 10,
    help: 'Sample deviation of closes after replacing the outer 10% at each end with the closest retained price. Tail counts round down. Read in points.',
    calc: sample(close, (x) => {
      const k = floor(x.length / 10)
      x.sort()
      x.fill(x[k], 0, k)
      x.fill(x[x.length - k - 1], x.length - k)
      return sampleSD(x)
    }),
  },
  {
    id: 'shorth',
    name: 'Shortest Half-Sample Width',
    alias: 'Shorth length',
    period: 30,
    min: 4,
    help: 'Narrowest price interval containing at least half the closes. A small width can reveal clustering away from the overall median.',
    calc: sample(close, (x) => {
      const h = shortest(x.sort(), ceil(x.length / 2))
      return h[h.length - 1] - h[0]
    }),
  },
  {
    id: 'change-quartiles',
    name: 'Price Change Quartiles',
    period: 40,
    min: 4,
    lines: ['Median', 'Lower quartile', 'Upper quartile'],
    levels: [0],
    help: 'Interpolated median and 25th and 75th percentiles of one-bar point changes. Uneven spacing shows asymmetry around the typical move.',
    calc: sample(change, (x) => [median(x.sort()), quantile(x, 0.25), quantile(x, 0.75)]),
  },
  {
    id: 'expectiles',
    name: 'Return Expectiles',
    period: 40,
    min: 4,
    lines: ['Mean', '25% expectile', '75% expectile'],
    levels: [0],
    help: 'Asymmetric least-squares centers of one-bar log returns in basis points. The upper estimate weights errors above it three times as much as errors below it. The lower reverses those weights.',
    calc: sample(returns, (x) => [mean(x.sort()), expectile(x, 0.25), expectile(x, 0.75)]),
  },
  {
    id: 'mode-share',
    name: 'Modal Close Frequency',
    period: 50,
    help: 'Percent of bars at the most frequently observed exact close. The minimum is 100/N when every price is unique. Most informative on discrete tick data.',
    calc: sample(close, (x) => {
      x.sort()
      let best = 1,
        run = 1
      for (let i = 1; i < x.length; i++) {
        run = x[i] === x[i - 1] ? run + 1 : 1
        best = max(run, best)
      }
      return (100 * best) / x.length
    }),
  },
  {
    id: 'otsu',
    name: 'Otsu Price Separability',
    period: 50,
    min: 4,
    help: 'Maximum percent of close variance explained by splitting prices at a single threshold. Near 100 suggests two tightly separated groups. A single remote print can also raise the score.',
    calc: sample(close, otsu),
  },
  {
    id: 'gini',
    name: 'Move Size Gini Coefficient',
    period: 40,
    help: 'Uncorrected Gini coefficient of absolute point changes. Zero means equal sizes. Near one means a few bars account for most price travel.',
    calc: sample(change, (x) => {
      const sizes = x.map(abs).sort(),
        m = mean(sizes)
      return m > 0 ? pairDistance(sizes) / (sizes.length ** 2 * m) : 0
    }),
  },
]

function moments(x) {
  const n = x.length,
    m = mean(x)
  let m2 = 0,
    m3 = 0,
    m4 = 0
  for (const v of x) {
    const d = v - m
    m2 += d * d
    m3 += d * d * d
    m4 += d * d * d * d
  }
  if (!m2) return { n, skew: NaN, excess: NaN }
  return { n, skew: (sqrt(n) * m3) / (m2 * sqrt(m2)), excess: (n * m4) / (m2 * m2) - 3 }
}
function adjustedSkew({ n, skew }) {
  return (sqrt(n * (n - 1)) * skew) / (n - 2)
}
function adjustedExcess({ n, excess }) {
  return ((n - 1) * ((n + 1) * excess + 6)) / ((n - 2) * (n - 3))
}

function medcouple(x) {
  const m = median(x.sort()),
    n = x.length
  let first = 0,
    end = n
  while (x[first] < m) first++
  while (x[end - 1] > m) end--
  const kernels = new Float64Array(end * (n - first))
  let k = 0
  for (let i = 0; i < end; i++) {
    for (let j = first; j < n; j++) {
      // Opposite tied ranks in the block of medians cancel.
      kernels[k++] =
        x[i] === x[j] ? Math.sign(i + j - first - end + 1) : (x[j] - m - (m - x[i])) / (x[j] - x[i])
    }
  }
  return median(kernels.sort())
}

// Unbiased sample L-moments from probability-weighted order statistics.
// Subtract the smallest observation first. The common 1/N cancels in ratios.
function lShape(x, order) {
  x.sort()
  const n = x.length
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0
  for (let i = 1; i < n; i++) {
    const d = x[i] - x[0]
    const t = (d * i) / (n - 1),
      u = (t * (i - 1)) / (n - 2)
    b0 += d
    b1 += t
    b2 += u
    if (order === 4) b3 += (u * (i - 2)) / (n - 3)
  }
  return ratio(order === 3 ? 6 * b2 - 6 * b1 + b0 : 20 * b3 - 30 * b2 + 12 * b1 - b0, 2 * b1 - b0)
}

// Mean over a slice of the empirical quantile function. Boundary observations
// carry only their fraction of the interval when N is not divisible by 20.
function sliceMean(x, a, b) {
  const lo = a * x.length,
    hi = b * x.length
  let sum = 0
  for (let i = floor(lo); i < ceil(hi); i++) sum += x[i] * (min(i + 1, hi) - max(i, lo))
  return sum / (hi - lo)
}

const shape = [
  {
    id: 'skewness',
    name: 'Return Skewness',
    alias: 'Adjusted Fisher–Pearson',
    period: 50,
    min: 3,
    levels: [0],
    help: 'Bias-corrected sample skewness of one-bar log returns. Positive values indicate more weight in the right tail, negative in the left.',
    calc: sample(returns, (x) => adjustedSkew(moments(x))),
  },
  {
    id: 'kurtosis',
    name: 'Return Excess Kurtosis',
    alias: 'Fisher kurtosis',
    period: 50,
    min: 4,
    levels: [0],
    help: 'Bias-corrected sample excess kurtosis of log returns. Zero is the normal reference. Large positive values indicate unusually influential extremes.',
    calc: sample(returns, (x) => adjustedExcess(moments(x))),
  },
  {
    id: 'pearson-skew',
    name: 'Pearson Median Skewness',
    alias: 'Pearson second coefficient',
    period: 30,
    min: 3,
    levels: [0],
    help: 'Three times the gap between mean and median close divided by population deviation. Positive means the mean sits above the median.',
    calc: sample(close, (x) => {
      const m = mean(x)
      return ratio(3 * (m - median(x.sort())), sqrt(squares(x, m) / x.length))
    }),
  },
  {
    id: 'bowley',
    name: 'Bowley Skewness',
    alias: 'Yule quartile skewness',
    period: 40,
    min: 4,
    levels: [0],
    help: 'Difference between upper and lower halves of the interquartile range of closes, divided by its width. Near +1 means the upper half is much wider.',
    calc: sample(close, (x) => {
      const m = median(x.sort()),
        a = quantile(x, 0.25),
        b = quantile(x, 0.75)
      return ratio(b - m - (m - a), b - a)
    }),
  },
  {
    id: 'medcouple',
    name: 'Medcouple',
    alias: 'Robust skewness',
    period: 31,
    min: 3,
    max: 60,
    levels: [0],
    help: 'Median imbalance between the upper and lower distances of all close pairs straddling the median. Ranges from −1 to 1. Positive means longer upper distances.',
    calc: sample(close, medcouple),
  },
  {
    id: 'l-skewness',
    name: 'L-Skewness',
    period: 40,
    min: 3,
    levels: [0],
    help: 'Third sample L-moment divided by the second for one-bar point changes. Measures signed asymmetry with linear weights on ordered moves, limiting the influence of isolated jumps.',
    calc: sample(change, (x) => lShape(x, 3)),
  },
  {
    id: 'l-kurtosis',
    name: 'L-Kurtosis',
    period: 40,
    min: 4,
    levels: [0.1226],
    help: 'Fourth sample L-moment divided by the second for point changes. Larger values mean relatively heavier tails. The normal population reference is about 0.123.',
    calc: sample(change, (x) => lShape(x, 4)),
  },
  {
    id: 'moors',
    name: 'Moors Kurtosis',
    alias: 'Octile kurtosis',
    period: 60,
    min: 8,
    levels: [1.233],
    help: 'Sum of the 12.5–37.5 and 62.5–87.5 percentile spreads of log returns divided by their interquartile range. The normal reference is about 1.233.',
    calc: sample(returns, (x) => {
      x.sort()
      const q = (p) => quantile(x, p / 8)
      return ratio(q(7) - q(5) + q(3) - q(1), iqr(x))
    }),
  },
  {
    id: 'hogg-q',
    name: 'Hogg Tail Weight',
    alias: 'Hogg Q',
    period: 60,
    min: 20,
    help: 'Gap between the means of the highest and lowest 5% of log returns divided by the gap between upper and lower half means. A larger ratio indicates heavier tails.',
    calc: sample(returns, (x) => {
      x.sort()
      return ratio(
        sliceMean(x, 0.95, 1) - sliceMean(x, 0, 0.05),
        sliceMean(x, 0.5, 1) - sliceMean(x, 0, 0.5),
      )
    }),
  },
  {
    id: 'hogg-skew',
    name: 'Hogg Tail Skewness',
    period: 60,
    min: 20,
    levels: [1],
    help: 'Upper 5% mean log return minus the middle-half mean, divided by the gap from that center to the lowest 5% mean. Above one favors a longer right tail.',
    calc: sample(returns, (x) => {
      const m = sliceMean(x.sort(), 0.25, 0.75)
      return ratio(sliceMean(x, 0.95, 1) - m, m - sliceMean(x, 0, 0.05))
    }),
  },
  {
    id: 'bimodality',
    name: 'Bimodality Coefficient',
    alias: 'Sarle BC',
    period: 50,
    min: 5,
    levels: [5 / 9],
    help: 'Sample coefficient from adjusted skewness and kurtosis of closes. Above the uniform reference of 5/9 can suggest two clusters. Strong skew can also raise it.',
    calc: sample(close, (x) => {
      const m = moments(x),
        n = x.length
      return ratio(
        adjustedSkew(m) ** 2 + 1,
        adjustedExcess(m) + (3 * (n - 1) ** 2) / ((n - 2) * (n - 3)),
      )
    }),
  },
  {
    id: 'hill',
    name: 'Hill Tail Index',
    alias: 'Extreme value index',
    period: 100,
    min: 20,
    help: 'Mean log ratio of the largest 10% of absolute log returns (count rounded down) to the next largest. Higher values suggest heavier Pareto tails. Blank with a zero threshold.',
    calc: sample(returns, (x) => {
      const sizes = x.map(abs).sort(),
        n = x.length,
        k = floor(n / 10),
        threshold = sizes[n - k - 1]
      if (!threshold) return NaN
      let sum = 0
      for (let i = n - k; i < n; i++) sum += log(sizes[i] / threshold)
      return sum / k
    }),
  },
  {
    id: 'mirror',
    name: 'Quantile Symmetry Error',
    period: 40,
    min: 4,
    help: 'Pairs opposite ranks of sorted point changes. Sums the absolute differences in distance to the median as a percent of total distance. Zero means mirror symmetry, even with fat tails.',
    calc: sample(change, (x) => {
      const m = median(x.sort())
      let total = 0,
        error = 0
      for (let i = 0; i < floor(x.length / 2); i++) {
        const a = m - x[i],
          b = x[x.length - i - 1] - m
        total += a + b
        error += abs(a - b)
      }
      return total ? (100 * error) / total : 0
    }),
  },
  {
    id: 'geary',
    name: 'Geary Ratio',
    alias: 'Geary kurtosis',
    period: 50,
    min: 3,
    levels: [sqrt(2 / Math.PI)],
    help: 'Mean absolute deviation from the mean log return divided by population standard deviation. Below the normal reference of 0.798 suggests heavier tails.',
    calc: sample(returns, (x) => {
      const m = mean(x)
      return ratio(mean(distances(x, m)), sqrt(squares(x, m) / x.length))
    }),
  },
]

// D’Agostino’s skew transform plus the Anscombe–Glynn kurtosis transform.
// Both take unadjusted central moment ratios as input.
function omnibus(x) {
  const { n, skew, excess } = moments(x)
  const y = skew * sqrt(((n + 1) * (n + 3)) / (6 * (n - 2)))
  const b =
    (3 * (n * n + 27 * n - 70) * (n + 1) * (n + 3)) / ((n - 2) * (n + 5) * (n + 7) * (n + 9))
  const w2 = sqrt(2 * (b - 1)) - 1
  const zs = Math.asinh(y * sqrt((w2 - 1) / 2)) / sqrt(log(w2) / 2)
  const variance = (24 * n * (n - 2) * (n - 3)) / ((n + 1) ** 2 * (n + 3) * (n + 5))
  const z = (excess + 6 / (n + 1)) / sqrt(variance)
  const s =
    ((6 * (n * n - 5 * n + 2)) / ((n + 7) * (n + 9))) *
    sqrt((6 * (n + 3) * (n + 5)) / (n * (n - 2) * (n - 3)))
  const a = 6 + (8 / s) * (2 / s + sqrt(1 + 4 / (s * s)))
  const denominator = 1 + z * sqrt(2 / (a - 4))
  if (!denominator) return NaN
  const zk = (1 - 2 / (9 * a) - Math.cbrt((1 - 2 / a) / denominator)) / sqrt(2 / (9 * a))
  return zs * zs + zk * zk
}

function standardize(x, sampleCorrection = true) {
  const m = mean(x),
    sd = sqrt(squares(x, m) / (x.length - Number(sampleCorrection)))
  if (!sd) return
  for (let i = 0; i < x.length; i++) x[i] = (x[i] - m) / sd
  return x
}

function normalFit(statistic) {
  return sample(returns, (x) => (standardize(x) ? statistic(x.sort(), x.length) : NaN))
}

// Blom plotting positions are fixed for a given period. Cache the positive
// half of the normal scores on this study instance, including during warm-up.
function blom(n) {
  const weights = new Float64Array(floor(n / 2))
  for (let i = 0; i < weights.length; i++) {
    const p = (i + 0.625) / (n + 0.25)
    let low = 0,
      high = 5
    for (let j = 0; j < 40; j++) {
      const z = (low + high) / 2
      if (upperTail(z) > p) low = z
      else high = z
    }
    weights[i] = (low + high) / 2
  }
  return weights
}

function shapiroFrancia(t, n) {
  const weights = t.put('scores', t.prev('scores', null) ?? blom(n))
  const x = read(t, n, returns)
  if (!x) return NaN
  x.sort()
  let dot = 0,
    norm = 0
  for (let i = 0; i < weights.length; i++) {
    dot += weights[i] * (x[n - 1 - i] - x[i])
    norm += 2 * weights[i] ** 2
  }
  return min(1, ratio(dot * dot, norm * squares(x)))
}

function eppsPulley(x) {
  if (!standardize(x, false)) return NaN
  const n = x.length
  let pairs = n,
    single = 0
  for (let i = 0; i < n; i++) {
    single += exp((-x[i] * x[i]) / 4)
    for (let j = 0; j < i; j++) pairs += 2 * exp(-((x[i] - x[j]) ** 2) / 2)
  }
  return max(0, pairs / n - Math.SQRT2 * single + n / sqrt(3))
}

const normality = [
  {
    id: 'studentized-range',
    name: 'Studentized Range',
    alias: 'David Hartley Pearson',
    period: 40,
    min: 4,
    help: 'Range of log returns divided by sample deviation. For the same length, higher values indicate more separation of the two extremes relative to overall spread.',
    calc: sample(returns, (x) => {
      x.sort()
      return ratio(x[x.length - 1] - x[0], sampleSD(x))
    }),
  },
  {
    id: 'jarque-bera',
    name: 'Jarque–Bera Normality Test',
    alias: 'JB',
    period: 100,
    min: 8,
    levels: [5.991],
    help: 'Combines squared skewness and excess kurtosis of log returns. The 5.99 guide is the asymptotic 5% cutoff for independent normal samples. Small or dependent windows can mislead.',
    calc: sample(returns, (x) => {
      const { n, skew, excess } = moments(x)
      return (n * (skew ** 2 + excess ** 2 / 4)) / 6
    }),
  },
  {
    id: 'dagostino',
    name: 'D’Agostino–Pearson K²',
    alias: 'Omnibus normality test',
    period: 80,
    min: 20,
    levels: [5.991],
    help: 'Combines transformed skewness and kurtosis scores of log returns. Above 5.99 suggests a departure from normality under the approximate independent-sample test.',
    calc: sample(returns, omnibus),
  },
  {
    id: 'anderson-darling',
    name: 'Anderson–Darling Normality Test',
    alias: 'AD',
    period: 50,
    min: 5,
    help: 'Unadjusted A² for log returns against a normal distribution fitted with the sample mean and deviation. Larger values signal a worse fit, with extra weight on the tails.',
    calc: normalFit((z, n) => {
      let sum = 0
      for (let i = 0; i < n; i++) sum += (2 * i + 1) * (log(cdf(z[i])) + log(cdf(-z[n - 1 - i])))
      return max(0, -n - sum / n)
    }),
  },
  {
    id: 'shapiro-francia',
    name: 'Shapiro–Francia Normality Test',
    alias: 'SF',
    period: 50,
    min: 5,
    help: 'Squared correlation of ordered log returns with Blom normal scores. W′ close to one indicates a nearly straight normal quantile plot. Lower scores mean poorer fit.',
    calc: shapiroFrancia,
  },
  {
    id: 'lilliefors',
    name: 'Lilliefors Normality Statistic',
    alias: 'Fitted normal KS',
    period: 50,
    min: 5,
    help: 'Largest absolute gap between the empirical distribution of log returns and a normal curve fitted with sample mean and deviation. Higher means poorer fit.',
    calc: normalFit((z, n) => {
      let d = 0
      for (let i = 0; i < n; i++) {
        const p = cdf(z[i])
        d = max(d, (i + 1) / n - p, p - i / n)
      }
      return d
    }),
  },
  {
    id: 'cramer-von-mises',
    name: 'Cramér–von Mises Normality Test',
    alias: 'CvM',
    period: 50,
    min: 5,
    help: 'Unadjusted W² sums squared gaps between ordered log-return probabilities under the fitted normal and their expected ranks. Higher means a broad mismatch.',
    calc: normalFit((z, n) => {
      let w = 1 / (12 * n)
      for (let i = 0; i < n; i++) w += (cdf(z[i]) - (i + 0.5) / n) ** 2
      return w
    }),
  },
  {
    id: 'chi-square',
    name: 'Pearson Normal Fit Chi-Square',
    period: 60,
    min: 25,
    help: 'Compares observed log-return counts with five equally probable bins under a fitted normal curve. Larger values mean a worse match. Reports the statistic only.',
    calc: sample(returns, (x) => {
      if (!standardize(x)) return NaN
      const bins = [0, 0, 0, 0, 0]
      for (const z of x) bins[min(4, floor(5 * cdf(z)))]++
      return squares(bins, x.length / 5) / (x.length / 5)
    }),
  },
  {
    id: 'epps-pulley',
    name: 'Epps–Pulley Normality Test',
    period: 30,
    min: 5,
    max: 60,
    help: 'Compares the empirical characteristic function of standardized log returns with the normal one using Gaussian weighting (β = 1). Higher values indicate a larger mismatch.',
    calc: sample(returns, eppsPulley),
  },
  {
    id: 'sigma-coverage',
    name: 'Empirical Sigma Coverage',
    period: 60,
    min: 5,
    lines: ['Within 1σ', 'Within 2σ', 'Within 3σ'],
    help: 'Percent of log returns within one, two and three population deviations of the window mean. Normal population benchmarks are 68.3%, 95.4% and 99.7%.',
    calc: sample(returns, (x) => {
      if (!standardize(x, false)) return NaN
      const counts = [0, 0, 0]
      for (const z of x) for (let j = 0; j < 3; j++) if (abs(z) <= j + 1) counts[j]++
      return counts.map((k) => (100 * k) / x.length)
    }),
  },
  {
    id: 'laplace-fit',
    name: 'Laplace vs Normal Fit',
    period: 50,
    min: 5,
    levels: [0],
    help: 'Average fitted log likelihood of the Laplace model minus that of the normal model for log returns, in nats per bar. Positive favors a sharper peak and heavier tails.',
    calc: sample(returns, (x) => {
      const sd = sqrt(squares(x) / x.length)
      const scale = mean(distances(x, median(x.sort())))
      return scale > 0 ? log(sd / scale) + 0.5 * log(Math.PI / 2) - 0.5 : NaN
    }),
  },
]

// Compare successive, non-overlapping samples of N observations each.
// Merge equal values as a block so the input order never breaks ties.
function pooled(x, y, visit) {
  x.sort()
  y.sort()
  let i = 0,
    j = 0
  while (i < x.length || j < y.length) {
    const value = min(x[i] ?? Infinity, y[j] ?? Infinity)
    const a = i,
      b = j
    while (x[i] === value) i++
    while (y[j] === value) j++
    visit(value, i, j, i - a, j - b)
  }
}

function shiftEstimate(x, y) {
  const deltas = new Float64Array(x.length * y.length)
  let k = 0
  for (const a of x) for (const b of y) deltas[k++] = a - b
  return median(deltas.sort())
}

function medianTest(x, y) {
  const combined = new Float64Array(2 * x.length)
  combined.set(x)
  combined.set(y, x.length)
  const m = median(combined.sort())
  let a = 0,
    b = 0,
    c = 0,
    d = 0
  for (const v of x) {
    if (v > m) a++
    if (v < m) b++
  }
  for (const v of y) {
    if (v > m) c++
    if (v < m) d++
  }
  return ratio((a + b + c + d) * (a * d - b * c) ** 2, (a + b) * (c + d) * (a + c) * (b + d))
}

function moodScale(x, y) {
  const n = x.length
  let sum = 0,
    sq = 0,
    recent = 0
  pooled(x, y, (_, i, j, a, b) => {
    const score = (i + j - (a + b) / 2 - n) ** 2
    recent += score * a
    sum += score * (a + b)
    sq += score ** 2 * (a + b)
  })
  // Conditional variance for a random half-sample of the tied scores.
  const variance = (2 * n * sq - sum * sum) / (4 * (2 * n - 1))
  return ratio(recent - sum / 2, sqrt(variance))
}

function brownForsythe(x, y) {
  const a = distances(x, median(x.sort())),
    b = distances(y, median(y.sort()))
  const n = x.length
  return ratio(n * (n - 1) * (mean(a) - mean(b)) ** 2, squares(a) + squares(b))
}

function kernelDistance(x, y) {
  const n = x.length
  const h = sqrt((squares(x) + squares(y)) / 2 / n + ((mean(x) - mean(y)) / 2) ** 2)
  if (!h) return 0
  const kernel = (a, b) => exp(-0.5 * ((a - b) / h) ** 2)
  // Pair equal ranks before subtracting to give exact zero for permutations.
  x.sort()
  y.sort()
  let sum = 0
  for (let i = 0; i < n; i++) {
    sum += 2 * (1 - kernel(x[i], y[i]))
    for (let j = 0; j < i; j++) {
      const a = kernel(x[i], x[j]) - kernel(x[i], y[j])
      const b = kernel(y[i], y[j]) - kernel(y[i], x[j])
      sum += 2 * (a + b)
    }
  }
  return sqrt(max(0, sum)) / n
}

const shifts = [
  {
    id: 'mmd',
    name: 'Maximum Mean Discrepancy',
    alias: 'Gaussian kernel MMD',
    period: 20,
    min: 3,
    max: 40,
    help: 'Gaussian kernel distance between the latest N point changes and the preceding N. Uses the pooled population deviation as bandwidth and includes self-pairs. Larger means less alike.',
    calc: compare(change, kernelDistance),
  },
  {
    id: 'welch',
    name: 'Welch Mean Shift',
    alias: 'Two sample t statistic',
    period: 30,
    levels: [0],
    help: 'Difference between mean point changes in the latest N bars and the preceding N, in estimated standard errors. Positive means the recent average is higher.',
    calc: compare(change, (x, y) =>
      ratio(mean(x) - mean(y), sqrt((squares(x) + squares(y)) / (x.length * (x.length - 1)))),
    ),
  },
  {
    id: 'hodges-lehmann-shift',
    name: 'Hodges–Lehmann Shift',
    alias: 'Two sample location difference',
    period: 20,
    max: 40,
    levels: [0],
    help: 'Median of all differences between a recent and a prior point change across consecutive N-bar windows. Positive means a typical move shifted upward.',
    calc: compare(change, shiftEstimate),
  },
  {
    id: 'mann-whitney',
    name: 'Mann–Whitney Superiority',
    alias: 'Common language effect size',
    period: 30,
    levels: [50],
    help: 'Percent of all cross-window pairs where the newer point change beats the older one. Ties count half. Uses the latest N changes and the preceding N.',
    calc: compare(change, (x, y) => {
      let wins = 0
      pooled(x, y, (_, i, j, a, b) => {
        wins += a * (j - b / 2)
      })
      return (100 * wins) / (x.length * y.length)
    }),
  },
  {
    id: 'median-test',
    name: 'Mood Median Test',
    period: 30,
    min: 5,
    help: 'Pearson chi-square for counts above and below the pooled median in two consecutive windows of N point changes. Exact median ties are omitted. High values suggest a location shift.',
    calc: compare(change, medianTest),
  },
  {
    id: 'mood-scale',
    name: 'Mood Scale Score',
    period: 30,
    min: 4,
    levels: [0],
    help: 'Standardized sum of squared distances from the central pooled rank for the newest N changes versus the preceding N. Ties use midranks. Positive means more extremes, assuming similar centers.',
    calc: compare(change, moodScale),
  },
  {
    id: 'brown-forsythe',
    name: 'Brown–Forsythe Dispersion Test',
    alias: 'Median Levene test',
    period: 30,
    min: 3,
    help: 'F statistic comparing absolute distances to each group median across two successive windows of N point changes. Larger values indicate unequal spread.',
    calc: compare(change, brownForsythe),
  },
  {
    id: 'two-sample-ks',
    name: 'Two-Sample Kolmogorov–Smirnov',
    alias: 'KS distance',
    period: 30,
    help: 'Largest absolute gap in percentage points between empirical distributions of the latest N point changes and the preceding N. Zero means identical distributions.',
    calc: compare(change, (x, y) => {
      let d = 0
      pooled(x, y, (_, i, j) => {
        d = max(d, abs(i - j))
      })
      return (100 * d) / x.length
    }),
  },
  {
    id: 'two-sample-ad',
    name: 'Two-Sample Anderson–Darling',
    period: 30,
    min: 4,
    help: 'Compares two successive sets of N point changes, emphasizing cumulative differences in the tails. Uses the right-side empirical distribution with ties grouped. Higher means less alike.',
    calc: compare(change, (x, y) => {
      let sum = 0
      pooled(x, y, (_, i, j, a, b) => {
        const k = i + j
        if (k < 2 * x.length) sum += ((a + b) * (i - j) ** 2) / (k * (2 * x.length - k))
      })
      return sum
    }),
  },
  {
    id: 'wasserstein',
    name: 'Wasserstein Distance',
    alias: 'Earth mover distance W1',
    period: 30,
    help: 'Mean absolute gap between matching ranks of the latest N point changes and the previous N. Measures how far the distribution moved, in points.',
    calc: compare(change, (x, y) => {
      x.sort()
      y.sort()
      let sum = 0
      for (let i = 0; i < x.length; i++) sum += abs(x[i] - y[i])
      return sum / x.length
    }),
  },
  {
    id: 'energy',
    name: 'Energy Distance',
    period: 30,
    help: 'Square root of twice the integrated squared gap between the empirical distributions of two consecutive N-bar samples of point changes. Large sustained gaps receive extra weight.',
    calc: compare(change, (x, y) => {
      let area = 0,
        prev = 0,
        gap = 0
      pooled(x, y, (v, i, j) => {
        area += (v - prev) * gap * gap
        prev = v
        gap = (i - j) / x.length
      })
      return sqrt(2 * area)
    }),
  },
  {
    id: 'bhattacharyya',
    name: 'Bhattacharyya Distance',
    period: 30,
    min: 3,
    help: 'Distance between normal models fitted to the latest N and preceding N log returns using population deviations. Zero means equal centers and spreads. Blank if either spread vanishes.',
    calc: compare(returns, (x, y) => {
      const a = sqrt(squares(x) / x.length),
        b = sqrt(squares(y) / y.length)
      if (!a || !b) return NaN
      const v = (a * a + b * b) / 2
      return (mean(x) - mean(y)) ** 2 / (8 * v) + 0.5 * Math.log1p((a - b) ** 2 / (2 * a * b))
    }),
  },
  {
    id: 'overlap',
    name: 'Close Distribution Overlap',
    period: 30,
    help: 'Percent of exact closing price observations that can be paired one-to-one at the same price across successive N-bar windows. Repeated prices count up to the smaller frequency.',
    calc: compare(close, (x, y) => {
      let matches = 0
      pooled(x, y, (_, i, j, a, b) => {
        matches += min(a, b)
      })
      return (100 * matches) / x.length
    }),
  },
  {
    id: 'shape-distance',
    name: 'Quantile Shape Distance',
    alias: 'Standardized W2',
    period: 40,
    min: 4,
    help: 'Root mean square gap between corresponding ranks after independently standardizing two consecutive windows of N point changes. Isolates shape differences from shifts in average or scale.',
    calc: compare(change, (x, y) => {
      if (!standardize(x, false) || !standardize(y, false)) return NaN
      x.sort()
      y.sort()
      let total = 0
      for (let i = 0; i < x.length; i++) total += (x[i] - y[i]) ** 2
      return sqrt(total / x.length)
    }),
  },
]

export default [...positioning, ...distribution, ...shape, ...normality, ...shifts]
