import assert from 'node:assert/strict'
import test from 'node:test'
import { planActionLayout, selectedPosition } from '../src/chart.js'
import { entryType } from '../src/order.js'

const long = {
  type: 'long',
  symbol: 'MNQ',
  a: { t: 60, v: 125 },
  b: { t: 180, v: 115 },
  reward: 20,
}
const short = { ...long, type: 'short', b: { t: 180, v: 135 } }
const yAt = (v) => 300 - v
const pane = { width: 800, height: 300, first: 0, pos: (p) => [p.t, yAt(p.v)], yAt }
function selection(drawing = long) {
  const state = { active: 'MNQ', drawings: [drawing], tf: { MNQ: 60 } }
  const api = {
    state: () => state,
    selected: () => 0,
    tool: () => 'cursor',
    ownsPlan: (d, detached) => d === drawing && !detached,
  }
  return {
    api,
    state,
    read: (view = pane) => selectedPosition(api, 'MNQ', 60, view),
  }
}

test('drawing actions use the exact Long or Short and its absolute simulated order prices', () => {
  for (const [d, side, stop, target] of [
    [long, 1, 115, 145],
    [short, -1, 135, 105],
  ]) {
    const { drawing, prices } = selection(d).read()
    assert.equal(drawing, d)
    assert.deepEqual(prices, { side, at: 125, stop, target, risk: 10, reward: 20 })
    assert.equal(entryType(side, prices.at, 125 + side), 'Limit')
    assert.equal(entryType(side, prices.at, 125 - side), 'Stop')
    assert.equal(drawing.planId, undefined)
  }
})

test('a hover, stale index, preview, different tool or inactive chart cannot supply a position', () => {
  for (const change of [
    { selected: () => null },
    { selected: () => 1 },
    { isFocused: () => false },
    { detached: true },
    { tool: () => 'long' },
    { tool: () => 'measure' },
    { preview: () => short },
  ]) {
    const { api, read } = selection()
    Object.assign(api, change)
    assert.equal(read(), undefined)
  }
  const { api, state, read } = selection()
  api.detached = true
  api.ownsPlan = (d, detached) => d === long && detached
  assert.equal(read().drawing, long)
  state.drawings[0] = structuredClone(long)
  assert.equal(read(), undefined)
  state.drawings.length = 0
  assert.equal(read(), undefined)
})

test('hidden, invalid and offscreen drawings have no actions on either window', () => {
  for (const change of [
    { hidden: true },
    { exclude: ['Minutes'] },
    { symbol: 'MES' },
    { type: 'rect' },
    { b: null },
    { a: { t: 60, v: NaN } },
    { reward: Infinity },
  ])
    assert.equal(selection({ ...long, ...change }).read(), undefined)
  const { state, read } = selection()
  for (const view of [
    { first: undefined },
    { first: 181 },
    { width: 59 },
    { height: 154 },
    { yAt: () => null },
    { pos: () => [-1, 150] },
  ])
    assert.equal(read({ ...pane, ...view }), undefined)
  assert.equal(read({ ...pane, height: 165 }).drawing, long, 'visible target area remains usable')
  state.hide = true
  assert.equal(read(), undefined)
  state.hide = false
  state.tf.MNQ = 300
  assert.equal(read(), undefined, 'ignore the old frame before the next paint')
})

test('the toolbar fits near all four edges and stacks on narrow plots', () => {
  for (const width of [132, 220, 244, 400, 800]) {
    for (const height of [76, 158, 340, 800]) {
      for (const left of [0, width / 2, width - 1]) {
        for (const y of [-20, 0, height / 2, height, height + 20]) {
          const right = Math.min(width, left + 140)
          const box = { left, right, y, top: y - 70, bottom: y + 70 }
          const layout = planActionLayout(box, width, height)
          const [w, h] = layout.stacked ? [122, 66] : [234, 36]
          assert.ok(layout.left >= 5 && layout.left + w <= width - 5)
          assert.ok(layout.top >= 5 && layout.top + h <= height - 5)
          if (width < 244) assert.equal(layout.stacked, true)
        }
      }
    }
  }
  const wide = selection().read()
  assert.ok(planActionLayout(wide, 800, 300).left > wide.right)
  assert.equal(planActionLayout(wide, 95, 55), undefined)
})
