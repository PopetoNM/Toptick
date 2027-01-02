import { practice } from './practice-feed.js'
import { CandlestickSeries, LineStyle } from 'lightweight-charts'
import { afterBucket, bucket, lower } from './engine.js'
import { DAY, WEEK, MONTH, label } from './intervals.js'
import { formatVolume } from './flow-chart.js'
import { market } from './markets.js'
import { hasReportedFlow, reportedInput, reportedReader } from './reported-delta.js'

const intrabars = {
  0: 'Auto',
  1: '1 second',
  5: '5 seconds',
  15: '15 seconds',
  30: '30 seconds',
  60: '1 minute',
  300: '5 minutes',
  900: '15 minutes',
  3600: '1 hour',
}
const anchors = {
  3600: 'Hourly',
  [DAY]: 'Session',
  [WEEK]: 'Week',
  [MONTH]: 'Month',
  [3 * MONTH]: 'Quarter',
  [12 * MONTH]: 'Year',
}
const defaults = { deltaSource: 0, intrabar: 0, up: 'gain', down: 'loss' }
export const deltaLibrary = {
  delta: { name: 'Volume Delta', pane: true, settings: defaults },
  cvd: {
    name: 'Cumulative Volume Delta (CVD)',
    pane: true,
    settings: { ...defaults, resetPeriod: DAY },
  },
}
export const isDelta = (type) => Object.hasOwn(deltaLibrary, type)
export const deltaFields = {
  deltaSource: ['Volume source', { 0: 'Auto', 1: 'Reported only', 2: 'Estimate' }],
  intrabar: ['Estimate interval', intrabars],
  resetPeriod: ['Reset period', anchors],
}
export function deltaHelp(type, symbol, source) {
  const { kind } = market(symbol)
  const intro =
    type === 'cvd'
      ? 'CVD resets by session at ' +
        (kind === 'future' ? '18:00 ET' : '00:00 UTC') +
        ' by default. '
      : 'Each candle opens at zero. '
  if (symbol === 'BTCUSDT')
    return (
      intro +
      'Binance reports taker buys and sells by minute for the current UTC day. Wicks follow minute totals. Use an interval and reset of 1D or less.'
    )
  if (hasReportedFlow(symbol))
    return (
      intro +
      'Auto uses the selected ' +
      symbol +
      ' trade CSV or estimates from candles. Import trades with buy/sell sides in Order Flow → Trades. Reported only leaves missing data blank. Unknown sides are excluded. Totals cover the file only.'
    )
  return (
    intro +
    'This feed has no trade sides. Delta is estimated from ' +
    (kind === 'fx'
      ? 'imported FX volume (for example bid volume)'
      : market(symbol, source).venue === 'London Strategic Edge'
        ? 'London Strategic Edge volume'
        : practice(source)
          ? 'generated practice volume'
          : 'synthetic Alltra volume') +
    ' and price direction.'
  )
}

// A custom resolution must fit the chart and the underlying replay. When
// switching charts, keep the preference and show the actual resolution in use.
export function deltaStep(tf, requested, base) {
  if (requested >= base && requested <= tf && tf % requested === 0 && requested % base === 0)
    return requested
  return tf < 60 ? 1 : tf < DAY ? 60 : tf === DAY ? 300 : 3600
}

// Aggregated volume delta. The developing intrabar is provisional: a red-to-
// green flip reclassifies its whole volume, including its effect on the wick.
// Only a completed intrabar advances the running total and doji direction.
export function deltaReader(history, symbol, tf, step, resetPeriod, first) {
  const { feed, minutes, hours } = history
  const scale = symbol === 'BTCUSDT' ? 1e8 : 1
  const start = resetPeriod ? bucket(first, resetPeriod, symbol) : first
  const slices = []
  let before = Infinity
  for (const [data, period] of [
    [feed, history.base ?? 1],
    [minutes, 60],
    [hours, 3600],
  ]) {
    if (!data?.length) continue
    if (period <= step) {
      const stop = lower(data, before - period + 1, 6)
      if (stop) slices.unshift({ data, index: 0, stop })
    }
    before = Math.min(before, data[0])
  }
  // Seed a flat first intrabar from prior prices without accumulating volume
  // before the selected reset. Search farther back only across equal closes.
  let previous,
    direction = 0
  for (let i = slices.length - 1; i >= 0; i--) {
    const slice = slices[i],
      { data, stop } = slice
    slice.index = Math.min(stop, lower(data, start, 6))
    if (direction) continue
    let j = slice.index
    while (j > 0) {
      const close = data[(j - 1) * 6 + 4]
      previous ??= close
      const key = bucket(data[(j - 1) * 6], step, symbol)
      j = lower(data, key, 6)
      direction = Math.sign(previous - close) || Math.sign(close - data[j * 6 + 1])
      if (direction) break
    }
  }
  let candle, interval, open, close, volume, period
  function sign() {
    return (
      Math.sign(close - open) || (previous == null ? 0 : Math.sign(close - previous)) || direction
    )
  }
  function read(direction) {
    const value = candle.close + direction * volume
    return {
      time: candle.time,
      open: candle.open,
      high: Math.max(candle.high, value),
      low: Math.min(candle.low, value),
      close: value,
    }
  }
  function push(data, i) {
    const t = data[i],
      key = bucket(t, step, symbol)
    if (key !== interval) {
      if (candle) {
        direction = sign()
        candle = read(direction)
        previous = close
      }
      interval = key
      const time = bucket(t, tf, symbol)
      const next = resetPeriod ? bucket(t, resetPeriod, symbol) : time
      if (candle?.time !== time || next !== period) {
        const carry = resetPeriod && next === period ? candle.close : 0
        candle = { time, open: carry, high: carry, low: carry, close: carry }
        period = next
      }
      open = data[i + 1]
      volume = 0
    }
    close = data[i + 4]
    volume += scale === 1 ? data[i + 5] : Math.round(scale * data[i + 5])
  }
  return (time, now) => {
    const end = Math.min(afterBucket(time, tf, symbol), Math.floor(now) + 1)
    for (const slice of slices) {
      const { data, stop } = slice
      while (slice.index < stop && data[slice.index * 6] < end) push(data, slice.index++ * 6)
    }
    if (candle?.time !== time) return { time }
    const result = read(sign())
    if (scale !== 1) for (const k of ['open', 'high', 'low', 'close']) result[k] /= scale
    return result
  }
}

export function mountDelta(chart, spec, pane, palette, symbol, history, priceFormat) {
  const { up, down, type, resetPeriod } = spec
  const name = type === 'cvd' ? 'CVD' : 'Delta'
  const series = chart.addSeries(
    CandlestickSeries,
    {
      priceFormat,
      priceLineVisible: false,
      lastValueVisible: true,
      upColor: up,
      downColor: down,
      wickUpColor: up,
      wickDownColor: down,
      borderVisible: false,
    },
    pane,
  )
  series.priceScale().applyOptions({ scaleMargins: { top: 0.22, bottom: 0.08 } })
  series.createPriceLine({
    price: 0,
    color: palette.axis + '80',
    lineStyle: LineStyle.Dashed,
    lineWidth: 1,
    axisLabelVisible: false,
  })
  const host = history?.element
  const tag = host?.ownerDocument.createElement('div')
  if (tag) {
    tag.className = 'delta-readout'
    tag.dataset.delta = type
    tag.innerHTML = '<strong></strong><span></span><b></b>'
    host.append(tag)
  }
  // Dragging a divider between studies can leave the price pane unchanged.
  // Observe the study pane itself in the window where it was created.
  let observed
  const observer = tag && new host.ownerDocument.defaultView.ResizeObserver(position)
  function position() {
    if (!tag || tag.hidden) return
    const area = series.getPane().getHTMLElement()
    if (!area) return
    if (observed !== area) {
      observer.disconnect()
      observer.observe(area)
      observed = area
    }
    const box = area.getBoundingClientRect()
    tag.style.top = box.top - host.getBoundingClientRect().top + 3 + 'px'
    tag.classList.toggle('compact', box.height < 54 || box.width < 455)
    tag.classList.toggle('tiny', box.height < 38)
  }
  let lastValue = true,
    read,
    points = [],
    step,
    hoverIndex,
    reported,
    displayed
  function hover(index) {
    hoverIndex = index
    if (!tag) return
    const point = points.at(index ?? -1)
    if (displayed === point) return
    displayed = point
    const [heading, source, values] = tag.children
    heading.textContent = name + (resetPeriod ? ' · ' + label(resetPeriod) : '')
    source.textContent = reported
      ? reported.label + (point?.unknown ? ' · Partial' : '')
      : 'Est. · ' + label(step) + (spec.intrabar && step !== spec.intrabar ? ' (auto)' : '')
    tag.dataset.source = reported?.kind ?? 'estimate'
    if (step) tag.dataset.step = step
    else delete tag.dataset.step
    if (point?.close == null) {
      values.textContent =
        reported?.status ||
        (point?.unknown
          ? 'Unknown trade sides'
          : reported?.kind === 'csv'
            ? 'No signed trades in this bar'
            : reported
              ? 'Outside current UTC day'
              : 'Intrabar data unavailable')
      values.style.color = ''
      delete values.dataset.close
      delete tag.dataset.ohlc
      return
    }
    const data = [point.open, point.high, point.low, point.close]
    values.style.color = point.close >= point.open ? up : down
    const text = data.map(
      (v, i) => 'OHLC'[i] + ' ' + (v < 0 ? '−' : '') + formatVolume(symbol, Math.abs(v)),
    )
    values.textContent = text.join('  ')
    values.dataset.close = text[3]
    tag.dataset.ohlc = data.join(',')
  }
  return {
    write(rows, from, trim, tf, now) {
      if (!rows.length || !history?.feed?.length || !Number.isFinite(now)) {
        points = []
        read = undefined
        series.setData([])
        if (tag) tag.hidden = true
        return
      }
      const next = reportedInput(history, symbol, spec, tf, now)
      if (
        reported?.kind !== next?.kind ||
        reported?.id !== next?.id ||
        reported?.status !== next?.status
      )
        from = 0
      reported = next
      if (!from || !read) {
        displayed = null
        const base = history.base ?? 1
        step = reported ? reported.step : deltaStep(tf, spec.intrabar, base)
        read = reported?.status
          ? (time) => ({ time })
          : reported
            ? reportedReader(symbol, tf, resetPeriod, rows[0].time, base, reported)
            : deltaReader(history, symbol, tf, step, resetPeriod, rows[0].time)
        from = 0
        points = []
      } else if (trim) points.splice(0, trim)
      for (let i = from; i < rows.length; i++) {
        const point = read(rows[i].time, now, reported)
        points[i] = point
        if (from && !trim) series.update(point)
      }
      if (!from || trim) series.setData(points)
      const visible = points.at(-1)?.close != null
      if (lastValue !== visible) series.applyOptions?.({ lastValueVisible: visible })
      lastValue = visible
      if (tag) tag.hidden = false
      hover(hoverIndex)
    },
    hover,
    position,
    remove() {
      observer?.disconnect()
      tag?.remove()
      chart.removeSeries(series)
    },
  }
}
