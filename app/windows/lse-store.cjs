const fs = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { deflateSync, inflateSync } = require('node:zlib')
const { atomicWrite } = require('./storage.cjs')
const { eastern } = require('./weekly.cjs')
const { LSEError, check } = require('./lse-client.cjs')
const { TickPage, tickLimit, midnight } = require('./lse-page.cjs')

const day = 86400
const week = day * 7
const reserve = 1_500_000_000
const maxIndex = 8_000_000
const series = {
  tape: { width: 16, rows: tickLimit, days: 1 },
  bars: { width: 24, rows: day, days: 10 },
  minutes: { width: 24, rows: 1440, days: 160 },
}
const messages = {
  key: 'LSE rejected the key. Reconnect your personal account.',
  access: 'Access denied. Check Global Markets access on your LSE account.',
  limited: 'LSE limit reached. The download will resume after the reset.',
  unavailable: 'London Strategic Edge is unavailable. Saved ticks are still usable.',
  invalid: 'Tick data failed validation. The affected day was not added.',
  damaged: 'Could not verify local tick data. Existing files were kept.',
  capacity: 'Tick download paused. Keep at least 1.5 GB free.',
  stale: 'LSE has no recent complete days. Retrying later.',
  interrupted: 'More days to download. Progress saved.',
  unsupported: 'This tick export is outside the supported NQ format or size.',
  storage: 'Could not store tick data. Check free disk space.',
}
const downloading = 'Download interrupted. Completed days are available offline.'
const updated = 'Updated. Choose NQ · LSE in New session.'
const unchanged = 'No new complete days yet.'
const statuses = new Set(['', ...Object.values(messages), downloading, updated, unchanged])

function message(error) {
  const code = error?.code
  if (code === 'tooWide') return messages.unsupported
  return typeof code === 'string' && Object.hasOwn(messages, code)
    ? messages[code]
    : messages.storage
}

function available(directory) {
  const { bavail, bsize } = fs.statfsSync(directory)
  return bavail * bsize
}

const validDay = (n) => Number.isInteger(n) && n >= 1 && n <= 24_854
const validTime = (n) => Number.isSafeInteger(n) && n >= 0
const record = (v) => v && typeof v === 'object' && !Array.isArray(v)
const digest = (data) => createHash('sha256').update(data).digest('hex')

function validPage(page, d) {
  if (
    !record(page) ||
    ![page.first, page.last].every((t) => validTime(t) && Math.floor(t / day) === d) ||
    page.first > page.last
  )
    return false
  for (const [name, { width, rows }] of Object.entries(series)) {
    const blob = page[name]
    if (
      !record(blob) ||
      !Number.isInteger(blob.count) ||
      blob.count < width ||
      blob.count % width ||
      blob.count > rows * width ||
      typeof blob.digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(blob.digest)
    )
      return false
  }
  return page.minutes.count <= page.bars.count && page.bars.count / 24 <= page.tape.count / 16
}

function validIndex(state) {
  return (
    record(state) &&
    record(state.days) &&
    record(state.empty) &&
    [state.checked, state.next, state.limitedUntil, state.failures].every(validTime) &&
    state.failures <= 5 &&
    statuses.has(state.status) &&
    (state.cursor == null || validDay(state.cursor)) &&
    Object.entries(state.days).every(
      ([d, page]) => validDay(+d) && String(+d) === d && validPage(page, +d),
    ) &&
    Object.entries(state.empty).every(
      ([d, time]) => validDay(+d) && String(+d) === d && !state.days[d] && validTime(time),
    )
  )
}

// Each series is immutable once published in the index. Never inflate more
// than the validated size and verify the compressed bytes before decoding.
function readBlob(path, { count, digest: expected }) {
  try {
    const stat = fs.statSync(path)
    check(stat.isFile() && stat.size > 0 && stat.size <= count + 65536)
    const encoded = fs.readFileSync(path)
    check(digest(encoded) === expected)
    const bytes = inflateSync(encoded, { maxOutputLength: count })
    check(bytes.length === count)
    return bytes
  } catch {
    throw new LSEError('damaged')
  }
}

async function fetchPage(source, page, from, to) {
  try {
    page.append(await source.ticks(from, to), from, to)
  } catch (error) {
    if (error?.code !== 'tooWide' || to - from <= 3600) throw error
    // Both halves are half-open. A failure in either discards the whole day.
    const mid = from + Math.floor((to - from) / 2)
    await fetchPage(source, page, from, mid)
    await fetchPage(source, page, mid, to)
  }
}

// The bridge serializes refreshes. Reads use only the last committed index,
// including while a worker is downloading or if it exits between writes.
function tickStore(directory, { capacity = available } = {}) {
  const file = join(directory, 'index-v1.json')
  const path = (d, name) => join(directory, d + '.' + name)

  function index() {
    try {
      const stat = fs.statSync(file, { throwIfNoEntry: false })
      if (!stat)
        return {
          days: {},
          empty: {},
          next: 0,
          checked: 0,
          limitedUntil: 0,
          failures: 0,
          status: '',
        }
      check(stat.isFile() && stat.size < maxIndex)
      const state = JSON.parse(fs.readFileSync(file, 'utf8'))
      check(validIndex(state))
      return state
    } catch {
      throw new LSEError('damaged')
    }
  }

  function save(state) {
    const raw = JSON.stringify(state)
    check(Buffer.byteLength(raw) < maxIndex, 'storage')
    atomicWrite(file, raw)
  }

  function snapshot() {
    const { checked, next, limitedUntil, status, empty, days } = index()
    // Integer property names enumerate in ascending order.
    const result = { checked, next, limitedUntil, status, empty: Object.keys(empty).map(Number) }
    const keys = Object.keys(days)
    if (keys.length) {
      const entry = {
        first: days[keys[0]].first,
        cursor: days[keys.at(-1)].last,
        rows: 0,
        days: {},
        finished: true,
      }
      let ticks = 0
      for (const d of keys) {
        const page = days[d]
        const rows = page.bars.count / 24
        entry.days[d] = [page.first, page.last, rows]
        entry.rows += rows
        ticks += page.tape.count / 16
      }
      result.entry = entry
      result.ticks = ticks
    }
    return result
  }

  function read(name, days) {
    check(typeof name === 'string' && Object.hasOwn(series, name))
    check(Array.isArray(days) && days.length > 0 && days.length <= series[name].days)
    let previous = 0
    for (const d of days) {
      check(validDay(d) && d > previous)
      previous = d
    }
    const entries = index().days
    const blocks = []
    for (const d of days) {
      if (entries[d]) blocks.push(readBlob(path(d, name), entries[d][name]))
    }
    return blocks.length === 1 ? blocks[0] : Buffer.concat(blocks)
  }

  function due(now, force = false) {
    check(validTime(now))
    const state = index()
    return now >= state.checked && now >= state.limitedUntil && (force || now >= state.next)
  }

  async function download(source, d) {
    check(capacity(directory) > reserve + 128_000_000, 'capacity')
    const page = new TickPage()
    await fetchPage(source, page, midnight(d), midnight(d + 1))
    if (!page.count) return null
    const data = page.finish(d)
    check(
      capacity(directory) > reserve + data.tape.length + data.bars.length + data.minutes.length,
      'capacity',
    )
    const entry = { first: data.first, last: data.last }
    for (const name of Object.keys(series)) {
      const encoded = deflateSync(data[name])
      atomicWrite(path(d, name), encoded)
      entry[name] = { count: data[name].length, digest: digest(encoded) }
    }
    return entry
  }

  async function refresh(source, now, force = false, preview) {
    if (!due(now, force)) return
    fs.mkdirSync(directory, { recursive: true })
    const state = index()
    state.checked = now
    state.next = now + 3600
    state.status = downloading
    save(state)
    try {
      const latest = preview ?? (await source.latest())
      check(Number.isInteger(latest) && latest > 0 && latest <= now + 300 && latest < 2147483647)
      // Require a later ET date in the provider's tape and a full 24 h delay.
      const end = Math.floor(eastern(Math.min(latest, now - day)) / day) - 1
      check(end > 7 && latest > now - 14 * day, 'stale')
      const first = state.cursor ?? end - 6
      const pending = Object.keys(state.empty)
        .map(Number)
        .filter((d) => d >= end - 14 && d < first && now - state.empty[d] >= day)
      for (let d = first; d <= end && d < first + 10; d++) pending.push(d)
      let added = false
      for (const d of pending) {
        // Saturday is closed. Sunday evening belongs to the Sunday file.
        if ((d + 4) % 7 !== 6 && !state.days[d]) {
          const entry = await download(source, d)
          if (entry) {
            state.days[d] = entry
            delete state.empty[d]
            added = true
          } else {
            state.empty[d] = now
          }
        }
        state.cursor = Math.max(d + 1, state.cursor ?? 0)
        save(state)
      }
      check(state.cursor > end, 'interrupted')
      check(Number(Object.keys(state.days).at(-1)) >= end - 6 && latest > now - week, 'stale')
      state.status = added ? updated : unchanged
      state.next = now + week
      state.failures = 0
      state.limitedUntil = 0
    } catch (error) {
      state.failures = Math.min(5, state.failures + 1)
      let delay = Math.min(day, 3600 * 2 ** (state.failures - 1))
      if (error?.code === 'limited') {
        delay = Number.isSafeInteger(error.seconds)
          ? Math.max(60, Math.min(error.seconds, 2 * week))
          : 60
        state.limitedUntil = now + delay
      } else if (error?.code === 'interrupted') delay = 3600
      else if (error?.code === 'key' || error?.code === 'access') delay = day
      state.next = now + delay
      state.status = message(error)
    }
    save(state)
  }
  return { snapshot, read, due, refresh }
}

module.exports = { tickStore, message }
