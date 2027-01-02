import test from 'node:test'
import assert from 'node:assert/strict'
import { readableColor, readableGuide } from '../src/contrast.js'
import { appearance, drawingPaint, styleOf } from '../src/drawing-style.js'
import { structureMarkup } from '../src/structure-overlay.js'

// Check the rounded CSS output independently, including partially transparent
// study lines and the actual fill underneath a caption.
const channels = (color) =>
  color
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16))
function over(color, bg) {
  const [r, g, b, alpha = 255] = channels(color)
  const paper = channels(bg)
  return (
    '#' +
    [r, g, b]
      .map((c, i) =>
        Math.round((alpha * c + (255 - alpha) * paper[i]) / 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
function luminance(color) {
  const [r, g, b] = channels(color)
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05
  return Math.max(x / y, y / x)
}
function check(color, bg, minimum = 4.5) {
  assert.match(color, /^#[a-f\d]{6}$/i)
  const ratio = contrast(color, bg)
  assert.ok(ratio >= minimum, color + ' on ' + bg + ' gave ' + ratio + ', expected ' + minimum)
}

test('line and label thresholds are independent and readable swatches stay exact', () => {
  const colors = [
    '#000000',
    '#101111',
    '#757575',
    '#777777',
    '#eeeEfF',
    '#ffffff',
    '#009980',
    '#f23645',
    '#2962ff',
    '#ffd800',
    '#6a55cb',
  ]
  for (const bg of colors)
    for (const color of colors)
      for (const min of [3, 4.5]) {
        const actual = readableColor(color, bg, min)
        check(actual, bg, min)
        if (contrast(color, bg) >= min) assert.equal(actual, color)
      }
  assert.equal(readableColor('#009980', '#fff', 3), '#009980')
  assert.match(readableColor('#009980', '#fff'), /^#00[\da-f]{4}$/)
  assert.equal(readableColor('#777777', '#fff'), '#767676')
  assert.equal(readableColor('#777777', '#fff', 3), '#777777')
})

test('shorthand and translucent saved colors normalize to safe opaque CSS hex', () => {
  assert.equal(readableColor('#abc', '#000'), '#aabbcc')
  assert.equal(readableColor('white', '#000'), '#ffffff')
  assert.equal(readableColor('#fff8', 'black'), '#888888')
  assert.equal(readableColor('#ffffff80', '#000000'), '#808080')
  for (const value of [undefined, null, 12, {}, '', 'invalid', '#12', '#fffg', '#00000000']) {
    check(readableColor(value, '#000'), '#000000')
    check(readableColor(value, '#fff'), '#ffffff')
  }
  assert.equal(readableColor('#777', '#aaa', 21), '#000000')
})

test('faded study guides preserve hue and only raise opacity as far as required', () => {
  const bg = '#ffffff'
  assert.equal(readableGuide('#177469', bg, 0xbf, 3), '#177469bf')
  const line = readableGuide('#177469', bg, 0x20, 3)
  assert.equal(line.slice(0, 7), '#177469')
  const alpha = channels(line)[3]
  assert.ok(alpha > 0x20 && alpha < 255)
  check(over(line, bg), bg, 3)
  assert.ok(contrast(over('#177469' + (alpha - 1).toString(16), bg), bg) < 3)
})

test('rendering saved drawings on multiple backgrounds never changes editor or template values', () => {
  for (const type of [
    'text',
    'callout',
    'line',
    'ray',
    'horizontal',
    'price',
    'fib',
    'path',
    'brush',
    'highlighter',
  ]) {
    const d = Object.freeze({
      type,
      text: 'Entry',
      color: '#151515',
      textColor: '#222222',
      weight: 2,
      dash: 'dashed',
    })
    const before = styleOf(d)
    const light = Object.freeze({ bg: '#ffffff' })
    const original = appearance(d, light)
    assert.deepEqual(drawingPaint(d, light), original)
    const dark = drawingPaint(d, { bg: '#151515' })
    check(dark.color, '#151515', 3)
    check(dark.textColor, '#151515')
    assert.deepEqual(drawingPaint(d, light), original)
    assert.deepEqual(appearance(d, { bg: '#151515' }), original)
    assert.deepEqual(styleOf(d), before)
  }
})

test('gap labels and midpoints use the effective fill while outside labels use the chart', () => {
  for (const bg of ['#ffffff', '#000000']) {
    const fill = bg === '#ffffff' ? '#000000' : '#ffffff'
    for (const opacity of [0, 38, 65, 100]) {
      const d = Object.freeze({
        type: 'rect',
        text: 'FVG',
        color: bg,
        fill,
        opacity,
        textColor: fill,
        middle: true,
        midColor: fill,
      })
      const paint = drawingPaint(d, { bg })
      const inside = over(
        fill +
          Math.round((255 * opacity) / 100)
            .toString(16)
            .padStart(2, '0'),
        bg,
      )
      assert.equal(paint.opacity, opacity)
      assert.equal(paint.fill, fill)
      check(paint.textColor, inside)
      check(paint.midColor, inside, 3)
      check(paint.color, bg, 3)
      assert.equal(drawingPaint({ ...d, valign: 'top' }, { bg }).textColor, fill)
    }
  }
})

test('plan zones stay distinct from the chart and retain badge text for per-badge contrast', () => {
  const d = Object.freeze({
    type: 'long',
    textColor: '#ffffff',
    color: '#ffffff',
    profitColor: '#ffffff',
    riskColor: '#ee0044',
    riskOpacity: 55,
  })
  const paint = drawingPaint(d, { bg: '#ffffff' })
  check(paint.color, '#ffffff', 3)
  check(paint.profitColor, '#ffffff', 3)
  assert.equal(paint.riskColor, d.riskColor)
  assert.equal(paint.riskOpacity, d.riskOpacity)
  assert.equal(paint.textColor, d.textColor)
})

function study(type, bg, dir, filled = false) {
  const spec = Object.freeze({ type, marks: 1, up: bg, down: bg, width: 1 })
  const event = Object.freeze({
    start: 5,
    end: 12,
    price: 90,
    tip: 115,
    dir,
    leader: 'MNQ',
    filled,
  })
  const lines = [],
    labels = [],
    boxes = []
  const markup = structureMarkup([{ spec, events: [event] }], {
    xAt: (i) => 10 * i,
    yAt: (v) => v,
    spacing: 10,
    width: 300,
    height: 200,
    palette: { bg },
    rows: [],
    stroke(x, y, u, v, color) {
      lines.push(color)
      return ''
    },
    box(x, y, u, v, fill, edge) {
      boxes.push({ fill, edge })
      return ''
    },
    text(x, y, name, color) {
      labels.push({ name, color })
      return ''
    },
    svg: () => '',
  })
  return { lines, labels, boxes, markup }
}

test('structure lines and captions remain visible even when both study swatches match the chart', () => {
  for (const bg of ['#ffffff', '#000000', '#767676'])
    for (const dir of [-1, 1]) {
      for (const type of ['smt', 'sweep', 'cisd']) {
        const { lines, labels } = study(type, bg, dir)
        check(lines[0], bg, 3)
        check(labels[0].color, bg)
      }
    }
})

test('FVG edges and dashed midpoint account for translucency, keeping filled zones quieter', () => {
  for (const bg of ['#000000', '#ffffff', '#74628d'])
    for (const filled of [false, true]) {
      const { lines, boxes, markup } = study('fvg', bg, 1, filled)
      assert.match(markup, /Bullish FVG/)
      const { fill, edge } = boxes[0]
      assert.equal(fill.slice(-2), filled ? '0d' : '1b')
      const inside = over(fill, bg)
      check(over(edge, inside), inside, filled ? 1.5 : 2)
      check(over(lines[0], inside), inside, filled ? 2 : 3)
    }
})
