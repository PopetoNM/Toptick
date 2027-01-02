import { setMinuteProvider } from './markets.js'
import { tickUpdates } from './lse-updates.js'
// Scheduler for the native data importer. The chart and Pine worker never receive network access.
const preferenceError = 'Could not change the weekly update setting.'
const hour = 3600
const week = 7 * 24 * hour
const candles = (bars) => (bars.length ? { count: bars.length, last: bars.at(-1)[0] } : null)

export function weeklyUpdates({
  bridge,
  apply,
  applyTicks,
  tickBridge = globalThis.window?.webkit?.messageHandlers?.lseTicks,
  clock = () => Date.now() / 1000,
}) {
  let enabled = true,
    busy = false,
    next = 0,
    checked = 0,
    status = 'No weekly download yet.'
  let coverage = null,
    news = null,
    priceStatus = '',
    calendarStatus = '',
    problem = '',
    saving = false,
    pending = null
  const listeners = new Set()
  function changed() {
    for (const listener of [...listeners]) listener()
  }
  let nextAttempt = 0
  const ticks =
    tickBridge && applyTicks ? tickUpdates(tickBridge, applyTicks, clock, changed) : null
  function state() {
    return {
      enabled,
      busy,
      saving,
      next: Math.max(next, nextAttempt),
      checked,
      status,
      coverage,
      news,
      priceStatus,
      calendarStatus,
      problem,
      pending: !!pending,
    }
  }
  function install({ bars, news, legacyThrough }) {
    const restore = bars.length && setMinuteProvider('NQ', bars, legacyThrough)
    try {
      apply(bars, news)
    } catch (error) {
      if (restore) restore()
      throw error
    }
  }
  function commit() {
    if (!pending) return
    install(pending)
    pending = null
    changed()
  }
  async function check(action = 'auto', hold = () => false) {
    if (busy || ticks?.state().busy || (action === 'auto' && !enabled)) return
    // A personal key permits one export at a time. Never start a tick export
    // while the minute or calendar export is still in flight.
    await checkPrices(action === 'connected' ? 'check' : action, hold)
    if (action !== 'connected') await ticks?.check(action)
  }
  async function checkPrices(action, hold) {
    if (
      !bridge ||
      busy ||
      (action === 'auto' && (!enabled || clock() < Math.max(next, nextAttempt)))
    )
      return
    busy = true
    problem = ''
    changed()
    try {
      const raw = await bridge.postMessage(action)
      if (!raw && action === 'auto') return
      if (!raw) throw Error('Missing update')
      const packet = JSON.parse(raw)
      const bars = packet.bars || []
      const releases = packet.news || {}
      if (!Array.isArray(bars) || typeof releases !== 'object' || Array.isArray(releases))
        throw Error('Invalid data')
      const dates = Object.keys(releases).sort()
      const latest = candles(bars)
      if (
        (latest && !Number.isSafeInteger(latest.last)) ||
        dates.some((day) => !Number.isFinite(Date.parse(day + 'T00:00:00Z')))
      )
        throw Error('Invalid market dates')
      if (bars.length || dates.length) {
        const update = { bars, news: releases, legacyThrough: packet.legacyThrough }
        if (hold()) pending = update
        else {
          install(update)
          pending = null
        }
      }
      enabled = packet.enabled !== false
      checked = Number(packet.checked) || 0
      next = Number(packet.next) || (checked ? checked + week : 0)
      nextAttempt = action === 'load' ? 0 : clock() + hour
      status =
        (typeof packet.status === 'string' && packet.status) ||
        (checked ? 'Last check completed.' : 'No weekly download yet.')
      // Both desktop bridges send two independent results in the same status field.
      const [prices, calendar] = status.split(' · USD ')
      priceStatus = prices
      calendarStatus = calendar || ''
      if (status.startsWith('Could not read')) problem = status
      if (status.startsWith('Could not save')) {
        problem = 'The update could not be saved. Check free disk space and try again.'
      }
      if (bars.length || prices.includes('NQ removed')) coverage = latest
      if (dates.length) news = { first: dates[0], last: dates.at(-1) }
    } catch {
      status = 'Check failed. Keeping the last available data.'
      problem = 'Could not check prices or the calendar. Try again when you’re online.'
      nextAttempt = clock() + hour
    } finally {
      busy = false
      changed()
    }
  }
  async function setEnabled(on) {
    if (!bridge || busy) return
    saving = busy = true
    changed()
    try {
      const value = await bridge.postMessage(on ? 'enable' : 'disable')
      if (typeof value !== 'boolean') throw Error(preferenceError)
      enabled = value
      if (problem === preferenceError) problem = ''
      return enabled === on
    } catch {
      problem = preferenceError
      return false
    } finally {
      saving = busy = false
      changed()
    }
  }
  return {
    state,
    setCoverage(bars, result = {}) {
      coverage = candles(bars)
      priceStatus = result.status || ''
      changed()
    },
    ticks,
    commit,
    check,
    setEnabled,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}
