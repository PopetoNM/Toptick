import test from 'node:test'
import assert from 'node:assert/strict'
import { navigationArea, viewportPointer } from '../src/chart-navigation.js'

test('the bottom time scale is independent of panes, separators, and the corner', () => {
  const area = (x, y) => navigationArea(x, y, 820, 510, 732, 26)
  assert.equal(area(756, 509), 'plot')
  assert.equal(area(820, 120), 'price')
  assert.equal(area(300, 706), 'time')
  assert.equal(area(819, 731), 'time')
  for (const [x, y] of [
    [820, 711],
    [58, 510],
    [200, 700],
    [310, 732],
    [-10, 710],
    [806, -1],
  ])
    assert.equal(area(x, y), undefined)
  assert.equal(navigationArea(0, 420, 820, 420, 445, 25), 'time')
  assert.equal(navigationArea(50, 645, 820, 510, 710, 0), undefined)
})

function setup() {
  let listener,
    paints = 0,
    lost = 0
  const owner = {
    addEventListener(name, fn, capture) {
      assert.equal(name, 'pointermove')
      assert.equal(capture, true)
      assert.equal(listener, undefined)
      listener = fn
    },
    removeEventListener(name, fn, capture) {
      assert.equal(name, 'pointermove')
      assert.equal(capture, true)
      assert.equal(fn, listener)
      listener = undefined
    },
  }
  const pointer = viewportPointer(
    owner,
    () => paints++,
    () => {
      lost++
      pointer.stop()
    },
  )
  const press = {
    pointerId: 8,
    button: 0,
    buttons: 1,
    clientX: 502,
    clientY: 106,
    pointerType: 'mouse',
  }
  return {
    pointer,
    press,
    move: (change = {}) => listener({ ...press, ...change }),
    counts: () => [paints, lost, !!listener],
  }
}
for (const area of ['time', 'price', 'plot']) {
  test(area + ' stays with the original pointer outside the chart and releases once', () => {
    const { pointer, press, move, counts } = setup()
    pointer.start(press, area)
    const second = { ...press, pointerId: 73 }
    pointer.start(second, 'price')
    assert.equal(pointer.onAxis(press), area !== 'plot')
    assert.equal(pointer.accepts(second), false)
    move(second)
    assert.equal(pointer.dragging(), false)
    if (area === 'plot') {
      move({ clientX: 503 })
      assert.equal(pointer.dragging(), false)
    }
    move({ clientX: -50, clientY: 912 })
    assert.equal(pointer.dragging(), true)
    assert.deepEqual(counts(), [1, 0, true])
    assert.equal(pointer.accepts({ type: 'blur' }), true)
    assert.equal(pointer.accepts(press), true)
    pointer.stop()
    pointer.stop()
    assert.equal(pointer.dragging(), false)
    assert.deepEqual(counts(), [2, 0, false])
  })
}
test('a lost mouseup ends navigation even if another button is still down', () => {
  const { pointer, press, move, counts } = setup()
  pointer.start(press, 'time')
  move({ clientX: 508 })
  move({ buttons: 2 })
  assert.equal(pointer.dragging(), false)
  assert.deepEqual(counts(), [2, 1, false])
})
test('secondary clicks and empty chart areas never arm a drag', () => {
  const { pointer, press, counts } = setup()
  pointer.start({ ...press, button: 2 }, 'time')
  pointer.start({ ...press, ctrlKey: true }, 'plot')
  pointer.start(press, undefined)
  assert.deepEqual(counts(), [0, 0, false])
})
