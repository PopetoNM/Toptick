// The Mac presents the secure credential sheet. Only status and a small
// index cross into WebKit. Charts request the actual days they need.
export function tickUpdates(bridge, apply, clock, changed) {
  let state = { connected: false, busy: false, next: 0, status: '' }
  let retry = 0
  async function check(action) {
    if (state.busy || (['auto', 'check'].includes(action) && !state.connected)) return
    if (action === 'auto' && clock() < Math.max(state.next, retry)) return
    state.busy = true
    state.action = action
    changed()
    try {
      const response = await bridge.postMessage({ action })
      if (!response) return
      const packet = JSON.parse(response)
      if (typeof packet.connected !== 'boolean') throw Error('Invalid connection status')
      if (packet.entry) {
        const { first, cursor, rows, days } = packet.entry
        if (
          !Number.isInteger(first) ||
          !Number.isInteger(cursor) ||
          first > cursor ||
          !Number.isInteger(rows) ||
          rows < 1 ||
          !days ||
          !Object.keys(days).length
        )
          throw Error('Invalid tick catalogue')
        apply(packet.entry)
      }
      state = packet
      retry = action === 'load' ? 0 : clock() + 60
      if (action === 'microConnect') return packet.keySaved === true
    } catch {
      state.status = 'Could not check the LSE connection. Cached sessions are unchanged.'
      retry = clock() + 3600
      state.next = Math.max(retry, state.next || 0, state.limitedUntil || 0)
    } finally {
      state.busy = false
      delete state.action
      changed()
    }
  }
  return { check, state: () => state }
}
