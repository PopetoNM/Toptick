import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/risk.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const repeat = (count, value) => Array(count).fill(value)
function fromReturns(returns) {
  const values = [100]
  for (const r of returns) values.push(values.at(-1) * (1 + r))
  return values
}
function bars(values) {
  return values.map((close, i) => {
    const open = values[i - 1] ?? close
    return {
      time: 60 * i,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: i,
    }
  })
}
function last(id, prices, n = prices.length - 1) {
  const step = runner(byId.get(id), n)
  let result
  for (const b of typeof prices[0] === 'number' ? bars(prices) : prices) result = step(b)
  return result.length === 1 ? result[0] : result
}
function near(actual, expected, eps = 1e-9) {
  if (Array.isArray(expected)) {
    assert.equal(actual.length, expected.length)
    expected.forEach((v, i) => near(actual[i], v, eps))
    return
  }
  assert.ok(Math.abs(actual - expected) < eps, actual + ' != ' + expected)
}

test('risk catalog has unique IDs and documents its price-only scope', () => {
  assert.equal(byId.size, studies.length)
  assert.equal(new Set(studies.map((s) => s.name)).size, studies.length)
  for (const s of studies) {
    assert.match(s.id, /^[a-z0-9-]+$/)
    assert.match(s.help, /Underlying prices only. Excludes session trades/)
    if (s.period) assert.ok(s.period >= (s.min ?? 2) && s.period <= (s.max ?? 250))
  }
})

test('running highs, equal-peak resets and unfinished drawdown episodes', () => {
  const prices = [100, 80, 90, 100, 120, 108, 114]
  const read = (id) => last(id, prices)
  near(read('underwater'), [5, 20])
  near(read('time-under-water'), [2, 2])
  near(read('recovery-progress'), 50)
  near(read('max-drawdown'), [20, 50])
  near(read('lake'), 48 / 612)
  near(read('pain-index'), 45 / 6)
  near(read('ulcer'), Math.sqrt((400 + 100 + 100 + 25) / 6))
  near(read('underwater-share'), 400 / 6)
  near(read('drawdown-count'), 2)
  near(read('average-drawdown'), 15)
  near(read('drawdown-length'), 2)
  near(read('drawdown-stages'), [1, 2])
  near(read('drawdown-area'), 30)
  near(read('recovery-median'), 3)
  assert.ok(Number.isNaN(last('recovery-median', [100, 85, 80, 91])))
  near(last('drawdown-stages', [100, 95, 90, 92]), [2, 1])
  near(last('time-under-water', [100, 95, 90, 100]), [0, 2])
  near(last('recovery-progress', [100, 95, 90, 100]), 100)
  const g = 1.14 ** (1 / 6) - 1
  near(read('sterling'), g / 0.15)
  near(read('burke'), g / Math.sqrt(0.05))
  near(read('pain-ratio'), g / 0.075)
  near(read('martin'), g / Math.sqrt(0.0625 / 6))
  near(read('recovery-factor'), 0.14 / 0.2)
})

test('rolling Calmar and since-start MAR use geometric per-bar growth on their own paths', () => {
  const prices = [200, 100, 120, 150, 180, 144, 162]
  const expected = [(Math.sqrt(0.9) - 1) / 0.2, (0.81 ** (1 / 6) - 1) / 0.5]
  near(last('calmar', prices, 2), expected)
  const shifted = bars(prices).map((b, i) => ({ ...b, time: i * i * 86400, volume: 0 }))
  near(last('calmar', shifted, 2), expected)
  near(last('calmar', [800, 0, ...prices], 2), expected)
  near(last('max-drawdown', prices, 2), [20, 12.5])
})

test('tail depth, tail age and tail path maximum are different objects', () => {
  const closes = [...repeat(48, 100), 60, 80]
  near(last('drawdown-at-risk', closes, 40), 0)
  near(last('cdar', closes, 40), 30)
  near(last('duration-tail', closes, 40), 1.5)
  near(last('ced', closes, 40), 40)
  near(last('return-cdar', closes, 40), (0.8 ** (1 / 40) - 1) / 0.3)
  assert.ok(Number.isNaN(last('ced', closes.slice(1), 40)))
  const data = bars([100, 92, 102])
  data[0].high = 200
  data[0].low = 10
  data[1].low = 85
  data[2].high = 106
  near(last('excursion', data), [15, 6])
})

test('zero-hurdle partial moments include flat bars, unlike conditional payoffs', () => {
  const prices = fromReturns([0.2, -0.1, 0.05, -0.05, 0.1, 0])
  const read = (id) => last(id, prices)
  const m = 0.2 / 6
  const down = Math.sqrt(0.0125 / 6)
  near(read('sortino'), m / down)
  near(read('omega'), 0.35 / 0.15)
  near(read('kappa'), m / Math.cbrt(0.001125 / 6))
  near(read('upside-potential'), 0.35 / 6 / down)
  near(read('farinelli-tibiletti'), Math.sqrt(0.0525 / 0.0125))
  near(read('d-ratio'), (0.15 * 2) / (0.35 * 3))
  near(read('payoff'), 0.35 / 3 / (0.15 / 2))
  near(read('loss-probability'), 100 / 3)
  near(read('conditional-gain-loss'), [35 / 3, 7.5])
  near(read('partial-expectation'), [35 / 6, 15 / 6])
  near(read('downside-deviation'), 100 * down)
  near(read('loss-concentration'), (100 * 0.0125) / 0.15 ** 2)
  near(read('buffered-loss'), (100 * 5) / 6)
})

test('Sharpe statistics use sample dispersion, population shape and Bartlett covariance', () => {
  const r = [0.25, -0.125, 0.0625, -0.0625, 0.125, 0, -0.125, 0.25]
  const p = fromReturns(r)
  // Reference values use a full Bartlett covariance matrix and a normal CDF.
  near(last('sharpe', p), 0.3080251906456502)
  near(last('adjusted-sharpe', p), 0.313590258257592)
  near(last('probabilistic-sharpe', p), 79.98247448059514)
  near(last('hac-sharpe', p), 0.5359422007578724)
  const pairs = r.flatMap((v, i) => r.slice(i + 1).map((w) => Math.abs(v - w)))
  const average = (x) => x.reduce((a, b) => a + b) / x.length
  near(last('mean-gini', p), average(r) / average(pairs))
  near(last('mean-mad', p), average(r) / average(r.map((v) => Math.abs(v - average(r)))))
})

test('historical VaR and exact 5% shortfall split a partial cutoff observation', () => {
  const p = fromReturns([-0.12, -0.06, ...repeat(23, 0.01)])
  near(last('var', p), 6)
  near(last('es', p), 10.8)
  near(last('es-attribution', p), [0, 10.8])
  near(last('starr', p), 0.05 / 25 / 0.108)
  near(last('return-var', p), 0.05 / 25 / 0.06)
  near(last('rachev', p), 1 / 10.8)
  near(last('tail-ratio', p), 1 / 6)
  const tied = bars([100, 50, 100, 50, 100, 50, ...repeat(35, 50)])
  tied[3].open = 50
  tied[5].open = 75
  near(last('es-attribution', tied), [25, 25])
  near(last('es', tied), 50)
  const up = fromReturns(repeat(25, 0.01))
  near(last('var', up), -1)
  near(last('es', up), -1)
  assert.ok(Number.isNaN(last('return-var', up)))
})

test('symmetric two-point returns give closed form normal and modified tail estimates', () => {
  const prices = fromReturns(Array.from({ length: 40 }, (_, i) => (i % 2 ? 0.125 : -0.125)))
  const z = 1.6448536269514722
  const sd = 12.5 * Math.sqrt(20 / 19)
  near(last('gaussian-var', prices, 20), [
    z * sd,
    (sd * Math.exp((-z * z) / 2)) / Math.sqrt(2 * Math.PI) / 0.05,
  ])
  near(last('modified-var', prices, 20), sd * (z - ((z ** 3 - 3 * z) * 2) / 24))
  near(last('filtered-var', prices, 20), [12.5, 12.5])
  near(last('weighted-var', prices, 20), [12.5, 12.5])
  near(last('modified-sharpe', prices, 20), 0)
  near(last('probabilistic-sharpe', prices, 20), 50)
  near(last('serenity', prices, 20), (last('martin', prices, 20) * sd) / last('cdar', prices, 20))
})

test('weighted history gives a recent shock more tail mass than an old one', () => {
  const recent = fromReturns([...repeat(39, 0), -0.125])
  const old = fromReturns([-0.125, ...repeat(39, 0)])
  const mass = 0.03 / (1 - 0.97 ** 40)
  near(last('weighted-var', recent), [0, (12.5 * mass) / 0.05])
  near(last('weighted-var', old), [0, (12.5 * mass * 0.97 ** 39) / 0.05])
})

test('spectral, expectile and entropy loss on one crash among 40 observations', () => {
  const prices = fromReturns([...repeat(39, 0), -0.5])
  near(last('spectral', prices), (50 * (1 - Math.exp(-0.5))) / (1 - Math.exp(-20)))
  near(last('expectile', prices), (50 * 19) / (19 + 39))
  near(last('entropic', prices), Math.log((39 + Math.exp(50)) / 40))
  const p = last('evar', prices) / 50
  assert.ok(p > 0.5 && p < 1)
  near(p * Math.log(p * 40) + (1 - p) * Math.log(((1 - p) * 40) / 39), Math.log(20))
  near(last('evar', fromReturns([...repeat(38, 0), -0.5, -0.5])), 50)
})

test('empirical utility solutions agree with a binary gamble and its break-even equations', () => {
  const a = 0.375,
    b = 0.25
  const p = fromReturns([a, -b])
  near(last('kelly', p), (100 * (a - b)) / (2 * a * b))
  near(last('foster-hart', p), (100 * a * b) / (a - b))
  const wealth = last('aumann-serrano', p) / 100
  near(Math.exp(-a / wealth) + Math.exp(b / wealth), 2)
  const k = Math.log(a / b) / (a + b)
  near(last('stutzer', p), Math.sqrt(-2 * Math.log((Math.exp(-k * a) + Math.exp(k * b)) / 2)))
  near(last('mrar', p), 100 * (((1 + a) ** -2 / 2 + (1 - b) ** -2 / 2) ** -0.5 - 1))
  near(last('kelly', [100, 105, 110]), 100)
  near(last('kelly', [100, 95, 90]), 0)
  assert.ok(Number.isNaN(last('foster-hart', [100, 95, 90])))
  assert.ok(Number.isNaN(last('aumann-serrano', [100, 105, 110])))
})

test('VaR validation uses the preceding window, including on the first and last breaches', () => {
  // Initial sample ends with losses of 12.5% and 6.25%. During evaluation
  // VaR is 6.25%, then 12.5% for 18 observations, then 6.25% again.
  const p = fromReturns([...repeat(18, 0), -0.125, -0.0625, -0.25, ...repeat(18, 0), -0.25])
  const read = (id) => last(id, p, 20)
  assert.ok(Number.isNaN(last('var-breaches', p.slice(0, -1), 20)))
  near(read('var-breaches'), 10)
  near(read('kupiec'), 0.8261687565098559)
  near(read('christoffersen'), 0.11116833771222723)
  near(read('quantile-score'), 234.375)
  near(read('es-residual'), 6.25)
  near(read('fz-score'), 0.31654827985211237)
})

test('flat markets, identical percentage moves and undefined risk denominators', () => {
  const flat = repeat(220, 100)
  for (const id of [
    'sharpe',
    'sortino',
    'omega',
    'martin',
    'kelly',
    'starr',
    'recovery-factor',
    'fz-score',
    'es-residual',
    'christoffersen',
  ]) {
    assert.ok(Number.isNaN(last(id, flat, 40)), id)
  }
  for (const id of [
    'var',
    'es',
    'evar',
    'expectile',
    'downside-deviation',
    'ulcer',
    'pain-index',
    'var-breaches',
    'quantile-score',
  ]) {
    near(last(id, flat, 40), 0)
  }
  near(last('filtered-var', flat, 40), [0, 0])
  near(last('kupiec', flat, 40), -80 * Math.log(0.95))
  const constant = fromReturns(repeat(60, 0.001))
  for (const id of [
    'sharpe',
    'hac-sharpe',
    'mean-gini',
    'mean-mad',
    'adjusted-sharpe',
    'probabilistic-sharpe',
  ]) {
    assert.ok(Number.isNaN(last(id, constant)), id)
  }
  for (const id of ['aumann-serrano', 'foster-hart']) {
    assert.ok(Number.isNaN(last(id, fromReturns([0.1, -0.1]))), id)
  }
})

test('incomplete or nonpositive price windows stay blank and recover', () => {
  const clean = bars([100, 90, 110, 93, 106])
  for (const price of [0, -5, NaN, Infinity]) {
    const step = runner(byId.get('omega'), 4)
    for (const bar of clean) step(bar)
    assert.ok(Number.isNaN(step({ ...clean[0], close: price })[0]))
    for (const b of clean.slice(0, 4)) assert.ok(Number.isNaN(step(b)[0]))
    near(step(clean[4])[0], last('omega', clean))
    near(last('underwater', [500, price, 100, 90]), [10, 10])
  }
})

test('every study survives provisional updates and gaps without contaminating closed history', () => {
  const prices = fromReturns(
    Array.from({ length: 265 }, (_, i) => 0.001 + 0.012 * Math.cos(i ** 1.67)),
  )
  const data = bars(prices)
  for (const study of studies) {
    const live = runner(study)
    const control = runner(study)
    const lines = study.lines?.length ?? 1
    let seen = false
    for (let i = 0; i < data.length; i++) {
      const b = data[i]
      const expected = control(b)
      if (i % 17 === 0 || i === data.length - 1) {
        const bad = live({ ...b, close: NaN }, false)
        assert.ok(bad.every(Number.isNaN), study.id + ' invalid preview')
        live({ ...b, close: b.close * 1.25, high: b.close * 1.3 }, false)
        assert.deepEqual(live(b, false), expected, study.id + ' preview')
      }
      const actual = live(b)
      assert.deepEqual(actual, expected, study.id + ' committed')
      assert.equal(actual.length, lines, study.id)
      assert.ok(actual.every(Number.isFinite) || actual.every(Number.isNaN), study.id)
      if (i < (study.period ?? 1)) assert.ok(actual.every(Number.isNaN), study.id + ' warm-up')
      if (actual.every(Number.isFinite)) seen = true
    }
    assert.ok(seen, study.id + ' never warmed')
  }
})
