import { market, snapPrice } from './markets.js'
import { day } from './engine.js'
import { displayTime } from './chart-time.js'
import { DAY } from './intervals.js'

// Bar distance counts intervals, volume includes the two endpoint candles,
// and time includes exchange breaks.
export function measureSpan(a, b, first, last, rows, symbol, tf, zone) {
  const change = snapPrice(symbol, b.v - a.v)
  const start = Math.max(0, Math.min(first, last))
  const end = Math.min(rows.length - 1, Math.max(first, last))
  let volume = null
  let sessions = 0,
    previous
  for (let i = start; i <= end; i++) {
    if (Number.isFinite(rows[i]?.volume)) volume = (volume ?? 0) + rows[i].volume
    if (tf <= DAY && Number.isFinite(rows[i]?.time)) {
      const session = day(rows[i].time, symbol)
      if (session !== previous) sessions++
      previous = session
    }
  }
  const bars = last - first
  const known = Math.max(0, end - start)
  // Date labels follow the chart zone. Futures daily candles are stamped
  // at the preceding 18:00 open, but are labeled with their session date.
  const dateOf = (t) =>
    tf >= DAY ? day(t, symbol) : Math.floor(displayTime(t, zone, tf, symbol) / DAY)
  return {
    change,
    percent: a.v ? (100 * change) / a.v : null,
    ticks: Math.round(change / market(symbol).tick),
    bars,
    seconds: b.t - a.t,
    volume,
    ...(tf
      ? {
          calendarDays: Math.abs(dateOf(b.t) - dateOf(a.t)) + 1,
          sessions: tf <= DAY ? sessions : null,
          projected: Math.max(0, Math.abs(bars) - known),
        }
      : {}),
  }
}

export function duration(seconds) {
  let left = Math.abs(seconds)
  const parts = []
  for (const [unit, size] of [
    ['d', 86400],
    ['h', 3600],
    ['m', 60],
    ['s', 1],
  ]) {
    const n = Math.floor(left / size)
    if (n) parts.push(n + unit)
    left %= size
  }
  return (seconds < 0 ? '−' : '') + (parts.join(' ') || '0s')
}

const volumeText = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const fractionalVolume = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
export function measureLines(
  { change, percent, ticks, bars, seconds, volume, calendarDays, sessions, projected = 0 },
  type,
  symbol,
) {
  const { precision, kind, volume: volumeLabel } = market(symbol)
  const percentDigits = kind === 'future' ? 2 : kind === 'fx' ? 3 : 5
  const price =
    change.toFixed(precision) +
    (percent == null ? '' : ' (' + percent.toFixed(percentDigits) + '%)') +
    '  ' +
    ticks +
    (Math.abs(ticks) === 1 ? ' tick' : ' ticks')
  const known = Math.sign(bars) * (Math.abs(bars) - projected)
  const distance = known + (Math.abs(known) === 1 ? ' bar' : ' bars')
  const time =
    distance +
    (projected ? (bars < 0 ? ' − ' : ' + ') + projected + ' projected' : '') +
    ', ' +
    duration(seconds)
  const dates =
    calendarDays +
    (calendarDays === 1 ? ' calendar day' : ' calendar days') +
    (sessions == null ? '' : ' · ' + sessions + (sessions === 1 ? ' session' : ' sessions'))
  const prefix = kind === 'fx' ? volumeLabel + ' ' : 'Vol '
  const units = kind === 'crypto' ? ' ' + volumeLabel : ''
  const format = volume < 1000 ? fractionalVolume : volumeText
  return [
    ...(type === 'daterange' ? [] : [price]),
    ...(type === 'pricerange' ? [] : [time]),
    ...(type === 'pricerange' || !calendarDays ? [] : [dates]),
    ...(type === 'pricerange' || volume == null ? [] : [prefix + format.format(volume) + units]),
  ]
}
