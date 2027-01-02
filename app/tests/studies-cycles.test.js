import test from 'node:test'
import assert from 'node:assert/strict'
import cycles from '../src/studies/cycles.js'
import { runner } from '../src/studies/stream.js'

const lookup = new Map(cycles.map((s) => [s.id, s]))
const tau = 2 * Math.PI
const bar = (x, i) => ({ time: i * 60, open: x, high: x + 1, low: x - 1, close: x, volume: i + 1 })
function run(id, prices, n) {
  const step = runner(lookup.get(id), n)
  return prices.map((x, i) => step(bar(x, i)))
}
const near = (x, y, tol = 1e-8) =>
  assert.ok(Math.abs(x - y) <= tol, `${x} differs from ${y} by more than ${tol}`)
const signal = (i) =>
  21000.125 + 0.07 * i + 3 * Math.sin(i / 2.7) + 5 * Math.cos(i / 8.1) + (i % 17 === 0 ? -1.5 : 0)
const series = (size, fn = signal) => Array.from({ length: size }, (_, i) => fn(i))

test('constant prehistory rejects DC even at a non-binary decimal price', () => {
  assert.equal(lookup.size, cycles.length)
  for (const s of cycles) {
    const row = run(
      s.id,
      series(350, () => 21100.1),
    ).at(-1)
    assert.ok(row.every(Number.isFinite), s.id)
    if (s.overlay) {
      near(row[0], 21100.1)
    } else if (
      [
        'high-pass',
        'band-pass',
        'roofing',
        'fisher',
        'reflex',
        'trendflex',
        'cyber-cycle',
        'ricker',
        'fourier-period',
        'spectral-flux',
        'teager',
        'desa',
        'yin',
      ].includes(s.id)
    ) {
      for (const value of row) near(value, 0)
    }
  }
})

test('all studies commit once despite previews, including changes to the first bar and wrapping history', () => {
  for (const study of cycles) {
    const control = runner(study)
    const preview = runner(study)
    let result
    for (let i = 0; i < 1050; i++) {
      const candle = bar(signal(i), i)
      result = control(candle)
      if (i < 65 || i % 31 === 0 || i >= 1023) {
        preview(bar(signal(i) + 55, i), false)
        preview(bar(signal(i) - 100, i), false)
        assert.deepEqual(preview(candle, false), result, study.id)
      }
      assert.deepEqual(preview(candle), result, study.id)
    }
    assert.ok(result.every(Number.isFinite), study.id)
  }
})

test('period endpoints remain stable through a price shock and recovery', () => {
  for (const study of cycles) {
    for (const n of study.period ? [study.min ?? 2, study.max ?? 250] : [undefined]) {
      const step = runner(study, n)
      let result
      for (let i = 0; i < 1100; i++) {
        result = step(bar(signal(i) + (i === 650 ? 500 : 0), i))
        if (i > 620)
          assert.ok(
            result.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6),
            study.id + ' ' + n,
          )
      }
    }
  }
})

test('Super Smoother and roofing match explicit two-pole difference equations', () => {
  const prices = series(140)
  const r = Math.exp((-Math.SQRT2 * Math.PI) / 10)
  const c2 = 2 * r * Math.cos((Math.SQRT2 * Math.PI) / 10)
  const c3 = -(r * r)
  const c1 = 1 - c2 - c3
  const filter = (input) => {
    const out = []
    input.forEach((x, i) => {
      out.push(
        (c1 * (x + (input[i - 1] ?? x))) / 2 +
          c2 * (out[i - 1] ?? input[0]) +
          c3 * (out[i - 2] ?? input[0]),
      )
    })
    return out
  }
  const theta = (Math.SQRT2 * Math.PI) / 48
  const alpha = (Math.cos(theta) + Math.sin(theta) - 1) / Math.cos(theta)
  const hp = []
  prices.forEach((x, i) => {
    const dx = x - 2 * (prices[i - 1] ?? prices[0]) + (prices[i - 2] ?? prices[0])
    hp.push(
      (1 - alpha / 2) ** 2 * dx +
        2 * (1 - alpha) * (hp[i - 1] ?? 0) -
        (1 - alpha) ** 2 * (hp[i - 2] ?? 0),
    )
  })
  for (const [id, reference] of [
    ['super-smoother', filter(prices)],
    ['high-pass', hp],
    ['roofing', filter(hp)],
  ]) {
    run(id, prices).forEach(([x], i) => near(x, reference[i]))
  }
})

test('resonator, notch, Butterworth, Bessel and Gaussian meet their stated gain at cutoff', () => {
  const prices = series(1200, (i) => 100 + 3 * Math.sin((tau * i) / 20))
  for (const [id, gain] of [
    ['band-pass', 1],
    ['notch', 0],
    ['butterworth', Math.SQRT1_2],
    ['bessel', Math.SQRT1_2],
    ['gaussian', Math.SQRT1_2],
  ]) {
    const tail = run(id, prices, 20).slice(-200)
    const base = lookup.get(id).overlay ? 100 : 0
    const amplitude = Math.sqrt((2 * tail.reduce((s, [x]) => s + (x - base) ** 2, 0)) / tail.length)
    near(amplitude, 3 * gain)
  }
})

test('Laguerre ladder, center of gravity and Fisher match hand calculations', () => {
  // The four gamma=0.5 stages after the step are 101, 99.5, 100.25, 99.875.
  near(run('laguerre', [100, 102]).at(-1)[0], 100.0625)
  near(run('laguerre-rsi', [100, 102]).at(-1)[0], 5 / 7)
  const cg = run('center-of-gravity', [1, 2, 3, 4], 3)
  assert.ok(cg[2].every(Number.isNaN))
  near(cg[3][0], 2 - 16 / 9)
  near(cg[3][1], 2 - 10 / 6)
  const f = run('fisher', [1, 2, 3, 2], 3)
  assert.ok(f[1].every(Number.isNaN))
  const first = Math.log(1.33 / 0.67) / 2
  near(f[2][0], first)
  near(f[3][0], Math.atanh(0.67 * 0.33 - 0.33) + first / 2)
  near(f[3][1], first)
})

test('inverse Fisher uses Wilder seeding and most-recent-heavy nine point WMA', () => {
  const prices = series(150)
  const output = run('inverse-fisher-rsi', prices, 5)
  const values = []
  let up = 0,
    down = 0
  for (let i = 1; i < prices.length; i++) {
    const d = prices[i] - prices[i - 1]
    up = (i <= 5 ? up : 0.8 * up) + Math.max(d, 0) / 5
    down = (i <= 5 ? down : 0.8 * down) + Math.max(-d, 0) / 5
    if (i >= 5) values.push((10 * up) / (up + down) - 5)
    if (values.length < 9) assert.ok(Number.isNaN(output[i][0]))
    else
      near(output[i][0], Math.tanh(values.slice(-9).reduce((s, x, k) => s + (k + 1) * x, 0) / 45))
  }
})

test('distance coefficients match direct squared distances for overlapping windows', () => {
  const prices = series(120)
  const n = 13
  const smoothed = prices.map(
    (x, i) => (x + 2 * prices[i - 1] + 2 * prices[i - 2] + prices[i - 3]) / 6,
  )
  const output = run('distance-coefficient', prices, n)
  assert.ok(Number.isNaN(output[2 * n + 1][0]))
  for (let i = 2 * n + 2; i < prices.length; i++) {
    let total = 0,
      num = 0
    for (let j = i; j > i - n; j--) {
      let w = 0
      for (let k = 1; k <= n; k++) w += (smoothed[j] - smoothed[j - k]) ** 2
      num += w * smoothed[j]
      total += w
    }
    near(output[i][0], num / total)
  }
})

test('Reflex and Trendflex agree with direct chord and horizontal residuals', () => {
  const prices = series(160)
  const low = run('super-smoother', prices, 10).map(([v]) => v)
  for (const id of ['reflex', 'trendflex']) {
    const out = run(id, prices, 20)
    let ms = 0
    for (let i = 20; i < prices.length; i++) {
      const slope = id === 'reflex' ? (low[i - 20] - low[i]) / 20 : 0
      let gap = 0
      for (let k = 1; k <= 20; k++) gap += low[i] + k * slope - low[i - k]
      gap /= 20
      ms = 0.96 * ms + 0.04 * gap * gap
      near(out[i][0], gap / Math.sqrt(ms))
    }
  }
})

test('Hilbert cycle, phase, sine, trendline, energy and period estimates track known oscillations', () => {
  for (const n of [10, 20, 30, 40]) {
    const prices = series(n * 35 + 1, (i) => 1000 + 5 * Math.sin((tau * i) / n))
    const last = (id) => run(id, prices).at(-1)
    near(last('ht-period')[0], n, 0.12)
    near(last('phase-accumulation')[0], n, 0.08)
    near(last('ht-trendline')[0], 1000)
    near(last('ht-phase')[0], 0, 1.4)
    near(last('ht-mode')[0], 0)
    near(last('ht-sine')[0], 0, 0.025)
    near(last('ht-sine')[1], Math.SQRT1_2, 0.025)
    near(last('ht-envelope')[0], Math.hypot(...last('ht-phasor')))
    near(last('desa')[0], n, 1e-5)
    near(last('yin')[0], n, 0.05)
    const pair = run('correlation-cycle', prices, n).at(-1)
    near(pair[0], 0)
    near(pair[1], 1)
  }
  for (const sign of [-1, 1]) {
    const prices = series(300, (i) => 1000 + sign * i)
    near(run('correlation-state', prices).at(-1)[0], sign)
    near(run('ht-mode', prices).at(-1)[0], 1)
  }
})

test('MAMA uses the phase-dependent gain and FAMA follows at half the same gain', () => {
  const prices = series(280)
  const components = run('ht-phasor', prices)
  const pair = run('mama', prices)
  const phase = components.map(([i, q]) => (Math.atan(q / i) * 180) / Math.PI)
  for (let k = 33; k < prices.length; k++) {
    const a = Math.max(0.05, 0.5 / Math.max(1, phase[k - 1] - phase[k]))
    const [m, f] = pair[k - 1]
    near(pair[k][0], m + a * (prices[k] - m))
    near(pair[k][1], f + 0.5 * a * (pair[k][0] - f))
  }
})

test('Goertzel measures peak amplitude and THD-R combines the harmonic RMS', () => {
  const prices = series(
    180,
    (i) => 500 + 4 * Math.sin((tau * i) / 20) + 3 * Math.cos((2 * tau * i) / 20),
  )
  const amplitudes = run('goertzel', prices)
  const thd = run('thd', prices)
  assert.ok(Number.isNaN(amplitudes[58][0]))
  for (let i = 59; i < prices.length; i++) {
    near(amplitudes[i][0], 4)
    near(thd[i][0], 60)
  }
})

// A deliberately direct reference for checking the sliding recurrence,
// including odd frames where the highest bin has a negative-frequency partner.
function directSpectrum(prices, i, n) {
  const power = [0]
  for (let k = 1; k <= n / 2; k++) {
    let real = 0,
      imaginary = 0
    for (let j = 0; j < n; j++) {
      const delta = prices[i - j] - prices[i - j - 1]
      real += delta * Math.cos((tau * k * j) / n)
      imaginary += delta * Math.sin((tau * k * j) / n)
    }
    power.push((real ** 2 + imaginary ** 2) * (k * 2 === n ? 1 : 2))
  }
  const total = power.reduce((a, b) => a + b)
  return power.map((x) => x / total)
}

test('streaming power, centroid, rolloff and flux match a direct Fourier transform between and at resets', () => {
  const prices = series(345)
  for (const n of [27, 32, 65]) {
    const period = run('fourier-period', prices, n)
    const centroid = run('spectral-centroid', prices, n)
    const crest = run('spectral-crest', prices, n)
    const rolloff = run('spectral-rolloff', prices, n)
    const flux = run('spectral-flux', prices, n)
    assert.ok(centroid[n - 1].every(Number.isNaN))
    assert.ok(Number.isNaN(flux[n][0]))
    let prev
    for (let i = n; i < prices.length; i++) {
      const spectrum = directSpectrum(prices, i, n)
      const peak = Math.max(...spectrum)
      const mean = spectrum.reduce((sum, p, k) => sum + (k * p) / n, 0)
      const variance = spectrum.reduce((sum, p, k) => sum + p * (k / n - mean) ** 2, 0)
      let total = 0
      const high = spectrum.findIndex((p) => (total += p) >= 0.85)
      near(centroid[i][0], mean)
      near(centroid[i][1], Math.sqrt(variance))
      near(period[i][0], n / spectrum.indexOf(peak))
      near(crest[i][0], peak * (spectrum.length - 1))
      near(rolloff[i][0], high / n)
      if (prev) {
        const difference = spectrum.reduce(
          (sum, p, k) => sum + (Math.sqrt(p) - Math.sqrt(prev[k])) ** 2,
          0,
        )
        near(flux[i][0], Math.sqrt(difference))
      }
      prev = spectrum
    }
  }
})

test('causal wavelet, sinc and derivative centers retain their stated delays', () => {
  const ramp = series(70, (i) => 100 + 3 * i)
  const haar = run('haar', ramp, 4)
  assert.ok(haar[30].every(Number.isNaN))
  assert.deepEqual(haar[31], [6, 12, 24])
  const lanczos = run('lanczos', ramp, 8)
  assert.ok(Number.isNaN(lanczos[15][0]))
  near(lanczos[16][0], ramp[8])
  near(run('differentiator', ramp)[6][0], 3)
  near(run('ricker', ramp, 4)[24][0], 0)
  const impulse = series(100, (i) => (i === 50 ? 101 : 100))
  const response = run('ricker', impulse, 4).map(([v]) => v)
  assert.equal(response.indexOf(Math.max(...response.filter(Number.isFinite))), 62)
  near(
    response.slice(24).reduce((s, x) => s + x, 0),
    0,
  )
  near(
    response.slice(24).reduce((s, x) => s + x * x, 0),
    1,
  )
})

test('comb rejects repetitions of the selected lag including nonsinusoidal harmonics', () => {
  const prices = series(150, (i) => [500, 507, 509, 515, 514, 500, 500][i % 7])
  const result = run('comb', prices, 7)
  assert.ok(result.slice(0, 7).every(([v]) => Number.isNaN(v)))
  assert.ok(result.slice(7).every(([v]) => v === 0))
})

test('a missing close stays blank and recursive state recovers after the gap', () => {
  for (const study of cycles) {
    const step = runner(study)
    let result
    for (let i = 0; i < 600; i++) {
      const gap = i === 0 || i === 225
      result = step(bar(gap ? NaN : signal(i), i))
      if (gap) assert.ok(result.every(Number.isNaN), study.id)
      if (i >= 500) assert.ok(result.every(Number.isFinite), study.id + ' ' + i)
    }
    assert.ok(result.every(Number.isFinite), study.id)
  }
})

test('normalizing long-decayed filter tails does not manufacture a cycle on flat data', () => {
  const prices = series(3500, (i) => (i < 250 ? 17500.245 + 15 * Math.cos(i * 0.234) : 21100.1))
  for (const id of [
    'yin',
    'desa',
    'even-better-sine',
    'mesa-rsi',
    'mesa-stochastic',
    'reflex',
    'trendflex',
  ]) {
    near(run(id, prices).at(-1)[0], id.startsWith('mesa-') ? 0.5 : 0)
  }
})

test('autocorrelation reversals match direct Pearson sign crossings over each lag', () => {
  const prices = series(300)
  const roof = run('roofing', prices).map(([v]) => v)
  const output = run('autocorrelation-reversals', prices, 24)
  function centered(i) {
    const mean = (roof[i] + roof[i - 1] + roof[i - 2]) / 3
    return [roof[i] - mean, roof[i - 1] - mean, roof[i - 2] - mean]
  }
  function correlation(i, lag) {
    const x = centered(i),
      y = centered(i - lag)
    return x.reduce((s, v, j) => s + v * y[j], 0) / (Math.hypot(...x) * Math.hypot(...y))
  }
  assert.ok(Number.isNaN(output[26][0]))
  for (let i = 27; i < prices.length; i++) {
    let count = 0
    for (let k = 3; k <= 24; k++) if (correlation(i, k) * correlation(i - 1, k) < 0) count++
    near(output[i][0], (100 * count) / 22)
  }
})

test('Ultimate Smoother and bands agree with explicit numerator and trailing error', () => {
  const prices = series(155)
  const out = run('ultimate-bands', prices, 20)
  const angle = (Math.SQRT2 * Math.PI) / 20
  const b = 2 * Math.exp(-angle) * Math.cos(angle),
    c = -Math.exp(-2 * angle)
  const a = (1 + b - c) / 4
  const trend = []
  for (let i = 0; i < prices.length; i++) {
    const x1 = prices[i - 1] ?? prices[0],
      x2 = prices[i - 2] ?? prices[0]
    trend.push(
      (1 - a) * prices[i] +
        (2 * a - b) * x1 -
        (a + c) * x2 +
        b * (trend[i - 1] ?? prices[0]) +
        c * (trend[i - 2] ?? prices[0]),
    )
    if (i < 19) assert.ok(out[i].every(Number.isNaN))
    else {
      let power = 0
      for (let j = i - 19; j <= i; j++) power += (prices[j] - trend[j]) ** 2
      const w = 2 * Math.sqrt(power / 20)
      near(out[i][0], trend[i])
      near(out[i][1], trend[i] + w)
      near(out[i][2], trend[i] - w)
    }
  }
})

test('Voss predictor subtracts the nine past predictions in reverse triangular order', () => {
  const values = run('voss', series(270))
  for (let i = 18; i < values.length; i++) {
    const delayed = values.slice(i - 9, i).reduce((s, [, y], k) => s + ((k + 1) * y) / 9, 0)
    near(values[i][1], 6 * values[i][0] - delayed)
  }
})

test('YIN matches independently recomputed lag distances across frame boundaries', () => {
  const n = 32
  const prices = series(400, (i) => signal(i) + 7 * Math.cos((tau * i) / (i < 218 ? 24 : 14)))
  const out = run('yin', prices, n)
  assert.ok(Number.isNaN(out[2 * n - 2][0]))
  for (let i = 2 * n - 1; i < prices.length; i++) {
    const ratios = [1]
    let cumulative = 0
    for (let k = 1; k <= n; k++) {
      let total = 0
      for (let j = 0; j < n; j++) total += (prices[i - j] - prices[i - j - k]) ** 2
      cumulative += total
      ratios.push((total * k) / cumulative)
    }
    const lags = series(n - 1, (j) => j + 2)
    const minimum = lags.find((k) => ratios[k] < 0.1 && (k === n || ratios[k] <= ratios[k + 1]))
    const best = minimum ?? lags.reduce((a, b) => (ratios[b] < ratios[a] ? b : a))
    let estimate = best
    if (ratios[best] >= 1) estimate = 0
    else if (best > 2 && best < n) {
      const left = ratios[best - 1] - ratios[best],
        right = ratios[best + 1] - ratios[best]
      estimate += (left - right) / (2 * (left + right))
    }
    near(out[i][0], estimate)
  }
})
