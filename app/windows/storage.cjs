const fs = require('node:fs')
const { join } = require('node:path')
const { randomUUID } = require('node:crypto')
const { promisify } = require('node:util')
const inflate = promisify(require('node:zlib').inflate)
const read = promisify(fs.read)

function atomicWrite(file, raw) {
  const part = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(part, raw, { flag: 'wx', flush: true, mode: 0o600 })
    fs.renameSync(part, file)
  } finally {
    fs.rmSync(part, { force: true })
  }
}

const record = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const records = (value) => Array.isArray(value) && value.every(record)
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0

// Check the fields needed to reopen a replay, including pre-Studio saves.
// Feed availability belongs to the history reader, not snapshot validation.
function validReplay(item) {
  return (
    nonempty(item?.id) &&
    nonempty(item.source) &&
    [1, 60].includes(item.base) &&
    item.source.endsWith('-' + item.base) &&
    Number.isSafeInteger(item.at) &&
    item.at > 0 &&
    item.at <= 8640000000000 &&
    nonempty(item.active) &&
    record(item.tf) &&
    record(item.account?.r) &&
    records(item.account.trades) &&
    records(item.drawings)
  )
}

function validSession(raw) {
  if (typeof raw !== 'string') return false
  try {
    const { items, last, deleted = [] } = JSON.parse(raw)
    return (
      Array.isArray(items) &&
      items.every(validReplay) &&
      Array.isArray(deleted) &&
      deleted.every((row) => validReplay(row?.item)) &&
      typeof last === 'string' &&
      (last ? items.some((s) => s.id === last) : items.length > 0 || deleted.length > 0)
    )
  } catch {
    return false
  }
}

function readSnapshot(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    // Retry a sharing violation once. Any further error (even a disappearing
    // file) leaves both snapshots untouched until the next launch.
    if (error.code === 'EBUSY') return fs.readFileSync(file, 'utf8')
    throw error
  }
}

// The stored envelope includes JSON escaping and metadata in addition to
// the 128 MiB import. Avoid parsing oversized files on the main process.
const tapeLimit = 256 * 1024 * 1024
function loadTape(file) {
  try {
    const info = fs.lstatSync(file)
    if (!info.isFile() || !info.size || info.size > tapeLimit) throw Error()
    return fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw Error('Could not read the local trade tape.')
  }
}

// Renderer imports are immutable binary pages. Commit the small index last,
// so an interrupted CSV never hides the previous replay or its journal.
const marketSymbols = [
  'EURUSD',
  'GBPJPY',
  'GBPUSD',
  'USDJPY',
  'AUDUSD',
  'NZDUSD',
  'EURGBP',
  'BTCUSDT',
]
const pageLimit = 18 * 1024 * 1024
const indexLimit = 2 * 1024 * 1024
function marketStore(root, { action, symbol, id, value, previous }) {
  if (!marketSymbols.includes(symbol)) throw Error('Unknown local market')
  const dir = join(root, 'Trades', 'Markets', symbol)
  const file = join(dir, 'index.json')
  function part(key) {
    if (typeof key !== 'string' || !/^[0-9a-f]{32}$/.test(key)) throw Error('Invalid local page')
    return join(dir, key + '.bin')
  }
  function size(path, limit) {
    const stat = fs.lstatSync(path)
    if (!stat.isFile() || !stat.size || stat.size > limit) throw Error('Invalid local market file')
    return stat.size
  }
  function index() {
    try {
      size(file, indexLimit)
      return fs.readFileSync(file, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return ''
      throw error
    }
  }
  if (action === 'marketIndex') return index()
  if (action === 'marketRead') {
    const path = part(id)
    size(path, pageLimit)
    return fs.readFileSync(path, 'base64')
  }
  if (action === 'marketWrite') {
    if (typeof value !== 'string' || !value.length || value.length > (pageLimit * 4) / 3)
      throw Error('Invalid local market page')
    const bytes = Buffer.from(value, 'base64')
    if (!bytes.length || bytes.toString('base64') !== value)
      throw Error('Invalid local market data')
    const key = randomUUID().replaceAll('-', '')
    fs.mkdirSync(dir, { recursive: true })
    atomicWrite(part(key), bytes)
    return key
  }
  if (typeof value !== 'string' || Buffer.byteLength(value) > indexLimit)
    throw Error('Invalid local market index')
  const raw = index()
  if (action === 'marketClean') {
    for (const key of JSON.parse(value)) {
      if (!raw.includes(key)) fs.rmSync(part(key), { force: true })
    }
    return ''
  }
  if (action !== 'marketCommit') throw Error('Unknown local market request')
  const next = JSON.parse(value)
  if (
    next.version !== 1 ||
    next.symbol !== symbol ||
    !record(next.days) ||
    !record(next.pages) ||
    !Object.keys(next.pages).length ||
    previous !== (raw ? JSON.parse(raw).hours.id : '')
  )
    throw Error('Local market changed. Reopen Toptick and try again.')
  for (const ref of [next.hours, ...Object.values(next.pages)]) {
    if (size(part(ref.id), pageLimit) !== ref.size) throw Error('Incomplete local market page')
  }
  atomicWrite(file, value)
  return ''
}

function store(root) {
  const current = join(root, 'sessions.json'),
    backup = join(root, 'previous.json')
  let initial = null,
    readOnly = false,
    rotated = false
  try {
    fs.mkdirSync(root, { recursive: true })
    for (const path of [current, backup]) {
      const raw = readSnapshot(path)
      if (raw === null) continue
      if (validSession(raw)) {
        initial = raw
        readOnly = false
        rotated = path === backup
        break
      }
      readOnly = true
    }
  } catch {
    readOnly = true
  }
  return {
    get initial() {
      return initial
    },
    readOnly,
    save(raw) {
      if (readOnly || !validSession(raw)) throw Error('Cannot save a damaged replay')
      // Keep one launch checkpoint, including the very first successful save.
      if (!rotated) atomicWrite(backup, initial ?? raw)
      atomicWrite(current, raw)
      rotated = true
      initial = raw
    },
    tape(request) {
      const { action, symbol, value } = request
      if (typeof action === 'string' && action.startsWith('market'))
        return marketStore(root, request)
      if (!['NQ', 'MNQ'].includes(symbol)) throw Error('Unknown instrument')
      const file = join(root, 'Trades', symbol + '.json')
      if (action === 'load') return loadTape(file)
      if (action === 'remove') {
        fs.rmSync(file, { force: true })
        return ''
      }
      if (action !== 'save' || typeof value !== 'string' || Buffer.byteLength(value) > tapeLimit)
        throw Error('Invalid trade request')
      const entry = JSON.parse(value)
      if (
        !entry ||
        typeof entry.text !== 'string' ||
        !entry.text.trim() ||
        !['ET', 'UTC'].includes(entry.zone) ||
        !['standard', 'databento'].includes(entry.sides)
      )
        throw Error('Invalid trade tape')
      fs.mkdirSync(join(root, 'Trades'), { recursive: true })
      atomicWrite(file, value)
      return ''
    },
  }
}

const feedKeys = {
  History: ['MNQ-60', 'MNQ-1', 'MES-60', 'MES-1'],
  Markets: marketSymbols.map((s) => s + '-60'),
}
const hourLimit = 4 * 1024 * 1024
class ReplayArchiveError extends Error {}

// Only the two optional folders may be absent. lstat also excludes Windows
// junctions. Recheck every component on each read, even after loading the index.
function archiveDirectory(path) {
  const stat = fs.lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw Error('Invalid archive directory')
  return !!stat
}

function openArchiveFile(root, parts, limit) {
  let path = root
  for (const part of parts) {
    if (!archiveDirectory(path)) throw Error('Missing archive directory')
    path = join(path, part)
  }
  const info = fs.lstatSync(path, { bigint: true })
  if (!info.isFile() || !info.size || info.size > limit) throw Error('Invalid archive file')
  const fd = fs.openSync(path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  try {
    // Pin the checked file and bound the read even if a copy is in progress.
    const stat = fs.fstatSync(fd, { bigint: true })
    if (!stat.isFile() || info.dev !== stat.dev || info.ino !== stat.ino || info.size !== stat.size)
      throw Error('Archive file changed')
    return { fd, data: Buffer.alloc(Number(stat.size)) }
  } catch (error) {
    fs.closeSync(fd)
    throw error
  }
}

async function archiveBytes(root, parts, limit) {
  const { fd, data } = openArchiveFile(root, parts, limit)
  try {
    const { bytesRead } = await read(fd, data)
    if (bytesRead !== data.length) throw Error('Incomplete archive file')
    return data
  } finally {
    fs.closeSync(fd)
  }
}

function archiveSeries(key, entry) {
  if (!record(entry) || !record(entry.days)) throw Error('Invalid archive feed')
  const step = key.endsWith('-1') ? 1 : 60
  let first, cursor, rows = 0
  for (const [day, bounds] of Object.entries(entry.days)) {
    if (!Array.isArray(bounds) || bounds.length !== 3 || !bounds.every(Number.isSafeInteger))
      throw Error('Invalid archive day')
    const [a, b, count] = bounds
    if (
      +day < 17500 || +day > 22000 || a <= 0 || b > 2147483647 || b < a || a % step || b % step ||
      String(Math.floor(a / 86400)) !== day || Math.floor(b / 86400) !== +day ||
      count < 1 || count > (b - a) / step + 1 || (count === 1) !== (a === b)
    ) throw Error('Invalid archive bounds')
    first ??= a
    cursor = b
    rows += count
  }
  if (
    !rows || entry.rows !== rows || entry.first !== first || entry.cursor !== cursor ||
    (entry.finished !== undefined && entry.finished !== true)
  ) throw Error('Invalid archive totals')
  // Never let extra metadata impersonate an imported page, LSE or weekly feed.
  // Older importers counted source batches rather than day files.
  const series = { first, cursor, rows, days: entry.days }
  if (entry.recoveryOnly === true) series.recoveryOnly = true
  for (const field of ['files', 'finished', 'source', 'volume']) {
    if (!Object.hasOwn(entry, field)) continue
    if (['source', 'volume'].includes(field) && typeof entry[field] !== 'string')
      throw Error('Invalid archive metadata')
    series[field] = entry[field]
  }
  return series
}

function archiveIndex(root) {
  const index = {}
  try {
    if (!archiveDirectory(root)) return
    for (const [folder, keys] of Object.entries(feedKeys)) {
      if (!archiveDirectory(join(root, folder))) continue
      const { fd, data } = openArchiveFile(root, [folder, 'index.json'], indexLimit)
      try {
        if (fs.readSync(fd, data) !== data.length) throw Error('Incomplete archive index')
      } finally {
        fs.closeSync(fd)
      }
      const table = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
      if (!record(table)) throw Error('Invalid archive index')
      for (const [key, entry] of Object.entries(table)) {
        if (!keys.includes(key)) throw Error('Unknown archive feed')
        index[key] = archiveSeries(key, entry)
      }
    }
    if (Object.keys(index).length) return index
  } catch (cause) {
    throw new ReplayArchiveError(
      'Could not load ReplayArchive. Check the folders and index files, then reopen Toptick. Your saved sessions are unchanged.',
      { cause },
    )
  }
}

function history(studio, packed = false, replayArchive) {
  const archive = (name) => join(studio, packed ? name + '.asar' : name)
  const index = {}
  for (const [dir, keys] of Object.entries(feedKeys)) {
    const data = JSON.parse(fs.readFileSync(join(archive(dir), 'index.json'), 'utf8'))
    if (dir === 'History' && data.personalHistory === true && Object.keys(data).length === 1) {
      index.personalHistory = true
      continue
    }
    if (dir === 'Markets' && index.personalHistory) {
      if (!data || Array.isArray(data) || typeof data !== 'object' || Object.keys(data).length)
        throw Error('Unexpected bundled markets')
      continue
    }
    for (const key of keys) {
      if (!data[key]?.days) throw Error('Missing local feed ' + key)
      index[key] = data[key]
    }
  }
  // Validate both bundled manifests before considering any user-supplied data.
  const local = index.personalHistory && replayArchive && archiveIndex(replayArchive)
  if (local) index.replayArchive = local
  const catalog = JSON.stringify(index)
  const feeds = local || index
  async function blocksFor({ feed, days }) {
    if (typeof feed !== 'string') throw Error('Unknown feed')
    const symbol = feed.split('-')[0]
    const market = marketSymbols.includes(symbol),
      takers = feed === 'BTCUSDT-takers'
    if (!market && !['MNQ', 'MES'].includes(symbol)) throw Error('Unknown feed')
    const rowSize = market && !takers ? 28 : 24,
      folder = market ? 'Markets' : 'History'
    const load = (parts, limit) => local
      ? archiveBytes(replayArchive, [folder, ...parts], limit)
      : fs.promises.readFile(join(archive(folder), ...parts))
    if (feed === symbol + '-3600') {
      if (!feeds[symbol + '-60'] && !feeds[symbol + '-1']) throw Error('Unknown feed')
      const data = await load([feed + '.bin'], hourLimit)
      if (!data.length || data.length > hourLimit || data.length % rowSize)
        throw Error('Invalid hourly data')
      return data.toString('base64')
    }
    const series = feeds[takers ? 'BTCUSDT-60' : feed],
      second = feed.endsWith('-1')
    if (
      !series ||
      !Array.isArray(days) ||
      !days.length ||
      days.length > (takers ? 1 : second ? 12 : 240) ||
      !days.every((d) => Number.isSafeInteger(d) && series.days[d])
    )
      throw Error('Invalid replay range')
    const blocks = []
    for (const d of days) {
      const size = series.days[d][2] * rowSize
      if (!Number.isSafeInteger(size) || size <= 0 || size > (second ? 86400 : 1440) * rowSize)
        throw Error('Corrupt index')
      // Allow zlib framing and incompressible input, never unbounded padding.
      const body = await load([feed, d + '.z'], size + 4096)
      const block = await inflate(body, { maxOutputLength: size })
      if (block.length !== size) throw Error('Incomplete replay data')
      blocks.push(block)
    }
    return Buffer.concat(blocks).toString('base64')
  }
  return async (request) => {
    if (request.feed === 'index') return catalog
    if (!local) return blocksFor(request)
    try {
      return await blocksFor(request)
    } catch (cause) {
      throw new ReplayArchiveError('Missing or damaged ReplayArchive data.', { cause })
    }
  }
}
module.exports = { store, history, atomicWrite, ReplayArchiveError }
