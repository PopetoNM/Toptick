// Parsing, compression and checksums must never stall chart input or saving.
const { parentPort, workerData } = require('node:worker_threads')
const { tickStore, message } = require('./lse-store.cjs')
const { client, LSEError } = require('./lse-client.cjs')
const { microStore } = require('./lse-micro.cjs')

async function execute({ dir, action, days, key, now, force, latest, symbol, step, week }) {
  if (action === 'microList') return JSON.stringify(microStore(dir).list())
  if (action === 'microRead') return microStore(dir).read(symbol, days, step).toString('base64')
  if (action === 'microFetch') {
    try {
      return JSON.stringify({ page: await microStore(dir).fetchWeek(client(key), symbol, week) })
    } catch (error) {
      return JSON.stringify(
        error instanceof LSEError
          ? { issue: error.code, seconds: error.seconds }
          : { issue: 'invalid' },
      )
    }
  }
  const store = tickStore(dir)
  if (action === 'refresh') {
    await store.refresh(client(key), now, force, latest)
    return true
  }
  return store.read(action, days).toString('base64')
}
execute(workerData).then(
  (value) => parentPort.postMessage({ value }),
  (error) => parentPort.postMessage({ error: message(error) }),
)
