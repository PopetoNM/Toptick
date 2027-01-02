import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTape } from '../src/tape-engine.js'

// Execute the production preset initialization and sync function without mounting a window.
test('VWAP + delta preset follows a tape switch without rebuilding the companion', async () => {
  const src = readFileSync(new URL('../src/synced-screen.js', import.meta.url), 'utf8')
  const init = src.match(/tape: (delta \? [^\n]+),\n/)[1]
  const sync = src.slice(
    src.indexOf('function syncShared(view)'),
    src.indexOf('function showFrame()'),
  )
  const view = { base: 1, tape: { source: 'estimate', study: 'off' } }
  const state = { base: 1, tape: runInNewContext(init, { delta: true, view }) }
  const mode = { value: 'delta' }
  const tape = createTape()
  const t = Date.UTC(2026, 2, 16, 10) / 1000
  await tape.restore('MNQ', {
    text: 'timestamp,price,quantity,side,symbol\n2026-03-16 10:00:00,25000,8,SELL,MNQ',
  })
  const result = () =>
    tape.series({ s: state, symbol: 'MNQ', now: () => t, feed: () => [t, 100, 125, 100, 125, 3] })
  assert.equal(result().bars[0].delta, 3)
  view.tape = { source: 'MNQ', study: 'cvd', minSize: 5 }
  runInNewContext(sync + '\nsyncShared(view)', { state, view, mode })
  assert.equal(state.tape.study, 'delta')
  assert.equal(result().bars[0].delta, -8)
})
