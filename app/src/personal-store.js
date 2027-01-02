import { isExtra, market, marketSymbols } from './markets.js'
import { csvMinutes } from './personal-csv.js'

export const personalSymbols = marketSymbols.filter(isExtra)
const btc = 'BTCUSDT'
const day = 86400
const block = 32 * day
const keyOf = (t) => Math.floor(t / block)
const width = (symbol) => (symbol === btc ? 40 : 28)
const bridge = (symbol, action, args = {}) => {
  const host = globalThis.window?.webkit?.messageHandlers?.tradeFiles
  if (!host) throw Error('Local market storage requires the desktop app.')
  return host.postMessage({ action, symbol, ...args })
}

// The native store owns only bounded opaque files and one atomic index per
// instrument. Keep the much larger minute pages out of startup and session saves.
const data = new WeakMap()
const catalogs = new WeakSet()
const bitcoinWindows = new WeakMap()
const errors = new Map()
export const personalMarketError = (symbol) => errors.get(symbol) || ''
export const personalEntry = (entry) => data.has(entry)
let bitcoin
export const bitcoinEntry = (prices) => bitcoinWindows.get(prices) || bitcoin

function encode(bytes) {
  if (bytes.toBase64) return bytes.toBase64()
  let s = ''
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(s)
}
function decode(s) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s)
  const raw = atob(s),
    bytes = new Uint8Array(raw.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
// Catch torn writes and accidental corruption before a page reaches the engine.
function checksum(bytes) {
  let sum = 2166136261
  for (let i = 0; i < bytes.length; i++) sum = Math.imul(sum ^ bytes[i], 16777619)
  return sum >>> 0
}
async function write(symbol, bytes, staged) {
  const id = await bridge(symbol, 'marketWrite', { value: encode(bytes) })
  staged.add(id)
  return { id, size: bytes.length, sum: checksum(bytes) }
}
async function read(symbol, ref) {
  const bytes = decode(await bridge(symbol, 'marketRead', { id: ref.id }))
  if (bytes.length !== ref.size || checksum(bytes) !== ref.sum)
    throw Error('Damaged local ' + symbol + ' history.')
  return bytes
}
function register(index, archive) {
  const { symbol, days, pages, hours } = archive
  const valid = (ref) =>
    /^[0-9a-f]{32}$/.test(ref?.id) &&
    Number.isInteger(ref.size) &&
    ref.size > 0 &&
    Number.isInteger(ref.sum)
  const sizes = {}
  let rows = 0,
    first,
    cursor
  if (archive.version !== 1 || !valid(hours) || hours.size % 28) throw Error()
  for (const [d, bounds] of Object.entries(days)) {
    const [a, b, n] = bounds
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a <= 0 ||
      b > 2147483647 ||
      b < a ||
      a % 60 ||
      b % 60 ||
      String(Math.floor(a / day)) !== d ||
      Math.floor(b / day) !== +d ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > (b - a) / 60 + 1
    )
      throw Error()
    first ??= a
    cursor = b
    rows += n
    const key = keyOf(a)
    sizes[key] = (sizes[key] || 0) + n * width(symbol)
  }
  if (
    !rows ||
    Object.keys(pages).length !== Object.keys(sizes).length ||
    !Object.keys(sizes).every((k) => valid(pages[k]) && pages[k].size === sizes[k])
  )
    throw Error()
  const entry = { days, rows, first, cursor, finished: true }
  data.set(entry, { archive })
  index[symbol + '-60'] = entry
  if (symbol === btc) bitcoin = entry
  return entry
}

export async function personalCatalogue() {
  const index = {}
  catalogs.add(index)
  bitcoin = undefined
  errors.clear()
  for (const symbol of personalSymbols) {
    try {
      const raw = await bridge(symbol, 'marketIndex')
      if (!raw) continue
      const archive = JSON.parse(raw)
      if (archive.symbol !== symbol) throw Error()
      register(index, archive)
    } catch {
      errors.set(
        symbol,
        'Could not open local ' +
          symbol +
          ' history. Check file access and restart. Saved files were kept.',
      )
    }
  }
  return index
}

// Little-endian time, OHLC in quote ticks and Float64 volume. BTC stores
// total and taker buy quantities as exact integer satoshis, then uint32 trades.
function pack(rows, stride) {
  const bytes = new Uint8Array(rows.length * stride)
  const view = new DataView(bytes.buffer)
  let p = 0
  for (const row of rows) {
    for (let i = 0; i < 5; i++) view.setInt32(p + 4 * i, row[i], true)
    view.setFloat64(p + 20, row[5], true)
    if (stride === 40) {
      view.setFloat64(p + 28, row[6], true)
      view.setUint32(p + 36, row[7], true)
    }
    p += stride
  }
  return bytes
}
function unpack(bytes, stride) {
  const view = new DataView(bytes.buffer)
  const result = []
  for (let p = 0; p < bytes.length; p += stride) {
    const row = [
      view.getInt32(p, true),
      view.getInt32(p + 4, true),
      view.getInt32(p + 8, true),
      view.getInt32(p + 12, true),
      view.getInt32(p + 16, true),
      view.getFloat64(p + 20, true),
    ]
    if (stride === 40) row.push(view.getFloat64(p + 28, true), view.getUint32(p + 36, true))
    result.push(row)
  }
  return result
}
function summarize(rows, symbol, days) {
  const hours = []
  let d, volume, bounds
  for (const [t, o, h, l, c, v] of rows) {
    const date = Math.floor(t / day)
    if (date !== d) {
      d = date
      volume = 0
      bounds = days[d] = [t, t, 0]
    }
    volume += v
    if (symbol === btc && !Number.isSafeInteger(volume))
      throw Error('BTC daily volume exceeds exact precision.')
    bounds[1] = t
    bounds[2]++
    const start = t - (t % 3600)
    const last = hours.at(-1)
    if (last?.[0] !== start) hours.push([start, o, h, l, c, v])
    else {
      last[2] = Math.max(last[2], h)
      last[3] = Math.min(last[3], l)
      last[4] = c
      last[5] += v
    }
  }
  return hours
}

let busy = false
export async function importPersonalMarket(index, symbol, files, progress) {
  if (!catalogs.has(index) || !personalSymbols.includes(symbol))
    throw Error('Choose a local FX pair or BTCUSDT.')
  if (errors.has(symbol)) throw Error(errors.get(symbol))
  if (index[symbol + '-60']?.replayArchive)
    throw Error('This symbol belongs to the restored replay archive. Its prices were kept.')
  if (busy) throw Error('Another market import is in progress.')
  busy = true
  const staged = new Set()
  try {
    const old = data.get(index[symbol + '-60'])?.archive
    const pages = { ...old?.pages },
      days = { ...old?.days }
    const replacements = new Map()
    let key,
      pending,
      changed,
      added = 0
    async function flush() {
      if (!changed) return
      const rows = [...pending.values()].sort((a, b) => a[0] - b[0])
      replacements.set(key, summarize(rows, symbol, days))
      if (pages[key]) staged.add(pages[key].id)
      pages[key] = await write(symbol, pack(rows, width(symbol)), staged)
      changed = false
    }
    for await (const batch of csvMinutes(symbol, Array.from(files), (p) => progress?.(p * 0.94))) {
      for (const row of batch) {
        const t = row[0]
        if (key !== keyOf(t)) {
          await flush()
          key = keyOf(t)
          pending = new Map()
          if (pages[key]) {
            const saved = unpack(await read(symbol, pages[key]), width(symbol))
            for (const r of saved) pending.set(r[0], r)
          }
        }
        const previous = pending.get(t)
        if (previous) {
          if (!previous.every((v, i) => v === row[i]))
            throw Error(
              'Conflicting ' +
                symbol +
                ' candle at ' +
                new Date(t * 1000).toISOString() +
                '. Existing minutes were kept.',
            )
        } else {
          pending.set(t, row)
          changed = true
          added++
        }
      }
    }
    await flush()
    let entry = index[symbol + '-60']
    if (added) {
      const hourly = old
        ? unpack(await read(symbol, old.hours), 28).filter((r) => !replacements.has(keyOf(r[0])))
        : []
      for (const group of replacements.values()) hourly.push(...group)
      hourly.sort((a, b) => a[0] - b[0])
      if (old) staged.add(old.hours.id)
      const hours = await write(symbol, pack(hourly, 28), staged)
      const archive = { version: 1, symbol, days, pages, hours }
      await bridge(symbol, 'marketCommit', {
        value: JSON.stringify(archive),
        previous: old?.hours.id || '',
      })
      entry = register(index, archive)
      staged.delete(hours.id)
      for (const ref of Object.values(pages)) staged.delete(ref.id)
    }
    progress?.(1)
    return { rows: entry.rows, first: entry.first, last: entry.cursor, added }
  } finally {
    // Includes abandoned pages on parse failure. Both hosts check the current
    // committed index once more before removing any file.
    if (staged.size) {
      try {
        await bridge(symbol, 'marketClean', { value: JSON.stringify([...staged]) })
      } catch {
        /* An unused page is harmless if the disk is unavailable. */
      }
    }
    busy = false
  }
}

function decoded(bytes, symbol, stride, keep, count) {
  const view = new DataView(bytes.buffer)
  const rows = new Float64Array(count * 6)
  const scale = market(symbol).scale / 100
  let i = 0
  for (let p = 0; p < bytes.length; p += stride) {
    const t = view.getInt32(p, true)
    if (keep && !keep.has(Math.floor(t / day))) continue
    rows[i++] = t
    for (let j = 1; j <= 4; j++) rows[i++] = view.getInt32(p + j * 4, true) / scale
    rows[i++] = view.getFloat64(p + 20, true) / (symbol === btc ? 1e8 : 1)
  }
  if (i !== rows.length) throw Error('Incomplete local ' + symbol + ' history.')
  return rows
}
async function page(state, key) {
  const { archive } = state
  const ref = archive.pages[key]
  if (!ref) throw Error('Missing local ' + archive.symbol + ' history.')
  if (state.recent?.id === ref.id) return state.recent.bytes
  const bytes = await read(archive.symbol, ref)
  state.recent = { id: ref.id, bytes }
  return bytes
}
export async function personalRows(entry, dates) {
  const state = data.get(entry)
  const { symbol, days } = state.archive
  const groups = new Map()
  let count = 0
  for (const d of dates) {
    const k = keyOf(d * day)
    if (!groups.has(k)) groups.set(k, new Set())
    groups.get(k).add(d)
    count += days[d][2]
  }
  const rows = new Float64Array(count * 6)
  let start = 0
  for (const [k, dates] of groups) {
    const n = [...dates].reduce((n, d) => n + days[d][2], 0)
    rows.set(decoded(await page(state, k), symbol, width(symbol), dates, n), start)
    start += n * 6
  }
  if (symbol === btc) bitcoinWindows.set(rows, entry)
  return rows
}
export async function personalHours(entry) {
  const state = data.get(entry)
  if (!state.context) {
    const { symbol, hours } = state.archive
    state.context = decoded(await read(symbol, hours), symbol, 28, null, hours.size / 28)
  }
  return state.context
}
export async function personalTakers(entry, date, prices) {
  const n = entry.days[date]?.[2]
  if (!n) throw Error('Missing BTC flow on this UTC date.')
  // An open replay can retain its original prices after an import. Committed
  // minutes never change. Omit only the new rows absent from that snapshot.
  const keep = entry !== bitcoin ? new Set() : null
  if (keep) {
    for (let i = 0; i < prices.length; i += 6)
      if (Math.floor(prices[i] / day) === date) keep.add(prices[i])
  }
  const bytes = await page(data.get(bitcoin), keyOf(date * day))
  const src = new DataView(bytes.buffer)
  const out = new DataView(new ArrayBuffer(n * 24))
  let p = 0
  for (let offset = 0; offset < bytes.length; offset += 40) {
    const t = src.getInt32(offset, true)
    if (Math.floor(t / day) !== date || (keep && !keep.has(t))) continue
    const total = src.getFloat64(offset + 20, true),
      buy = src.getFloat64(offset + 28, true)
    out.setInt32(p, t, true)
    out.setBigUint64(p + 4, BigInt(buy), true)
    out.setBigUint64(p + 12, BigInt(total - buy), true)
    out.setUint32(p + 20, src.getUint32(offset + 36, true), true)
    p += 24
  }
  if (p !== out.byteLength) throw Error('Incomplete local BTC flow.')
  return new Uint8Array(out.buffer)
}
