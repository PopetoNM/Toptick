import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/participation.js'
import { runner } from '../src/studies/stream.js'

const candle = (open, high, low, close, volume) => ({ open, high, low, close, volume })
const flat = (c, v = 10) => candle(c, c, c, c, v)
const volumes = (...values) => values.map((v) => flat(100, v))
const tape = [candle(10, 12, 8, 11, 100), candle(11, 15, 9, 15, 200), candle(15, 16, 10, 10, 300)]

function series(id, bars, n) {
  const study = studies.find((s) => s.id === id)
  assert.ok(study, id)
  const step = runner(study, n)
  return bars.map((b, i) => step({ ...b, time: i * 60 }))
}
const last = (id, bars, n) => series(id, bars, n).at(-1)

function near(actual, expected) {
  assert.equal(actual.length, expected.length)
  for (const [j, value] of expected.entries()) {
    if (Number.isNaN(value)) assert.ok(Number.isNaN(actual[j]))
    else
      assert.ok(
        Math.abs(value - actual[j]) <= 1e-8 * Math.max(1, Math.abs(value)),
        actual + ' != ' + expected,
      )
  }
}

test('Chaikin uses a cumulative line, Klinger resets range on a trend reversal', () => {
  // Close-location flows are +50, +200, −300, so A/D is 50, 250, −50.
  const chaikin = series('chaikin-oscillator', tape)
  near(chaikin[0], [0])
  near(chaikin[1], [150 - (50 + 400 / 11)])
  near(chaikin[2], [50 - ((50 + 400 / 11) * 9 - 100) / 11])

  // Ranges 4, 6, 6. The third bar uses the previous and current ranges
  // (12), dropping the initial 4 from the high/low accumulation.
  const kvo = series('klinger', tape)
  const fast = (16000 * 2) / 35
  const slow = (16000 * 2) / 56
  const next = fast + ((-30000 - fast) * 2) / 35 - (slow + ((-30000 - slow) * 2) / 56)
  near(kvo[1], [fast - slow, (fast - slow) / 7])
  near(kvo[2], [next, ((fast - slow) * 6) / 49 + next / 7])
})

test('ease, facilitation, body flow and directional oscillators use different volumes and signs', () => {
  near(last('ease', tape, 2), [40000])
  near(last('ease', [flat(10), { ...tape[0], volume: 0 }, tape[1]], 2), [60000])
  near(last('ease', volumes(0, 0, 0), 2), [NaN])
  near(last('facilitation', tape), [20000])
  near(last('wvad', tape, 2), [(4 * 200 - 5 * 300) / 6])
  near(last('vzo', tape, 2), [-50])
  near(last('vw-rsi', tape, 2), [(100 * 800) / 2300])
  near(last('volume-ratio', tape, 2), [(100 * 200) / 300])
  near(last('volume-ratio', [...tape, flat(10, 200)], 2), [25])
  near(last('volume-oscillator', volumes(1, 2, 5, 8), 4), [2.5])
  near(last('pvr', tape), [4])
  near(last('fve', tape, 2), [-20])
  const gaps = [flat(10), candle(15, 16, 14, 14, 30), candle(14, 14, 12, 13, 60)]
  near(last('twiggs', gaps, 2), [1 / 9])
})

test('VFI waits for volatility and a full signed window, caps spikes and ignores small moves', () => {
  const bars = [...Array(30).fill(flat(100)), flat(110, 1000), flat(99, 10), flat(99.001, 20)]
  const out = series('vfi', bars, 2)
  near(out[30], [NaN, NaN])
  // First accepted spike is capped to 25 from a preceding mean of 10.
  near(out[31], [15 / 505, 15 / 505])
  near(out[32], [-10 / 505, (2 * 15 - 10) / (3 * 505)])
})

test('elastic and budget averages respond to volume, skip inactive windows and reseed', () => {
  near(last('arms-vama', tape, 2), [(300 * 10 + 35 * 15) / 335])
  const rows = [...tape, flat(13, 0), flat(15, 0), flat(21, 100)]
  const elastic = series('evwma', rows, 2)
  const seed = (100 * 11 + 200 * 15) / 300
  near(elastic[1], [seed])
  near(elastic[2], [seed + (10 - seed) * 0.6])
  assert.deepEqual(elastic[2], elastic[3])
  near(elastic[4], [NaN])
  near(elastic[5], [21])
  const line = series('vw-macd', tape, 2)
  near(line[1], [15 - 71 / 5, (15 - 71 / 5) / 5])
  const linear = Array.from({ length: 11 }, (_, i) => flat(10 + i, 1 + i))
  // For four consecutive prices and linearly growing weights, each VPCI
  // equals 1.25 times the newest weight divided by mean weight squared.
  const vpci = series('vpci', linear, 4)
  near(vpci[9], [NaN, NaN])
  const terms = [4, 5, 6, 7, 8, 9, 10, 11].map((v) => (1.25 * v) / (v - 1.5) ** 2)
  near(vpci[10], [terms[7], terms.reduce((a, x, i) => a + x * (4 + i), 0) / 60])
})

test('wave reversal counts closed moves and starts the new total on confirmation', () => {
  const bars = [10, 11, 12, 11, 11, 10, 9, 8].map((x, i) => flat(x, i + 1))
  assert.deepEqual(series('wave', bars, 2).flat(), [0, 2, 5, 9, 14, 20, -7, -15])
})

test('turnover and impact estimates preserve the specified price and volume units', () => {
  near(last('turnover', tape), [3600])
  const bars = [flat(100), flat(110, 20), flat(99, 40)]
  near(last('amihud', bars, 2), [(1e10 * (0.1 / 2200 + 0.1 / 3960)) / 2])
  near(last('amivest', bars, 2), [3])
  near(last('volume-return-premium', bars, 2), [-1000 / 3])
  near(last('vw-volatility', bars, 2), [
    1e4 * Math.sqrt((Math.log(1.1) ** 2 + 2 * Math.log(0.9) ** 2) / 3),
  ])
  const alternate = [10, 11, 10, 11, 10, 11].map((x) => flat(x, 100))
  near(last('roll-impact', alternate, 4), [2e6 / 1050])
  near(last('kyle', [flat(100), candle(100, 101, 100, 101, 20), candle(101, 101, 99, 99, 40)], 2), [
    50,
  ])
  const [net, absolute] = last('bulk-classification', alternate, 2)
  near([net], [0])
  // Normal CDF polynomial error is under 0.00002 percentage points.
  assert.ok(Math.abs(absolute - 68.2689492) < 0.00002)
})

test('partial regression recovers a known response to lagged signed turnover', () => {
  const bars = [flat(100), flat(101, 500)]
  let previous = 0.01
  for (const v of [200, 400, 900, 200, 500, 300, 600]) {
    const b = bars.at(-1)
    const signed = (Math.sign(previous) * b.close * b.volume) / 1e6
    previous = 0.001 + 0.2 * previous - 0.1 * signed
    bars.push(flat(b.close * (1 + previous), v))
  }
  near(last('reversal-impact', bars, 7), [-1000])
  near(last('reversal-impact', Array(10).fill(flat(10)), 7), [NaN])
})

test('VSA thresholds compare only with prior bars and distinguish pressure from rejection', () => {
  const base = [candle(10, 12, 8, 10, 10), candle(10, 12, 8, 10, 10)]
  near(last('no-demand-supply', [...base, candle(10, 11, 10, 10.5, 5)], 2), [-1])
  near(last('no-demand-supply', [...base, candle(10, 10, 9, 9.5, 5)], 2), [1])
  near(last('churn', [...base, candle(10, 11, 10, 10.5, 20)], 2), [2])
  near(last('shakeout', [...base, candle(10, 11, 7, 10.5, 20)], 2), [2])
  near(last('shakeout', [...base, candle(10, 13, 9, 9.5, 20)], 2), [-2])
  near(last('climax', [...base, candle(10, 16, 8, 15.5, 30)], 2), [6])
  near(last('retest', [...base, candle(10, 12, 8, 10, 20), candle(9, 10, 8, 9.5, 5)], 2), [1])
  near(last('stopping', [flat(13), flat(12), flat(11), candle(11, 11, 8, 10, 20)], 3), [2])
  near(last('pocket-pivot', [flat(10), flat(9, 20), flat(10, 50), flat(11, 30)], 2), [1.5])
})

test('range, gap, reversal and breakout summaries respect their own qualifying bars', () => {
  near(last('candle-anatomy', tape, 2), [(100 * 23) / 30, 10, (100 * 4) / 30])
  near(last('gap-response', tape, 2), [0, 0])
  const gaps = [flat(10), candle(11, 12, 11, 12, 10), candle(10, 13, 10, 13, 30)]
  near(last('gap-response', gaps, 2), [25, 75])
  near(last('break-confirmation', tape, 2), [-1, -1])
  near(last('directional-expansion', tape, 2), [100])
  near(last('peak-range', tape, 2), [15, 9])
  near(last('reversal-share', [...tape, flat(9, 100)], 2), [75])
  near(last('up-down-size', tape, 2), [200, 300])
  near(last('size-pressure', tape, 2), [-100, 100])
  near(last('volume-efficiency', tape, 2), [(100 * (800 - 1500)) / 3000])
  near(last('price-acceptance', tape, 2), [-25])
  near(
    last('volume-elasticity', [flat(100, 0), candle(1, 2, 1, 2, 10), candle(1, 3, 1, 3, 40)], 3),
    [2],
  )
})

test('prior volume statistics exclude the developing observation and handle tied ranks', () => {
  const bars = volumes(0, 10, 20, 30, 1000)
  near(last('volume-z', bars, 4), [(1000 - 15) / Math.sqrt(125)])
  near(last('volume-mad', bars, 4), [1000, 15, 15 + 2 * 1.4826 * 10, 0])
  near(last('volume-percentile', volumes(5, 10, 10, 30, 10), 4), [50])
  near(last('volume-shape', volumes(1, 1, 3, 3), 4), [0, -2])
  near(last('volume-cv', volumes(1, 1, 3, 3), 4), [50])
  near(last('volume-slope', volumes(10, 20, 30), 3), [50])
  near(last('volume-persistence', volumes(10, 20, 10, 20, 10), 4), [-1])
  near(last('volume-runs', volumes(10, 20, 10, 20, 10, 20), 6), [2 / Math.sqrt(1.2)])
})

test('burst statistics separate concentration from timing and reset cumulative alarms', () => {
  near(last('volume-entropy', volumes(10, 0, 0, 0), 4), [0])
  near(last('volume-entropy', volumes(10, 10, 10, 10), 4), [100])
  near(last('half-volume', volumes(1, 2, 3, 4), 4), [2])
  near(last('volume-clock', volumes(10, 0, 0, 0), 4), [75])
  near(last('volume-clock', volumes(0, 0, 0, 10), 4), [-75])
  near(last('volume-peak-age', volumes(20, 10, 20, 10), 4), [1])
  near(last('burst-persistence', volumes(1, 5, 5, 1), 4), [50, 50])
  near(last('record-frequency', volumes(1, 2, 3, 0), 2), [50, 50])
  near(last('volume-streak', volumes(1, 5, 4, 3)), [-2])
  const cumulative = series('volume-cusum', volumes(1, 3, 10, 10), 2)
  near(cumulative[2], [7.5, 0])
  near(cumulative[3], [0.5, 0])
})

test('activity and price response use aligned pairs, including the first eligible return', () => {
  // Both log(1 + volume) and absolute returns grow in equal steps.
  const rising = [100, 100, 101, 103.02, 106.1106].map((x, i) => flat(x, 2 ** i - 1))
  near(last('volume-volatility', rising, 3), [1])
  near(last('volume-lead-lag', rising, 3), [1, 1])
  near(last('unchanged', rising, 4), [100 / 26, 25])
  near(last('volatility-share', rising, 4), [(100 * 13) / 14, (100 * 22) / 26])
  near(last('effort-result', [flat(10), flat(11), flat(13), flat(10, 30)], 2), [3, 2])
  near(last('distribution-count', tape, 2), [1, 1])
  const swings = [flat(10), flat(11), flat(12, 10), flat(11.5, 20), flat(13, 40)]
  near(last('breakout-share', swings, 2), [(100 * 40) / 60, 0])
  near(last('pullback', swings, 2), [0.5])
  near(last('follow-through', swings, 2), [(1e4 * ((-0.5 * 10) / 12 - (1.5 * 20) / 11.5)) / 30])
  const nested = [flat(10), candle(10, 12, 8, 10, 20), flat(10, 60)]
  near(last('inside-outside', nested, 2), [75, 25])
  near(last('volume-acceleration', volumes(1, 2, 4, 7)), [1])
  near(last('volume-variance-ratio', volumes(0, 1, 0, 1, 0, 1, 0, 1, 0, 1), 5), [0.2])
})

function market(i) {
  const close = 200 + 10 * Math.sin(i / 11) + 2 * Math.cos(i * 2.71)
  const open = close + Math.sin(i * 1.37)
  const volume = 20 + ((i * 7) % 17) + (i % 19 === 0 ? 50 : 0)
  return Object.freeze({
    time: i * 60,
    open,
    close,
    high: Math.max(open, close) + 0.25 + (i % 3) / 10,
    low: Math.min(open, close) - 0.35,
    volume,
  })
}

test('every study produces a complete finite reading and developing previews never commit', () => {
  const rows = Array.from({ length: 320 }, (_, i) => market(i))
  assert.equal(new Set(studies.map((s) => s.id)).size, studies.length)
  assert.equal(new Set(studies.map((s) => s.name)).size, studies.length)
  for (const study of studies) {
    const live = runner(study),
      clean = runner(study)
    let available = false
    for (const b of rows) {
      const expected = clean(b)
      live({ ...b, volume: 0, close: b.high }, false)
      live({ ...b, volume: 1e5, close: b.low }, false)
      assert.deepEqual(live(b, false), expected, study.id)
      assert.deepEqual(live(b), expected, study.id)
      if (expected.every(Number.isFinite)) available = true
      else assert.ok(expected.every(Number.isNaN), study.id)
    }
    assert.ok(available, study.id)
  }
})

test('flat prices, zero denominators and inactive windows never emit infinity or a spurious overlay', () => {
  for (const study of studies) {
    // Check calc before the runner sanitizes non-finite chart outputs.
    const step = runner({
      ...study,
      calc(t, n) {
        const result = study.calc(t, n)
        if (Array.isArray(result)) assert.ok(result.every(Number.isFinite), study.id)
        else assert.ok(Number.isNaN(result) || Number.isFinite(result), study.id)
        return result
      },
    })
    for (let i = 0; i < 300; i++) {
      const values = step({ ...flat(i < 100 ? 0 : 100, i < 150 ? 0 : 10), time: i * 60 })
      if (study.overlay) {
        for (const x of values) if (Number.isFinite(x)) near([x], [100])
      }
    }
  }
  near(last('volume-z', volumes(10, 10, 10), 2), [NaN])
  near(last('volume-ratio', volumes(0, 0, 0), 2), [NaN])
  near(last('volume-entropy', volumes(0, 0, 0), 2), [NaN])
  near(last('ease', [flat(101), flat(100, 0), ...tape], 2), [40000])
})

test('missing OHLCV bars leave gaps without poisoning subsequent state', () => {
  const valid = Array.from({ length: 320 }, (_, i) => market(i))
  for (const study of studies) {
    const step = runner(study)
    for (const b of valid) step(b)
    for (const bad of [{ ...market(320), volume: NaN }, flat(NaN, NaN)]) {
      assert.ok(step(bad).every(Number.isNaN), study.id)
    }
    let recovered = false
    for (let i = 322; i < 642; i++) {
      const values = step(market(i))
      if (i > 600 && values.every(Number.isFinite)) recovered = true
    }
    assert.ok(recovered, study.id)
  }
})
