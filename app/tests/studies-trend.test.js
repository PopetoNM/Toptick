import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/trend.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const bar = (close, i = 0) => ({
  time: 1600000000 + 60 * i,
  open: close,
  close,
  high: close + 1,
  low: close - 1,
  volume: 100,
})
const ramp = (n, start = 100, step = 1) => Array.from({ length: n }, (_, i) => start + i * step)

function replay(id, input, period) {
  const run = runner(byId.get(id), period)
  return input.map((x, i) => run(typeof x === 'number' ? bar(x, i) : x))
}
const scalar = (id, input, period) => replay(id, input, period).map(([v]) => v)

function near(x, y, tolerance = 1e-9) {
  assert.ok(Math.abs(x - y) <= tolerance, x + ' != ' + y)
}
function vector(values, expected) {
  assert.equal(values.length, expected.length)
  values.forEach((v, i) =>
    Number.isNaN(expected[i]) ? assert.ok(Number.isNaN(v)) : near(v, expected[i]),
  )
}

test('DMI seeds on actual moves, ADX on DX, ADXR on a complete rating interval', () => {
  const prices = [10, 12, 11, 14, 13, 16]
  const di = replay('dmi', prices, 2)
  assert.deepEqual(di.slice(0, 2), [
    [NaN, NaN],
    [NaN, NaN],
  ])
  // At bar 2 summed ranges are 3 + 2, positive moves 2 + 0, negative moves 0 + 1.
  vector(di[2], [40, 20])
  vector(di[3], [800 / 13, 100 / 13])
  const first = (100 / 3 + 700 / 9) / 2
  const next = (first + 300 / 13) / 2
  const last = (next + 2700 / 37) / 2
  vector(scalar('adx', prices, 2), [NaN, NaN, NaN, first, next, last])
  vector(scalar('adxr', prices, 2), [NaN, NaN, NaN, NaN, NaN, (first + last) / 2])
  // Equal outside extensions must not award either direction a movement.
  const tie = [bar(10), { ...bar(10), high: 13, low: 7 }, { ...bar(10), high: 14, low: 6 }]
  assert.deepEqual(replay('dmi', tie, 2).at(-1), [0, 0])
})

test('Vortex uses the previous opposite extreme, Aroon takes the newest tie and RWI scans spans', () => {
  const vi = replay('vortex', [10, 12, 11, 14], 2)
  vector(vi[2], [1, 3 / 5])
  vector(vi[3], [1, 2 / 3])
  const aroon = replay('aroon', [10, 12, 11, 12, 13], 3)
  assert.deepEqual(aroon[2], [NaN, NaN])
  vector(aroon[3], [100, 0])
  vector(aroon[4], [100, 100 / 3])
  // A three-bar rise has mean true range 2. The two-bar decline candidate wins.
  vector(replay('rwi', [10, 11, 12], 3)[2], [4 / (2 * Math.sqrt(3)), 1 / (2 * Math.sqrt(2))])
})

test('Parabolic SAR limits the stop by both prior lows and resets acceleration on reversal', () => {
  const path = [10, 11, 12, 13, 14, 8, 7, 6]
  const expected = [NaN, 9, 9, 9.16, 9.4504, 15, 15, 14.64]
  vector(scalar('psar', path), expected)
  vector(
    scalar(
      'psar',
      path.map((x) => 100 - x),
    ),
    expected.map((x) => 100 - x),
  )
})

test('Ichimoku cloud uses the 52-bar window ending exactly 26 bars earlier', () => {
  const prices = ramp(78)
  const result = replay('ichimoku', prices)
  assert.ok(result.slice(0, 77).every((row) => row.every(Number.isNaN)))
  vector(result[77], [173, 164.5, 142.75, 125.5])
  const shock = replay('ichimoku', [...prices.slice(0, -1), 500]).at(-1)
  assert.deepEqual(shock.slice(2), result[77].slice(2))
  assert.ok(shock[0] > result[77][0])
  assert.equal(scalar('sanyaku', prices).at(-1), 1)
  assert.equal(scalar('sanyaku', ramp(78, 200, -1)).at(-1), -1)
})

test('Williams Alligator plots lagged Wilder means and Gator uses their displayed gaps', () => {
  const prices = ramp(70).map((x, i) => x + (i % 7) ** 2)
  const jaws = replay('alligator', prices)
  const gaps = replay('gator', prices)
  function mean(n, at) {
    let v = prices.slice(0, n).reduce((a, b) => a + b, 0) / n
    for (let i = n; i <= at; i++) v = (v * (n - 1) + prices[i]) / n
    return v
  }
  assert.ok(jaws[19].every(Number.isNaN))
  for (let i = 20; i < prices.length; i++) {
    const a = mean(13, i - 8),
      b = mean(8, i - 5),
      c = mean(5, i - 3)
    vector(jaws[i], [a, b, c])
    vector(gaps[i], [Math.abs(a - b), -Math.abs(b - c)])
  }
})

test('Chandelier uses gap-aware Wilder ATR, Kroll filters both levels across nine bars', () => {
  const stops = replay('chandelier', [10, 11, 12, 20], 3)
  vector(stops[2], [7, 15])
  vector(stops[3], [8, 23])
  const kroll = replay('chande-kroll', ramp(11), 2)
  assert.ok(kroll[8].every(Number.isNaN))
  vector(kroll[9], [108, 101])
  vector(kroll[10], [109, 102])
})

test('ATR stop holds on a pullback and resets from the close through the old trail', () => {
  const prices = [100, 101, 103, 101, 94]
  const expected = [NaN, 95, 95.5, 95.5, 110.125]
  vector(scalar('atr-stop', prices, 2), expected)
  vector(
    scalar(
      'atr-stop',
      prices.map((x) => 200 - x),
      2,
    ),
    expected.map((x) => 200 - x),
  )
  vector(scalar('nrtr', [100, 103, 101, 100, 98, 101]), [98, 100.94, 100.94, 102, 99.96, 98.98])
})

test('OTT lags only the tracker by two bars and uses a nine-move adaptive seed', () => {
  const result = replay('ott', ramp(14), 2)
  assert.ok(result[10].every(Number.isNaN))
  vector(result[11], [110 + 5 / 9, 109 * 0.986 * 1.007])
  near(result[12][1], (109 + 2 / 3) * 0.986 * 1.007)
  const flat = replay('ott', Array(15).fill(100)).at(-1)
  vector(flat, [100, 99.2902])
})

test('HalfTrend joins reversal legs and fractal stops wait for two complete right-hand bars', () => {
  const path = [10, 12, 14, 16, 13, 10, 9, 8, 7, 10, 12, 14, 15, 16]
  const expected = [NaN, 9, 11, 13, 13, 13, 11, 10, 9, 9, 9, 11, 13, 14]
  vector(scalar('halftrend', path, 2), expected)
  vector(
    scalar(
      'halftrend',
      path.map((x) => 50 - x),
      2,
    ),
    expected.map((x) => 50 - x),
  )
  vector(scalar('fractal-stop', [10, 12, 16, 14, 13, 18]), [NaN, NaN, NaN, NaN, 17, NaN])
})

test('trend quality resets at the EMA cross and continuation penalizes the opposing streak', () => {
  // At bar 2 trend = 0.2 and mean error = (0 + 0 + 0.8)/3.
  vector(scalar('q-indicator', [100, 101, 102, 103, 50], 3), [NaN, NaN, 0.375, 0.375, 0])
  const tcf = replay('tcf', [10, 11, 13, 12], 2)
  vector(tcf[2], [3, -4])
  vector(tcf[3], [1, -2])
  near(scalar('vhf', [10, 13, 11, 14], 4).at(-1), 4 / 8)
  near(scalar('pfe', [12, 11, 10, 9], 3).at(-1), -100)
  near(scalar('ttf', [10, 11, 12, 13], 2).at(-1), (200 * (5 - 1)) / (5 + 1))
})

test('Turtle units add once per close and use the locked volatility at entry', () => {
  const rows = [...ramp(24, 100, 2), 139]
  vector(scalar('turtle', rows).slice(19), [NaN, 1, 2, 3, 4, 0])
  vector(
    scalar(
      'turtle',
      rows.map((x) => 300 - x),
    ).slice(19),
    [NaN, -1, -2, -3, -4, 0],
  )
})

test('countdown starts at nine, pauses on a nonqualifying bar and resets after thirteen', () => {
  const prices = ramp(27)
  prices[13] = 111.25
  const counts = scalar('countdown', prices)
  vector(counts.slice(11), [NaN, 1, 1, ...ramp(12, 2), 0])
})

test('a flat positive tape never manufactures zero-price stops or invalid numbers', () => {
  const flat = Array.from({ length: 320 }, (_, i) => ({ ...bar(100, i), high: 100, low: 100 }))
  for (const study of studies) {
    const rows = replay(study.id, flat)
    for (const row of rows) {
      assert.ok(row.every(Number.isFinite) || row.every(Number.isNaN), study.id)
      if (study.overlay)
        assert.ok(
          row.every((x) => Number.isNaN(x) || (x >= 98 && x <= 102)),
          study.id,
        )
    }
    const last = rows.at(-1)
    if (['count-back', 'fractal-stop'].includes(study.id)) assert.ok(last.every(Number.isNaN))
    else assert.ok(last.every(Number.isFinite), study.id)
    if (['dmi', 'adx', 'adxr', 'vortex', 'tdfi', 'vhf', 'q-indicator'].includes(study.id)) {
      assert.ok(
        last.every((v) => v === 0),
        study.id,
      )
    }
  }
})

const sample = ramp(1100).map((_, i) => {
  const close = 2000 + Math.sin(i / 9) * 33 + Math.cos(i * 3.17) * 4 + Math.sin(i / 49) * 80
  const open = close + Math.cos(i / 5)
  return Object.freeze({
    ...bar(close, i),
    open,
    high: Math.max(open, close) + 1.2,
    low: Math.min(open, close) - 1.4,
  })
})

test('every study survives changing previews, missing input and a wrap of the history buffer', () => {
  assert.equal(byId.size, studies.length)
  assert.equal(new Set(studies.map((s) => s.name)).size, studies.length)
  for (const study of studies) {
    const live = runner(study)
    const clean = runner(study)
    let recovered = false
    for (let i = 0; i < sample.length; i++) {
      const current = i === 330 ? bar(NaN, i) : sample[i]
      const expected = clean(current)
      if (i < 30 || i % 11 === 0 || i >= 1020) {
        live(bar(5000, i), false)
        live(bar(500, i), false)
        assert.deepEqual(live(current, false), expected, study.id)
      }
      assert.deepEqual(live(current), expected, study.id)
      if (i === 330) assert.ok(expected.every(Number.isNaN), study.id)
      if (i > 1000 && expected.every(Number.isFinite)) recovered = true
    }
    assert.ok(recovered, study.name)
  }
})

test('minimum and maximum lengths warm up with bounded history and complete outputs', () => {
  for (const study of studies.filter((s) => s.period)) {
    for (const period of [study.min ?? 2, study.max ?? 250]) {
      const run = runner(study, period)
      let ready = false
      for (const row of sample) {
        const value = run(row)
        if (value.every(Number.isFinite)) ready = true
        else assert.ok(value.every(Number.isNaN), study.name)
      }
      assert.ok(ready, study.name + ' ' + period)
    }
  }
})

test('decimal summation cannot start a trend on a constant quote', () => {
  for (const price of [0.1, 123.45, 23781.1]) {
    const rows = Array.from({ length: 300 }, (_, i) => ({
      ...bar(price, i),
      high: price,
      low: price,
    }))
    for (const id of ['ttm-trend', 'band-walk', 'cross-age']) {
      assert.equal(scalar(id, rows).at(-1), 0, id)
    }
    for (const id of ['tii', 'above-average']) assert.equal(scalar(id, rows).at(-1), 50, id)
    assert.equal(scalar('template', rows).at(-1), 1)
  }
  const didi = replay('didi', Array(20).fill(0))
  assert.ok(didi.slice(0, 19).every((r) => r.every(Number.isNaN)))
  assert.deepEqual(didi[19], [0, 0])
})

test('the earliest possible double repenetration follows eight displaced comparisons', () => {
  const prices = [...ramp(13), 90, 120, 90]
  const result = scalar('double-repo', prices)
  assert.ok(result.slice(0, 15).every(Number.isNaN))
  assert.equal(result[15], -1)
  assert.equal(
    scalar(
      'double-repo',
      prices.map((x) => 200 - x),
    ).at(-1),
    1,
  )
})

test('a swing skips inside bars and a missing first quote cannot lock its reference', () => {
  const prices = [NaN, 10, 12, { ...bar(12), high: 12.5, low: 11.5 }, 14, 12, 10]
  vector(scalar('gann-swing', prices), [NaN, NaN, 0, 0, 1, 1, -1])
})
