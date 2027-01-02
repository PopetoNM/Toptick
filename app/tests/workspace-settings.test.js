import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appearance,
  changePreference,
  marketVisible,
  setVisibility,
  usesMarket,
  settingsPage,
  stylesPanel,
} from '../src/workspace-settings.js'

test('appearance changes survive serialization and do not reset market and journal preferences', () => {
  const prefs = { monday: true, autoJournal: true, hiddenMarkets: ['NQ'] }
  for (const [key, value] of Object.entries({
    theme: 'midnight',
    layout: 'gallery',
    accent: 'rose',
    textSize: 'large',
    previewTheme: 'chart',
  })) {
    assert.ok(changePreference(prefs, key, value))
    assert.equal(appearance(JSON.parse(JSON.stringify(prefs)))[key], value)
  }
  for (const key of ['notes', 'prices', 'levels', 'tags', 'compact']) {
    changePreference(prefs, key)
    assert.equal(appearance(prefs)[key], !appearance()[key])
  }
  changePreference(prefs, 'reset')
  assert.deepEqual(appearance(prefs), appearance())
  assert.deepEqual(prefs.hiddenMarkets, ['NQ'])
  assert.equal(prefs.monday, true)
  assert.equal(prefs.autoJournal, true)
})
test('untrusted settings stay inside the palette and never become markup', () => {
  const prefs = {
    theme: 'constructor',
    textSize: 'invalid',
    layout: ['row'],
    accent: '<img>',
    hiddenMarkets: 'MES',
  }
  assert.deepEqual(appearance(prefs), appearance())
  assert.deepEqual(appearance(null), appearance())
  assert(!stylesPanel(prefs).includes('<img>'))
  assert(!changePreference(prefs, '__proto__', 'rose'))
  assert(!changePreference(prefs, 'layout', '__proto__'))
  assert(marketVisible(prefs, 'MES-60'))
})
test('a hidden micro removes paired and single intervals, but cannot leave an empty local picker', () => {
  const p = {}
  assert(setVisibility(p, 'MES', false))
  for (const id of ['pair-1', 'pair-60', 'MES-1', 'MES-60']) assert(!marketVisible(p, id))
  assert(!setVisibility(p, 'MNQ', false))
  assert(marketVisible(p, 'MNQ-60'))
  assert(!setVisibility(p, 'NOTREAL', true))
  assert(setVisibility(p, 'MES', true))
  assert(marketVisible(p, 'pair-1'))
  assert(setVisibility(p, 'NQ', false))
  assert(!marketVisible(p, 'NQ-1'))
  assert(!marketVisible(p, 'NQ-60'))
  assert(marketVisible(p, 'MNQ-1'))
})
test('download removal respects saved and restorable replays, separately from tick history', () => {
  const db = {
    items: [{ source: 'NQ-1' }, { source: 'ES-60' }],
    deleted: [{ item: { source: 'NQ-60' } }],
  }
  const entry = { rows: 1234, days: { 20300: [], 20301: [] } }
  const catalog = { 'ES-60': entry, 'NQ-60': entry, 'EURGBP-60': { ...entry, recoveryOnly: true } }
  const view = () => settingsPage('Markets', {}, db, catalog, { supported: true })
  assert(usesMarket(db, 'ES-60'))
  assert(usesMarket(db, 'NQ-60'))
  assert(!view().includes('EURGBP'))
  assert.match(view(), /data-market="ES" data-op="remove" disabled/)
  assert.match(view(), /data-market="NQ" data-op="remove" disabled/)
  db.deleted = []
  assert(!usesMarket(db, 'NQ-60'))
  assert.doesNotMatch(view(), /data-market="NQ" data-op="remove" disabled/)
  assert.doesNotMatch(view(), /data-op="delete"/)
})
test('only the selected download is confirmed and service messages are escaped', () => {
  const ui = settingsPage(
    'Markets',
    {},
    { items: [] },
    { 'ES-60': { rows: 100 }, 'NQ-60': { rows: 100 } },
    { supported: true, confirm: 'ES', symbol: 'ES', note: '<img src=oops>' },
  )
  assert.match(ui, /data-market="ES" data-op="delete"/)
  assert.doesNotMatch(ui, /data-market="NQ" data-op="delete"/)
  assert.doesNotMatch(ui, /<img/)
  assert.match(ui, /&lt;img/)
})
