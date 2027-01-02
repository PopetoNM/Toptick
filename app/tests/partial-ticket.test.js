import test from 'node:test'
import assert from 'node:assert/strict'
import { account, executeMarket, setExitTargets } from '../src/engine.js'
import { changeExit, exitPreview, nextLimit } from '../src/partials.js'

for (const dir of [1, -1]) {
  const price = (n) => 100 + dir * n
  const side = dir === 1 ? 'sell' : 'buy'
  const enter = () => {
    const a = account()
    executeMarket(a, { symbol: 'MES', dir, qty: 4, sl: 2, tp: 4 }, 100, 1)
    return a
  }
  test(side + ' limit previews leave the position and clock untouched', () => {
    const a = enter()
    delete a.lastBarTime
    const saved = structuredClone(a)
    const rows = [
      { price: price(3), qty: 1 },
      { price: price(1), qty: 2 },
    ]
    assert.deepEqual(exitPreview(a, 100, rows), {
      targets: [rows[1], rows[0]],
      allocated: 3,
      remaining: 1,
    })
    assert.throws(() => exitPreview(a, 100, [...rows, { price: price(2), qty: 1 }]))
    assert.deepEqual(a, saved)
  })
  test(
    side + ' drag moves just one order, rolls back a collision and ignores stale indices',
    () => {
      const a = enter()
      const first = { price: price(1), qty: 2 }
      setExitTargets(a, 100, [first, { price: price(2), qty: 1 }])
      const saved = structuredClone(a)
      assert.throws(() => changeExit(a, 100, 0, price(2)))
      assert.throws(() => changeExit(a, 100, 3))
      assert.throws(() => changeExit(a, 100, -1))
      assert.deepEqual(a, saved)
      changeExit(a, 100, 0, price(3))
      assert.deepEqual(a.open.exitTargets, [
        { price: price(2), qty: 1 },
        { price: price(3), qty: 2 },
      ])
      changeExit(a, 100, 0)
      assert.equal(a.open.exitTargets[0].qty, 2)
      changeExit(a, 100, 0)
      assert.equal(a.open.exitTargets, undefined)
      assert.equal(a.open.target, price(4))
    },
  )
  test(side + ' suggestions choose free ticks, even between closely spaced limits', () => {
    const p = enter().open
    assert.equal(nextLimit(p, 100, []), price(2))
    p.target = price(1)
    const rows = [{ price: price(0.75) }, { price: price(0.25) }]
    assert.equal(nextLimit(p, 100, rows), price(0.5))
    assert.equal(nextLimit(p, 100, [...rows, { price: price(0.5) }]), null)
    p.target = null
    assert.equal(nextLimit(p, 100, []), price(1))
  })
}
test('suggestions respect fractional FX and never offer a nonpositive short limit', () => {
  const p = { symbol: 'EURUSD', dir: -1 }
  assert.equal(nextLimit(p, 1.1, []), 1.09996)
  assert.equal(nextLimit({ ...p, symbol: 'MES' }, 0.25, []), null)
})
