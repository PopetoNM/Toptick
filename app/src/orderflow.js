import { afterBucket, bucket, day, lower } from './engine.js'
import { isExtra, market } from './markets.js'

export const sessionTool = (type) => type === 'sessionvp' || type === 'sessiontpo'
export const isTPO = (type) => type === 'tpo' || type === 'sessiontpo'
export const isProfile = (type) => type === 'profile' || type === 'sessionvp' || isTPO(type)
export const profileMethods = [
  ['legacy', 'TradingView'],
  ['sierra', 'Centered · 1 row'],
  ['sierra2', 'Centered · 2 rows'],
]
export const sierraMethod = (method) => method === 'sierra' || method === 'sierra2'
export function flowSettings(d) {
  const settings = {
    sampling: 'detail',
    method: 'legacy',
    tpoLayout: 'merged',
    layout: 'rows',
    rows: 36,
    area: 70,
    block: 30,
    balance: 2,
    mode: isTPO(d.type) ? 'letters' : 'split',
    session: 'eth',
    follow: false,
    placement: sessionTool(d.type) ? 'right' : 'left',
    width: 44,
    opacity: 82,
    showHigh: true,
    showLow: true,
    showPoc: true,
    labels: true,
    values: false,
    project: false,
    showBalance: true,
    singles: false,
    up: '#2962ff',
    down: '#f6a735',
    va: '#008f95',
    ...d.flow,
  }
  // Drawing templates can be shared across instruments.
  if (isExtra(d.symbol)) {
    settings.sampling = 'detail'
    settings.session = 'utc'
    settings.method = 'legacy'
    if (settings.mode === 'delta') settings.mode = 'total'
  } else if (settings.session === 'utc') settings.session = 'eth'
  return settings
}

export function sessionRange(t, session, revealed, symbol) {
  const midnight = day(t, symbol) * 86400
  if (isExtra(symbol)) return { start: midnight, end: Math.min(midnight + 86400, revealed) }
  const cash = session === 'rth'
  return {
    start: midnight + (cash ? 34200 : -21600),
    end: Math.min(midnight + (cash ? 57600 : session === 'overnight' ? 34200 : 61200), revealed),
  }
}

// Use the last earlier trading day with an actual RTH bar. A Sunday
// evening open can follow Friday, a holiday or a longer archive gap.
// Times in this feed already represent New York wall time.
export function previousRTH(sources, now, symbol) {
  if (isExtra(symbol)) return null
  const cutoff = (day(now, symbol) - 1) * 86400 + 57600
  let latest = null
  for (const { data, step } of sources) {
    if (!data?.length) continue
    let before = cutoff
    while (!latest || before > latest.end) {
      const i = lower(data, before - step + 1, 6) - 1
      if (i < 0) break
      const t = data[i * 6]
      const midnight = Math.floor(t / 86400) * 86400
      const open = midnight + 34200,
        close = midnight + 57600
      if (t >= open && t + step <= close) {
        if (!latest || close > latest.end) latest = { start: open, end: close }
        break
      }
      before = t < open ? close - 86400 : close
    }
    if (latest?.end === cutoff) break
  }
  return latest
}

// The right anchor includes its complete original candle even after switching chart scale.
export function profileRange(d, tf, now, base) {
  const settings = flowSettings(d)
  const revealed = Math.floor(now) + base
  if (sessionTool(d.type)) return sessionRange(d.a.t, settings.session, revealed, d.symbol)
  const start = Math.min(d.a.t, d.b.t)
  const end = settings.follow
    ? revealed
    : afterBucket(Math.max(d.a.t, d.b.t), d.profileFrame || tf, d.symbol)
  return { start, end: Math.min(end, revealed) }
}

// Raw OHLC is price × 100, including fractional values for FX. Bin in whole
// instrument ticks so floating point noise cannot move a price into another row.
export function priceGrid(symbol) {
  const units = Math.round(1 / market(symbol).tick)
  return {
    fromRaw: (raw) => Math.round((raw * units) / 100),
    price: (n) => n / units,
    midpoint: ({ low, high }) =>
      Math.round((Math.round(low * units) + Math.round(high * units)) / 2) / units,
  }
}

export function profileResolution(parts) {
  const intervals = parts.map(({ step }) =>
    step < 60 ? step + 's' : step >= 3600 ? step / 3600 + 'h' : step / 60 + 'm',
  )
  return [...new Set(intervals)].reverse().join(' + ')
}

// A tied POC goes to the row nearest the profile midpoint, then the lower row.
// TradingView VP stops before crossing the target. Sierra includes the winning
// row(s) and expands on both sides when adjacent sums are equal.
export function valueArea(counts, percent, tpo = false, method = 'legacy') {
  const total = counts.reduce((sum, n) => sum + n, 0)
  if (!total) return null
  const eps = total * 1e-11
  let poc = 0
  for (let i = 1; i < counts.length; i++) {
    const diff = counts[i] - counts[poc]
    if (
      diff > eps ||
      (Math.abs(diff) <= eps &&
        Math.abs(2 * i + 1 - counts.length) < Math.abs(2 * poc + 1 - counts.length))
    )
      poc = i
  }
  let low = poc,
    high = poc,
    inside = counts[poc]
  const target = (total * percent) / 100
  const sierra = sierraMethod(method)
  const step = method === 'sierra2' ? 2 : 1
  while (inside + eps < target && (low > 0 || high < counts.length - 1)) {
    const up = (counts[high + 1] ?? -Infinity) + (step === 2 ? (counts[high + 2] ?? 0) : 0),
      down = (counts[low - 1] ?? -Infinity) + (step === 2 ? (counts[low - 2] ?? 0) : 0)
    if (sierra) {
      if (up + eps >= down) {
        high = Math.min(counts.length - 1, high + step)
        inside += up
      }
      if (down + eps >= up) {
        low = Math.max(0, low - step)
        inside += down
      }
      continue
    }
    const higher = up > down + eps || (Math.abs(up - down) <= eps && high - poc <= poc - low)
    const n = higher ? up : down
    if (!tpo && inside + n > target + eps) break
    inside += n
    if (higher) high++
    else low--
  }
  return { low, high, poc, total, inside }
}
export function rowStride(span, rows) {
  const a = Math.max(1, Math.floor(span / rows)),
    b = a + 1
  return Math.abs(Math.ceil(span / a) - rows) <= Math.abs(Math.ceil(span / b) - rows) ? a : b
}
// Aligned groups keep the same tick boundaries when a new low develops.
// Include both partial edge groups in the row budget, but never allocate
// volume or time outside the actual candle range.
export function profileGrid(low, high, settings) {
  const span = high - low + 1
  const requested = settings.layout === 'ticks' ? settings.rows : rowStride(span, settings.rows)
  const aligned = sierraMethod(settings.method)
  let stride = Math.max(1, requested, Math.ceil(span / 800))
  // Sierra labels the group by its center tick. With a 0.25 tick and
  // stride 4, prices 1110.50 through 1111.25 are grouped at 1111.
  const origin = () => {
    const half = Math.floor(stride / 2)
    return aligned ? Math.floor((low + half) / stride) * stride - half : low
  }
  if (high - origin() >= 800 * stride) stride = Math.ceil(span / 799)
  const base = origin()
  return {
    base,
    stride,
    aligned,
    adjusted: stride !== requested,
    length: Math.floor((high - base) / stride) + 1,
  }
}
export function profileLevels(rows, area, grid, method) {
  const aligned = sierraMethod(method)
  return {
    vah: aligned ? grid.midpoint(rows[area.high]) : rows[area.high].high,
    val: aligned ? grid.midpoint(rows[area.low]) : rows[area.low].low,
    price: grid.midpoint(rows[area.poc]),
  }
}
export const letter = (n) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[n % 52]
export const maxColumns = 1440
// Keep absolute indices, including skipped blocks and repeats after 'z'.
// One full day of 1-minute periods fits. Long composites still count all TPOs.
export function touchBlock(row, block) {
  if (row.lastBlock === block) return false
  row.lastBlock = block
  if (block < maxColumns || row.periods.length < 80) {
    row.periods.push(block)
    row.letters += letter(block)
  }
  return true
}

// For an upward single, every earlier period must be below the row, and
// every later period above it. Reverse for a downward single. Two directional
// scans avoid revisiting source bars and retire zones crossed on a gap.
export function singlePrints(rows, method) {
  const singles = new Set()
  const once = (row) => row.periods.length === 1
  if (!sierraMethod(method)) {
    for (let i = 1; i < rows.length - 1; i++) if (once(rows[i])) singles.add(i)
    return singles
  }
  const first = Math.min(...rows.map((r) => r.periods[0] ?? Infinity))
  const last = Math.max(...rows.map((r) => r.lastBlock))
  if (last - first < 2) return singles
  const earliest = new Array(rows.length)
  for (const dir of [1, -1]) {
    let min = Infinity,
      max = -1
    for (let i = dir === 1 ? rows.length - 1 : 0; rows[i]; i -= dir) {
      earliest[i] = min
      min = Math.min(min, rows[i].periods[0] ?? Infinity)
    }
    for (let i = dir === 1 ? 0 : rows.length - 1; rows[i]; i += dir) {
      const r = rows[i],
        b = r.lastBlock
      if (once(r) && first < b && b < last && max <= b && earliest[i] >= b) singles.add(i)
      max = Math.max(max, b)
    }
  }
  return singles
}

// TradingView's fixed range futures interval ladder.
export function futuresInterval(tf, range) {
  if (tf <= 60 || range.end - range.start <= 300) return 1
  return [86400, 14400, 3600, 1800, 900, 300, 60].find((step) => step < tf)
}

// Aggregate only the selected, revealed input, including a partial final candle.
// The aggregated candle's direction determines up/down, never an aggressor side.
function consolidate(parts, step, symbol) {
  const values = []
  let last
  for (const { data, from, to } of parts) {
    for (let i = from; i < to; i += 6) {
      const t = bucket(data[i], step, symbol)
      if (t !== last) {
        values.push(t, data[i + 1], data[i + 2], data[i + 3], data[i + 4], data[i + 5])
        last = t
      } else {
        const j = values.length - 6
        values[j + 2] = Math.max(values[j + 2], data[i + 2])
        values[j + 3] = Math.min(values[j + 3], data[i + 3])
        values[j + 4] = data[i + 4]
        values[j + 5] += data[i + 5]
      }
    }
  }
  return { data: values, step, from: 0, to: values.length }
}

// Sources are ordered [time,open,high,low,close,volume] arrays.
// Only whole source candles are eligible. Never borrow the end of a minute
// to complete a still developing second, or bridge gaps between actual prints.
export function profileSlices(sources, { start, end }) {
  const parts = []
  for (let i = sources.length - 1; i >= 0; i--) {
    const { data, step, midnight } = sources[i]
    if (data?.length) {
      const from = 6 * lower(data, start, 6),
        to = 6 * lower(data, end - step + 1, 6)
      if (from < to) parts.push({ data, from, to, step })
    }
    // A cached 120-day minute page can extend past its request. Stop it
    // at the live day's boundary even if the opening seconds are missing.
    if (midnight != null) end = Math.min(end, midnight)
  }
  return parts.reverse()
}

export function buildProfile(sources, range, type, settings, tf, symbol = 'MNQ') {
  const { start } = range
  const parts = profileSlices(sources, range)
  if (!parts.length) return null
  const grid = priceGrid(symbol)
  const extra = isExtra(symbol)
  const tpo = isTPO(type)
  let low = Infinity,
    high = -Infinity,
    volume = 0,
    ibHigh = -Infinity,
    ibLow = Infinity
  const duration = settings.block * 60
  for (const { data, from, to } of parts) {
    for (let i = from; i < to; i += 6) {
      const l = grid.fromRaw(data[i + 3]),
        h = grid.fromRaw(data[i + 2])
      high = Math.max(high, h)
      low = Math.min(low, l)
      volume += data[i + 5]
      if (tpo && data[i] < start + duration * settings.balance) {
        ibLow = Math.min(ibLow, l)
        ibHigh = Math.max(ibHigh, h)
      }
    }
  }
  const { base, stride, aligned, adjusted, length } = profileGrid(low, high, settings)
  const rows = Array.from({ length }, (_, i) => ({
    low: grid.price(base + i * stride),
    high: grid.price(Math.min(aligned ? Infinity : high, base + (i + 1) * stride - 1)),
    count: 0,
    up: 0,
    down: 0,
    letters: '',
    periods: [],
    lastBlock: -1,
  }))
  const interval =
    !extra && !tpo && settings.sampling === 'futures' && tf ? futuresInterval(tf, range) : 1
  const samples = interval === 1 ? parts : [consolidate(parts, interval, symbol)]
  const single = !extra && samples.length === 1 && samples[0].to - samples[0].from === 6
  for (const { data, from, to } of samples) {
    for (let i = from; i < to; i += 6) {
      const a = grid.fromRaw(data[i + 3]) - base,
        z = grid.fromRaw(data[i + 2]) - base
      const firstRow = Math.floor(a / stride),
        lastRow = Math.floor(z / stride)
      const block = Math.floor((data[i] - start) / duration)
      const up = single ? data[i + 4] > data[i + 1] : data[i + 4] >= data[i + 1]
      const perTick = data[i + 5] / (z - a + 1)
      for (let j = firstRow; j <= lastRow; j++) {
        const row = rows[j]
        if (tpo) {
          if (touchBlock(row, block)) row.count++
        } else {
          const n = perTick * (Math.min(z + 1, (j + 1) * stride) - Math.max(a, j * stride))
          if (up) row.up += n
          else row.down += n
          row.count += n
        }
      }
    }
  }
  const area = valueArea(
    rows.map((r) => r.count),
    settings.area,
    tpo,
    settings.method,
  )
  if (!area) return null
  const first = parts[0],
    last = parts.at(-1)
  const { price, vah, val } = profileLevels(rows, area, grid, settings.method)
  return {
    symbol,
    rows,
    stride,
    adjusted,
    latestBlock: Math.floor((last.data[last.to - 6] - start) / duration),
    singles: tpo ? singlePrints(rows, settings.method) : null,
    first: first.data[first.from],
    last: last.data[last.to - 6],
    volume,
    area,
    resolution: profileResolution(samples),
    ib: ibHigh >= ibLow ? [grid.price(ibLow), grid.price(ibHigh)] : null,
    poc: price,
    vah,
    val,
  }
}
