import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appearance,
  styleOf,
  remembersStyle,
  rememberStyle,
  toolStyle,
  styled,
  labelPoint,
  nearestHandle,
  visibleAt,
} from '../src/drawing-style.js'
import { light, night, paletteFor } from '../src/preferences.js'

test('light candles use independent black borders and wicks on white', () => {
  assert.deepEqual(
    ['bg', 'up', 'down', 'borderUp', 'borderDown', 'wickUp', 'wickDown'].map((k) => light[k]),
    ['#ffffff', '#388e3c', ...Array(5).fill('#000000')],
  )
  assert.equal(paletteFor({ dayColors: { wickUp: '#123456' } }).borderUp, '#000000')
  assert.equal(paletteFor({ dark: true }).bg, night.bg)
})
test('overlapping enlarged targets resolve to the nearest handle with stable offset', () => {
  const handle = (id, x, y) => ({
    dataset: { handle: id },
    getAttribute: (key) => (key === 'cx' ? x : y),
  })
  const nodes = [handle('a', 100, 55), handle('b', 109, 54)]
  assert.deepEqual(nearestHandle(nodes, 102, 50), { id: 'a', dx: 2, dy: -5 })
  assert.equal(nearestHandle(nodes, 108, 52).id, 'b')
  assert.equal(nearestHandle(nodes, 122, 54).id, 'b')
  assert.equal(nearestHandle(nodes, 123, 54), undefined)
})
test('template round-trip excludes geometry, caption, session state, and independent position risk', () => {
  const preset = {
    color: '#121212',
    dash: 'dashed',
    levels: [0, 0.5, 1],
    text: 'do not copy',
    symbol: 'MNQ',
    fixed: true,
    a: { t: 9, v: 75 },
    reward: 100,
    hidden: true,
    exclude: ['Seconds'],
  }
  const style = styleOf(preset)
  preset.levels.pop()
  assert.deepEqual(style, { color: '#121212', dash: 'dashed', levels: [0, 0.5, 1] })
  const d = {
    symbol: 'MES',
    type: 'line',
    text: 'FVG',
    a: { t: 1, v: 90 },
    b: { t: 2, v: 88 },
    color: '#555555',
    size: 22,
  }
  const result = styled(d, style)
  assert.equal(result.size, undefined)
  assert.deepEqual(styled(result, {}), { symbol: 'MES', type: 'line', text: 'FVG', a: d.a, b: d.b })
  assert.equal(d.size, 22)
})
test('zone labels center inside reversed corners and honor custom text color', () => {
  const d = { type: 'rect', text: 'Hourly gap', textColor: '#aa1155' }
  const style = appearance(d, light)
  assert.equal(style.textColor, '#aa1155')
  assert.equal(style.opacity, 38)
  assert.deepEqual(labelPoint(d, style, [290, 120], [100, 80], 500, 500), {
    left: 195,
    top: 100,
    anchor: 'middle',
    half: 0,
    angle: 0,
  })
})
test('trend labels remain upright in either drag direction', () => {
  const d = { type: 'line', text: 'Liquidity' }
  const style = appearance(d, light)
  const ab = labelPoint(d, style, [120, 180], [240, 60], 500, 500)
  const ba = labelPoint(d, style, [240, 60], [120, 180], 500, 500)
  assert.equal(ab.angle, -45)
  assert.deepEqual(ab, ba)
  assert.equal(labelPoint(d, { ...style, rotate: false }, [120, 180], [240, 60], 500, 500).angle, 0)
})
test('visibility applies across intervals, without changing manual hide', () => {
  const d = { exclude: ['Seconds', 'Months'] }
  for (const t of [1, 5, 15, 30, 2592000]) assert.equal(visibleAt(d, t), false)
  for (const t of [60, 300, 3600, 14400, 86400, 604800]) assert.equal(visibleAt(d, t), true)
  assert.equal(visibleAt({ ...d, hidden: true }, 60), false)
})

test('remembered defaults persist per tool across sessions and restarts, including an explicit reset', () => {
  const first = { toolDefaults: { line: { weight: 2 }, rect: { opacity: 43 } } }
  const next = { drawings: [] }
  const db = { items: [next, first] }
  assert.equal(toolStyle(db, next, 'line').weight, 2)
  const line = {
    type: 'line',
    weight: 3,
    dash: 'dotted',
    color: '#2962ff',
    extendRight: true,
    text: 'Entry',
    a: { t: 1, v: 7 },
    fixed: true,
  }
  rememberStyle(db, line)
  const saved = JSON.parse(JSON.stringify(db))
  const style = { weight: 3, dash: 'dotted', color: '#2962ff', extendRight: true }
  assert.deepEqual(toolStyle(saved, first, 'line'), style)
  assert.deepEqual(toolStyle(saved, next, 'line'), style)
  assert.deepEqual(toolStyle(saved, next, 'rect'), { opacity: 43 })
  assert.deepEqual(first.toolDefaults.line, { weight: 2 })
  rememberStyle(saved, styled(line, {}))
  assert.deepEqual(toolStyle(saved, first, 'line'), {})
})
test('style recall never aliases nested settings and respects a saved opt-out for just one tool', () => {
  const db = { items: [] }
  const fib = { type: 'fib', levels: [0, 0.5, 1] }
  rememberStyle(db, fib)
  fib.levels.pop()
  toolStyle(db, {}, 'fib').levels.shift()
  rememberStyle(db, fib, false)
  const saved = JSON.parse(JSON.stringify(db))
  assert.equal(remembersStyle(saved, 'fib'), false)
  assert.equal(remembersStyle(saved, 'rect'), true)
  rememberStyle(saved, { type: 'fib', levels: [1, 2] })
  assert.deepEqual(toolStyle(saved, {}, 'fib').levels, [0, 0.5, 1])
  rememberStyle(saved, fib, true)
  assert.deepEqual(toolStyle(saved, {}, 'fib').levels, [0, 0.5])
  rememberStyle(saved, { type: 'profile', flow: { follow: false, palette: { poc: '#abcdff' } } })
  toolStyle(saved, {}, 'profile').flow.palette.poc = 'red'
  assert.equal(toolStyle(saved, {}, 'profile').flow.palette.poc, '#abcdff')
})
