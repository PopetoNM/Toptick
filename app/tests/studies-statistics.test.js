import test from 'node:test'
import assert from 'node:assert/strict'
import statistics from '../src/studies/statistics.js'
import { runner } from '../src/studies/stream.js'

const studies = new Map(statistics.map((s) => [s.id, s]))
const bar = (close, i) => ({
  time: i * 60,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 10,
})

function result(id, prices, n = prices.length) {
  const next = runner(studies.get(id), n)
  return prices.map((price, i) => next(bar(price, i))).at(-1)
}

function changes(steps) {
  let x = 1000
  return [x, ...steps.map((d) => (x += d))]
}

// Powers of two give simple log returns in units of log(2), without
// cancellation in the generated price path.
function logChanges(steps) {
  let x = 1
  return [x, ...steps.map((d) => (x *= 2 ** d))]
}

function check(id, prices, expected, n = prices.length, tolerance = 1e-9) {
  const values = result(id, prices, n)
  const target = [expected].flat()
  assert.equal(values.length, target.length, id)
  for (let i = 0; i < values.length; i++) {
    assert.ok(
      Math.abs(values[i] - target[i]) <= tolerance * Math.max(1, Math.abs(target[i])),
      id + '[' + i + '] got ' + values[i] + ', expected ' + target[i],
    )
  }
}

test('relative scores use their documented baselines, including ties and the forecast origin', () => {
  check('z-score', [1, 2, 3, 4, 5], Math.SQRT2)
  check('modified-z', [1, 2, 3, 4, 103], 100 * 0.6744897501960817)
  check('predictive-t', changes([1, 2, 3, 5]), 3 / Math.sqrt(4 / 3), 3)
  check('percentile-rank', [1, 3, 3, 5, 3], 50, 4)
  check('boxplot', [2, 4, 6, 8, 10, 16], 2, 5)
  check('boxplot', [2, 4, 6, 8, 10, 1], -0.75, 5)
  check('neighbour-distance', [3, 4, 5, 6, 7, 9], [2, 6], 5)
  check('crps', [1, 4, 7, 5], 7 / 3 - 12 / 9, 3)
  const h = ((0.9 * 2) / 1.34) * 5 ** -0.2
  const support = 1 + 2 * Math.exp(-0.5 / h ** 2) + 2 * Math.exp(-2 / h ** 2)
  check('kernel-density', [1, 2, 3, 4, 5, 3], support / (5 * h * Math.sqrt(2 * Math.PI)), 5)
})

test('outlier statistics, signed ranks and empirical likelihood handle repeated moves', () => {
  check('conformal', changes([1, 2, 3, 4, 30]), 20, 5)
  check('conformal', changes([1, 2, 3, 4, 5]), 40, 5)
  check('grubbs', changes([1, 1, 1, 1, 9]), 4 / Math.sqrt(5), 5)
  check('dixon', changes([1, 2, 3, 10]), [1 / 9, 7 / 9], 4)
  check('signed-rank', changes([0, 1, -1, 2, 3]), 70, 5)
  const root = Math.sqrt(2 * (4 * Math.log(1.6) + Math.log(0.4)))
  check('empirical-likelihood', changes([1, 1, 1, 1, -1]), root, 5)
  check('empirical-likelihood', changes([-1, -1, -1, -1, 1]), -root, 5)
  assert.ok(Number.isNaN(result('empirical-likelihood', changes([1, 2, 3, 4, 5]), 5)[0]))
  const isolated = Array(250).fill(100).concat(200)
  check('chauvenet', isolated, 1, 250)
  assert.ok(Number.isFinite(result('anderson-darling', isolated, 250)[0]))
})

test('joint body and range distance uses only earlier candles and detects singular covariance', () => {
  const next = runner(studies.get('mahalanobis'), 4)
  const candle = (body, range) => ({ open: 100, close: 100 + body, low: 99, high: 99 + range })
  for (const [a, b] of [
    [-1, 2],
    [1, 2],
    [-1, 4],
    [1, 4],
  ])
    assert.ok(Number.isNaN(next(candle(a, b))[0]))
  // Sample covariance is diagonal with entries 4/3. Current residual is (2,2).
  assert.ok(Math.abs(next(candle(2, 5))[0] - Math.sqrt(6)) < 1e-12)
  assert.ok(Number.isNaN(result('mahalanobis', [1, 2, 3, 4, 5], 4)[0]))
})

test('dispersion measures use the correct order statistics, divisors and scale constants', () => {
  const prices = [1, 2, 4, 8, 16]
  for (const [id, expected] of Object.entries({
    variance: 29.76,
    'mean-deviation': 4.64,
    mad: 3,
    iqr: 6,
    'quartile-dispersion': 60,
    gmd: 7.2,
    qn: 3 * 2.219144465985076,
    sn: 3 * 1.1926,
    biweight: 5.520254049520073,
    'huber-scale': Math.sqrt(29 / (5 * 0.77846521617447 - 2.25)),
    greenwood: 85 / 225,
    shorth: 3,
  }))
    check(id, prices, expected)
  check(
    'variance',
    prices.map((v) => 1e10 + v),
    29.76,
  )
  check('winsorized', [0, 1, 2, 3, 4, 5, 6, 7, 8, 100], Math.sqrt(66.5 / 9))
  check('mode-share', [5, 5, 5, 6, 6], 60)
  check('otsu', [1, 1, 9, 9], 100)
  check('gini', changes([0, 0, 0, 8]), 0.75, 4)
})

test('Qn, Sn and medcouple use the even-sample rank conventions', () => {
  const x = [3, 3, 6, 11, 13, 28]
  const ascending = (a, b) => a - b
  const pairs = x.flatMap((v, i) => x.slice(i + 1).map((w) => w - v)).sort(ascending)
  const spread = x.map((v) => x.map((w) => Math.abs(v - w)).sort(ascending)[3]).sort(ascending)
  check('qn', x, 2.219144465985076 * pairs[5])
  check('sn', x, 1.1926 * spread[2])
  check('medcouple', [1, 2, 2, 2, 3], 0)
  check('medcouple', [1, 2, 4, 8, 16], 1 / 3)
  check('medcouple', [16, 15, 13, 9, 1], -1 / 3)
})

test('order statistic intervals, interpolated quartiles and asymmetric least squares differ', () => {
  const prices = changes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  check('change-quartiles', prices, [5.5, 3.25, 7.75], 10)
  check('median-interval', prices, [5.5, 2, 9], 10)
  check('median-interval', changes([1, 2, 3, 4, 5, 6]), [3.5, 1, 6], 6)
  check('expectiles', logChanges([-1, -1, 1, 1]), [0, -5000 * Math.LN2, 5000 * Math.LN2], 4)
})

test('robust shape estimates agree with enumerated L-moment subsamples and mirrored ranks', () => {
  const prices = [1, 2, 4, 8, 16]
  check('pearson-skew', prices, (3 * 2.2) / Math.sqrt(29.76))
  check('bowley', prices, 1 / 3)
  // Means over all sorted pairs, triples and quadruples give L2=3.6, L3=1.6, L4=0.6.
  check('l-skewness', changes(prices), 4 / 9, 5)
  check('l-kurtosis', changes(prices), 1 / 6, 5)
  check('mirror', changes(prices), (100 * 11) / 21, 5)
  check('mirror', changes([-4, -2, 2, 4]), 0, 4)
})

test('log-return shape and normal fit match independent reference values', () => {
  // Reference distribution in units of log(2). Gaussian probabilities and
  // Blom quantiles computed independently with Python statistics.NormalDist.
  const steps = [
    -4, -3, -2, -2, -1, -1, -1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 3, 7,
  ]
  const prices = logChanges(steps)
  for (const [id, expected] of Object.entries({
    skewness: 1.163943315828121,
    kurtosis: 3.763668791775392,
    moors: 1.5,
    'hogg-q': 3.4722222222222223,
    'hogg-skew': 6.28 / 3.72,
    hill: Math.log(28 / 9) / 2,
    geary: 0.6976794331250428,
    'studentized-range': 5.1418339078491035,
    'jarque-bera': 13.267561024620015,
    dagostino: 12.360254736676268,
    'anderson-darling': 0.7780952499852276,
    'cramer-von-mises': 0.1295048341776726,
    lilliefors: 0.17358171170086156,
    'shapiro-francia': 0.8842332978592466,
    'chi-square': 0.8,
    'epps-pulley': 0.32993174814947324,
    'sigma-coverage': [84, 96, 96],
    'laplace-fit': 0.10122270735257555,
  }))
    check(id, prices, expected, steps.length)
  check(
    'bimodality',
    steps.map((x) => x + 100),
    0.32802147976528306,
  )
})

test('non-overlapping window comparisons preserve ties, direction and physical units', () => {
  const steps = [0, 1, 2, 3, 4, 2, 3, 4, 5, 6]
  const prices = changes(steps)
  for (const [id, expected] of Object.entries({
    welch: 2,
    'hodges-lehmann-shift': 2,
    'mann-whitney': 82,
    'median-test': 2,
    'mood-scale': 0,
    'brown-forsythe': 0,
    'two-sample-ks': 40,
    'two-sample-ad': 59 / 36,
    wasserstein: 2,
    energy: Math.sqrt(2 * 2.32 - 1.6 - 1.6), // cross-pair and two within-sample mean gaps
    'shape-distance': 0,
  }))
    check(id, prices, expected, 5)
  check('mann-whitney', changes(steps.toReversed()), 18, 5)
  check('bhattacharyya', logChanges(steps), 0.25, 5)
  check('overlap', [1, 1, 2, 2, 3, 3, 1, 1, 1, 1, 2, 3], 200 / 3, 6)
  check('brown-forsythe', changes([-1, 0, 1, -2, 0, 2]), 0.8, 3)
  check('mmd', changes([1, 1, 1, 2, 2, 2]), Math.sqrt(2 - 2 * Math.exp(-2)), 3)
  check('mmd', changes([1, 2, 3, 3, 1, 2]), 0, 3)
  assert.ok(result('mood-scale', changes([-1, -1, 1, 1, -5, -5, 5, 5]), 4)[0] > 0)
})

test('warm-up matches the number of closes, changes, prior or paired windows required', () => {
  for (const [id, n, inputs] of [
    ['z-score', 4, 4],
    ['percentile-rank', 4, 5],
    ['change-quartiles', 4, 5],
    ['predictive-t', 4, 6],
    ['shapiro-francia', 5, 6],
    ['overlap', 4, 8],
    ['wasserstein', 4, 9],
  ]) {
    const next = runner(studies.get(id), n)
    for (let i = 0; i < inputs; i++) {
      const values = next(bar(100 + i * i, i))
      assert.ok(values.every(i === inputs - 1 ? Number.isFinite : Number.isNaN), id)
    }
  }
})

test('flat tapes keep meaningful zeros, and undefined ratios or invalid log inputs stay blank', () => {
  const flat = Array(41).fill(100)
  for (const id of [
    'variance',
    'mad',
    'gmd',
    'qn',
    'sn',
    'biweight',
    'huber-scale',
    'shorth',
    'gini',
    'otsu',
    'wasserstein',
    'energy',
    'mmd',
  ])
    check(id, flat, 0, 20)
  for (const id of [
    'z-score',
    'modified-z',
    'skewness',
    'kurtosis',
    'shapiro-francia',
    'lilliefors',
    'welch',
    'mood-scale',
    'brown-forsythe',
  ]) {
    assert.ok(result(id, flat, 20).every(Number.isNaN), id)
  }
  check('percentile-rank', flat, 50, 20)
  check('conformal', flat, 100, 20)
  check('mann-whitney', flat, 50, 20)
  check('overlap', flat, 100, 20)
  for (const bad of [0, -5, NaN]) {
    const next = runner(studies.get('skewness'), 3)
    const series = [bad, 10, 11, 13, 10].map((c, i) => next(bar(c, i))[0])
    assert.ok(series.slice(0, 4).every(Number.isNaN))
    assert.ok(Number.isFinite(series[4]))
  }
})

test('all studies are preview-safe and recover when an invalid observation leaves the window', () => {
  assert.equal(studies.size, statistics.length)
  for (const s of studies.values()) {
    const n = s.period
    assert.ok(n >= (s.min ?? 2) && n <= (s.max ?? 250), s.id)
    const live = runner(s),
      committed = runner(s)
    const width = s.lines?.length ?? 1
    let valid = false
    for (let i = 0; i < 2 * n + 12; i++) {
      const price = 500 + Math.sin(i / 3) * 4 + Math.cos(i * 1.71)
      const b = bar(price, i)
      b.open = price + Math.sin(i) * 0.75
      b.high += 0.5 * Math.cos(i / 4) ** 2
      if (i === 2) b.close = NaN
      const expected = committed(b)
      assert.equal(expected.length, width, s.id)
      assert.ok(
        expected.every((x) => Number.isFinite(x) || Number.isNaN(x)),
        s.id,
      )
      if (i < n + 2) assert.ok(expected.every(Number.isNaN), s.id)
      if (expected.every(Number.isFinite)) valid = true
      live(bar(900, i), false)
      assert.deepEqual(live(b, false), expected, s.id)
      assert.deepEqual(live(b), expected, s.id)
    }
    assert.ok(valid, s.id)
  }
})
