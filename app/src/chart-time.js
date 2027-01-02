import { clock, bucket, lower, day as tradingDay } from './engine.js'
import { hasSeconds, isExtra } from './markets.js'

const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const weekdays = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')
const day = 86400
const month = 2592000

// Label daily and longer bars with their trading date. Intraday timestamps
// have already been converted to the user's display zone.
function parts(t, interval, symbol) {
  const d = new Date((interval >= day ? tradingDay(t, symbol) * day : t) * 1000)
  return [weekdays[d.getUTCDay()], d.getUTCDate(), months[d.getUTCMonth()], d.getUTCFullYear()]
}

export function calendarLabel(t, weekday = false) {
  const [name, n, m, y] = parts(t, 0)
  return (weekday ? name + ' ' : '') + n + ' ' + m + ' ' + y
}
export function tickLabel(t, kind, interval, symbol) {
  if (kind >= 3 && interval < day) return clock(t).slice(0, kind === 4 ? 8 : 5)
  const [, n, m, y] = parts(t, interval, symbol)
  if (interval >= month) return m === 'Jan' || kind === 0 ? m + ' ' + y : m
  if (kind === 0) return m + ' ' + y
  return kind === 1 ? m : n + ' ' + m
}
export function cursorLabel(t, interval, symbol) {
  const [name, n, m, y] = parts(t, interval, symbol)
  if (interval >= month) return m + ' ' + y
  const label = name + ' ' + n + ' ' + m + ' ’' + String(y).slice(-2)
  return interval >= day ? label : label + '  ' + clock(t).slice(0, interval < 60 ? 8 : 5)
}

export function matchTime(times, t, interval, symbol) {
  if (!times.length || t == null || !interval) return -1
  const at = bucket(t, interval, symbol)
  const i = lower(times, at)
  if (times[i] === at) return i
  // On a thin second tape the other symbol can have no print. Never
  // substitute a later bar or carry a close across a trading break.
  return interval < 60 &&
    i &&
    tradingDay(at, symbol) === tradingDay(times[i - 1], symbol) &&
    at - times[i - 1] < 60
    ? i - 1
    : -1
}

export function assignFrame(s, frame) {
  if (!hasSeconds(s.active, s.source)) frame = Math.max(60, frame)
  if (s.linkFrames !== false && s.source.startsWith('pair-')) {
    if (s.tf.MNQ !== s.tf.MES) s.independentFrames = { ...s.tf }
    s.tf = { MNQ: frame, MES: frame }
  } else s.tf[s.active] = frame
}

export function linkFrames(s, linked) {
  if (linked === (s.linkFrames !== false)) return
  s.linkFrames = linked
  if (linked) assignFrame(s, s.tf[s.active])
  else if (s.independentFrames) {
    s.tf = { ...s.independentFrames }
    delete s.independentFrames
  }
}

export const zones = {
  ET: 'America/New_York',
  UTC: 'UTC',
  Sofia: 'Europe/Sofia',
  Chicago: 'America/Chicago',
  London: 'Europe/London',
}
const formatters = new Map()
function offset(t, zone) {
  if (zone === 'UTC') return 0
  if (!formatters.has(zone))
    formatters.set(
      zone,
      new Intl.DateTimeFormat('en-US', { timeZone: zones[zone], timeZoneName: 'longOffset' }),
    )
  const value = formatters
    .get(zone)
    .formatToParts(t * 1000)
    .find((p) => p.type === 'timeZoneName').value
  const match = /GMT([+-])(\d+):(\d+)/.exec(value)
  if (!match) return 0
  return (match[1] === '-' ? -1 : 1) * (3600 * Number(match[2]) + 60 * Number(match[3]))
}
// Only the futures archive encodes New York wall time. FX and crypto supply
// Unix timestamps, including crypto bars during weekend DST transitions.
export function displayTime(t, zone, tf = 1, symbol) {
  if (!zone || tf >= day || !Object.hasOwn(zones, zone)) return t
  if (isExtra(symbol)) return t + offset(t, zone)
  if (zone === 'ET') return t
  const utc = t - offset(t + 5 * 3600, 'ET')
  return utc + offset(utc, zone)
}
