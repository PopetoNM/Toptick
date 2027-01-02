import { bytes } from './history.js'
import { bitcoinEntry, personalTakers } from './personal-store.js'
import { lower } from './engine.js'
const bridge = () => window.webkit.messageHandlers
export async function readDetail(index, symbol, start, end) {
  const first = Math.floor(start / 86400),
    last = Math.floor((end - 1) / 86400)
  const feed = symbol + '-1'
  const days = Object.keys(index[feed].days)
    .map(Number)
    .filter((d) => d >= first && d <= last)
  if (!days.length) return new Int32Array()
  const rows = bytes(await bridge().history.postMessage({ feed, days }))
  if (rows.length !== 6 * days.reduce((n, d) => n + index[feed].days[d][2], 0))
    throw Error('Incomplete second history')
  return rows.subarray(6 * lower(rows, start, 6), 6 * lower(rows, end, 6))
}
readBTC.revision = bitcoinEntry
export async function readBTC(day, prices) {
  const entry = bitcoinEntry(prices)
  if (entry) return personalTakers(entry, day, prices)
  return new Uint8Array(
    bytes(await bridge().history.postMessage({ feed: 'BTCUSDT-takers', days: [day] })).buffer,
  )
}
export const tradeStorage = {
  async load(symbol) {
    const value = await bridge().tradeFiles?.postMessage({ action: 'load', symbol })
    return value ? JSON.parse(value) : null
  },
  async save(symbol, entry) {
    if (!bridge().tradeFiles) throw Error('The local tape store is unavailable.')
    await bridge().tradeFiles.postMessage({
      action: entry ? 'save' : 'remove',
      symbol,
      value: entry ? JSON.stringify(entry) : '',
    })
  },
}
