import { label, WEEK, MONTH } from './intervals.js'
// Bundled only for the isolated JavaScriptCore helper, never the studio page.
import { Indicator, PineTS } from 'pinets'
import { afterBucket, day } from './engine.js'
import { displayTime } from './chart-time.js'
import { isExtra, market, marketSymbols, pointValue } from './markets.js'

const wallClock = Date.now
globalThis.performance ??= { now: wallClock }
globalThis.console ??= { log() {}, warn() {}, error() {}, debug() {}, info() {} }
let clock
Date.now = () => clock ?? wallClock()

const limited = (value, n = 120) => String(value ?? '').slice(0, n)
const color = (value) => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : undefined)
const styles = new Set([
  'line',
  'linebr',
  'hline',
  'stepline',
  'area',
  'columns',
  'histogram',
  'cross',
  'circles',
  'plotshape',
  'plotchar',
  'fill',
])
const types = new Set(['int', 'float', 'bool', 'color', 'string', 'source'])
const assert = (ok, message) => {
  if (!ok) throw new Error(message)
}

function prepare(source, inputs) {
  assert(
    typeof source === 'string' && source.length <= 32000,
    'Limit the indicator to 32,000 characters.',
  )
  source = source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  assert(/^\/\/@version\s*=\s*[56]\s*$/m.test(source), 'Start with //@version=5 or //@version=6.')
  const code = source
    .replace(/\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (part) =>
      part[0] === '/' ? '' : '""',
    )
    .trim()
  assert(
    /^indicator\s*\(/.test(code),
    'Only Pine indicators are supported. Add indicator("Name", overlay=true) before your calculations.',
  )
  assert(
    !/\b(?:request|strategy|import|library|export)\b(?!\s*=)/.test(code),
    'External data, imports and strategies are unavailable in offline replay.',
  )
  assert(
    !/\bvarip\b/.test(code),
    'Intrabar varip variables need a live tick stream. Use var for replay.',
  )
  const unsupported =
    /\b(?:(?:line|label|linefill|table|box|polyline|chart)\s*\.|(?:barcolor|bgcolor|plotcandle|plotbar|plotarrow)\s*\()/.exec(
      code,
    )
  assert(
    !unsupported,
    'This editor cannot display ' +
      unsupported?.[0].replace(/[.(]$/, '') +
      ' yet. Use plot, plotshape, plotchar, hline or fill.',
  )
  assert(
    !/\b(?:eval|Function|globalThis|window|document|constructor|prototype|__proto__|this|require|fetch)\b|[{};`]/.test(
      code,
    ),
    'Enter Pine Script only.',
  )
  const indicator = new Indicator(source)
  // Parse first so syntax errors include the compiler's line and column.
  indicator.prepare()
  assert(indicator.getDeclarationType() === 'indicator', 'Expected a Pine indicator declaration.')
  const meta = indicator.getInputsMeta().map((item) => {
    const { id: key, type, defval, options, minval, maxval, step, group, tooltip } = item
    assert(
      types.has(type),
      'Unsupported input type ' + type + '. Use int, float, bool, string, color or source.',
    )
    const entry = {
      key,
      title: limited(item.title || item.varId || item.name || key),
      type,
      defval,
      minval,
      maxval,
      step,
      group,
      tooltip,
      options,
    }
    if (Object.hasOwn(inputs, key)) {
      const value = inputs[key]
      const valid =
        type === 'bool'
          ? typeof value === 'boolean'
          : type === 'float' || type === 'int'
            ? Number.isFinite(value) &&
              (type === 'float' || Number.isInteger(value)) &&
              !(value < minval || value > maxval)
            : type === 'color'
              ? !!color(value)
              : typeof value === 'string' && value.length <= 2048
      assert(
        valid && (!options?.length || options.includes(value)),
        'Invalid value for ' + entry.title + '.',
      )
      indicator.input[key] = value
    }
    return entry
  })
  assert(meta.length <= 80, 'Limit the script to 80 inputs.')
  return { indicator, meta, code }
}

// Pine uses Unix milliseconds and the symbol time zone for calendar fields.
const stamp = (t, symbol) => displayTime(t, 'UTC', 1, symbol) * 1000
function candle([time, open, high, low, close, volume], tf, symbol) {
  let end = afterBucket(time, tf, symbol)
  if (!isExtra(symbol)) {
    if (tf >= WEEK && tf < MONTH) end -= 2 * 86400
    if (tf >= 3600) end = Math.min(end, day(end - 1, symbol) * 86400 + 17 * 3600)
  }
  return {
    // At a UTC midnight close the final session belongs to the preceding date.
    sessionDay: day(isExtra(symbol) ? end - 1 : time, symbol),
    useSessionDay: tf < 86400 || isExtra(symbol),
    openTime: stamp(time, symbol),
    closeTime: stamp(end, symbol),
    open,
    high,
    low,
    close,
    volume,
  }
}
const frame = (tf) => (tf >= 86400 ? label(tf) : tf < 60 ? tf + 'S' : String(tf / 60))
function provider(symbol, state) {
  const { kind, tick, quote, description } = market(symbol)
  const future = kind === 'future'
  const prefix = future ? 'CME_MINI' : kind === 'fx' ? 'CSV' : 'BINANCE'
  const tickerid = prefix + ':' + symbol + (future ? '1!' : '')
  return {
    getMarketData: () => state.batch.slice(),
    getSymbolInfo: () => ({
      ticker: symbol,
      tickerid,
      main_tickerid: tickerid,
      root: symbol,
      prefix,
      type: future ? 'futures' : kind === 'fx' ? 'forex' : 'crypto',
      basecurrency: future ? '' : symbol.slice(0, 3),
      currency: quote,
      timezone: future ? 'America/New_York' : 'UTC',
      mintick: tick,
      minmove: 1,
      pricescale: Math.round(1 / tick),
      pointvalue: pointValue(symbol),
      mincontract: 1,
      session: future ? '1800-1700' : kind === 'crypto' ? '24x7' : '0000-0000:123456',
      volumetype: kind === 'fx' ? 'n/a' : 'base',
      description,
    }),
  }
}
// Adapt the two calculations where PineTS defaults differ from the studio.
// Use the prepared function unchanged. The worker calls this adapter once per
// context, and all other namespace methods remain PineTS implementations.
function replayFunction(indicator) {
  const { fn, inputs } = indicator.prepare()
  let initialized = false
  const run = (ctx) => {
    if (!initialized) {
      initialized = true
      // PineTS defaults timenow to the Mac clock and time_tradingday to
      // the calendar close date. Use the revealed replay clock and session day.
      Object.defineProperty(ctx.pine, 'timenow', { get: () => clock })
      if (ctx.marketData[0].useSessionDay)
        Object.defineProperty(ctx.pine, 'time_tradingday', {
          get: () => ctx.marketData[ctx.idx].sessionDay * 86400000,
        })
      const ta = ctx.pine.ta
      const vwap = ta.vwap
      ta.vwap = (...args) => {
        // Keep explicit anchors and band tuples intact. Implicit VWAP resets
        // on the first print of the instrument's trading day.
        if (args.length > 2) return vwap(...args)
        const id = args.pop()
        const reset =
          ctx.idx === 0 ||
          ctx.marketData[ctx.idx].sessionDay !== ctx.marketData[ctx.idx - 1].sessionDay
        return vwap(args[0] ?? ctx.data.hlc3, reset, id)
      }
      const series = new Map()
      const current = (x) => (typeof x?.get === 'function' ? x.get(0) : x)
      ta.ema = (src, length, id) => {
        const n = current(length),
          x = current(src)
        assert(Number.isInteger(n) && n > 0, 'EMA length must be a positive integer.')
        let entry = series.get(id)
        if (!entry) {
          entry = { index: -1 }
          series.set(id, entry)
        }
        // Seed with the first non-na sample. Revisions to the current
        // candle always use the same preceding closed value.
        if (entry.index !== ctx.idx) {
          entry.index = ctx.idx
          entry.previous = entry.value
        }
        const previous = entry.previous
        entry.value = !Number.isFinite(x)
          ? previous
          : previous == null
            ? x
            : previous + ((x - previous) * 2) / (n + 1)
        return entry.value ?? NaN
      }
    }
    return fn(ctx)
  }
  run._pineVersion = fn._pineVersion
  return { run, inputs }
}

function output(state) {
  const { ctx, meta, engine } = state
  const plots = [],
    warnings = []
  const length = engine.data.length
  assert(
    !ctx.indicator.timeframe,
    'Indicator timeframe overrides are unavailable. Use the chart timeframe.',
  )
  for (const [key, p] of Object.entries(ctx.plots)) {
    if (!p._callsiteId && key.startsWith('__')) continue
    const o = p.options || {}
    if (o.display === 'none' || o.display === 0) continue
    const style =
      { shape: 'plotshape', char: 'plotchar' }[o.style] ||
      String(o.style || 'line').replace(/^style_/, '')
    assert(styles.has(style), 'Unsupported plot style ' + limited(style) + '.')
    assert(plots.length < 24, 'Limit the study to 24 visible plots.')
    const base = color(o.color) || color(p.data[0]?.options?.color) || '#2962FF'
    const values = Array(length).fill(null)
    let colors,
      start = o.show_last > 0 ? Math.max(0, length - o.show_last) : 0
    // updateTail can append duplicate timestamps in PineTS. Reconcile by
    // candle time, keeping only the latest evaluation at each timestamp.
    let j = length - 1
    for (let i = p.data.length - 1; i >= 0 && j >= start; i--) {
      const point = p.data[i]
      while (j >= start && engine.data[j].openTime > point.time) j--
      if (j < start || engine.data[j].openTime !== point.time) continue
      const value = point.value
      values[j] =
        typeof value === 'boolean' ? (value ? 1 : null) : Number.isFinite(value) ? value : null
      const c =
        color(point.options?.color) ??
        (point.options &&
        point.options.color === undefined &&
        style !== 'plotshape' &&
        style !== 'plotchar' &&
        style !== 'hline'
          ? '#00000000'
          : undefined)
      if (c && c !== base) {
        colors ??= Array(length).fill(base)
        colors[j] = c
      }
      j--
    }
    const offset = Number(o.offset) || 0
    if (offset > 0) warnings.push('Forward offsets stop at the current replay candle.')
    plots.push({
      title: limited(p.title || key),
      style,
      color: base,
      values,
      colors,
      linewidth: Math.min(4, Math.max(1, Number(o.linewidth) || 1)),
      offset,
      shape: o.shape,
      location: o.location,
      text: limited(o.char || o.text, 48),
      textcolor: color(o.textcolor),
      plot1: p.plot1,
      plot2: p.plot2,
      linestyle: o.linestyle,
      histbase: o.histbase,
      forceOverlay: !!o.force_overlay,
    })
  }
  assert(
    plots.some((p) => p.style !== 'fill'),
    'Add a visible plot, hline, plotshape or plotchar.',
  )
  if (/\balert(?:condition)?\s*\(/.test(state.code))
    warnings.push('Alerts are ignored in offline replay.')
  return {
    title: limited(ctx.indicator.title || 'Pine indicator'),
    overlay: !!ctx.indicator.overlay,
    inputs: meta,
    plots,
    warnings: [...new Set(warnings)],
  }
}

let state
async function evaluate({ source, inputs = {}, symbol, tf, now, rows, tail = false }) {
  assert(
    Array.isArray(rows) && rows.length && rows.length <= 10000,
    'No replay candles are available for this study.',
  )
  assert(marketSymbols.includes(symbol) && tf > 0 && Number.isFinite(now), 'Invalid chart.')
  clock = stamp(now, symbol)
  const batch = rows.map((row) => candle(row, tf, symbol))
  if (tail) {
    assert(
      state &&
        state.symbol === symbol &&
        state.tf === tf &&
        state.engine.data.at(-1).openTime === batch[0].openTime,
      'Replay window changed. Recalculate the study.',
    )
    if (!state.recalculate) {
      state.batch = batch
      await state.engine.updateTail(state.ctx)
      return output(state)
    }
    // PineTS 0.13.1 snapshots scalar series but can retain a mutation to a
    // collection on repeated ticks. Re-evaluate those scripts from the same
    // revealed window. The same applies to dataset-wide clock/index values.
    state.batch = state.engine.data.slice(0, -1).concat(batch)
  } else {
    state = { ...prepare(source, inputs), batch, tf, symbol }
    state.recalculate =
      /\b(?:array|matrix|map|type|timenow|last_bar_time|last_bar_index|islastconfirmedhistory)\b|\[\s*\]/.test(
        state.code,
      )
  }
  state.engine = new PineTS(provider(symbol, state), symbol, frame(tf))
  state.engine.setMaxLoops(10000)
  const compiled = replayFunction(state.indicator)
  state.ctx = await state.engine.runPretranspiled(compiled.run, compiled.inputs)
  return output(state)
}
globalThis.runStudy = async (line) => {
  try {
    globalThis.studyReply = JSON.stringify(await evaluate(JSON.parse(line)))
  } catch (e) {
    state = undefined
    globalThis.studyReply = JSON.stringify({
      error: limited(e?.message || e || 'Unable to evaluate this indicator.', 500),
    })
  }
}
