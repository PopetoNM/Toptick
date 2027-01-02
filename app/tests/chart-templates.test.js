import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activeChartTemplate,
  barInk,
  applyChartTemplate,
  chartColors,
  chartTemplates,
} from '../src/chart-templates.js'
import { light, night, paletteFor, themeKey } from '../src/preferences.js'

const preset = (id) => chartTemplates.find((item) => item.id === id)

function brightness(color) {
  const [r, g, b] = color
    .slice(1)
    .match(/../g)
    .map((hex) => {
      const n = parseInt(hex, 16) / 255
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
    })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a, b) {
  const ratio = (brightness(a) + 0.05) / (brightness(b) + 0.05)
  return Math.max(ratio, 1 / ratio)
}

test('twenty unique light and dark charts expose all the visual controls', () => {
  assert.equal(chartTemplates.length, 20)
  assert.equal(chartTemplates.filter(({ style }) => style.dark).length, 10)
  for (const key of ['id', 'title'])
    assert.equal(new Set(chartTemplates.map((item) => item[key])).size, 20)
  const candles = new Set()
  for (const { title, style } of chartTemplates) {
    candles.add([style.bg, style.up, style.down].join())
    assert.notEqual(style.up, style.down, title)
    assert.equal(style.dark, brightness(style.bg) < 0.18, title)
    for (const key of chartColors) assert.match(style[key], /^#[a-f0-9]{6}$/, title + ' ' + key)
    for (const key of ['borders', 'showWicks', 'gridH', 'gridV'])
      assert.equal(typeof style[key], 'boolean', title + ' ' + key)
    assert.deepEqual(
      Object.keys(style).sort(),
      [...chartColors, 'dark', 'borders', 'showWicks', 'gridH', 'gridV'].sort(),
    )
  }
  assert.equal(candles.size, 20)
})

test('chart text and lines remain legible on every canvas, including hollow candles', () => {
  for (const { title, style } of chartTemplates) {
    const visible = (key, minimum) =>
      assert.ok(contrast(style[key], style.bg) >= minimum, title + ' ' + key)
    for (const key of ['axis', 'ink', 'drawing']) visible(key, 4.5)
    for (const key of ['accent', 'cross', 'borderUp', 'borderDown', 'wickUp', 'wickDown'])
      visible(key, 3)
    if (!style.borders) for (const key of ['up', 'down']) visible(key, 3)
    assert.notEqual(style.grid, style.bg)
  }
})

test('OHLC strokes contrast without changing the preset or filling hollow candles', () => {
  for (const { title, style } of chartTemplates) {
    const before = { ...style }
    for (const up of [true, false]) {
      const color = barInk(style, up)
      assert.ok(contrast(color, style.bg) >= 3, title)
      if (style[up ? 'up' : 'down'] === style.bg)
        assert.equal(color, style[up ? 'borderUp' : 'borderDown'], title)
    }
    assert.deepEqual(style, before)
  }
  assert.equal(barInk({ bg: '#ffffff', up: '#FFFFFF', borderUp: '#333333' }, true), '#333333')
})

test('Plamen and Toptick Night match the built-in day and night defaults', () => {
  for (const [id, base] of [
    ['plamen', light],
    ['toptick-night', night],
  ]) {
    const template = preset(id)
    assert.deepEqual(paletteFor(applyChartTemplate({}, template)), base)
    assert.equal(template.style.borders, !template.style.dark)
    assert.equal(template.style.gridH, false)
    assert.equal(template.style.gridV, false)
  }
  const plamen = preset('plamen').style
  assert.equal(plamen.up, '#388e3c')
  assert.equal(plamen.bg, '#ffffff')
  for (const key of ['down', 'borderUp', 'borderDown', 'wickUp', 'wickDown'])
    assert.equal(plamen[key], '#000000')
  const mono = preset('ict-mono').style
  assert.equal(mono.up, mono.bg)
  assert.notEqual(mono.borderUp, mono.bg)
  for (const id of ['colorblind-light', 'colorblind-dark']) {
    const { up, down } = preset(id).style
    assert.ok(parseInt(up.slice(-2), 16) > parseInt(up.slice(1, 3), 16))
    assert.ok(parseInt(down.slice(1, 3), 16) > parseInt(down.slice(-2), 16))
  }
})

test('a preview updates only the selected palette and visual flags, leaving the session untouched', () => {
  const session = {
    dark: false,
    dayColors: { bg: '#eeeeee', gain: '#175817' },
    nightColors: { bg: '#141414', loss: '#e96060' },
    zone: 'Sofia',
    topMargin: 17,
    fontSize: 13,
    crossStyle: 0,
    lastStyle: -1,
    dataWicks: true,
    hideFills: true,
    account: { trades: [{ id: 9 }] },
    drawings: [{ type: 'line', color: '#bd21ac' }],
    templates: { chart: [] },
  }
  const before = structuredClone(session)
  for (const template of chartTemplates) {
    // The form contains nonvisual controls too. They must never be treated as colors.
    const result = applyChartTemplate(session, {
      style: { ...template.style, topMargin: 0, dataWicks: false },
    })
    const key = themeKey(template.style)
    const expected = structuredClone(before)
    for (const field of chartColors) expected[key][field] = template.style[field]
    for (const field of ['dark', 'borders', 'showWicks', 'gridV', 'gridH'])
      expected[field] = template.style[field]
    assert.deepEqual(result, expected)
    assert.equal(result.account, session.account)
    assert.equal(result.drawings, session.drawings)
    assert.notEqual(result[key], session[key])
    assert.equal(paletteFor(result).zone, template.style.zone)
    assert.equal(result.zone, 'Sofia')
  }
  assert.deepEqual(session, before)
})

test('day and night choices survive switching and save round trips', () => {
  const dark = applyChartTemplate({}, preset('midnight'))
  const next = applyChartTemplate(dark, preset('paper'))
  const stored = JSON.parse(JSON.stringify(next))
  assert.equal(paletteFor(stored).bg, preset('paper').style.bg)
  assert.deepEqual(paletteFor({ ...stored, dark: true }), paletteFor(dark))
  assert.equal(stored.dark, false)
})

test('active selection follows the draft, with saved and legacy templates taking precedence', () => {
  const template = preset('classic-light')
  const draft = { ...template.style, fontSize: 12, rightBars: 14 }
  const saved = { title: 'Favorite', style: structuredClone(draft) }
  const legacy = structuredClone(saved)
  delete legacy.style.dark
  delete legacy.style.ink
  assert.equal(activeChartTemplate(draft, []), template)
  assert.equal(activeChartTemplate(draft, [saved]), saved)
  assert.equal(activeChartTemplate(draft, [legacy]), legacy)
  assert.equal(activeChartTemplate({ ...draft, rightBars: 22 }, [saved]), template)
  assert.equal(activeChartTemplate({ ...draft, wickDown: '#123456' }, [saved]), undefined)
  assert.equal(activeChartTemplate({ ...draft, gridH: false }, []), undefined)
})

test('older saved templates recover opposite-theme text without changing the saved copy', () => {
  for (const id of ['classic-light', 'midnight']) {
    const { dark, ink, ...style } = preset(id).style
    const saved = structuredClone(style)
    const result = applyChartTemplate({ dark: !dark }, { style })
    assert.equal(result.dark, dark)
    assert.equal(paletteFor(result).bg, style.bg)
    assert.ok(contrast(paletteFor(result).ink, style.bg) >= 4.5)
    assert.deepEqual(style, saved)
  }
})
