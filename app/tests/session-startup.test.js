import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { makeSession } from '../src/session-store.js'

const at = Date.UTC(2026, 11, 7, 9, 29) / 1000
const entry = { rows: 2, days: { [Math.floor(at / 86400)]: [at - 60, at, 2] } }
const index = { 'MNQ-60': entry, 'MES-60': entry }
const item = makeSession('pair-60', at, undefined, 'Контрол · QA')
const saved = { items: [item], last: item.id }

// Run actual initialization, history reads and dashboard rendering. Avoid the
// unrelated video catalog, whose JSON imports require the production bundler.
async function launch(t, options) {
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === './trade-video.js') return { shortCircuit: true, url: 'data:text/javascript,' }
      return next(id, context)
    },
  })
  t.after(() => hooks.deregister())
  const nodes = new Map()
  function element() {
    return {
      hidden: true,
      dataset: {},
      outerHTML: '<svg/>',
      addEventListener() {},
      setAttribute() {},
      replaceChildren() {},
      append() {},
      appendChild() {},
      focus() {},
      querySelectorAll: () => [],
      showModal() {
        this.open = true
      },
      remove() {
        this.removed = true
      },
    }
  }
  const $ = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, element())
    return nodes.get(selector)
  }
  const reads = [],
    writes = [],
    errors = []
  const window = {
    ...element(),
    ...structuredClone(options.globals ?? { localSessions: saved }),
    ...(options.host && { toptickNative: { load: () => options.host } }),
    webkit: {
      messageHandlers: {
        storage: { postMessage: (raw) => writes.push(raw) },
        diagnostic: { postMessage: (message) => errors.push(message) },
        history: {
          postMessage({ feed }) {
            reads.push(feed)
            if (feed === 'index' && !options.badIndex) return JSON.stringify(options.index ?? index)
            throw Error('Unreadable history')
          },
        },
      },
    },
  }
  Object.assign(globalThis, {
    window,
    document: {
      ...element(),
      defaultView: window,
      body: element(),
      querySelector: $,
      createElement: element,
      createElementNS: element,
    },
    localStorage: { getItem: () => options.local ?? null, setItem: (key, raw) => writes.push(raw) },
    ResizeObserver: class {
      observe() {}
    },
    cancelAnimationFrame() {},
  })
  t.after(() => {
    for (const key of [
      'window',
      'document',
      'localStorage',
      'ResizeObserver',
      'cancelAnimationFrame',
    ])
      delete globalThis[key]
  })
  await import('../src/app.js?' + encodeURIComponent(t.name))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  return { $, reads, window }
}

for (const [name, options] of Object.entries({
  'Windows locked store': { globals: {}, host: { readOnly: true, initial: null } },
  'Mac locked store': { globals: { sessionsReadOnly: true } },
  'malformed local storage': { globals: {}, local: '{' },
  'damaged tombstone': { globals: { localSessions: { ...saved, deleted: [null] } } },
  'missing selected replay': { globals: { localSessions: { ...saved, last: 'gone' } } },
})) {
  test(name + ' shows read-only recovery without starting a default session', async (t) => {
    const { $, reads, window } = await launch(t, options)
    window.saveError() // Windows bridge also schedules this callback after load.
    assert.deepEqual(reads, [])
    assert.equal($('#saved').textContent, 'Read-only')
    assert.match($('#startup').textContent, /Read-only .*sessions.json.*previous.json/)
  })
}

test('a failed price index explains recovery and preserves the database', async (t) => {
  const { $, reads } = await launch(t, { badIndex: true })
  assert.deepEqual(reads, ['index'])
  assert.match($('#startup').textContent, /price history.*unchanged/)
})
test('a fresh install without readable price pages shows recovery before writing', async (t) => {
  const { $, reads } = await launch(t, { globals: {}, host: { readOnly: false, initial: null } })
  assert.deepEqual(reads, ['index', 'MNQ-60'])
  assert.match($('#startup').textContent, /price history.*unchanged/)
})
test('an offline NQ replay stays in the library with its market update guidance', async (t) => {
  const nq = makeSession('NQ-1', at)
  const localSessions = { last: nq.id, items: [nq] }
  t.mock.method(globalThis, 'setTimeout', () => 0)
  const { $, reads, window } = await launch(t, { globals: { localSessions } })
  assert.deepEqual(reads, ['index'])
  assert.equal($('#dashboard').hidden, false)
  assert.match($('#message').textContent, /Market Data Updates/)
  assert.deepEqual(window.localSessions, localSessions)
})
for (const [name, options, expected] of [
  ['unreadable price page', {}, ['index', 'MNQ-60']],
  ['missing date', { index: {} }, ['index']],
]) {
  test(name + ' opens the saved library without a second history request', async (t) => {
    const { $, reads, window } = await launch(t, options)
    assert.deepEqual(reads, expected)
    assert.equal($('#startup').removed, true)
    assert.equal($('#dashboard').hidden, false)
    assert.match($('#dashboard').innerHTML, /Контрол · QA/)
    assert.equal($('#modal').open, true)
    assert.match($('#modal').innerHTML, /unchanged.*retry/)
    assert.deepEqual(window.localSessions, saved)
  })
}
test('a deleted-only library reopens on Sessions without creating a replay', async (t) => {
  const localSessions = { last: '', items: [], deleted: [{ item, index: 0 }] }
  const { $, reads } = await launch(t, { globals: { localSessions } })
  assert.deepEqual(reads, ['index'])
  assert.equal($('#dashboard').hidden, false)
  assert.match($('#dashboard').innerHTML, /Deleted \(1\)/)
})
