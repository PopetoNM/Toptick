import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/regression.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const sequence = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const bar = (close, i = 0) => ({
  time: 1700000000 + 60 * i,
  open: close,
  close,
  high: close + 1,
  low: close - 1,
  volume: 5 + (i % 11),
})
function plot(id, n, prices) {
  const step = runner(byId.get(id), n)
  return prices.map((p, i) => step(typeof p === 'number' ? bar(p, i) : p))
}
const last = (id, n, prices) => plot(id, n, prices).at(-1)
function near(actual, expected, label = '', tolerance = 1e-8) {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    label + ' got ' + actual + ', expected ' + expected,
  )
}
function check(id, n, prices, ...expected) {
  const result = last(id, n, prices)
  assert.equal(result.length, expected.length, id)
  expected.forEach((v, i) => near(result[i], v, id))
}

const sample = [94, 101, 99, 102, 105, 98, 107, 105, 103, 109, 108, 115, 111, 118, 116]

test('linear endpoints, errors, fitted channels and next-bar intervals have different scales', () => {
  // y-hat = 9.8 + 1.3x. Residuals are 0.2, -0.1, 0.6, -1.7, 1.
  const p = [10, 11, 13, 12, 16]
  const se = Math.sqrt(4.3 / 3),
    sigma = Math.sqrt(4.3 / 5)
  const mean = se * Math.sqrt(0.6),
    prediction = se * Math.sqrt(2.1)
  check('linear', 5, p, 15)
  check('tsf', 5, p, 16.3)
  check('slope', 5, p, 1.3)
  check('standard-error', 5, p, se)
  check('r-squared', 5, p, 1 - 4.3 / 21.2)
  check('channel', 5, p, 15, 15 + 2 * sigma, 15 - 2 * sigma)
  check('confidence', 5, p, 15, 15 + 1.96 * mean, 15 - 1.96 * mean)
  check('raff', 5, p, 15, 17.7, 12.3)
  check('projection', 5, p, 17, 12.3)
  check('projection-oscillator', 5, p, (100 * 3.7) / 4.7)
  check('prediction', 5, [...p, 17], 16.3, 16.3 + 1.96 * prediction, 16.3 - 1.96 * prediction)
  check('forecast-oscillator', 5, [...p, 17], 70 / 17)
  check('studentized', 5, [...p, 17], 0.7 / prediction)
  assert.deepEqual(last('prediction', 5, p), [NaN, NaN, NaN])
  assert.deepEqual(last('standard-error-bands', 5, [...p, 17]), [NaN, NaN, NaN])
  check('standard-error-bands', 5, [1, 2, 3, 4, 5, 6, 7], 6, 6, 6)
})

test('translated prices preserve tick-sized slopes and scatter over a long window', () => {
  const p = sequence(250, (i) => 1e9 + i / 8 + (i % 3) / 4)
  for (const id of ['slope', 'r-squared', 'standard-error', 'slope-t', 'press', 'kpss']) {
    near(
      last(id, 250, p)[0],
      last(
        id,
        250,
        p.map((x) => x - 1e9),
      )[0],
      id,
    )
  }
})

test('polynomials recover exact curves, a hinge and an unknown discontinuity', () => {
  const parabola = sequence(15, (i) => 100 + 2 * i + 0.75 * i ** 2)
  const cubic = parabola.map((p, i) => p - i ** 3 / 16)
  check('quadratic', 15, parabola, parabola.at(-1))
  check('loess', 15, parabola, parabola.at(-1))
  check('acceleration', 15, parabola, 1.5)
  check('cubic', 15, cubic, cubic.at(-1))
  check(
    'hinge',
    15,
    sequence(15, (i) => 200 + 3 * i - 4 * Math.max(0, i - 7)),
    3,
    -1,
  )
  check(
    'break',
    15,
    sequence(15, (i) => (i < 9 ? 100 - i : 60 + 2 * i)),
    88,
    86,
  )
})

test('logarithmic models use the right axis and reject nonpositive inputs', () => {
  const exponential = sequence(15, (i) => 30 * Math.exp(i / 1000))
  const end = exponential.at(-1)
  check('log-channel', 15, exponential, end, end, end)
  check('clenow', 15, exponential, 100 * Math.expm1(0.252))
  check(
    'log-time',
    15,
    sequence(15, (i) => 40 + Math.log(i + 1)),
    40 + Math.log(15),
  )
  check(
    'power',
    15,
    sequence(15, (i) => 80 * (i + 1) ** 0.4),
    80 * 15 ** 0.4,
  )
  for (const id of ['power', 'clenow', 'log-channel']) {
    for (const bad of [0, -1]) {
      assert.ok(last(id, 5, [10, 11, bad, 12, 16]).every(Number.isNaN), id)
      assert.ok(last(id, 5, [10, 11, 12, 16, bad]).every(Number.isNaN), id)
    }
  }
})

// Batch weighted least squares using the normal equations with x = 0..N-1.
function weightedEndpoint(y, weights) {
  let a = 0,
    b = 0,
    c = 0,
    d = 0,
    e = 0
  weights.forEach((w, i) => {
    a += w
    b += i * w
    c += i * i * w
    d += w * y[i]
    e += i * w * y[i]
  })
  return (c * d - b * e + (y.length - 1) * (a * e - b * d)) / (a * c - b * b)
}

test('volume, recursive and local weights agree with independent batch normal equations', () => {
  const w = sample.map((_, i) => (i % 4) ** 2)
  check(
    'volume-weighted',
    15,
    sample.map((p, i) => ({ ...bar(p, i), volume: w[i] })),
    weightedEndpoint(sample, w),
  )
  assert.ok(
    Number.isNaN(
      last(
        'volume-weighted',
        15,
        sample.map((p, i) => ({ ...bar(p, i), volume: Number(i === 0) })),
      )[0],
    ),
  )
  const recursive = plot('recursive', 5, sample)
  for (let i = 1; i < sample.length; i++) {
    const y = sample.slice(0, i + 1)
    near(
      recursive[i][0],
      weightedEndpoint(
        y,
        y.map((_, j) => (2 / 3) ** (i - j)),
      ),
    )
  }
  const gaussian = sample.map((_, i) => Math.exp(-0.5 * ((14 - i) / 5) ** 2))
  check('local-linear', 15, sample, weightedEndpoint(sample, gaussian))
})

test('resistant lines suppress a single extreme print', () => {
  const p = sequence(17, (i) => 80 + i)
  p[13] += 200
  check('theil-sen', 17, p, 96, 96, 96)
  const error = (id) => Math.abs(last(id, 17, p)[0] - 96)
  assert.ok(error('huber') < error('linear') / 5)
  assert.ok(error('lowess') < error('local-linear') / 5)
})

test('one-sided kernels match direct sums and an ordinary kriging reference solve', () => {
  const mean = (a, w) => a.reduce((s, x, i) => s + x * w[i], 0) / w.reduce((s, v) => s + v, 0)
  const g = sample.map((_, i) => Math.exp(-((14 - i) ** 2) / 50))
  const rq = sample.map((_, i) => 1 / (1 + ((14 - i) / 3.75) ** 2 / 2))
  const center = mean(sample, g)
  const sigma = Math.sqrt(
    mean(
      sample.map((y) => (y - center) ** 2),
      g,
    ),
  )
  check('gaussian', 15, sample, center, center + 2 * sigma, center - 2 * sigma)
  check('rational-quadratic', 15, sample, mean(sample, rq))
  const rms2 = sample.slice(1).reduce((s, y, i) => s + (y - sample[i]) ** 2, 0) / 14
  const w = g.map((v, i) => v * Math.exp(-((sample[i] - 116) ** 2) / (8 * rms2)))
  check('bilateral', 15, sample, mean(sample, w))
  // Inverse of the augmented [K + 0.04I, 1; 1', 0] system, length scale 3.
  check('gaussian-process', 15, [...sample, 200], 115.26452760885762)
})

test('fit tests agree with batch regressions on an irregular 15-point series', () => {
  // Reference values use explicit X(X'X)^−1 X' fits. PRESS and Cook refit
  // after deleting observations. HAC uses the full Bartlett weight matrix.
  const expected = {
    'durbin-watson': 2.85036115198222,
    'breusch-godfrey': 2.98322580657347,
    'breusch-pagan': 0.05339882266121365,
    chow: 0.9363576158940395,
    'curvature-test': 0.542164877185219,
    'slope-t': 12.597243325758622,
    kpss: 0.11655687889071883,
    press: 0.7760560930806752,
    cook: 0.00008033514397403375,
    cusum: 0.5136212807394361,
    'harvey-collier': -0.24674608829317968,
  }
  for (const [id, value] of Object.entries(expected)) check(id, 15, sample, value)
  check('adf', 13, sample, 0.07036619107275768)
})

test('one-step time-series models match regressions on prior levels, changes and innovations', () => {
  // For two predictors, first project the response and predictor two off
  // predictor one, then regress their residuals. The current close is hidden.
  const input = [...sample, 300]
  check('ar1', 14, input, 114.00906686815263)
  check('ar2', 13, input, 120.14071254889525)
  check('arima-110', 13, input, 119.9766081871345)
  check('arima-111', 11, input, 119.48415821948075)
  check('threshold-ar', 13, input, 120.08333333333333)
  check('kernel-ar', 13, input, 118.95407484972806)
  check('theta', 15, input, 112.25502596324492)
  check('analog', 10, [...sequence(17, (i) => 100 + i * 2), 90], 134)
  check(
    'half-life',
    9,
    sequence(10, (i) => 100 + 32 * 0.5 ** i),
    1,
  )
  check('kalman-trend', 4, [20, 24], 20 + 36 / 13)
  check('nlms', 3, [10, 11, 12, 13, 14, 1000], 14 + 1 / 3)
})

test('gap and location predictors use only information available at the open', () => {
  const p = [bar(100)]
  for (const gap of [-2, 1, 0, -1, 2]) {
    const open = p.at(-1).close + gap
    p.push({ ...bar(open + 1 - gap * 0.5), open })
  }
  check('gap', 5, [...p, { ...bar(500), open: 109 }], 108)
  const candles = []
  let close = 80
  for (const fraction of [-1, 0.5, 0.2, 1, -0.5, 0.75]) {
    candles.push({ ...bar(close), high: close + 1 - fraction, low: close - 1 - fraction })
    close += 0.25 + 2 * fraction
  }
  check('close-location', 5, [...candles, bar(400)], close)
})

test('forecast scores use walk-forward errors and withhold the newest error from adaptive estimates', () => {
  // Closed-form one-step coefficients for a five-point least-squares line.
  const predicted = sequence(
    5,
    (i) => [-4, -1, 2, 5, 8].reduce((s, w, j) => s + w * sample[i + j], 0) / 10,
  )
  const changes = sample.slice(5, 10).map((p, i) => p - sample[i + 4])
  const calls = predicted.map((p, i) => p - sample[i + 4])
  const errors = predicted.map((p, i) => sample[i + 5] - p)
  const sum = (a) => a.reduce((x, y) => x + y, 0)
  const mse = (a) => sum(a.map((x) => x ** 2)) / a.length
  const relative = (a) => a.map((v, i) => v / sample[i + 4])
  const p = sample.slice(0, 10)
  check('tracking', 5, p, (5 * sum(errors)) / sum(errors.map(Math.abs)))
  check('theil-u', 5, p, Math.sqrt(mse(relative(errors)) / mse(relative(changes))))
  check('direction', 5, p, 20 * calls.filter((v, i) => v * changes[i] > 0).length)
  const dx = calls.map((v) => v - sum(calls) / 5)
  check('calibration', 5, p, sum(dx.map((v, i) => v * changes[i])) / (5 * mse(dx)))
  const w = mse(changes) / (mse(errors) + mse(changes))
  const next = last('tsf', 5, p)[0]
  check('blend', 5, [...p, 500], w * next + (1 - w) * p.at(-1))
  const data = sequence(39, (i) => 120 + 0.25 * i + ((i * 43) % 11))
  const forecasts = plot('tsf', 19, data)
  const e = sequence(19, (i) => data[i + 19] - forecasts[i + 18][0])
  const center = forecasts[37][0]
  check('empirical', 19, data, center, center + Math.max(...e), center + Math.min(...e))
  assert.ok(last('empirical', 19, data.slice(0, 38)).every(Number.isNaN))
})

test('flat tapes keep price overlays at the close and leave undefined statistics blank', () => {
  const p = sequence(200, (i) => ({ ...bar(125, i), high: 125, low: 125 }))
  for (const s of studies) {
    const v = last(s.id, s.period, p)
    if (s.overlay) for (const y of v) near(y, 125, s.id)
    else if (s.id === 'projection-oscillator') near(v[0], 50)
    else
      assert.ok(
        v.every((y) => y === 0 || Number.isNaN(y)),
        s.id,
      )
  }
  for (const id of ['half-life', 'adf', 'durbin-watson', 'studentized', 'theil-u']) {
    assert.ok(last(id, 15, p).every(Number.isNaN), id)
  }
})

test('live previews do not mutate a committed fit, weights or error history', () => {
  assert.equal(byId.size, studies.length)
  const bars = sequence(160, (i) => bar(20000 + i / 12 + 6 * Math.sin(i / 5) + Math.cos(i * 3), i))
  for (const s of studies) {
    const clean = runner(s),
      live = runner(s)
    let ready = false
    for (const b of bars) {
      const expected = clean(b)
      live({ ...b, close: b.high + 100 }, false)
      live({ ...b, close: b.low - 70 }, false)
      assert.deepEqual(live(b, false), expected, s.id)
      assert.deepEqual(live(b), expected, s.id)
      if (expected.every(Number.isFinite)) ready = true
    }
    assert.ok(ready, s.id + ' never produced a complete result')
  }
})

test('current intrabar moves cannot leak into forecasts made from closed data', () => {
  const bars = sequence(140, (i) => bar(120 + i / 10 + 3 * Math.sin(i) - Math.sin(i / 5), i))
  for (const id of [
    'prediction',
    'gaussian-process',
    'kernel-ar',
    'analog',
    'ar1',
    'ar2',
    'arima-110',
    'arima-111',
    'threshold-ar',
    'theta',
    'nlms',
    'gap',
    'close-location',
    'empirical',
    'blend',
  ]) {
    const step = runner(byId.get(id))
    for (const b of bars) step(b)
    const high = step({ ...bar(220), open: 130 }, false)
    const low = step({ ...bar(90), open: 130 }, false)
    assert.ok(high.every(Number.isFinite), id)
    assert.deepEqual(high, low, id)
  }
})
