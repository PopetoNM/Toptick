import test from 'node:test'
import assert from 'node:assert/strict'
import { readableColor } from '../src/contrast.js'
import { structureMarkup } from '../src/structure-overlay.js'

const signal = { start: 5, end: 10, price: 90, tip: 100, dir: 1, leader: 'MNQ' }
function layer(type, events = [signal], marks = 8) {
  return { spec: { type, marks, width: 1, up: '#009980', down: '#ee0044' }, events }
}
function draw(layers, view = {}) {
  const labels = []
  const markup = structureMarkup(layers, {
    xAt: (i) => 10 * i,
    yAt: (v) => v,
    spacing: 10,
    width: 300,
    height: 200,
    palette: { bg: '#ffffff' },
    rows: Array.from({ length: 31 }, () => ({ low: 100, high: 80 })),
    stroke: (x, y, u, v, color, width, dash) => '<line dash="' + dash + '"/>',
    box: () => '',
    svg: () => '',
    text(x, y, name, color) {
      labels.push({ x, y, name, color })
      return '<text>' + name + '</text>'
    },
    ...view,
  })
  return { labels, markup }
}

test('SMT keeps its contract label next to a long wick even when Sweep was added first', () => {
  const tall = { rows: Array.from({ length: 31 }, () => ({ low: 188, high: 10 })) }
  for (const layers of [
    [layer('smt'), layer('sweep')],
    [layer('sweep'), layer('smt')],
  ]) {
    const { labels } = draw(layers, tall)
    assert.equal(labels[0].name, 'SMT MNQ')
    assert.equal(labels[0].color, readableColor('#009980', '#ffffff'))
  }
  const both = draw([layer('sweep'), layer('smt', [{ ...signal, price: 100 }])])
  assert.equal(both.labels[0].name, 'SMT MNQ')
})
test('SMT at either price boundary flips to fit, with the bearish and bullish colors preserved', () => {
  const events = [
    { ...signal, tip: 199 },
    { ...signal, tip: 1, leader: 'MES', dir: -1 },
  ]
  const { labels } = draw([layer('smt', events)])
  assert.deepEqual(
    labels.map(({ name, color }) => [name, color]),
    [
      ['SMT MES', readableColor('#ee0044', '#ffffff')],
      ['SMT MNQ', readableColor('#009980', '#ffffff')],
    ],
  )
  for (const { y } of labels) assert.ok(y >= 14 && y <= 194)
})
test('pan and vertical zoom anchor SMT to the visible segment, ignoring offscreen lines', () => {
  const { labels, markup } = draw([
    layer('smt', [
      { ...signal, start: 12, end: 37, tip: 115 },
      { ...signal, start: -10, end: 4, price: 90, tip: -12, dir: -1 },
      { ...signal, start: -20, end: -1 },
      { ...signal, start: 27, end: 40, price: -80, tip: 80 },
    ]),
  ])
  assert.equal(labels.length, 2)
  assert.equal(markup.match(/data-structure="smt"/g).length, 2)
  for (const { x, y } of labels) assert.ok(x >= 35 && x <= 265 && y >= 14 && y <= 194)
})
test('crowded SMT labels clear the legend, stay separated and link back to pivots', () => {
  const events = Array.from({ length: 10 }, (_, i) => ({
    ...signal,
    start: i,
    end: 8 + i,
    tip: 102 + i,
  }))
  const reserved = [{ l: 0, r: 175, t: 0, b: 115 }]
  const { labels, markup } = draw([layer('smt', events, 10)], { reserved })
  assert.equal(labels.length, 10)
  assert.ok(markup.includes('dash="2 2"'))
  assert.equal(reserved.length, 1)
  for (const [i, { x, y, name }] of labels.entries()) {
    assert.equal(name, 'SMT MNQ')
    assert.ok(x - 31 >= 175 || y - 12 >= 115)
    for (const other of labels.slice(i + 1))
      assert.ok(Math.abs(other.x - x) >= 62 || Math.abs(other.y - y) >= 16)
  }
})
test('SMT keeps its letters if only a narrow slot fits and respects the visible marks limit', () => {
  const events = [signal, { ...signal, end: 11, leader: 'MES' }]
  const { labels, markup } = draw([layer('smt', events, 1)], {
    width: 55,
    xAt: (i) => i * 4,
    spacing: 4,
  })
  assert.deepEqual(
    labels.map((l) => l.name),
    ['SMT'],
  )
  assert.match(markup, /Bullish SMT MES/)
  assert.doesNotMatch(markup, /SMT MNQ/)
})

test('the maximum signal count fits on a compact pane with studies expanded', () => {
  const events = Array.from({ length: 50 }, (_, i) => ({
    ...signal,
    start: i - 3,
    end: i,
    dir: i % 2 ? 1 : -1,
    tip: 86 + (i % 3),
  }))
  const { labels } = draw([layer('smt', events, 50)], {
    xAt: (i) => i * 8,
    spacing: 8,
    width: 420,
    height: 158,
    reserved: [
      { l: 0, r: 400, t: 0, b: 45 },
      { l: 15, r: 140, t: 46, b: 94 },
    ],
  })
  assert.equal(labels.length, 50)
  for (const [i, { x, y, name }] of labels.entries()) {
    assert.equal(name, 'SMT')
    assert.ok(x >= 20 && x <= 400 && y >= 59 && y <= 152)
    for (const other of labels.slice(i + 1))
      assert.ok(Math.abs(other.x - x) >= 32 || Math.abs(other.y - y) >= 16)
  }
})
