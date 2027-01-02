import test from 'node:test'
import assert from 'node:assert/strict'
import paired from '../src/studies/paired.js'
import { runner } from '../src/studies/stream.js'

const bar = (time, close, volume = 1) => ({ time, close, volume })
function calc(id, x, y) {
  const read = runner(
    paired.find((s) => s.id === id),
    x.length - 1,
  )
  return x.map((v, i) => read(bar(i, v), true, bar(i, y[i]))).at(-1)
}
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y)
test('peer beta, correlation, spread, rank, hedge and alpha have known solutions', () => {
  const y = [100, 110, 99, 110, 121]
  const x = y.map((v) => v * 3)
  for (const [id, value] of Object.entries({
    relative: 3,
    spread: 0,
    correlation: 1,
    rank: 1,
    beta: 1,
    hedge: 3,
    alpha: 0,
    tracking: 0,
    specific: 0,
    agreement: 100,
    breadth: 50,
    batting: 50,
    residual: 0,
    volatility: 1,
  }))
    near(calc(id, x, y)[0], value)
  near(calc('beta', [10, 12, 9.6, 13.44], [10, 11, 9.9, 11.88])[0], 2)
  const flat = y.map(() => 10)
  assert.ok(Number.isNaN(calc('correlation', x, flat)[0]))
  assert.ok(Number.isNaN(calc('beta', x, flat)[0]))
})
test('paired studies require an exact matching time, warm up after a missing peer and isolate previews', () => {
  for (const s of paired) {
    const clean = runner(s),
      read = runner(s)
    let result
    for (let i = 0; i < 120; i++) {
      const a = bar(i, 200 + Math.cos(i * 0.5) + i / 11, i + 1)
      const b = bar(i, 80 + Math.sin(i * 0.27) - i / 33, (i % 5) + 1)
      assert.ok(read(a, false, { ...b, time: i + 1 }).every(Number.isNaN), s.id)
      const p = i === 40 ? undefined : b
      const expected = clean(a, true, p)
      assert.deepEqual(read(a, false, p), expected, s.id)
      result = read(a, true, p)
      assert.deepEqual(result, expected, s.id)
      if (i >= 40 && i <= 40 + (s.period ?? 0)) assert.ok(result.every(Number.isNaN), s.id)
    }
    assert.ok(result.every(Number.isFinite), s.id)
  }
})
