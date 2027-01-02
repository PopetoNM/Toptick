const { BrowserWindow, ipcMain, dialog, shell, session, safeStorage } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { ticks, vault } = require('./ticks.cjs')

// A separate local document owns the password field. The Studio renderer can
// ask to connect but never sees the input, the encrypted bytes or a raw error.
function prompt(parent) {
  const path = join(__dirname, 'key.html')
  const local = session.fromPartition('toptick-connect', { cache: false })
  local.setPermissionCheckHandler(() => false)
  local.setPermissionRequestHandler((_w, _p, done) => done(false))
  const sheet = new BrowserWindow({
    parent,
    modal: true,
    show: false,
    width: 472,
    height: 318,
    useContentSize: true,
    title: 'Connect London Strategic Edge',
    backgroundColor: '#0b1722',
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    webPreferences: {
      session: local,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      spellcheck: false,
      preload: join(__dirname, 'key-preload.cjs'),
    },
  })
  sheet.setMenu(null)
  const page = sheet.webContents
  page.setWindowOpenHandler(() => ({ action: 'deny' }))
  page.on('will-navigate', (e) => e.preventDefault())
  return new Promise((resolve, reject) => {
    function submit(event, value) {
      if (
        event.sender !== page ||
        event.senderFrame !== page.mainFrame ||
        event.senderFrame.url !== pathToFileURL(path).href
      )
        return
      resolve(typeof value === 'string' ? value.trim() : null)
      sheet.destroy()
    }
    ipcMain.on('lse:input', submit)
    sheet.once('closed', () => {
      ipcMain.removeListener('lse:input', submit)
      resolve(null)
    })
    sheet.once('ready-to-show', () => sheet.show())
    page.once('render-process-gone', () => {
      if (!sheet.isDestroyed()) sheet.destroy()
    })
    sheet.loadFile(path).catch(() => {
      reject(Error('Could not open the connection dialog'))
      if (!sheet.isDestroyed()) sheet.destroy()
    })
  })
}
function connection(parent, root, enabled) {
  return ticks({
    root,
    enabled,
    credentials: vault(root, safeStorage),
    prompt: () => prompt(parent),
    confirm: async () =>
      (
        await dialog.showMessageBox(parent, {
          type: 'question',
          message: 'Disconnect London Strategic Edge?',
          detail:
            'Remove the personal key from this PC and stop LSE downloads. Saved history and replays stay on this PC.',
          buttons: ['Cancel', 'Disconnect'],
          defaultId: 0,
          cancelId: 0,
        })
      ).response === 1,
    signup: () => shell.openExternal('https://londonstrategicedge.com/data#api'),
  })
}
module.exports = { connection, prompt }
