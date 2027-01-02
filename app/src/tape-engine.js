import { practice } from './practice-feed.js'
import { microLSE } from './markets.js'
import { bucket, day, lower } from './engine.js'
import { parseTapeCSV, tradeWidth } from './tape-csv.js'
import { createLsePages, lseWidth, seedTickRule } from './tape-lse.js'

export const tapeDefaults = Object.freeze({
  source: 'estimate',
  scope: 'eth',
  bar: 60,
  study: 'off',
  ticks: 1,
  minSize: 1,
  ratio: 3,
  threshold: 10,
  ladder: 'bar',
})

export const tapeFrames = [1, 5, 15, 30, 60, 180, 300, 900, 1800, 3600]
export const tapeTicks = [1, 2, 4, 8, 16, 32, 64]

const candleStudies = Object.freeze({
  delta: 'Bar delta',
  cvd: 'Cumulative delta',
  deltaPct: 'Delta %',
  buy: 'Buy volume',
  sell: 'Sell volume',
  buyPct: 'Buy %',
  sellPct: 'Sell %',
  volume: 'Volume',
  cumVolume: 'Cumulative volume',
})
const countedStudies = Object.freeze({
  ...candleStudies,
  trades: 'Trade count',
  avgTrade: 'Average trade size',
})
export const flowTitles = Object.freeze({
  ...countedStudies,
  tradeVwap: 'Trade VWAP',
  buyVwap: 'Buy VWAP',
  sellVwap: 'Sell VWAP',
})
const tickStudies = Object.freeze(
  Object.fromEntries(
    Object.entries(flowTitles).map(([field, title]) => [
      field,
      ['volume', 'cumVolume', 'trades', 'avgTrade', 'tradeVwap'].includes(field)
        ? title
        : title + ' · Tick-rule estimate',
    ]),
  ),
)

export function lseSession(s, symbol) {
  return symbol === 'NQ' && s.source === 'NQ-1' && s.base === 1
}

function tapeSource(s, symbol) {
  const saved = s.tape?.source
  if (saved === 'NQ' || saved === 'MNQ') return saved
  return lseSession(s, symbol) ? 'lse' : 'estimate'
}

export function flowChoices(s, symbol = s.active) {
  if (symbol === 'BTCUSDT') return countedStudies
  if (symbol && symbol !== 'MNQ' && symbol !== 'NQ') return {}
  const source = tapeSource(s, symbol)
  if (source === 'lse') return tickStudies
  if (source === 'estimate') return candleStudies
  // An NQ tape on an MNQ chart is an explicit volume reference only.
  // Execution prices must never be overlaid on another instrument.
  if (source === symbol || !symbol) return flowTitles
  return symbol === 'MNQ' ? countedStudies : {}
}

export function tapeSettings(s, symbol = s.active) {
  const saved = s.tape || {}
  const o = { ...tapeDefaults, source: tapeSource(s, symbol) }
  for (const [k, values] of Object.entries({
    scope: ['eth', 'rth', 'hour'],
    bar: tapeFrames,
    ticks: tapeTicks,
    ladder: ['bar', 'range', 'clusters'],
  }))
    if (values.includes(saved[k])) o[k] = saved[k]
  for (const [k, max] of [
    ['minSize', 1000000],
    ['threshold', 1000000],
    ['ratio', 100],
  ])
    if (Number.isInteger(saved[k]) && saved[k] >= (k === 'ratio' ? 2 : 1) && saved[k] <= max)
      o[k] = saved[k]
  if (Object.hasOwn(flowChoices(s, symbol), saved.study)) o.study = saved.study
  if (symbol === 'NQ' && o.source === 'estimate') o.bar = Math.max(60, o.bar)
  return o
}

export function tapeWindow(now, base, scope, symbol = 'MNQ') {
  const midnight = day(now, symbol) * 86400
  const open = midnight - 21600,
    close = midnight + 61200
  const cutoff = Math.floor(now) + base
  const end = Math.min(cutoff, scope === 'rth' ? midnight + 57600 : close)
  let start = scope === 'rth' ? midnight + 34200 : open
  if (scope === 'hour') start = Math.max(start, bucket(end - 1, 3600, symbol))
  return { open, close, start, end, cutoff }
}

function sums(estimated) {
  return { volume: 0, buy: 0, sell: 0, neutral: 0, delta: 0, trades: estimated ? null : 0 }
}

function add(target, size, side) {
  target.volume += size
  target.delta += side * size
  if (side > 0) target.buy += size
  else if (side < 0) target.sell += size
  else target.neutral += size
  if (target.trades !== null) target.trades++
}

// Each accumulator has its own cursor. Rewind, replacement or a changed
// origin/filter invalidates it. A chart and the sidebar can run different bars.
function advance(cache, key, src, start, end, make, consume) {
  const { pages, id, estimated, tickRule, minSize } = src
  const width = estimated ? 6 : tickRule ? lseWidth : tradeWidth
  // A candle's full interval must fit before the exclusive replay cutoff.
  const cutoff = Math.max(start, end - src.step + 1)
  let state = cache.get(key)
  if (!state || state.id !== id || state.start !== start || state.cutoff > cutoff) {
    state = { ...make(), id, start, cutoff: start, observations: 0, first: null, lastTime: null }
    if (tickRule) Object.assign(state, seedTickRule(pages, src.reset, start))
  }
  cache.delete(key)
  cache.set(key, state)
  if (cache.size > 6) cache.delete(cache.keys().next().value)
  if (state.cutoff === cutoff) return state
  for (const data of pages) {
    if (!data.length || data[0] >= cutoff || data[data.length - width] < state.cutoff) continue
    const from = lower(data, state.cutoff, width) * width
    const to = lower(data, cutoff, width) * width
    if (from === to) continue
    state.first ??= data[from]
    state.lastTime = data[to - width]
    state.observations += (to - from) / width
    state.snapshot = null
    for (let i = from; i < to; i += width) {
      const size = data[i + (estimated ? 5 : 3)]
      let tick, side
      if (tickRule) {
        tick = data[i + 2] / 25
        if (state.previous != null && tick !== state.previous)
          state.direction = Math.sign(tick - state.previous)
        state.previous = tick
        side = state.direction
      } else if (estimated) {
        // Candle volume belongs to its close. Dojis stay neutral.
        tick = data[i + 4] / 25
        side = Math.sign(data[i + 4] - data[i + 1])
      } else {
        tick = data[i + 2]
        side = data[i + 4]
      }
      if (size >= minSize) consume(state, data[i], tick, size, side, data[i + 1])
    }
  }
  state.cutoff = cutoff
  return state
}

function seriesFor(cache, src, start, end, frame, prints) {
  const { estimated, minSize } = src
  const key = ['series', src.source, src.scope, frame, minSize].join('/')
  const state = advance(
    cache,
    key,
    src,
    start,
    end,
    () => ({ bars: [], totals: sums(estimated), recent: [], cost: 0, buyCost: 0, sellCost: 0 }),
    (state, time, tick, size, side, nanos) => {
      const b = bucket(time, frame, src.symbol)
      let bar = state.bars.at(-1)
      if (!bar || bar.time !== b) {
        bar = { time: b, ...sums(estimated) }
        state.bars.push(bar)
      }
      add(bar, size, side)
      add(state.totals, size, side)
      bar.cvd = state.totals.delta
      bar.cumVolume = state.totals.volume
      if (!estimated) {
        const cost = (tick / 4) * size
        state.cost += cost
        if (side > 0) state.buyCost += cost
        if (side < 0) state.sellCost += cost
        bar.tradeVwap = state.cost / state.totals.volume
        bar.buyVwap = state.totals.buy ? state.buyCost / state.totals.buy : null
        bar.sellVwap = state.totals.sell ? state.sellCost / state.totals.sell : null
        // Reuse a bounded ring even for sessions spanning two calendar pages.
        const row = (state.recent[(state.totals.trades - 1) % 100] ??= {})
        row.time = time
        row.nanos = nanos
        row.price = tick / 4
        row.size = size
        row.side = side
      }
    },
  )
  // Only the developing bar can change. Return stable snapshots so callers
  // can keep the prior frame for chart diffs without seeing future updates.
  if (!state.snapshot) {
    const bars = state.bars.slice()
    if (bars.length) bars[bars.length - 1] = { ...bars.at(-1) }
    state.snapshot = { bars, totals: { ...state.totals } }
  }
  const recent =
    prints && !estimated
      ? state.recent.map((_, n) => ({ ...state.recent[(state.totals.trades - 1 - n) % 100] }))
      : undefined
  return {
    ...state.snapshot,
    recent,
    observations: state.observations,
    first: state.first,
    last: state.lastTime,
  }
}

// Compare the buy side with sells one group below, and sells with buys
// one group above. Missing/zero denominators cannot establish an imbalance.
function levelsFor(cache, src, start, end, o, slot = '') {
  const { ticks, ratio, threshold } = o
  const key = ['levels', slot, src.source, src.scope, ticks, src.minSize, ratio, threshold].join(
    '/',
  )
  const state = advance(
    cache,
    key,
    src,
    start,
    end,
    () => ({ levels: new Map(), totals: sums(src.estimated) }),
    (state, time, tick, size, side) => {
      const low = Math.floor(tick / ticks) * ticks
      let row = state.levels.get(low)
      if (!row) {
        row = { low: low / 4, high: (low + ticks - 1) / 4, ...sums(src.estimated) }
        state.levels.set(low, row)
      }
      add(row, size, side)
      add(state.totals, size, side)
      state.last = low
      state.price = tick / 4
    },
  )
  if (state.snapshot) return state.snapshot
  const matches = (n, other) => other > 0 && n >= threshold && n >= ratio * other
  const rows = []
  let peak = 0,
    poc = null
  for (const [low, row] of state.levels) {
    const r = {
      ...row,
      buyImbalance: matches(row.buy, state.levels.get(low - ticks)?.sell),
      sellImbalance: matches(row.sell, state.levels.get(low + ticks)?.buy),
      last: low === state.last,
    }
    rows.push(r)
    if (row.volume > peak || (row.volume === peak && row.low < poc)) {
      peak = row.volume
      poc = row.low
    }
  }
  rows.sort((a, b) => b.low - a.low)
  // Highlight runs of three or more adjacent imbalances on the same side.
  for (const side of ['buy', 'sell']) {
    let run = 0
    for (let i = 0; i < rows.length; i++) {
      if (i && rows[i - 1].low !== rows[i].high + 0.25) run = 0
      run = rows[i][side + 'Imbalance'] ? run + 1 : 0
      if (run >= 3) for (let n = 0; n < (run === 3 ? 3 : 1); n++) rows[i - n][side + 'Stack'] = true
    }
  }
  state.snapshot = { rows, peak, poc, price: state.price, ...state.totals }
  return state.snapshot
}

// Consecutive clock intervals, including empty ones, aligned on a common price axis.
// A separate bounded cache keeps scrolling footprints from evicting the chart studies.
function clusters(cache, src, start, end, frame, o) {
  const current = bucket(end - 1, frame, src.symbol)
  const columns = [],
    levels = new Map()
  for (let n = 2; n >= 0; n--) {
    const time = current - frame * n
    const a = Math.max(start, time),
      b = Math.min(end, time + frame)
    const group = a < b ? levelsFor(cache, src, a, b, o, time) : { rows: [], poc: null }
    columns.push({ time, poc: group.poc, peak: group.peak, delta: group.delta })
    for (const row of group.rows) {
      if (!levels.has(row.low))
        levels.set(row.low, { low: row.low, high: row.high, cells: [null, null, null] })
      const level = levels.get(row.low)
      level.cells[2 - n] = row
      if (!n && row.last) level.last = true
    }
  }
  return {
    columns,
    rows: [...levels.values()].sort((a, b) => b.low - a.low),
    start: current,
    end,
    poc: columns[2].poc,
    delta: columns[2].delta,
  }
}

export function createTape({ detail, refresh, save } = {}) {
  const files = new Map(),
    sessions = new Map(),
    clusterCache = new Map(),
    cache = new Map()
  const pending = new Set(),
    listeners = new Set()
  function notify() {
    for (const fn of listeners) fn()
    refresh?.()
  }
  const lse = createLsePages(notify)
  async function replace(symbol, entry, persist = true) {
    if (!['NQ', 'MNQ'].includes(symbol)) throw Error('Select NQ or MNQ.')
    if (pending.has(symbol)) throw Error(symbol + ' import already in progress.')
    pending.add(symbol)
    try {
      let next
      if (entry !== null) {
        const {
          name,
          text,
          sides = 'standard',
          zone = sides === 'databento' ? 'UTC' : 'ET',
        } = entry
        const { data, contract, instrument } = await parseTapeCSV(text, { symbol, zone, sides })
        next = { data, info: { name, zone, sides, contract, instrument } }
      }
      // Do not discard a previously loaded tape on parse or persistence failure.
      if (persist) await save?.(symbol, entry)
      if (next) files.set(symbol, next)
      else files.delete(symbol)
      cache.clear()
      clusterCache.clear()
    } finally {
      pending.delete(symbol)
    }
    notify()
  }
  function seconds({ s, feed }, { open, close }) {
    if (s.base === 1) {
      const data = feed?.('MNQ')
      if (data?.length) return { data }
      if (microLSE(s.source)) return { status: 'London Strategic Edge candles unavailable.' }
    }
    if (!detail) return { status: 'MNQ one-second history is unavailable.' }
    if (sessions.has(open)) return sessions.get(open)
    const page = { status: 'Loading MNQ one-second history…' }
    sessions.set(open, page)
    if (sessions.size > 2) sessions.delete(sessions.keys().next().value)
    async function read() {
      try {
        const data = await detail('MNQ', open, close)
        if (!Number.isInteger(data?.length) || data.length % 6) throw Error()
        page.data = data
        delete page.status
      } catch {
        page.status = 'Could not load MNQ seconds. Retry from Settings.'
        page.error = true
      }
      if (sessions.get(open) === page) notify()
    }
    read()
    return page
  }
  function candles(input, range) {
    if (input.symbol === 'MNQ') return seconds(input, range)
    // NQ-60 is an independent, minute-only archive. Use the same frozen
    // price buffer as the chart, including gaps and zero-volume candles.
    const data = input.feed?.('NQ')
    return data?.length && data.length % 6 === 0
      ? { data }
      : { status: 'NQ minute history is unavailable.' }
  }
  function compute(input, ladder) {
    const { s, symbol, now } = input
    const o = tapeSettings(s, symbol)
    const frame = input.bar ?? o.bar
    const estimated = o.source === 'estimate'
    const tickRule = o.source === 'lse'
    const name = estimated || tickRule ? symbol : o.source
    const minute = estimated && symbol === 'NQ'
    const t = now()
    const range = tapeWindow(t, s.base, o.scope, symbol)
    const { start, end } = range
    const result = {
      symbol: name,
      estimated,
      tickRule,
      frame,
      start,
      end,
      status: '',
      label: tickRule
        ? 'NQ · London Strategic Edge'
        : estimated
          ? minute
            ? 'NQ · 1m estimate'
            : microLSE(s.source)
              ? 'MNQ · LSE 1s estimate'
              : practice(s.source)
                ? 'MNQ · Practice 1s estimate'
                : 'MNQ · Alltra 1s estimate'
          : name + ' · Trade CSV' + (name !== symbol ? ' (separate)' : ''),
      bars: [],
      totals: sums(estimated),
      observations: 0,
      first: null,
      last: null,
    }
    if (symbol !== 'MNQ' && symbol !== 'NQ') result.status = 'Select an NQ or MNQ chart.'
    else if (symbol === 'NQ' && name !== 'NQ')
      result.status = 'Choose an NQ tape. MNQ trades belong to the Micro contract.'
    else if (!Number.isFinite(t) || !Number.isInteger(s.base) || s.base < 1)
      result.status = 'Waiting for the replay clock.'
    else if (symbol === 'NQ' && s.source === 'NQ-1' && s.base !== 1)
      result.status = 'London Strategic Edge ticks require NQ 1s replay.'
    else if (symbol === 'NQ' && !lseSession(s, symbol) && (s.base !== 60 || t % 60 !== 0))
      result.status = 'Choose the NQ 1m replay feed.'
    else if (!Number.isInteger(frame) || frame < 1) result.status = 'Choose a valid bar interval.'
    else if (minute && frame % 60 !== 0) result.status = 'NQ estimates require whole-minute bars.'
    else if (end <= start) result.status = 'Cash session starts at 09:30 ET.'
    else {
      const source = tickRule
        ? lse.read(range)
        : estimated
          ? candles(input, range)
          : files.get(name)
      if (!source?.data && !source?.pages) {
        result.status = source?.status || 'Import an ' + name + ' trades CSV to begin.'
        result.retry = !!source?.error
      } else {
        const src = {
          id: source.id ?? source.data,
          pages: source.pages ?? [source.data],
          source: name + ':' + o.source,
          symbol: name,
          step: minute ? 60 : 1,
          scope: o.scope,
          estimated,
          tickRule,
          reset: start,
          minSize: o.minSize,
        }
        Object.assign(result, seriesFor(cache, src, start, end, frame, input.prints))
        if (!result.observations)
          result.status = tickRule
            ? 'No London Strategic Edge trades in the revealed range.'
            : estimated
              ? minute
                ? 'No NQ minutes in the revealed range.'
                : 'No MNQ seconds in the revealed range.'
              : 'No ' + name + ' trades in this range yet. Check the file date and zone.'
        else if (!result.bars.length)
          result.status =
            minute && o.minSize === 1
              ? 'No NQ volume reported in this range.'
              : 'Nothing meets the size filter.'
        if (ladder && o.ladder === 'clusters') {
          result.ladder = clusters(clusterCache, src, start, end, frame, o)
        } else if (ladder) {
          const current = bucket(end - 1, frame, name)
          const selected = input.time ?? current
          const all = o.ladder === 'range'
          const left = all ? start : Math.max(start, selected)
          const right = all ? end : Math.min(end, selected + frame)
          if (left < right && (all || bucket(selected, frame, name) === selected))
            result.ladder = {
              ...levelsFor(cache, src, left, right, o),
              start: left,
              end: right,
              current,
              selected: all ? null : selected,
            }
        }
      }
    }
    return result
  }
  return {
    series: (input) => compute(input, false),
    footprint: (input) => compute(input, true),
    restore: (symbol, entry) => replace(symbol, entry, false),
    replace,
    info: (symbol) => files.get(symbol)?.info,
    // Read-only, symbol-specific snapshot. Replacing a file changes identity.
    signedTrades: (symbol) => files.get(symbol)?.data,
    persistent: !!save,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    retry() {
      lse.retry()
      for (const [key, page] of sessions) if (page.error) sessions.delete(key)
      notify()
    },
  }
}
