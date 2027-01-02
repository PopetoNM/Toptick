import { LineSeries, HistogramSeries, LineStyle } from 'lightweight-charts'

import { clock, date, day } from './engine.js'
import { sourceZone } from './markets.js'
import { visibleStudy } from './study-options.js'
import { flowChoices, flowTitles } from './tape-engine.js'

export { flowChoices, flowTitles }

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const priceStudy = (field) => field === 'tradeVwap' || field === 'buyVwap' || field === 'sellVwap'
const lineStudy = (field) => field === 'cvd' || field === 'cumVolume' || priceStudy(field)
const deltaStudy = (field) => field === 'delta' || field === 'deltaPct'
const percentBase = { deltaPct: 'delta', buyPct: 'buy', sellPct: 'sell' }

function priceFormat(field, symbol) {
  if (Object.hasOwn(percentBase, field))
    return { type: 'custom', minMove: 0.01, formatter: (v) => decimal.format(v) + '%' }
  if (priceStudy(field) || (field === 'avgTrade' && symbol !== 'BTCUSDT'))
    return { type: 'custom', minMove: 0.01, formatter: decimal.format }
  return {
    type: 'custom',
    minMove: symbol === 'BTCUSDT' && field !== 'trades' ? 1e-8 : 1,
    formatter: number.format,
  }
}

function studyColor(field, value, palette) {
  if (deltaStudy(field)) return value < 0 ? palette.loss : palette.gain
  if (field === 'buy' || field === 'buyPct' || field === 'buyVwap') return palette.gain
  if (field === 'sell' || field === 'sellPct' || field === 'sellVwap') return palette.loss
  return palette.accent
}

// Only plot on timestamps that already exist in the price series. Imports may
// contain a print while the price feed is closed, or earlier than its window.
export function studyPoints(rows, bars, field, palette, symbol) {
  const points = []
  if (!rows.length || !bars.length || !Object.hasOwn(flowTitles, field)) return points
  // At 1s the session can be much longer than the rolling chart window.
  let start = 0,
    end = bars.length
  while (start < end) {
    const mid = (start + end) >>> 1
    if (bars[mid].time < rows[0].time) start = mid + 1
    else end = mid
  }
  // Futures carry an incremental total. For minute feeds without one,
  // accumulate the full scope before clipping to the chart window.
  const accumulate = field === 'cumVolume' && bars[0].cumVolume == null
  const scale = symbol === 'BTCUSDT' ? 1e8 : 1
  const pct = percentBase[field]
  let i = 0,
    volume = 0
  if (accumulate) {
    for (let n = 0; n < start; n++) volume += Math.round(bars[n].volume * scale)
  }
  for (let n = start; n < bars.length && i < rows.length; n++) {
    const bar = bars[n]
    let value = bar[field]
    if (accumulate) {
      volume += Math.round(bar.volume * scale)
      value = volume / scale
    } else if (pct) value = bar.volume > 0 ? (bar[pct] * 100) / bar.volume : null
    else if (field === 'avgTrade') value = bar.trades > 0 ? bar.volume / bar.trades : null
    if (!Number.isFinite(value)) continue
    while (i < rows.length && rows[i].time < bar.time) i++
    if (rows[i]?.time !== bar.time) continue
    const point = { time: bar.time, value }
    if (!lineStudy(field)) point.color = studyColor(field, value, palette)
    points.push(point)
  }
  return points
}
export function attachFlowStudy(chart, el, api, s, symbol) {
  if (!api.tape) return null
  const tag = document.createElement('span')
  tag.className = 'order-study'
  tag.hidden = true
  el.append(tag)
  let series, field, stored, lastLabel, lastWindow, last, format
  function clear() {
    if (!series) return
    chart.removeSeries(series)
    if (!priceStudy(field)) {
      // Trigger a full pane layout without changing the user's divider positions.
      const main = chart.panes()[0]
      main.setStretchFactor(main.getStretchFactor())
    }
    series = field = stored = undefined
    tag.hidden = true
    tag.textContent = tag.title = ''
    for (const key of ['bars', 'value', 'last', 'source']) delete tag.dataset[key]
    delete el.dataset.tapeStudy
  }
  function position() {
    const holder = series?.getPane().getHTMLElement()
    if (holder) {
      const bounds = holder.getBoundingClientRect()
      // Price overlays share the main pane. Leave its legend and feed stamp clear.
      const top = priceStudy(field) ? Math.max(bounds.top + 4, bounds.bottom - 44) : bounds.top + 4
      tag.style.top = top - el.getBoundingClientRect().top + 'px'
    }
  }
  function update(rows, tf, palette) {
    const name = s.tape?.study
    const style = s.chartStudies?.[symbol]?.flow
    const choices = flowChoices(s, symbol)
    if (
      !Object.hasOwn(choices, name) ||
      s.hideStudies ||
      !rows.length ||
      !visibleStudy(style, tf)
    ) {
      clear()
      return
    }
    if (style) palette = { ...palette, ...style }
    const result = api.tape.series({ s, symbol, now: api.now, feed: api.feed, bar: tf })
    if (field !== name) {
      clear()
      field = name
      const overlay = priceStudy(field)
      const meta = {
        color: studyColor(field, 0, palette),
        priceLineVisible: false,
        lastValueVisible: true,
        priceFormat: priceFormat(field, symbol),
      }
      format = meta.priceFormat.formatter
      series = chart.addSeries(
        lineStudy(field) ? LineSeries : HistogramSeries,
        lineStudy(field)
          ? { ...meta, lineWidth: style?.width ?? 2, crosshairMarkerRadius: 3 }
          : meta,
        overlay ? 0 : chart.panes().length,
      )
      if (!overlay) series.getPane().setStretchFactor(chart.panes()[0].getStretchFactor() * 0.24)
      if (deltaStudy(field) || field === 'cvd')
        series.createPriceLine({
          price: 0,
          color: palette.axis + '66',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
        })
      el.dataset.tapeStudy = field
    }
    const range = [
      tf,
      rows.length,
      rows[0].time,
      rows.at(-1).time,
      palette.loss,
      palette.gain,
      palette.accent,
      style?.width,
    ].join('|')
    if (stored !== result.bars || lastLabel !== result.label || range !== lastWindow) {
      if (lineStudy(field) && range !== lastWindow)
        series.applyOptions({ color: studyColor(field, 0, palette), lineWidth: style?.width ?? 2 })
      const points = studyPoints(rows, result.bars, field, palette, symbol)
      series.setData(points)
      stored = result.bars
      lastLabel = result.label
      lastWindow = range
      last = points.at(-1)
      tag.dataset.bars = String(points.length)
      tag.dataset.value = String(last?.value ?? '')
      tag.dataset.last = String(last?.time ?? '')
      tag.dataset.source = result.tickRule ? 'lse' : result.estimated ? 'estimate' : result.symbol
    }
    tag.hidden = false
    let value = last ? format(last.value) : '—'
    if (last && last.time < rows.at(-1).time) {
      const stamp =
        tf >= 86400
          ? date(day(last.time, symbol) * 86400)
          : clock(last.time).slice(0, tf < 60 ? 8 : 5)
      value = 'Last ' + value + ' · ' + stamp + ' ' + sourceZone(symbol)
    }
    tag.textContent = choices[field] + ' · ' + result.label + '   ' + (result.status || value)
    tag.title = tag.textContent
    position()
  }
  return {
    update,
    position,
    destroy() {
      clear()
      tag.remove()
    },
  }
}
