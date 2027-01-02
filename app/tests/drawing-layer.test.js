import test from 'node:test'
import assert from 'node:assert/strict'
import { drawingLayer } from '../src/drawing-layer.js'
import { nearestHandle } from '../src/drawing-style.js'

// Count actual SVG writes. A horizontal pan of hundreds of identical shapes
// should change just the group's transform, including on fractional scales.
function setup(surface) {
  let writes = 0
  class Node {
    namespaceURI = 'http://www.w3.org/2000/svg'
    ownerDocument = {
      createElementNS: (ns, tag) => {
        assert.equal(ns, this.namespaceURI)
        return new Node(tag)
      },
    }
    attrs = {}
    children = []
    constructor(tag) {
      this.tag = tag
    }
    append(...nodes) {
      writes++
      for (const node of nodes) {
        node.parentNode = this
        this.children.push(node)
      }
    }
    insertBefore(node, anchor) {
      assert.equal(anchor.parentNode, this)
      node.parentNode = this
      this.children.splice(this.children.indexOf(anchor), 0, node)
    }
    replaceChildren() {
      writes++
      this.children = []
      this.html = ''
    }
    set innerHTML(value) {
      this.replaceChildren()
      this.html = value
    }
    setAttribute(k, v) {
      writes++
      this.attrs[k] = String(v)
    }
    getAttribute(k) {
      return this.attrs[k]
    }
    hasAttribute(k) {
      return k in this.attrs
    }
    removeAttribute(k) {
      writes++
      delete this.attrs[k]
    }
    get dataset() {
      return { handle: this.attrs['data-handle'] }
    }
    contains(node) {
      return node === this || this.children.some((c) => c.contains(node))
    }
    remove() {
      writes++
      const list = this.parentNode.children
      list.splice(list.indexOf(this), 1)
    }
    replaceWith(other) {
      writes++
      const list = this.parentNode.children
      list[list.indexOf(this)] = other
      other.parentNode = this.parentNode
    }
  }
  const svg = new Node('svg')
  const layer = drawingLayer(svg, (svg, join, literal) => ({ svg, join, literal }), surface)
  const [under, saved, over] = svg.children
  const shape = (i) => saved.children[i].children[0]
  const draw = (d, index, plan, tools) => {
    if (!tools) return '<g data-index="' + index + '"></g>'
    const { svg, join, translate, literal } = tools
    return svg(
      'g',
      { 'data-index': index },
      join(
        d.type === 'rect'
          ? svg('rect', { x: d.x, y: 10, width: 20 })
          : svg('line', { x1: d.x, x2: d.x + 20, ...(d.dash ? { dash: d.dash } : {}) }),
        svg('g', { transform: translate(d.x, 10) }, svg('text', { x: 3 }, literal(d.text || ''))),
        !d.fixed && svg('circle', { cx: d.x, cy: 10, 'data-handle': 'a' }),
      ),
    )
  }
  function paint(
    x,
    step = 5,
    rows = Array.from({ length: 24 }, (_, i) => ({
      type: i % 2 ? 'line' : 'rect',
      x: x + i * step,
    })),
    view,
  ) {
    layer.begin(x, step, 700)
    for (const [i, d] of rows.entries()) layer.add(d, d.index ?? i, draw)
    layer.paint('background', 'active', view)
  }
  return { svg, under, saved, over, shape, layer, paint, writes: () => writes }
}

test('dense pans keep the same hit targets, labels and strokes and use one group transform', () => {
  const { paint, shape, writes, layer, saved, over } = setup()
  paint(12.125)
  const handle = shape(1).children[2],
    rect = shape(0).children[0],
    n = writes()
  paint(12.125)
  assert.equal(writes(), n)
  paint(74.62500000001)
  assert.equal(writes(), n + 1)
  assert.equal(shape(1).children[2], handle)
  assert.equal(shape(0).children[0], rect)
  assert.equal(shape(1).children[1].children[0].attrs.x, '3')
  assert.equal(layer.offset(over), 0)
  const local = 79.62500000001 - layer.offset(shape(1))
  assert.deepEqual(nearestHandle([handle], local, 10), { id: 'a', dx: 0, dy: 0 })
  paint(22, 9)
  assert.equal(layer.offset(shape(1)), 0)
  assert.equal(saved.hasAttribute('transform'), false)
  assert.equal(handle.attrs.cx, '31')
  assert.equal(rect.attrs.x, '22')
  paint(5000, 9)
  assert.equal(handle.attrs.cx, '5009')
})

test('in-place edits remove old handles and attributes, set literal text and preserve order', () => {
  const { paint, shape, saved, layer, under, over } = setup()
  paint(10, 5, [
    { type: 'line', x: 10, dash: '4 4', index: 9 },
    { type: 'rect', x: 15, index: 3 },
  ])
  const first = shape(0),
    stroke = first.children[0]
  const text = '<path/> & "quoted"'
  paint(10, 5, [{ type: 'line', x: 12, text, fixed: true, index: 3 }])
  assert.equal(shape(0), first)
  assert.equal(stroke.hasAttribute('dash'), false)
  assert.equal(first.attrs['data-index'], '3')
  assert.equal(first.children.length, 2)
  assert.equal(first.children[1].children[0].textContent, text)
  assert.equal(saved.children.length, 1)
  paint(10, 5, [{ type: 'rect', x: 10 }])
  assert.equal(first.children[0].tag, 'rect')
  assert.equal(first.children[1].children[0].textContent, '')
  assert.equal(first.children.length, 3)
  layer.clear()
  assert.equal(saved.children.length, 0)
  assert.equal(under.html, '')
  assert.equal(over.html, '')
})

test('mixed SVG tools keep absolute coordinates, including when returning from another timeframe', () => {
  const { paint, shape, saved, layer } = setup()
  paint(12)
  paint(32, 5, [
    { type: 'line', x: 32 },
    { type: 'fibext', index: 7 },
    { type: 'short', x: 44 },
  ])
  assert.equal(saved.children[1].html, '<g data-index="7"></g>')
  assert.equal(saved.children[1].attrs.transform, 'translate(-20 0)')
  assert.equal(layer.offset(shape(2)), 20)
  paint(32)
  assert.equal(saved.children[1].hasAttribute('transform'), false)
  assert.equal(shape(1).children[2].attrs.cx, '37')
  layer.begin(32, 5, 700)
  layer.add({ type: 'fibext' }, 7, () => '<g></g>')
  paint(32, 5, [])
  assert.equal(saved.children.length, 0)
})

test('returning a selected shape to a small layer preserves the exact fractional endpoint', () => {
  const { paint, shape } = setup()
  const x = 42.123456789012
  paint(x, 5, [{ type: 'line', x }])
  assert.equal(Number(shape(0).children[2].attrs.cx), x)
  paint(x, 5, [])
  paint(x, 5, [
    { type: 'line', x },
    { type: 'line', x: x + 10 },
  ])
  assert.equal(Number(shape(0).children[2].attrs.cx), x)
})

const rowsAt = (x) =>
  Array.from({ length: 174 }, (_, i) => ({
    type: ['line', 'rect', 'long', 'short', 'text', 'fib'][i % 6],
    x: x + i,
  }))
const moving = { moving: true, width: 820, height: 628, paper: '#fff' }
const resizing = { ...moving, moving: false, draggingView: true }

test('a price drag survives a pause and restores immediately at release', async () => {
  let hidden = 0
  const { paint, saved, writes, shape, layer } = setup(() => ({
    show: () => true,
    hide: () => hidden++,
    destroy() {},
  }))
  paint(0, 5, rowsAt(0))
  const handle = shape(0).children[2]
  // Start during a wheel burst. Its old timeout must not interrupt this drag.
  paint(1, 5, rowsAt(1), moving)
  paint(2, 5, rowsAt(2), resizing)
  const before = writes()
  await new Promise((resolve) => setTimeout(resolve, 155))
  for (let x = 3; x < 42; x++) paint(x, 5, rowsAt(x), resizing)
  assert.equal(writes(), before)
  assert.equal(saved.attrs.display, 'none')
  assert.equal(hidden, 0)
  paint(42, 5, rowsAt(42))
  assert.equal(hidden, 1)
  assert.equal(saved.hasAttribute('display'), false)
  assert.equal(shape(0).children[2], handle)
  assert.equal(layer.offset(shape(0)), 42)
})

test('axis preview preserves interleaved SVG order, memory limits and fallback', () => {
  const { paint, saved, svg, under, over, layer } = setup((overlay, before) => {
    const node = overlay.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'canvas')
    overlay.insertBefore(node, before)
    return {
      show(batch, shift, view, budget) {
        node.batch = batch.length
        node.budget = budget
        return true
      },
      destroy: () => node.remove(),
    }
  })
  const rows = rowsAt(0)
  const path = { type: 'path', index: 404 }
  const mixed = [path, ...rows.slice(0, 70), path, ...rows.slice(70), path]
  paint(0, 5, mixed)
  paint(0, 5, mixed, resizing)
  assert.equal(saved.attrs.display, 'none')
  assert.deepEqual(
    svg.children.slice(2, -1).map((n) => n.batch || n.tag),
    ['g', 70, 'g', 104, 'g'],
  )
  assert.equal(svg.children[3].budget + svg.children[5].budget, 12000000)
  assert.match(svg.children[4].html, /404/)
  const endOnly = [...rows, path]
  paint(0, 5, endOnly, resizing)
  assert.deepEqual(
    svg.children.slice(2, -1).map((n) => n.batch || n.tag),
    [174, 'g'],
  )
  const fragmented = [...rows, path, ...rows, path, ...rows, path, ...rows]
  paint(0, 5, fragmented, resizing)
  assert.equal(saved.hasAttribute('display'), false)
  assert.equal(saved.children.length, fragmented.length)
  assert.deepEqual(svg.children, [under, saved, over])
  paint(0, 5, mixed, resizing)
  layer.destroy()
  assert.deepEqual(svg.children, [under, saved, over])
})

test('classic navigation keeps dense drawings interactive on every pan and zoom', () => {
  const { paint, saved, shape, layer } = setup(() => assert.fail('unexpected motion preview'))
  paint(10, 5, rowsAt(10))
  const handle = shape(0).children[2]
  for (const [x, spacing] of [
    [15, 5],
    [30, 7],
    [24, 7],
    [12, 4],
    [10, 5],
  ]) {
    paint(x, spacing, rowsAt(x))
    assert.equal(saved.hasAttribute('display'), false)
    assert.equal(shape(0).children[2], handle)
    assert.equal(layer.target({ target: handle }), handle)
    assert.equal(Number(handle.attrs.cx) + layer.offset(shape(0)), x)
  }
})

test('dense motion defers SVG writes until the first click and hit-tests the latest layout', () => {
  let shown = 0,
    hidden = 0,
    disposed = 0
  const { paint, writes, shape, saved, layer, svg } = setup(() => ({
    show(nodes, shift) {
      assert.equal(nodes.length, 174)
      assert.equal(nodes[0].children[0].attrs.x1 + shift, ++shown + 10)
      return true
    },
    hide() {
      hidden++
    },
    destroy() {
      disposed++
    },
  }))
  paint(10, 5, rowsAt(10))
  const n = writes(),
    handle = shape(0).children[2]
  for (let i = 11; i <= 25; i++) paint(i, 5, rowsAt(i), moving)
  assert.equal(writes(), n + 1)
  assert.equal(saved.attrs.display, 'none')
  assert.equal(shown, 15)
  svg.ownerDocument.elementFromPoint = (x, y) => {
    assert.equal(saved.hasAttribute('display'), false)
    assert.equal(x, 25)
    assert.equal(y, 10)
    return handle
  }
  const input = { clientX: 25, clientY: 10, target: {} }
  assert.equal(layer.target(input), handle)
  assert.equal(layer.offset(shape(0)), 15)
  assert.equal(hidden, 1)
  assert.equal(layer.target(input), input.target)
  layer.destroy()
  assert.equal(disposed, 1)
})

test('stopping a zoom restores the exact handles without requiring a click', async () => {
  let restored
  const done = new Promise((resolve) => {
    restored = resolve
  })
  const { paint, saved, shape, layer } = setup(() => ({
    show: () => true,
    hide: restored,
    destroy() {},
  }))
  paint(0, 5, rowsAt(0))
  paint(1, 6, rowsAt(1), moving)
  paint(2, 7, rowsAt(2), moving)
  assert.equal(saved.attrs.display, 'none')
  await done
  assert.equal(saved.hasAttribute('display'), false)
  assert.equal(shape(0).children[2].attrs.cx, '2')
  assert.equal(layer.offset(shape(0)), 0)
  layer.destroy()
})

test('small layers, unsupported tools, context loss and hiding drawings preserve real SVG behavior', () => {
  let starts = 0
  const { paint, layer, saved } = setup(() => ({
    show() {
      return ++starts === 1
    },
    hide() {},
    destroy() {},
  }))
  paint(0, 5, rowsAt(0).slice(0, 7), moving)
  paint(0, 5, [...rowsAt(0), { type: 'path' }], moving)
  assert.equal(starts, 0)
  assert.equal(saved.children.length, 175)
  paint(0, 5, rowsAt(0), moving)
  assert.equal(saved.attrs.display, 'none')
  paint(3, 5, rowsAt(3), moving)
  assert.equal(saved.hasAttribute('display'), false)
  assert.equal(saved.children.length, 174)
  layer.clear()
  assert.equal(saved.children.length, 0)
  layer.destroy()
})

test('sustained scrolling accelerates crowded layers and pointer hover immediately restores hit targets', () => {
  const { paint, saved, shape, layer } = setup(() => ({
    show: () => true,
    hide() {},
    destroy() {},
  }))
  const burst = { ...moving, burst: true, fast: false }
  paint(0, 5, rowsAt(0))
  const handle = shape(0).children[2]
  paint(15, 5, rowsAt(15), burst)
  paint(32, 5, rowsAt(32), burst)
  assert.equal(saved.attrs.display, 'none')
  layer.resumeHover()
  assert.equal(saved.hasAttribute('display'), false)
  assert.equal(shape(0).children[2], handle)
  assert.equal(Number(handle.attrs.cx) + layer.offset(shape(0)), 32)
  paint(34, 5, rowsAt(34), resizing)
  layer.resumeHover()
  assert.equal(saved.attrs.display, 'none')
  paint(40, 5, rowsAt(40))
  assert.equal(saved.hasAttribute('display'), false)
  layer.destroy()
})

test('lighter scrolls keep SVG handles until the user opts in to fast preview', () => {
  const { paint, saved, layer } = setup(() => ({ show: () => true, hide() {}, destroy() {} }))
  const rows = rowsAt(0).slice(0, 60)
  paint(0, 5, rows)
  paint(0, 6, rows, { ...moving, burst: true, fast: false })
  assert.equal(saved.hasAttribute('display'), false)
  paint(0, 7, rows, { ...moving, burst: true, fast: true })
  assert.equal(saved.attrs.display, 'none')
  layer.destroy()
})
