import test from 'node:test'
import assert from 'node:assert/strict'
import classics from '../src/studies/classics.js'
import { runner } from '../src/studies/stream.js'

const bar = (close, time) => ({
  time,
  open: close - 1,
  high: close + 2,
  low: close - 1,
  close,
  volume: time,
})
function calc(id, x, n) {
  const read = runner(
    classics.find((s) => s.id === id),
    n,
  )
  return x
    .map(bar)
    .map((b) => read(b))
    .at(-1)
}
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y)
test('reference trend, price, directional and rolling floor levels', () => {
  const x = Array.from({ length: 35 }, (_, i) => 10 + i)
  for (const [id, value] of Object.entries({
    er: 1,
    cti: 1,
    angle: 45,
    intercept: 31,
    dx: 100,
    'aroon-osc': 100,
    apo: 7,
    swma: 42.5,
  }))
    near(calc(id, x)[0], value)
  assert.deepEqual(calc('prices', [40]), [40.5, 40 + 1 / 3, 40.25, 40])
  assert.deepEqual(calc('midpoints', [1, 3, 2], 3), [2, 2.5])
  assert.deepEqual(calc('dm', x), [14, 0])
  assert.deepEqual(calc('rolling-pivots', [10, 11, 12, 9000], 3), [
    35 / 3,
    (2 * 35) / 3 - 9,
    (2 * 35) / 3 - 14,
    35 / 3 + 14 - 9,
    35 / 3 - 14 + 9,
  ])
  near(calc('distance', x, 3)[0], 100 * (44 / 46 - 1))
  near(calc('distance', x, 3)[1], 100 * (44 / 41 - 1))
  near(calc('pso', Array(9).fill(10))[0], Math.tanh(5 * (1 / 3 - 0.5)))
  near(calc('er', [10, 12, 10], 2)[0], 0)
})
test('fractal marks and bands wait for both right-hand candles', () => {
  const x = [5, 6, 9, 7, 6, 4, 5, 7]
  assert.deepEqual(calc('fractal', x.slice(0, 4)), [NaN])
  assert.deepEqual(calc('fractal', x.slice(0, 5)), [-1])
  assert.deepEqual(calc('fractal', x), [1])
  assert.deepEqual(calc('fcb', x), [11, 3])
})
test('Special K and signal use 12 weighted components with complete lookbacks', () => {
  const x = Array.from({ length: 923 }, (_, i) => 100 * 1.001 ** i)
  const target = [10, 15, 20, 30, 40, 65, 75, 100, 195, 265, 390, 530].reduce(
    (s, n, i) => s + ((i % 4) + 1) * 100 * (1.001 ** n - 1),
    0,
  )
  assert.deepEqual(calc('special-k', x.slice(0, 724)), [NaN, NaN])
  near(calc('special-k', x.slice(0, 725))[0], target)
  assert.ok(Number.isNaN(calc('special-k', x.slice(0, 922))[1]))
  for (const v of calc('special-k', x)) near(v, target)
})
