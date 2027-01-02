import test from 'node:test'
import assert from 'node:assert/strict'
import { weeklyUpdates } from '../src/weekly.js'

function setup() {
  let now = 1000,
    connected = true,
    disabled = false,
    fail = false
  const days = { 20000: [1728000000, 1728000002, 2] }
  const entry = { days, first: 1728000000, cursor: 1728000002, rows: 2, finished: true }
  const tickActions = [],
    priceActions = [],
    loaded = []
  const updates = weeklyUpdates({
    clock: () => now,
    apply() {},
    applyTicks: (value) => loaded.push(value),
    bridge: {
      postMessage: async (action) => {
        priceActions.push(action)
        if (action === 'disable' || action === 'enable') return !(disabled = action === 'disable')
        return JSON.stringify({ enabled: !disabled, checked: 1, next: 8000 })
      },
    },
    tickBridge: {
      postMessage: async (message) => {
        assert.deepEqual(Object.keys(message), ['action'])
        const { action } = message
        tickActions.push(action)
        if (fail) throw Error('offline')
        if (action === 'connect' || action === 'disconnect') connected = action === 'connect'
        return JSON.stringify({ entry, connected, next: action === 'load' ? 2000 : now + 604800 })
      },
    },
  })
  return {
    updates,
    loaded,
    priceActions,
    tickActions,
    entry,
    advance: (t) => (now = t),
    offline: () => (fail = true),
  }
}

test('cached ticks load offline, fall due independently, and concurrent syncs coalesce', async () => {
  const { updates, loaded, entry, advance, tickActions, priceActions } = setup()
  await updates.check('load')
  assert.deepEqual(loaded, [entry])
  await updates.check()
  advance(2000)
  await Promise.all([updates.check(), updates.check()])
  assert.deepEqual(tickActions, ['load', 'auto'])
  assert.deepEqual(priceActions, ['load'])
  advance(8000)
  await updates.check()
  assert.deepEqual(priceActions, ['load', 'auto'])
  assert.deepEqual(tickActions, ['load', 'auto'])
})
test('master switch, disconnect and explicit reconnect keep the cached catalogue intact', async () => {
  const { updates, advance, tickActions, loaded } = setup()
  await updates.check('load')
  await updates.setEnabled(false)
  advance(4000)
  await updates.check()
  assert.deepEqual(tickActions, ['load'])
  await updates.setEnabled(true)
  await updates.ticks.check('disconnect')
  await updates.check('check')
  assert.deepEqual(tickActions, ['load', 'disconnect'])
  assert.equal(updates.ticks.state().connected, false)
  await updates.ticks.check('connect')
  assert.equal(updates.ticks.state().connected, true)
  assert.equal(loaded.length, 3)
})
test('tick failure leaves the existing session and independent weekly refresh available', async () => {
  const { updates, loaded, advance, offline, priceActions, tickActions } = setup()
  await updates.check('load')
  offline()
  advance(10000)
  await updates.check()
  await updates.check()
  assert.deepEqual(priceActions, ['load', 'auto'])
  assert.deepEqual(tickActions, ['load', 'auto'])
  assert.equal(loaded.length, 1)
  assert.match(updates.ticks.state().status, /Cached/)
})
