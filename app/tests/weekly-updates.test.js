import test from 'node:test'
import assert from 'node:assert/strict'
import { weeklyUpdates } from '../src/weekly.js'
import { registerWeeklyNews, visibleNews, newsForDay } from '../src/news.js'

const day = 86400
const start = Date.UTC(2026, 11, 22) / 1000
const bars = [[start - day - 60, 2300000, 2300025, 2300000, 2300025, 35]]
const event = ['10:00', 'high', 'Release', '5%', '3%', '2%', 'calendar']
const news = { '2026-12-22': [event] }
test('native checks catch up once, then wait a week even after restart', async () => {
  let t = start,
    calls = 0,
    stored = {},
    applied = []
  const cfg = {
    clock: () => t,
    bridge: {
      postMessage: async (action) => {
        if (action !== 'load') {
          calls++
          stored = { bars, news, checked: t, next: t + 7 * day }
        }
        return JSON.stringify(stored)
      },
    },
    apply: (b, n) => applied.push([b, n]),
  }
  let u = weeklyUpdates(cfg)
  await u.check('load')
  assert.equal(applied.length, 0)
  await Promise.all([u.check(), u.check()])
  assert.equal(calls, 1)
  u = weeklyUpdates(cfg)
  await u.check('load')
  t += 7 * day - 1
  await u.check()
  assert.equal(calls, 1)
  t += 1
  await u.check()
  assert.equal(calls, 2)
  assert.deepEqual(applied.at(-1), [bars, news])
})
test('toggle and download exclude concurrent checks and honor the offline preference', async () => {
  let calls = 0,
    resolve
  const u = weeklyUpdates({
    bridge: {
      postMessage: async (action) => {
        calls++
        if (action === 'disable') return new Promise((r) => (resolve = r))
        if (action === 'enable') return true
        return JSON.stringify({ news })
      },
    },
    apply: () => {},
  })
  const disabled = u.setEnabled(false)
  assert.ok(u.state().busy)
  await u.check('check')
  resolve(false)
  await disabled
  await u.check()
  assert.equal(calls, 1)
  assert.equal(u.state().enabled, false)
  await u.setEnabled(true)
  await u.check()
  assert.equal(calls, 3)
})
test('news-only update and deferred replay snapshot survive a failed fetch', async () => {
  let result = { news },
    applied = []
  const u = weeklyUpdates({
    bridge: { postMessage: async () => JSON.stringify(result) },
    apply: (b, n) => applied.push([b, n]),
  })
  await u.check('load')
  assert.deepEqual(applied, [[[], news]])
  result = { bars, news }
  await u.check('check', () => true)
  assert.ok(u.state().pending)
  result = { bars: 'malformed' }
  await u.check('check')
  assert.match(u.state().status, /failed/)
  assert.equal(applied.length, 1)
  u.commit()
  u.commit()
  assert.deepEqual(applied, [
    [[], news],
    [bars, news],
  ])
})
test('weekly USD updates observe replay cutoffs, preserve local edits and omit results from chart pins', () => {
  registerWeeklyNews(news)
  try {
    const at = start + 36000
    const releases = (t, s = {}) =>
      visibleNews(s, '2026-12-22', t).find((e) => e.title === event[2])
    assert.equal(releases(at - 1).actual, '')
    assert.equal(releases(at).actual, '5%')
    assert.equal(releases(at - 1).previous, '')
    const local = { newsImports: { '2026-12-22': [[...event.slice(0, 3), '6%', '', '', 'local']] } }
    assert.equal(releases(at, local).actual, '6%')
    assert.deepEqual(
      newsForDay({}, start / day).find((e) => e.title === event[2]),
      { title: 'Release', impact: 'high', time: at },
    )
  } finally {
    registerWeeklyNews({})
  }
})
test('a single key never overlaps the weekly export and tick refresh, including focus changes', async () => {
  const actions = []
  let release
  const u = weeklyUpdates({
    bridge: {
      postMessage: async (action) => {
        actions.push(action)
        if (action === 'check')
          await new Promise((resolve) => {
            release = resolve
          })
        return JSON.stringify({ bars, news })
      },
    },
    tickBridge: {
      postMessage: async ({ action }) => {
        actions.push('ticks-' + action)
        return JSON.stringify({ connected: true })
      },
    },
    apply() {},
    applyTicks() {},
  })
  await u.check('load')
  const pending = u.check('check')
  await u.check('auto')
  assert.deepEqual(actions, ['load', 'ticks-load', 'check'])
  release()
  await pending
  assert.deepEqual(actions, ['load', 'ticks-load', 'check', 'ticks-check'])
})
test('holding a replay also holds its prior source attribution until commit', async (t) => {
  const { minuteProvider, setMinuteProvider } = await import('../src/markets.js')
  t.after(() => setMinuteProvider('NQ', [], 0))
  let packet = { bars, legacyThrough: bars[0][0] }
  const u = weeklyUpdates({
    bridge: { postMessage: async () => JSON.stringify(packet) },
    apply() {},
  })
  await u.check('load')
  assert.match(minuteProvider('NQ'), /saved history/)
  packet = { ...packet, bars: [...bars, [start, ...bars[0].slice(1)]] }
  await u.check('check', () => true)
  assert.match(minuteProvider('NQ'), /saved history/)
  u.commit()
  assert.match(minuteProvider('NQ'), /ET, then London Strategic Edge/)
})
