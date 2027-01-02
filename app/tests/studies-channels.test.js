import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/channels.js'
import { runner } from '../src/studies/stream.js'

const bar = (close, high = close, low = close, open = close) => ({ close, high, low, open })
const candle = (x) => (typeof x === 'number' ? bar(x) : x)
function run(id, n) {
  const study = studies.find((s) => s.id === id)
  assert.ok(study, id)
  return runner(study, n)
}
function values(id, rows, n) {
  const step = run(id, n)
  return rows.map((row) => step(candle(row)))
}
const last = (id, rows, n) => values(id, rows, n).at(-1)
function near(actual, expected) {
  assert.equal(actual.length, expected.length)
  for (const [i, x] of expected.entries()) {
    assert.ok(Math.abs(actual[i] - x) < 1e-8, 'line ' + i + ' of ' + actual + ' expected ' + x)
  }
}

test('classic percent, range, displaced cycle and double-range formulas', () => {
  const steady = Array(15).fill(bar(100, 101, 99))
  near(last('envelopes', steady, 5), [100, 102.5, 97.5])
  near(last('high-low', steady, 5), [101, 99])
  near(last('acceleration', steady, 5), [100, 105.04, 95.04])
  assert.ok(last('starc', steady.slice(1)).every(Number.isNaN))
  near(last('starc', steady), [100, 104, 96])
  const rising = steady.slice(0, 6).map((_, i) => bar(100 + i, 101 + i, 99 + i))
  assert.ok(last('hurst', rising.slice(0, 5), 8).every(Number.isNaN))
  // Delayed 4-bar and 2-bar Wilder means are 101.5 and 103.0625.
  near(last('hurst', rising, 8), [107.5, 95.5, 105.0625, 101.0625])
  // Two-bar true ranges 5 and 6 give mean + population deviation = 6.
  near(last('kase', [100, 103, 105, 99, 150], 2), [99, 105, 93])
})

test('open projections use only completed excursions and honor the entire warm-up', () => {
  const rows = [bar(97, 103, 96, 100), bar(103, 104, 98, 100), bar(220, 230, 170, 200)]
  near(last('williams', rows), [200, 203, 197])
  near(last('swing-value', rows, 2), [200, 203, 198])
  assert.ok(last('swing-value', rows, 3).every(Number.isNaN))
  const prior = [100, bar(104, 106, 102, 104), bar(110, 110, 106, 108)]
  // The two preceding gap-ups filled half each. Current gap is 10 points.
  near(last('gaps', [...prior, 120], 2), [120, 115, 110])
  const factor = Math.exp((1.6448536269514722 * Math.log(2)) / Math.sqrt(4 * Math.LN2))
  near(last('parkinson-touch', [bar(4, 6, 3), bar(2, 4, 2), 5], 2), [5 * factor, 5 / factor])
})

test('reverse RSI and MACD levels reproduce the target when used as a closing price', () => {
  const [mid, heavy, light] = last('rsi-prices', [100, 103, 101, 104, 999], 3)
  function rsi(x) {
    const up = 2 * 2 + Math.max(0, x - 104)
    const down = 2 * (2 / 3) + Math.max(0, 104 - x)
    return (100 * up) / (up + down)
  }
  near([rsi(mid), rsi(heavy), rsi(light)], [50, 70, 30])
  const prices = [100, 110, 99, 102, 115]
  let fast = 100,
    slow = 100,
    signal = 0
  for (const c of prices) {
    fast += (2 / 13) * (c - fast)
    slow += (2 / 27) * (c - slow)
    signal += 0.2 * (fast - slow - signal)
  }
  const [cross, zero] = last('macd-prices', [...prices, 77])
  const macd = (c) => fast + (2 / 13) * (c - fast) - (slow + (2 / 27) * (c - slow))
  near([macd(cross), macd(zero)], [signal + 0.2 * (macd(cross) - signal), 0])
})

test('boxes confirm, lock, and reverse only on the specified breaks', () => {
  const locked = [100, bar(100, 105, 90), ...Array(6).fill(100), bar(102, 109, 60)]
  near(last('darvas', locked, 2), [105, 90])
  assert.ok(last('darvas', [...locked, 80], 2).every(Number.isNaN))
  const lines = values('line-break', [10, 11, 12, 13, 14, 12, 10, 9], 3)
  assert.deepEqual(lines.slice(4), [
    [13, 10],
    [14, 11],
    [14, 11],
    [14, 10],
  ])
  const two = bar(100, 101, 99)
  const columns = values('point-figure', [two, two, 104, 102, 98, 99], 2)
  near(columns[2], [102, 98])
  near(columns[3], [106, 98])
  near(columns[4], [106, 98])
  // After reversing with the old 2-point box, the next box is 2.5 points.
  near(columns[5], [105.5, 95.5])
  const balance = values('balance', [100, 103, 102, 105, 111, 109], 2)
  near(balance[4], [103, 100, 104.5, 98.5])
  near(balance[5], [111, 105, 114, 102])
  near(last('narrow-box', [two, bar(102, 103, 102), 110], 2), [103, 102, 104, 101])
  assert.deepEqual(values('intersection', [two, bar(101, 105, 100), 108]), [
    [101, 99],
    [101, 100],
    [108, 108],
  ])
})

test('adaptive and control channels use the intended scales', () => {
  near(last('decay', [bar(100, 110, 90), 100, 100], 2), [105, 95])
  near(last('multiscale', [105, 90, 99], 3), [101, 93])
  const m = 304 / 3
  near(last('xm-r', [100, 103, 101, 170], 3), [m, m + 6.65, m - 6.65])
  const radius = 2 * Math.sqrt(2.1)
  near(last('kalman', [100, 101, 102, 180], 2), [102, 102 + radius, 102 - radius])
  const alarms = values('cusum', [100, 101, 102, 103, 104], 2)
  near(alarms[3], [106.5, 97.5])
  near(alarms[4], [107, 98.5])
  // Two identical half ranges cover the same full span, giving H=0.
  near(last('fractal-span', [...Array(4).fill(bar(100, 102, 98)), 110], 4), [100, 102, 98])
})

test('robust channel references include an outlier, ties and isolated contacts', () => {
  const rows = [9, 10, 11, 12, 80]
  near(last('hampel', rows, 5), [11, 15.4478, 6.5522])
  near(last('tukey', rows, 5), [15, 12, 10, 7])
  near(last('quantile', rows, 5), [11, 52.8, 9.4])
  near(last('shorth', rows, 5), [11, 12, 10])
  near(last('expectile', [10, 20], 2), [19, 11])
  near(last('geometric', [1, 4], 2), [2, 8, 0.5])
  near(last('coverage', [bar(5, 8, 4), bar(6, 7, 5), bar(9, 10, 6), 20], 4), [7, 6])
  near(last('coverage', [bar(4, 7, 3), bar(7, 9, 7), 12], 3), [7, 7])
  near(last('two-touch', [bar(10, 18, 8), bar(10, 12, 9), bar(10, 13, 3)], 3), [13, 8])
})

test('point and log volatility projections use prior changes and price paths', () => {
  const sample = [100, 101, 104, 1000]
  near(last('semivariance', sample, 2), [106, 106 + Math.SQRT2, 106 - Math.SQRT2])
  near(last('garch', sample, 2), [104, 104 + 2 * Math.sqrt(5.4), 104 - 2 * Math.sqrt(5.4)])
  const width = 3 * Math.sqrt(((Math.PI / 2) * (3 + 6)) / 2)
  near(last('bipower', [100, 101, 104, 102, 101], 2), [102 + width, 102 - width])
  const x = 0.01
  const wide = bar(100, 100 * Math.exp(x), 100 * Math.exp(-x))
  const k = 0.34 / (1.34 + 3)
  const f = Math.exp(2 * Math.sqrt(2 * x * x * (1 - k)))
  near(last('yang-zhang', [100, wide, wide, 99], 2), [100, 100 * f, 100 / f])
  near(last('draw-ranges', [102, 109, 100, 103, 103], 4), [110, 94])
  near(
    last(
      'excursions',
      Array.from({ length: 11 }, (_, i) => i + 100),
      5,
    ),
    [114, 109],
  )
  near(last('tail-means', [100, 106, 108, 109, 110, 104, 103, 105, 107, 90, 91, 80], 10), [97, 74])
})

test('adaptive and historical bands have deterministic startup and forecasts', () => {
  const growing = [100, 101, 102, 103]
  const first = 101 + 4 / 9
  const next = first + (4 / 9) * (103 - first)
  const width = 2 * Math.sqrt(((102 - first) ** 2 + (103 - next) ** 2) / 2)
  near(last('kaufman', growing, 2), [next, next + width, next])
  near(last('dynamic-breakout', [100, 110, 110, 110, 110, 80], 4), [110, 100])
  const shocks = Array.from({ length: 25 }, (_, i) => bar(i + 100, i + 100, i + 99))
  near(last('filtered-history', shocks, 10), [124, 124])
  const f = Math.exp(1.96 * Math.log(1.01))
  const g = f ** Math.sqrt(5)
  near(last('risk-cone', [100, 101, 108]), [101 * f, 101 / f, 101 * g, 101 / g])
  // Ten forecast errors: nine zeros and a ten. The interpolated 90th percentile is one.
  near(last('holt-interval', [...Array(10).fill(100), 110, 200], 10), [103.3, 104.3, 102.3])
})

test('breaks exclude current range, differentiate wick tests and track the original boundary', () => {
  const two = bar(100, 101, 99)
  near(last('excess', [two, two, 103], 2), [1])
  near(last('rejection', [two, two, bar(100, 104, 97)], 2), [3, 2])
  near(last('frequency', [100, 102, 105, 92], 2), [50, 50])
  assert.deepEqual(values('hold', [100, 102, 105, 107, 103, 102, 99], 2).slice(2), [
    [1],
    [2],
    [3],
    [-1],
    [-2],
  ])
  near(last('clearance', [100, 110, 101, 102, 108], 4), [2])
  near(
    last(
      'consensus',
      Array.from({ length: 17 }, (_, i) => 100 + i),
      2,
    ),
    [100],
  )
  near(last('retests', [100, 104, 108, bar(106, 107, 103)], 2), [25])
  near(last('false-break', [100, 106, 104, 102, 103, bar(102, 104, 99)], 5), [1])
  near(last('false-break', [100, 106, 104, 100, 103, bar(102, 104, 99)], 5), [0])
})

test('breakout outcomes wait for later bars and never use the entry wick', () => {
  const path = values('excursion-path', [100, 105, bar(110, 130, 80), bar(111, 113, 104), 114], 2)
  assert.deepEqual(path.slice(2), [
    [0, 0],
    [3, -6],
    [4, -6],
  ])
  near(last('excursion-path', [100, 105, 90, bar(87, 94, 85)], 2), [5, -4])
  const payoff = values('payoff', [100, 101, 103, 103, 103, 103, 103, 109], 2)
  assert.ok(payoff[6].every(Number.isNaN))
  near(payoff[7], [6, 0, 6])
})

test('range geometry measures location, time order and the expiring extreme', () => {
  near(last('migration', [10, 14, 12, 16], 2), [50, 50, 0])
  near(last('migration', [10, 14, 5, 5], 2), [0, 0, 100])
  near(last('occupancy', [10, 12, 14, 13], 4), [50, 25])
  near(last('rotations', [10, 14, 13, 12, 10, 14], 6), [3])
  near(last('expiry', [bar(10, 19, 9), 13, 16], 3), [30, 40])
})

function input(i) {
  const close = 200 + 4 * Math.sin(i / 3) + 10 * Math.cos(i / 11) + (i % 5) / 2
  return {
    ...bar(close, close + 1.1, close - 1.2, close + Math.sin(i)),
    time: 600 * i,
    volume: i + 1,
  }
}

test('projected levels stay fixed as the current high, low and close change', () => {
  const projected = [
    'williams',
    'swing-value',
    'kase',
    'parkinson-touch',
    'dynamic-breakout',
    'line-break',
    'point-figure',
    'rsi-prices',
    'macd-prices',
    'kalman',
    'fractal-span',
    'xm-r',
    'cusum',
    'holt-interval',
    'semivariance',
    'bipower',
    'yang-zhang',
    'risk-cone',
    'filtered-history',
    'tail-means',
    'excursions',
    'draw-ranges',
    'garch',
    'gaps',
    'narrow-box',
    'balance',
  ]
  for (const id of projected) {
    const step = run(id)
    for (let i = 0; i < 180; i++) step(input(i))
    const reference = step(bar(200), false)
    assert.ok(reference.every(Number.isFinite), id)
    assert.deepEqual(step(bar(500, 700, 1, 200), false), reference, id)
  }
})

test('every study handles a flat tape and repeated provisional updates', () => {
  for (const study of studies) {
    const clean = runner(study),
      live = runner(study),
      flat = runner(study)
    let steady,
      seen = false
    for (let i = 0; i < 180; i++) {
      const row = input(i)
      steady = flat(bar(100))
      const expected = clean(row)
      live(bar(600, 900, 1), false)
      assert.deepEqual(live(row, false), expected, study.id)
      assert.deepEqual(live(row), expected, study.id)
      if (expected.every(Number.isFinite)) seen = true
      else assert.ok(expected.every(Number.isNaN), study.id)
    }
    assert.ok(seen && steady.every(Number.isFinite), study.id)
    if (study.overlay && study.id !== 'envelopes')
      near(
        steady,
        steady.map(() => 100),
      )
  }
})
