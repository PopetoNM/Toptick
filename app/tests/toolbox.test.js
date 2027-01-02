import test from 'node:test'
import assert from 'node:assert/strict'
import { tools, groups, rememberTool, favoriteTools, toolMenu, toolbox } from '../src/toolbox.js'
import { parseLevels, paletteFor } from '../src/preferences.js'
test('all drawings are reachable once, pinned independently and remembered by group', () => {
  const s = {},
    items = Object.values(groups).flatMap(([, ...keys]) => keys)
  assert.deepEqual(
    items.slice().sort(),
    Object.keys(tools)
      .filter((k) => k !== 'cursor')
      .sort(),
  )
  const icon = (id) => id
  const menu = toolMenu('all', s, 'cursor', icon)
  for (const key of items) {
    assert.ok(menu.includes('data-do="draw-' + key + '"'))
    assert.ok(menu.includes('data-do="pin-' + key + '"'))
  }
  rememberTool(s, 'hray')
  rememberTool(s, 'triangle')
  assert.ok(toolbox(s, 'lines', icon, icon).includes('hray'))
  assert.ok(toolbox(s, 'shapes', icon, icon).includes('triangle'))
  s.pinnedTools = ['triangle']
  assert.deepEqual(favoriteTools(s), ['triangle'])
  assert.equal(favoriteTools({}).length, 10)
})
test('Fibonacci editing accepts extensions, deduplicates and refuses invalid data', () => {
  assert.deepEqual(parseLevels('1, 0, -.618, .618, 1, 1.618'), [-0.618, 0, 0.618, 1, 1.618])
  for (const raw of ['', 'a,b', '1', '1,1', 'Infinity,0', '1,0,101'])
    assert.throws(() => parseLevels(raw))
})
test('palette overrides stay with the selected theme', () => {
  const s = { dayColors: { bg: '#eeeeee' }, nightColors: { bg: '#111111' } }
  assert.equal(paletteFor(s).bg, '#eeeeee')
  assert.equal(paletteFor({ ...s, dark: true }).bg, '#111111')
})
