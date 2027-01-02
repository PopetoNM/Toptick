import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/profile.js'
import { runner } from '../src/studies/stream.js'

const candle = (low, high = low, volume = 1, close = low, open = close) => ({
  low,
  high,
  volume,
  close,
  open,
  time: 0,
})
function run(id, n) {
  const study = studies.find((s) => s.id === id)
  assert.ok(study, id)
  return runner(study, n)
}
function result(id, bars, n = bars.length) {
  const step = run(id, n)
  return bars.map((b, i) => step({ ...b, time: i * 60 })).at(-1)
}
function near(actual, expected, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    actual + ' ≠ ' + expected,
  )
}

test('uniform auction resolves the peak to lower center and expands both sides on ties', () => {
  const bars = Array(4).fill(candle(100, 132, 32, 115))
  const check = (id, ...values) => assert.deepEqual(result(id, bars), values, id)
  check('volume-value', 115.5, 127, 104)
  check('market-value', 115.5, 127, 104)
  check('volume-quartiles', 115.5, 123.5, 107.5)
  check('poc-shelf', 132, 100)
  check('double-distribution', NaN, NaN)
  check('poc-share', 100 / 32)
  check('value-width', (100 * 23) / 32)
  check('entropy', 5)
  check('skewness', 0)
  check('gini', 0)
  check('symmetry', 100)
  check('clusters', 0)
  check('roughness', 0)
  check('value-agreement', 100)
  check('distribution-divergence', 0)
  check('price-dispersion', Math.sqrt(1023 / 12))
  near(result('kurtosis', bars)[0], (-6 * (32 ** 2 + 1)) / (5 * (32 ** 2 - 1)))
})

test('one wide candle and two isolated price levels split volume and TPOs differently', () => {
  // The wide candle adds one unit at each of 32 levels. Rows 8 and 24
  // therefore have 49 and 17 units, but both have two bar visits.
  const bars = [candle(100, 132, 32, 115), candle(108, 108, 48), candle(124, 124, 16)]
  const check = (id, ...values) => assert.deepEqual(result(id, bars), values, id)
  check('double-distribution', 124.5, 109.5)
  check('poc-shelf', 109, 108)
  check('clusters', 2)
  check('single-prints', 15, 15)
  check('excess', 7, 8)
  check('poor-extremes', 1, 1)
  check('gaps', 0, 0)
  check('density', 34 / 32)
  check('dwell', 2)
  check('close-retention', 50)
  check('revisits', 100 / 33)
  check('volume-per-tpo', 108.5)
  check('single-volume', (100 * 30) / 96)
  check('close-percentile', (100 * 80.5) / 96)
  check('relative-node', (100 * 17) / 49)
  check('thin-path', 15)
  check('last-test', 1)
  check('control-crossings', 0)
  near(result('close-intensity', bars)[0], 17 / 96 / (2 / 34))
  near(result('tpo-balance', bars)[0], (100 * (24 - 8)) / 32)
  near(result('roughness', bars)[0], (100 * 64) / 96)
  const altered = [bars[0], candle(108, 108, 16), candle(124, 124, 48)]
  assert.deepEqual(result('control-gap', altered), [16])
  assert.deepEqual(result('market-value', altered), result('market-value', bars))
  assert.ok(result('distribution-divergence', bars)[0] > 0)
})

test('decimal prices on a row boundary resolve upward without rounding nearby prices', () => {
  const full = candle(1.1, 1.42, 32)
  const exact = candle(1.18, 1.18, 96)
  const lower = candle(1.179999, 1.179999, 96)
  near(result('volume-value', [full, exact])[0], 1.185)
  near(result('volume-value', [full, lower])[0], 1.175)
  assert.deepEqual(result('double-distribution', [candle(100), candle(132)]), [131.5, 101.5])
})

test('gaps stay empty, and rotation and revisits count real changes of side', () => {
  const bars = [100, 132, 100, 132].map((x) => candle(x))
  assert.deepEqual(result('gaps', bars), [30, 30])
  assert.deepEqual(result('revisits', bars), [50])
  assert.deepEqual(result('dwell', bars), [1])
  assert.deepEqual(result('rotation-factor', bars, 3), [2])
  assert.deepEqual(
    result('one-time-framing', [candle(100, 110), candle(101, 109), candle(102, 108)], 2),
    [2, -2],
  )
  assert.deepEqual(
    result('control-crossings', [candle(100), candle(116, 116, 100), candle(132), candle(100)]),
    [2],
  )
})

test('adjacent windows compare price levels on separate grids and mass on one grid', () => {
  const bars = [100, 100, 132, 132].map((x) => candle(x))
  const check = (id, ...values) => assert.deepEqual(result(id, bars, 2), values, id)
  check('poc-migration', 32)
  check('displacement', 31)
  check('value-overlap', 0)
  check('new-volume', 100)
  check('value-retention', 0, 0)
  check('value-expansion', NaN)
  const uniform = candle(100, 132, 32, 130)
  const expanded = [uniform, uniform, candle(100, 164), candle(100, 164)]
  assert.deepEqual(result('value-expansion', expanded, 2), [100])
  const same = Array(4).fill(uniform)
  assert.deepEqual(result('displacement', same, 2), [0])
  assert.deepEqual(result('new-volume', same, 2), [0])
  assert.deepEqual(result('value-overlap', same, 2), [100])
  assert.deepEqual(result('value-retention', same, 2), [0, (100 * 23) / 32])
  const reentry = [uniform, uniform, candle(121), candle(102)]
  assert.deepEqual(result('value-traverse', reentry, 2), [100, 0])
  assert.deepEqual(
    result('value-traverse', [uniform, uniform, candle(127), candle(104)], 2),
    [100, 0],
  )
})

test('a new bar cannot move its own reference. Untested levels expire or retire on a touch', () => {
  const previous = candle(100, 132, 32, 115)
  const tagged = candle(98, 134, 1e7, 115)
  assert.deepEqual(result('value-excursion', [previous, previous, candle(150, 150, 1e8)], 2), [1])
  assert.deepEqual(result('value-streak', [previous, previous, candle(80), candle(70)], 2), [-2])
  assert.deepEqual(
    result('failed-auctions', [previous, previous, tagged, candle(115)], 2),
    [50, 50],
  )
  const step = run('untested-control', 2)
  assert.deepEqual(step(previous), [NaN])
  assert.deepEqual(step(previous), [NaN])
  assert.deepEqual(step(candle(150)), [115.5])
  assert.deepEqual(step(candle(100, 151), false), [NaN])
  // The next point is 124.21875 on the expanded grid. Retest it but
  // leave the original level untouched until it expires.
  assert.deepEqual(step(candle(150), false), [124.21875])
  assert.deepEqual(step(candle(124, 150)), [115.5])
  assert.deepEqual(step(candle(124, 150)), [NaN])
  assert.deepEqual(result('untested-control', [previous, previous, candle(150), tagged], 2), [NaN])
})

test('spread estimators agree with simple log ranges, alternating closes and zero returns', () => {
  const repeated = Array(5).fill(candle(90, 110, 10, 110))
  near(result('corwin-schultz', repeated, 4)[0], 2000)
  near(result('abdi-ranaldo', repeated, 4)[0], 10000 * Math.log(11 / 9))
  const trend = [candle(100, 110), candle(110, 121), candle(121, 133.1)]
  assert.deepEqual(result('corwin-schultz', trend, 2), [0])
  const bounce = [100, 101, 100, 101, 100, 101].map((x) => candle(x))
  near(result('roll-spread', bounce, 4)[0], 4 / Math.sqrt(3))
  const zero = [100, 100, 110, 110, 100].map((x) => candle(x))
  near(result('fht', zero, 4)[0], (20000 * Math.log(1.1) * 0.67448975) / Math.SQRT2, 0.001)
  assert.deepEqual(result('martin', [candle(100), candle(102, 102, 2), candle(99, 99, 3)], 2), [5])
})

test('EDGE weights two nonconstant squared spread estimates by inverse variance', () => {
  // Midpoints are log(100). For each pair, the open is u above that
  // midpoint and the preceding close is u below. The two estimates are
  // 4u² and 8u², their variances are in the ratio 1:4.
  const shifts = [0, 0.01, -0.01, 0.005, -0.005, 0]
  const bars = shifts
    .slice(0, -1)
    .map((u, i) => candle(80, 125, 1, 100 * Math.exp(-shifts[i + 1]), 100 * Math.exp(u)))
  near(result('edge', bars, 4)[0], 10000 * Math.sqrt(4.8 * 0.0000625))
})

test('price impact regression recovers known signed and power law coefficients', () => {
  let price = 100
  const root = [candle(price)],
    power = [candle(price)]
  for (const x of [1, -2, 3, -4]) {
    price *= Math.exp(0.001 * x)
    root.push(candle(price, price, (1e6 * x * x) / price))
    power.push(candle(price, price, x * x))
  }
  near(result('hasbrouck', root, 4)[0], 10)
  near(result('impact-elasticity', power, 4)[0], 0.5)
})

test('flat, missing and zero-volume windows stay bounded and recover', () => {
  const flat = Array(4).fill(candle(77))
  assert.deepEqual(result('volume-value', flat), [77, 77, 77])
  assert.deepEqual(result('entropy', flat), [0])
  assert.deepEqual(result('skewness', flat), [NaN])
  assert.deepEqual(result('value-width', flat), [NaN])
  assert.deepEqual(result('edge', flat, 3), [NaN])
  assert.deepEqual(result('fht', flat, 3), [NaN])
  const empty = Array(4).fill(candle(77, 77, 0))
  assert.deepEqual(result('volume-value', empty), [NaN, NaN, NaN])
  assert.deepEqual(result('market-value', empty), [77, 77, 77])
  assert.deepEqual(result('martin', empty, 3), [NaN])
  const badClose = { ...flat[0], close: NaN }
  for (const id of ['thin-path', 'relative-node', 'close-intensity', 'close-percentile']) {
    assert.deepEqual(result(id, [flat[0], badClose]), [NaN], id)
  }
  assert.deepEqual(result('one-time-framing', [flat[0], candle(NaN)]), [NaN, NaN])
  const step = run('poc-share', 2)
  for (const volume of [1, NaN, 1]) assert.deepEqual(step(candle(77, 77, volume)), [NaN])
  assert.deepEqual(step(candle(77)), [100])
  for (const s of studies) {
    const next = runner(s)
    for (let i = 0; i < 130; i++) {
      const current = next(candle(77, 77, i < 65 ? 0 : 1))
      assert.ok(
        current.every((x) => Number.isNaN(x) || Number.isFinite(x)),
        s.id,
      )
      if (s.overlay)
        assert.ok(
          current.every((x) => Number.isNaN(x) || x === 77),
          s.id,
        )
    }
  }
})

function sample(i) {
  const close = 100 + Math.round(20 * Math.sin(i / 15) + 15 * Math.cos(i / 17) + (i % 7))
  const low = close - (i % 4),
    high = close + (i % 5)
  return {
    ...candle(low, high, i % 23 === 0 ? 0 : 10 + (i % 113), close, (low + high) / 2),
    time: i * 60,
  }
}

test('rolling range additions match a direct row-by-row tally across tape wrap', () => {
  const length = 19
  const peak = run('poc-share', length)
  const density = run('density', length)
  const percentile = run('close-percentile', length)
  const recent = []
  for (let i = 0; i < 1100; i++) {
    const b = sample(i)
    recent.push(b)
    if (recent.length > length) recent.shift()
    const computed = [peak(b)[0], density(b)[0], percentile(b)[0]]
    if (recent.length < length) {
      assert.ok(computed.every(Number.isNaN))
      continue
    }
    const min = Math.min(...recent.map((x) => x.low)),
      max = Math.max(...recent.map((x) => x.high))
    const row = (x) => Math.min(31, Math.floor((32 * (x - min)) / (max - min)))
    const v = Array(32).fill(0),
      visits = Array(32).fill(0)
    let total = 0
    for (const bar of recent) {
      total += bar.volume
      const a = row(bar.low),
        z = row(bar.high)
      for (let j = a; j <= z; j++) {
        v[j] += bar.volume / (z - a + 1)
        visits[j]++
      }
    }
    const sum = (a, b) => a + b
    const location = row(b.close)
    near(computed[0], (100 * Math.max(...v)) / total)
    near(computed[1], visits.reduce(sum, 0) / visits.filter(Boolean).length)
    near(computed[2], (100 * (v.slice(0, location).reduce(sum, 0) + v[location] / 2)) / total)
  }
})

test('all profile studies ignore discarded previews and produce valid observations', () => {
  assert.equal(new Set(studies.map((s) => s.id)).size, studies.length)
  for (const s of studies) {
    const clean = runner(s),
      live = runner(s)
    let seen = false
    for (let i = 0; i < 180; i++) {
      const current = sample(i)
      const expected = clean(current)
      live(candle(1, 1000, 1e9), false)
      live(candle(10, 10, 0), false)
      assert.deepEqual(live(current, false), expected, s.id)
      assert.deepEqual(live(current), expected, s.id)
      if (expected.every(Number.isFinite)) seen = true
    }
    assert.ok(seen, s.id)
  }
})
