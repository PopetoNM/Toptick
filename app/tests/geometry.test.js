import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pricePlan,
  reversePlan,
  startPlan,
  resizePlan,
  dragEntry,
  duplicateDrawing,
} from '../src/geometry.js'
import { entryType } from '../src/order.js'
import { trashSession, restoreSession } from '../src/session-store.js'
import { stream } from '../src/chart.js'

for (const type of ['long', 'short']) {
  const dir = type === 'long' ? 1 : -1
  const d = startPlan({ symbol: 'MNQ', type, a: { t: 90, v: 27000 } }, 150, 10)
  test(type + ' placement has a tick-aligned 1:1 bracket', () => {
    assert.deepEqual(pricePlan(d), {
      side: dir,
      at: 27000,
      risk: 10,
      reward: 10,
      stop: 27000 - dir * 10,
      target: 27000 + dir * 10,
    })
    assert.equal(pricePlan(startPlan(d, 150, 0.03)).risk, 0.25)
    assert.equal(pricePlan(startPlan(d, 150, 1.43)).reward, 1.5)
  })
  test(type + ' price and width edits change exactly one value at a time', () => {
    let p = d
    for (const [handle, value] of [
      ['target', 27000 + dir * 22],
      ['stop', 27000 - dir * 7],
      ['entry', 27000 + dir * 2],
    ]) {
      const next = resizePlan(p, handle, { v: value, t: 410 }, 91)
      assert.equal(next.a.t, d.a.t)
      assert.equal(next.b.t, d.b.t)
      for (const field of ['at', 'stop', 'target']) {
        assert.equal(
          pricePlan(next)[field],
          field === (handle === 'entry' ? 'at' : handle) ? value : pricePlan(p)[field],
        )
      }
      p = next
    }
    const wide = resizePlan(p, 'bx', { t: 400, v: 1 }, 91)
    assert.equal(wide.b.t, 400)
    assert.deepEqual(pricePlan(wide), pricePlan(p))
    assert.equal(resizePlan(p, 'bx', { t: 0, v: 1 }, 91).b.t, 91)
    assert.equal(pricePlan(resizePlan(p, 'entry', { v: 27000 + dir * 900 }, 91)).reward, 0.25)
    assert.equal(pricePlan(resizePlan(p, 'entry', { v: 27000 - dir * 900 }, 91)).risk, 0.25)
    assert.equal(pricePlan(resizePlan(p, 'stop', { v: 27000 + dir * 900 }, 91)).risk, 0.25)
    assert.equal(pricePlan(resizePlan(p, 'target', { v: 27000 - dir * 900 }, 91)).reward, 0.25)
  })
  test(
    type + ' entry drag respects each axis, magnet jitter and the previous available bar',
    () => {
      const saved = {
        ...d,
        b: { ...d.b, t: 315 },
        reward: 16.25,
        planFrame: 1,
        planRisk: 2,
        compact: true,
      }
      const original = structuredClone(saved)
      // Both anchors are off the active bar opens, and two candles are missing.
      const bars = [0, 60, 120, 300, 360]
      const drag = (t, v, dx, dy) =>
        dragEntry(
          saved,
          { t, v },
          {
            dx,
            dy,
            indexOf: (time) => bars.findLastIndex((bar) => bar <= time),
            timeAt: (i) => bars[i],
          },
        )
      const earlier = drag(0, 27450, -17, 2)
      assert.deepEqual(earlier, { ...saved, a: { ...d.a, t: 0 } })
      assert.deepEqual(drag(360, 26980, 60, 0), { ...saved, a: { ...d.a, t: 120 } })
      assert.equal(drag(60, 27008, 4, 0), saved)
      const priceOnly = drag(120, 27000 + dir * 2.14, 2, -dir * 22)
      assert.deepEqual(priceOnly.a, { t: 90, v: 27000 + dir * 2.25 })
      assert.deepEqual(priceOnly.b, saved.b)
      assert.equal(pricePlan(priceOnly).target, pricePlan(saved).target)
      const diagonal = drag(0, 27000 + dir * 2.14, -17, -dir * 22)
      assert.deepEqual(diagonal, { ...priceOnly, a: { ...priceOnly.a, t: 0 } })
      assert.equal(pricePlan(drag(360, 27000 + dir * 500, 60, -dir * 100)).reward, 0.25)
      assert.deepEqual(saved, original)
    },
  )
  test(type + ' old reversed anchors preserve absolute stop, target and 2R on resize', () => {
    const old = { type, a: { t: 170, v: 27000 }, b: { t: 90, v: 27000 + dir * 5 } }
    const original = structuredClone(old)
    const p = resizePlan(old, 'bx', { t: 190, v: 400 }, 91)
    assert.equal(p.a.t, 90)
    assert.equal(p.b.t, 190)
    assert.equal(pricePlan(p).target, 27000 + dir * 10)
    assert.deepEqual(pricePlan(p), pricePlan(old))
    const earlier = dragEntry(
      old,
      { t: 35, v: 100 },
      {
        dx: -25,
        dy: 0,
        indexOf: (t) => t,
        timeAt: (i) => i,
      },
    )
    assert.equal(earlier.a.t, 35)
    assert.equal(earlier.b.t, 170)
    assert.deepEqual(pricePlan(earlier), pricePlan(old))
    assert.deepEqual(old, original)
  })
  test(type + ' clamping on a coarser chart preserves exact intrabar timestamps', () => {
    const drag = (tf, t) =>
      dragEntry(
        d,
        { t, v: 27003 },
        {
          dx: t - d.a.t,
          dy: 0,
          indexOf: (time) => Math.floor(time / tf),
          timeAt: (i) => i * tf,
        },
      )
    for (const tf of [60, 300]) {
      assert.equal(drag(tf, 600), d)
      assert.deepEqual(drag(tf, -tf), { ...d, a: { ...d.a, t: -tf } })
    }
  })
  test(type + ' buy and sell menu classifies side and trigger correctly', () => {
    assert.equal(entryType(dir, null, 27000), 'Market')
    assert.equal(entryType(dir, 27000 - dir * 15, 27000), 'Limit')
    assert.equal(entryType(dir, 27000 + dir * 15, 27000), 'Stop')
    assert.equal(entryType(dir, 27000, 27000), 'Limit')
  })
}
test('duplicate uses a single price offset even when rounding crosses a boundary', () => {
  const p = { type: 'long', a: { t: 1, v: 27500 }, b: { t: 2, v: 27499.75 }, reward: 0.25 }
  const copy = duplicateDrawing(p)
  assert.notEqual(copy.a.v, p.a.v)
  assert.equal(pricePlan(copy).risk, pricePlan(p).risk)
  assert.equal(pricePlan(copy).reward, pricePlan(p).reward)
})
test('delete, reload and restore do not change another session or lose an order', () => {
  let db = {
    last: 'two',
    items: [
      { id: 'one', notes: 'test' },
      { id: 'two', drawings: [{ a: 1 }], account: { pending: { qty: 1 } } },
    ],
  }
  const initial = structuredClone(db.items)
  assert.ok(trashSession(db, 'one'))
  assert.equal(db.last, 'two')
  assert.ok(!trashSession(db, 'one'))
  assert.ok(trashSession(db, 'two'))
  assert.equal(db.last, '')
  assert.deepEqual(db.items, [])
  db = JSON.parse(JSON.stringify(db))
  assert.ok(restoreSession(db, 'two'))
  assert.ok(restoreSession(db, 'one'))
  assert.ok(!restoreSession(db, 'one'))
  assert.deepEqual(db.items, initial)
})
test('chart stream cannot consume the next second on a fractional clock', () => {
  const f = new Int32Array([0, 100, 100, 100, 100, 1, 1, 200, 200, 200, 200, 1])
  const read = stream(f)
  assert.equal(read(0.9, 1).rows.length, 1)
  assert.equal(read(1, 1).rows.at(-1).close, 2)
})

test('reversing a position twice preserves price, width and unequal risk and reward', () => {
  const plan = { type: 'short', a: { t: 7, v: 27294.25 }, b: { t: 70, v: 27320.25 }, reward: 63.25 }
  const opposite = reversePlan(plan)
  assert.deepEqual(pricePlan(opposite), {
    side: 1,
    at: 27294.25,
    risk: 26,
    reward: 63.25,
    stop: 27268.25,
    target: 27357.5,
  })
  assert.deepEqual(reversePlan(opposite), plan)
  assert.equal(plan.type, 'short')
})
