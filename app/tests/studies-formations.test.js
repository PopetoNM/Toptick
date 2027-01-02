import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/formations.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const bar = (close, i) => ({ time: i * 60, open: close, high: close, low: close, close, volume: 1 })
const prices = (values) => values.map(bar)
const plot = (id, values, n = 3) => {
  const step = runner(byId.get(id), n)
  return prices(values).map((row) => step(row))
}

// Linear ramps place the exact extrema six bars apart. The final three
// samples are the entire right-hand confirmation window, never future input.
function path(points, away = 3, spacing = 6) {
  const values = [points[0]]
  for (let j = 1; j < points.length; j++) {
    for (let k = 1; k < spacing; k++)
      values.push(points[j - 1] + (k * (points[j] - points[j - 1])) / spacing)
    values.push(points[j])
  }
  const sign = Math.sign(points.at(-2) - points.at(-1))
  for (let k = 1; k <= 3; k++) values.push(points.at(-1) + (sign * k * away) / 3)
  return values
}

// Hand-built highs first. The trigger is a CLOSE on the next bar, after
// the last swing becomes knowable. A high or low wick alone is insufficient.
const breaks = [
  ['double-top-bottom', [130, 100, 131], 99, -1],
  ['triple-top-bottom', [130, 100, 131, 102, 129], 99, -1],
  ['head-shoulders', [130, 100, 145, 102, 129], 101, -1],
  ['complex-head-shoulders', [128, 102, 130, 100, 145, 102, 129, 103, 130], 99, -1],
  ['bump-run', [140, 125, 136, 121, 132, 90], 140, 1],
  ['rounding-turn', [110, 95, 120, 105, 124, 104, 121, 96, 110], 94, -1],
  ['v-turn', [110, 100, 130], 99, -1],
  ['cup-handle', [140, 100, 120, 114, 119, 101, 106], 98, -1],
  ['one-two-three', [110, 100, 125, 103, 116], 102, -1],
  ['two-b', [110, 100, 130, 103, 135], 124, -1],
  ['ross-hook', [110, 100, 125, 103, 116, 94, 105], 93, -1],
  ['three-pushes', [110, 100, 122, 102, 131, 109, 135], 108, -1],
  ['wolfe-wave', [130, 90, 135, 105, 150], 135, -1],
  ['range-trap', [130, 100, 129, 101, 137, 121], 110, -1],
  ['throwback', [130, 100, 129, 103, 140, 130], 141, 1],
  ['relief-bounce', [125, 115, 126, 91, 105], 90, -1],
  ['triangle', [140, 100, 134, 106, 128, 112], 130, 1],
  ['flat-triangle', [140, 100, 140, 107, 140, 114], 141, 1],
  ['wedge', [140, 100, 145, 111, 150, 122], 118, -1],
  ['megaphone', [140, 100, 150, 90, 160, 80], 180, 1],
  ['flat-broadening', [140, 100, 140, 94, 140, 88], 80, -1],
  ['broadening-wedge', [140, 100, 151, 104, 162, 108], 180, 1],
  ['rectangle', [140, 100, 140, 100, 140, 100], 141, 1],
  ['channel', [140, 100, 146, 106, 152, 112], 161, 1],
  ['flag', [160, 100, 120, 105, 125, 110], 108, -1],
  ['pennant', [160, 100, 122, 103, 119, 106], 103, -1],
  ['diamond', [130, 100, 142, 88, 138, 91, 129, 104], 130, 1],
  ['measured-move', [125, 95, 110], 78, -1],
]
for (const [id, points, trigger, dir] of breaks) {
  test(id + ' waits for the close in both orientations, then clears', () => {
    for (const sign of [1, -1]) {
      const mirror = (v) => (sign > 0 ? v : 400 - v)
      const step = runner(byId.get(id))
      const rows = prices(path(points, 4.5).map(mirror))
      for (const row of rows.slice(0, -1)) assert.ok(Number.isNaN(step(row)[0]))
      assert.deepEqual(step(rows.at(-1)), [0])
      const breakout = bar(mirror(trigger), rows.length)
      const close = rows.at(-1).close
      const wick = {
        ...breakout,
        close,
        high: Math.max(close, breakout.close),
        low: Math.min(close, breakout.close),
      }
      assert.deepEqual(step(breakout, false), [sign * dir])
      assert.deepEqual(step(wick, false), [0])
      assert.deepEqual(step(breakout, false), [sign * dir])
      assert.deepEqual(step(breakout), [sign * dir])
      assert.deepEqual(step(bar(mirror(trigger), rows.length + 1)), [0])
    }
  })
}

const impulse = [200, 170, 180, 130, 150, 120]
const turns = [
  ['staircase', [125, 95, 130, 100, 135, 105], 1],
  ['elliott-impulse', impulse, -1],
  ['elliott-zigzag', [...impulse, 140, 130, 150], -1],
  ['elliott-flat', [...impulse, 140, 120, 141], -1],
  ['abcd', [200, 100, 160, 60], 1],
  ['gartley', [200, 100, 161.8, 123.6, 178.6], -1],
  ['bat', [200, 100, 145, 113.5, 188.6], -1],
  ['butterfly', [200, 100, 178.6, 135, 227], -1],
  ['crab', [200, 100, 155, 110, 261.8], -1],
  ['cypher', [200, 100, 150, 65, 171.11], -1],
  ['shark', [200, 100, 150, 88, 188.6], -1],
  ['five-zero', [200, 100, 150, 85, 215, 150], 1],
  ['three-drives', [200, 100, 170, 72, 140, 44], 1],
]
for (const [id, points, dir] of turns) {
  test(id + ' marks the confirmation only, including the mirror', () => {
    for (const sign of [1, -1]) {
      const values = path(points).map((v) => (sign > 0 ? v : 400 - v))
      const step = runner(byId.get(id))
      const rows = prices(values)
      for (const row of rows.slice(0, -1)) assert.ok(Number.isNaN(step(row)[0]))
      const last = rows.at(-1)
      assert.deepEqual(step(last, false), [sign * dir])
      // On this preview a more extreme final price postpones confirmation.
      const extreme = sign * Math.sign(points.at(-1) - points.at(-2))
      assert.ok(Number.isNaN(step(bar(last.close + extreme * 10, rows.length - 1), false)[0]))
      assert.deepEqual(step(last), [sign * dir])
      assert.deepEqual(step(bar(last.close, rows.length)), [0])
    }
  })
}

// Last leg is 160 -> 130 in six bars. At index 33 the close is 133.
// The two most recent lows rise 10 in 12 bars, the highs fall 20 in 12.
const tools = {
  zigzag: [130],
  'swing-size': [-30],
  'swing-clock': [6, 3],
  'swing-retracement': [10],
  'swing-efficiency': [-7000 / 310],
  'swing-symmetry': [50, 100],
  'swing-overlap': [50],
  'swing-lines': [145, 132.5],
  pitchfork: [185, 120 + 125 / 3, 130 + 25 / 3],
  'fib-retracement': [137.08, 141.46, 145, 148.54, 153.58],
  'fib-extension': [154.72, 170, 180.88, 194.72, 234.72],
  'fib-fan': [132.19, 137.5, 142.81],
  'fib-channel': [132.5, 154.13, 167.5, 189.13],
  'fib-zones': [3],
  // 23.6% of 180 -> 120 gives 134.16. 61.8% of 120 -> 160 gives 135.28.
  'fib-cluster': [134.72],
}
test('every study has its own positive reference case', () => {
  const keys = [...breaks, ...turns].map(([id]) => id).concat(Object.keys(tools))
  assert.equal(byId.size, studies.length)
  assert.deepEqual(keys.sort(), [...byId.keys()].sort())
})
test('completed legs, projected lines and Fibonacci prices match reference arithmetic', () => {
  for (const [id, expected] of Object.entries(tools)) {
    const values = path([200, 100, 180, 120, 160, 130])
    const result = plot(id, values).at(-1)
    assert.equal(result.length, expected.length)
    expected.forEach((value, i) =>
      assert.ok(Math.abs(value - result[i]) < 1e-8, id + ' ' + result[i] + ' vs ' + value),
    )
  }
})

test('plateaus delay confirmation, opposite wick on the extreme bar is ignored', () => {
  const step = runner(byId.get('zigzag'), 2)
  const rows = [
    [85, 80],
    [90, 85],
    [120, 116],
    [119, 115],
    [120, 90],
    [119, 110],
    [118, 110],
    [117, 111],
    [118, 112],
  ]
  const got = rows.map(([high, low], i) => step({ ...bar((high + low) / 2, i), high, low })[0])
  assert.deepEqual(got, [NaN, NaN, 80, 80, 80, 80, 120, 120, 110])
  // A new extreme can invalidate the uncommitted candidate only.
  assert.deepEqual(step(bar(130, 9)), [110])
  assert.deepEqual(step(bar(129, 10)), [110])
  assert.deepEqual(step(bar(131, 11), false), [110])
  assert.deepEqual(step(bar(128, 11)), [130])
})
test('overlapping confirmation windows preserve the true intervening extremes', () => {
  // High 120 forms while the first high and low are both unconfirmed.
  // Both of their confirmation bars are below that intervening high.
  const got = plot('zigzag', [130, 90, 120, 110, 105, 100]).flat()
  assert.deepEqual(got, [NaN, NaN, NaN, 130, 90, 120])
})

test('initial outside bar does not imply an intrabar order', () => {
  const step = runner(byId.get('zigzag'), 2)
  assert.deepEqual(step({ ...bar(100, 0), high: 120, low: 80 }), [NaN])
  assert.deepEqual(step(bar(105, 1)), [NaN])
  assert.deepEqual(step(bar(95, 2)), [NaN])
  assert.deepEqual(step(bar(121, 3)), [80])
})
test('confirmation delay follows the period across the 1024-bar history boundary', () => {
  const values = Array.from(
    { length: 1210 },
    (_, i) => 100 + Math.min(i, 1050) - Math.max(0, i - 1050),
  )
  const rows = plot('zigzag', values, 100)
  assert.deepEqual(rows[99], [NaN])
  assert.deepEqual(rows[100], [100])
  assert.deepEqual(rows[1149], [100])
  assert.deepEqual(rows[1150], [1150])
})
test('Fibonacci time zones count down from the original anchor and the fan expires', () => {
  const values = [...path([140, 100]), 104, 105, 106, 107]
  assert.deepEqual(plot('fib-zones', values).slice(-5).flat(), [3, 2, 1, 0, 5])
  const fan = plot('fib-fan', values)
  assert.deepEqual(fan.at(-2), [90.56, 100, 109.44])
  assert.ok(fan.at(-1).every(Number.isNaN))
})
test('delayed neckline breaks expire, cancel on the wrong side, and allow confirmation-bar closes', () => {
  const id = 'double-top-bottom'
  const setup = path([130, 100, 130])
  const signals = (v) =>
    plot(id, v)
      .flat()
      .filter((x) => x)
  assert.deepEqual(signals([...setup, 100, 99]), [-1])
  assert.deepEqual(signals([...setup, 132, 99]), [])
  assert.deepEqual(signals([...setup, ...Array(12).fill(124), 99]), [])
  assert.deepEqual(signals([...setup.slice(0, -1), 99]), [-1])
  assert.deepEqual(signals([...path([130, 100, 120]), 99]), [])
  assert.deepEqual(signals([...setup, NaN, 99]), [])
})
test('harmonic confluence, contact quality and impulse overlap reject near misses', () => {
  for (const [id, points] of [
    ['gartley', [200, 100, 161.8, 123.6, 185]],
    ['bat', [200, 100, 155, 113.5, 188.6]],
    ['butterfly', [200, 100, 178.6, 145, 227]],
    ['crab', [200, 100, 155, 103, 261.8]],
    ['cypher', [200, 100, 150, 80, 174.32]],
    ['shark', [200, 100, 150, 85, 188.6]],
    ['five-zero', [200, 100, 150, 85, 215, 135]],
    ['three-drives', [200, 100, 170, 72, 140, 60]],
    ['abcd', [200, 100, 160, 80]],
    ['elliott-impulse', [200, 170, 180, 130, 175, 120]],
    ['elliott-impulse', [200, 150, 160, 140, 145, 110]],
    ['triangle', [140, 100, 150, 106, 128, 112]],
    ['flag', [130, 100, 120, 105, 125, 110]],
    ['head-shoulders', [130, 100, 132, 102, 129]],
  ]) {
    const values = path(points)
    assert.deepEqual(plot(id, [...values, 90]).slice(-2), [[0], [0]], id)
  }
})
test('flat and missing data leave all studies blank, previews cannot contaminate resumed streams', () => {
  const rows = prices([...path([200, 100, 180, 120, 160, 130]), NaN, ...path([120, 90, 120]), 89])
  for (const study of studies) {
    const step = runner(study)
    const control = runner(study)
    for (let i = 0; i < 32; i++) assert.ok(step(bar(100, i)).every(Number.isNaN), study.id)
    assert.ok(step(bar(NaN, 32)).every(Number.isNaN))
    for (const row of rows) {
      step({ ...row, high: 500, low: 1 }, false)
      step(bar(NaN, row.time / 60), false)
      const expected = control(row)
      assert.deepEqual(step(row, false), expected, study.id)
      assert.deepEqual(step(row), expected, study.id)
      if (!Number.isFinite(row.close)) assert.ok(expected.every(Number.isNaN), study.id)
    }
  }
})
