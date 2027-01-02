import test from 'node:test'
import assert from 'node:assert/strict'
import { appUpdateView } from '../src/app-update-controls.js'

const installed = { mode: 'installed', stage: 'idle', version: '3.2.37', enabled: true }
test('app controls show the installed version separately from the available update', () => {
  const ready = appUpdateView({ ...installed, stage: 'ready', target: '3.2.38' })
  assert.equal(ready.versionText, 'Toptick 3.2.37')
  assert.equal(ready.ready, true)
  assert.match(ready.feedback, /Quit Toptick/)
  assert.equal(ready.adjustable, true)
  assert.equal(ready.enabled, true)
  assert.match(
    appUpdateView({ ...installed, enabled: false, checksOnly: true }).label,
    /Checks only/,
  )
  assert.equal(appUpdateView({ ...installed, enabled: false }).label, 'Off')
})
test('app progress and recovery come from the native updater', () => {
  const view = appUpdateView({ ...installed, stage: 'download', progress: 34, target: '3.2.38' })
  assert.equal(view.busy, true)
  assert.equal(view.percent, 34)
  assert.match(view.feedback, /34%/)
  const error = appUpdateView({ ...installed, stage: 'error', code: 103 })
  assert.equal(error.busy, false)
  assert.match(error.feedback, /TT-103.*5 GB/)
  assert.equal(appUpdateView({ ...installed, stage: 'download' }).percent, null)
})
test('manual and launcher-managed editions expose only supported controls', () => {
  const manual = appUpdateView({ mode: 'manual', enabled: false })
  assert.equal(manual.adjustable, false)
  assert.equal(manual.installed, false)
  const legacy = appUpdateView({ mode: 'launcher', enabled: false })
  assert.equal(legacy.adjustable, false)
  assert.match(legacy.message, /Shift/)
  const launcher = appUpdateView({ mode: 'launcher', enabled: true, managed: true })
  assert.equal(launcher.adjustable, true)
  assert.equal(launcher.installed, false)
  assert.match(launcher.message, /next time/)
})
