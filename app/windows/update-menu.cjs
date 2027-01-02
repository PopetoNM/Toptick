const { app, Menu, dialog } = require('electron')
const { join, dirname, basename } = require('node:path')
const { readFile, lstat } = require('node:fs/promises')
const { spawn } = require('node:child_process')
const { updater, updateIssue } = require('./update.cjs')
const { atomicWrite } = require('./storage.cjs')
const { version } = require('./package.json')

function install(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, ['/S', '/AUTOMATIC'], {
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

function installedUpdater(notify) {
  const local = process.env.LOCALAPPDATA
  const installed =
    process.platform === 'win32' &&
    local &&
    process.execPath.toLowerCase() ===
      join(local, 'Programs', 'Toptick Personal', 'Current', 'Toptick.exe').toLowerCase()
  if (installed)
    return updater({
      dir: join(local, 'Toptick Personal', 'Updates'),
      automaticDefault: false,
      resources: process.resourcesPath,
      version,
      notify,
    })
}
const updaters = new WeakMap()
const launchers = new WeakMap()

function preferences(win) {
  const service = updaters.get(win)
  if (service) {
    const { enabled, checked, stage, target, progress, code } = service.status()
    return { mode: 'installed', version, enabled, checked, stage, target, progress, code }
  }
  const launcher = launchers.get(win)
  if (launcher)
    return { mode: 'launcher', version, managed: !!launcher.file, enabled: launcher.enabled }
  return { mode: 'manual', version, enabled: false }
}
function changed(win) {
  if (!win.isDestroyed() && !win.webContents.isDestroyed())
    win.webContents.send('app-update-preferences', preferences(win))
}
function updatePreferences(win, action) {
  if (action === 'status') return preferences(win)
  const service = updaters.get(win)
  if (action === 'check' && service) {
    // The existing updater reports progress and errors while the request runs.
    void service.checkNow(true).catch(() => {})
  } else if (action === 'enable' || action === 'disable') {
    const enable = action === 'enable'
    if (service) {
      if (enable !== service.status().enabled) {
        service.toggle(enable)
        if (enable) void service.checkNow().catch(() => {})
      }
    } else {
      const launcher = launchers.get(win)
      if (!launcher?.file) throw Error('App updates are managed outside this copy')
      // The launcher alone owns checks.json. Queue one choice for the next launch.
      atomicWrite(launcher.file, enable ? 'on' : 'off')
      launcher.enabled = enable
      changed(win)
    }
  } else throw Error('Unsupported app update action')
  return preferences(win)
}

async function repairHistory(win) {
  const service = win ? updaters.get(win) : installedUpdater()
  if (!service) {
    if (win)
      await dialog.showMessageBox(win, {
        type: 'warning',
        message: 'A local history file could not be opened.',
        detail:
          'Close Toptick. Move the portable launcher to a new writable folder and reopen it to download a fresh copy. Replays and journal entries are kept separately.',
      })
    return false
  }
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Toptick',
    message: 'The local market library could not open.',
    detail:
      'Download and reinstall the verified Windows app and its history? Your personal sessions and journal stay on this PC. Allow about 2 GB of data and 5 GB of free space.',
    buttons: ['Cancel', 'Repair'],
    defaultId: 0,
    cancelId: 0,
  })
  if (response !== 1) return false
  if (win && service.status().busy) {
    service.cancel()
    await service.checkNow().catch(() => {})
  }
  await service.checkNow(true, true)
  if (win) return true // Normal quit applies the verified repair once.
  return service.apply(install)
}
const labels = {
  checking: 'Checking for updates…',
  download: 'Downloading Toptick',
  verify: 'Verifying files…',
  prepare: 'Preparing update…',
  install: 'Installing update…',
  current: 'Up to date',
  ready: 'Ready on exit',
  error: 'Update failed',
}
function presentation(win) {
  let last
  return (value = last, reveal = false) => {
    if (!value || win.isDestroyed()) return
    const { stage, progress, code, version } = value
    last = value
    const item = Menu.getApplicationMenu()?.getMenuItemById('update-status')
    if (item) {
      item.enabled = Object.hasOwn(labels, stage)
      const suffix = code
        ? ' · TT-' + code
        : Number.isInteger(progress)
          ? ' · ' + progress + '%'
          : ''
      item.label = 'Toptick ' + (version || '') + ' · ' + (labels[stage] || 'App updates') + suffix
    }
    const working = ['checking', 'verify', 'download', 'prepare', 'install'].includes(stage)
    win.setProgressBar(!working ? -1 : Number.isInteger(progress) ? progress / 100 : 2)
    if (!win.webContents.isDestroyed())
      win.webContents.send('app-update-status', { ...value, reveal })
  }
}

// The launcher owns its update. This is a bounded, display-only status channel.
function portableStatus(win, present) {
  const root = dirname(dirname(process.execPath))
  const path = join(root, 'progress-' + process.pid + '.json')
  let previous,
    running = false
  async function poll() {
    if (running || win.isDestroyed()) return
    running = true
    try {
      const file = await lstat(path)
      if (
        !file.isFile() ||
        file.size > 512 ||
        file.mtimeMs < Date.now() - process.uptime() * 1000 - 2000
      )
        return
      const next = await readFile(path, 'utf8')
      if (next === previous) return
      const { stage, progress, code, version } = JSON.parse(next)
      if (!Object.hasOwn(labels, stage)) return
      previous = next
      present({
        stage,
        version:
          typeof version === 'string' &&
          /^\d{1,5}\.\d{1,5}\.\d{1,5}-preview\.\d{1,5}$/.test(version)
            ? version
            : undefined,
        progress:
          Number.isInteger(progress) && progress >= 0 && progress <= 100 ? progress : undefined,
        code:
          stage === 'error' && Number.isInteger(code) && code >= 101 && code <= 107
            ? code
            : undefined,
      })
    } catch {
      /* Older launchers do not publish progress. */
    } finally {
      running = false
    }
  }
  win.webContents.once('did-finish-load', () => {
    void poll()
    const timer = setInterval(poll, 750)
    timer.unref()
    win.once('closed', () => clearInterval(timer))
  })
}
function updateMenu(win, qa) {
  const label = 'Toptick ' + version
  const present = presentation(win)
  const statusItem = {
    id: 'update-status',
    label,
    enabled: false,
    click: () => present(undefined, true),
  }
  let service
  function notify() {
    const status = service.status()
    const menu = Menu.getApplicationMenu()
    const item = menu?.getMenuItemById('check-update')
    if (item) item.enabled = !status.busy
    const automatic = menu?.getMenuItemById('automatic-update')
    if (automatic && automatic.checked !== status.enabled) automatic.checked = status.enabled
    changed(win)
    present({
      stage: status.stage,
      progress: status.progress,
      code: status.code,
      version: status.target || version,
    })
  }
  try {
    service = !qa && installedUpdater(notify)
    if (service) updaters.set(win, service)
    if (!service) {
      if (!qa && process.env.TOPTICK_PORTABLE_START === '1') {
        const auto = process.env.TOPTICK_PORTABLE_AUTO
        const current = dirname(process.execPath)
        const root = dirname(current)
        const managed =
          ['on', 'off'].includes(auto) &&
          basename(current).toLowerCase() === 'current' &&
          basename(root).toLowerCase() === 'toptick personal portable files'
        launchers.set(win, {
          enabled: auto === 'on',
          file: managed ? join(root, 'automatic-next') : undefined,
        })
        portableStatus(win, present)
        return [statusItem, { label: 'Portable updates · Hold Shift at launch', enabled: false }]
      }
      return [{ label, enabled: false }]
    }
  } catch (error) {
    const code = updateIssue(error)
    win.webContents.once('did-finish-load', () => present({ stage: 'error', code, version }))
    return [statusItem]
  }
  const show = (message, detail) =>
    !win.isDestroyed() &&
    dialog.showMessageBox(win, {
      type: 'info',
      title: 'Toptick · App updates',
      message,
      detail,
    })
  const auto = () => service.checkNow().catch(() => {})
  const timer = setInterval(auto, 30 * 60 * 1000)
  timer.unref()
  win.webContents.once('did-finish-load', () => {
    if (!service.interruptedInstall) return auto()
    present({ stage: 'error', code: 105, version })
    // The periodic check can discover a newer build. Leave this failed
    // install alone unless the user asks to retry it.
  })
  app.once('will-quit', (e) => {
    clearInterval(timer)
    service.cancel()
    if (!service.status().ready) return
    e.preventDefault()
    service
      .apply(install)
      .then((ok) => {
        if (!ok) throw Error('Update verification failed')
      })
      .catch(() =>
        dialog.showMessageBox({
          type: 'warning',
          title: 'Toptick · App updates',
          message: 'Update not installed · TT-' + (service.status().code || 105),
          detail: 'Reopen Toptick and choose Check for App Updates… to retry.',
        }),
      )
      .finally(() => app.quit())
  })
  return [
    statusItem,
    {
      id: 'check-update',
      label: 'Check for App Updates…',
      click: async () => {
        try {
          const ready = await service.checkNow(true)
          if (ready)
            show(
              'Toptick ' + ready + ' is ready',
              'Close Toptick normally to install. Wait for the update to finish before reopening. Your replays and journal stay on this PC.',
            )
          else show('You’re up to date', label + ' is the latest Windows preview.')
        } catch (error) {
          show(
            'Update unavailable · TT-' + updateIssue(error),
            'Check your connection and free space, then try again. Only verified updates can be installed.',
          )
        }
      },
    },
    {
      id: 'automatic-update',
      label: 'Automatic App Updates',
      type: 'checkbox',
      checked: service.status().enabled,
      click: (item) => {
        try {
          service.toggle(item.checked)
          if (item.checked) auto()
        } catch (error) {
          item.checked = service.status().enabled
          show(
            'Could not save your update preference · TT-' + updateIssue(error),
            'Check the permissions on your local Toptick folder.',
          )
        }
      },
    },
    { type: 'separator' },
  ]
}
module.exports = { updateMenu, repairHistory, updatePreferences }
