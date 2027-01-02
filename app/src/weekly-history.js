import { isMini } from './markets.js'

// Each registration owns a new pair of buffers. A chart or study can keep
// reading its snapshot while another window opens the refreshed catalogue.
const archives = new WeakMap()
export function weeklyData(entry, source) {
  const data = archives.get(entry)
  if (source == null || source === data?.source) return data
}

const integer = (v) => Number.isInteger(v) && v >= 0 && v <= 0x7fffffff
const price = (v) => integer(v) && v > 0 && v % 25 === 0

function validMinute(row, previous) {
  if (!Array.isArray(row) || row.length !== 6) return false
  const [t, o, h, l, c, volume] = row
  return (
    integer(t) &&
    t > previous &&
    t % 60 === 0 &&
    price(o) &&
    price(h) &&
    price(l) &&
    price(c) &&
    l <= Math.min(o, c) &&
    h >= Math.max(o, c) &&
    integer(volume)
  )
}

export function registerWeeklyHistory(catalog, bars, symbol = 'NQ') {
  if (!isMini(symbol)) throw Error('Weekly history requires NQ or ES.')
  if (!Array.isArray(bars) || !bars.length) throw Error('No ' + symbol + ' minutes to register.')
  const minutes = new Int32Array(bars.length * 6)
  const hours = []
  const days = {}
  let previous = -1
  for (let i = 0; i < bars.length; i++) {
    const row = bars[i]
    // Reject malformed updates before replacing the old catalogue entry.
    // Int32Array.set would otherwise silently truncate or wrap bad values.
    if (!validMinute(row, previous)) throw Error('Invalid ' + symbol + ' minute at row ' + (i + 1))
    const [t, o, h, l, c, volume] = row
    minutes.set(row, i * 6)
    previous = t
    const d = Math.floor(t / 86400)
    const bounds = (days[d] ??= [t, t, 0])
    bounds[1] = t
    bounds[2]++

    const hour = t - (t % 3600)
    const j = hours.length - 6
    if (hours[j] !== hour) hours.push(hour, o, h, l, c, volume)
    else {
      hours[j + 2] = Math.max(hours[j + 2], h)
      hours[j + 3] = Math.min(hours[j + 3], l)
      hours[j + 4] = c
      hours[j + 5] += volume
    }
  }
  const entry = { rows: bars.length, first: minutes[0], cursor: previous, finished: true, days }
  // An hourly volume sum can exceed a single minute's integer range.
  const source = symbol + '-60'
  archives.set(entry, { source, minutes, hours: Float64Array.from(hours) })
  catalog[source] = entry
  return entry
}
