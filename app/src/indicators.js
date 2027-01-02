import { warmSessions } from './studies/history.js'
import { catalog, commonStudies, groups, lineKeys } from './studies/catalog.js'
import { runner } from './studies/stream.js'
import { normalize, matchStudy } from './studies/search.js'
import { pineDraft } from './studies/pine-file.js'
import {
  createElement,
  ArrowLeft,
  ArrowUpRight,
  ChartNoAxesColumn,
  ChartSpline,
  ChartCandlestick,
  CodeXml,
  Eye,
  FileCode2,
  Layers,
  LayoutGrid,
  Search,
  Settings2,
  Star,
  UserRound,
} from 'lucide'
import { comparison, isStructure, structureLibrary, structureTracker } from './structure.js'
import { createNewsWick } from './news-wick.js'
import { pineLibrary } from './pine-library.js'
import { withPineStudy } from './pine-editor.js'
import { HistogramSeries, LineSeries, LineStyle } from 'lightweight-charts'
import { calculator, compileFormula, maxFormula, maxPeriod, sources } from './formula.js'
import { light, paletteFor } from './preferences.js'
import { isExtra, market, sourceZone } from './markets.js'
import { bucket } from './engine.js'
import { formatVolume } from './flow-chart.js'
import { flowChoices } from './flow-study.js'
import { deltaLibrary, deltaFields, deltaHelp, isDelta, mountDelta } from './delta-studies.js'
import { label as intervalLabel } from './intervals.js'
import { hasReportedFlow } from './reported-delta.js'
import {
  anchorText,
  anchorTime,
  cashHours,
  projectStudy,
  resetStart,
  volumeHelp,
  volumeLibrary,
} from './volume-studies.js'
import { escapeHtml as escape } from './markup.js'

import {
  researchNames,
  researchOn,
  restoreResearch,
  setResearch,
  visibleStudy,
} from './study-options.js'
import {
  colorField,
  lineSizes,
  numberField,
  sessionSettings,
  studySettings,
} from './study-settings.js'

export { researchCount } from './study-options.js'

const library = {
  ...catalog,
  ...structureLibrary,
  newsWick: {
    name: 'News / Data Wick',
    help: 'Draws the high and low of each filtered USD release. After the release window, each line stops at its first touch or sweep. Choose 1, 5, 15 or 30 minutes in Chart settings → Status line.',
    settings: { color: '#ed465c', trigger: '#ed8424', band: '#d9a51e' },
  },
  supertrend: {
    name: 'Supertrend',
    help: 'Trailing bands based on Wilder ATR. A close through the active band flips the trend. The latest bar can change during replay.',
    settings: { period: 10, factor: 3, color: 'gain', down: 'loss' },
  },
  stochrsi: {
    name: 'Stochastic RSI',
    help: 'RSI within its recent range, smoothed into %K and %D. Guides mark 20 and 80. A flat RSI range reads 50.',
    settings: {
      period: 14,
      stochastic: 14,
      smoothK: 3,
      smoothD: 3,
      source: 'close',
      color: 'accent',
      trigger: 'amber',
    },
    pane: true,
    format: 'bounded',
    levels: [20, 80],
  },
  ema: {
    name: 'Exponential Moving Average',
    help: 'Weights recent prices more heavily. Starts at the first available price.',
    settings: { period: 20, source: 'close', color: 'amber' },
  },
  sma: {
    name: 'Simple Moving Average',
    help: 'Gives each bar the same weight. Appears after one full period.',
    settings: { period: 50, source: 'close', color: 'accent' },
  },
  bb: {
    name: 'Bollinger Bands',
    help: 'A simple moving average with bands at a multiple of the population standard deviation.',
    settings: { period: 20, deviations: 2, source: 'close', color: 'accent', band: '#8b71dc' },
  },
  ...deltaLibrary,
  ...volumeLibrary,
  rsi: {
    name: 'Relative Strength Index',
    help: 'Compares Wilder averages of gains and losses. Guides mark 30 and 70.',
    pane: true,
    settings: { period: 14, source: 'close', color: '#9472ed' },
  },
  macd: {
    name: 'Moving Average Convergence Divergence',
    help: 'Fast EMA minus slow EMA. The histogram shows the distance from the signal EMA.',
    pane: true,
    settings: {
      fast: 12,
      slow: 26,
      signal: 9,
      source: 'close',
      color: 'accent',
      trigger: 'amber',
      up: 'gain',
      down: 'loss',
    },
  },
  atr: {
    name: 'Average True Range',
    help: 'Wilder average of the true range in points, including gaps from the previous close.',
    pane: true,
    settings: { period: 14, color: 'loss' },
  },
  donchian: {
    name: 'Donchian Channels',
    help: 'Highest high, lowest low and midpoint of the rolling window, including the current candle.',
    settings: { period: 20, color: 'accent', band: 'gain' },
  },
  custom: {
    name: 'Custom formula',
    settings: {
      name: 'My formula',
      formula: 'plot(ta.sma(close, 20))',
      pane: false,
      color: 'accent',
    },
  },
}
const colors = { color: 'Line', band: 'Bands', trigger: 'Signal', up: 'Positive', down: 'Negative' }
const periods = {
  period: 'Length',
  stochastic: 'Stoch length',
  smoothK: 'Smooth K',
  smoothD: 'Smooth D',
  factor: 'Multiplier',
  lookback: 'Lookback (bars)',
  minTicks: 'Min gap (ticks)',
  run: 'Min run (bars)',
  marks: 'Visible signals',
  average: 'Average length · 0 off',
  fast: 'Fast',
  slow: 'Slow',
  signal: 'Signal',
  deviations: 'Deviations',
}
function inputField(k, spec) {
  const study = catalog[spec.type]?.study
  if (study && k === 'period') return numberField(k, 'Length', study.min ?? 2, study.max ?? 250)
  const name =
    k === 'period' && spec.type === 'stochrsi'
      ? 'RSI length'
      : k === 'period' && spec.type === 'supertrend'
        ? 'ATR length'
        : k === 'deviations' && 'bands' in spec
          ? 'Band spacing (σ)'
          : periods[k]
  if (k === 'factor' || k === 'deviations')
    return numberField(k, name, 0.1, k === 'factor' ? 100 : 10, 0.1)
  if (k === 'lookback') return numberField(k, name, 2, 200)
  if (k === 'marks') return numberField(k, name, 1, 50)
  return numberField(k, name, k === 'average' ? 0 : 1, maxPeriod)
}
const confirmationChoices = { sweep: 'Sweep + reclaim', pivots: 'Confirmed swings' }
const bandChoices = { 0: 'Off', 1: '1 pair', 2: '2 pairs', 3: '3 pairs' }
const isVolume = (type) => isDelta(type) || Object.hasOwn(volumeLibrary, type)
const priceAction = (type) => type === 'newsWick' || isStructure(type)
const description = (type, symbol, source) =>
  isDelta(type)
    ? deltaHelp(type, symbol, source)
    : isVolume(type)
      ? volumeHelp(type, symbol, source)
      : library[type].help
function colorLabels(type) {
  if (type === 'newsWick')
    return { color: 'High impact', trigger: 'Medium impact', band: 'Low impact' }
  const lines = catalog[type]?.study.lines
  if (lines) return Object.fromEntries(lines.map((label, i) => [lineKeys[i], label]))
  if (type === 'stochrsi') return { ...colors, color: '%K', trigger: '%D' }
  if (type === 'supertrend') return { ...colors, color: 'Uptrend', down: 'Downtrend' }
  if (isStructure(type)) return { ...colors, up: 'Bullish', down: 'Bearish' }
  if (type === 'volume')
    return { ...colors, color: 'Up bars', down: 'Down bars', trigger: 'Average' }
  if (library[type].settings.signal) return { ...colors, color: type.toUpperCase() }
  return library[type].settings.band ? { ...colors, color: 'Basis' } : colors
}
const maxPanes = 3
const isColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

function settings(item, palette) {
  const { type } = item
  const defaults = library[type].settings
  const spec = { type, pane: !!library[type].pane }
  if (item.hidden) spec.hidden = true
  if (item.visibility) spec.visibility = item.visibility
  spec.width = [1, 2, 3, 4].includes(item.width) ? item.width : type === 'newsWick' ? 2 : 1
  for (const [k, value] of Object.entries(defaults)) {
    const v = item[k]
    if (Object.hasOwn(colors, k)) {
      const tone = isColor(palette[value]) ? palette[value] : (light[value] ?? value)
      spec[k] = isColor(v) ? v : tone
    } else if (Object.hasOwn(deltaFields, k))
      spec[k] = Number.isInteger(v) && Object.hasOwn(deltaFields[k][1], v) ? v : value
    else if (k === 'source') spec[k] = Object.hasOwn(priceSources, v) ? v : value
    else if (k === 'pane') spec[k] = v === true
    else if (k === 'confirmation') spec[k] = Object.hasOwn(confirmationChoices, v) ? v : value
    else if (k === 'bands')
      spec[k] = Number.isInteger(v) && Object.hasOwn(bandChoices, v) ? v : value
    else if (k === 'anchor') spec[k] = anchorText(v) ? v : null
    else if (k === 'name')
      spec[k] =
        String(v ?? '')
          .trim()
          .slice(0, 32) || value
    else if (k === 'formula') spec[k] = typeof v === 'string' ? v : value
    else {
      const [, , , min, max, step] = inputField(k, spec)
      spec[k] =
        Number.isFinite(v) && (step !== 1 || Number.isInteger(v)) && v >= min && v <= max
          ? v
          : value
    }
  }
  return spec
}

// Keep palette defaults dynamic across light/dark switches. Preserve a stored
// custom swatch even when it happens to match the current theme.
function savedSettings(item, palette, prior) {
  const clean = settings(item, palette)
  const defaults = library[item.type].settings
  for (const k of Object.keys(colors)) {
    const tone = defaults[k]
    if (tone && !isColor(tone) && clean[k] === palette[tone] && !isColor(prior?.[k]))
      delete clean[k]
  }
  return clean
}

// Removing the optional study must not reveal a second, automatic wick.
export function removeIndicator(s, items, index) {
  const [removed] = items.splice(index, 1)
  if (removed?.type === 'newsWick') s.dataWicks = false
  return removed
}

// Old sessions used two global switches. A per-symbol override (even an empty
// list) takes precedence without changing the other chart or the original flags.
export function getIndicators(s, symbol) {
  const items = s.indicators?.[symbol]
  if (Array.isArray(items))
    return items.filter(
      (item) => typeof item?.type === 'string' && Object.hasOwn(library, item.type),
    )
  const legacy = []
  if (s.ema) legacy.push({ type: 'ema' })
  if (s.volume) legacy.push({ type: 'volume' })
  return legacy
}

export const indicatorCount = (s, symbol) =>
  getIndicators(s, symbol).filter((item) => visibleStudy(item, s.tf?.[symbol])).length

export function indicatorTitle(item, palette, symbol) {
  return title(settings(item, palette), symbol)
}

export function editIndicator({ s, symbol, index, modal, changed, first }) {
  const palette = paletteFor(s)
  const items = getIndicators(s, symbol)
  const item = items[index]
  const { type } = item
  const defaults = settings({ type }, palette)
  const values = settings(item, palette)
  const inputs = []
  const style = []
  if (type === 'avwap') {
    inputs.push(['anchor', 'Anchor · ' + sourceZone(symbol), 'datetime-local'])
    defaults.anchor = values.anchor = anchorText(values.anchor)
  }
  for (const [k, field] of deltaInputs(values, symbol)) inputs.push([k, ...field])
  if (type === 'smt') inputs.push(['confirmation', 'Confirmation', confirmationChoices])
  if ('bands' in values) inputs.push(['bands', 'Deviation bands', bandChoices])
  for (const k of Object.keys(periods)) if (k in values) inputs.push(inputField(k, values))
  if (values.source) inputs.push(['source', 'Source', priceSources])
  if (type === 'custom') {
    inputs.push(
      ['name', 'Plot name', 'text', 32],
      ['formula', 'Formula', 'formula', maxFormula],
      ['pane', 'Separate pane', 'check'],
    )
    // The expression is the user's source, not a style default.
    defaults.formula = values.formula
    defaults.name = values.name
  }
  for (const [k, label] of Object.entries(colorLabels(type)))
    if (k in values) style.push(colorField(k, label))
  if (values.width && !isDelta(type) && !catalog[type]?.study.histogram)
    style.push(['width', type === 'volume' ? 'Average width' : 'Line width', lineSizes])
  studySettings({
    modal,
    first,
    title: library[type].name,
    description: description(type, symbol, s.source),
    defaults,
    values,
    inputs,
    style,
    save(data) {
      if (type === 'avwap') {
        data.anchor = anchorTime(data.anchor)
        if (!Number.isFinite(data.anchor)) throw Error('Enter a valid anchor date and time.')
      }
      if (type === 'custom') {
        compileFormula(data.formula)
        if (
          data.pane &&
          items.filter((other, i) => i !== index && settings(other, palette).pane).length >=
            maxPanes
        )
          throw Error('Three lower panes are already in use.')
      }
      if (data.signal && data.fast >= data.slow)
        throw Error('Fast length must be shorter than slow length.')
      items[index] = savedSettings({ ...item, ...data }, palette, item)
      ;(s.indicators ??= {})[symbol] = items
      changed()
    },
  })
}

function deltaInputs(spec, symbol) {
  return Object.entries(deltaFields).filter(
    ([k]) => k in spec && (k !== 'deltaSource' || hasReportedFlow(symbol)),
  )
}

function title(spec, symbol) {
  const { type, name, period, fast, slow, signal } = spec
  if (type === 'newsWick') return library[type].name
  if (name) return name
  if (catalog[type]) return [catalog[type].name, period].filter(Boolean).join(' · ')
  if (isDelta(type))
    return (
      (type === 'cvd' ? 'CVD · ' + intervalLabel(spec.resetPeriod) : 'Volume Delta') +
      (spec.deltaSource === 1
        ? ' · Reported'
        : spec.deltaSource === 2 || !hasReportedFlow(symbol)
          ? ' · Est.'
          : '')
    )
  if (type === 'smt')
    return (
      (spec.confirmation === 'pivots' ? 'SMT swings · ' : 'SMT · ') +
      (comparison(symbol) || 'MNQ / MES') +
      ' · ' +
      spec.lookback
    )
  if (type === 'sweep') return 'Liquidity Sweeps ' + spec.lookback
  if (type === 'fvg') return 'FVG · ' + spec.minTicks + (spec.minTicks === 1 ? ' tick' : ' ticks')
  if (type === 'cisd') return 'CISD ' + spec.run
  if (type === 'supertrend') return 'Supertrend ' + period + ' × ' + spec.factor
  if (type === 'stochrsi')
    return ['Stoch RSI', period, spec.stochastic, spec.smoothK, spec.smoothD].join(' ')
  if (type === 'avwap') {
    const time = anchorText(spec.anchor).replace('T', ' ').replace(/:00$/, '')
    return 'AVWAP · ' + (time ? time + ' ' + sourceZone(symbol) : 'Set anchor')
  }
  if (type === 'volume') return spec.average ? 'Volume · SMA ' + spec.average : 'Volume'
  if (type === 'sessionvol' || type === 'vwapz') return library[type].name
  if ('bands' in spec) {
    const label = type === 'vwapbands' ? 'VWAP' : library[type].name
    const levels = Array.from(
      { length: spec.bands },
      (_, i) => +((i + 1) * spec.deviations).toFixed(1),
    )
    return (
      label + (period ? ' ' + period : '') + (levels.length ? ' ±' + levels.join('/') + 'σ' : '')
    )
  }
  const label = type === 'donchian' ? library[type].name : type.toUpperCase()
  if (signal) return [label, fast, slow, signal].join(' ')
  if (type === 'bb') return label + ' ' + period + ' · ' + spec.deviations + 'σ'
  return period ? label + ' ' + period : label
}

function mountStudy(chart, spec, pane, palette, symbol, history) {
  const { type, color, width } = spec
  const { precision, scale } = market(symbol)
  const { format, reset, levels, study } = library[type]
  const bounded = type === 'rsi' || format === 'bounded'
  const volumeFormat = {
    type: 'custom',
    minMove: isExtra(symbol) || format === 'fractional' || type === 'adl' ? 1e-8 : 1,
    formatter: (v) => formatVolume(symbol, v),
  }
  if (isDelta(type)) return mountDelta(chart, spec, pane, palette, symbol, history, volumeFormat)
  let priceFormat = { type: 'price', precision, minMove: 1 / scale }
  if (format === 'volume' || format === 'fractional') priceFormat = volumeFormat
  else if (format === 'multiple' || format === 'percent')
    priceFormat = {
      type: 'custom',
      minMove: 0.01,
      formatter: (v) => v.toFixed(2) + (format === 'multiple' ? '×' : '%'),
    }
  else if (bounded || format === 'ratio')
    priceFormat = { type: 'price', precision: 2, minMove: 0.01 }
  if (study && pane)
    priceFormat = {
      type: 'custom',
      minMove: 1e-8,
      formatter: (v) =>
        Math.abs(v) >= 1e7 || (v !== 0 && Math.abs(v) < 1e-5)
          ? v.toExponential(2)
          : String(+v.toPrecision(6)),
    }
  const tracks = []
  function add(options, histogram = false) {
    const series = chart.addSeries(
      histogram ? HistogramSeries : LineSeries,
      {
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat,
        ...(histogram ? {} : { lineWidth: width, crosshairMarkerVisible: false }),
        ...options,
      },
      pane,
    )
    tracks.push({ series, histogram, points: [] })
    return series
  }
  if (study) {
    const top = pane ? { title: title(spec, symbol).slice(0, 22), lastValueVisible: true } : {}
    if (study.histogram) add({ ...top, color: spec.up }, true)
    else
      for (let j = 0; j < (study.lines?.length ?? 1); j++)
        add({ color: spec[lineKeys[j]], ...(j === 0 ? top : {}) })
    if (pane) {
      const first = tracks[0].series
      first.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } })
      for (const price of levels ?? [])
        first.createPriceLine({
          price,
          color: palette.axis + '85',
          lineStyle: LineStyle.Dashed,
          lineWidth: 1,
          axisLabelVisible: false,
        })
    }
  } else if (type === 'volume') {
    const options = { priceScaleId: 'vol', priceFormat: volumeFormat }
    add(options, true)
      .priceScale()
      .applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } })
    if (spec.average) add({ ...options, color: spec.trigger })
  } else {
    if (spec.signal) add({}, true)
    const line = add({
      color,
      ...(pane ? { title: title(spec, symbol).slice(0, 22), lastValueVisible: true } : {}),
      ...(bounded
        ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }
        : {}),
    })
    if (spec.band) {
      for (let i = 0; i < (spec.bands ?? 1); i++) {
        const band = { color: spec.band + ['', 'bf', '88'][i] }
        add(band)
        add(band)
      }
    }
    if (spec.signal || type === 'stochrsi') add({ color: spec.trigger })
    if (type === 'supertrend') add({ color: spec.down })
    if (pane) {
      line.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } })
      const guides = levels ?? (type === 'rsi' ? [30, 70] : spec.signal ? [0] : [])
      for (const price of guides)
        line.createPriceLine({
          price,
          color: palette.axis + '85',
          lineStyle: LineStyle.Dashed,
          lineWidth: 1,
          axisLabelVisible: false,
        })
    }
  }

  let step
  let populated = 0
  return {
    type,
    period: spec.period,
    paneElement: pane ? () => tracks[0].series.getPane().getHTMLElement() : undefined,
    missing: () => !!study && !populated,
    write(rows, from, trim, tf, now, paired) {
      let peerIndex = 0
      if (study?.paired && rows.length) {
        let end = paired.length
        while (peerIndex < end) {
          const mid = (peerIndex + end) >>> 1
          if (paired[mid].time < rows[from].time) peerIndex = mid + 1
          else end = mid
        }
      }
      if (!from) {
        step = study ? runner(study, spec.period, symbol) : calculator(spec, symbol)
        if (catalog[type]?.family === 'sessions' && rows.length)
          warmSessions(step, history, tf, rows[0].time, symbol, study, spec.period)
        if (reset && rows.length && history?.feed?.length && Number.isFinite(now))
          step = projectStudy(spec, symbol, step, history, tf, rows[0].time)
      }
      let replace = !from || trim || rows.length - from > 120
      if (!from) populated = 0
      if (trim || !from)
        for (const t of tracks) {
          if (study && trim)
            for (let i = 0; i < trim; i++) populated -= Number(t.points[i]?.value != null)
          t.points = from ? t.points.slice(trim) : []
        }
      const split =
        reset &&
        reset !== 'anchor' &&
        tf < ({ week: 604800, month: 2592000, quarter: 7776000, year: 31536000 }[reset] ?? 86400)
      for (let i = from; i < rows.length; i++) {
        const bar = rows[i]
        let peer
        if (study?.paired) {
          while (paired[peerIndex]?.time < bar.time) peerIndex++
          peer = paired[peerIndex]
        }
        const values = step(bar, i < rows.length - 1, study?.paired ? peer : now)
        const boundary =
          split &&
          i &&
          resetStart(reset, bar.time, symbol) !== resetStart(reset, rows[i - 1].time, symbol)
        for (let j = 0; j < tracks.length; j++) {
          const t = tracks[j],
            value = values[j]
          const point = { time: bar.time }
          // Whitespace keeps warm-up periods and invalid divisions off the price scale.
          if (Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
            point.value = value
            if (t.histogram)
              point.color =
                type === 'volume'
                  ? (bar.close >= bar.open ? color : spec.down) + '55'
                  : (value >= 0 ? spec.up : spec.down) + 'b0'
          }
          // Lightweight Charts connects consecutive *defined* line points even
          // across whitespace. Hide the outgoing segment across a session break.
          const previous = t.points[i - 1]
          if (
            (split || type === 'supertrend' || (study && !t.histogram)) &&
            previous?.value != null
          ) {
            const gap = !!boundary || point.value == null
            if (gap !== (previous.color === 'transparent')) {
              t.points[i - 1] = {
                time: previous.time,
                value: previous.value,
                ...(gap ? { color: 'transparent' } : {}),
              }
              replace = true
            }
          }
          const old = t.points[i]
          if (old?.time === point.time && old.value === point.value && old.color === point.color)
            continue
          if (study) populated += Number(point.value != null) - Number(old?.value != null)
          t.points[i] = point
          if (!replace) t.series.update(point)
        }
      }
      if (replace) for (const t of tracks) t.series.setData(t.points)
    },
    remove() {
      for (const { series } of tracks) chart.removeSeries(series)
    },
  }
}

const mounted = new WeakMap()

export function createIndicators(chart, symbol, s, history) {
  if (mounted.has(chart)) return mounted.get(chart)
  const main = chart.panes()[0]
  const preserve = main.preserveEmptyPane()
  // Swapping the candle style temporarily removes the main series.
  main.setPreserveEmptyPane(true)
  const overlays = []
  const paneElements = new Map()
  let studies = [],
    newsWick,
    key,
    previous,
    disposed = false

  function clear() {
    newsWick = undefined
    for (const study of studies.reverse()) study.remove()
    studies = []
    paneElements.clear()
    overlays.length = 0
    previous = null
  }
  function update(rows, tf, palette = paletteFor(s)) {
    if (disposed) return
    const items = s.hideStudies
      ? []
      : getIndicators(s, symbol).map((item) => (visibleStudy(item, tf) ? item : null))
    const next = JSON.stringify([items, palette])
    if (key !== next) {
      const hadPanes = chart.panes().length > 1
      clear()
      key = next
      const firstPane = chart.panes().length
      let panes = 0
      for (const [index, item] of items.entries()) {
        if (!item) continue
        const spec = settings(item, palette)
        if (spec.type === 'newsWick') {
          newsWick ??= createNewsWick(symbol, spec)
          continue
        }
        if (isStructure(spec.type)) {
          if (spec.type !== 'smt' || comparison(symbol))
            overlays.push({ spec, track: structureTracker(spec, symbol) })
          continue
        }
        if (spec.type === 'custom') {
          // A malformed saved formula must not prevent replay or opening its editor.
          try {
            compileFormula(spec.formula)
          } catch {
            continue
          }
        }
        if (spec.pane && panes >= maxPanes) continue
        const study = mountStudy(
          chart,
          spec,
          spec.pane ? firstPane + panes++ : 0,
          palette,
          symbol,
          history,
        )
        if (study.paneElement) paneElements.set(index, study.paneElement)
        studies.push(study)
      }
      // Ratios survive resizes. Leave at least 60% to price and drawings.
      const weight = main.getStretchFactor()
      if (hadPanes && !panes) main.setStretchFactor(weight)
      if (panes) {
        const all = chart.panes()
        for (let i = 0; i < panes; i++)
          all[firstPane + i].setStretchFactor(weight * Math.min(0.28, 0.65 / panes))
      }
    }
    let peer
    for (const layer of overlays) {
      if (layer.spec.type === 'smt') peer ??= history?.paired?.(tf) || []
      layer.events = layer.track(rows, tf, (history?.now?.() ?? s.at) + (s.base ?? tf), peer)
    }
    if (!studies.length) return
    // stream() only replaces the developing bar. When it drops the oldest
    // slice, keep the accumulated VWAP and EMA if a closed candle still overlaps.
    let from = 0,
      trim = 0
    const now = history?.now?.()
    if (previous && previous.tf === tf && rows.length && !(now < previous.now)) {
      const i = rows[0] === previous.first ? previous.index : rows.indexOf(previous.closed) + 1
      if (
        i > 0 &&
        i <= previous.index &&
        rows[i - 1] === previous.closed &&
        rows[i]?.time === previous.time
      ) {
        from = i
        trim = previous.index - i
      }
    }
    for (const study of studies) {
      if (catalog[study.type]?.study.paired) peer ??= history?.paired?.(tf) || []
      study.write(rows, from, trim, tf, now, peer)
    }
    previous =
      rows.length > 1
        ? {
            tf,
            now,
            index: rows.length - 1,
            first: rows[0],
            closed: rows.at(-2),
            time: rows.at(-1).time,
          }
        : null
  }
  function destroy() {
    if (disposed) return
    disposed = true
    clear()
    main.setPreserveEmptyPane(preserve)
    mounted.delete(chart)
  }
  const api = {
    update,
    destroy,
    overlays,
    get newsWick() {
      return newsWick
    },
    paneFor: (index) => paneElements.get(index)?.(),
    status(item) {
      const def = catalog[item.type]
      if (!def) return ''
      const current = studies.find(
        (study) => study.type === item.type && study.period === (item.period ?? def.study.period),
      )
      if (!current?.missing()) return ''
      if (def.study.paired) return 'Needs paired bars'
      if (def.study.cashOnly && isExtra(symbol)) return 'US futures only'
      if (def.family === 'sessions') return 'Needs aligned sessions'
      return 'Waiting for data'
    },
    position() {
      for (const study of studies) study.position?.()
    },
    hover(index) {
      for (const study of studies) study.hover?.(index)
    },
  }
  mounted.set(chart, api)
  return api
}

const select = (field, label, options, value) =>
  `<label>${label}<select name="${field}">${Object.entries(options)
    .map(
      ([v, text]) =>
        `<option value="${v}" ${String(value) === v ? 'selected' : ''}>${text}</option>`,
    )
    .join('')}</select></label>`
const priceSources = {
  close: 'Close',
  open: 'Open',
  high: 'High',
  low: 'Low',
  hl2: 'HL2 · Midpoint',
  hlc3: 'HLC3 · Typical price',
  ohlc4: 'OHLC4 · Average',
}
const examples = {
  'Moving average': ['plot(ta.sma(close, 20))', false],
  'EMA spread': ['plot(ta.ema(close, 12) - ta.ema(close, 26))', true],
  'Smoothed RSI': ['plot(ta.sma(ta.rsi(close, 14), 3))', true],
}
const formulaEditor = (spec) => `
  <label>Plot name<input name="name" maxlength="32" value="${escape(spec.name)}" required></label>
  <label>Formula<textarea name="formula" autocomplete="off" autocapitalize="off" spellcheck="false"
    maxlength="${maxFormula}" required>${escape(spec.formula)}</textarea></label>
  <div class="ip-examples">${Object.keys(examples)
    .map((text) => `<button type="button" data-example="${text}">${text}</button>`)
    .join('')}</div>
  <details>
    <summary>Formula guide · Pine-style subset</summary>
    <p>One <code>plot(expression)</code> with numbers, parentheses and <code>+ - * /</code>. No scripts or future bars.</p>
    <p>Sources include <code>${Object.keys(sources).join(', ')}</code>.</p>
    <p>Use <code>ta.sma(source, length)</code> or swap <code>sma</code> for <code>ema, vwma, rma, rsi, stdev, highest, lowest</code>.</p>
    <p>Also supported are <code>ta.atr(length)</code>, <code>ta.vwap(source)</code> and <code>math.abs(value)</code>. Formulas use chart bars.</p>
    <p>Lengths are whole numbers from 1 to ${maxPeriod}. Warm-up bars and division by zero are blank. Use a separate pane for values outside the price range.</p>
  </details>`

function editor(spec, symbol, source) {
  const { type } = spec
  const def = library[type]
  const custom = type === 'custom'
  const fields = Object.keys(periods).filter((k) => k in spec)
  const swatches = Object.keys(colors).filter((k) => k in spec)
  const labels = colorLabels(type)
  const help = description(type, symbol, source)
  return `
    <h2>${escape(def.name)}</h2>
    ${custom ? formulaEditor(spec) : `<p>${escape(help)}</p>`}
    ${
      type === 'avwap'
        ? `<label>Anchor · ${sourceZone(symbol)}
      <input name="anchor" type="datetime-local" value="${anchorText(spec.anchor)}" required step="1"></label>`
        : ''
    }
    ${
      fields.length
        ? `<div class="ip-grid">
            ${'bands' in spec ? select('bands', 'Deviation bands', bandChoices, spec.bands) : ''}
            ${fields
              .map((k) => {
                const [, name, , min, max, step] = inputField(k, spec)
                return `<label>${name}<input name="${k}" type="number" required value="${spec[k]}" min="${min}" max="${max}" step="${step}"></label>`
              })
              .join('')}</div>`
        : ''
    }
    <div class="ip-grid">
      ${deltaInputs(spec, symbol)
        .map(([k, [name, choices]]) => select(k, name, choices, spec[k]))
        .join('')}
      ${spec.confirmation ? select('confirmation', 'Confirmation', confirmationChoices, spec.confirmation) : ''}
      ${spec.source ? select('source', 'Source', priceSources, spec.source) : ''}
      ${custom ? select('pane', 'Placement', { false: 'Price chart', true: 'Separate pane' }, spec.pane) : ''}
      ${spec.width && !isDelta(type) && !catalog[type]?.study.histogram ? select('width', type === 'volume' ? 'Average width' : 'Line width', lineSizes, spec.width) : ''}
    </div>
    <div class="ip-colors">${swatches
      .map(
        (k) => `
      <label>${escape(labels[k])}
        <span><input type="color" name="${k}" value="${spec[k]}"><code>${spec[k]}</code></span>
      </label>`,
      )
      .join('')}
    </div>`
}

const keywords = {
  newsWick: 'news indicator data wicks economic calendar USD releases CPI NFP FOMC high low impact',
  delta: 'volume delta vd candle candles buy sell intrabar pressure',
  cvd: 'cumulative delta cvd candle candles buy sell intrabar pressure',
  smt: 'smart money technique ict mnq mes divergence liquidity price action',
  sweep: 'ict sweep liquidity grab stop hunt price action',
  cisd: 'ict change in state of delivery reversal price action',
  fvg: 'ict fair value gap imbalance price action',
  supertrend: 'super trend atr',
  stochrsi: 'stoch rsi oscillator relative strength',
  custom: 'pine editor',
  vwap: 'volume weighted average price eth',
  rthvwap: 'regular trading hours cash',
  overnightvwap: 'globex',
  rollingvwap: 'rvwap',
  vwapbands: 'standard deviation sigma',
  rvol: 'relative volume ratio',
  obv: 'on balance volume',
  sessionvol: 'cumulative volume',
  volume: 'volume moving average sma',
}
const panels = [
  [
    'Trades',
    'Δ',
    'Delta, CVD & tape',
    'cumulative delta buy sell volume trade count average size imbalance footprint',
  ],
  ['Profile', 'VP', 'Volume profile & TPO', 'time price opportunity value area poc ladder'],
]

// The dialog owns its controls. A script may finish after the user switches
// dialogs, so only commit it while this instance is still open.
export function openIndicators({
  s,
  symbol,
  modal,
  close,
  changed,
  openFlow,
  now,
  db,
  editPine,
  runPine,
}) {
  const palette = paletteFor(s)
  const items = getIndicators(s, symbol)
  const tapeStudies = Object.values(flowChoices(s, symbol)).join(' ')
  const favorites = new Set(db.indicatorFavorites || [])
  const icon = (node, size = 19) =>
    createElement(node, { height: size, width: size, 'stroke-width': 1.65, 'aria-hidden': true })
      .outerHTML
  const star = icon(Star, 16),
    gear = icon(Settings2, 17),
    code = icon(CodeXml, 18)
  const tab = (id, name, node) =>
    `<button data-category="${id}" aria-pressed="${id === 'all'}">${icon(node)}${name}</button>`
  modal(
    'Indicators and scripts',
    `
    <div class="indicator-picker">
      <div class="ip-browser">
        <label class="ip-search">${icon(Search, 21)}
          <input type="search" aria-label="Search indicators" placeholder="Search by name or abbreviation" autocomplete="off" spellcheck="false">
        </label>
        <div class="ip-categories" role="group" aria-label="Indicator category">
          <h3>Personal</h3>
          ${tab('favorites', 'Favorites', Star)}
          ${tab('scripts', 'My scripts', UserRound)}
          ${tab('active', 'On chart', Layers)}
          <h3>Library</h3>
          ${tab('all', 'All indicators', LayoutGrid)}
          ${tab('structure', 'Price action', ChartCandlestick)}
          ${tab('technical', 'Technicals', ChartSpline)}
          ${tab('flow', 'Order flow', ChartNoAxesColumn)}
          ${tab('pine', 'Pine scripts', FileCode2)}
          ${tab('tradingview', 'TradingView', ArrowUpRight)}
          <div class="ip-tools">
            <button type="button" class="ip-show" ${s.hideStudies ? '' : 'hidden'}>${icon(Eye)} Show studies</button>
            <button type="button" class="ip-research" role="switch" aria-checked="${researchOn(s, symbol)}">Session research<i></i></button>
            <button type="button" class="ip-pine" data-do="scripts">${code} Pine Editor</button>
          </div>
        </div>
        <section class="ip-results">
          <div class="ip-filter">
            <select aria-label="Indicator family">
              <option value="">All groups</option>
              <option value="common">Common indicators</option>
              <option value="classic">Core studies</option>
              ${groups.map(({ id, label }) => '<option value="' + id + '">' + escape(label) + '</option>').join('')}
            </select>
            <span class="ip-total" aria-live="polite"></span>
          </div>
          <div class="ip-community" hidden>
            <h2>TradingView Popular</h2>
            <p>Browse the current indicator rankings on TradingView. Community scripts are unavailable in offline replay unless you add a compatible copy.</p>
            <button type="button" class="ip-open-popular blue">Open Popular ${icon(ArrowUpRight, 16)}</button>
            <h2 class="ip-pine-heading">Use your own Pine indicator</h2>
            <p>Import a Pine v5 or v6 file you have permission to use. Review it in Pine Editor and select Run to check compatibility before adding it. Protected scripts and external data are unavailable.</p>
            <button type="button" class="ip-import">${icon(FileCode2, 16)} Import Pine file</button>
            <input hidden type="file" accept=".pine,.txt">
          </div>
          <div class="ip-scroll">
            <h3><span>Name</span><span>Type</span><span>Source</span></h3>
            <div class="ip-list"></div>
            <button type="button" class="ip-more" hidden>Show more</button>
          </div>
          <div class="ip-feedback" role="status"></div>
        </section>
      </div>
      <form class="ip-form" hidden>
        <button type="button" class="ip-back">${icon(ArrowLeft, 16)} Back to indicators</button>
        <div class="ip-fields">
          <div class="ip-context"><span></span><span></span></div>
          <div class="ip-editor"></div>
        </div>
        <div class="ip-actions">
          <div aria-live="polite" class="ip-status"></div>
          <button type="button" class="ip-remove">Remove</button>
          <button type="button" class="ip-done">Cancel</button>
          <button class="blue" type="submit"></button>
        </div>
      </form>
    </div>`,
  )

  const root = document.querySelector('.indicator-picker')
  const find = (selector) => root.querySelector(selector)
  const form = find('form'),
    list = find('.ip-list'),
    search = find('input[type=search]')
  const submit = find('[type=submit]'),
    status = find('.ip-status'),
    feedback = find('.ip-feedback')
  const browser = find('.ip-browser')
  const family = find('.ip-filter select')
  const more = find('.ip-more')
  const scroll = find('.ip-scroll')
  const community = find('.ip-community')
  const fileInput = find('[type=file]')
  let selected,
    draft,
    category = 'all',
    busy = false,
    rows,
    cursor = -1,
    timer
  function notify(message, error = false) {
    clearTimeout(timer)
    feedback.classList.toggle('ip-error', error)
    feedback.textContent = message
    if (!error) timer = setTimeout(() => (feedback.textContent = ''), 2100)
  }
  find('.ip-open-popular').onclick = async () => {
    try {
      await window.webkit.messageHandlers.studio.postMessage('popularIndicators')
    } catch {
      notify('Could not open TradingView. Try tradingview.com/scripts/ in your browser.', true)
    }
  }
  find('.ip-import').onclick = () => fileInput.click()
  let importId = 0
  fileInput.onchange = async () => {
    const file = fileInput.files[0]
    fileInput.value = ''
    if (!file) return
    const id = ++importId
    const current = () =>
      id === importId &&
      category === 'tradingview' &&
      root.isConnected &&
      root.closest('dialog')?.open
    try {
      const record = await pineDraft(file)
      if (current()) editPine(record)
    } catch (error) {
      if (current()) notify(error.message || 'Could not load this file.', true)
    }
  }
  family.onchange = () => search.oninput()
  function browse() {
    form.hidden = true
    browser.hidden = false
    search.focus({ preventScroll: true })
  }
  function edit() {
    browser.hidden = true
    form.hidden = false
    find('.ip-back').focus()
  }
  find('.ip-back').onclick = browse
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !form.hidden) {
      e.preventDefault()
      e.stopPropagation()
      browse()
    }
  })
  function renderList() {
    const term = normalize(search.value)
    const match = matchStudy(term)
    const useGroups = category === 'all'
    find('.ip-filter').hidden = category === 'tradingview'
    family.hidden = !useGroups
    const filter = useGroups ? family.value : ''
    const active = s.pine?.[symbol] || []
    rows = []
    function add(row) {
      if (
        (category === 'favorites' && !favorites.has(row.key)) ||
        (category === 'active' && !row.active) ||
        (!['all', 'favorites', 'active'].includes(category) && !row.categories.includes(category))
      )
        return
      if (filter === 'common') {
        if (!commonStudies.has(row.type) && !row.key?.startsWith('pine:')) return
      } else if (filter && (row.family || 'classic') !== filter) return
      row.rank = match(row)
      if (!row.rank) return
      rows.push(row)
    }
    const group = (type) =>
      priceAction(type) ? 'structure' : isVolume(type) ? 'flow' : 'technical'
    for (const [index, item] of items.entries()) {
      const spec = settings(item, palette)
      add({
        active: true,
        key: priceAction(item.type) ? 'builtin:' + item.type : undefined,
        index,
        name: title(spec, symbol),
        alias: item.type,
        terms: [library[item.type].name, keywords[item.type], catalog[item.type]?.study.alias].join(
          ' ',
        ),
        family: catalog[item.type]?.family,
        categories: [group(item.type)],
        kind:
          item.hidden || s.hideStudies
            ? 'Hidden'
            : visibleStudy(item, s.tf?.[symbol])
              ? 'On chart'
              : 'Filtered',
        provider: 'Built-in',
        attr: `data-index="${index}" ${priceAction(item.type) ? 'data-type="' + item.type + '"' : ''} aria-pressed="${index === selected}"`,
      })
    }
    for (const item of active)
      add({
        active: true,
        record: item,
        name: item.name,
        categories: [],
        kind: 'On chart',
        provider: 'Pine',
      })
    for (const [type, def] of Object.entries(library)) {
      if (priceAction(type) && items.some((item) => item.type === type)) continue
      if ((cashHours(type) || def.study?.cashOnly) && isExtra(symbol)) continue
      add({
        key: 'builtin:' + type,
        type,
        name: def.name,
        alias: def.study?.alias || type,
        terms: def.study ? [def.label, def.study.id, def.study.help].join(' ') : keywords[type],
        family: def.family,
        categories: [
          group(type),
          ...(['participation', 'profile'].includes(def.family) ? ['flow'] : []),
        ],
        kind:
          (type === 'smt' || catalog[type]?.study.paired) && !comparison(symbol)
            ? 'MNQ / MES'
            : type === 'custom'
              ? 'Formula'
              : def.pane
                ? 'Pane'
                : 'Overlay',
        provider: 'Built-in',
        attr: `data-type="${type}"`,
      })
    }
    for (const record of pineLibrary)
      add({
        key: 'pine:' + record.slug,
        record,
        name: record.name,
        alias: record.slug,
        terms: record.keywords,
        categories: ['technical', 'pine'],
        kind: record.overlay ? 'Overlay' : 'Pane',
        provider: 'Pine',
        attr: `data-script="${record.slug}"`,
      })
    for (const record of db.pineScripts || [])
      add({
        key: 'saved:' + record.id,
        record,
        name: record.name,
        categories: ['scripts', 'pine'],
        kind: 'My script',
        provider: 'Pine',
      })
    if (openFlow)
      for (const [tab, , name, terms] of panels) {
        if (tab === 'Trades' && !tapeStudies) continue
        add({
          key: 'panel:' + tab,
          tab,
          name,
          terms: terms + (tab === 'Trades' ? ' ' + tapeStudies : ''),
          categories: ['flow'],
          kind: 'Panel',
          provider: 'Built-in',
          attr: `data-open-flow="${tab}"`,
        })
      }
    add({
      key: 'sessions',
      sessions: true,
      active: !!s.chartStudies?.[symbol]?.sessions,
      name: 'Trading sessions',
      terms: 'Tokyo London New York',
      categories: ['technical'],
      kind: s.chartStudies?.[symbol]?.sessions ? 'On chart' : 'Overlay',
      provider: 'Built-in',
      attr: 'data-sessions',
    })
    for (const [id, name] of Object.entries(researchNames(symbol))) {
      if (s.chartStudies?.[symbol]?.removed?.includes(id))
        add({
          restore: id,
          name,
          terms: 'session research',
          categories: ['technical'],
          kind: 'Restore',
          provider: 'Built-in',
          attr: `data-restore="${id}"`,
        })
    }
    rows.sort(
      (a, b) =>
        b.rank - a.rank ||
        Number(!!b.active) - Number(!!a.active) ||
        (filter !== 'common' && Number(!!a.family) - Number(!!b.family)) ||
        a.name.localeCompare(b.name),
    )
    cursor = -1
    find('.ip-total').textContent =
      rows.length.toLocaleString('en-US') + (rows.length === 1 ? ' result' : ' results')
    const visible = Math.min(rows.length, Math.max(100, Math.ceil(scroll.scrollTop / 33) + 55))
    list.innerHTML = rows.length ? rowHtml(0, visible) : emptyHtml(term)
    more.hidden = visible >= rows.length
  }

  function rowHtml(start, end) {
    return rows
      .slice(start, end)
      .map((row, offset) => {
        const i = start + offset
        const name = escape(row.name)
        const title = row.record ? 'Open code' : row.tab ? 'Open panel' : 'Settings'
        const action =
          row.kind === 'Hidden' ? 'Show' : row.active ? 'Edit' : row.tab ? 'Open' : 'Add'
        return `<div class="ip-row" data-row="${i}">
        ${row.key ? `<button class="ip-star" aria-label="Favorite ${name}" aria-pressed="${favorites.has(row.key)}">${star}</button>` : '<span></span>'}
        <button class="ip-add" ${row.attr || ''} title="${action} ${name}">
          <span>${name}</span><small>${row.kind}</small><small>${row.provider}</small>
        </button>
        ${row.restore ? '' : `<button class="ip-edit" aria-label="${title} · ${name}" title="${title}">${row.record ? code : row.tab ? icon(ArrowUpRight, 17) : gear}</button>`}
      </div>`
      })
      .join('')
  }
  function emptyHtml(term) {
    return (
      '<p class="ip-empty">' +
      (term
        ? 'No matching indicators'
        : category === 'favorites'
          ? 'Select a star to save a favorite.'
          : category === 'scripts'
            ? 'Save a script in Pine Editor to see it here.'
            : 'No indicators added yet.') +
      '</p>'
    )
  }

  function appendRows(limit = list.childElementCount + 100) {
    if (more.hidden) return
    const start = list.childElementCount
    list.insertAdjacentHTML('beforeend', rowHtml(start, limit))
    more.hidden = limit >= rows.length
  }
  more.onclick = () => {
    const start = list.childElementCount
    appendRows()
    list.children[start]?.querySelector('.ip-add')?.focus()
  }
  scroll.onscroll = () => {
    if (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 180) appendRows()
  }

  async function addPine(record) {
    if (busy) return notify('Wait for the current script to finish.')
    busy = true
    const { source, name, id, inputs = {} } = record
    notify('Running ' + name + '…')
    try {
      const result = await runPine(source, inputs)
      if (!root.isConnected || !root.closest('dialog')?.open) return
      if (result.warnings?.length) return editPine(record)
      const next = withPineStudy(s.pine?.[symbol] || [], {
        id: crypto.randomUUID(),
        source,
        name,
        inputs: { ...inputs },
        overlay: result.overlay,
        hidden: false,
        ...(id && { libraryId: id }),
      })
      ;(s.pine ??= {})[symbol] = next
      s.hideStudies = false
      find('.ip-show').hidden = true
      changed()
      renderList()
      notify('Added ' + name)
      if (!browser.hidden) search.focus({ preventScroll: true })
    } catch (error) {
      notify(error.message || String(error), true)
    } finally {
      busy = false
    }
  }

  function validate() {
    let error = ''
    const values = new FormData(form)
    if (draft.type === 'custom') {
      draft.pane = values.get('pane') === 'true'
      try {
        compileFormula(values.get('formula'))
      } catch (e) {
        error = e.message
      }
    }
    if (draft.signal && Number(values.get('fast')) >= Number(values.get('slow')))
      error = 'Fast length must be shorter than slow length.'
    if (draft.type === 'avwap' && !Number.isFinite(anchorTime(values.get('anchor'))))
      error = 'Enter a valid anchor date and time.'
    if (
      draft.pane &&
      items.filter((item, i) => i !== selected && settings(item, palette).pane).length >= maxPanes
    )
      error = 'Three lower panes are in use. Remove a pane before adding another.'
    if (
      draft.type === 'volume' &&
      items.some((item, i) => i !== selected && item.type === 'volume')
    )
      error = 'Volume is already on this chart. Select it above the library to edit.'
    status.textContent = error
    status.classList.toggle('ip-error', !!error)
    submit.disabled = !!error
    find('.ip-context span:last-child').textContent = draft.pane ? 'Separate pane' : 'Price chart'
    return !error
  }
  function choose(index, type = 'ema') {
    selected = index
    draft = settings(items[index] ?? { type }, palette)
    if (draft.type === 'avwap' && draft.anchor == null) {
      const time = now?.() ?? s.at
      if (Number.isFinite(time)) draft.anchor = bucket(time, s.tf?.[symbol] ?? s.base ?? 60, symbol)
    }
    if (index < 0 && draft.color && items.some((item) => item.type === type))
      draft.color = ['#d77b32', '#198e8f', '#9261dc', '#d85371'][items.length % 4]
    find('.ip-context span').textContent = index < 0 ? 'New indicator' : 'On chart'
    find('.ip-editor').innerHTML = editor(draft, symbol, s.source)
    find('.ip-fields').scrollTop = 0
    find('.ip-remove').hidden = index < 0
    submit.textContent = index < 0 ? 'Add to chart' : 'Save changes'
    renderList()
    validate()
  }
  function persist(message) {
    ;(s.indicators ??= {})[symbol] = items
    changed()
    choose(selected)
    browse()
    notify(message)
  }
  search.oninput = () => {
    notify('')
    scroll.scrollTop = 0
    renderList()
  }
  search.onkeydown = (e) => {
    if (e.isComposing || !rows.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      list.children[Math.max(0, cursor)].querySelector('.ip-add').click()
      return
    }
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    list.children[cursor]?.classList.remove('ip-current')
    cursor =
      e.key === 'ArrowDown'
        ? (cursor + 1) % rows.length
        : cursor <= 0
          ? rows.length - 1
          : cursor - 1
    if (cursor >= list.childElementCount) appendRows(cursor + 100)
    list.children[cursor].classList.add('ip-current')
    list.children[cursor].scrollIntoView({ block: 'nearest' })
  }
  find('.ip-categories').onclick = (e) => {
    const target = e.target.closest('[data-category]')
    if (!target) return
    category = target.dataset.category
    importId++
    family.value = ''
    const external = category === 'tradingview'
    scroll.hidden = external
    community.hidden = !external
    search.disabled = external
    search.placeholder = external
      ? 'TradingView Popular · Opens in your browser'
      : 'Search by name or abbreviation'
    for (const button of root.querySelectorAll('[data-category]'))
      button.setAttribute('aria-pressed', String(button === target))
    search.value = ''
    search.oninput()
    if (external) find('.ip-open-popular').focus()
    else search.focus()
  }
  list.onclick = (e) => {
    const button = e.target.closest('button')
    if (!button) return
    const row = rows[Number(button.closest('[data-row]').dataset.row)]
    if (button.classList.contains('ip-star')) {
      if (favorites.has(row.key)) favorites.delete(row.key)
      else favorites.add(row.key)
      db.indicatorFavorites = [...favorites]
      changed()
      if (category === 'favorites') {
        renderList()
        search.focus()
      } else button.setAttribute('aria-pressed', String(favorites.has(row.key)))
      return
    }
    const configure = button.classList.contains('ip-edit')
    if (row.record) {
      if (row.active) return editPine(undefined, row.record.id)
      return configure ? editPine(row.record) : addPine(row.record)
    }
    if (row.tab) {
      close()
      return openFlow(row.tab)
    }
    if (row.sessions) return sessionSettings({ s, symbol, modal, changed })
    if (row.restore) {
      restoreResearch(s, symbol, row.restore)
      find('.ip-research').setAttribute('aria-checked', 'true')
      find('.ip-show').hidden = true
      changed()
      renderList()
      notify('Restored ' + row.name)
      return
    }
    const type = row.type ?? items[row.index].type
    if ((type === 'smt' || catalog[type]?.study.paired) && !comparison(symbol))
      return notify(
        type === 'smt'
          ? 'SMT needs a paired MNQ / MES replay.'
          : 'This study needs a paired MNQ / MES replay.',
        true,
      )
    const existing =
      row.index ??
      (type === 'volume' || isDelta(type) || priceAction(type)
        ? items.findIndex((item) => item.type === type)
        : -1)
    if (
      !configure &&
      existing >= 0 &&
      !visibleStudy({ ...items[existing], hidden: false }, s.tf?.[symbol])
    )
      return editIndicator({ s, symbol, index: existing, modal, changed, first: 'visibility' })
    if (!configure && existing >= 0 && (s.hideStudies || items[existing].hidden)) {
      selected = existing
      s.hideStudies = false
      find('.ip-show').hidden = true
      items[selected] = { ...items[selected], hidden: false }
      persist('Showing ' + title(settings(items[selected], palette), symbol))
      return
    }
    choose(existing, type)
    if (existing >= 0 || configure || type === 'custom' || type === 'avwap') return edit()
    if (submit.disabled) return notify(status.textContent, true)
    form.requestSubmit()
  }

  form.oninput = (e) => {
    if (e.target.type === 'color') e.target.nextElementSibling.textContent = e.target.value
    validate()
  }
  form.onclick = (e) => {
    const example = e.target.closest('[data-example]')
    if (!example) return
    const [formula, pane] = examples[example.dataset.example]
    form.elements.namedItem('formula').value = formula
    form.elements.namedItem('pane').value = pane
    validate()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!validate()) return
    for (const [k, v] of new FormData(form)) {
      if (k === 'anchor') draft[k] = anchorTime(v)
      else if (k === 'pane') draft[k] = v === 'true'
      else if (
        Object.hasOwn(periods, k) ||
        Object.hasOwn(deltaFields, k) ||
        k === 'width' ||
        k === 'bands'
      )
        draft[k] = Number(v)
      else draft[k] = v.trim()
    }
    const added = selected < 0
    if (added) {
      selected = items.length
      s.hideStudies = false
      find('.ip-show').hidden = true
    }
    items[selected] = savedSettings(draft, palette, items[selected])
    persist((added ? 'Added ' : 'Saved ') + title(items[selected], symbol))
  }
  find('.ip-remove').onclick = () => {
    const removed = removeIndicator(s, items, selected)
    selected = Math.min(selected, items.length - 1)
    if (category === 'flow' && !isVolume(items[selected]?.type))
      selected = items.findIndex((item) => isVolume(item.type))
    persist('Removed ' + title(settings(removed, palette), symbol))
  }
  find('.ip-done').onclick = () => (form.hidden ? close() : browse())
  find('.ip-show').onclick = (e) => {
    s.hideStudies = false
    e.currentTarget.hidden = true
    renderList()
    changed()
  }
  find('.ip-research').onclick = (e) => {
    setResearch(s, symbol, !researchOn(s, symbol))
    e.currentTarget.setAttribute('aria-checked', String(researchOn(s, symbol)))
    renderList()
    changed()
  }
  choose(items.length ? 0 : -1)
  search.focus()
}
