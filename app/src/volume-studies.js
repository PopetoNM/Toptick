import { practice } from './practice-feed.js'
import { afterBucket, bar, bucket, day, lower } from './engine.js'
import { isExtra, market, sourceZone } from './markets.js'

const DAY = 86400
const vwap = (name, reset, color, options = {}) => ({
  name,
  reset,
  settings: { source: 'hlc3', color, bands: 0, deviations: 1, band: '#8b71dc', ...options },
})
const pane = (name, help, settings, levels = [], format = 'volume') => ({
  name,
  help,
  pane: true,
  levels,
  format,
  settings,
})

// These are OHLCV studies. Aggressor-side studies belong to the separate tape.
export const volumeLibrary = {
  vwap: vwap('Session VWAP', 'session', '#cf659e'),
  rthvwap: vwap('RTH VWAP', 'rth', '#2188e4'),
  overnightvwap: vwap('Overnight VWAP', 'overnight', '#9080e8'),
  weekvwap: vwap('Weekly VWAP', 'week', '#0baf91'),
  monthvwap: vwap('Monthly VWAP', 'month', '#dc8830'),
  quartervwap: vwap('Quarterly VWAP', 'quarter', '#8975df'),
  yearvwap: vwap('Yearly VWAP', 'year', '#d86455'),
  avwap: vwap('Anchored VWAP', 'anchor', '#0aa6ba', { anchor: null }),
  rollingvwap: vwap('Rolling VWAP', null, '#2488e6', { period: 50 }),
  vwapbands: vwap('VWAP deviation bands', 'session', '#cf659e', { bands: 2 }),
  vwma: {
    name: 'Volume Weighted Moving Average',
    help: 'Weights each price by its bar volume. Requires a full window with positive total volume.',
    settings: { period: 20, source: 'close', color: '#06a995' },
  },
  vwapz: {
    ...pane(
      'VWAP Z-score',
      'Distance from session VWAP in volume-weighted standard deviations. Blank with no dispersion.',
      { color: '#9570e9', source: 'hlc3' },
      [-2, 0, 2],
      'ratio',
    ),
    reset: 'session',
  },
  volume: {
    name: 'Volume',
    help: 'Color follows candle direction. The optional average uses the last N bars, including the current bar.',
    settings: { color: 'up', down: 'down', average: 0, trigger: 'amber' },
  },
  sessionvol: {
    ...pane('Session volume', 'Cumulative volume since the session opened.', { color: 'accent' }),
    reset: 'session',
  },
  rvol: pane(
    'Relative Volume',
    'Current volume divided by the mean of the preceding N closed bars. 1× is average. A developing bar has partial volume.',
    { period: 20, color: 'accent' },
    [1],
    'multiple',
  ),
  obv: pane(
    'On-Balance Volume',
    'Starts at zero. Adds volume on a higher close and subtracts it on a lower close. Unchanged closes add nothing.',
    { color: '#099b93' },
    [0],
  ),
  mfi: pane(
    'Money Flow Index',
    'Compares positive and negative price × volume over N price changes. Guides mark 20 and 80.',
    { period: 14, source: 'hlc3', color: '#9472ed' },
    [20, 80],
    'bounded',
  ),
  cmf: pane(
    'Chaikin Money Flow',
    'Volume-weighted location of the close in each high–low range, from −1 to +1. Flat bars contribute zero pressure.',
    { period: 20, color: '#0aab93' },
    [0],
    'ratio',
  ),
  adl: pane(
    'Accumulation / Distribution',
    'Running sum of volume weighted by the close’s position in the bar. Flat bars add zero.',
    { color: '#318de4' },
    [0],
  ),
  pvt: pane(
    'Price Volume Trend',
    'Adds bar volume multiplied by the fractional close-to-close return. Starts at zero.',
    { color: '#9870d7' },
    [0],
    'fractional',
  ),
  pvo: pane(
    'Percentage Volume Oscillator',
    'Fast volume EMA minus slow volume EMA, as a percentage of the slow EMA. The histogram shows the gap to the signal EMA.',
    { fast: 12, slow: 26, signal: 9, color: 'accent', trigger: 'amber', up: 'gain', down: 'loss' },
    [0],
    'percent',
  ),
  vroc: pane(
    'Volume Rate of Change',
    'Percentage change from the volume N bars ago. Blank when the earlier bar has no volume.',
    { period: 14, color: 'accent' },
    [0],
    'percent',
  ),
  efi: pane(
    'Elder Force Index',
    'EMA of the close-to-close price change multiplied by volume. Length 1 gives the raw force.',
    { period: 13, color: '#0aab93' },
    [0],
    'fractional',
  ),
  pvi: pane(
    'Positive Volume Index',
    'Starts at 1,000. Applies the close-to-close percentage return only when volume increases.',
    { color: '#0aab93' },
    [],
    'ratio',
  ),
  nvi: pane(
    'Negative Volume Index',
    'Starts at 1,000. Applies the close-to-close percentage return only when volume decreases.',
    { color: '#9472ed' },
    [],
    'ratio',
  ),
}

export const cashHours = (type) => type === 'rthvwap' || type === 'overnightvwap'

export function volumeHelp(type, symbol, id) {
  const { kind, venue, volume } = market(symbol, id)
  const source =
    kind === 'fx'
      ? venue +
        ' ' +
        volume.toLowerCase() +
        ' uses the provided units, which can include tick or bid volume.'
      : kind === 'crypto'
        ? 'Volume is BTC traded on ' + venue + '.'
        : ['NQ', 'ES'].includes(symbol)
          ? id === 'NQ-1'
            ? 'Uses volume from London Strategic Edge ticks.'
            : 'Uses ' + symbol + ' contract volume from ' + venue + '.'
          : venue === 'London Strategic Edge'
            ? 'Uses London Strategic Edge contract volume.'
            : practice(id)
              ? 'Uses synthetic practice volume.'
              : 'Uses synthetic Alltra contract volume.'
  const { reset, help, settings } = volumeLibrary[type]
  const utc = isExtra(symbol)
  const start = {
    session: utc ? 'Resets at 00:00 UTC.' : 'Resets at 18:00 ET.',
    rth: 'Cash hours only, 09:30–16:00 ET. Excludes the closing timestamp.',
    overnight: 'Overnight only, 18:00–09:30 ET. Excludes the cash open.',
    week: utc ? 'Resets Monday at 00:00 UTC.' : 'Resets Sunday at 18:00 ET.',
    month: 'Resets each month.',
    quarter: 'Resets in January, April, July and October.',
    year: 'Resets each January.',
    anchor:
      'Starts with the first available source bar opening at or after the anchor in ' +
      sourceZone(symbol) +
      '.',
  }
  const calendar = ['month', 'quarter', 'year'].includes(reset)
    ? utc
      ? 'Uses UTC dates.'
      : 'Trading dates begin at 18:00 ET the prior evening.'
    : ''
  const sampling = reset
    ? 'Uses the finest loaded bars' +
      (cashHours(type) || id === 'NQ-1'
        ? ' down to one minute or one second.'
        : ', with hourly history for older dates.')
    : type === 'rollingvwap'
      ? 'Volume-weighted price over N chart bars, including the current bar.'
      : ''
  const bands =
    'bands' in settings ? 'Price and population standard deviation (σ) are volume-weighted.' : ''
  return [start[reset], calendar, help, sampling, bands, source].filter(Boolean).join(' ')
}

// Source timestamps already encode the relevant wall clock. Never let the OS
// timezone (or a DST transition on the user's computer) shift a saved anchor.
export function anchorText(time) {
  return Number.isInteger(time) && time >= 0 && time <= 253402300799
    ? new Date(time * 1000).toISOString().slice(0, 19)
    : ''
}
export function anchorTime(value) {
  const text = value?.length === 16 ? value + ':00' : String(value).replace(/\.0{1,3}$/, '')
  const time = Date.parse(text + 'Z') / 1000
  return text && anchorText(time) === text ? time : NaN
}

export function resetStart(reset, time, symbol, anchor) {
  if (reset === 'anchor') return Number.isFinite(anchor) ? anchor : Infinity
  if (reset === 'week') return bucket(time, 604800, symbol)
  if (reset === 'month') return bucket(time, 2592000, symbol)
  if (reset === 'quarter' || reset === 'year') {
    const date = new Date(day(time, symbol) * DAY * 1000)
    const month = reset === 'quarter' ? Math.floor(date.getUTCMonth() / 3) * 3 : 0
    return Date.UTC(date.getUTCFullYear(), month, 1) / 1000 - (isExtra(symbol) ? 0 : 21600)
  }
  return bucket(time, DAY, symbol)
}

// Each moment represents a whole group of prices. Combining centered sums of
// squares keeps narrow bands accurate even at large prices. Zero weight is
// the identity, so a zero-volume open cannot inherit the previous session.
const empty = { weight: 0, mean: NaN, m2: 0 }
const size = (b) => (Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0)
function sample(b, x) {
  const weight = size(b)
  return weight && Number.isFinite(x) ? { weight, mean: x, m2: 0 } : empty
}
function merge(a, b) {
  if (!a.weight) return b
  if (!b.weight) return a
  const weight = a.weight + b.weight
  const delta = b.mean - a.mean
  const share = b.weight / weight
  return {
    weight,
    mean: a.mean + delta * share,
    m2: a.m2 + b.m2 + delta * delta * a.weight * share,
  }
}
function prices(stats, spec) {
  const { mean, weight, m2 } = stats
  const result = [mean]
  if (spec.bands) {
    const width = (spec.deviations ?? 1) * Math.sqrt(m2 / weight)
    for (let i = 1; i <= spec.bands; i++) result.push(mean + i * width, mean - i * width)
  }
  return result
}

// The state above the current bar is immutable until commit. In particular,
// inspecting a provisional first bar of a new day cannot clear the old day.
export function calendarStudy(spec, symbol, read) {
  const { type, anchor } = spec
  const { reset } = volumeLibrary[type]
  let key,
    lastDay,
    start,
    stats = empty
  function include(time) {
    if (reset === 'anchor') return Number.isFinite(anchor) && time >= anchor
    if (!cashHours(type)) return true
    if (isExtra(symbol)) return false
    const clock = time % DAY
    return reset === 'rth' ? clock >= 34200 && clock < 57600 : clock >= 64800 || clock < 34200
  }
  function step(b, commit = true) {
    if (!include(b.time)) return [NaN]
    const date = day(b.time, symbol)
    if (date !== lastDay) {
      lastDay = date
      start = resetStart(reset, b.time, symbol, anchor)
    }
    const x = type === 'sessionvol' ? 0 : read(b, commit)
    const next = merge(start === key ? stats : empty, sample(b, x))
    if (commit) {
      key = start
      stats = next
    }
    if (type === 'sessionvol') return [next.weight]
    if (type === 'vwapz')
      return [next.m2 > 0 ? (x - next.mean) / Math.sqrt(next.m2 / next.weight) : NaN]
    return prices(next, spec)
  }
  return step
}

// Project the finest non-overlapping loaded bars onto chart timestamps. A
// live source row is final when revealed. Append it once, even as the enclosing
// chart candle keeps changing. No reading the rest of that candle on replay.
export function projectStudy(spec, symbol, step, history, tf, first) {
  const { feed, minutes, hours } = history
  const { reset } = volumeLibrary[spec.type]
  const start = resetStart(reset, first, symbol, spec.anchor)
  const sources = []
  let before = Infinity
  function prepend(data, duration) {
    if (!data?.length) return
    const index = lower(data, start, 6)
    const stop = lower(data, before - duration + 1, 6)
    if (index < stop) sources.unshift({ data, index, stop })
    before = Math.min(before, data[0])
  }
  prepend(feed, 1)
  prepend(minutes, 60)
  if (!cashHours(spec.type)) prepend(hours, 3600)
  let current, values
  return (row, commit, now) => {
    if (row.time !== current) {
      current = row.time
      values = [NaN]
    }
    const end = Math.min(afterBucket(row.time, tf, symbol), Math.floor(now) + 1)
    for (const source of sources) {
      const { data, stop } = source
      while (source.index < stop && data[source.index * 6] < end) {
        const sample = bar(data, source.index++, symbol)
        const result = step(sample, true)
        if (sample.time >= current && (!cashHours(spec.type) || Number.isFinite(result[0])))
          values = result
      }
    }
    return values
  }
}

// A queue of two stacks stores the aggregates on either side of the front.
// Evicting a bar never subtracts large, nearly equal floats. Cost is amortized
// O(1), with at most length - 1 closed bars retained through a replay trim.
function windowed(length, combine) {
  const front = [],
    back = []
  const join = (a, b) => (a === undefined ? b : b === undefined ? a : combine(a, b))
  return (value, commit) => {
    const full = front.length + back.length === length - 1
    const tail = join(back.at(-1)?.total, value)
    const result = full ? join(front.at(-1), tail) : undefined
    if (commit && length > 1) {
      back.push({ value, total: tail })
      if (full) {
        if (!front.length) while (back.length) front.push(join(back.pop().value, front.at(-1)))
        front.pop()
      }
    }
    return result
  }
}

export function weightedAverage(spec, read) {
  const roll = windowed(spec.period, merge)
  return (b, commit = true) => prices(roll(sample(b, read(b, commit)), commit) ?? empty, spec)
}

const sum = (a, b) => a + b
const pair = (a, b) => [a[0] + b[0], a[1] + b[1]]
export function volumeCalculator(spec, symbol, read) {
  const { type, period, average } = spec
  if (volumeLibrary[type].reset) return calendarStudy(spec, symbol, read)
  if (type === 'vwma' || type === 'rollingvwap') return weightedAverage(spec, read)
  if (type === 'volume' || type === 'rvol') {
    const length = type === 'volume' ? average : period
    const total = windowed(length, sum)
    let prior
    return (b, commit = true) => {
      const v = size(b)
      if (!length) return [v]
      const mean = total(v, commit) / length
      if (type === 'volume') return [v, mean]
      const relative = prior > 0 ? v / prior : NaN
      if (commit) prior = mean
      return [relative]
    }
  }
  if (type === 'vroc') {
    const history = []
    let head = 0
    return (b, commit = true) => {
      const v = size(b)
      const prior = history[head]
      if (commit) {
        history[head] = v
        head = (head + 1) % period
      }
      return [prior > 0 ? (100 * (v - prior)) / prior : NaN]
    }
  }
  if (type === 'pvi' || type === 'nvi') {
    let price,
      volume,
      index = 1000
    return (b, commit = true) => {
      const v = size(b)
      const apply = type === 'pvi' ? v > volume : v < volume
      const next = apply && price ? (index * b.close) / price : index
      if (commit) {
        price = b.close
        volume = v
        index = next
      }
      return [next]
    }
  }
  const roll = windowed(period, pair)
  let last,
    value = 0
  return (b, commit = true) => {
    const v = size(b)
    if (type === 'cmf' || type === 'adl') {
      const range = b.high - b.low
      const flow = range > 0 ? ((b.close - b.low - (b.high - b.close)) / range) * v : 0
      if (type === 'adl') {
        const next = value + flow
        if (commit) value = next
        return [next]
      }
      const result = roll([flow, v], commit)
      return [result?.[1] ? result[0] / result[1] : NaN]
    }
    const x = type === 'mfi' ? read(b, commit) : b.close
    const prev = last
    if (commit) last = x
    if (type === 'mfi') {
      if (prev === undefined) return [NaN]
      const flow = x * v
      const result = roll([x > prev ? flow : 0, x < prev ? flow : 0], commit)
      if (!result) return [NaN]
      const [up, down] = result
      return [up + down ? (100 * up) / (up + down) : NaN]
    }
    const change = prev === undefined ? 0 : x - prev
    const next = value + v * (type === 'obv' ? Math.sign(change) : prev ? change / prev : 0)
    if (commit) value = next
    return [next]
  }
}
