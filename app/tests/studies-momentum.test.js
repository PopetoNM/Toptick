import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/momentum.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((study) => [study.id, study]))
const candle = (close, i) => ({
  time: 1700000000 + 60 * i,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 15,
})
const rows = Array.from({ length: 540 }, (_, i) => {
  const close = 100 + 7 * Math.sin(i / 5) + 2 * Math.cos(i / 17) + (i % 7)
  const open = close + Math.sin(i * 9)
  return {
    ...candle(close, i),
    open,
    high: Math.max(open, close) + 0.75,
    low: Math.min(open, close) - 0.25,
  }
})
const prices = rows.map((b) => b.close)
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const mean = (xs) => sum(xs) / xs.length
const last = (xs) => xs.at(-1)
const pct = (x, y) => 100 * (x / y - 1)
const output = (id, bars = rows, n) => {
  const step = runner(byId.get(id), n)
  return bars.map((b) => step(b))
}
const final = (id, bars, n) => last(output(id, bars, n))
function near(x, y) {
  assert.ok(Math.abs(x - y) < 1e-8 * Math.max(1, Math.abs(y)), x + ' ≠ ' + y)
}
function compare(actual, expected) {
  assert.equal(actual.length, expected.length)
  expected.forEach((v, i) => near(actual[i], v))
}

// References operate on the whole input vector without using tape helpers.
function ema(xs, n) {
  const values = [xs[0]]
  for (const x of xs.slice(1)) values.push((2 * x + (n - 1) * last(values)) / (n + 1))
  return values
}
function changes(xs) {
  return xs.slice(1).map((x, i) => x - xs[i])
}
function windows(xs, n, read) {
  return xs.slice(n - 1).map((_, i) => read(xs.slice(i, i + n)))
}
function wilderRsi(xs, n) {
  const ds = changes(xs)
  let gain = sum(ds.slice(0, n).filter((x) => x > 0))
  let loss = -sum(ds.slice(0, n).filter((x) => x < 0))
  const value = () => (gain + loss ? (100 * gain) / (gain + loss) : 50)
  const values = [value()]
  for (const d of ds.slice(n)) {
    gain = (gain * (n - 1)) / n + Math.max(0, d)
    loss = (loss * (n - 1)) / n + Math.max(0, -d)
    values.push(value())
  }
  return values
}

test('every study warms up, survives flat markets and keeps developing bars out of committed state', () => {
  assert.equal(byId.size, studies.length)
  assert.equal(new Set(studies.map((s) => s.name)).size, studies.length)
  for (const study of studies) {
    const step = runner(study),
      clean = runner(study),
      flat = runner(study)
    let constant,
      valid = 0
    for (const [i, b] of rows.entries()) {
      constant = flat({ ...candle(100, i), high: 100, low: 100 })
      const expected = clean(b)
      if (i % 3 === 0) {
        step(candle(5000, i), false)
        step(candle(0, i), false)
        assert.deepEqual(step(b, false), expected, study.id)
      }
      assert.deepEqual(step(b), expected, study.id)
      if (expected.every(Number.isFinite)) valid++
      else assert.ok(expected.every(Number.isNaN), study.id)
    }
    assert.ok(valid > 0, study.id)
    assert.ok(constant.every(Number.isFinite), study.id)
  }
})

test('all supported period extremes stay bounded in history and fully warm up', () => {
  for (const study of studies.filter((s) => s.period)) {
    for (const n of [study.min ?? 2, study.max ?? 250]) {
      const step = runner(study, n)
      let got = false
      for (const row of rows) {
        const x = step(row)
        if (x.every(Number.isFinite)) got = true
      }
      assert.ok(got, study.id + ' at ' + n)
    }
  }
})

test('PPO, TRIX, TSI and PMO agree with full-series exponential calculations', () => {
  const fast = ema(prices, 12),
    slow = ema(prices, 26)
  const ppo = fast.map((x, i) => pct(x, slow[i]))
  const signal = last(ema(ppo, 9))
  compare(final('ppo'), [last(ppo), signal, last(ppo) - signal])
  const triple = ema(ema(ema(prices, 15), 15), 15)
  const trix = triple.slice(1).map((x, i) => pct(x, triple[i]))
  compare(final('trix'), [last(trix), last(ema(trix, 9))])
  const smooth = (xs) => ema(ema(xs, 25), 13)
  const d = changes(prices),
    denominator = smooth(d.map(Math.abs))
  const tsi = smooth(d).map((x, i) => (100 * x) / denominator[i])
  compare(final('tsi'), [last(tsi), last(ema(tsi, 7))])
  const returns = prices.slice(1).map((x, i) => pct(x, prices[i]))
  const pmo = ema(ema(returns, 34), 19).map((x) => 10 * x)
  compare(final('pmo'), [last(pmo), last(ema(pmo, 10))])
})

test('WaveTrend and SMI use separately smoothed deviations and range', () => {
  const typical = rows.map((b) => (b.high + b.low + b.close) / 3)
  const center = ema(typical, 10)
  const deviations = typical.map((x, i) => x - center[i])
  const scale = ema(deviations.map(Math.abs), 10)
  const wave = ema(
    deviations.map((x, i) => (scale[i] ? x / (0.015 * scale[i]) : 0)),
    21,
  )
  compare(final('wavetrend'), [last(wave), mean(wave.slice(-4))])
  const span = windows(rows, 10, (bs) => {
    const top = Math.max(...bs.map((b) => b.high)),
      low = Math.min(...bs.map((b) => b.low))
    return [last(bs).close - (top + low) / 2, (top - low) / 2]
  })
  const component = (j) =>
    ema(
      ema(
        span.map((pair) => pair[j]),
        3,
      ),
      3,
    )
  const half = component(1)
  const smi = component(0).map((x, i) => (100 * x) / half[i])
  compare(final('smi'), [last(smi), last(ema(smi, 3))])
})

test('squeeze fits the trailing displacement, never a future or shifted sample', () => {
  const n = 7
  const points = windows(rows, n, (bs) => {
    const mid = (Math.max(...bs.map((b) => b.high)) + Math.min(...bs.map((b) => b.low))) / 2
    return last(bs).close - (mid + mean(bs.map((b) => b.close))) / 2
  }).slice(-n)
  const slope = sum(points.map((x, i) => (i - 3) * (x - mean(points)))) / 28
  const actual = output('squeeze', rows, n)
  assert.ok(actual.slice(0, 2 * n - 2).every((v) => v.every(Number.isNaN)))
  const range = mean(
    rows.slice(-n).map((b, i) => {
      const prior = prices.at(-n - 1 + i)
      return Math.max(b.high, prior) - Math.min(b.low, prior)
    }),
  )
  const closes = prices.slice(-n)
  const dev = Math.sqrt(mean(closes.map((x) => (x - mean(closes)) ** 2)))
  compare(last(actual), [mean(points) + 3 * slope, Number(2 * dev < 1.5 * range)])
  compare(final('squeeze', Array(9).fill(candle(42, 0)), 5), [0, 1])
})

test('Ultimate Oscillator includes gaps and weights three separate pressure ratios', () => {
  const bars = [100, 101, 110, 109, 91, 95, 96, 98, 94].map(candle)
  const state = output('ultimate', bars, 2)
  assert.ok(state.slice(0, 8).every(([x]) => Number.isNaN(x)))
  // Buying pressures 1,9,1,1,4,1,2,1. True ranges 2,10,2,19,5,2,3,5.
  near(last(state)[0], (100 * ((4 * 3) / 8 + (2 * 8) / 15 + 20 / 48)) / 7)
})

test('KST and Coppock align returns of unequal lengths, including the oldest required close', () => {
  const change = (end, n) => pct(prices[end], prices[end - n])
  const kst = (end) =>
    sum(
      [10, 15, 20, 30].map((n, j) => {
        const samples = Array.from({ length: j === 3 ? 15 : 10 }, (_, i) => change(end - i, n))
        return (j + 1) * mean(samples)
      }),
    )
  const results = output('kst')
  assert.ok(results.slice(0, 52).every((x) => x.every(Number.isNaN)))
  for (const end of [52, prices.length - 1]) {
    compare(results[end], [kst(end), mean(Array.from({ length: 9 }, (_, i) => kst(end - i)))])
  }
  const weights = Array.from({ length: 10 }, (_, i) => 10 - i)
  const terms = weights.map((w, i) => {
    const end = prices.length - 1 - i
    return w * (change(end, 11) + change(end, 14))
  })
  near(final('coppock')[0], sum(terms) / 55)
})

test('Connors rank excludes the current return, resets flat streaks and distinguishes ties', () => {
  const closes = [100, 105, 110, 100, 100, 96, 94, 105, 110]
  const bars = closes.map(candle)
  const streaks = [0, 1, 2, -1, 0, -1, -2, 1, 2]
  assert.deepEqual(output('streak', bars).flat(), [NaN, ...streaks.slice(1)])
  // Three of the four previous returns are below the latest one.
  near(
    final('connors-rsi', bars, 4)[0],
    (last(wilderRsi(closes, 3)) + last(wilderRsi(streaks, 2)) + 75) / 3,
  )
  near(final('connors-rsi', Array(8).fill(candle(20, 0)), 4)[0], 100 / 3)
  const cutler = final('cutler-rsi', [10, 12, 11, 14, 12].map(candle), 3)
  compare(cutler, [50, (100 * 5) / 9])
})

test('QQE trailing levels ratchet on the active side and switch on crossings', () => {
  const n = 6
  const smoothed = ema(wilderRsi(prices, n), 5)
  const widths = ema(ema(changes(smoothed).map(Math.abs), 11), 11).map((x) => 4.236 * x)
  const values = output('qqe', rows, n)
  let lower,
    upper,
    bullish = smoothed[1] >= smoothed[0],
    flips = 0
  for (let i = 1; i < smoothed.length; i++) {
    const x = smoothed[i],
      prior = smoothed[i - 1]
    if (bullish && x < lower) {
      bullish = false
      flips++
    } else if (!bullish && x > upper) {
      bullish = true
      flips++
    }
    const width = widths[i - 1]
    lower = x > lower && prior > lower ? Math.max(x - width, lower) : x - width
    upper = x < upper && prior < upper ? Math.min(x + width, upper) : x + width
    compare(values[n + i], [x, bullish ? lower : upper])
  }
  assert.ok(flips > 5)
})

test('Schaff cycle smooths two rolling ranks, with neutral initialization on constant prices', () => {
  const slow = ema(prices, 50)
  const macd = ema(prices, 23).map((x, i) => x - slow[i])
  function cycle(xs) {
    const ranks = windows(
      xs,
      10,
      (ys) => (100 * (last(ys) - Math.min(...ys))) / (Math.max(...ys) - Math.min(...ys)),
    )
    return ema(ranks, 3)
  }
  const expected = cycle(cycle(macd))
  const actual = output('stc')
  expected.forEach((x, i) => near(actual[i + 18][0], x))
  near(final('stc', Array(25).fill(candle(1, 0)))[0], 50)
})

test('pressure, strength, DPO and acceleration agree with hand-computed candles', () => {
  const bars = [10, 12, 10, 13, 16].map(candle)
  compare(final('elder-ray', bars.slice(0, 2), 3), [2, 0])
  near(final('dpo', bars, 5)[0], 12 - 61 / 5)
  near(final('wad', bars)[0], 6)
  near(final('demarker', bars, 3)[0], 6 / 8)
  near(final('acceleration', bars, 2)[0], 6 / 4)
  near(final('psy', bars, 4)[0], 75)
  const bodies = bars.map((b, i) => ({ ...b, open: b.close + (i % 2 === 0 ? -1 : 1) }))
  near(final('imi', bodies, 5)[0], 60)
  const upward = Array.from({ length: 20 }, (_, i) => ({ ...candle(i + 2, i), open: i + 1 }))
  compare(final('rvi', upward), [0.5, 0.5])
  compare(final('eco', upward), [50, 50])
})

test('ranks average tied prices and lagged momentum ignores the latest 21 bars', () => {
  const ties = [10, 12, 12, 14].map(candle)
  near(final('rci', ties, 4)[0], (100 * 4.5) / Math.sqrt(4.5 * 5))
  near(final('dv2', ties, 3)[0], 50)
  const echo = final('echo')
  compare(echo, [pct(prices.at(-127), prices.at(-253)), pct(prices.at(-22), prices.at(-127))])
  compare(final('echo', rows.slice(0, -21).concat(Array(21).fill(candle(5, 0)))), echo)
  near(final('risk-adjusted', [10, 20, 10, 15].map(candle), 3)[0], 50 / Math.sqrt(15000))
})

test('fractional flat prices stay neutral despite moving-average rounding', () => {
  for (const x of [0.1, 20000.02]) {
    const flat = Array(80).fill({ ...candle(x, 0), high: x, low: x })
    compare(final('pgo', flat), [0])
    compare(final('rainbow', flat), [0, 0])
    compare(final('bb-impulse', flat), [0])
    compare(final('ultimate-rsi', flat), [50, 50])
  }
  const zeros = Array(120).fill({ ...candle(0, 0), high: 0, low: 0 })
  for (const id of [
    'ppo',
    'trix',
    'kst',
    'coppock',
    'pmo',
    'twiggs',
    'disparity',
    'risk-adjusted',
  ]) {
    assert.ok(final(id, zeros).every(Number.isNaN), id)
  }
})

test('RSI divergence requires both confirmation bars after the second pivot', () => {
  const upward = [14, 13, 12, 10, 12, 13, 12, 9, 10, 11]
  const hidden = [10, 12, 13, 10, 13, 15, 12, 11, 12, 13]
  for (const [closes, d] of [
    [upward, 1],
    [hidden, 2],
  ]) {
    assert.deepEqual(output('rsi-divergence', closes.map(candle), 2).flat().slice(4), [
      0,
      0,
      0,
      0,
      0,
      d,
    ])
    const inverse = closes.map((x) => 25 - x)
    assert.deepEqual(output('rsi-divergence', inverse.map(candle), 2).flat().slice(4), [
      0,
      0,
      0,
      0,
      0,
      -d,
    ])
  }
  const invalid = upward.slice(0, -1).concat(8)
  near(final('rsi-divergence', invalid.map(candle), 2)[0], 0)
})

test('dynamic zones only rank completed RSI samples, ultimate RSI uses full breakout ranges', () => {
  const x = wilderRsi(prices, 14)
  const prior = x.slice(-71, -1).sort((a, b) => a - b)
  compare(final('dynamic-zone'), [last(x), prior[62], prior[6]])
  const closes = [11, 10, 12, 14, 13, 9]
  // Three-bar range expands upward at 14 and downward at 9. The intervening move is −1.
  const reading = (100 * 4) / (4 + 1 + 5)
  compare(final('ultimate-rsi', closes.map(candle), 3), [reading, reading])
})

test('directional, return and rank measures distinguish move size from frequency', () => {
  const closes = [10, 11, 12, 13, 8, 7]
  const bars = closes.map(candle)
  near(final('information-discreteness', bars, 5)[0], 20)
  near(final('high-momentum', bars, 5)[0], 700 / 13)
  near(final('disparity', bars, 3)[0], pct(7, 28 / 3))
  const k = output('kdj', [9, 10, 11].map(candle), 3).at(-1)
  const first = (100 + 75) / 3,
    second = (100 + first) / 3
  compare(k, [first, second, 3 * first - 2 * second])
  const breakout = output('breakout-pressure', [10, 10, 10, 13, 13].map(candle), 3)
  near(breakout[3][0], 1)
  near(breakout[4][0], 2 / 3)
})

test('Impulse MACD waits for all nine samples and compares double EMA to the Wilder envelope', () => {
  const tape = Array.from({ length: 60 }, (_, i) => candle(100 + i * 2, i))
  const src = tape.map((b) => b.close)
  const first = ema(src, 34),
    second = ema(first, 34)
  let upper = mean(tape.slice(0, 34).map((b) => b.high))
  const impulses = [Math.max(0, 2 * first[33] - second[33] - upper)]
  for (let i = 34; i < tape.length; i++) {
    upper = (upper * 33 + tape[i].high) / 34
    impulses.push(Math.max(0, 2 * first[i] - second[i] - upper))
  }
  const values = output('impulse-macd', tape)
  assert.ok(values[40].every(Number.isNaN))
  const m = mean(impulses.slice(-9))
  compare(last(values), [last(impulses), m, last(impulses) - m])
})
