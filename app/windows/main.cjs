const {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  shell,
  ipcMain,
  protocol,
  session,
  dialog,
} = require('electron')
const { readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { history, store, ReplayArchiveError } = require('./storage.cjs')
const { weekly } = require('./weekly.cjs')
const { connection } = require('./connection.cjs')
const { movie } = require('./movie.cjs')
const url = 'toptick://studio/index.html'
const types = new Map(
  Object.entries({
    'index.html': 'text/html; charset=utf-8',
    'mark.svg': 'image/svg+xml',
    'inter.woff2': 'font/woff2',
    'style.css': 'text/css',
    'app.js': 'text/javascript',
    'bridge.js': 'text/javascript',
    'pine-worker.js': 'text/javascript',
  }),
)
protocol.registerSchemesAsPrivileged([
  { scheme: 'toptick', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
async function start({ studio, dir, profile = dir, qa = false, mediaTest }) {
  await app.whenReady()
  const catalog = join(__dirname, '..', 'catalog')
  let files
  try {
    files = history(catalog, true, join(profile, 'ReplayArchive'))
  } catch (error) {
    if (error instanceof ReplayArchiveError) {
      files = async () => { throw error }
    } else {
      if (!qa && (await require('./update-menu.cjs').repairHistory())) {
        app.quit()
        return
      }
      throw error
    }
  }
  const sessions = store(dir),
    update = weekly(dir, { credentials: qa ? null : require('./ticks.cjs').vault(dir, require('electron').safeStorage) })
  const ses = session.fromPartition('toptick')
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', (event) => event.preventDefault())
  ses.webRequest.onBeforeRequest((req, next) =>
    next({
      cancel:
        !req.url.startsWith('toptick://studio/') &&
        !req.url.startsWith('data:image/') &&
        !req.url.startsWith('blob:toptick://studio/'),
    }),
  )
  ses.protocol.handle('toptick', async (req) => {
    const u = new URL(req.url),
      name = u.pathname.slice(1)
    const thumbnail = /^media\/garage-[ab]\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\.jpg$/.test(name)
    if (u.host !== 'studio' || (!thumbnail && !types.has(name)) || req.method !== 'GET')
      return new Response(null, { status: 404 })
    const headers = { 'Content-Type': thumbnail ? 'image/jpeg' : types.get(name), 'X-Content-Type-Options': 'nosniff' }
    // Only the isolated worker compiles indicator expressions. It has no network or native APIs.
    if (name === 'pine-worker.js')
      headers['Content-Security-Policy'] =
        "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'; worker-src 'none'"
    return new Response(await readFile(join(studio, name)), { headers })
  })
  const win = new BrowserWindow({
    width: 1380,
    height: 840,
    minWidth: 930,
    minHeight: 590,
    show: false,
    backgroundColor: '#08131e',
    webPreferences: {
      session: ses,
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      webSecurity: true,
      devTools: qa,
      backgroundThrottling: !qa,
    },
  })
  const page = win.webContents
  const tickService = connection(win, dir, () => update.enabled?.() === true)
  const recorder = movie({
    studio,
    ffmpeg: join(__dirname, '..', 'tools', 'ffmpeg.exe'),
    choose: async (ext) => {
      const { filePath, canceled } = await dialog.showSaveDialog(win, {
        title: 'Export trade',
        defaultPath: join(
          app.getPath(ext === 'png' ? 'pictures' : 'videos'),
          'Toptick trade.' + ext,
        ),
        filters: [{ name: ext === 'png' ? 'PNG image' : 'MP4 video', extensions: [ext] }],
      })
      return canceled ? null : filePath
    },
    ...mediaTest?.options,
  })
  // The main chart draws into a single empty, same-origin document. It has
  // no preload API, independent session store, navigation or child popups.
  let companion
  page.setWindowOpenHandler((details) => {
    if (details.url !== 'about:blank' || page.getURL() !== url || companion || details.postBody)
      return { action: 'deny' }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        title: 'Toptick · Synced chart',
        width: 1160,
        height: 760,
        minWidth: 640,
        minHeight: 420,
        show: !qa,
        autoHideMenuBar: true,
        backgroundColor: '#08131e',
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          devTools: false,
        },
      },
    }
  })
  page.on('did-create-window', (child) => {
    companion = child
    child.setMenu(null)
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    child.webContents.on('will-navigate', (e) => e.preventDefault())
    child.once('closed', () => {
      companion = null
      if (!page.isDestroyed()) page.send('chart-closed')
    })
  })
  win.once('close', (e) => {
    e.preventDefault()
    companion?.destroy()
    recorder
      .dispose()
      .catch(() => {})
      .finally(() => {
        if (!win.isDestroyed()) win.close()
      })
  })
  page.on('will-navigate', (e) => e.preventDefault())
  page.on('will-attach-webview', (e) => e.preventDefault())
  function trusted(e) {
    return e.sender === page && e.senderFrame === page.mainFrame && e.senderFrame.url === url
  }
  ipcMain.on('session:read', (e) => {
    e.returnValue = trusted(e)
      ? { initial: sessions.initial, readOnly: sessions.readOnly }
      : { readOnly: true }
  })
  ipcMain.on('session:save', (e, raw) => {
    try {
      if (!trusted(e)) throw Error('Unknown view')
      sessions.save(raw)
      e.returnValue = true
    } catch {
      e.returnValue = false
    }
  })
  let libraryError = false
  let startupConfirmed = false
  const actions = {
    history: async (request) => {
      try {
        return await files(request)
      } catch (error) {
        if (error instanceof ReplayArchiveError) throw error
        if (!qa && !libraryError && (error.code || /Corrupt index|Incomplete replay data|Invalid hourly data/.test(error.message))) {
          libraryError = true
          // Do not block the renderer's recovery UI on a possible repair.
          void require('./update-menu.cjs').repairHistory(win).then((ok) => {
            if (ok) app.quit()
          }).catch(() => {
            dialog.showErrorBox('Toptick', 'Repair could not finish. Close Toptick and reopen Windows Setup. Your replays are kept separately.')
          })
        }
        throw error
      }
    },
    trades: sessions.tape,
    appUpdates: (action) => require('./update-menu.cjs').updatePreferences(win, action),
    weekly: update,
    ticks: tickService,
    movie: (payload) =>
      mediaTest && payload?.action === 'testMovie' ? mediaTest.read() : recorder.handle(payload),
    studio: async (action) => {
      if (action === 'started' && !qa && !libraryError && !startupConfirmed && process.env.TOPTICK_PORTABLE_START === '1') {
        startupConfirmed = true
        await writeFile(join(process.resourcesPath,'..','ready-' + process.pid), '', {flag:'wx'}).catch(() => {})
      } else if (action === 'chartProvider' && !qa) {
        await shell.openExternal('https://www.tradingview.com/')
      } else if (action === 'showSource' && !qa) {
        shell.showItemInFolder(join(__dirname, 'Toptick-source.zip'))
      } else if (action === 'openLicenses' && !qa) {
        await shell.openPath(join(studio,'LICENSES.txt'))
      } else if (action === 'popularIndicators' && !qa) {
        await shell.openExternal('https://www.tradingview.com/scripts/?script_type=indicators')
      } else if (action === 'focusMain' && !qa) {
        if (win.isMinimized()) win.restore()
        win.focus()
        page.focus()
      } else if (action === 'fullscreen') win.setFullScreen(!win.isFullScreen())
      else if (action === 'capture') {
        const image = await page.capturePage()
        if (!image.isEmpty()) {
          clipboard.writeImage(image)
          return 'capture'
        }
      } else if (
        typeof action === 'string' &&
        /^price:[0-9]{1,8}\.\d{2,5}$/.test(action) &&
        Number(action.slice(6)) > 0
      ) {
        clipboard.writeText(action.slice(6))
        return 'price'
      }
    },
  }
  for (const [key, handle] of Object.entries(actions))
    ipcMain.handle(key, (e, data) => {
      if (!trusted(e)) throw Error('Unknown view')
      return handle(data)
    })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Toptick',
        submenu: [
          ...require('./update-menu.cjs').updateMenu(win, qa),
          { label: 'Market Data Updates…', click: () => page.send('show-updates') },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
      },
      {
        label: 'View',
        submenu: [
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
    ]),
  )
  if (!qa) win.once('ready-to-show', () => win.show())
  await win.loadURL(url)
  return win
}
function launch() {
  app.setName('Toptick')
  if (process.platform === 'win32') app.setAppUserModelId('Toptick.Personal.Replay')
  const dir = join(app.getPath('appData'), 'Toptick Personal')
  require('node:fs').mkdirSync(dir, { recursive: true })
  app.setPath('userData', dir)
  if (!app.requestSingleInstanceLock()) app.quit()
  else {
    app.on('second-instance', () => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url)
      if (win) {
        if (win.isMinimized()) win.restore()
        win.focus()
      }
    })
    app.on('window-all-closed', () => app.quit())
    start({ studio: join(__dirname, 'Studio'), profile: dir, dir: join(dir, 'Replays') }).catch((e) => {
      require('electron').dialog.showErrorBox('Toptick could not start', e.message)
      app.exit(1)
    })
  }
}
module.exports = { start, launch }
