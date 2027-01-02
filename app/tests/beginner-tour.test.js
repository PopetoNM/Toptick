import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tourButton, tourPosition } from '../src/beginner-tour.js'
import { settingsPage } from '../src/workspace-settings.js'

test('all workspace settings tabs offer a single opt-in tour action', () => {
  assert.match(tourButton, /type="button".*data-do="beginnerTour".*aria-haspopup="dialog"/)
  for (const tab of ['Markets', 'Appearance', 'General']) {
    const prefs = {}
    const html = settingsPage(tab, prefs, { items: [] }, {}, {})
    assert.equal(html.split(tourButton).length, 2, tab)
    assert.deepEqual(prefs, {})
  }
})

const card = { width: 336, height: 224 }
test('the tour leaves edge controls and floating replay controls fully visible', () => {
  for (const [width, height] of [
    [930, 540],
    [1366, 768],
    [1920, 1080],
  ]) {
    for (const [left, top, w, h] of [
      [0, 0, 52, 51],
      [width - 100, 8, 92, 40],
      [0, 300, 36, 36],
      [width - 42, 150, 42, 36],
      [width / 2 - 200, height - 52, 400, 48],
      [width / 2 - 200, 66, 400, 48],
      [width / 2 - 18, height / 2 - 18, 36, 36],
    ]) {
      const rect = { left, top, right: left + w, bottom: top + h }
      const [x, y] = tourPosition(rect, card, width, height)
      assert.ok(x >= 12 && y >= 12)
      assert.ok(x + card.width <= width - 12 && y + card.height <= height - 12)
      assert.ok(
        x >= rect.right + 4 ||
          x + card.width <= left - 4 ||
          y >= rect.bottom + 4 ||
          y + card.height <= top - 4,
      )
    }
  }
})

test('tour tips stay alongside the drawing and journal toolbars', () => {
  const left = { left: 3, top: 300, right: 37, bottom: 334 }
  const right = { ...left, left: 1322, right: 1360 }
  assert.ok(tourPosition(left, card, 1366, 768)[0] > left.right)
  assert.ok(tourPosition(right, card, 1366, 768)[0] + card.width < right.left)
})
