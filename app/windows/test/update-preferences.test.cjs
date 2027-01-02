const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { createRequire } = require('node:module')
const { version } = require('../package.json')
const { updater } = require('../update.cjs')

function desktop(t, mode, auto) {
  const local = mkdtempSync(join(tmpdir(), 'toptick-prefs-'))
  t.after(() => rmSync(local, { recursive: true, force: true }))
  const root = join(local, 'Toptick Personal Portable Files')
  const folder =
    mode === 'installed'
      ? join(local, 'Programs', 'Toptick Personal', 'Current')
      : mode === 'portable'
        ? join(root, 'Current')
        : local
  mkdirSync(folder, { recursive: true })
  const file = join(root, 'automatic-next')
  const source = require.resolve('../update-menu.cjs')
  const load = createRequire(source)
  const host = { exports: {} }
  const win = new EventEmitter()
  const page = (win.webContents = new EventEmitter())
  const sent = []
  page.send = (name, value) => sent.push({ name, value })
  page.isDestroyed = win.isDestroyed = () => false
  win.setProgressBar = () => {}
  let items, requests = 0, service
  const getMenuItemById = (id) => items.find((item) => item.id === id)
  const Menu = { getApplicationMenu: () => ({ getMenuItemById }) }
  const app = new EventEmitter()
  runInNewContext(readFileSync(source, 'utf8'), {
    module: host,
    process: {
      platform: 'win32',
      env: {
        LOCALAPPDATA: local,
        TOPTICK_PORTABLE_START: mode === 'portable' || auto ? '1' : undefined,
        TOPTICK_PORTABLE_AUTO: auto,
      },
      execPath: join(folder, 'Toptick.exe'),
    },
    setInterval: () => ({ unref() {} }),
    require(id) {
      if (id === 'electron') return { Menu, app }
      if (id === './update.cjs') return {
        ...load(id),
        updater(opts) {
          service = updater({
            ...opts,
            fetcher: async () => {
              requests++
              return new Response('invalid feed')
            },
            downloadOptions: { retryDelayMs: 1 },
          })
          return service
        },
      }
      return load(id)
    },
  })
  const { updateMenu, updatePreferences } = host.exports
  items = updateMenu(win, mode === 'qa')
  return {
    file,
    getMenuItemById,
    call: (action) => updatePreferences(win, action),
    last: () => sent.findLast((s) => s.name === 'app-update-preferences')?.value,
    requests: () => requests,
    service,
  }
}

test('Settings and the installed app menu share the same preference and check state', async (t) => {
  const d = desktop(t, 'installed')
  assert.equal(d.call('status').mode, 'installed')
  assert.equal(d.call('status').version, version)
  const item = d.getMenuItemById('automatic-update')
  assert.equal(item.checked, false)
  assert.equal(d.call('disable').enabled, false)
  assert.equal(item.checked, false)
  assert.equal(d.last(), undefined, 'an unchanged preference emits no change event')
  assert.equal(d.requests(), 0)
  assert.equal(d.call('check').stage, 'checking')
  assert.equal(d.getMenuItemById('check-update').enabled, false)
  await assert.rejects(d.service.checkNow(true))
  assert.equal(d.last().stage, 'error')
  assert.equal(d.last().checked, 0)
  assert.equal(d.last().enabled, false)
  assert.equal(d.getMenuItemById('check-update').enabled, true)
  item.checked = true
  item.click(item)
  assert.equal(d.last().enabled, true)
  assert.equal(d.call('status').stage, 'checking')
  await assert.rejects(d.service.checkNow())
  assert.equal(d.call('disable').stage, 'idle')
  assert.equal(d.call('enable').stage, 'checking')
  await assert.rejects(d.service.checkNow())
  assert(!existsSync(d.file))
  for (const bad of [false, null, {}, 'update', 'install', 'repair', ['enable']])
    assert.throws(() => d.call(bad))
})

test('portable queues the last choice without editing launcher settings', (t) => {
  const d = desktop(t, 'portable', 'on')
  assert.equal(d.call('status').mode, 'launcher')
  assert.equal(d.call('status').enabled, true)
  assert(!existsSync(d.file))
  assert.equal(d.call('disable').enabled, false)
  assert.equal(readFileSync(d.file, 'utf8'), 'off')
  assert.equal(d.last().enabled, false)
  assert.equal(d.call('enable').enabled, true)
  assert.equal(readFileSync(d.file, 'utf8'), 'on')
  assert(!existsSync(join(d.file, '..', 'checks.json')))
  assert.throws(() => d.call('check'))
  rmSync(d.file)
  mkdirSync(d.file)
  assert.throws(() => d.call('disable'))
  assert.equal(d.call('status').enabled, true)
  assert.equal(desktop(t, 'portable', 'off').call('status').enabled, false)
})

test('old launchers, standalone copies and test windows expose no updater actions', (t) => {
  for (const [mode, auto, expected] of [
    ['portable', undefined, 'launcher'],
    ['portable', 'bad', 'launcher'],
    ['standalone', 'on', 'launcher'],
    ['standalone', undefined, 'manual'],
    ['qa', 'on', 'manual'],
  ]) {
    const d = desktop(t, mode, auto)
    assert.equal(d.call('status').mode, expected)
    assert(!d.call('status').managed)
    for (const action of ['check', 'enable', 'disable']) assert.throws(() => d.call(action))
    assert(!existsSync(d.file))
    assert.equal(d.requests(), 0)
  }
})
