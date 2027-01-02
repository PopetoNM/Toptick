import { displayTime } from './chart-time.js'
import { isExtra } from './markets.js'
import { liveOptions } from './live-flow.js'

export const intervals = {
  seconds: 'Seconds',
  minutes: 'Minutes',
  hours: 'Hours',
  days: 'Days',
  weeks: 'Weeks',
  months: 'Months',
}

export function visibleStudy(item, tf) {
  const group =
    tf < 60
      ? 'seconds'
      : tf < 3600
        ? 'minutes'
        : tf < 86400
          ? 'hours'
          : tf < 604800
            ? 'days'
            : tf < 2592000
              ? 'weeks'
              : 'months'
  return !item?.hidden && item?.visibility?.[group] !== false
}

export function visibleProfiles(s, symbol) {
  const saved = s.orderFlow?.[symbol]
  if (s.hideStudies || (!saved?.vp && !saved?.tpo)) return null
  const state = s.chartStudies?.[symbol]
  const tf = s.tf?.[symbol]
  const vp = !!saved.vp && visibleStudy(state?.vp, tf)
  const tpo = !!saved.tpo && visibleStudy(state?.tpo, tf)
  return vp || tpo ? liveOptions(symbol, { ...saved, vp, tpo }) : null
}

export function visiblePine(s, symbol, tf = s.tf?.[symbol]) {
  if (s.hideStudies) return []
  return (s.pine?.[symbol] || [])
    .filter((item) => !item.hidden && visibleStudy(s.chartStudies?.[symbol]?.pine?.[item.id], tf))
    .slice(0, 4)
}

export const pineCount = (s, symbol) => visiblePine(s, symbol).length

export const studyState = (s, symbol) => ((s.chartStudies ??= {})[symbol] ??= {})

export const researchNames = (symbol) => ({
  session: symbol + ' Session Research',
  extremes: 'Session High/Low',
  open: 'Opening Price',
  equal: 'Equal Highs/Lows',
  po3: 'HTF PO3 Candle',
})

export function researchOn(s, symbol) {
  return s.research !== false && !s.chartStudies?.[symbol]?.researchOff
}

export function setResearch(s, symbol, on) {
  const state = studyState(s, symbol)
  if (s.source?.startsWith('pair-')) {
    if (on && s.research === false) {
      studyState(s, symbol === 'MNQ' ? 'MES' : 'MNQ').researchOff = true
      s.research = true
    }
    state.researchOff = !on
  } else s.research = on
}

export function researchIds(s, symbol) {
  if (!researchOn(s, symbol)) return []
  const removed = s.chartStudies?.[symbol]?.removed
  return Object.keys(researchNames(symbol)).filter((id) => !removed?.includes(id))
}

export function researchCount(s, symbol) {
  const state = s.chartStudies?.[symbol]
  const tf = s.tf?.[symbol]
  return (
    researchIds(s, symbol).filter(
      (id) => state?.[id] !== false && visibleStudy(state?.options?.[id], tf),
    ).length + Number(!!state?.sessions && visibleStudy(state.sessions, tf) && tf < 86400)
  )
}

export function removeResearch(s, symbol, id) {
  const state = studyState(s, symbol)
  if (researchIds(s, symbol).includes(id)) (state.removed ??= []).push(id)
}

export function restoreResearch(s, symbol, id) {
  const state = studyState(s, symbol)
  if (!Object.hasOwn(researchNames(symbol), id)) return
  setResearch(s, symbol, true)
  state.removed = (state.removed || []).filter((key) => key !== id)
  state[id] = true
  state.collapsed = false
  s.hideStudies = false
}

export const sessionDefaults = {
  names: true,
  lines: true,
  ticks: true,
  average: true,
  opacity: 9,
  width: 1,
  show0: true,
  name0: 'Tokyo',
  start0: '09:00',
  end0: '15:00',
  zone0: 'Asia/Tokyo',
  color0: '#3263ed',
  show1: true,
  name1: 'London',
  start1: '08:30',
  end1: '16:30',
  zone1: 'Europe/London',
  color1: '#db8a13',
  show2: true,
  name2: 'New York',
  start2: '09:30',
  end2: '16:00',
  zone2: 'America/New_York',
  color2: '#009980',
}
export const sessionZones = {
  'Asia/Tokyo': 'Tokyo',
  'Europe/London': 'London',
  'America/New_York': 'ET',
  'America/Chicago': 'Chicago',
  'Europe/Sofia': 'Sofia',
  UTC: 'UTC',
}

// Session membership uses the bar open, independent of the chart's displayed zone.
// Futures encode New York local time, while crypto and FX use Unix timestamps.
// All offered zones change offset on whole hours. Cache offsets across replay frames.
const hourOffsets = new Map()
function wallTime(t, zone, symbol) {
  const hour = Math.floor(t / 3600)
  const key = Number(isExtra(symbol)) + ':' + hour + ':' + zone
  let offset = hourOffsets.get(key)
  if (offset == null) {
    const local =
      zone === 'Tokyo' ? displayTime(t, 'UTC', 1, symbol) + 32400 : displayTime(t, zone, 1, symbol)
    offset = local - t
    if (hourOffsets.size > 24000) hourOffsets.clear()
    hourOffsets.set(key, offset)
  }
  return t + offset
}
const seconds = (value) => {
  const [h, m] = value.split(':').map(Number)
  return h * 3600 + m * 60
}

export function sessionRanges(rows, symbol, settings) {
  const out = []
  const o = { ...sessionDefaults, ...settings }
  for (let i = 0; i < 3; i++) {
    if (!o['show' + i]) continue
    const start = seconds(o['start' + i]),
      end = seconds(o['end' + i])
    const duration = (end - start + 86400) % 86400 || 86400
    const zone = sessionZones[o['zone' + i]]
    let range
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j]
      const elapsed = wallTime(row.time, zone, symbol) - start
      if (elapsed % 86400 >= duration) continue
      const day = Math.floor(elapsed / 86400)
      if (range?.day !== day) {
        range = { day, i, start: j, open: row.open, high: row.high, low: row.low, sum: 0, count: 0 }
        out.push(range)
      }
      range.end = j
      range.high = Math.max(row.high, range.high)
      range.low = Math.min(row.low, range.low)
      range.close = row.close
      range.sum += row.close
      range.average = range.sum / ++range.count
    }
  }
  return out
}
