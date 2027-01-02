const { contextBridge, ipcRenderer } = require('electron')
// Expose operations individually. No channel names, Node objects or IPC events cross the bridge.
if (location.href === 'toptick://studio/index.html')
  contextBridge.exposeInMainWorld('toptickNative', {
    load: () => ipcRenderer.sendSync('session:read'),
    save: (raw) => ipcRenderer.sendSync('session:save', raw),
    tape: (arg) => ipcRenderer.invoke('trades', arg),
    history: (arg) => ipcRenderer.invoke('history', arg),
    appUpdates: (action) => ipcRenderer.invoke('appUpdates', action),
    onUpdatePreferences: (fn) => {
      ipcRenderer.on('app-update-preferences', (_, state) => fn(state))
    },
    weekly: (action) => ipcRenderer.invoke('weekly', action),
    ticks: (request) => ipcRenderer.invoke('ticks', request),
    movie: (request) => ipcRenderer.invoke('movie', request),
    studio: (action) => ipcRenderer.invoke('studio', action),
    onAppUpdate: (fn) => {
      ipcRenderer.on('app-update-status', (_, status) => fn(status))
    },
    onUpdates: (fn) => {
      ipcRenderer.on('show-updates', () => fn())
    },
    onChartClosed: (fn) => {
      ipcRenderer.on('chart-closed', () => fn())
    },
  })
