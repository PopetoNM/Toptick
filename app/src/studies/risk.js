// Historical performance of one unit of the underlying, without leverage,
// financing, commissions or account cash flows. A period of n means n simple
// returns from n + 1 consecutive positive closes. No bar-to-year conversion.
// All sample windows end at the displayed bar except the forecast backtests.
const { abs, max, min, sqrt, log, exp, expm1, log1p } = Math
const finite = Number.isFinite
const positive = (p) => p > 0 && finite(p)
const divide = (x, y) => (positive(y) && finite(x / y) ? x / y : NaN)
// A computed change of two positive prices carries a few ulps of
// uncertainty, even when the underlying percentage is constant.
const precision = (value) => 8 * Number.EPSILON * max(1, abs(value))
const asc = (a, b) => a - b
const desc = (a, b) => b - a
const tailWindow = { period: 100, min: 20 }
const scope = ' Underlying prices only. Excludes session trades.'

function study(id, name, help, calc, options) {
  return { id, name, help: help + scope, calc, period: 60, ...options }
}

// Equal highs end an episode. Invalid prices interrupt the history. Stage a
// new snapshot even for previews, never mutate an object returned by prev().
function inception(t) {
  const close = t.b().close
  const old = t.prev('history', null)
  if (!positive(close)) return t.put('history', null)
  const peak = max(old?.peak ?? close, close)
  const age = close < peak ? old.age + 1 : 0
  const depth = (peak - close) / peak
  return t.put('history', {
    start: old?.start ?? close,
    bars: (old?.bars ?? -1) + 1,
    peak,
    age,
    depth,
    trough: age ? min(old.trough, close) : close,
    longest: max(age, old?.longest ?? 0),
    worst: max(depth, old?.worst ?? 0),
  })
}

function sinceStart(id, name, help, read, options) {
  return study(
    id,
    name,
    help + ' Starts at the first valid close and restarts after invalid prices.',
    (t) => {
      const path = inception(t)
      return path?.bars ? read(path, t.b().close) : NaN
    },
    { period: undefined, ...options },
  )
}

// Seed the window high with the close immediately preceding its first return.
// Count every subsequent close once, including zero depths at new highs. An
// episode's trough contributes only once to the episode statistics. Measure
// a still-open episode through the current close, never infer a recovery.
function pathStats(t, n, sample) {
  const start = t.b(n).close
  if (!positive(start)) return null
  let peak = start,
    bottom = start,
    peakAt = 0,
    troughAt = 0
  let worst = 0,
    climb = 0,
    area = 0,
    area2 = 0,
    flooded = 0,
    prices = 0
  let barsDown = 0,
    episodes = 0,
    deep = 0,
    volume = 0
  let sumDeep = 0,
    sumDeep2 = 0,
    maxArea = 0,
    descent = 0,
    rebound = 0
  const observations = sample ? [] : null
  function finish(end, recovered) {
    if (!deep) return
    episodes++
    sumDeep += deep
    sumDeep2 += deep * deep
    maxArea = max(maxArea, volume)
    if (deep > worst) {
      worst = deep
      descent = troughAt - peakAt
      rebound = end - troughAt
    }
    if (sample === 'recoveries' && recovered) observations.push(end - peakAt)
    deep = volume = 0
  }
  for (let i = 1; i <= n; i++) {
    const p = t.b(n - i).close
    if (!positive(p)) return null
    if (p >= peak) {
      finish(i, true)
      peak = p
      peakAt = i
    } else barsDown++
    const depth = (peak - p) / peak
    if (depth > deep) {
      deep = depth
      troughAt = i
    }
    bottom = min(bottom, p)
    climb = max(climb, (p - bottom) / bottom)
    prices += p
    flooded += peak - p
    area += depth
    volume += depth
    area2 += depth * depth
    if (sample === 'depths') observations.push(depth)
    if (sample === 'ages') observations.push(i - peakAt)
  }
  finish(n, false)
  const total = (t.b().close - start) / start
  const growth = expm1(log(t.b().close / start) / n)
  return {
    worst,
    climb,
    barsDown,
    episodes,
    sumDeep,
    sumDeep2,
    maxArea,
    descent,
    rebound,
    flooded,
    prices,
    total,
    growth,
    pain: area / n,
    ulcer: sqrt(area2 / n),
    observations,
    openAge: n - peakAt,
  }
}

function path(id, name, help, read, options, sample) {
  return study(
    id,
    name,
    help + ' Peaks reset at the window start.',
    (t, n) => {
      const p = pathStats(t, n, sample)
      return p ? read(p, n) : NaN
    },
    options,
  )
}

// Kaplan-Meier median with at most one right-censored observation. At an
// event time equal to the open age, that episode is still at risk.
function medianRecovery({ observations, openAge }) {
  observations.sort(asc)
  let survival = 1
  for (let i = 0; i < observations.length; i++) {
    const atRisk = observations.length - i + Number(openAge >= observations[i])
    survival *= 1 - 1 / atRisk
    if (survival <= 0.5 + Number.EPSILON) return observations[i]
  }
  return NaN
}

// Descending losses. The empirical 95th percentile uses the inverse CDF.
// Expected shortfall integrates exactly 5% of the mass, even for n % 20 != 0.
// Integer twentieths also avoid floating-point tie errors at the cutoff.
function var95(sorted) {
  return sorted[Math.floor(sorted.length / 20)]
}
function es95(sorted) {
  const n = sorted.length
  let sum = 0
  for (let j = 0; j * 20 < n; j++) sum += min(20, n - 20 * j) * sorted[j]
  return sum / n
}

function excursion(t, n) {
  const entry = t.b(n).close
  if (!positive(entry)) return NaN
  let top = entry,
    bottom = entry
  for (let j = 0; j < n; j++) {
    const { high, low, close } = t.b(j)
    if (!positive(close) || !positive(low) || !positive(high) || high < low) return NaN
    top = max(high, top)
    bottom = min(low, bottom)
  }
  return [(100 * (entry - bottom)) / entry, (100 * (top - entry)) / entry]
}

// CED is a tail mean across paths, distinct from CDaR across individual
// underwater closes. Collect a bounded trailing sample of 10-bar maximum
// drawdowns, including overlaps, without recomputing every path.
function conditionalExpectedDrawdown(t, n) {
  let peak = t.b(10).close,
    worst = 0
  for (let k = 9; k >= 0; k--) {
    const p = t.b(k).close
    if (!positive(p) || !positive(peak)) {
      worst = NaN
      break
    }
    peak = max(peak, p)
    worst = max(worst, (peak - p) / peak)
  }
  const last = t.prev('maxima', [])
  const values = finite(worst) ? [worst, ...last.slice(0, n - 1)] : []
  t.put('maxima', values)
  return values.length === n ? 100 * es95(values.slice().sort(desc)) : NaN
}

const drawdowns = [
  sinceStart(
    'underwater',
    'Underwater Drawdown',
    'Current and record percentage losses from the running closing high. Zero means the close is at a high.',
    (p) => [100 * p.depth, 100 * p.worst],
    { lines: ['Current %', 'Record %'] },
  ),
  sinceStart(
    'time-under-water',
    'Time Under Water',
    'Current and longest consecutive bars below the running closing high. Matching the high ends the episode.',
    (p) => [p.age, p.longest],
    { lines: ['Current bars', 'Longest bars'] },
  ),
  sinceStart(
    'recovery-progress',
    'Drawdown Recovery',
    'Percent of the current peak-to-trough price loss regained. A fresh trough reads 0 and a high reads 100.',
    (p, c) => (p.age ? (100 * (c - p.trough)) / (p.peak - p.trough) : 100),
    { levels: [0, 100] },
  ),
  path(
    'max-drawdown',
    'Maximum Drawdown & Run-Up',
    'Largest ordered peak-to-trough fall and trough-to-peak rise in closing prices, both as positive percentages.',
    (p) => [100 * p.worst, 100 * p.climb],
    { alias: 'MDD maximum drawup', lines: ['Drawdown %', 'Run-up %'] },
  ),
  path(
    'pain-index',
    'Pain Index',
    'Mean percentage below the running closing high. Every bar at a high contributes zero.',
    (p) => 100 * p.pain,
  ),
  path(
    'ulcer',
    'Ulcer Index',
    'Root mean square percentage below the running closing high. Deep or prolonged declines raise the index.',
    (p) => 100 * p.ulcer,
    { alias: 'UI' },
  ),
  path(
    'lake',
    'Lake Ratio',
    'Sum of closing-price deficits below running highs divided by the sum of closes. Larger values mean a greater price-weighted drawdown burden.',
    (p) => divide(p.flooded, p.prices),
  ),
  path(
    'underwater-share',
    'Time in Drawdown',
    'Percentage of closes below the running high. Measures how often the price is underwater regardless of depth.',
    (p, n) => (100 * p.barsDown) / n,
  ),
  path(
    'drawdown-count',
    'Drawdown Frequency',
    'Number of distinct declines below a running closing high. A return to that high separates episodes. Includes an open decline.',
    (p) => p.episodes,
  ),
  path(
    'average-drawdown',
    'Average Drawdown',
    'Average of the deepest percentage loss in each episode, including any open episode. Long episodes get one vote.',
    (p) => divide(100 * p.sumDeep, p.episodes),
  ),
  path(
    'drawdown-length',
    'Mean Drawdown Length',
    'Mean bars spent strictly below a closing high per decline, including time so far in an open decline.',
    (p) => divide(p.barsDown, p.episodes),
  ),
  path(
    'drawdown-stages',
    'Deepest Drawdown Timing',
    'Bars from peak to first trough of the deepest decline, then bars to regain the peak or to the current close if still open. First decline wins ties.',
    (p) => (p.episodes ? [p.descent, p.rebound] : NaN),
    { lines: ['To trough', 'After trough'] },
  ),
  path(
    'recovery-median',
    'Median Recovery Time',
    'Kaplan–Meier median bars from peak to first close back at or above it. Counts the open decline as censored. Blank if the median is unknown.',
    medianRecovery,
    {},
    'recoveries',
  ),
  path(
    'drawdown-area',
    'Largest Drawdown Area',
    'Largest cumulative depth in one decline, in percentage points times bars. Includes an open decline. Both duration and depth matter.',
    (p) => 100 * p.maxArea,
  ),
  path(
    'drawdown-at-risk',
    'Drawdown at Risk',
    '95th percentile of closing drawdown depth in percent. All bars at a high count as zero.',
    (p) => 100 * var95(p.observations.sort(desc)),
    { ...tailWindow, alias: 'DaR' },
    'depths',
  ),
  path(
    'cdar',
    'Conditional Drawdown at Risk',
    'Average percentage depth over the worst 5% of closes, with fractional weight at the cutoff. Includes highs as zero.',
    (p) => 100 * es95(p.observations.sort(desc)),
    { ...tailWindow, alias: 'CDaR' },
    'depths',
  ),
  path(
    'duration-tail',
    'Conditional Drawdown Duration',
    'Average age in bars of the oldest 5% of underwater readings, counting closes at a high as age zero. Long spells contribute multiple observations.',
    (p) => es95(p.observations.sort(desc)),
    tailWindow,
    'ages',
  ),
  study(
    'ced',
    'Conditional Expected Drawdown',
    'Mean of the worst 5% of maximum closing drawdowns in percent across N overlapping 10-bar paths. Each path starts from its own initial close.',
    conditionalExpectedDrawdown,
    { ...tailWindow, alias: 'CED' },
  ),
  study(
    'excursion',
    'Adverse & Favorable Excursion',
    'Largest decline and rise in percent from the close N bars ago to the subsequent lows and highs, floored at zero. Excludes the starting candle.',
    excursion,
    { alias: 'MAE MFE', lines: ['Adverse %', 'Favorable %'] },
  ),
]

const drawdownRatios = [
  study(
    'calmar',
    'Calmar & MAR Ratios',
    'Geometric return per bar divided by maximum closing drawdown, over the rolling window for Calmar and since the first valid close for MAR. No annualization. Invalid prices restart MAR.',
    (t, n) => {
      const history = inception(t)
      const p = pathStats(t, n)
      if (!p || !history || !p.worst) return NaN
      const growth = expm1(log(t.b().close / history.start) / history.bars)
      return [divide(p.growth, p.worst), divide(growth, history.worst)]
    },
    { lines: ['Calmar', 'MAR'], levels: [0] },
  ),
  path(
    'sterling',
    'Sterling Ratio',
    'Geometric return per bar divided by mean episode depth. Uses the average-drawdown convention with no fixed penalty. Includes the open decline.',
    (p) => divide(p.growth * p.episodes, p.sumDeep),
    { levels: [0] },
  ),
  path(
    'burke',
    'Burke Ratio',
    'Geometric return per bar divided by the square root of the sum of squared episode depths. Includes the open decline. Zero cash rate.',
    (p) => divide(p.growth, sqrt(p.sumDeep2)),
    { levels: [0] },
  ),
  path(
    'pain-ratio',
    'Pain Ratio',
    'Geometric return per bar over the Pain Index, with a zero cash rate. Penalizes time and depth below closing highs.',
    (p) => divide(p.growth, p.pain),
    { levels: [0] },
  ),
  path(
    'martin',
    'Martin Ratio',
    'Geometric return per bar over the Ulcer Index. Zero cash rate. Deep drawdowns weigh more than shallow ones.',
    (p) => divide(p.growth, p.ulcer),
    { alias: 'Ulcer Performance Index UPI', levels: [0] },
  ),
  path(
    'recovery-factor',
    'Recovery Factor',
    'Total compounded price return divided by the worst percentage drawdown. A value of one means the net return matched the deepest decline.',
    (p) => divide(p.total, p.worst),
    { levels: [0, 1] },
  ),
  path(
    'return-cdar',
    'Return over CDaR',
    'Geometric return per bar divided by the average depth of the worst 5% of closing drawdown readings.',
    (p) => divide(p.growth, es95(p.observations.sort(desc))),
    { ...tailWindow, levels: [0] },
    'depths',
  ),
]

// No missing observations are imputed. Keep return arrays local so ranking
// observations can never change committed tape data.
function returns(t, n, offset = 0) {
  let prev = t.b(n + offset).close
  if (!positive(prev)) return null
  const x = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const p = t.b(n + offset - i - 1).close
    if (!positive(p)) return null
    x[i] = (p - prev) / prev
    if (!finite(x[i])) return null
    prev = p
  }
  return x
}

function performance(id, name, help, read, options) {
  return study(
    id,
    name,
    help + ' Uses simple close-to-close returns.',
    (t, n) => {
      const x = returns(t, n)
      return x ? read(x, t) : NaN
    },
    options,
  )
}

function mean(x) {
  let sum = 0
  for (const v of x) sum += v
  return sum / x.length
}

function moments(x, shape = false) {
  const m = mean(x)
  let s2 = 0,
    s3 = 0,
    s4 = 0
  for (const r of x) {
    const d = r - m
    s2 += d * d
    if (shape) {
      s3 += d * d * d
      s4 += d * d * d * d
    }
  }
  const n = x.length
  // Identical percentage changes can differ in the last bits after division.
  const sd = sqrt(s2 / (n - 1))
  const constant = sd <= precision(m)
  const stats = { m, sd: constant ? 0 : sd, s2 }
  if (shape) {
    const variance = s2 / n
    stats.skew = constant ? 0 : s3 / n / variance ** 1.5
    stats.kurt = constant ? 3 : s4 / n / (variance * variance)
  }
  return stats
}

function sharpe(x) {
  const { m, sd } = moments(x)
  return divide(m, sd)
}

function adjustedSharpe(x) {
  const { m, sd, skew, kurt } = moments(x, true)
  const s = divide(m, sd)
  return s * (1 + (skew * s) / 6 - ((kurt - 3) * s * s) / 24)
}

// Gaussian CDF via the integrated power series times the Gaussian density.
function normalCDF(z) {
  if (!finite(z)) return NaN
  if (abs(z) >= 8) return Number(z > 0)
  let sum = z,
    term = z
  for (let k = 3; k < 301; k += 2) {
    term *= (z * z) / k
    if (sum + term === sum) break
    sum += term
  }
  return max(0, min(1, 0.5 + (exp((-z * z) / 2) * sum) / sqrt(2 * Math.PI)))
}

function probabilisticSharpe(x) {
  const { m, sd, skew, kurt } = moments(x, true)
  const s = divide(m, sd)
  const v = 1 - skew * s + ((kurt - 1) * s * s) / 4
  return v > 0 ? 100 * normalCDF(s * sqrt((x.length - 1) / v)) : NaN
}

function hacSharpe(x) {
  const { m, sd, s2 } = moments(x)
  if (!sd) return NaN
  const n = x.length
  const lags = min(n - 1, Math.floor(4 * (n / 100) ** (2 / 9)))
  let sum = s2
  for (let lag = 1; lag <= lags; lag++) {
    let cross = 0
    for (let j = lag; j < n; j++) cross += (x[j] - m) * (x[j - lag] - m)
    sum += 2 * (1 - lag / (lags + 1)) * cross
  }
  return divide(m, sqrt(sum / n))
}

function meanGini(x) {
  const n = x.length
  const m = mean(x)
  x.sort()
  let gaps = 0
  // Each jump is crossed by i*(n-i) unordered pairs.
  for (let i = 1; i < n; i++) gaps += i * (n - i) * (x[i] - x[i - 1])
  const gmd = (2 * gaps) / (n * (n - 1))
  return gmd > precision(m) ? divide(m, gmd) : NaN
}

function meanMad(x) {
  const m = mean(x)
  let sum = 0
  for (const r of x) sum += abs(r - m)
  const mad = sum / x.length
  return mad > precision(m) ? divide(m, mad) : NaN
}

// Lower and upper partial moments about a zero hurdle, with zeros retained
// in the full denominator. Conditional gain and loss sizes exclude flat bars.
function partial(id, name, help, read, options) {
  return performance(
    id,
    name,
    help,
    (x) => {
      let gain = 0,
        loss = 0,
        wins = 0,
        losses = 0,
        up2 = 0,
        down2 = 0,
        down3 = 0
      for (const r of x) {
        if (r > 0) {
          gain += r
          up2 += r * r
          wins++
        } else if (r < 0) {
          loss -= r
          down2 += r * r
          down3 -= r * r * r
          losses++
        }
      }
      const n = x.length
      return read({ gain, loss, wins, losses, up2, down2, down3, n, m: (gain - loss) / n })
    },
    options,
  )
}

function serenity(x, t) {
  const p = pathStats(t, x.length, 'depths')
  const { sd } = moments(x)
  const pitfall = divide(es95(p.observations.sort(desc)), sd)
  return divide(p.growth, p.ulcer * pitfall)
}

const riskAdjusted = [
  performance(
    'sharpe',
    'Sharpe Ratio',
    'Mean return per bar divided by sample standard deviation. Zero cash rate, no annualization.',
    sharpe,
    { levels: [0] },
  ),
  performance(
    'adjusted-sharpe',
    'Adjusted Sharpe Ratio',
    'Pézier–White correction to per-bar Sharpe using population skewness and excess kurtosis. Zero cash rate. Unstable in small samples.',
    adjustedSharpe,
    { min: 8, levels: [0] },
  ),
  performance(
    'probabilistic-sharpe',
    'Probabilistic Sharpe Ratio',
    'Estimated probability in percent that the true Sharpe exceeds zero. Uses sample Sharpe, population skewness and kurtosis, and assumes independent returns and zero cash rate.',
    probabilisticSharpe,
    { alias: 'PSR', min: 8, levels: [50, 95] },
  ),
  performance(
    'hac-sharpe',
    'Serial Correlation Adjusted Sharpe',
    'Mean return per bar over Newey–West long-run deviation. Bartlett weights through floor(4 × (N/100)^(2/9)) lags. Zero cash rate.',
    hacSharpe,
    { alias: 'HAC Sharpe', min: 5, levels: [0] },
  ),
  performance(
    'mean-gini',
    'Return to Gini Mean Difference',
    'Mean return per bar divided by the mean absolute gap across all distinct pairs of bars. Zero cash rate.',
    meanGini,
    { levels: [0] },
  ),
  performance(
    'mean-mad',
    'Return to Mean Absolute Deviation',
    'Mean return per bar over mean absolute distance from that mean. Less sensitive to outliers than squared deviation. Zero cash rate.',
    meanMad,
    { alias: 'Mean MAD', levels: [0] },
  ),
  performance(
    'serenity',
    'Serenity Ratio',
    'Geometric return per bar over the Ulcer Index times a penalty equal to 95% conditional drawdown at risk over sample deviation. Window peaks and zero cash rate.',
    serenity,
    { ...tailWindow, levels: [0] },
  ),
  partial(
    'sortino',
    'Sortino Ratio',
    'Mean return per bar divided by downside deviation about zero. All bars count in the denominator, including gains. No annualization.',
    (p) => divide(p.m, sqrt(p.down2 / p.n)),
    { levels: [0] },
  ),
  partial(
    'kappa',
    'Kappa Three Ratio',
    'Mean per-bar return over the cube root of the third lower partial moment about zero. Large losses receive extra weight.',
    (p) => divide(p.m, Math.cbrt(p.down3 / p.n)),
    { alias: 'Kappa 3', levels: [0] },
  ),
  partial(
    'upside-potential',
    'Upside Potential Ratio',
    'Average positive part of each return divided by downside deviation. Full-sample convention with a zero target.',
    (p) => divide(p.gain / p.n, sqrt(p.down2 / p.n)),
    { alias: 'UPR', levels: [1] },
  ),
  partial(
    'farinelli-tibiletti',
    'Farinelli–Tibiletti Ratio',
    'Root mean square gains divided by root mean square losses. Both partial moments use order two and a zero threshold. One means equal magnitudes on this scale.',
    (p) => divide(sqrt(p.up2), sqrt(p.down2)),
    { alias: 'FT ratio', levels: [1] },
  ),
  partial(
    'omega',
    'Omega Ratio',
    'Sum of gains divided by the absolute sum of losses about a zero hurdle. One means gains covered losses. Blank without losses.',
    (p) => divide(p.gain, p.loss),
    { levels: [1] },
  ),
  partial(
    'payoff',
    'Payoff Ratio',
    'Mean positive bar return divided by mean loss magnitude on declining bars. Excludes flat bars. Ignores how often either occurs.',
    (p) => divide(divide(p.gain, p.wins), divide(p.loss, p.losses)),
    { levels: [1] },
  ),
  partial(
    'd-ratio',
    'Bacon D Ratio',
    'Loss magnitude summed over falling bars times their count, divided by total gains times the rising-bar count. Lower values favor gains.',
    (p) => divide(p.loss * p.losses, p.gain * p.wins),
    { levels: [1] },
  ),
]

function bufferedLoss(x) {
  // Largest tail fraction whose average return is still nonpositive.
  x.sort()
  let deficit = 0
  for (let i = 0; i < x.length; i++) {
    if (x[i] > deficit) return (100 * (i + deficit / x[i])) / x.length
    deficit -= x[i]
  }
  return 100
}

const downside = [
  partial(
    'loss-probability',
    'Historical Loss Probability',
    'Percentage of bars with a strictly negative return. Flat bars are part of the sample.',
    (p) => (100 * p.losses) / p.n,
    { levels: [50] },
  ),
  partial(
    'conditional-gain-loss',
    'Average Gain & Loss',
    'Mean gain on rising bars and mean loss magnitude on falling bars, in percent. Excludes flat bars and requires both directions.',
    (p) => (p.wins && p.losses ? [(100 * p.gain) / p.wins, (100 * p.loss) / p.losses] : NaN),
    { lines: ['Gain %', 'Loss %'] },
  ),
  partial(
    'partial-expectation',
    'Expected Upside & Downside',
    'First upper and lower partial moments at zero in percent per bar. Each uses all bars, so both size and frequency matter.',
    (p) => [(100 * p.gain) / p.n, (100 * p.loss) / p.n],
    { lines: ['Upside %', 'Downside %'], alias: 'LPM HPM' },
  ),
  partial(
    'downside-deviation',
    'Downside Deviation',
    'Root mean square loss in percent per bar relative to zero. Positive returns contribute zero and stay in the sample.',
    (p) => 100 * sqrt(p.down2 / p.n),
    { alias: 'Target semideviation' },
  ),
  partial(
    'loss-concentration',
    'Loss Concentration',
    'Herfindahl index in percent of each declining bar’s share of total losses. A single loss reads 100. Lower values indicate more dispersed losses.',
    (p) => divide(100 * p.down2, p.loss * p.loss),
    { alias: 'HHI' },
  ),
  performance(
    'buffered-loss',
    'Buffered Loss Probability',
    'Largest percentage of the worst bars with nonpositive average return, allowing fractional bars. Reads 100 if the full mean is nonpositive.',
    bufferedLoss,
    { alias: 'bPOE' },
  ),
]

// Tail estimates use the loss sign: a negative VaR is a gain even at the
// cutoff. A risk-adjusted ratio needs a strictly positive risk denominator.
const z95 = 1.6448536269514722
const phi95 = exp((-z95 * z95) / 2) / sqrt(2 * Math.PI)
function rankedLosses(x) {
  for (let i = 0; i < x.length; i++) x[i] = -x[i]
  return x.sort(desc)
}
function gaussian(x) {
  const { m, sd } = moments(x)
  return [100 * (sd * z95 - m), 100 * ((sd * phi95) / 0.05 - m)]
}

function modifiedVar(x) {
  const { m, sd, skew, kurt } = moments(x, true)
  const z = -z95
  const corrected =
    z +
    ((z * z - 1) * skew) / 6 +
    ((z * z * z - 3 * z) * (kurt - 3)) / 24 -
    ((2 * z * z * z - 5 * z) * skew * skew) / 36
  return -(m + sd * corrected)
}

// Boudoukh–Richardson–Whitelaw historical simulation. Each age has its
// own weight. Split the cutoff observation for ES, use the lower quantile
// of losses for VaR.
function weightedHistory(x) {
  const decay = 0.97
  const ranked = []
  let weight = 1,
    total = 0
  for (let i = x.length - 1; i >= 0; i--) {
    ranked.push({ loss: -x[i], weight })
    total += weight
    weight *= decay
  }
  ranked.sort((a, b) => b.loss - a.loss)
  let remaining = 0.05 * total,
    sum = 0
  for (const point of ranked) {
    sum += min(remaining, point.weight) * point.loss
    remaining -= point.weight
    if (remaining < 0) return [100 * point.loss, (100 * sum) / (0.05 * total)]
  }
  return NaN
}

// Normalize each shock by *preceding* volatility. The current shock updates
// the scale for the next bar, never the estimate used to normalize itself.
function filteredHistory(t, n) {
  const x = returns(t, n + 20)
  if (!x) return NaN
  let variance = 0
  for (let i = 0; i < 20; i++) variance += (x[i] * x[i]) / 20
  for (let i = 20; i < x.length; i++) {
    const r = x[i]
    if (variance === 0 && r !== 0) return NaN
    x[i - 20] = variance > 0 ? -r / sqrt(variance) : 0
    variance = 0.94 * variance + 0.06 * r * r
  }
  const losses = x.subarray(0, n).sort(desc)
  const scale = 100 * sqrt(variance)
  return [scale * var95(losses), scale * es95(losses)]
}

function esComponents(x, t) {
  const n = x.length
  const cut = rankedLosses(x)[Math.ceil(n / 20) - 1]
  // When several bars land on the boundary, assign them equal fractions.
  let beyond = 0,
    ties = 0
  for (const v of x) {
    if (v > cut) beyond++
    else if (v === cut) ties++
  }
  const fraction = (n - 20 * beyond) / (20 * ties)
  let gaps = 0,
    bodies = 0
  for (let j = 0; j < n; j++) {
    const prev = t.b(j + 1).close
    const { open, close } = t.b(j)
    if (!positive(open)) return NaN
    const loss = (prev - close) / prev
    const w = loss > cut ? 1 : loss === cut ? fraction : 0
    gaps += (w * (prev - open)) / prev
    bodies += (w * (open - close)) / prev
  }
  return [(2000 * gaps) / n, (2000 * bodies) / n]
}

function spectral(x) {
  rankedLosses(x)
  // Integrate exp(-20p) over each observation's probability interval.
  const decay = exp(-20 / x.length)
  let weight = 1,
    sum = 0
  for (const loss of x) {
    sum += weight * loss
    weight *= decay
  }
  return (100 * sum * (1 - decay)) / (1 - weight)
}

function expectile(x) {
  // Once a split satisfies the inequalities this is the unique minimum
  // of asymmetric squared loss. Equal values on either side give the same fit.
  const n = x.length
  rankedLosses(x)
  let tail = 0,
    rest = mean(x) * n
  for (let i = 0; i < n; i++) {
    if (x[i] === x[n - 1]) return 100 * x[i]
    tail += x[i]
    rest -= x[i]
    const level = (19 * tail + rest) / (19 * (i + 1) + n - i - 1)
    if (level >= x[i + 1]) return 100 * level
  }
  return NaN
}

function entropic(x) {
  let worst = -Infinity
  for (const r of x) worst = max(worst, -r)
  let sum = 0
  for (const r of x) sum += exp(100 * (-r - worst))
  return 100 * worst + log(sum / x.length)
}

// EVaR dual: tilt empirical losses until KL divergence from equal weights
// reaches log(1/alpha). Shift by the worst loss to avoid exponential overflow.
function evar(x) {
  let worst = -Infinity,
    best = Infinity
  for (const r of x) {
    worst = max(worst, -r)
    best = min(best, -r)
  }
  let count = 0
  for (let i = 0; i < x.length; i++) {
    if (-x[i] === worst) count++
    x[i] = -x[i] - worst
  }
  if (20 * count >= x.length) return 100 * worst
  const limit = log(20)
  let lo = 0,
    hi = Infinity,
    beta = 1 / (worst - best),
    shift = 0
  for (let j = 0; j < 80; j++) {
    let mass = 0,
      weighted = 0,
      squares = 0
    for (const d of x) {
      const w = exp(beta * d)
      mass += w
      weighted += w * d
      squares += w * d * d
    }
    shift = weighted / mass
    const kl = beta * shift - log(mass / x.length)
    if (abs(kl - limit) < 1e-11) break
    if (kl > limit) hi = beta
    else lo = beta
    // d(KL)/d(beta) = beta times tilted variance. Keep Newton steps
    // inside the bracket and double until the upper bound is located.
    const slope = beta * (squares / mass - shift * shift)
    const next = beta + (limit - kl) / slope
    beta = !finite(hi) ? 2 * beta : next > lo && next < hi ? next : (lo + hi) / 2
  }
  return 100 * (worst + shift)
}

const riskPair = { ...tailWindow, lines: ['VaR %', 'ES %'] }
const tailRisk = [
  performance(
    'var',
    'Historical Value at Risk',
    'Empirical 95th percentile of one-bar losses in percent, using the inverse empirical CDF. A negative reading represents a gain.',
    (x) => 100 * var95(rankedLosses(x)),
    { ...tailWindow, alias: 'VaR' },
  ),
  performance(
    'es',
    'Expected Shortfall',
    'Mean one-bar loss in percent over the worst 5% of returns, splitting the boundary observation if needed. Negative means a gain.',
    (x) => 100 * es95(rankedLosses(x)),
    { ...tailWindow, alias: 'ES CVaR conditional value at risk' },
  ),
  performance(
    'gaussian-var',
    'Gaussian VaR & Expected Shortfall',
    '95% one-bar loss cutoff and mean loss beyond it, in percent under a normal model fitted with sample deviation.',
    gaussian,
    { ...riskPair, alias: 'Parametric VaR' },
  ),
  performance(
    'modified-var',
    'Cornish–Fisher Value at Risk',
    'Approximate 95% one-bar loss in percent using sample deviation, population skewness and excess kurtosis. Extreme moments can distort this expansion.',
    (x) => 100 * modifiedVar(x),
    { ...tailWindow, alias: 'Modified VaR MVaR' },
  ),
  performance(
    'weighted-var',
    'Weighted Historical VaR & ES',
    '95% one-bar loss cutoff and tail mean in percent. Each older return gets 97% of the weight of the following return. Recent shocks matter more.',
    weightedHistory,
    { ...riskPair, alias: 'BRW age weighted' },
  ),
  study(
    'filtered-var',
    'Filtered Historical VaR & ES',
    '95% next-bar loss cutoff and tail mean in percent. Rescales simple closing returns by zero-mean EWMA volatility with 0.94 decay. Seeds variance with 20 prior returns.',
    filteredHistory,
    { ...riskPair, alias: 'FHS' },
  ),
  performance(
    'es-attribution',
    'Expected Shortfall Attribution',
    'Contributions of opening gaps and open-to-close moves to the worst 5% mean loss. Both use the previous close as base. Their sum equals historical ES in percent.',
    esComponents,
    { ...tailWindow, lines: ['Gap %', 'Within bar %'] },
  ),
  performance(
    'spectral',
    'Exponential Spectral Risk',
    'Weighted mean loss in percent per bar. Exponentially declining rank weights with risk aversion 20 emphasize the worst outcomes without a hard cutoff.',
    spectral,
    tailWindow,
  ),
  performance(
    'expectile',
    'Loss Expectile',
    '95% loss expectile in percent per bar. Squared misses above the estimate cost 19 times as much as misses below. Measures severity without targeting a fixed breach rate.',
    expectile,
    tailWindow,
  ),
  performance(
    'entropic',
    'Entropic Risk',
    'Log mean exponential loss in percent per bar with exponential utility and 1% risk tolerance. Higher values indicate greater downside cost.',
    entropic,
  ),
  performance(
    'evar',
    'Entropic Value at Risk',
    '95% exponential-moment upper bound on one-bar expected shortfall in percent, fitted to the empirical loss distribution. Cannot exceed the sample maximum loss.',
    evar,
    { ...tailWindow, alias: 'EVaR' },
  ),
]

function tailRatio(x) {
  const i = Math.floor(x.length / 20)
  x.sort()
  return divide(abs(x[x.length - 1 - i]), abs(x[i]))
}
function rachev(x) {
  const losses = rankedLosses(x)
  const bad = es95(losses)
  return divide(-es95(losses.reverse()), bad)
}

const tailRatios = [
  performance(
    'tail-ratio',
    'Tail Ratio',
    'Absolute upper return cutoff divided by the absolute lower cutoff after trimming 5% of bars from each end. One means equal magnitudes.',
    tailRatio,
    { ...tailWindow, levels: [1] },
  ),
  performance(
    'rachev',
    'Rachev Ratio',
    'Mean return of the best 5% divided by mean loss of the worst 5%. Splits partial observations at each boundary.',
    rachev,
    { ...tailWindow, levels: [1] },
  ),
  performance(
    'starr',
    'STARR Ratio',
    'Mean per-bar return divided by 95% historical expected shortfall. Requires positive tail loss. Zero cash rate.',
    (x) => divide(mean(x), es95(rankedLosses(x))),
    { ...tailWindow, levels: [0], alias: 'Stable tail-adjusted return' },
  ),
  performance(
    'return-var',
    'Return over Value at Risk',
    'Mean per-bar return divided by positive historical 95% VaR. Zero cash rate.',
    (x) => divide(mean(x), var95(rankedLosses(x))),
    { ...tailWindow, levels: [0], alias: 'Reward to VaR' },
  ),
  performance(
    'modified-sharpe',
    'Modified Sharpe Ratio',
    'Mean per-bar return divided by positive 95% Cornish–Fisher VaR. Zero cash rate. Tail estimates can be unstable for extreme samples.',
    (x) => divide(mean(x), modifiedVar(x)),
    { ...tailWindow, levels: [0] },
  ),
]

// Utility-based measures fit the empirical distribution of underlying bar
// returns. No trade outcomes, independent win/loss bets or benchmark series.
function kelly(x) {
  // The expected log-growth derivative is decreasing in exposure.
  function slope(f) {
    let sum = 0
    for (const r of x) sum += r / (1 + f * r)
    return sum
  }
  if (x.every((v) => v === 0)) return NaN
  if (slope(0) <= 0) return 0
  if (slope(1) >= 0) return 100
  let lo = 0,
    hi = 1
  for (let i = 0; i < 36; i++) {
    const f = (lo + hi) / 2
    if (slope(f) > 0) lo = f
    else hi = f
  }
  return 50 * (lo + hi)
}

function morningstar(x) {
  let sum = 0
  for (const r of x) sum += expm1(-2 * log1p(r))
  return 100 * expm1(-0.5 * log1p(sum / x.length))
}

// For positive mean and at least one loss, solve E[U(1 + r / w)] = U(1).
// Work in inverse wealth. The upper endpoint for log utility is ruin on the
// worst bar. For the exponential equation one worst term there already
// reaches n. Both equations have a unique strictly positive root.
function riskiness(x, logarithmic) {
  const m = mean(x)
  let worst = 0
  for (const r of x) worst = max(worst, -r)
  if (!(m > precision(m) && worst > 0)) return NaN
  let lo = 0,
    hi = (logarithmic ? 1 : log(x.length)) / worst
  for (let j = 0; j < 42; j++) {
    const inv = (lo + hi) / 2
    let utility = 0
    for (const r of x) utility += logarithmic ? log1p(r * inv) : -expm1(-r * inv)
    if (utility > 0) lo = inv
    else hi = inv
  }
  return 200 / (lo + hi)
}

function stutzer(x) {
  const m = mean(x)
  if (abs(m) <= precision(m)) return 0
  const sign = Math.sign(m)
  let worst = 0
  for (let j = 0; j < x.length; j++) {
    x[j] *= sign
    worst = max(worst, -x[j])
  }
  if (!worst) return NaN
  // Minimize the exponential moment. At log(n)/worst, the worst observation
  // dominates the derivative since u*exp(-u) <= 1/e for u >= 0.
  let lo = 0,
    hi = log(x.length) / worst
  for (let j = 0; j < 32; j++) {
    const k = (lo + hi) / 2
    let derivative = 0
    for (const r of x) derivative -= r * exp(-k * r)
    if (derivative < 0) lo = k
    else hi = k
  }
  let sum = 0
  for (const r of x) sum += expm1((-r * (lo + hi)) / 2)
  return sign * sqrt(max(0, -2 * log1p(sum / x.length)))
}

const utility = [
  performance(
    'kelly',
    'Empirical Kelly Fraction',
    'Percent exposure maximizing mean log growth on historical bars. Assumes rebalancing each bar, zero cash return and 0–100% exposure. Blank for an entirely flat window.',
    kelly,
    { levels: [0, 100] },
  ),
  performance(
    'mrar',
    'Morningstar Risk-Adjusted Return',
    'Per-bar certainty equivalent in percent under the Morningstar power-utility formula with risk aversion parameter 2 and zero cash rate. No annualization.',
    morningstar,
    { alias: 'MRAR', levels: [0] },
  ),
  performance(
    'aumann-serrano',
    'Aumann–Serrano Risk Index',
    'Risk tolerance as a percent of price exposure where exponential utility breaks even on one bar. Requires a positive mean and at least one loss. Higher means riskier.',
    (x) => riskiness(x, false),
  ),
  performance(
    'foster-hart',
    'Foster–Hart Riskiness',
    'Break-even wealth for mean log growth, as a percent of fixed price exposure. Requires a positive mean and at least one loss. Higher means more capital is needed.',
    (x) => riskiness(x, true),
  ),
  performance(
    'stutzer',
    'Stutzer Index',
    'Signed per-bar index from the minimum exponential moment around zero. Measures how quickly the chance of a wrong-sign sample mean decays under independent sampling. Requires both signs for a nonzero mean.',
    stutzer,
    { levels: [0] },
  ),
]

// Evaluate a historical forecast fixed at the PREVIOUS close. One observed
// loss enters each backtest step. Every rolling helper is called on every bar,
// including warm-up and invalid samples. Tests use non-overlapping one-bar
// outcomes, though neighboring forecasts share estimation observations.
function backtest(id, name, help, score, options) {
  return study(
    id,
    name,
    help +
      ' Scores N one-bar losses against 95% historical forecasts from the preceding N simple closing returns.',
    (t, n) => {
      const x = returns(t, n, 1)
      const close = t.b().close
      const prev = t.b(1).close
      const valid = x && positive(close)
      const losses = valid ? rankedLosses(x) : null
      const q = valid ? var95(losses) : NaN
      const es = valid ? es95(losses) : NaN
      const loss = valid ? (prev - close) / prev : NaN
      const hit = finite(loss) ? Number(loss > q) : NaN
      return score(t, n, hit, loss, q, es)
    },
    { period: 60, min: 20, ...options },
  )
}

function binomialLogLikelihood(hits, n, p = hits / n) {
  if (n === 0) return 0
  return (hits ? hits * log(p) : 0) + (n > hits ? (n - hits) * log1p(-p) : 0)
}
function kupiec(t, n, hit) {
  const hits = t.sum('exceptions', hit, n)
  if (!finite(hits)) return NaN
  return max(0, 2 * (binomialLogLikelihood(hits, n) - binomialLogLikelihood(hits, n, 0.05)))
}
function independence(t, n, hit) {
  const prev = t.lag('prior', hit, 1)
  const before = t.sum('from-hit', finite(hit) ? prev : NaN, n - 1)
  const hits = t.sum('hits', hit, n - 1)
  const both = t.sum('both', prev * hit, n - 1)
  if (!(before > 0 && before < n - 1 && finite(both))) return NaN
  const alternate =
    binomialLogLikelihood(both, before) + binomialLogLikelihood(hits - both, n - 1 - before)
  return max(0, 2 * (alternate - binomialLogLikelihood(hits, n - 1)))
}

const validation = [
  backtest(
    'var-breaches',
    'VaR Breach Rate',
    'Percent of actual losses strictly above the prior cutoff. Compare with 5%. Discrete prices and ties can reduce breaches.',
    (t, n, hit) => 100 * t.sma('hits', hit, n),
    { levels: [5] },
  ),
  backtest(
    'kupiec',
    'Kupiec Coverage Test',
    'Likelihood ratio for a 5% VaR breach rate. The 3.84 guide is an asymptotic 5% threshold under independent hits. Small samples and ties can distort it.',
    kupiec,
    { alias: 'POF unconditional coverage', levels: [3.841] },
  ),
  backtest(
    'christoffersen',
    'Christoffersen Independence Test',
    'Likelihood ratio for VaR breach clustering across adjacent bars. The 3.84 guide is an approximate 5% threshold. Requires both prior states. Sparse breaches reduce power.',
    independence,
    { levels: [3.841] },
  ),
  backtest(
    'quantile-score',
    'VaR Quantile Score',
    'Average pinball loss in basis points. A cutoff miss on the loss side costs 19 times the same miss on the other side. Lower is better on the same sample.',
    (t, n, h, l, q) => 10000 * t.sma('score', (h - 0.05) * (l - q), n),
  ),
  backtest(
    'es-residual',
    'Expected Shortfall Residual',
    'Mean actual loss minus forecast ES in percentage points on VaR breaches only. Positive means tail losses exceeded estimates. Blank without breaches.',
    (t, n, h, l, q, es) => divide(100 * t.sum('residual', h * (l - es), n), t.sum('hits', h, n)),
    { alias: 'McNeil Frey exceedance residual', levels: [0] },
  ),
  backtest(
    'fz-score',
    'Joint VaR & ES Score',
    'Mean Fissler–Ziegel zero score in decimal-return units. Lower scores favor better joint forecasts on the same sample. Requires strictly positive forecast ES.',
    (t, n, h, l, q, es) =>
      t.sma('score', es > 0 ? (20 * max(0, l - q) + q) / es + log(es) - 1 : NaN, n),
    { alias: 'FZ0' },
  ),
]

export default [
  ...drawdowns,
  ...drawdownRatios,
  ...riskAdjusted,
  ...downside,
  ...tailRisk,
  ...tailRatios,
  ...utility,
  ...validation,
]
