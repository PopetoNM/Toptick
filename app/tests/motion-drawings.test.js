import test from 'node:test'
import assert from 'node:assert/strict'
import { motionSurface, paintShapes } from '../src/motion-drawings.js'

function recorder() {
  const calls = []
  const ctx = new Proxy(
    {},
    {
      get(obj, key) {
        if (key in obj) return obj[key]
        return (...args) => {
          calls.push([key, ...args])
        }
      },
    },
  )
  return { calls, ctx }
}
const group = (attrs, ...children) => ({ tag: 'g', attrs, children })
const label = (text) => ({
  tag: 'text',
  attrs: { x: 1, y: 2, fill: '#fff', 'font-size': 14, 'text-anchor': 'middle' },
  text,
})
const rect = (fill) => ({ tag: 'rect', attrs: { x: 1, y: 2, width: 7, height: 9, fill } })
const line = (stroke) => ({
  tag: 'line',
  attrs: { x1: 5, y1: 6, x2: 7, y2: 8, stroke, 'stroke-width': 1, 'stroke-dasharray': '4 5' },
})
test('motion paints stops, targets, progress and always-visible stats without interactive ghosts', () => {
  const { ctx, calls } = recorder()
  paintShapes(
    ctx,
    [
      group(
        { class: 'shape' },
        group({ 'data-zone': 'stop' }, rect('#f003')),
        group({ 'data-zone': 'target' }, rect('#0f03')),
        group({ 'data-progress': 'open' }, line('#999')),
        line('transparent'),
        { ...rect('#fff'), attrs: { ...rect('#fff').attrs, class: 'knot' } },
        group({ class: 'plan-stats' }, label('hover only')),
        group(
          { class: 'plan-stats always' },
          group({ class: 'readout', transform: 'translate(4 5) scale(0.75)' }, label('target')),
        ),
      ),
    ],
    '#000',
  )
  const of = (k) => calls.filter(([kind]) => kind === k)
  assert.equal(of('fill').length, 2)
  assert.equal(of('stroke').length, 1)
  assert.deepEqual(of('setLineDash'), [['setLineDash', [4, 5]]])
  assert.deepEqual(of('fillText'), [['fillText', 'target', 1, 2]])
  assert.deepEqual(of('strokeText'), [])
  assert.deepEqual(of('translate'), [['translate', 4, 5]])
  assert.deepEqual(of('scale'), [['scale', 0.75, 0.75]])
  assert.equal(of('restore').length, of('save').length)
})
test('box captions and Fibonacci labels keep the paper outline, rotation and literal text', () => {
  const { ctx, calls } = recorder()
  paintShapes(
    ctx,
    [
      group(
        { class: 'shape gap-box' },
        group(
          {
            class: 'caption',
            transform: 'translate(-8 9) rotate(90)',
            style: 'font-style:italic;font-weight:700',
          },
          label('<my note>'),
        ),
      ),
      group({ class: 'shape' }, group({ transform: 'translate(10 5)' }, label('0.618'))),
      group(
        { class: 'shape' },
        group({ class: 'caption', transform: 'translate(5 6) rotate(0)' }, label('line')),
      ),
    ],
    '#37393a',
  )
  assert.deepEqual(
    calls.filter(([op]) => op === 'strokeText').map((v) => v[1]),
    ['<my note>', '0.618'],
  )
  assert.deepEqual(
    calls.find(([op]) => op === 'rotate'),
    ['rotate', Math.PI / 2],
  )
  assert.equal(ctx.strokeStyle, '#37393a')
  assert.equal(ctx.textAlign, 'center')
})
test('motion uses chart pixels at Retina resolution and releases the surface on teardown', () => {
  const { ctx, calls } = recorder()
  const canvas = { style: {}, getContext: () => ctx }
  let removed = false
  const host = {
    style: {},
    setAttribute(key, v) {
      this[key] = v
    },
    append(n) {
      assert.equal(n, canvas)
    },
    remove() {
      removed = true
    },
  }
  const doc = {
    defaultView: { devicePixelRatio: 2 },
    createElementNS: () => host,
    createElement: () => canvas,
  }
  const over = {}
  const overlay = {
    ownerDocument: doc,
    insertBefore(n, before) {
      assert.equal(n, host)
      assert.equal(before, over)
    },
  }
  const surface = motionSurface(overlay, over)
  assert.equal(host['pointer-events'], 'none')
  assert.equal(surface.show([], 8, { width: 820, height: 628 }), true)
  assert.deepEqual([canvas.width, canvas.height], [1640, 1256])
  assert.deepEqual(calls.slice(1, 4), [
    ['setTransform', 2, 0, 0, 2, 0, 0],
    ['clearRect', 0, 0, 820, 628],
    ['translate', 8, 0],
  ])
  assert.equal(surface.show([], 0, { width: 7200, height: 4000 }), true)
  assert.ok(canvas.width * canvas.height < 12100000)
  surface.hide()
  assert.equal(host.style.display, 'none')
  surface.destroy()
  assert.equal(removed, true)
  assert.equal(canvas.width, 0)
})
