import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/bars.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const bar = (open, high, low, close) => ({ open, high, low, close, volume: 10, time: 0 })
const quote = (x, radius = 0) => bar(x, x + radius, x - radius, x)
const mirror = (b) => bar(100 - b.open, 100 - b.low, 100 - b.high, 100 - b.close)
function trace(id, bars, n) {
  const step = runner(byId.get(id), n)
  return bars.map((b, i) => step({ ...b, time: i * 60 }))
}

function check(id, bars, expected, n) {
  const values = trace(id, bars, n).at(-1)
  const target = [expected].flat()
  assert.equal(values.length, target.length, id)
  for (const [k, value] of values.entries()) {
    assert.ok(
      Object.is(value, target[k]) || Math.abs(value - target[k]) < 1e-9,
      `${id} line ${k}: got ${value}, expected ${target[k]}`,
    )
  }
}

// Mirroring around 50 exchanges highs and lows and preserves bar order.
function both(id, bars, expected = 1, n) {
  check(id, bars, expected, n)
  check(id, bars.map(mirror), -expected, n)
}

test('Heikin Ashi recursively seeds from the previous synthetic body and projects through new extremes', () => {
  const bars = [bar(10, 16, 9, 13), bar(14, 17, 13, 16)]
  assert.deepEqual(trace('heikin-ashi', bars), [
    [11.5, 16, 9, 12],
    [11.75, 17, 11.75, 15],
  ])
  check('smoothed-ha', bars, [11.625, 16.25, 10, 12.75], 3)
  check('ha-flip', [bars[0]], NaN)
  check('ha-flip', bars, 8)
  check('ha-flip', bars.map(mirror), 92)
  check('ha-flip', [quote(10), bar(10, 12, 8, 11)], 10)
  check('heikin-ashi', [bars[0], bar(14, 17, 8, 8)], [11.75, 17, 8, 11.75])
  both('ha-trend', [...bars, bar(16, 19, 15, 18)], 2)
  check('ha-trend', [...bars, bar(16, 19, 12, 18)], 0)
})

test('regression endpoints and short-window value bars use the entire current window', () => {
  check('regression-bars', [quote(1), quote(3)], [NaN, NaN, NaN, NaN], 3)
  check(
    'regression-bars',
    [quote(1, 1), quote(3, 1), quote(7, 1)],
    [20 / 3, 23 / 3, 17 / 3, 20 / 3],
    3,
  )
  // A large first high has negative least-squares weight. Clamp to the fitted body.
  check('regression-bars', [bar(1, 100, 1, 1), quote(2), quote(3)], [3, 3, 3, 3], 3)
  check('value-chart', [quote(10, 2), bar(12, 16, 12, 15)], [0, 5, 0, 3.75], 2)
})

test('line break ignores unconfirmed counter moves and does not count them as completed lines', () => {
  const prices = [10, 11, 12, 13, 12, 10, 9, 8, 12, 14].map((x) => quote(x))
  assert.deepEqual(trace('line-break', prices, 3), [
    [NaN, NaN],
    [10, 11],
    [11, 12],
    [12, 13],
    [12, 13],
    [12, 13],
    [12, 9],
    [9, 8],
    [9, 8],
    [9, 14],
  ])
})

test('box charts retain the first ATR origin across partial moves and enforce different reversal distances', () => {
  const bars = [10, 10, 11, 11.5, 12, 16, 14, 12, 10, 6].map((x) => quote(x, 1))
  assert.deepEqual(trace('renko', bars, 2), [
    [NaN, NaN],
    [10, 10],
    [10, 10],
    [10, 10],
    [10, 12],
    [14, 16],
    [14, 16],
    [14, 12],
    [12, 10],
    [8, 6],
  ])
  assert.deepEqual(trace('point-figure', bars, 2).flat(), [NaN, 0, 0, 0, 1, 3, 3, 3, -3, -5])
  check('renko', [quote(10, 0.05), quote(10, 0.05), quote(10.1)], [10, 10.1], 2)
  check('renko', [quote(10), quote(10), quote(14), quote(18)], [16, 18], 2)
  const legs = [10, 10, 13, 12, 11].map((x) => quote(x, 1))
  assert.deepEqual(trace('kagi', legs, 2), [
    [NaN, NaN],
    [NaN, NaN],
    [13, 11],
    [13, 11],
    [11, 13.5],
  ])
})

test('pressure, body size and wick coverage distinguish sign, price intersection and length', () => {
  const first = bar(12, 18, 8, 16),
    second = bar(17, 19, 10, 11)
  both('bop', [first], 0.4)
  both('clv', [first], 0.6)
  check('composition', [first], [20, 40, 40])
  check('shadow-balance', [first, second], 100 / 9, 2)
  check('wick-refill', [first, second], [50, 25])
  check('wick-refill', [first, bar(20, 25, 19, 24)], [0, 0])
  check('wick-stack', [first, second, bar(13, 18, 9, 15)], [2, 2], 2)
  check('qstick', [first, second], -1, 2)
  check('body-surprise', [first, second, bar(10, 14, 9, 14)], 1, 2)
  check('body-payoff', [first, second, bar(10, 12, 9, 12)], [3, 6], 3)
  assert.deepEqual(
    trace('color-run', [first, first, second, quote(20), second]).flat(),
    [1, 2, -1, 0, -1],
  )
})

test('pair statistics exclude flat predecessors and separate intrabar color from close change', () => {
  const up = bar(10, 15, 9, 14),
    down = bar(14, 15, 10, 11)
  check('persistence', [up, up, down, down, quote(12)], [50, 100], 4)
  check('extreme-finish', [up, down, quote(12), up], [50, 25], 4)
  check('body-conflict', [quote(18), up, bar(19, 20, 16, 17)], [50, 50], 2)
  check('follow-excursion', [up, down, bar(12, 15, 7, 9)], [3, 3.5], 2)
  // First path 10 -> 9 -> 15 -> 14, second 14 -> 15 -> 10 -> 11.
  both('path-efficiency', [quote(10), up, down], 100 / 15, 2)
})

test('shared intervals, zones, distance and breakout strength use different reference ranges', () => {
  const a = bar(12, 18, 8, 16),
    b = bar(15, 20, 12, 19),
    c = bar(19, 21, 14, 15)
  check('shared-range', [a, b], 50, 2)
  check('shared-range', [a, quote(22, 1)], -20, 2)
  check('close-traffic', [a, b, quote(13)], [50, 50], 2)
  check('untouched', [a, b, bar(12, 21, 9, 13)], [2, 1], 2)
  check('body-overlap', [a, b, c], [12.5, 50], 2)
  both('retained-extension', [a, bar(10, 22, 6, 21)], 50)
  check('prior-zones', [a, bar(9, 21, 8, 19)], [-1, 2])
  check('retracement', [a, bar(16, 17, 13, 14)], [75, 50])
  check('retracement', [a, b].map(mirror), [100, 0])
  both('stairs', [a, b, c], 2)
  check('range-run', [a, b, c], -2)
  check('body-escape', [a, bar(6, 23, 5, 22)], [25, 12.5])
  both('range-traversal', [a, bar(6, 23, 5, 22)], 100)
  check('halfback', [a, b, c], [100, 50], 2)
  check('conversion', [a, b, c], [50, 0], 2)
  check('two-way', [a, bar(10, 22, 6, 21), quote(13, 1)], 200 / 3, 2)
  check('breakout-outcomes', [a, b, bar(19, 22, 16, 21), quote(18)], [50, 50], 2)
})

test('opening jumps, true windows and later fills have separate units and clocks', () => {
  const a = quote(10, 1),
    b = bar(16, 19, 15, 18),
    c = bar(16, 18, 13, 17),
    d = quote(10, 1)
  both('window', [a, b], 4)
  check('window', [b, c], 0)
  check('drift', [a, b, c], [4, 3], 2)
  check('jump-fade', [a, b, c], [37.5, 12.5], 2)
  check('open-windows', [a, b, c], [2, 0], 2)
  check('open-windows', [a, b, c, quote(17, 1)], [2, 0], 3)
  check('open-windows', [a, b, c, d], [0, 2], 3)
  both('fill-age', [a, b, c, d], 2, 2)
  check('fill-age', [a, b, c, d, d], 0, 2)
  both('gap-defense', [a, b, c])
  check('gap-defense', [a, b, c, c], 0)
  check('gap-defense', [a, b, bar(16, 18, 11, 17)], 0)
  const pending = [a, b, c, quote(17, 1), quote(17, 1)]
  check('gap-survival', pending, [NaN, NaN, NaN], 2)
  check('gap-survival', [...pending, d], [0, 1, 0], 2)
  check('gap-survival', [a, b, c, d, d, d], [0, 0, 1], 2)
  both('island', [a, b, c, d], -2, 2)
  both('oops', [a, bar(7, 11, 6, 10)])
  both('gap-go', [a, b, bar(17, 21, 16, 20)])
  both('exhaustion-gap', [quote(9, 1), a, b, d], -1, 2)
})

test('microchannels and pullback entries count only qualifying transitions', () => {
  check('microchannel', [bar(10, 15, 9, 14), bar(14, 15, 10, 11), bar(12, 13, 11, 12)], [3, 3])
  const rows = [
    quote(10),
    bar(10, 20, 10, 12),
    bar(12, 17, 11, 13),
    bar(13, 18, 12, 14),
    bar(14, 16, 14, 15),
    bar(15, 19, 14, 17),
  ]
  assert.deepEqual(trace('pullback-count', rows, 3).flat(), [NaN, NaN, 0, 1, 0, 2])
  both('pullback-count', rows, 2, 3)
  both('gimmee', [quote(10), quote(11), bar(9, 11, 7, 10), quote(12)], 1, 3)
  both('double-bar', [quote(10, 1), bar(10, 13, 9, 12)])
})

test('range records exclude the trigger and reject ties on either side', () => {
  const narrow = [quote(20, 5), quote(20, 3), quote(20, 1)]
  check('range-break', narrow, [NaN, NaN], 3)
  check('range-break', [...narrow, quote(22)], [1, 0], 3)
  check('range-break', [...narrow.toReversed(), quote(14)], [0, -1], 3)
  check('range-break', [...narrow, quote(21)], [0, 0], 3)
  check('range-break', [quote(20, 1), quote(20, 3), quote(20, 1), quote(24)], [0, 0], 3)
  both('nr-failure', [...narrow, quote(22), quote(18)], -1, 3)
  both('two-bar-nr', [quote(20, 10), ...narrow, quote(24)], 1, 3)
  both('contraction', [...narrow, bar(19, 30, 10, 27)], 1, 3)
  both(
    'wide-halfback',
    [quote(20, 1), quote(20, 3), bar(20, 25, 15, 24), bar(24, 25, 20, 23)],
    1,
    3,
  )
  both('stretch-break', [quote(10, 2), quote(10, 2), bar(10, 14, 9, 13)], 1, 2)
})

test('rejection, body break and frozen target setups require the documented confirmation', () => {
  both('eighty-twenty', [bar(18, 19, 9, 10), bar(10, 13, 8, 11)])
  both('wick-break', [bar(18, 19, 9, 17), bar(16, 21, 14, 20)])
  both('wick-trap', [bar(10, 19, 9, 12), bar(16, 21, 14, 20)])
  both('body-break', [quote(10, 2), quote(11, 4), bar(10, 14, 9, 13)], 1, 2)
  const rows = [quote(10, 2), quote(10, 1), bar(10, 14, 9, 13), bar(13, 14, 11, 13)]
  both('break-retest', rows, 1, 2)
  check('break-retest', [...rows, rows.at(-1)], 0, 2)
  check('measured-move', rows, [12, 16], 2)
  check('measured-move', [...rows, quote(14)], [NaN, NaN], 2)
  check('measured-move', [...rows.slice(0, 3), bar(13, 16, 12, 13)], [NaN, NaN], 2)
})

test('flat input never creates a directional signal, artificial price or half-defined output', () => {
  const rows = Array(80).fill(quote(120))
  for (const study of studies) {
    const values = trace(study.id, rows).at(-1)
    assert.ok(values.every(Number.isFinite) || values.every(Number.isNaN), study.id)
    if (study.histogram) assert.ok(values[0] === 0 || Number.isNaN(values[0]), study.id)
    if (study.overlay)
      assert.ok(
        values.every((x) => x === 120 || Number.isNaN(x)),
        study.id,
      )
  }
  check('shared-range', rows, 100)
  check('composition', rows, [0, 0, 0])
  check('body-surprise', rows, NaN)
  check('follow-excursion', rows, [NaN, NaN])
})

function market(count) {
  let x = 1000,
    state = 718
  const draw = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % n
  }
  return Array.from({ length: count }, (_, i) => {
    const o = x + (draw(31) - 15) / 2
    x = o + (draw(21) - 10) / 2
    return Object.freeze({
      ...bar(o, Math.max(o, x) + draw(7) / 2, Math.min(o, x) - draw(7) / 2, x),
      time: i * 60,
    })
  })
}

test('replacing provisional bars never advances state, even past the history ring boundary', () => {
  const rows = market(1050)
  assert.equal(byId.size, studies.length)
  for (const study of studies) {
    const replay = runner(study),
      clean = runner(study)
    let observed = false
    for (const b of rows) {
      const expected = clean(b)
      const preview = replay(b, false)
      replay({ ...b, high: b.high + 250, close: b.high + 250 }, false)
      assert.deepEqual(replay(b, false), preview, study.id)
      assert.deepEqual(preview, expected, study.id)
      assert.deepEqual(replay(b), expected, study.id)
      if (expected.every(Number.isFinite)) observed = true
      else assert.ok(expected.every(Number.isNaN), study.id)
    }
    assert.ok(observed, study.id + ' never warmed up')
  }
})
