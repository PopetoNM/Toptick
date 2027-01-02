// Recursive sections keep one immutable delay line apiece. Seed a constant
// prehistory at the first valid price, so a chart starting far from zero
// doesn't ring. Feedback is expressed relative to that price for DC accuracy.
const { PI, sin, cos, sqrt, abs, atan2, hypot, exp, tan, tanh } = Math
const tau = 2 * PI
const finite = Number.isFinite
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const degrees = (angle) => (angle * 180) / PI
const wrap = (angle) => ((angle % tau) + tau) % tau
const mid = (t, k = 0) => (t.b(k).high + t.b(k).low) / 2
const change = (t, k = 1) => t.b().close - t.b(k).close

// For unit DC gain, b2 is implied by b0 + b1 + b2 + a1 + a2 = 1.
// With zero DC gain the same centered form cancels a constant input exactly.
function section(t, key, x, dc, b0, b1, a1, a2) {
  if (!finite(x)) {
    t.put(key, null)
    return NaN
  }
  const [x1, x2, y1, y2] = t.prev(key, null) ?? [x, x, dc * x, dc * x]
  const base = dc * x2
  const y = base + b0 * (x - x2) + b1 * (x1 - x2) + a1 * (y1 - base) + a2 * (y2 - base)
  t.put(key, [x, x1, y, y1])
  return y
}

function follow(t, key, x, gain) {
  const prior = t.prev(key)
  return t.put(key, finite(prior) ? x + (1 - gain) * (prior - x) : x)
}

// Avoid amplifying a decayed resonator tail below price precision when a
// downstream oscillator normalizes by its own range or energy.
function residual(t, x) {
  return abs(x) <= 32 * Number.EPSILON * Math.max(1, abs(t.b().close)) ? 0 : x
}

function smooth(t, x, n, key = 'ss') {
  const angle = (Math.SQRT2 * PI) / n
  const r = exp(-angle)
  const a = 2 * r * cos(angle)
  const b = (1 - a + r * r) / 2
  return section(t, key, x, 1, b, b, a, -r * r)
}

function ultimate(t, x, n, key = 'us') {
  const angle = (Math.SQRT2 * PI) / n
  const r = exp(-angle)
  const a = 2 * r * cos(angle)
  const c = (1 + a + r * r) / 4
  return section(t, key, x, 1, 1 - c, 2 * c - a, a, -r * r)
}

// Bilinear transform of b/(s²+a*s+b), prewarped at the selected frequency.
function analogLowpass(t, n, a, b) {
  const w = tan(PI / n)
  const d = 1 + a * w + b * w * w
  const c = (b * w * w) / d
  return section(
    t,
    'iir',
    t.b().close,
    1,
    c,
    2 * c,
    (2 * (1 - b * w * w)) / d,
    -(1 - a * w + b * w * w) / d,
  )
}

function highpass(t, x, n, key = 'hp') {
  const theta = (Math.SQRT2 * PI) / n
  const r = cos(theta) / (1 + sin(theta))
  const b = ((1 + r) / 2) ** 2
  return section(t, key, x, 0, b, -2 * b, 2 * r, -r * r)
}

function onePole(t, x, n) {
  const theta = tau / n
  const r = cos(theta) / (1 + sin(theta))
  return section(t, 'hp1', x, 0, (1 + r) / 2, -(1 + r) / 2, r, 0)
}

function roof(t, slow = 48, fast = 10) {
  return residual(t, smooth(t, highpass(t, t.b().close, slow), fast))
}

function band(t, x, n, width = 0.1) {
  const theta = tau / n
  const r = cos(2 * width * theta) / (1 + sin(2 * width * theta))
  return section(t, 'bp', x, 0, (1 - r) / 2, 0, (1 + r) * cos(theta), -r)
}

function normalizePeak(t, x, decay = 0.991) {
  const peak = t.put('peak', finite(x) ? Math.max(abs(x), decay * t.prev('peak', 0)) : 0)
  return !finite(x) ? NaN : peak ? x / peak : 0
}

function laguerre(t) {
  const x = t.b().close
  const old = t.prev('ladder', null) ?? [x, x, x, x]
  const next = [(x + old[0]) / 2]
  for (let i = 1; i < 4; i++) next.push(old[i - 1] + 0.5 * (old[i] - next[i - 1]))
  t.put('ladder', finite(x) ? next : null)
  return next
}

function prefilter(t, k = 0) {
  return (mid(t, k) + 2 * mid(t, k + 1) + 2 * mid(t, k + 2) + mid(t, k + 3)) / 6
}

function cycle(t, alpha, key = 'cycle') {
  const r = 1 - alpha
  const b = (1 - alpha / 2) ** 2
  return section(t, key, prefilter(t), 0, b, -2 * b, 2 * r, -r * r)
}

function gravity(t, n) {
  let total = 0,
    moment = 0
  for (let j = 0; j < n; j++) {
    const x = mid(t, j)
    total += x
    moment += (j + 1) * x
  }
  return total === 0 ? 0 : (n + 1) / 2 - moment / total
}

function trigger(t, y) {
  const old = t.prev('signal')
  t.put('signal', y)
  return finite(old) && finite(y) ? [y, old] : NaN
}

// Each candidate has its own distance to the n prices preceding it. A moving
// pair of centered moments gives all n distances in linear time.
function distanceFilter(t, n) {
  if (t.i < 2 * n + 2) return NaN
  const center = prefilter(t)
  let sum = 0,
    squares = 0,
    num = 0,
    den = 0
  for (let k = 1; k <= n; k++) {
    const p = prefilter(t, k) - center
    sum += p
    squares += p * p
  }
  for (let k = 0; k < n; k++) {
    const x = prefilter(t, k) - center
    const weight = Math.max(0, n * x * x - 2 * x * sum + squares)
    num += weight * x
    den += weight
    if (k === n - 1) break
    const add = prefilter(t, k + n + 1) - center
    const drop = prefilter(t, k + 1) - center
    sum += add - drop
    squares += add * add - drop * drop
  }
  return den === 0 ? center : center + num / den
}

const filters = [
  {
    id: 'super-smoother',
    name: 'Ehlers Super Smoother',
    alias: 'SuperSmoother SSF',
    overlay: true,
    period: 10,
    min: 3,
    help: 'Two-pole low-pass filter on the close. Length sets the cutoff in bars. Faster fluctuations are attenuated.',
    calc(t, n) {
      return smooth(t, t.b().close, n)
    },
  },
  {
    id: 'ultimate-smoother',
    name: 'Ehlers Ultimate Smoother',
    overlay: true,
    period: 20,
    min: 3,
    help: 'Cancels a high-pass component of the close to reduce delay on slow moves. Can overshoot at sudden turns.',
    calc(t, n) {
      return ultimate(t, t.b().close, n)
    },
  },
  {
    id: 'butterworth',
    name: 'Butterworth Low Pass',
    alias: 'Butterworth filter',
    overlay: true,
    period: 16,
    min: 3,
    help: 'Two-pole Butterworth filter with a flat passband. A sine wave of the selected period retains about 71% of its amplitude.',
    calc(t, n) {
      return analogLowpass(t, n, Math.SQRT2, 1)
    },
  },
  {
    id: 'bessel',
    name: 'Bessel Low Pass',
    alias: 'Thomson filter',
    overlay: true,
    period: 16,
    min: 3,
    help: 'Two-pole Bessel filter designed for even delay at low frequencies. Length is the −3 dB period in bars.',
    calc(t, n) {
      const w2 = (sqrt(45) - 3) / 2
      return analogLowpass(t, n, 3 / sqrt(w2), 3 / w2)
    },
  },
  {
    id: 'chebyshev',
    name: 'Chebyshev Type I Low Pass',
    overlay: true,
    period: 16,
    min: 3,
    help: 'Two poles and 0.5 dB passband ripple give a sharper transition near the selected period. Constant prices have unity gain.',
    calc(t, n) {
      const s = Math.sinh(Math.asinh(1 / sqrt(10 ** 0.05 - 1)) / 2)
      return analogLowpass(t, n, Math.SQRT2 * s, s * s + 0.5)
    },
  },
  {
    id: 'gaussian',
    name: 'Ehlers Gaussian Filter',
    alias: 'Four-pole Gaussian low pass',
    period: 20,
    min: 3,
    overlay: true,
    help: 'Four cascaded low-pass poles with a combined −3 dB cutoff at the selected period. The smoother follows a price step without overshooting.',
    calc(t, n) {
      const beta = (1 - cos(tau / n)) / (2 ** 0.25 - 1)
      const alpha = sqrt(beta * beta + 2 * beta) - beta
      let value = t.b().close
      for (const key of ['first', 'second', 'third', 'fourth']) value = follow(t, key, value, alpha)
      return value
    },
  },
  {
    id: 'high-pass',
    name: 'Ehlers High Pass',
    alias: 'Two-pole high-pass filter',
    period: 48,
    min: 4,
    levels: [0],
    help: 'Removes slow price drift with two high-pass poles. The residual is in price units and a steady ramp fades toward zero.',
    calc(t, n) {
      return highpass(t, t.b().close, n)
    },
  },
  {
    id: 'decycler',
    name: 'Ehlers Decycler',
    period: 60,
    min: 4,
    overlay: true,
    help: 'Subtracts the two-pole high-pass residual from the close to follow the longer swing. Length controls the cycles removed.',
    calc(t, n) {
      return t.b().close - highpass(t, t.b().close, n)
    },
  },
  {
    id: 'decycler-oscillator',
    name: 'Ehlers Decycler Oscillator',
    alias: 'Decycler Osc',
    period: 60,
    min: 8,
    levels: [0],
    help: 'Passes the decycled price through a second high-pass filter at half the selected length. Shown as a percentage of the close, blank at zero.',
    calc(t, n) {
      const x = t.b().close
      const trend = x - highpass(t, x, n)
      const wave = highpass(t, trend, n / 2, 'short')
      return x === 0 ? NaN : (100 * wave) / abs(x)
    },
  },
  {
    id: 'roofing',
    name: 'Ehlers Roofing Filter',
    period: 48,
    min: 12,
    levels: [0],
    help: 'Two-pole high pass followed by a 10-bar Super Smoother. Length sets the slow edge of the cycle band.',
    calc(t, n) {
      return roof(t, n)
    },
  },
  {
    id: 'band-pass',
    name: 'Ehlers Band Pass',
    alias: 'Bandpass BPF',
    period: 20,
    min: 4,
    levels: [0],
    help: 'Resonant filter tuned to the selected cycle in bars. A fixed delta of 0.1 rejects slow drift and short noise.',
    calc(t, n) {
      return band(t, t.b().close, n)
    },
  },
  {
    id: 'notch',
    name: 'Notch Filter',
    alias: 'Band stop IIR',
    period: 20,
    min: 3,
    overlay: true,
    help: 'Removes a narrow oscillation of the selected period while preserving slower and faster moves. Quality factor is 4.',
    calc(t, n) {
      const w = tau / n
      const a = sin(w) / 8
      const b = 1 / (1 + a)
      return section(t, 'notch', t.b().close, 1, b, -2 * cos(w) * b, 2 * cos(w) * b, (a - 1) * b)
    },
  },
  {
    id: 'laguerre',
    name: 'Ehlers Laguerre Filter',
    alias: 'Laguerre time warp',
    overlay: true,
    help: 'Four Laguerre stages with gamma 0.5. Weights of 1, 2, 2 and 1 combine the delayed stages into a smooth price.',
    calc(t) {
      const [a, b, c, d] = laguerre(t)
      return (a + 2 * b + 2 * c + d) / 6
    },
  },
  {
    id: 'laguerre-rsi',
    name: 'Laguerre RSI',
    alias: 'LRSI LaRSI',
    levels: [0.2, 0.5, 0.8],
    help: 'Share of upward differences across four Laguerre stages with gamma 0.5. Ranges from 0 to 1 with 0.5 for a flat ladder.',
    calc(t) {
      const stages = laguerre(t)
      let up = 0,
        total = 0
      for (let j = 1; j < 4; j++) {
        const d = stages[j - 1] - stages[j]
        up += Math.max(d, 0)
        total += abs(d)
      }
      return total === 0 ? 0.5 : up / total
    },
  },
  {
    id: 'instantaneous-trend',
    name: 'Ehlers Instantaneous Trendline',
    alias: 'iTrend',
    period: 28,
    min: 3,
    overlay: true,
    lines: ['Trend', 'Trigger'],
    help: 'Two-pole trend of the high-low midpoint with alpha 2/(length + 1). The trigger extends the last two bars of trend movement.',
    calc(t, n) {
      const a = 2 / (n + 1)
      const y = section(
        t,
        'it',
        mid(t),
        1,
        a - (a * a) / 4,
        (a * a) / 2,
        2 * (1 - a),
        -((1 - a) ** 2),
      )
      const lag = t.lag('trigger', y, 2)
      return finite(lag) ? [y, 2 * y - lag] : NaN
    },
  },
  {
    id: 'cyber-cycle',
    name: 'Ehlers Cyber Cycle',
    period: 28,
    min: 3,
    lines: ['Cycle', 'Trigger'],
    levels: [0],
    help: 'Extracts the swing in a four-bar smoothed midpoint using alpha 2/(length + 1). The trigger is the prior cycle value.',
    calc(t, n) {
      return trigger(t, cycle(t, 2 / (n + 1)))
    },
  },
  {
    id: 'center-of-gravity',
    name: 'Ehlers Center of Gravity',
    alias: 'COG CG oscillator',
    period: 10,
    lines: ['CG', 'Trigger'],
    levels: [0],
    help: 'Measures how far the price-weighted center of the midpoint window has shifted toward the newest bar. Trigger lags one bar.',
    calc(t, n) {
      return trigger(t, gravity(t, n))
    },
  },
  {
    id: 'distance-coefficient',
    name: 'Ehlers Distance Coefficient Filter',
    alias: 'Nonlinear Ehlers filter',
    period: 15,
    max: 100,
    overlay: true,
    help: 'Weights each smoothed midpoint by its total squared distance from the preceding window. Unusual prices pull the line toward them.',
    calc: distanceFilter,
  },
  {
    id: 'leading',
    name: 'Ehlers Leading Indicator',
    alias: 'Lead indicator',
    overlay: true,
    lines: ['Lead', 'Reference'],
    help: 'Phase-advances the high-low midpoint with alpha 0.25, then smooths with a 5-bar EMA. Crosses are measured against a 3-bar EMA.',
    calc(t) {
      const x = mid(t)
      const y = section(t, 'lead', x, 1, 2, -1.75, 0.75, 0)
      return [t.ema('smooth', y, 5), t.ema('reference', x, 3)]
    },
  },
  {
    id: 'ultimate-channel',
    name: 'Ehlers Ultimate Channel',
    period: 20,
    min: 3,
    overlay: true,
    lines: ['Center', 'Upper', 'Lower'],
    help: 'Ultimate Smoother of closing price with bands one smoothed true range away. Both filters use the selected period.',
    calc(t, n) {
      const y = ultimate(t, t.b().close, n)
      const width = Math.max(0, ultimate(t, t.tr(), n, 'range'))
      return [y, y + width, y - width]
    },
  },
  {
    id: 'ultimate-bands',
    name: 'Ehlers Ultimate Bands',
    period: 20,
    min: 3,
    overlay: true,
    lines: ['Center', 'Upper', 'Lower'],
    help: 'Bands at two root-mean-square price deviations from the Ultimate Smoother. Each error uses the center known on that bar.',
    calc(t, n) {
      const y = ultimate(t, t.b().close, n)
      const width = 2 * sqrt(t.sma('variance', (t.b().close - y) ** 2, n))
      return finite(width) ? [y, y + width, y - width] : NaN
    },
  },
]

// Compare the recent smoothed path to the chord between its endpoints
// (Reflex) or a horizontal line at the latest value (Trendflex).
function flex(t, n, tilt) {
  const x = t.b().close
  const reference = t.put('reference', t.prev('reference', null) ?? (finite(x) ? x : null))
  const filtered = smooth(t, x - reference, n / 2)
  const oldest = t.lag('end', filtered, n)
  const mean = t.sma('mean', filtered, n)
  // The original sum ranges from 1 to n, excluding the current value.
  const gap = residual(
    t,
    filtered - mean + (oldest - filtered) * (tilt ? (n - 1) / (2 * n) : -1 / n),
  )
  const ms = t.put('ms', finite(gap) ? 0.96 * t.prev('ms', 0) + 0.04 * gap * gap : 0)
  return finite(gap) ? (ms ? gap / sqrt(ms) : 0) : NaN
}

function fisher(t, n) {
  const price = mid(t)
  const high = t.highest('ceiling', price, n)
  const low = t.lowest('floor', price, n)
  const x = high === low ? 0 : (2 * (price - low)) / (high - low) - 1
  const old = t.prev('fish', 0)
  const scaled = 0.33 * x + 0.67 * t.prev('scaled', 0)
  const bounded = abs(scaled) > 0.99 ? Math.sign(scaled) * 0.999 : scaled
  t.put('scaled', finite(bounded) ? bounded : 0)
  const out = Math.atanh(bounded) + 0.5 * old
  t.put('fish', finite(out) ? out : 0)
  return finite(out) ? [out, old] : NaN
}

function inverseFisher(t, n) {
  const diff = change(t)
  const gain = t.rma('gain', Math.max(0, diff), n)
  const loss = t.rma('loss', Math.max(0, -diff), n)
  const rsi = gain + loss === 0 ? 50 : (100 * gain) / (gain + loss)
  const centered = (rsi - 50) / 10
  const samples = [centered, ...t.prev('rsi', []).slice(0, 8)]
  t.put('rsi', samples)
  if (samples.length < 9) return NaN
  let weighted = 0
  for (let k = 0; k < 9; k++) weighted += (9 - k) * samples[k]
  return tanh(weighted / 45)
}

function voss(t, n) {
  const x = band(t, t.b().close, n, 0.125)
  const history = t.prev('prediction', [])
  let y = 6 * x
  for (let k = 0; k < history.length; k++) y -= ((9 - k) * history[k]) / 9
  t.put('prediction', finite(y) ? [y, ...history.slice(0, 8)] : [])
  return t.i >= 9 ? [x, y] : NaN
}

// Only the sign of each correlation is needed. The Pearson numerator
// for three samples can be evaluated from two differences per series.
function reversals(t, n) {
  const x = roof(t)
  const old = t.prev('roofed', [])
  const window = finite(x) ? [x, ...old.slice(0, n + 2)] : []
  t.put('roofed', window)
  const prev = t.prev('signs', null)
  const ready = window.length === n + 3
  const signs = ready ? new Int8Array(n + 1) : null
  let count = 0
  if (ready) {
    const a = window[0] - window[2]
    const b = window[1] - window[2]
    for (let k = 3; k <= n; k++) {
      const c = window[k] - window[k + 2]
      const d = window[k + 1] - window[k + 2]
      signs[k] = Math.sign(3 * (a * c + b * d) - (a + b) * (c + d))
      if (prev && signs[k] * prev[k] < 0) count++
    }
  }
  t.put('signs', signs)
  return ready && prev ? (100 * count) / (n - 2) : NaN
}

const oscillators = [
  {
    id: 'autocorrelation-reversals',
    name: 'Ehlers Autocorrelation Reversals',
    period: 48,
    min: 6,
    max: 100,
    levels: [50],
    help: 'Percentage of three-sample correlations of the 48/10 roofing signal that changed sign at lags 3 through N. A spike above 50 means most lags reversed together.',
    calc: reversals,
  },
  {
    id: 'fisher',
    name: 'Ehlers Fisher Transform',
    alias: 'Fisher oscillator',
    period: 10,
    levels: [0],
    lines: ['Fisher', 'Trigger'],
    help: 'Maps the midpoint within its recent range to a smoothed log ratio that emphasizes extremes. Trigger is the previous Fisher value.',
    calc: fisher,
  },
  {
    id: 'inverse-fisher-rsi',
    name: 'Inverse Fisher RSI',
    alias: 'IFTRSI',
    period: 5,
    levels: [-0.5, 0, 0.5],
    help: 'Centers Wilder RSI at 50, divides by ten and takes a nine-bar weighted average. The inverse Fisher transform compresses it to ±1.',
    calc: inverseFisher,
  },
  {
    id: 'reflex',
    name: 'Ehlers Reflex',
    period: 20,
    min: 6,
    levels: [-1, 0, 1],
    help: 'Compares a smoothed path with the straight line joining its endpoints. Positive values indicate upward curvature. Scaled by recent RMS.',
    calc(t, n) {
      return flex(t, n, true)
    },
  },
  {
    id: 'trendflex',
    name: 'Ehlers Trendflex',
    period: 20,
    min: 6,
    levels: [-1, 0, 1],
    help: 'Compares the latest Super Smoother value to the preceding window, normalized by recent RMS. A persistent positive reading favors an uptrend.',
    calc(t, n) {
      return flex(t, n, false)
    },
  },
  {
    id: 'voss',
    name: 'Voss Predictive Filter',
    alias: 'Ehlers VPF',
    period: 20,
    min: 8,
    levels: [0],
    lines: ['Band pass', 'Predictor'],
    help: 'Compares a band-pass cycle with a nine-tap Voss predictor set for a three-bar lead. Both use only current and earlier prices.',
    calc: voss,
  },
  {
    id: 'even-better-sine',
    name: 'Ehlers Even Better Sinewave',
    alias: 'EBSW',
    period: 40,
    min: 12,
    levels: [-1, 0, 1],
    help: 'One-pole high pass and a 10-bar Super Smoother isolate the wave. Its three-bar mean divided by RMS measures short-term directional persistence.',
    calc(t, n) {
      const x = residual(t, smooth(t, onePole(t, t.b().close, n), 10))
      const wave = t.sma('wave', x, 3)
      const power = t.sma('power', x * x, 3)
      return power === 0 ? 0 : wave / sqrt(power)
    },
  },
  {
    id: 'onset',
    name: 'Ehlers Early Onset Trend',
    alias: 'Quotient Transform',
    period: 30,
    min: 4,
    max: 80,
    levels: [0],
    lines: ['K 0.85', 'K 0.4'],
    help: 'Peak-normalized roofing filter with a 100-bar high pass. Quotient transforms with two biases make downward turns easier to spot.',
    calc(t, n) {
      const x = normalizePeak(t, roof(t, 100, n))
      return [(x + 0.85) / (0.85 * x + 1), (x + 0.4) / (0.4 * x + 1)]
    },
  },
  {
    id: 'universal',
    name: 'Ehlers Universal Oscillator',
    alias: 'Universal oscillator',
    period: 20,
    min: 3,
    levels: [-1, 0, 1],
    help: 'Smooths half the two-bar price difference and divides by a peak that decays 0.9% per bar. New extremes touch ±1.',
    calc(t, n) {
      return normalizePeak(t, smooth(t, change(t, 2) / 2, n))
    },
  },
  {
    id: 'elegant',
    name: 'Ehlers Elegant Oscillator',
    period: 20,
    min: 3,
    levels: [-0.5, 0, 0.5],
    help: 'Divides the two-bar difference by its 50-bar RMS and applies a hyperbolic tangent. Length controls the final Super Smoother.',
    calc(t, n) {
      const diff = change(t, 2)
      const rms = sqrt(t.sma('squares', diff * diff, 50))
      return smooth(t, rms === 0 ? 0 : tanh(diff / rms), n)
    },
  },
  {
    id: 'super-passband',
    name: 'Ehlers Super Passband',
    alias: 'Super passband filter',
    period: 40,
    min: 6,
    max: 160,
    levels: [0],
    lines: ['Passband', '+ RMS', '− RMS'],
    help: 'Difference between exponential filters with gains 5/length and 5/(1.5 × length). The guides track its 50-bar RMS amplitude.',
    calc(t, n) {
      const x = t.b().close
      const fast = follow(t, 'fast', x, 5 / n)
      const slow = follow(t, 'slow', x, 5 / (1.5 * n))
      const y = fast - slow
      const rms = sqrt(t.sma('power', y * y, 50))
      return finite(rms) ? [y, rms, -rms] : NaN
    },
  },
  {
    id: 'mesa-stochastic',
    name: 'Ehlers MESA Stochastic',
    alias: 'Roofing stochastic',
    period: 20,
    levels: [0.2, 0.5, 0.8],
    help: 'Ranks the 48/10 roofing signal inside its trailing range. A 10-bar Super Smoother softens the turns and can overshoot 0 or 1.',
    calc(t, n) {
      const x = roof(t)
      const high = t.highest('top', x, n)
      const low = t.lowest('bottom', x, n)
      return smooth(t, high === low ? 0.5 : (x - low) / (high - low), 10, 'output')
    },
  },
  {
    id: 'mesa-rsi',
    name: 'Ehlers Modified RSI',
    alias: 'MESA RSI',
    period: 10,
    levels: [0.3, 0.5, 0.7],
    help: 'Measures the share of rising movement in a 48/10 roofing signal over the selected window. A 10-bar Super Smoother filters that ratio.',
    calc(t, n) {
      const x = roof(t)
      const diff = x - t.prev('prior')
      t.put('prior', x)
      const up = t.sum('gain', Math.max(0, diff), n)
      const total = t.sum('total', abs(diff), n)
      return smooth(t, total === 0 ? 0.5 : up / total, 10, 'output')
    },
  },
  {
    id: 'band-crossing-period',
    name: 'Ehlers Band-Pass Cycle Period',
    alias: 'Zero crossing period',
    period: 20,
    min: 8,
    max: 100,
    help: 'Estimates bars per cycle by doubling the distance between successive band-pass zero crossings. Length tunes the filter and seeds the estimate.',
    calc(t, n) {
      const x = band(t, onePole(t, t.b().close, 4 * n), n, 0.15)
      const prior = t.prev('sign', 0)
      const sign = finite(x) ? Math.sign(x) || prior : 0
      const flipped = sign * prior < 0
      t.put('sign', sign)
      const last = t.prev('cross')
      t.put('cross', !finite(x) ? NaN : flipped ? t.i : last)
      const p = t.prev('period', n)
      const next =
        flipped && finite(last)
          ? clamp(2 * (t.i - last), Math.max(6, 0.8 * p), Math.min(2 * n, 1.25 * p))
          : p
      t.put('period', next)
      return t.i >= n ? next : NaN
    },
  },
]

// Ehlers' seven-tap quadrature approximation, centered three bars back.
// Difference pairs cancel the DC component without subtracting large sums.
function quadrature(t, key, x, scale) {
  const lag = t.prev(key, [])
  const [a = x, b = x, c = x, d = x, e = x, f = x] = lag
  t.put(key, finite(x) ? [x, a, b, c, d, e] : [])
  return scale * (0.0962 * (x - f) + 0.5769 * (b - d))
}

function wma4(t, key, x) {
  const [a = x, b = x, c = x] = t.prev(key, [])
  t.put(key, finite(x) ? [x, a, b] : [])
  return x + (3 * (a - x) + 2 * (b - x) + (c - x)) / 10
}

// Positive frequency rotates clockwise in the (I,Q) plane here. Mix each
// sample with the conjugate of its predecessor before measuring the angle.
function hilbert(t) {
  const price = wma4(t, 'input', mid(t))
  const state = t.prev('ht', null)
  const prior = finite(state?.im) ? state : null
  const p = prior?.p ?? 20
  const factor = 0.075 * p + 0.54
  const detrended = quadrature(t, 'detrend', price, factor)
  const lag = t.lag('aligned', detrended, 3)
  const i = finite(lag) ? lag : 0
  const q = quadrature(t, 'quad', detrended, factor)
  const ji = quadrature(t, 'ji', i, factor)
  const jq = quadrature(t, 'jq', q, factor)
  const lastI = prior?.ip ?? 0
  const lastQ = prior?.qp ?? 0
  const ip = 0.2 * (i - jq) + 0.8 * lastI
  const qp = 0.2 * (q + ji) + 0.8 * lastQ
  const re = 0.2 * (ip * lastI + qp * lastQ) + 0.8 * (prior?.re ?? 0)
  const im = 0.2 * (ip * lastQ - qp * lastI) + 0.8 * (prior?.im ?? 0)
  const rotation = atan2(im, re)
  const period = rotation > 0 ? tau / rotation : p
  const next = 0.2 * clamp(clamp(period, 0.67 * p, 1.5 * p), 6, 50) + 0.8 * p
  const length = 0.33 * next + 0.67 * (prior?.length ?? p)
  t.put('ht', { ip, qp, re, im, p: next, length })
  return { price, i, q, length }
}

// Project one rounded cycle onto sine and cosine. Subtract the newest
// sample to remove DC. Angle recurrence avoids trig calls inside the loop.
function project(n, sample) {
  const c = cos(tau / n),
    s = sin(tau / n)
  const center = sample(0)
  let a = 1,
    b = 0,
    re = 0,
    im = 0,
    sum = 0,
    squares = 0
  for (let k = 0; k < n; k++) {
    const x = sample(k) - center
    re += a * x
    im -= b * x
    sum += x
    squares += x * x
    const next = a * c - b * s
    b = b * c + a * s
    a = next
  }
  const norm = sqrt(Math.max(0, ((squares - (sum * sum) / n) * n) / 2))
  return { re, im, norm }
}

function dcPhase(t, { price, length }) {
  const prices = t.prev('dc', [])
  t.put('dc', [price, ...prices.slice(0, 49)])
  const n = Math.round(length)
  if (prices.length < n - 1) return NaN
  const { re, im, norm } = project(n, (k) => (k ? prices[k - 1] : price))
  // Compensate the one-bar delay of the four-price weighted average.
  return norm === 0 ? 0 : wrap(atan2(re, im) + tau / length)
}

function dcTrend(t, length) {
  const n = Math.min(t.i + 1, Math.round(length))
  let sum = 0
  for (let k = 0; k < n; k++) sum += mid(t, k)
  return wma4(t, 'trend', sum / n)
}

function htMode(t) {
  const h = hilbert(t)
  const angle = dcPhase(t, h)
  const trend = dcTrend(t, h.length)
  const difference = sin(angle) - sin(angle + PI / 4)
  const before = t.prev('diff', 0)
  const crossed = difference * before < 0
  const since = t.put('since', crossed ? 1 : t.prev('since', 0) + 1)
  t.put('diff', difference)
  const turn = wrap(angle - t.prev('angle'))
  t.put('angle', angle)
  const expected = tau / h.length
  const periodic = turn > 0.67 * expected && turn < 1.5 * expected
  const breakout = abs(h.price - trend) > 0.015 * abs(trend)
  return t.i < 63 || !finite(angle) || !finite(trend)
    ? NaN
    : Number(breakout || (!periodic && since >= h.length / 2))
}

function mama(t) {
  const { i, q } = hilbert(t)
  const x = mid(t)
  // MAMA deliberately uses the half-turn arctangent rather than atan2.
  const phase = i === 0 ? t.prev('phase', 0) : degrees(Math.atan(q / i))
  const delta = Math.max(1, t.prev('phase', phase) - phase)
  t.put('phase', phase)
  const alpha = Math.max(0.05, 0.5 / delta)
  const m = follow(t, 'mama', x, alpha)
  const f = follow(t, 'fama', m, alpha / 2)
  return t.i >= 32 ? [m, f] : NaN
}

function phaseAccumulation(t) {
  const { i, q } = hilbert(t)
  const phase = atan2(q, i)
  const delta = wrap(t.prev('bearing', phase) - phase)
  t.put('bearing', phase)
  const steps = t.prev('steps', [])
  const step = i === 0 && q === 0 ? tau / 20 : clamp(delta, tau / 50, tau / 6)
  t.put('steps', [step, ...steps.slice(0, 48)])
  let sum = step,
    period = 1
  for (const previous of steps) {
    if (sum >= tau) break
    period += Math.min(1, (tau - sum) / previous)
    sum += previous
  }
  const y = t.ema('period', period, 7)
  return t.i >= 63 ? y : NaN
}

function correlation(t, n) {
  const { re, im, norm } = project(n, (k) => t.b(k).close)
  return norm === 0 ? [0, 0] : [clamp(re / norm, -1, 1), clamp(im / norm, -1, 1)]
}

function correlationState(t, n) {
  const [real, imag] = correlation(t, n)
  const angle = atan2(real, imag)
  const prior = t.prev('held', angle)
  const advance = wrap(angle - prior)
  // Ignore a small backward rotation but allow forward wrap through zero.
  const stalled = advance > PI * 1.5
  const held = t.put('held', stalled ? prior : angle)
  if (t.i < n || !finite(angle)) return NaN
  if ((real === 0 && imag === 0) || (!stalled && advance >= PI / 20)) return 0
  return cos(held) <= 0 ? 1 : -1
}

const hilbertStudies = [
  {
    id: 'mama',
    name: 'MESA Adaptive Moving Average',
    alias: 'Ehlers MAMA FAMA',
    overlay: true,
    lines: ['MAMA', 'FAMA'],
    help: 'Ehlers phase-adaptive midpoint average with fast limit 0.5 and slow limit 0.05. The following average uses half the adaptive gain.',
    calc: mama,
  },
  {
    id: 'ht-phasor',
    name: 'Hilbert Transform Phasor',
    alias: 'HT_PHASOR',
    lines: ['In phase', 'Quadrature'],
    levels: [0],
    help: 'Aligned in-phase and quadrature components of the detrended high-low midpoint. The two waves measure the same cycle a quarter-turn apart.',
    calc(t) {
      const { i, q } = hilbert(t)
      return t.i >= 32 ? [i, q] : NaN
    },
  },
  {
    id: 'ht-period',
    name: 'Hilbert Dominant Cycle Period',
    alias: 'HT_DCPERIOD homodyne discriminator',
    levels: [6, 50],
    help: 'Smoothed period in bars from rotation of the Hilbert phasor. The homodyne estimate is limited to 6–50 bars and starts at 20.',
    calc(t) {
      const { length } = hilbert(t)
      return t.i >= 32 ? length : NaN
    },
  },
  {
    id: 'ht-phase',
    name: 'Hilbert Dominant Cycle Phase',
    alias: 'HT_DCPHASE',
    levels: [0, 90, 180, 270],
    help: 'Phase in degrees from a one-cycle projection of the smoothed midpoint. A rising zero crossing is 0° and a crest is 90°. Wraps at 315°.',
    calc(t) {
      const angle = degrees(dcPhase(t, hilbert(t)))
      return t.i < 63 ? NaN : angle >= 315 ? angle - 360 : angle
    },
  },
  {
    id: 'ht-sine',
    name: 'Hilbert Sine Wave',
    alias: 'HT_SINE MESA SineWave',
    lines: ['Sine', 'Lead sine'],
    levels: [-1, 0, 1],
    help: 'Sine of dominant cycle phase alongside a wave advanced by 45°. Lead is a phase shift of current data.',
    calc(t) {
      const angle = dcPhase(t, hilbert(t))
      return t.i >= 63 ? [sin(angle), sin(angle + PI / 4)] : NaN
    },
  },
  {
    id: 'ht-trendline',
    name: 'Hilbert Trendline',
    alias: 'HT_TRENDLINE',
    overlay: true,
    help: 'Averages the high-low midpoint over one estimated dominant cycle. A four-bar weighted average smooths changes in the window.',
    calc(t) {
      const trend = dcTrend(t, hilbert(t).length)
      return t.i >= 63 ? trend : NaN
    },
  },
  {
    id: 'ht-mode',
    name: 'Hilbert Trend Mode',
    alias: 'HT_TRENDMODE',
    levels: [0, 1],
    help: '1 marks a trend and 0 a cycle. Uses sine crossings, phase speed and a 1.5% departure of smoothed price from the Hilbert trendline.',
    calc: htMode,
  },
  {
    id: 'ht-envelope',
    name: 'Hilbert Amplitude Envelope',
    alias: 'Analytic signal magnitude',
    levels: [0],
    help: 'Length of the detrended Hilbert phasor in price units. An expanding envelope indicates larger swings regardless of phase.',
    calc(t) {
      const { i, q } = hilbert(t)
      return t.i >= 32 ? hypot(i, q) : NaN
    },
  },
  {
    id: 'phase-accumulation',
    name: 'Phase Accumulation Period',
    alias: 'Ehlers phase accumulation',
    help: 'Counts backward until Hilbert phase advances total one turn. Individual speeds imply 6–50 bars per cycle. A seven-bar EMA smooths the estimate.',
    calc: phaseAccumulation,
  },
  {
    id: 'adaptive-cycle',
    name: 'Ehlers Adaptive Cyber Cycle',
    alias: 'Adaptive cycle',
    lines: ['Cycle', 'Trigger'],
    levels: [0],
    help: 'Adapts Cyber Cycle gain to 2/(dominant cycle + 1) using the Hilbert estimate. Trigger is the last cycle value.',
    calc(t) {
      const output = trigger(t, cycle(t, 2 / (hilbert(t).length + 1)))
      return t.i >= 32 ? output : NaN
    },
  },
  {
    id: 'adaptive-cg',
    name: 'Ehlers Adaptive Center of Gravity',
    alias: 'Adaptive COG',
    lines: ['CG', 'Trigger'],
    levels: [0],
    help: 'Tracks the price-weighted center over half the estimated Hilbert period, rounded to full bars. Trigger is the previous value.',
    calc(t) {
      const output = trigger(t, gravity(t, Math.round(hilbert(t).length / 2)))
      return t.i >= 32 ? output : NaN
    },
  },
  {
    id: 'correlation-cycle',
    name: 'Ehlers Correlation Cycle',
    alias: 'Correlation phasor',
    period: 20,
    min: 4,
    lines: ['Real', 'Imaginary'],
    levels: [-1, 0, 1],
    help: 'Pearson correlations of the last cycle of closes with cosine and negative sine, measured backward from the newest bar. Length sets one full turn.',
    calc(t, n) {
      return t.i >= n - 1 ? correlation(t, n) : NaN
    },
  },
  {
    id: 'correlation-state',
    name: 'Correlation Cycle State',
    alias: 'Correlation market state',
    period: 20,
    min: 4,
    max: 40,
    levels: [-1, 0, 1],
    help: 'When the correlation phasor advances less than 9° per bar, its slope direction selects +1 or −1. A rotating cycle reads zero.',
    calc: correlationState,
  },
]

// Three complete waves per Goertzel measurement. With an integer number of
// cycles a constant offset vanishes, so subtract the latest price up front.
function tone(t, n, harmonic) {
  const w = (tau * harmonic) / n
  const c = cos(w)
  const base = t.b().close
  let a = 0,
    b = 0
  for (let k = 3 * n - 1; k >= 0; k--) {
    const next = t.b(k).close - base + 2 * c * a - b
    b = a
    a = next
  }
  return (2 * hypot(a - c * b, sin(w) * b)) / (3 * n)
}

// Sliding DFT on one-bar differences. Keep an independent transform of the
// current block too. Replacing the sliding sum every n samples limits error
// growth even after millions of updates. Both updates together cost O(n).
function spectrum(t, n) {
  const bins = Math.floor(n / 2)
  let roots = t.prev('roots', null)
  if (!roots) {
    roots = new Float64Array(2 * bins + 2)
    for (let k = 1; k <= bins; k++) {
      roots[2 * k] = cos((tau * k) / n)
      roots[2 * k + 1] = sin((tau * k) / n)
    }
  }
  t.put('roots', roots)
  const prior = t.prev('dft', null)
  const old = prior?.frame
  const part = prior?.block
  const diff = change(t)
  const seen = finite(diff) ? (prior?.seen ?? 0) + 1 : 0
  const x = seen ? diff : 0
  const leave = seen > n ? t.b(n).close - t.b(n + 1).close : 0
  const renew = seen % n === 0
  const restart = seen <= 1 || seen % n === 1
  const block = new Float64Array(roots.length)
  const frame = renew ? block : new Float64Array(roots.length)
  const power = new Float64Array(bins + 1)
  let total = 0
  for (let k = 1; k <= bins; k++) {
    const j = 2 * k
    const c = roots[j],
      s = roots[j + 1]
    // The block restarts at the first bar after each completed frame.
    const re = restart ? 0 : part[j]
    const im = restart ? 0 : part[j + 1]
    block[j] = x + c * re - s * im
    block[j + 1] = s * re + c * im
    if (!renew) {
      frame[j] = x - leave + c * old[j] - s * old[j + 1]
      frame[j + 1] = s * old[j] + c * old[j + 1]
    }
    const p = frame[j] ** 2 + frame[j + 1] ** 2
    // Interior frequencies have a matching negative-frequency partner.
    power[k] = 2 * k === n ? p : 2 * p
    total += power[k]
  }
  t.put('dft', { frame, block, seen })
  // Reject numerical dust on an exactly linear or constant price series.
  const range = t.highest('maxDiff', diff, n) - t.lowest('minDiff', diff, n)
  if (seen < n) return null
  if (range === 0 || total === 0) power.fill(0)
  else for (let k = 1; k <= bins; k++) power[k] /= total
  return power
}

function fourierPeriod(t, n) {
  const power = spectrum(t, n)
  if (!power) return NaN
  let peak = 0
  for (let k = 1; k < power.length; k++) if (power[k] > power[peak]) peak = k
  return peak ? n / peak : 0
}

function centroid(t, n) {
  const power = spectrum(t, n)
  if (!power) return NaN
  let center = 0,
    variance = 0
  for (let k = 1; k < power.length; k++) center += (power[k] * k) / n
  for (let k = 1; k < power.length; k++) variance += power[k] * (k / n - center) ** 2
  return [center, sqrt(variance)]
}

function rolloff(t, n) {
  const power = spectrum(t, n)
  if (!power) return NaN
  let mass = 0
  for (let k = 1; k < power.length; k++) {
    mass += power[k]
    if (mass >= 0.85) return k / n
  }
  return 0
}

function flux(t, n) {
  const power = spectrum(t, n)
  const last = t.prev('last', null)
  t.put('last', power)
  if (!power || !last) return NaN
  let change = 0
  for (let k = 1; k < power.length; k++) change += (sqrt(power[k]) - sqrt(last[k])) ** 2
  return sqrt(change)
}

// YIN's squared difference at every lag is a rolling sum. Advancing each
// with one arriving and one departing term avoids a nested window scan.
function yin(t, n) {
  const prev = t.prev('diffs', null)
  const seen = finite(t.b().close) ? (prev?.seen ?? 0) + 1 : 0
  const block = new Float64Array(n + 1)
  const diffs = new Float64Array(n + 1)
  const normalized = new Float64Array(n + 1)
  let cumulative = 0
  for (let k = 1; k <= n; k++) {
    const add = seen > k ? change(t, k) ** 2 : 0
    const drop = seen > n + k ? (t.b(n).close - t.b(n + k).close) ** 2 : 0
    block[k] = add + (seen <= 1 || seen % n === 1 ? 0 : prev.block[k])
    const d = seen % n === 0 ? block[k] : Math.max(0, (prev?.diffs[k] ?? 0) + add - drop)
    diffs[k] = d
    cumulative += d
    normalized[k] = cumulative ? (k * d) / cumulative : 1
  }
  t.put('diffs', { seen, diffs, block })
  if (seen < 2 * n) return NaN
  let best = 2
  for (let k = 2; k <= n; k++) {
    if (normalized[k] < normalized[best]) best = k
    if (normalized[k] < 0.1 && (k === n || normalized[k] <= normalized[k + 1])) {
      best = k
      break
    }
  }
  if (normalized[best] >= 1) return 0
  if (best === 2 || best === n) return best
  const left = normalized[best - 1],
    right = normalized[best + 1]
  const curvature = left + right - 2 * normalized[best]
  return curvature > 0 ? best + (0.5 * (left - right)) / curvature : best
}

const frequency = [
  {
    id: 'goertzel',
    name: 'Goertzel Cycle Amplitude',
    alias: 'Single frequency DFT',
    period: 20,
    min: 3,
    max: 100,
    levels: [0],
    help: 'Amplitude in price units at the selected cycle length. Uses three complete cycles of closes. A matching sine wave returns its peak amplitude.',
    calc(t, n) {
      return t.i < 3 * n - 1 ? NaN : tone(t, n, 1)
    },
  },
  {
    id: 'thd',
    name: 'Total Harmonic Distortion',
    alias: 'THD-R',
    period: 20,
    min: 9,
    max: 80,
    levels: [0, 100],
    help: 'RMS of harmonics 2–4 as a percent of RMS across the first four tones. Measures distortion of the selected cycle over three periods.',
    calc(t, n) {
      if (t.i < 3 * n - 1) return NaN
      const fundamental = tone(t, n, 1)
      const higher = hypot(tone(t, n, 2), tone(t, n, 3), tone(t, n, 4))
      const all = hypot(fundamental, higher)
      return all === 0 ? 0 : (100 * higher) / all
    },
  },
  {
    id: 'fourier-period',
    name: 'Fourier Dominant Period',
    alias: 'DFT periodogram',
    period: 64,
    min: 16,
    max: 128,
    help: 'Period in bars of the strongest nonzero Fourier bin of close changes over the selected window. Zero indicates no varying component.',
    calc: fourierPeriod,
  },
  {
    id: 'spectral-centroid',
    name: 'Spectral Centroid & Spread',
    alias: 'Frequency bandwidth',
    period: 64,
    min: 16,
    max: 128,
    lines: ['Centroid', 'Spread'],
    help: 'Mean frequency and standard deviation in cycles per bar, weighted by Fourier power in close changes. A higher centroid favors faster swings.',
    calc: centroid,
  },
  {
    id: 'spectral-rolloff',
    name: 'Spectral Rolloff',
    period: 64,
    min: 16,
    max: 128,
    help: 'Lowest frequency containing at least 85% of the power of close changes from low to high. Values are cycles per bar, excluding DC.',
    calc: rolloff,
  },
  {
    id: 'spectral-flux',
    name: 'Spectral Flux',
    period: 64,
    min: 16,
    max: 128,
    levels: [0],
    help: 'Euclidean distance between successive normalized magnitude spectra of price changes. Spikes indicate redistribution across frequencies.',
    calc: flux,
  },
  {
    id: 'spectral-crest',
    name: 'Spectral Crest Factor',
    period: 64,
    min: 16,
    max: 128,
    levels: [1],
    help: 'Peak divided by average power across nonzero frequency bins of close changes. A high ratio indicates concentration in one cycle. Flat input reads zero.',
    calc(t, n) {
      const power = spectrum(t, n)
      if (!power) return NaN
      let peak = 0
      for (const value of power) peak = Math.max(peak, value)
      return peak * (power.length - 1)
    },
  },
  {
    id: 'yin',
    name: 'YIN Cycle Period',
    alias: 'Cumulative mean normalized difference',
    period: 48,
    min: 8,
    max: 128,
    help: 'Estimates repeat length from squared price differences. The first trough below 0.1 wins, otherwise the deepest below 1. Zero means no trough. Length sets the maximum lag.',
    calc: yin,
  },
]

// Symmetric FIRs are evaluated at the end of the available window. Their
// group delay is real and is never "fixed" by shifting output into the past.
function lanczos(t, n) {
  let taps = t.prev('taps', null)
  if (!taps) {
    taps = new Float64Array(n + 1)
    taps[0] = 2 / n
    let gain = taps[0]
    for (let k = 1; k <= n; k++) {
      const angle = (PI * k) / n
      taps[k] = ((sin(2 * angle) / (PI * k)) * sin(angle)) / angle
      gain += 2 * taps[k]
    }
    for (let k = 0; k <= n; k++) taps[k] /= gain
  }
  t.put('taps', taps)
  if (t.i < 2 * n) return NaN
  const center = t.b(n).close
  let sum = 0
  for (let k = 1; k <= n; k++) sum += taps[k] * (t.b(n - k).close + t.b(n + k).close - 2 * center)
  return center + sum
}

function ricker(t, n) {
  let taps = t.prev('taps', null)
  const half = 3 * n
  if (!taps) {
    taps = new Float64Array(half + 1)
    let sum = 0
    for (let k = 0; k <= half; k++) {
      const z = (k / n) ** 2
      taps[k] = (1 - z) * exp(-z / 2)
      sum += (k ? 2 : 1) * taps[k]
    }
    const mean = sum / (2 * half + 1)
    let energy = 0
    for (let k = 0; k <= half; k++) {
      taps[k] -= mean
      energy += (k ? 2 : 1) * taps[k] ** 2
    }
    for (let k = 0; k <= half; k++) taps[k] /= sqrt(energy)
  }
  t.put('taps', taps)
  if (t.i < 2 * half) return NaN
  const center = t.b(half).close
  let sum = 0
  for (let k = 1; k <= half; k++)
    sum += taps[k] * (t.b(half - k).close + t.b(half + k).close - 2 * center)
  return sum
}

function haar(t, n) {
  if (t.i < 8 * n - 1) return NaN
  let sum = 0
  const detail = []
  for (let k = 0; k < n; k++) sum += t.b(k).close
  for (let size = n; size <= 4 * n; size *= 2) {
    let before = 0
    for (let j = size; j < 2 * size; j++) before += t.b(j).close
    detail.push((sum - before) / (2 * size))
    sum += before
  }
  return detail
}

function comb(t, n) {
  const values = t.prev('delays', [])
  const y = values.length < n ? 0 : 0.9 * change(t, n) + 0.8 * values[n - 1]
  t.put('delays', finite(t.b().close) ? [y, ...values.slice(0, n - 1)] : [])
  return values.length < n ? NaN : y
}

function desa(t, n) {
  const x = roof(t)
  const [a, b, c, d] = t.prev('wave', [])
  t.put('wave', [x, a, b, c])
  // Center the energy of the signal and its derivative on the same bar.
  const energy = t.sum('energy', b * b - a * c, n)
  const derivative = t.sum('derivative', (a - c) ** 2 - (x - b) * (b - d), n)
  if (!finite(derivative)) return NaN
  if (energy <= 0 || derivative <= 0 || derivative > 4 * energy) return 0
  const w = Math.asin(sqrt(derivative / (4 * energy)))
  return w >= tau / 100 ? tau / w : 0
}

function adaptiveMomentum(t, n) {
  const lag = Math.round(hilbert(t).length) - 1
  const x = mid(t) - mid(t, Math.min(lag, t.i))
  // Stable real pole and conjugate pair of the three-pole smoother.
  const r = exp(-PI / n)
  const a = 2 * r * cos((Math.sqrt(3) * PI) / n)
  const b = r * r
  const y1 = follow(t, 'pole', x, 1 - b)
  const y = section(t, 'pair', y1, 1, 1 - a + b, 0, a, -b)
  return t.i >= 50 ? y : NaN
}

function signalToNoise(t) {
  const { i, q } = hilbert(t)
  const range = t.ema('range', t.b().high - t.b().low, 9)
  const signal = hypot(i, q)
  const db = signal > 0 && range > 0 ? 20 * (Math.log10(2 * signal) - Math.log10(range)) : 0
  const value = t.ema('db', db, 7)
  return t.i >= 32 ? value : NaN
}

const dsp = [
  {
    id: 'lanczos',
    name: 'Lanczos Low Pass',
    alias: 'Windowed sinc FIR',
    period: 10,
    min: 3,
    max: 100,
    overlay: true,
    help: 'Sinc low pass with a Lanczos window. The selected cutoff period also sets the delay in bars. Uses the last 2N + 1 closes.',
    calc: lanczos,
  },
  {
    id: 'comb',
    name: 'Feedback Comb Filter',
    alias: 'Periodic notch filter',
    period: 20,
    max: 128,
    levels: [0],
    help: 'Suppresses a repeating pattern of the selected length and its harmonics. Feedback of 0.8 narrows the notches. Output is a price residual.',
    calc: comb,
  },
  {
    id: 'haar',
    name: 'Haar Wavelet Detail',
    alias: 'Multiscale Haar transform',
    period: 4,
    max: 50,
    levels: [0],
    lines: ['N', '2N', '4N'],
    help: 'Half the difference between adjacent block means at three scales. Each pair ends at the newest bar. Positive values mean the newer block is higher.',
    calc: haar,
  },
  {
    id: 'ricker',
    name: 'Ricker Wavelet',
    alias: 'Mexican hat wavelet',
    period: 4,
    max: 48,
    levels: [0],
    help: 'Zero-mean unit-energy wavelet on 6N + 1 closes. Peaks are positive and valleys negative. The center is 3N bars behind the current bar.',
    calc: ricker,
  },
  {
    id: 'differentiator',
    name: 'Noise-Robust Differentiator',
    alias: 'Holoborodko derivative',
    levels: [0],
    help: 'Seven-point symmetric derivative in price units per bar. Attenuates high-frequency noise and measures slope centered three bars ago.',
    calc(t) {
      const x = (k) => t.b(k).close
      return (5 * (x(2) - x(4)) + 4 * (x(1) - x(5)) + x(0) - x(6)) / 32
    },
  },
  {
    id: 'teager',
    name: 'Teager–Kaiser Energy',
    alias: 'TKEO nonlinear energy operator',
    levels: [0],
    help: 'Local energy of the 48/10 roofing signal. Multiplies the neighboring samples and subtracts from the middle sample squared. Delayed one bar.',
    calc(t) {
      const x = roof(t)
      const [a, b] = t.prev('wave', [])
      t.put('wave', [x, a])
      return a * a - x * b
    },
  },
  {
    id: 'desa',
    name: 'DESA-2 Instantaneous Period',
    alias: 'Discrete energy separation',
    period: 12,
    min: 3,
    max: 100,
    help: 'Estimates period from the energies of a 48/10 roofing wave and its derivative, centered two bars back. Length sets the averaging window. Zero flags estimates outside 4–100 bars.',
    calc: desa,
  },
  {
    id: 'smoothed-adaptive-momentum',
    name: 'Ehlers Smoothed Adaptive Momentum',
    alias: 'SAM',
    period: 8,
    min: 4,
    max: 100,
    levels: [0],
    help: 'Midpoint change over one less than the rounded Hilbert period, filtered through a three-pole smoother. Length controls the smoothing cutoff.',
    calc: adaptiveMomentum,
  },
  {
    id: 'snr',
    name: 'Ehlers Signal to Noise Ratio',
    alias: 'SNR dB',
    levels: [0],
    help: 'Seven-bar EMA of the Hilbert peak-to-peak amplitude relative to a nine-bar EMA of high-low range, in decibels. Missing signal or range contributes zero.',
    calc: signalToNoise,
  },
]

// Keep advancing the tape across a gap, but never expose a partial tuple or
// turn a missing bar into a neutral reading via a zero-denominator fallback.
const studies = [...filters, ...oscillators, ...hilbertStudies, ...frequency, ...dsp]
export default studies.map(({ calc, ...spec }) => ({
  ...spec,
  calc(t, n) {
    const value = calc(t, n)
    if (!finite(t.b().close) || (Array.isArray(value) && !value.every(finite))) return NaN
    return value
  },
}))
