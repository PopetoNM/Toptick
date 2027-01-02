import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/volatility.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const { abs, sqrt, log, exp, PI } = Math
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const mean = (xs) => sum(xs) / xs.length
const square = (x) => x * x
const dot = (a, b) => sum(a.map((x, i) => x * b[i]))
const center = (xs) => {
  const avg = mean(xs)
  return xs.map((x) => x - avg)
}
const variance = (xs) => sum(center(xs).map(square)) / (xs.length - 1)
const correlate = (xs, ys) => {
  const x = center(xs),
    y = center(ys)
  return dot(x, y) / sqrt(dot(x, x) * dot(y, y))
}
const bar = (open, high = open, low = open, close = open) => ({ open, high, low, close, volume: 1 })
function prices(returns) {
  let price = 100
  return [bar(price), ...returns.map((r) => bar((price *= exp(r / 100))))]
}
function run(id, rows, n) {
  const step = runner(byId.get(id), n)
  return rows.map((b) => step(b))
}
const last = (id, rows, n) => run(id, rows, n).at(-1)
function near(actual, expected, label = '') {
  assert.ok(
    abs(actual - expected) < 1e-9 * Math.max(1, abs(expected)),
    label + ' ' + actual + ' != ' + expected,
  )
}
function check(id, rows, n, expected) {
  const result = last(id, rows, n)
  const target = Array.isArray(expected) ? expected : [expected]
  assert.equal(result.length, target.length, id)
  target.forEach((v, k) => near(result[k], v, id + ' line ' + k))
}

const candles = [
  bar(100, 103, 99, 102),
  bar(106, 110, 105, 109),
  bar(108, 108, 104, 105),
  bar(100, 104, 99, 103),
]
test('True range uses the previous close, including gaps and the start of the window', () => {
  assert.deepEqual(run('true-range', candles).flat(), [4, 8, 5, 6])
  check('average-range', candles, 2, 4.5)
  check('normalized-atr', candles, 2, (100 * 5.75) / 103)
  check('gap-share', candles, 2, 200 / 11)
  check('gap-atr', candles, 2, -5 / 5.5)
  check('schwager', candles, 2, 6 / 10)
  check('gapo', candles, 2, log(9) / log(2))
  check('range-overlap', candles, 2, 25)
  check('range-surprise', candles, 2, -1 / 3)
  check('range-compression', candles, 2, 9 / 11)
  check('squeeze-ratio', candles, 2, 2 / (1.5 * 5.75))
  check('vix-fix', candles, 2, [600 / 105, 100 / 103])
  assert.deepEqual(run('extreme-range', candles, 2).flat(), [NaN, 1, -1, 1])
  check('extreme-range', [candles[1], candles[3]], 2, 0)
  check('thermometer', candles, 3, [5, 4.5])
})

test('Range oscillators use the correct lag, double smoothing and Wilder seeds', () => {
  const ema = (values, n) => {
    let v = values[0]
    return values.map((x) => (v = (v * (n - 1) + 2 * x) / (n + 1)))
  }
  const r = [4, 5, 4, 5]
  const fast = ema(r, 9)
  const slow = ema(fast, 9)
  check('mass', candles, 3, fast[1] / slow[1] + fast[2] / slow[2] + fast[3] / slow[3])
  check('chaikin', candles, 2, 100 * (ema(r, 10)[3] / ema(r, 10)[1] - 1))
  const rows = [...candles, ...candles]
  const tr = [4, 8, 5, 6, 4, 8, 5, 6]
  const quick = tr.slice(2).reduce((a, b) => (a + b) / 2, 6)
  check('atr-ratio', rows, 2, quick / mean(tr))
})

function varied(count) {
  return Array.from({ length: count }, (_, i) => {
    const open = 100 + 3 * Math.cos(i * 0.572) + i / 80
    const close = open + Math.sin(i * 0.87) + 0.5 * Math.cos(i / 11)
    const high = Math.max(open, close) + 0.4 + (i % 7) / 10
    const low = Math.min(open, close) - 0.25 - (i % 5) / 6
    return { ...bar(open, high, low, close), time: i * 60 }
  })
}
test('Dorsey RVI and Inertia agree with independent rolling deviations and OLS', () => {
  const rows = varied(145)
  function dorsey(field, n) {
    const values = rows.map((b) => b[field])
    const parts = [[], []]
    for (let i = 9; i < rows.length; i++) {
      const sigma = sqrt(mean(center(values.slice(i - 9, i + 1)).map(square)))
      parts[0].push(values[i] > values[i - 1] ? sigma : 0)
      parts[1].push(values[i] < values[i - 1] ? sigma : 0)
    }
    const [up, down] = parts.map((legs) => {
      let acc = mean(legs.slice(0, n))
      return [acc, ...legs.slice(n).map((x) => (acc = (acc * (n - 1) + x) / n))]
    })
    return up.map((x, i) => (100 * x) / (x + down[i]))
  }
  const rvi = run('relative-volatility', rows, 6).flat()
  assert.equal(rvi.findIndex(Number.isFinite), 14)
  dorsey('close', 6).forEach((value, i) => near(rvi[i + 14], value))
  const high = dorsey('high', 14),
    low = dorsey('low', 14)
  const x = [-3, -2, -1, 0, 1, 2, 3]
  const fit = run('inertia', rows, 7).flat()
  assert.equal(fit.findIndex(Number.isFinite), 28)
  for (let i = 6; i < high.length; i++) {
    const y = high.slice(i - 6, i + 1).map((v, k) => (v + low[i - 6 + k]) / 2)
    near(fit[i + 22], mean(y) + (3 * dot(x, y)) / dot(x, x))
  }
})

test('Rank and percentile use the intended windows, including tied values', () => {
  const rows = varied(142)
  const closes = rows.map((b) => b.close)
  const r = closes.slice(1).map((x, i) => 100 * log(x / closes[i]))
  const hv = r.slice(5).map((_, i) => sqrt(variance(r.slice(i, i + 6))))
  const bb = closes.slice(5).map((_, i) => {
    const xs = closes.slice(i, i + 6)
    return sqrt(variance(xs)) / mean(xs)
  })
  const percentile = (xs) => xs.slice(-101, -1).filter((x) => x < xs.at(-1)).length
  const hi = Math.max(...hv.slice(-100)),
    lo = Math.min(...hv.slice(-100))
  check('bandwidth-percentile', rows, 6, percentile(bb))
  check('hv-rank', rows, 6, [(100 * (hv.at(-1) - lo)) / (hi - lo), percentile(hv)])
  check('hv-ratio', rows, 6, hv.at(-1) / sqrt(variance(r.slice(-100))))
  check('vol-of-vol', rows, 6, sqrt(mean(center(hv.slice(-6)).map(square))))
  const flat = Array(108).fill(bar(100))
  check('hv-rank', flat, 6, [50, 50])
  check('bandwidth-percentile', flat, 6, 50)
})

test('OHLC estimators separate gaps, drift and intrabar extremes', () => {
  // Three log candles in percent relative to the open, with known log gaps.
  const inputs = [
    [2, 3, -1, 2],
    [-1, 1, -4, -3],
    [3, 4, -2, 1],
  ]
  const rows = [bar(100)]
  for (const [gap, h, l, c] of inputs) {
    const o = rows.at(-1).close * exp(gap / 100)
    rows.push(bar(o, o * exp(h / 100), o * exp(l / 100), o * exp(c / 100)))
  }
  const hl = [4, 5, 6],
    body = [2, -3, 1],
    gaps = [2, -1, 3]
  const parkinson = mean(hl.map(square)) / (4 * log(2))
  const gk = mean(hl.map(square)) / 2 - (2 * log(2) - 1) * mean(body.map(square))
  const rs = mean([3 * 1 + 1 * 3, 1 * 4 + 4 * 1, 4 * 3 + 2 * 3])
  const k = 0.34 / 3.34
  check('parkinson', rows, 3, sqrt(parkinson))
  check('garman-klass', rows, 3, sqrt(gk))
  check('rogers-satchell', rows, 3, sqrt(rs))
  check('yang-zhang', rows, 3, sqrt(variance(gaps) + k * variance(body) + (1 - k) * rs))
  check('gk-yz', rows, 3, sqrt(gk + mean(gaps.map(square))))
  check('gap-body', rows, 3, [sqrt(mean(gaps.map(square))), sqrt(mean(body.map(square)))])
  check('range-close-ratio', rows, 3, sqrt(parkinson) / 4)
  check('range-bipower', rows, 3, ((3 * PI) / 8) * 25)
  const m =
    0.27352 * mean([4, 4, 26]) +
    0.160358 * mean(body.map(square)) +
    0.365212 * mean([8, 12, 10]) +
    (0.20091 * mean([1, 1, 6])) / (2 * log(2) - 1.25)
  check('meilijson', rows, 3, sqrt(m))
  check('gap-response', rows, 3, correlate(gaps, body))
  const pureGap = prices([1, 1, 1])
  for (const id of ['parkinson', 'garman-klass', 'rogers-satchell', 'meilijson', 'yang-zhang'])
    check(id, pureGap, 3, 0)
  check('gk-yz', pureGap, 3, 1)
  check('realized', pureGap, 3, sqrt(3))
  check('historical', pureGap, 3, 0)
})

test('Return estimators use percent log returns and preserve total semivariance', () => {
  const r = [1, -2, 3, -4, 2]
  const rows = prices(r)
  const rv = 34
  check('historical', rows, 5, sqrt(variance(r)))
  check('realized', rows, 5, sqrt(rv))
  check('semivariance', rows, 5, [14, 20])
  check('absolute-return', rows, 5, (sqrt(PI / 2) * 12) / 5)
  check('mad-vol', rows, 5, 2 / 0.6744897501960817)
  check('mad-vol', rows, 4, 2.5 / 0.6744897501960817)
  check('duvol', rows, 5, log(20 / 7))
  check('realized-skew', rows, 5, (sqrt(5) * -36) / rv ** 1.5)
  check('realized-kurtosis', rows, 5, (5 * 370) / rv ** 2)
  check('largest-move', rows, 5, (100 * 16) / rv)
  check('log-variance', rows, 5, 20000 * sum(r.map((x) => exp(x / 100) - 1 - x / 100)))
  check(
    'gamma-variance',
    rows,
    5,
    dot(
      r.map(square),
      [1, -1, 2, -2, 0].map((x) => exp(x / 100)),
    ),
  )
  check('quarticity', rows, 5, (5 * 370) / 3)
})

test('Bipower, tripower and order statistics use only adjacent samples in the window', () => {
  const rows = prices([25, 1, -2, 3, -4, 2])
  const bv = (5 / 4) * (PI / 2) * (2 + 6 + 12 + 8)
  const triples = [6, 24, 24]
  const tv = (5 * mean(triples.map((x) => Math.cbrt(x * x)))) / 0.802380574875331 ** 3
  const tq = (25 * mean(triples.map((x) => Math.cbrt(x ** 4)))) / 0.830860925029559 ** 3
  check('bipower', rows, 5, bv)
  check('tripower', rows, 5, tv)
  check('tripower-quarticity', rows, 5, tq)
  check('min-rv', rows, 5, (((5 * PI) / (PI - 2)) * 18) / 4)
  check('med-rv', rows, 5, (((5 * PI) / (PI + 6 - 4 * sqrt(3))) * 22) / 3)
  check(
    'bns',
    rows,
    5,
    ((34 - bv) / 34) * sqrt(5 / ((PI ** 2 / 4 + PI - 5) * Math.max(1, tq / bv ** 2))),
  )
  check('aj', rows, 5, 17 / 369)
  check('lee-mykland', rows, 4, 2 / sqrt(((PI / 2) * (2 + 6 + 12)) / 3))
  check('jump-variation', rows, 5, [0, 0, 0])
  const shock = prices([0, 0, -8, 0, 0])
  check('jump-variation', shock, 5, [64, 0, 64])
  check('aj', shock, 5, 1)
  for (const id of ['bns', 'lee-mykland']) assert.ok(Number.isNaN(last(id, shock, 4)[0]))
  const threshold = prices([...Array(20).fill(1), -3.1, 1, 1])
  check('threshold-rv', threshold, 3, [2, 3.1 ** 2])
  assert.ok(run('threshold-rv', threshold, 3).slice(0, -1).flat().every(Number.isNaN))
})

test('Noise corrections agree with finite sums on staggered grids', () => {
  const r = [1, -2, 3, 2, -1, 4, 5, -2, 3]
  const rows = prices([-80, ...r])
  const rv = dot(r, r)
  let kernel = 0
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 9; j++) kernel += r[i] * r[j] * Math.max(0, 1 - abs(i - j) / 4)
  check('realized-kernel', rows, 9, sqrt(kernel))
  const grids = [
    [2, 5, 6],
    [3, 8],
    [4, 7],
  ]
  const coarse = mean(grids.map((g) => dot(g, g)))
  check('two-scale', rows, 9, sqrt((27 * coarse - 7 * rv) / 20))
  const smooth = [0, 6, 6, 4, 12, 12, 4]
  check('pre-averaged', rows, 9, sqrt(((9 * dot(smooth, smooth)) / 7 - 2 * rv) / 4))
  const noise = prices([1, -1, 1, -1, 1, -1, 1, -1])
  check('pre-averaged', noise, 8, 0)
  check('two-scale', prices([1, -1, 1, -1]), 4, 0)
  check('signature', prices(Array(20).fill(1)), 20, 1)
})

test('Dependence tests pair each return with the correct earlier bar', () => {
  const r = [1, 2, -4, 2, -3, 1, 1, 1, -2, 5, 3, -3, -5]
  const rows = prices(r)
  const prior = r.slice(0, -1),
    next = r.slice(1)
  const y = next.map(square)
  check('persistence', rows, 12, correlate(prior.map(abs), next.map(abs)))
  check('leverage', rows, 12, correlate(prior, y))
  check('arch-lm', rows, 12, 12 * square(correlate(prior.map(square), y)))
  const neg = y.filter((_, i) => prior[i] < 0),
    pos = y.filter((_, i) => prior[i] >= 0)
  const mse = (sum(center(neg).map(square)) + sum(center(pos).map(square))) / 10
  check(
    'sign-bias',
    rows,
    12,
    (mean(neg) - mean(pos)) / sqrt(mse * (1 / neg.length + 1 / pos.length)),
  )
  const x = center(y)
  let q = 0
  for (const k of [1, 2, 3, 4, 5]) q += square(dot(x.slice(k), x) / dot(x, x)) / (12 - k)
  check('mcleod-li', rows, 12, 12 * 14 * q)
  const breaks = y.map((_, i) => abs(sum(y.slice(0, i + 1)) / sum(y) - (i + 1) / 12))
  check('variance-break', rows, 12, sqrt(6) * Math.max(...breaks))
})

test('Fixed conditional variance recursions warm up at their targets and respond asymmetrically', () => {
  for (const shock of [4, -4]) {
    const rows = prices([1, -1, 1, shock])
    const target = 6
    check('ewma', rows, undefined, sqrt(0.94 + 0.06 * 16))
    check('garch', rows, 3, sqrt(0.04 * target + 0.06 * 16 + 0.9))
    check('gjr-garch', rows, 3, sqrt(0.04 * target + (shock < 0 ? 0.09 : 0.03) * 16 + 0.9))
    check('egarch', rows, 3, target ** 0.03 * exp(0.06 * (4 - sqrt(2 / PI)) - 0.03 * shock))
    for (const id of ['garch', 'gjr-garch', 'egarch']) {
      const first = run(id, rows, 3).flat().slice(0, 4)
      assert.ok(first.slice(0, 3).every(Number.isNaN))
      near(first[3], 1)
    }
  }
  check('carr', candles, 3, (0.05 * 14) / 3 + 0.15 * 5 + (0.8 * 13) / 3)
  const returns = [...Array(21).fill(1), 3]
  check('har-rv', prices(returns), undefined, sqrt((9 + 13 / 5 + 30 / 22) / 3))
  const losses = [1, 2, 4, 3, -1, 2].map(square)
  let ewma = losses[0]
  const deltas = []
  const loss = (v, h) => log(h) + v / h
  for (let i = 1; i < losses.length; i++) {
    if (i >= 3) deltas.push(loss(losses[i], ewma) - loss(losses[i], mean(losses.slice(i - 3, i))))
    ewma += 0.06 * (losses[i] - ewma)
  }
  check('qlike', prices([1, 2, 4, 3, -1, 2]), 3, mean(deltas))
})

test('Flat prices yield zero movement, neutral indices and blanks for undefined ratios', () => {
  const rows = Array(160).fill(bar(100))
  const neutral = ['relative-volatility', 'inertia', 'bandwidth-percentile', 'hv-rank']
  const blank = new Set([
    'chaikin',
    'mass',
    'schwager',
    'gapo',
    'gap-share',
    'gap-atr',
    'range-surprise',
    'atr-ratio',
    'squeeze-ratio',
    'range-compression',
    'hv-ratio',
    'range-close-ratio',
    'duvol',
    'realized-skew',
    'realized-kurtosis',
    'largest-move',
    'bns',
    'aj',
    'lee-mykland',
    'persistence',
    'leverage',
    'gap-response',
    'variance-break',
    'arch-lm',
    'mcleod-li',
    'sign-bias',
    'qlike',
    'signature',
  ])
  for (const { id } of studies) {
    const expected = blank.has(id)
      ? NaN
      : neutral.includes(id)
        ? 50
        : id === 'range-overlap'
          ? 100
          : 0
    for (const value of last(id, rows)) assert.equal(value, expected, id)
  }
})

test('Constant nonzero returns cannot generate volatility dependence or sign bias', () => {
  const rows = Array.from({ length: 70 }, (_, i) => bar(2 ** i))
  for (const id of ['persistence', 'leverage', 'arch-lm', 'mcleod-li', 'sign-bias']) {
    assert.ok(Number.isNaN(last(id, rows)[0]), id)
  }
  check('historical', rows, 60, 0)
  check('realized', rows, 60, 100 * log(2) * sqrt(60))
})

test('Nonpositive closes break log windows and require new consecutive observations', () => {
  for (const price of [0, -5, NaN]) {
    const rows = [...prices([1, 2, -1, 4, 3]), bar(price), ...prices([1, -3, 2, 1])]
    for (const id of [
      'historical',
      'realized',
      'yang-zhang',
      'gk-yz',
      'garch',
      'gjr-garch',
      'egarch',
      'semivariance',
      'bipower',
      'tripower',
      'realized-kernel',
      'pre-averaged',
      'two-scale',
      'jump-variation',
      'mad-vol',
    ]) {
      const result = run(id, rows, 4)
      assert.ok(result.slice(-6, -1).flat().every(Number.isNaN), id)
      assert.ok(result.at(-1).every(Number.isFinite), id)
    }
    const threshold = run('threshold-rv', [...rows, ...Array(20).fill(bar(100))], 4)
    assert.ok(threshold.slice(0, -1).flat().every(Number.isNaN))
    assert.ok(threshold.at(-1).every(Number.isFinite))
    const ewma = run('ewma', rows).flat()
    assert.ok(ewma.slice(-6, -4).every(Number.isNaN))
    near(ewma.at(-4), 1)
  }
})

test('All studies emit atomic lines, survive tape wraparound and ignore developing previews', () => {
  assert.equal(byId.size, studies.length)
  assert.equal(new Set(studies.map((s) => s.name)).size, studies.length)
  const rows = varied(1120)
  for (const study of studies) {
    const { id, period, lines } = study
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    const inspected = {
      ...study,
      calc(t, n) {
        const value = study.calc(t, n)
        if (!Number.isNaN(value)) {
          if (lines)
            assert.ok(
              Array.isArray(value) && value.length === lines.length && value.every(Number.isFinite),
              id,
            )
          else assert.ok(Number.isFinite(value), id)
        }
        return value
      },
    }
    const direct = runner(inspected)
    const preview = runner(study)
    let ready = false
    for (let i = 0; i < rows.length; i++) {
      const expected = direct(rows[i])
      if (i < 30 || i % 37 === 0 || (i >= 1022 && i <= 1026)) {
        preview(bar(999, 1200, 1, 100), false)
        preview(bar(0), false)
        assert.deepEqual(preview(rows[i], false), expected, id)
      }
      assert.deepEqual(preview(rows[i]), expected, id)
      if (expected.every(Number.isFinite)) ready = true
    }
    assert.ok(ready, id)
    if (!period) continue
    for (const n of [study.min ?? 2, study.max ?? 250]) {
      const next = runner(inspected, n)
      assert.ok(
        rows.some((b) => next(b).every(Number.isFinite)),
        id + ' length ' + n,
      )
    }
  }
})
