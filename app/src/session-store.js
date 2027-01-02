import { account, defaults } from './engine.js'
import { isExtra, isMini } from './markets.js'

// The archive encodes exchange wall time for futures and UTC for other markets.
// HTML calendar inputs use UTC midnight regardless of the computer's time zone.
export function backtestEnd(midnight, at, last) {
  if (midnight == null) return null
  const end = midnight + 86399
  if (!Number.isInteger(midnight) || midnight % 86400 !== 0 || end < at)
    throw Error('Choose an end date on or after the replay date.')
  if (midnight > last) throw Error('The end date exceeds the available history.')
  return end
}

export function makeSession(id, at, r = defaults, name = 'LucidFlex 25K', endAt = null) {
  const active = id.startsWith('pair-') ? 'MNQ' : id.split('-')[0]
  const extra = isExtra(active)
  if (extra) r = { ...r, classic: true, symbol: active }
  else if (isMini(active)) {
    if (id !== active + '-60' && id !== 'NQ-1')
      throw Error('Unsupported replay source for ' + active + '.')
    r = { ...r, symbol: active }
  }
  const base = +id.split('-').at(-1)
  return {
    id: crypto.randomUUID(),
    name,
    source: id,
    base,
    at,
    startAt: at,
    ...(endAt != null && { endAt }),
    active,
    classic: !!r.classic,
    ...(extra ? { zone: 'UTC', research: false } : {}),
    tf:
      isMini(active) || extra
        ? { [active]: base === 1 ? 15 : 900 }
        : base === 1
          ? { MNQ: 15, MES: 60 }
          : { MNQ: 14400, MES: 900 },
    account: account(r),
    drawings: [],
    notes: '',
    snap: true,
    volume: extra,
    ema: false,
    hide: false,
    speed: base === 1 ? 1 : 100,
    byUpdate: base === 1,
    step: 0,
    both: id.startsWith('pair-'),
    realTime: true,
    studio: 2,
  }
}

// Tombstones include the complete session. Restoring one never changes
// another session's replay clock, account, drawing history or selection.
export function trashSession(db, id) {
  const index = db.items.findIndex((item) => item.id === id)
  if (index < 0) return false
  const [item] = db.items.splice(index, 1)
  ;(db.deleted ??= []).unshift({ item, index })
  if (db.last === id) db.last = ''
  return true
}

export function restoreSession(db, id) {
  const n = db.deleted?.findIndex((row) => row.item.id === id) ?? -1
  if (n < 0 || db.items.some((item) => item.id === id)) return false
  const [{ item, index }] = db.deleted.splice(n, 1)
  db.items.splice(index, 0, item)
  return true
}
