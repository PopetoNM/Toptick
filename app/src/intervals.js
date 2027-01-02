export const DAY = 86400
export const WEEK = 7 * DAY
// A month has a numeric interval ID. Calendar boundaries are calculated in engine.js.
export const MONTH = 30 * DAY
const units = { s: 1, m: 60, min: 60, h: 3600, d: DAY, w: WEEK, mo: MONTH }
const limits = { s: 59, m: 1440, min: 1440, h: 24, d: 6, w: 4, mo: 12 }
export const presets = [
  1,
  5,
  10,
  15,
  30,
  45,
  60,
  120,
  180,
  300,
  600,
  900,
  1800,
  2700,
  3600,
  7200,
  10800,
  14400,
  DAY,
  WEEK,
  MONTH,
  3 * MONTH,
  6 * MONTH,
  12 * MONTH,
]
const defaults = [15, 30, 60, 180, 300, 900, 1800, 3600, 14400, DAY, WEEK, MONTH]

// A bare number is minutes. Lowercase m and uppercase M have different meanings.
export function parseInterval(text) {
  const match = /^(\d{1,4})\s*(s|m|min|h|d|w|mo)?$/i.exec(text.trim())
  if (!match) return null
  const n = Number(match[1])
  const unit = match[2] === 'M' ? 'mo' : (match[2] || 'm').toLowerCase()
  if (!n || n > limits[unit]) return null
  return n * units[unit]
}
export function intervalParts(step) {
  if (step >= MONTH) return [step / MONTH, 'M', 'month']
  if (step >= WEEK) return [step / WEEK, 'W', 'week']
  if (step >= DAY) return [step / DAY, 'D', 'day']
  if (step % 3600 === 0) return [step / 3600, 'h', 'hour']
  if (step >= 60) return [step / 60, 'm', 'minute']
  return [step, 's', 'second']
}
export function label(step) {
  const [n, unit] = intervalParts(step)
  return n + unit
}
export function intervalName(step) {
  const [n, , unit] = intervalParts(step)
  return n + ' ' + unit + (n === 1 ? '' : 's')
}
const valid = (n) => Number.isSafeInteger(n) && n > 0 && parseInterval(label(n)) === n
const unique = (ns) => [...new Set(ns)].sort((a, b) => a - b)

export function intervalPreferences(raw) {
  const custom = Array.isArray(raw?.custom)
    ? unique(raw.custom.filter((n) => valid(n) && !presets.includes(n)))
    : []
  const favorites = Array.isArray(raw?.favorites)
    ? unique(raw.favorites.filter((n) => presets.includes(n) || custom.includes(n)))
    : [...defaults]
  return { custom, favorites }
}

export function editIntervals(raw, operation, step) {
  let { custom, favorites } = intervalPreferences(raw)
  if (!valid(step)) throw Error('Invalid chart interval')
  if (operation === 'remove') {
    if (custom.includes(step)) {
      custom = custom.filter((n) => n !== step)
      favorites = favorites.filter((n) => n !== step)
    }
  } else {
    if (!presets.includes(step) && !custom.includes(step)) custom.push(step)
    if (operation === 'star') {
      favorites = favorites.includes(step)
        ? favorites.filter((n) => n !== step)
        : [...favorites, step]
    }
  }
  return { custom: unique(custom), favorites: unique(favorites) }
}

export function intervalChoices(raw, minimum, current) {
  const prefs = intervalPreferences(raw)
  const all = unique(
    [...presets, ...prefs.custom, current].filter(
      (n) => valid(n) && n >= minimum && n % minimum === 0,
    ),
  )
  const shortcuts = all.filter((n) => n === current || prefs.favorites.includes(n))
  return { ...prefs, all, shortcuts }
}
