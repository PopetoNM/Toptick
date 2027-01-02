import test from 'node:test'
import assert from 'node:assert/strict'
import averages from '../src/studies/averages.js'
import { runner } from '../src/studies/stream.js'

const studies = new Map(averages.map((study) => [study.id, study]))
const bar = (close, i, range = 0) => ({
  close,
  open: close,
  high: close + range,
  low: close - range,
  time: i * 60,
  volume: 100,
})

function series(id, n, prices) {
  const run = runner(studies.get(id), n)
  return prices.map((x, i) => run(bar(x, i))[0])
}

function near(value, expected, message = '') {
  assert.ok(Math.abs(value - expected) < 1e-8, message + ' ' + value + ' != ' + expected)
}

test('Wilder RMA and SMMA share one mean-seeded average', () => {
  assert.match(studies.get('rma').alias, /SMMA/)
  const values = series('rma', 3, [1, 2, 6, 9, 10])
  assert.deepEqual(values.slice(0, 4), [NaN, NaN, 3, 5])
  near(values[4], 20 / 3)
})

test('Kaufman and CMO VIDYA respond differently to a round trip', () => {
  const prices = [1, 2, 3, 4, 2, 7]
  const kama = series('kama', 3, prices)
  assert.deepEqual(kama.slice(0, 3), [NaN, NaN, 2])
  near(kama[3], 2 + 2 * (2 / 3) ** 2)
  near(kama[4], 26 / 9 - (8 / 9) * (2 / 31) ** 2)
  assert.deepEqual(series('vidya', 3, prices), [NaN, NaN, NaN, 4, 4, 4.75])
})

test('McGinley uses fourth-power speed and recovers at a zero crossing', () => {
  const values = series('mcginley', 10, [100, 110, 0, 20, -30])
  near(values[1], 100 + 10 / (6 * 1.1 ** 4))
  assert.deepEqual(values.slice(2), [0, 20, -30])
})

test('FRAMA distinguishes overlap from two disjoint price plateaus', () => {
  const overlapping = series('frama', 4, [1, 3, 1, 3, 1])
  assert.deepEqual(overlapping.slice(0, 4), [NaN, NaN, NaN, 3])
  near(overlapping[4], 3 - 2 * Math.exp(-4.6))
  const prices = [1, 1, 1, 1, 5, 5, 8, 8]
  assert.equal(series('frama', 4, prices)[5], 5)
  assert.deepEqual(series('frama', 5, prices), series('frama', 6, prices))
})

test('ZLEMA compensates by the integral lag and T3 matches six-EMA coefficients', () => {
  const zeroLag = series('zlema', 5, [10, 11, 12, 13, 16])
  assert.deepEqual(zeroLag.slice(0, 3), [NaN, NaN, 14])
  near(zeroLag[3], 43 / 3)
  near(zeroLag[4], 146 / 9)
  const prices = [15, 11, 19, 23, 17, 13, 14]
  const t3 = series('t3', 5, prices)
  const passes = Array(6).fill(prices[0])
  prices.forEach((price, i) => {
    for (let k = 0; k < 6; k++) {
      const input = k === 0 ? price : passes[k - 1]
      passes[k] = (2 * passes[k] + input) / 3
    }
    const [, , e3, e4, e5, e6] = passes
    near(t3[i], 4.913 * e3 - 6.069 * e4 + 2.499 * e5 - 0.343 * e6)
  })
})

test('Gaussian, triangular, Fibonacci and Pascal weights use the correct ends', () => {
  const prices = [1, 2, 4, 8, 16]
  near(series('alma', 5, [10, 20, 5, 40, 50]).at(-1), 39.40630234403893)
  near(series('fwma', 5, prices).at(-1), 115 / 12)
  near(series('pwma', 5, prices).at(-1), 81 / 16)
  near(series('tma', 5, prices).at(-1), (1 + 4 + 12 + 16 + 16) / 9)
  near(series('tma', 4, prices).at(-1), (2 + 8 + 16 + 16) / 6)
  for (const id of ['alma', 'tma', 'fwma', 'pwma', 'sinwma']) {
    assert.ok(series(id, 5, prices).slice(0, 4).every(Number.isNaN), id)
  }
})

test('Spencer and Henderson reproduce cubic trends at the delayed center', () => {
  const cubic = Array.from({ length: 25 }, (_, i) => 5000 + (i - 8) ** 3)
  for (const [id, size] of [
    ['spencer', 15],
    ['henderson', 13],
  ]) {
    const values = series(id, undefined, cubic)
    assert.ok(values.slice(0, size - 1).every(Number.isNaN))
    for (let i = size - 1; i < cubic.length; i++) near(values[i], cubic[i - (size - 1) / 2], id)
  }
})

test('time weighting integrates completed intervals and includes gaps', () => {
  const run = runner(studies.get('twap'), 3)
  const result = [0, 5, 15, 35].map((time, i) => run(bar(10 * (i + 1), time))[0])
  assert.ok(result.slice(0, 3).every(Number.isNaN))
  near(result[3], (5 * 10 + 10 * 20 + 20 * 30) / 35)
  assert.ok(Number.isNaN(run(bar(40, 35))[0]))
})

test('outlier-resistant locations, edge filtering and positive-only means', () => {
  const prices = [10, 11, 10, 9, 200]
  for (const id of ['median', 'hampel']) near(series(id, 5, prices)[4], 10, id)
  near(series('trimean', 5, prices)[4], (10 + 2 * 10 + 11) / 4)
  near(series('hodges-lehmann', 5, prices)[4], 10.5)
  near(series('hodges-lehmann', 3, [1, 2, 100])[2], 26.25)
  near(series('kuwahara', 3, [1, 1, 1, 50, 50])[4], 1)
  near(series('median-hybrid', 2, [1, 1, 500, 1, 1])[4], 1)
  near(series('gma', 2, [2, 8])[1], 4)
  near(series('harmonic', 2, [2, 8])[1], 3.2)
  near(series('qma', 2, [2, 8])[1], Math.sqrt(34))
  for (const id of ['gma', 'harmonic', 'nma']) {
    const values = series(id, 2, [10, 0, 10, 10, 10])
    assert.ok(Number.isNaN(values[2]), id)
    near(values.at(-1), 10, id)
  }
})

test('range filtering holds small moves and trails a breakout by the smoothed range', () => {
  const values = series('range-filter', 3, [100, 101, 102, 122])
  assert.deepEqual(values.slice(0, 3), [NaN, 100, 100])
  near(values[3], 122 - 3 * (1 + (10.5 - 1) / 3))
})

test('Brown’s double mean tracks a ramp and acceleration forecasts project one step', () => {
  const ramp = Array.from({ length: 1000 }, (_, i) => 50 + 0.25 * i)
  near(series('dma', 10, ramp).at(-1), 299.75)
  for (const id of ['brown', 'hwma']) near(series(id, 9, ramp).at(-1), 300, id)
})

test('Guppy and Rainbow ribbons expose the extrema of their smoothing groups', () => {
  const guppy = runner(studies.get('gmma'))
  guppy(bar(10, 0))
  const ribbon = guppy(bar(20, 1))
  for (const [i, length] of [3, 15, 30, 60].entries()) near(ribbon[i], 10 + 20 / (length + 1))

  const rainbow = runner(studies.get('rainbow'))
  for (let i = 1; i <= 10; i++) assert.ok(rainbow(bar(i, i)).every(Number.isNaN))
  assert.deepEqual(rainbow(bar(11, 11)), [8.25, 10.5, 6])
})

test('flat prices survive all warm-ups and period boundaries, including a missing bar', () => {
  for (const study of averages) {
    const periods = study.period ? [study.min ?? 2, study.max ?? 250] : [undefined]
    for (const n of periods) {
      const run = runner(study, n)
      const length = Math.max(100, 4 * (n ?? 0) + 5)
      let last
      for (let i = 0; i < length; i++) last = run(bar(18250.25, i))
      for (const value of last) near(value, 18250.25, study.id)
      assert.ok(run(bar(NaN, length)).every(Number.isNaN), study.id)
      for (let i = 1; i <= length; i++) last = run(bar(19000.5, length + i))
      for (const value of last) near(value, 19000.5, study.id)
    }
  }
})

test('all overlays have distinct traces and repeated previews never change committed output', () => {
  assert.equal(studies.size, averages.length)
  const signatures = new Map()
  for (const study of averages) {
    assert.equal(study.overlay, true)
    const clean = runner(study)
    const live = runner(study)
    const signature = []
    for (let i = 0; i < 200; i++) {
      const x = 17000 + Math.sin(i * 0.31) * 40 + ((i * 23) % 31) + i / 7
      const next = bar(x, i, 1 + (i % 7))
      const expected = clean(next)
      live(bar(500, i), false)
      live(bar(23000, i), false)
      assert.deepEqual(live(next, false), expected, study.id)
      assert.deepEqual(live(next), expected, study.id)
      if (i >= 160) {
        assert.ok(expected.every(Number.isFinite), study.id)
        signature.push(...expected.map((value) => value.toFixed(7)))
      }
    }
    const key = signature.join(',')
    assert.ok(!signatures.has(key), study.id + ' duplicates ' + signatures.get(key))
    signatures.set(key, study.id)
  }
})
