import { date, lower } from './engine.js'
import { bytes } from './history.js'

export const lseWidth = 4 // ET second, nanoseconds, cents, contracts
const dayLength = 86400

// Keep the native little-endian Int32 pages packed. Equal timestamps, including
// identical rows, are separate events in their original order.
function decode(encoded, day) {
  if (typeof encoded !== 'string' || encoded.length % 4) throw Error()
  const rows = bytes(encoded)
  if (rows.length % lseWidth || (encoded && !rows.length)) throw Error()
  const start = day * dayLength
  for (let i = 0; i < rows.length; i += lseWidth) {
    const time = rows[i],
      nanos = rows[i + 1],
      price = rows[i + 2]
    if (
      time < start ||
      time >= start + dayLength ||
      nanos < 0 ||
      nanos >= 1e9 ||
      price <= 0 ||
      price % 25 ||
      rows[i + 3] <= 0 ||
      (i && (time < rows[i - 4] || (time === rows[i - 4] && nanos < rows[i - 3])))
    )
      throw Error()
  }
  return rows
}

// A futures session touches at most two ET calendar days. Share those pages
// across panes, cap outstanding native reads too, and skip evicted responses.
export function createLsePages(notify) {
  const pages = new Map()
  let active = 0,
    sequence = 0
  async function load(page) {
    active++
    page.started = true
    const { day } = page
    const bridge = globalThis.window?.webkit?.messageHandlers?.lseTicks
    try {
      const encoded = await bridge.postMessage({ action: 'tape', days: [day] })
      if (pages.get(day) === page) page.data = decode(encoded, day)
    } catch {
      // A synchronously failing bridge must not re-enter chart rendering.
      await Promise.resolve()
      page.error = true
      page.status = bridge?.postMessage
        ? 'Could not load London Strategic Edge ticks for ' +
          date(day * dayLength) +
          ' ET. Retry from Settings.'
        : 'London Strategic Edge tick reader is unavailable. Retry from Settings.'
    } finally {
      active--
      pump()
      if (pages.get(day) === page) notify()
    }
  }
  function pump() {
    for (const page of pages.values()) {
      if (active >= 2) break
      if (!page.started) load(page)
    }
  }
  function read({ start, end }) {
    const first = Math.floor(start / dayLength)
    const last = Math.floor((end - 1) / dayLength)
    const needed = []
    for (let day = first; day <= last; day++) {
      const page = pages.get(day) ?? { day, id: ++sequence }
      pages.delete(day)
      pages.set(day, page)
      needed.push(page)
    }
    while (pages.size > 2) pages.delete(pages.keys().next().value)
    pump()
    const failure = needed.find((page) => page.error)
    if (failure) return failure
    if (needed.some((page) => !page.data)) return { status: 'Loading London Strategic Edge ticks…' }
    // Accumulators keep only this identity, never references to evicted buffers.
    return { id: needed.map((page) => page.id).join('/'), pages: needed.map((page) => page.data) }
  }
  return {
    read,
    retry() {
      for (const [day, page] of pages) if (page.error) pages.delete(day)
    },
  }
}

// A pinned bar or cluster must start with the same tick direction as the
// full series. Look back only to the reset, including sub-filter prints.
export function seedTickRule(pages, reset, start) {
  let previous
  if (start > reset) {
    for (let n = pages.length - 1; n >= 0; n--) {
      const rows = pages[n]
      for (let i = (lower(rows, start, lseWidth) - 1) * lseWidth; i >= 0; i -= lseWidth) {
        if (rows[i] < reset) break
        const tick = rows[i + 2] / 25
        previous ??= tick
        if (tick !== previous) return { previous, direction: Math.sign(previous - tick) }
      }
    }
  }
  return { previous, direction: 0 }
}
