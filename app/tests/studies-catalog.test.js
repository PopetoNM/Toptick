import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, groups, commonStudies } from '../src/studies/catalog.js'
import { normalize, matchStudy } from '../src/studies/search.js'
import { warmSessions } from '../src/studies/history.js'
import { runner } from '../src/studies/stream.js'

test('each local study has a stable, unique searchable identity and a valid range and output shape', () => {
  const names = new Set()
  const all = Object.entries(catalog)
  assert.ok(all.length >= 1000)
  assert.equal(
    all.length,
    groups.reduce((n, g) => n + g.count, 0),
  )
  for (const [type, { study, family, name, settings }] of all) {
    assert.match(type, /^lib-[a-z]+-[a-z0-9-]+$/)
    assert.equal(type, 'lib-' + family + '-' + study.id)
    const key = normalize(name)
    assert.ok(key && !names.has(key), name)
    names.add(key)
    assert.ok(study.help.trim().length > 10, type)
    assert.equal(typeof study.calc, 'function', type)
    if (study.period) {
      assert.ok(
        Number.isInteger(study.period) &&
          study.period >= (study.min ?? 2) &&
          study.period <= (study.max ?? 250),
        type,
      )
    }
    assert.equal(
      Object.keys(settings).length,
      (study.histogram ? 2 : (study.lines?.length ?? 1)) + Number(!!study.period),
      type,
    )
    assert.equal(matchStudy(key)({ name, categories: [] }), 5)
  }
})
test('warmup merges only the revealed, non-overlapping history before chart start', () => {
  const row = (t, x) => [t, x * 100, x * 100, x * 100, x * 100, 1]
  const history = {
    feed: new Float64Array(
      [row(120, 12), row(121, 13), row(300, 14), row(600, 15), row(601, 9900)].flat(),
    ),
    minutes: new Float64Array([row(0, 10), row(60, 11), row(120, 900), row(300, 901)].flat()),
  }
  const result = []
  warmSessions((b) => result.push(b), history, 300, 600, 'MNQ', {}, 20)
  assert.deepEqual(result, [
    { time: 0, open: 10, high: 13, low: 10, close: 13, volume: 4 },
    { time: 300, open: 14, high: 14, low: 14, close: 14, volume: 1 },
  ])
  const seconds = []
  warmSessions((b) => seconds.push(b.time), history, 1, 300, 'MNQ', {}, 20)
  assert.deepEqual(seconds, [120, 121])
})
test('pivot calculation includes the full prior trading day on a short visible chart', () => {
  const start = Date.UTC(2026, 1, 2, 18) / 1000,
    first = start + 86400 + 60 * 240
  const rows = []
  for (let i = 0; i < 60 * 48; i++) {
    if (i >= 23 * 60 && i < 24 * 60) continue
    const x = i < 24 * 60 ? 100 : 500
    rows.push(start + 60 * i, x * 100, (x + 6) * 100, (x - 3) * 100, x * 100, 10)
  }
  const { study } = catalog['lib-sessions-floor']
  const read = runner(study)
  warmSessions(read, { feed: Float64Array.from(rows) }, 60, first, 'MNQ', study)
  assert.deepEqual(
    read({ time: first, open: 500, high: 502, low: 490, close: 500, volume: 10 }),
    [101, 105, 96, 110, 92],
  )
})

test('common indicator shortcut keeps resolved library references', () => {
  const keys = [...commonStudies].filter((k) => k.startsWith('lib-'))
  assert.ok(keys.length > 40)
  for (const key of keys) assert.ok(catalog[key], key)
})
