// Match the existing Studio interface and keep Pine in disposable browser workers.
;(() => {
  const host = window.toptickNative
  const saved = host.load()
  if (saved.initial) window.localSessions = JSON.parse(saved.initial)
  if (saved.readOnly)
    window.addEventListener('load', () => setTimeout(() => window.saveError(), 800))
  host.onAppUpdate?.((status) => window.showAppUpdate?.(status))
  host.onUpdatePreferences?.((detail) =>
    window.dispatchEvent(new CustomEvent('toptick-update-change', { detail })),
  )
  host.onUpdates(() => window.marketUpdates?.())
  host.onChartClosed(() => window.syncedScreenClosed?.())
  const studies = new Map()
  function close(id, reason) {
    const p = studies.get(id)
    if (!p) return
    p.worker.terminate()
    clearTimeout(p.timer)
    studies.delete(id)
    p.reject?.(Error(reason))
  }
  async function study({ id, request, close: dispose }) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw Error('Invalid study')
    if (dispose) {
      close(id, 'Study removed')
      return true
    }
    if (
      typeof request !== 'string' ||
      new TextEncoder().encode(request).length > 1500000 ||
      (!studies.has(id) && studies.size >= 9)
    )
      throw Error('Too many studies or candles')
    if (!studies.has(id)) studies.set(id, { worker: new Worker('pine-worker.js') })
    const p = studies.get(id)
    if (p.reject) throw Error('Study already running')
    return new Promise((resolve, reject) => {
      p.reject = reject
      p.timer = setTimeout(() => close(id, 'Study timed out'), 6000)
      p.worker.onerror = () => close(id, 'Indicator execution failed')
      p.worker.onmessage = ({ data }) => {
        if (typeof data !== 'string' || data.length > 12000000)
          return close(id, 'Invalid study reply')
        clearTimeout(p.timer)
        p.reject = null
        resolve(data)
      }
      p.worker.postMessage(request)
    })
  }
  window.webkit = {
    messageHandlers: {
      storage: {
        postMessage: (raw) => {
          if (!host.save(raw)) throw Error('Unable to save')
        },
      },
      history: { postMessage: host.history },
      tradeFiles: { postMessage: host.tape },
      appUpdates: host.appUpdates ? { postMessage: host.appUpdates } : undefined,
      weekly: { postMessage: host.weekly },
      lseTicks: { postMessage: host.ticks },
      tradeMovie: { postMessage: host.movie },
      pine: { postMessage: study },
      studio: {
        postMessage: async (action) => {
          const result = await host.studio(action)
          if (result === 'price') window.priceCopied?.()
          if (result === 'capture') window.snapshotCopied?.()
        },
      },
      diagnostic: { postMessage: (msg) => console.error(msg) },
    },
  }
})()
