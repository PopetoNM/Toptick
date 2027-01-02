import test from 'node:test'
import assert from 'node:assert/strict'
import { updateDisplay } from '../src/app-update.js'

test('updater only displays measured download and extraction progress', () => {
  for (const stage of ['checking', 'download', 'verify', 'prepare', 'install']) {
    assert.equal(updateDisplay({ stage }).active, true)
    assert.equal(updateDisplay({ stage }).percent, null)
  }
  for (const progress of [0, 41, 100]) {
    assert.equal(updateDisplay({ stage: 'download', progress }).percent, progress)
    assert.equal(updateDisplay({ stage: 'prepare', progress }).tag, progress + '%')
  }
  for (const progress of [-1, 102, NaN, '40', null])
    assert.equal(updateDisplay({ stage: 'download', progress }).percent, null)
  assert.equal(updateDisplay({ stage: 'verify', progress: 100 }).percent, null)
  assert.equal(
    updateDisplay({ stage: 'ready', version: '3.2.22-preview.1' }).tag,
    '3.2.22-preview.1',
  )
  assert.equal(updateDisplay({ stage: 'idle' }), undefined)
  assert.equal(updateDisplay({ stage: '__proto__' }), undefined)
  assert.equal(updateDisplay({ stage: 'ready', version: '<script>' }).tag, '')
})
test('every error has a support code and a recovery instruction without exposing local details', () => {
  for (let code = 101; code <= 107; code++) {
    const msg = updateDisplay({ stage: 'error', code, version: 'private/file' })
    assert.equal(msg.tag, 'TT-' + code)
    assert.equal(msg.active, false)
    assert.ok(msg.detail.length > 15)
    assert.ok(!JSON.stringify(msg).includes('private'))
  }
  assert.equal(updateDisplay({ stage: 'error', code: 999 }).tag, 'TT-107')
})
