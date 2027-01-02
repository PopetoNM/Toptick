import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/regimes.js'
import { runner } from '../src/studies/stream.js'

const lookup = new Map(studies.map((s) => [s.id, s]))
const sequence = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const alternating = (n) => sequence(n, (i) => (i % 2 ? -1 : 1))
const candle = (close, time = 0, width = 2) => ({
  close,
  time,
  open: close,
  high: close + width / 2,
  low: close - width / 2,
  volume: 10,
})

function check(actual, expected, context) {
  const values = Array.isArray(expected) ? expected : [expected]
  assert.equal(actual.length, values.length, context)
  for (const [i, want] of values.entries()) {
    const got = actual[i]
    assert.ok(
      Number.isNaN(want) ? Number.isNaN(got) : Math.abs(got - want) < 1e-10,
      `${context} line ${i} expected ${want}, got ${got}`,
    )
  }
}

function path(id, prices, expected, period = prices.length) {
  const study = lookup.get(id)
  const run = runner(study, study.period ? period : undefined)
  let result
  for (const p of prices) result = run(candle(p))
  check(result, expected, id)
}

function moves(id, x, expected, period = x.length) {
  let p = 20000
  path(id, [p, ...x.map((v) => (p += v))], expected, period)
}

test('fractal dimensions, scaling exponents and finite-sample variance ratio', () => {
  const line = sequence(32, (i) => i)
  for (const id of ['higuchi', 'petrosian', 'katz', 'box-dimension']) path(id, line, 1)
  path('sevcik', line, 1 + Math.log(Math.SQRT2) / Math.log(62))
  path('scaling-gap', line, 0)
  moves('hurst-rs', alternating(32), 0) // R/S = 1 for every block.
  // Removing the best straight line from i² leaves mean square
  // (k²−1)(k²−4)/180 in every length-k block, independent of offset.
  path(
    'dfa',
    line.map((i) => i * i),
    (Math.log2(357 / 21) + 3 * Math.log2(5797)) / 20,
  )
  moves('variance-ratio', alternating(10), 0.36)
  moves('variance-ratio', Array(10).fill(1), NaN)
})

test('information in known symbolic patterns, including ties and zero matches', () => {
  moves('sign-entropy', [1, 0, -1], Math.log2(3))
  path(
    'permutation-entropy',
    sequence(9, (i) => i % 2),
    1 / Math.log2(24),
  )
  moves('dispersion-entropy', alternating(8), 1 / Math.log2(27))
  path('sample-entropy', [0, 1, 0, 1, 0, 1, 0, 2], Math.log(6 / 4))
  path(
    'sample-entropy',
    sequence(8, (i) => i),
    NaN,
  )
  moves('lempel-ziv', alternating(6), 4)
  moves('sign-information', alternating(7), 1)
  moves('distribution-shift', [1, 1, 1, 1, 40, -1, -1, -1, -1], 1)
  moves('surprise', [1, 1, 1, 1, -1], Math.log2(11), 4)
  path('recurrence', [0, 1, 0, 1, 0, 1], [60, 100])
  path('fisher-information', [0, 0, 0, 0, 4, 4, 4, 4], 1)
})

test('range transfer conditions on preceding expansion and uses the prior sign', () => {
  // Width growth repeats 0011. Its previous bit gives no information,
  // but the prior close change encodes its current bit exactly.
  const run = runner(lookup.get('range-transfer'), 12)
  let price = 100,
    width = 10,
    out
  const bit = (i) => (i % 4 >= 2 ? 1 : -1)
  run(candle(price, 0, width))
  for (let i = 1; i <= 13; i++) {
    width += bit(i - 1)
    price += bit(i)
    out = run(candle(price, i, width))
    if (i < 13) assert.ok(Number.isNaN(out[0]))
  }
  check(out, 1, 'transfer')
})

test('serial dependence, ranks and change points have analytic references', () => {
  moves('acf', alternating(10), -0.9)
  // Direct solutions to the three Toeplitz systems with r(k)=(-1)^k(10-k)/10.
  moves('pacf', alternating(10), [-1 / 19, 1 / 18, -1 / 17])
  moves('integrated-time', alternating(10), 1)
  moves('runs-test', [1, -1, 0, 1, -1, 1, -1], 2 / Math.sqrt(6 / 5))
  path('bartels', [1, 1, 2, 2], 1)
  path('cox-stuart', [1, 2, 3, 999, 4, 5, 6], Math.sqrt(3))
  moves('pettitt', [1, 1, 1, -1, -1, -1], 1)
  moves('cusum-bridge', [1, 1, 1, -1, -1, -1], 3 / Math.sqrt(6))
  moves('homogeneity', [1, 1, 1, 1, -1, -1, -1, -1], 8)
  moves('sign-skill', alternating(7), 1 - (4 * (1 / 4 + 1 / 9 + 1 / 16)) / 3)
})

test('nonlinear serial moments match direct sums on a zero-mean sequence', () => {
  const x = [-2, 1, -1, 2, -2, 1, -1, 2]
  const sum = (series) => series.reduce((a, b) => a + b, 0)
  const dot = (u, v) => sum(u.map((z, i) => z * v[i]))
  const square = (arr) => arr.map((z) => z * z)
  const a = x.slice(0, -1),
    b = x.slice(1)
  // Brute force double-centering checks the streaming row-sum identity.
  const matrix = (values) => {
    const distances = values.map((v) => values.map((w) => Math.abs(v - w)))
    const rows = distances.map((row) => sum(row) / row.length)
    const grand = sum(rows) / rows.length
    return distances.flatMap((row, i) => row.map((d, j) => d - rows[i] - rows[j] + grand))
  }
  const A = matrix(a),
    B = matrix(b)
  moves('distance-correlation', x, Math.sqrt(dot(A, B) / Math.sqrt(dot(A, A) * dot(B, B))))
  const scale = (sum(square(x)) / 8) ** 1.5
  moves('bicorrelation', x, sum(x.slice(2).map((v, i) => x[i] * x[i + 1] * v)) / (6 * scale))
  moves('time-asymmetry', x, (dot(square(a), b) - dot(a, square(b))) / (7 * scale))
  moves('bds-gap', alternating(6), 0.4 - 0.4 ** 2)
})

test('window runs distinguish clipped, completed and ongoing streaks', () => {
  const x = [1, 1, -3, 1, 3, -2, -2, -2, 1]
  moves('longest-runs', x, [2, 3])
  moves('run-amplitude', x, [4, 4.5])
  moves('streak-rank', x, 100 / 6)
  moves('run-hazard', x, [30, 62.5, 75])
  moves('run-memory', x, -1 / Math.sqrt(5.5))
  moves('run-dominance', x, (100 * 6) / 16)
  moves('burstiness', [4, 0, 0, 4, 0, 0, 4, 0], -1)
  moves('alternation', [1, -1, 1, 0, -1, 1, -1], 2)
  moves('run-distance', [1, 3, -1, -2], -3)
  moves('run-giveback', [1, 3, -1, -2], 75)
  moves('run-giveback', [1, 3, 0, -1, -2], NaN)
  moves('streak-pace', [-1, -3], 0.5)
})

test('sign transitions and regime filters use only available outcomes', () => {
  moves('sign-odds', alternating(6), -Math.log(35))
  moves('pair-outcomes', alternating(6), [100, 0, 0])
  moves('persistence-filter', [1, 1], 65, 20)
  moves('persistence-filter', [1, -1], 35, 20)
  moves('persistence-filter', [1, 1, 0], 63.5, 20)
  moves('sign-break', [1, 1, 1, -1, -1, -1], Math.log2(140 / 16))
  moves('reversal-depth', [2, -1, 3, 1], 75)
  moves('shock-response', [4, -2, 0, 0, 0, 0], -1) // Both nonzero changes clear the RMS.
  moves('shock-response', [5, -2, 0, 0, 0, 0], -2)
  moves('double-flip', alternating(6), 100)
  moves('extremogram', [4, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [50, 0, 0])
  moves('round-trip', alternating(6), 100, 7)
  moves('first-passage', Array(8).fill(1), [100, 0])
  path('directional-changes', [0, 1, 2, 1, 0, 1, 2], 2)
})

test('price paths include ties, repeated signs and interrupted trends', () => {
  moves('occupation', [1, -1, -1, 0], 37.5)
  path('last-crossing', [0, 1, 2, -1, -2, -1], 2)
  path('mean-crossings', [-1, 0, 1, 0, -1, 1], 3)
  path('records', [4, 3, 5, 5, 2, 4, 6], [2, 2])
  path('subsequences', [4, 3, 5, 5, 2, 4, 6], [3, 3])
  moves('repeat', alternating(10), 4)
  moves('edit-distance', [1, -1, 0, 0, -1, 1], 200 / 3)
  moves('reversal-fano', [1, -1, 1, -1, 1, -1, -1, -1, -1, -1, -1], 2.5)
  path('hjorth', [0, 1, 0, 1, 0], Math.sqrt((6 / 25) * (32 / 9)))
})

test('visibility and sign repetitions match direct enumeration with ties', () => {
  let seed = 42
  for (let trial = 0; trial < 100; trial++) {
    const prices = sequence(20, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return (seed >>> 16) % 5
    })
    let edges = 0
    for (let i = 0; i < prices.length; i++)
      for (let j = i + 1; j < prices.length; j++) {
        if (prices.slice(i + 1, j).every((v) => v < prices[i] && v < prices[j])) edges++
      }
    path('visibility', prices, (2 * edges) / prices.length)
    const word = prices
      .slice(1)
      .map((v, i) => Math.sign(v - prices[i]) + 1)
      .join('')
    let longest = 0
    for (let i = 0; i < word.length; i++)
      for (let n = 1; n <= (word.length - i) / 2; n++) {
        if (word.includes(word.slice(i, i + n), i + n)) longest = Math.max(longest, n)
      }
    path('repeat', prices, longest, word.length)
  }
})

test('flat paths and missing inputs leave finite or deliberately undefined readings', () => {
  const flat = Array(40).fill(100)
  for (const id of [
    'hurst-rs',
    'dfa',
    'higuchi',
    'variance-ratio',
    'acf',
    'bartels',
    'runs-test',
    'run-giveback',
    'streak-pace',
  ]) {
    path(id, flat, NaN, 32)
  }
  for (const id of [
    'sign-entropy',
    'sample-entropy',
    'permutation-entropy',
    'dispersion-entropy',
    'sign-information',
    'range-transfer',
    'directional-changes',
    'fisher-information',
    'edit-distance',
  ]) {
    path(id, flat, 0, 32)
  }
  for (const s of studies) {
    const run = runner(s)
    for (let i = 0; i < 140; i++) run(candle(100, i))
    assert.ok(run(candle(NaN, 140)).every(Number.isNaN), s.id)
    assert.ok(
      run(candle(100, 141)).every((v) => Number.isNaN(v) || Number.isFinite(v)),
      s.id,
    )
  }
})

function sample(n) {
  let state = 17,
    p = 20000
  return sequence(n, (i) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    p += (((state >>> 16) % 19) - 9) * 0.25
    return candle(p, i, 2 + (state % 3))
  })
}

test('study previews are isolated, output widths match and all studies become usable', () => {
  const series = sample(320)
  assert.equal(lookup.size, studies.length)
  for (const s of studies) {
    const plain = runner(s),
      preview = runner(s)
    let valid = 0
    for (const bar of series) {
      const expected = plain(bar)
      assert.equal(expected.length, s.lines?.length ?? 1, s.id)
      if (expected.every(Number.isFinite)) valid++
      if (bar.time % 5 === 0) {
        preview(candle(bar.close + 1000, bar.time, 500), false)
        assert.deepEqual(preview(bar, false), expected, s.id)
      }
      assert.deepEqual(preview(bar), expected, s.id)
    }
    assert.ok(valid > 0, s.id)
  }
})

test('minimum and maximum periods recover from gaps and stay within the tape', () => {
  const data = sample(420)
  for (const s of studies) {
    if (!s.period) continue
    for (const n of [s.min ?? 2, s.max ?? 250]) {
      const run = runner(s, n)
      run(candle(NaN))
      let valid = false
      for (const bar of data) {
        if (run(bar).every(Number.isFinite)) {
          valid = true
          break
        }
      }
      assert.ok(valid, `${s.id}(${n})`)
    }
  }
})
