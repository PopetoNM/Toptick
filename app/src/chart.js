import { navigationArea, viewportPointer } from './chart-navigation.js'
import { drawingLayer } from './drawing-layer.js'
import { mountOrderLevels, levelsFor, isBreakEven } from './order-levels.js'
import { wickAnchors, wickTool } from './wick-anchor.js'
import { levelColors, mountPriceGuide, orderPickPrice } from './price-guide.js'
import { escapeHtml as escape } from './markup.js'
import { chartBreak } from './breaks.js'
import { attachFlowStudy } from './flow-study.js'
import { compositeRange, compositeSources } from './composite.js'
import { newsForDay } from './news.js'
import { createNewsWick } from './news-wick.js'
import { createPineStudies } from './pine-studies.js'
import {
  buildProfile,
  profileRange,
  flowSettings,
  sessionTool,
  isProfile,
  previousRTH,
} from './orderflow.js'
import { createElement, NotebookPen, Ticket } from 'lucide'
import { positionView } from './position-view.js'
import { createLiveProfile, liveRange } from './live-flow.js'
import { formatVolume, liveMarkup } from './flow-chart.js'
import { profileMarkup } from './profile-ui.js'
import { measureSpan, measureLines } from './measure.js'
import { readableColor } from './contrast.js'
import {
  drawingPaint as appearance,
  labelPoint,
  nearestHandle,
  visibleAt,
} from './drawing-style.js'
import {
  createChart,
  BarSeries,
  AreaSeries,
  CandlestickSeries,
  LineSeries,
  LineStyle,
  CrosshairMode,
} from 'lightweight-charts'
import { isPosition, pricePlan, startPlan, dragEntry, resizePlan, lineTool } from './geometry.js'
import { describeRange, projectRange, zoomPriceRange, visiblePriceOverlap } from './chart-range.js'
import { cursorLabel, tickLabel, matchTime, displayTime } from './chart-time.js'
import { paletteFor, defaultLevels } from './preferences.js'
import { mountStudyLegend } from './study-legend.js'
import { researchIds, sessionRanges, visibleStudy, visibleProfiles } from './study-options.js'
import { comparison } from './structure.js'
import { structureMarkup } from './structure-overlay.js'
import { createIndicators } from './indicators.js'
import {
  clock,
  bucket,
  afterBucket,
  shiftBucket as shift,
  bucketDistance,
  lower,
  series,
  day as tradingDay,
} from './engine.js'
import { formatPrice, hasSeconds, isExtra, providerCredit, market, snapPrice } from './markets.js'

const DAY = 86400,
  WEEK = 604800,
  MONTH = 2592000
export const frames = [
  1, 5, 10, 15, 30, 45, 60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800, 2592000,
]
import { label } from './intervals.js'
export { label }
const sessionDate = (t, symbol) => new Date(tradingDay(t, symbol) * DAY * 1000)
function countdown(seconds) {
  const t = Math.max(0, seconds)
  if (t >= DAY) return Math.floor(t / DAY) + 'd ' + clock(t).slice(0, 5)
  return clock(t).slice(t >= 3600 ? 0 : 3)
}

// Return the first modified index. Compact occasionally instead of copying all
// displayed bars or calling setData on every replay step.
export function stream(feed, minutes, capacity = 1500, hours = null, symbol) {
  let end = 0,
    tf = 0,
    rows = []
  return (t, step) => {
    const next = lower(feed, Math.floor(t) + 1, 6)
    const reset = !end || tf !== step || next < end || next - end > 100000
    if (!reset && next === end) return { rows, from: rows.length }
    const start = reset ? 0 : end
    const input = feed.subarray(start * 6, next * 6)
    const added = series(input, t, step, capacity + 1, symbol)
    end = next
    tf = step
    if (added.length > capacity) {
      rows = added.slice(-capacity)
      return { rows, from: 0 }
    }
    if (reset) {
      // The context ends before the second feed starts. Exclude any minute crossing
      // that boundary and merge the two partial candles if they share a bucket.
      const context = step % 3600 === 0 && hours?.length ? hours : minutes
      rows =
        context?.length && step >= 60 && next
          ? series(context, feed[0] - 60, step, capacity - added.length + 1, symbol)
          : []
    }
    let from = reset ? 0 : rows.length
    const a = rows.at(-1),
      b = added[0]
    if (a && b?.time === a.time) {
      if (from) from--
      rows.pop()
      added[0] = {
        ...b,
        open: a.open,
        high: Math.max(a.high, b.high),
        low: Math.min(a.low, b.low),
        volume: a.volume + b.volume,
      }
    }
    rows.push(...added)
    if (rows.length >= capacity * 2 || (reset && rows.length > capacity)) {
      rows = rows.slice(-capacity)
      from = 0
    }
    return { rows, from }
  }
}

const svg = (tag, attrs, content = '') =>
  '<' +
  tag +
  ' ' +
  Object.entries(attrs)
    .map(([k, v]) => k + '="' + escape(v) + '"')
    .join(' ') +
  '>' +
  content +
  '</' +
  tag +
  '>'
function svgKit(svg, join = (...parts) => parts.join(''), literal = escape) {
  const stroke = (x1, y1, x2, y2, color, width = 1, dash = '') =>
    svg('line', {
      x1,
      y1,
      x2,
      y2,
      stroke: color,
      'stroke-width': width,
      'stroke-dasharray': dash || 'none',
    })
  const box = (x, y, u, v, fill, color = 'none', weight = 1.2) =>
    svg('rect', {
      x: Math.min(x, u),
      y: Math.min(y, v),
      width: Math.abs(u - x),
      height: Math.abs(v - y),
      fill,
      stroke: color,
      'stroke-width': weight,
    })
  const text = (x, y, value, fill, size = 11, anchor = 'start') =>
    svg('text', { x, y, fill, 'font-size': size, 'text-anchor': anchor }, literal(value))

  return {
    svg,
    stroke,
    box,
    text,
    join,
    literal,
    translate: (x, y) => 'translate(' + x + ' ' + y + ')',
  }
}
const markupKit = svgKit(svg)
const { stroke, box, text } = markupKit

// Both shoulders of a pivot must have closed. Ignore pairs already traded through.
function equalSwings(rows, end, side, tick, { lookback = 120, ticks = 1 } = {}) {
  const sign = side === 'high' ? 1 : -1
  let extreme = -Infinity,
    recent
  for (let i = end - 1; i >= Math.max(1, end - lookback); i--) {
    const v = rows[i][side],
      p = sign * Math.round(v / tick)
    if (p + ticks < extreme) continue
    extreme = Math.max(extreme, p)
    if (
      i === end - 1 ||
      sign * v <= sign * rows[i - 1][side] ||
      sign * v < sign * rows[i + 1][side]
    )
      continue
    if (recent && recent.i - i >= 2 && Math.abs(recent.p - p) <= ticks)
      return { i, v, to: recent.i }
    recent = { i, p }
  }
}

// A bracket can collapse to one candle. Keep its entry and resize handles
// reachable, even when the only space for both actions is above or below it.
export function planActionLayout({ left, right, y, top, bottom }, width, height) {
  const pad = 5,
    header = height > 180 ? 54 : pad,
    gap = Math.max(16, 110 - (right - left) / 2)
  const clamp = (n, max, min = pad) => Math.round(Math.max(min, Math.min(n, max - pad)))
  let fallback
  for (const stacked of [false, true]) {
    const w = stacked ? 122 : 234,
      h = stacked ? 66 : 36
    if (width < w + 2 * pad || height < h + 2 * pad) continue
    const after = right + gap,
      before = left - w - gap,
      room = width - after - w
    // Leave space for the drawing's price flags when possible.
    if (room >= 82 || before >= pad)
      return {
        left: clamp(room >= 82 ? after : before, width - w),
        top: clamp(y - h / 2, height - h, header),
        stacked,
      }
    const above = Math.min(top - 42, y - 77) - h,
      below = Math.max(bottom + 42, y + 77),
      centered = clamp((left + right - w) / 2, width - w)
    if (below + h <= height - pad || above >= header)
      return { left: centered, top: Math.round(below + h <= height - pad ? below : above), stacked }
    if (room >= pad)
      return { left: Math.round(after), top: clamp(y - h / 2, height - h, header), stacked }
    fallback ??= {
      left: centered,
      top: y < (height + header) / 2 ? height - h - pad : header,
      stacked,
    }
  }
  return fallback
}

function validPosition(d) {
  return (
    isPosition(d?.type) &&
    [d.a?.t, d.a?.v, d.b?.t, d.b?.v, d.reward ?? 0].every(Number.isFinite) &&
    d.a.v > 0
  )
}

// Recheck the live selection for keyboard and pointer activation as well as paint.
export function selectedPosition(api, symbol, tf, { first, pos, yAt, width, height }) {
  const s = api.state(),
    index = api.selected(),
    d = s.drawings[index]
  if (
    !validPosition(d) ||
    d.symbol !== symbol ||
    api.tool() !== 'cursor' ||
    !(api.isFocused?.() ?? s.active === symbol) ||
    !api.ownsPlan(d, api.detached) ||
    api.preview?.(index) ||
    s.hide ||
    tf !== s.tf[symbol] ||
    !visibleAt(d, tf) ||
    first == null ||
    Math.max(d.a.t, d.b.t) < first ||
    !width ||
    !height
  )
    return
  const prices = pricePlan(d)
  if (![prices.stop, prices.target].every((v) => Number.isFinite(v) && v > 0)) return
  const [x, y] = pos(d.a),
    [u] = pos(d.b),
    stop = yAt(prices.stop),
    target = yAt(prices.target)
  if (![x, y, u, stop, target].every(Number.isFinite)) return
  const left = Math.max(0, Math.min(x, u)),
    right = Math.min(width, Math.max(x, u)),
    top = Math.min(stop, target),
    bottom = Math.max(stop, target)
  if (left > right || bottom < 0 || top > height) return
  return { drawing: d, prices, left, right, y, top, bottom }
}

// Native calendar pins and the optional study have independent visibility.
// The automatic setting follows the pins and projects just the latest release.
export function createNewsMarkers(symbol) {
  const colors = { high: '#ee4052', medium: '#f68222', low: '#d69a02', holiday: '#87909e' }
  const automatic = createNewsWick(symbol, {
    color: colors.high,
    trigger: colors.medium,
    band: colors.low,
    width: 1,
    latestOnly: true,
  })
  return (s, view, study) => {
    const { times: ts, range: visible, tf, through, xAt, width, height, palette } = view
    if (!visible || s.hideStudies) return ''
    let markup = study?.markup(s, view) ?? ''
    if (isExtra(symbol) || tf > 3600 || s.newsMarkers === false) return markup
    // A hidden or interval-filtered study still owns this setting.
    const items = s.indicators?.[symbol]
    if (
      !study &&
      s.dataWicks === true &&
      !(Array.isArray(items) && items.some((item) => item?.type === 'newsWick'))
    )
      markup = automatic.markup(s, view)
    const first = ts[Math.max(0, Math.floor(visible.from))]
    const last = ts[Math.min(ts.length - 1, Math.ceil(visible.to))]
    if (first == null || last == null) return markup
    for (let d = Math.floor(first / DAY); d <= Math.floor(last / DAY); d++) {
      const markers = new Map()
      for (const row of newsForDay(s, d)) {
        if (row.time > through) break
        const at = bucket(row.time, tf, symbol)
        const i = lower(ts, at)
        if (ts[i] !== at) continue
        const pos = Math.round(xAt(i))
        if (pos < 0 || pos > width) continue
        const key = Math.floor(pos / 13)
        const item = markers.get(key) ?? { x: pos, color: colors[row.impact], labels: [] }
        if (row.impact === 'high') item.color = colors.high
        item.labels.push(clock(row.time).slice(0, 5) + ' ' + row.title)
        markers.set(key, item)
      }
      for (const { x, color, labels } of markers.values()) {
        markup += svg(
          'g',
          { class: 'news-pin', transform: 'translate(' + x + ' ' + (height - 13) + ')' },
          svg('title', {}, escape(labels.join(' · '))) +
            svg('circle', { r: 6, fill: palette.bg, stroke: color, 'stroke-width': 1.4 }) +
            svg('path', { d: 'M1 -4 L-3 1 H0 L-1 4 L3 -1 H0Z', fill: color }),
        )
      }
    }
    return markup
  }
}

export function mount(root, symbol, api) {
  const document = root.ownerDocument
  const source = api.state().source
  const instrumentInfo = market(symbol, source)
  const extra = isExtra(symbol)
  const price = (value) => formatPrice(symbol, value)
  const snap = (value) => snapPrice(symbol, value)
  const quantity = (qty) =>
    extra ? formatVolume(symbol, qty * instrumentInfo.size) + ' ' + symbol.slice(0, 3) : String(qty)
  const el = document.createElement('div')
  el.className = 'chart'
  el.dataset.symbol = symbol
  if (source) el.dataset.source = source
  const mark = extra
    ? '<text x="10" y="14" font-size="12" font-weight="700" fill="white" text-anchor="middle">' +
      (instrumentInfo.kind === 'crypto' ? '₿' : '⇄') +
      '</text>'
    : symbol === 'MNQ' || symbol === 'NQ'
      ? '<path d="M5.5 14V6L14.5 14V6" fill="none" stroke="white" stroke-width="2.25"/>'
      : '<path d="M14 7C13 4.5 6 4.5 6 7.5S14 9 14 12.5S7 15.5 6 13" fill="none" stroke="white" stroke-width="2.15"/>'
  el.innerHTML =
    '<div class="plot"></div><svg class="drawing" width="100%" height="100%"></svg>' +
    '<div class="legend"><div class="instrument"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="currentColor"/>' +
    mark +
    '</svg><b>' +
    escape(instrumentInfo.description) +
    '</b><span>·</span>' +
    escape(instrumentInfo.label) +
    '<span>·</span><strong></strong><span class="exchange">· ' +
    escape(instrumentInfo.venue) +
    '</span></div>' +
    '<div class="quote"></div><div class="studies"></div></div>' +
    '<div class="stamp"></div><div class="price-badge" hidden></div>'
  root.appendChild(el)
  const [plot, overlay, legend, stamp, badge] = el.children
  if (providerCredit(source)) {
    // Keep the credit in studio captures, narrow panes and journal reviews,
    // even when the instrument title is hidden.
    stamp.style.display = 'block'
    stamp.style.maxWidth = 'calc(100% - 24px)'
    stamp.textContent = providerCredit(source)
  }
  const [instrument, quoteRow, studies] = legend.children
  if (api.readOnly) {
    legend.inert = true
    el.classList.add('readonly')
    if (api.editDrawings) el.classList.add('editable-drawings')
  }
  const labels = document.createElement('div')
  labels.className = 'drawing-prices'
  el.append(labels)
  // Keep the actions outside the SVG. Redrawing a candle must not
  // discard a focused button or swallow its click between down and up.
  let actions, journalButton, orderButton, displayedPlan, pressedPlan
  const buttonKeys = (e) => {
    // Keep native activation, but let chart shortcuts such as J reach the window.
    if (e.key === ' ' || e.key === 'Enter') e.stopPropagation()
  }
  if (api.openJournal && (!api.readOnly || api.editDrawings)) {
    actions = document.createElement('div')
    actions.className = 'plan-actions'
    actions.setAttribute('role', 'group')
    actions.setAttribute('aria-label', 'Position drawing actions')
    actions.onkeydown = buttonKeys
    actions.onpointerdown = () => {
      pressedPlan = displayedPlan
    }
    function button(name, icon, label) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = name
      b.append(createElement(icon, { width: 15, height: 15, 'aria-hidden': true }), label)
      b.onclick = (e) => {
        const plan = activePlan()
        if (
          b.hidden ||
          actions.hidden ||
          !plan ||
          plan.drawing !== displayedPlan ||
          (e.detail && pressedPlan !== displayedPlan)
        )
          return
        if (b === journalButton) api.openJournal(plan.drawing)
        else if (canOrder(api.state().account))
          api.ticket(symbol, { ...plan.prices, drawing: plan.drawing })
      }
      actions.append(b)
      return b
    }
    journalButton = button('plan-journal', NotebookPen, 'Open journal')
    journalButton.setAttribute('aria-keyshortcuts', 'J')
    orderButton = button('plan-order', Ticket, 'Place order')
    hideActions()
    el.append(actions)
  }
  function hideActions() {
    if (!actions || actions.hidden) return
    displayedPlan = pressedPlan = null
    actions.hidden = journalButton.hidden = orderButton.hidden = true
  }
  const canOrder = (a) => api.ticket && !a.open && !a.pending && a.status === 'In progress'
  const gesture = () => pointer || draft || drag || ruler || tradeDrag || api.orderPick?.()
  function activePlan() {
    if (disposed || !actions || gesture()) return
    return selectedPosition(api, symbol, tf, { first: ts[0], pos, yAt, width, height })
  }
  function positionActions(plan) {
    if (!actions) return
    const layout = plan && planActionLayout(plan, width, height)
    if (!layout) return hideActions()
    displayedPlan = plan.drawing
    actions.classList.toggle('stacked', layout.stacked)
    actions.style.left = layout.left + 'px'
    actions.style.top = layout.top + 'px'
    orderButton.disabled = !canOrder(api.state().account)
    orderButton.title = orderButton.disabled
      ? 'Requires an active replay with no open position or pending order'
      : 'Review a simulated order with this entry, stop and target'
    actions.hidden = journalButton.hidden = orderButton.hidden = false
  }
  function journalShortcut() {
    if (disposed || !actions || gesture() || api.tool() !== 'cursor') return
    const d = api.state().drawings[api.selected()]
    if (!isPosition(d?.type)) api.openJournal(null)
    else if (activePlan()?.drawing === d) api.openJournal(d)
  }
  const guide = mountPriceGuide(el, symbol)
  let aiming, tradeDrag, marginCursor
  const pickKey = () => {
    const pick = api.orderPick?.()
    if (pick?.symbol === symbol)
      return pick.id === 'Price' ? 'entry' : pick.id === 'SL' ? 'stop' : 'target'
  }
  const quick = document.createElement('div')
  quick.className = 'chart-trade'
  quick.innerHTML =
    '<button data-side="-1" title="Preview a market sell">Sell</button><span title="Last replay price"></span><button data-side="1" title="Preview a market buy">Buy</button>'
  studies.before(quick)
  quick.onclick = (e) => {
    const button = e.target.closest('button')
    if (button) api.ticket(symbol, { side: +button.dataset.side })
  }
  quick.onkeydown = buttonKeys
  const feed = api.feed(symbol)
  const minutes = api.state().base === 1 ? api.context?.(symbol) : null
  const hours = api.longContext?.(symbol)
  const newsMarkers = createNewsMarkers(symbol)
  const anchors = wickAnchors(symbol, feed, minutes, hours)
  const mainBars = stream(feed, minutes, api.reviewCapacity || 2400, hours, symbol)
  const sessionBars = stream(feed, minutes, 3, null, symbol)
  const largerBars = stream(feed, minutes, 3, null, symbol)
  const prefs = api.state(),
    palette = paletteFor(prefs)
  const ink = (tone) => readableColor(tone, palette.bg)
  const lineInk = (tone) => readableColor(tone, palette.bg, 3)
  function applySurface(next) {
    palette.axis = ink(palette.axis)
    palette.ink = ink(palette.ink)
    el.classList.toggle('dark', !!next.dark)
    el.style.setProperty('--readout', palette.ink)
    el.style.setProperty('--study-bg', palette.bg + 'eb')
    el.style.setProperty('--paper', palette.bg)
    el.style.setProperty('--muted-axis', palette.axis)
  }
  applySurface(prefs)
  function cursorStyle(style) {
    el.style.setProperty('--cursor-color', palette.cross)
    el.style.setProperty(
      '--cursor-style',
      style === LineStyle.Solid ? 'solid' : style === LineStyle.Dotted ? 'dotted' : 'dashed',
    )
  }
  cursorStyle(prefs.crossStyle)
  let list = [],
    ts = [],
    tf = 0,
    style,
    main,
    lines = [],
    cachedLines = ''
  let draft = null,
    drag = null,
    pointer = null,
    ruler = null,
    hover = null,
    picked = null
  let frame = 0,
    fallback = 0,
    disposed = false
  let width = 0,
    height = 0,
    lastQuote,
    quoteColor,
    lineColor
  const localTime = (t) => displayTime(t, prefs.zone, tf, symbol)
  const timeFormatter = (t) => cursorLabel(localTime(t), tf, symbol)
  const chart = createChart(plot, {
    autoSize: !api.detached,
    layout: {
      background: { color: palette.bg },
      textColor: palette.axis,
      fontFamily: 'Inter, sans-serif',
      fontSize: prefs.fontSize || 12,
      attributionLogo: false,
    },
    grid: {
      vertLines: { visible: !!prefs.gridV, color: palette.grid },
      horzLines: { visible: !!prefs.gridH, color: palette.grid },
    },
    rightPriceScale: {
      borderVisible: false,
      entireTextOnly: true,
      minimumWidth: instrumentInfo.kind === 'crypto' ? 86 : 76,
      scaleMargins: { top: (prefs.topMargin ?? 10) / 100, bottom: (prefs.bottomMargin ?? 8) / 100 },
    },
    timeScale: {
      borderVisible: false,
      lockVisibleTimeRangeOnResize: !!(api.detached && api.windowsLinked?.()),
      timeVisible: true,
      secondsVisible: true,
      barSpacing: symbol === 'MES' ? 11 : 9,
      rightOffset: prefs.rightBars ?? 10,
      minBarSpacing: api.reviewFills ? 0.001 : 0.3,
      tickMarkFormatter: (t, k) => tickLabel(localTime(t), k, tf, symbol),
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        color: palette.cross,
        style: prefs.crossStyle ?? LineStyle.Dashed,
        labelBackgroundColor: '#343843',
      },
      horzLine: {
        color: palette.cross,
        style: prefs.crossStyle ?? LineStyle.Dashed,
        labelBackgroundColor: '#343843',
      },
    },
    localization: {
      timeFormatter,
    },
  })
  const scale = chart.timeScale()
  // Leave room for the developing candle without pushing the tape off a
  // narrow comparison pane. Preserve manual zoom and pan on a resize.
  const defaultSpacing = symbol === 'MES' ? 11 : 9
  let autoSpacing = defaultSpacing
  function fitTape(reset = false) {
    const w = chart.paneSize().width
    if (!w) return
    if (api.reviewFills) {
      if (!reset || !ts.length) return
      const start = api.state().account.trades[0].start
      const n = Math.max(1, ts.length - lower(ts, bucket(start, tf, symbol)))
      // Frame both executions with lead-in and room for both fill flags.
      const span = Math.max(30, Math.ceil(w / 16), Math.ceil(n * 1.52))
      const to = ts.length - 1 + span * 0.17
      scale.setVisibleLogicalRange({ from: to - span, to })
      return
    }
    const spacing = api.detached
      ? Math.max(7, Math.min(16, Math.round(w / 120)))
      : Math.max(4, Math.min(defaultSpacing, Math.floor(w / 40)))
    const offset = Math.min(prefs.rightBars ?? 10, Math.max(1, Math.floor((w * 0.42) / spacing)))
    const following = scale.scrollPosition() >= 0
    if (
      reset ||
      (spacing !== autoSpacing &&
        following &&
        Math.abs(scale.options().barSpacing - autoSpacing) < 0.01)
    ) {
      autoSpacing = spacing
      scale.applyOptions({ barSpacing: spacing, rightOffset: offset })
      scale.scrollToPosition(offset, false)
    }
  }
  function setStyle(next) {
    if (main) chart.removeSeries(main)
    style = next
    lines = []
    cachedLines = ''
    lineColor = null
    const common = {
      lastValueVisible: false,
      priceLineStyle: prefs.lastStyle >= 0 ? prefs.lastStyle : LineStyle.Dotted,
      priceLineVisible: prefs.lastStyle !== -1,
      priceFormat: {
        type: 'custom',
        formatter: price,
        minMove: instrumentInfo.tick,
      },
    }
    // A legacy replay may have switched from minutes to seconds after
    // entry. Keep the saved fill visible even if it is outside that print.
    if (api.entryOnly || api.reviewPlan)
      common.autoscaleInfoProvider = (original) => {
        const info = original()
        const price = api.state().account.trades[0].entry
        const plan = api.reviewPlan?.()
        const levels = plan && validPosition(plan) ? pricePlan(plan) : null
        if (!info?.priceRange || !Number.isFinite(price)) return info
        return {
          ...info,
          priceRange: {
            minValue: Math.min(
              price,
              levels?.stop ?? price,
              levels?.target ?? price,
              info.priceRange.minValue,
            ),
            maxValue: Math.max(
              price,
              levels?.stop ?? price,
              levels?.target ?? price,
              info.priceRange.maxValue,
            ),
          },
        }
      }
    const colors = { upColor: palette.up, downColor: palette.down }
    if (style === 'area')
      main = chart.addSeries(AreaSeries, {
        ...common,
        lineColor: palette.accent,
        lineWidth: 2,
        topColor: palette.accent + '55',
        bottomColor: palette.accent + '05',
      })
    else if (style === 'line')
      main = chart.addSeries(LineSeries, { ...common, color: palette.accent, lineWidth: 2 })
    else if (style === 'bars')
      main = chart.addSeries(BarSeries, { ...common, ...colors, thinBars: false })
    else
      main = chart.addSeries(CandlestickSeries, {
        ...common,
        ...colors,
        wickUpColor: palette.wickUp,
        wickDownColor: palette.wickDown,
        upColor: style === 'hollow' ? palette.bg : palette.up,
        borderVisible: style === 'hollow' || (prefs.borders ?? !prefs.dark),
        wickVisible: prefs.showWicks !== false,
        borderUpColor: palette.borderUp,
        borderDownColor: palette.borderDown,
      })
  }
  // Apply visual changes without recreating the series or losing the
  // user's horizontal zoom, oscillator panes or manually adjusted price axis.
  function previewAppearance(next) {
    if (disposed) return
    Object.assign(palette, paletteFor(next))
    applySurface(next)
    cursorStyle(next.crossStyle)
    const cursor = { color: palette.cross, style: next.crossStyle ?? LineStyle.Dashed }
    chart.applyOptions({
      layout: {
        background: { color: palette.bg },
        textColor: palette.axis,
        fontSize: next.fontSize || 12,
      },
      rightPriceScale: {
        scaleMargins: { top: (next.topMargin ?? 10) / 100, bottom: (next.bottomMargin ?? 8) / 100 },
      },
      grid: {
        vertLines: { visible: !!next.gridV, color: palette.grid },
        horzLines: { visible: !!next.gridH, color: palette.grid },
      },
      crosshair: { vertLine: cursor, horzLine: cursor },
    })
    const options = {
      priceLineVisible: next.lastStyle !== -1,
      priceLineStyle: next.lastStyle >= 0 ? next.lastStyle : LineStyle.Dotted,
    }
    if (style === 'line') options.color = palette.accent
    else if (style === 'area')
      Object.assign(options, {
        lineColor: palette.accent,
        topColor: palette.accent + '55',
        bottomColor: palette.accent + '05',
      })
    else
      Object.assign(options, {
        upColor: style === 'hollow' ? palette.bg : palette.up,
        downColor: palette.down,
        wickUpColor: palette.wickUp,
        wickDownColor: palette.wickDown,
        borderUpColor: palette.borderUp,
        borderDownColor: palette.borderDown,
        borderVisible: style === 'hollow' || (next.borders ?? !next.dark),
        wickVisible: next.showWicks !== false,
      })
    if (list.length) options.priceLineColor = tint(list.at(-1))
    main.applyOptions(options)
    quoteRow.hidden = next.showLegend === false
    instrument.hidden = next.titleVisible === false
    if (list.length) {
      paintBadge(list.at(-1))
      showQuote()
    }
    refresh()
  }
  setStyle(api.state().candleStyle || 'candles')
  let peerBars
  const indicators = createIndicators(chart, symbol, prefs, {
    element: el,
    base: prefs.base,
    tape: api.tape,
    tapeSource: () => prefs.tape?.source,
    feed,
    minutes,
    hours,
    now: api.now,
    paired(step) {
      const peer = comparison(symbol)
      if (!peer || !api.feed(peer)?.length) return []
      peerBars ??= stream(
        api.feed(peer),
        prefs.base === 1 ? api.context?.(peer) : null,
        api.reviewCapacity || 2400,
        api.longContext?.(peer),
        peer,
      )
      return peerBars(api.now(), step).rows
    },
  })
  const tapeStudy = attachFlowStudy(chart, el, api, prefs, symbol)
  const pine = createPineStudies(chart, legend, symbol, prefs, api.openPine)
  quoteRow.hidden = prefs.showLegend === false
  instrument.hidden = prefs.titleVisible === false
  const {
    reflect,
    update: updateLegend,
    position: positionLegend,
    destroy: destroyLegend,
  } = mountStudyLegend(studies, symbol, api, pine, indicators)
  function tint(b) {
    const up = b.close >= b.open
    const body = up ? palette.up : palette.down
    const border = up ? palette.borderUp : palette.borderDown
    return lineInk(body.toLowerCase() === palette.bg.toLowerCase() ? border : body)
  }
  function paintBadge(b) {
    const color = tint(b)
    badge.style.backgroundColor = color
    badge.style.color = labelInk(color)
  }
  function quote(b) {
    const nextColor = ink(tint(b))
    if (lastQuote === b && quoteColor === nextColor) return
    lastQuote = b
    quoteRow.dataset.time = b.time
    quoteColor = nextColor
    quoteRow.style.setProperty('--quote', quoteColor)
    const delta = b.close - b.open
    const signed = delta > 0 ? '+' : ''
    const volumeLabel = instrumentInfo.kind === 'fx' ? instrumentInfo.volume : 'Vol'
    const volumeUnit = instrumentInfo.kind === 'crypto' ? ' ' + instrumentInfo.volume : ''
    quoteRow.innerHTML =
      ['open', 'high', 'low', 'close']
        .map((k) => '<span>' + k[0].toUpperCase() + ' <b>' + price(b[k]) + '</b></span>')
        .join('') +
      '<span class="change"><b>' +
      signed +
      price(delta) +
      ' (' +
      signed +
      ((delta / b.open) * 100).toFixed(2) +
      '%)</b></span>' +
      (extra
        ? '<span>' +
          escape(volumeLabel) +
          ' <b>' +
          formatVolume(symbol, b.volume) +
          escape(volumeUnit) +
          '</b></span>'
        : '')
  }
  function showQuote() {
    const index = hover == null ? -1 : lower(ts, hover)
    const b = list[index]
    const match = b && b.time === hover
    quote(match ? b : list.at(-1))
    pine.hover(match ? hover : null)
    indicators.hover(match ? index : null)
  }
  // Only actual pointer input can drive the other pane. Lightweight Charts
  // also emits synthetic movement during data/scale changes.
  function sync(t, scroll = true) {
    const i = matchTime(ts, t, tf, symbol),
      b = list[i]
    hover = b?.time
    if (b) {
      const px = scale.logicalToCoordinate(i)
      if ((px < 0 || px > width) && scroll && prefs.linkRange !== false) {
        const range = scale.getVisibleLogicalRange()
        if (range) scale.scrollToPosition(i - ts.length + 1 + (range.to - range.from) / 2, false)
      }
      chart.setCrosshairPosition(b.close, b.time, main)
    } else chart.clearCrosshairPosition()
    if (list.length) showQuote()
  }
  function hoverAt(e) {
    if (!list.length || disposed) return
    const { x, y, i } = pointerLocation(e)
    if (marginCursor) {
      marginCursor = null
      if (!tradeDrag) guide()
    }
    api.flowHover?.(symbol, y >= 0 && y < height ? main.coordinateToPrice(y) : null)
    const column = x >= 0 && x < width && y >= 0 ? list[i] : null
    const b = y < height ? column : null
    hover = column?.time
    showQuote()
    if (
      tradeDrag ||
      e.target.closest('.trade-levels,.plan-actions') ||
      pickKey() ||
      isPosition(api.tool()) ||
      isPosition(draft?.type)
    ) {
      chart.clearCrosshairPosition()
    } else if (!e.target.closest('.plot')) {
      if (b) chart.setCrosshairPosition(main.coordinateToPrice(y), b.time, main)
      else {
        chart.clearCrosshairPosition()
        if (x >= 0 && x < width && y >= 0 && y < height && e.target.closest('.drawing')) {
          marginCursor = e
          blankCrosshair(e)
        }
      }
    }
    api.sync(symbol, b?.time)
  }
  // The time link may span different contracts. Only restore prices for
  // this pane's own interval changes, never from a sibling's time link.
  const priceAxis = chart.priceScale('right')
  // The interval lock normally preserves time only. Let the chart's native
  // scale follow visible candles or respect a manual price-axis adjustment.
  const lockPrice = () => api.state().zoomBothAxes === true && api.keepIntervalRange?.()
  let anchoredPrice = false
  function fitPrice() {
    anchoredPrice = false
    priceAxis.setAutoScale(true)
    refresh()
  }
  function holdPrice(price) {
    if (!price || !lockPrice()) return
    priceAxis.setVisibleRange(price)
    anchoredPrice = true
    refresh()
  }
  function rangeInfo(withPrice = false) {
    const info = describeRange(ts, tf, symbol, scale.getVisibleLogicalRange())
    if (info && withPrice && lockPrice()) {
      info.price = priceAxis.getVisibleRange()
      info.symbol = symbol
    }
    return info
  }
  function follow(info, acrossIntervals = false) {
    if (disposed || controlling || !chart.paneSize().width) return
    const next = projectRange(ts, tf, symbol, info, acrossIntervals)
    if (!next) return
    if (info.symbol === symbol && info.price) holdPrice(info.price)
    // A previous wheel gesture must never relay a received update back.
    wheelUntil = 0
    const prev = scale.getVisibleLogicalRange()
    if (prev && Math.abs(prev.to - next.to) < 0.01 && Math.abs(prev.from - next.from) < 0.01) return
    noteScroll()
    scale.setVisibleLogicalRange(next)
    refresh()
  }
  let controlling = false,
    wheelUntil = 0,
    lastScroll = -Infinity,
    burstUntil = 0
  // A single wheel notch still gets a normal, fully editable SVG paint.
  // Linked panes see the same burst through follow(), without sending it back.
  function noteScroll() {
    const now = performance.now()
    if (now - lastScroll < 120) burstUntil = now + 120
    lastScroll = now
  }
  const owner = el.ownerDocument.defaultView
  const navigation = viewportPointer(owner, refresh, release)
  el.addEventListener(
    'pointerdown',
    (e) => {
      controlling = true
      if (e.button !== 0 || !width || !plot.contains(e.target)) return
      const bounds = plot.getBoundingClientRect()
      const area = navigationArea(
        e.clientX - bounds.left,
        e.clientY - bounds.top,
        width,
        height,
        bounds.height,
        scale.height(),
      )
      if (area === 'plot' && (api.tool() !== 'cursor' || e.shiftKey || pickKey())) return
      navigation.start(e, area)
    },
    true,
  )
  function release(e) {
    if (!controlling || !navigation.accepts(e)) return
    navigation.stop()
    controlling = false
    // The final drag can be laid out after pointerup, especially in WebKit.
    wheelUntil = performance.now() + 100
  }
  owner.addEventListener('pointerup', release, true)
  owner.addEventListener('pointercancel', release, true)
  owner.addEventListener('blur', release)
  el.addEventListener(
    'wheel',
    () => {
      wheelUntil = performance.now() + 240
    },
    { capture: true, passive: true },
  )
  scale.subscribeVisibleLogicalRangeChange(() => {
    if (controlling || performance.now() < wheelUntil) api.range(symbol, rangeInfo())
  })
  function orderLines(account, preview) {
    const p = account.open || account.pending
    const { entry, stop, target } =
      (tradeDrag?.partialIndex == null && tradeDrag?.values) || (p ? levelsFor(p) : preview || {})
    const be = isBreakEven(account.open, stop, list.at(-1)?.close)
    const queued = !!account.pending
    const config =
      (p || preview)?.symbol === symbol
        ? [
            [
              be && entry === stop ? null : entry,
              p?.dir < 0 ? levelColors.stop : levelColors.entry,
            ],
            [stop, be ? levelColors.be : levelColors.stop],
            [target, levelColors.target],
            ...(account.open?.exitTargets ?? []).map(({ price }, i) => [
              tradeDrag?.partialIndex === i ? tradeDrag.values.target : price,
              levelColors.target,
            ]),
          ].filter(([value]) => Number.isFinite(value) && value > 0)
        : []
    const key = JSON.stringify([config, queued, !!preview])
    if (key === cachedLines) return
    lines.forEach((l) => main.removePriceLine(l))
    lines = config.map(([price, color]) =>
      main.createPriceLine({
        price,
        color,
        lineWidth: 1,
        lineStyle: preview
          ? LineStyle.Dotted
          : price === entry && !queued
            ? LineStyle.Solid
            : LineStyle.Dashed,
        axisLabelVisible: !preview,
      }),
    )
    cachedLines = key
  }
  function updateCountdown(elapsed) {
    const field = badge.querySelector('small')
    if (!field || !tf) return
    const through = api.now() + api.state().base - 1
    const t = through + (elapsed || 0)
    const seconds = afterBucket(t, tf, symbol) - t - 1
    // A fully revealed candle has no time left to count. During playback
    // count down the developing interval, even between sparse prints.
    const text = seconds ? countdown(seconds) : elapsed != null && tf > 1 ? countdown(tf) : ''
    if (field.textContent !== text) field.textContent = text
  }
  function update(reset = false) {
    const s = api.state(),
      t = api.now(),
      nextStyle = s.candleStyle || 'candles'
    const restyle = nextStyle !== style
    const oldEnd = list.length - 1,
      range = scale.getVisibleLogicalRange()
    const previous = ts.at(-1),
      changeTf = tf !== s.tf[symbol]
    const heldRange = changeTf && api.keepIntervalRange?.() && rangeInfo(true)
    if (restyle) setStyle(nextStyle)
    el.classList.toggle('dark', !!s.dark)
    el.dataset.frame = s.tf[symbol]
    tf = s.tf[symbol]
    if (changeTf) {
      chart.clearCrosshairPosition()
      cancel()
      hover = null
      instrument.querySelector('strong').textContent = label(tf)
      scale.applyOptions({ timeVisible: tf < DAY, secondsVisible: tf < 60 })
      if (!providerCredit(source))
        stamp.textContent = api.reviewFills
          ? ''
          : 'LOCAL  ·  ' +
            label(s.base) +
            ' source' +
            (minutes?.length && tf >= 60 ? ' + 1m history' : '')
    }
    const result = mainBars(t, tf)
    list = result.rows
    let from = restyle ? 0 : result.from
    const b = list.at(-1)
    if (!b) {
      tradeLabels(0, 0)
      orderLines({})
      main.setData([])
      indicators.update([], tf, palette)
      pine.update([], tf, t + s.base)
      updateLegend()
      tapeStudy?.update([], tf, palette)
      ts = []
      quick.hidden = true
      quoteRow.textContent = ''
      badge.hidden = true
      drawings.clear()
      return
    }
    if (tint(b) !== lineColor) {
      lineColor = tint(b)
      main.applyOptions({ priceLineColor: lineColor })
    }
    if (from === 0 || list.length - from > 120) {
      from = 0
      ts = list.map((b) => b.time)
    } else for (let i = from; i < list.length; i++) ts[i] = list[i].time
    const write = (target, make, all = false) => {
      if (!from || all) target.setData(list.map(make))
      else for (let i = from; i < list.length; i++) target.update(make(list[i], i))
    }
    write(
      main,
      ['line', 'area'].includes(style) ? (b) => ({ time: b.time, value: b.close }) : (b) => b,
    )
    indicators.update(s.hideStudies ? [] : list, tf, palette)
    pine.update(list, tf, t + s.base)
    updateLegend()
    tapeStudy?.update(list, tf, palette)
    if (reset || changeTf || previous == null || b.time < previous) {
      previousSpace = ''
      reserved = 0
      fitTape(true)
      if (heldRange) follow(heldRange, true)
      if (!heldRange?.price) fitPrice()
    } else if (range && range.to >= oldEnd - 1 && (b.time !== previous || !from)) {
      scale.scrollToPosition(Math.max(1, range.to - oldEnd), false)
    }
    // When a replay at the live edge advances out of the selected band,
    // recover the current print. Never pull a historical view back to live.
    if (
      anchoredPrice &&
      range &&
      range.to >= oldEnd &&
      range.from <= oldEnd &&
      !changeTf &&
      b.time !== previous
    ) {
      const y = main.priceToCoordinate(b.close)
      if (y != null && (y < 0 || y > height)) fitPrice()
    }
    // A one-minute chart may advance while a five-minute bar is still open.
    if (previous !== b.time && api.windowsLinked?.()) api.align()
    showQuote()
    paintBadge(b)
    badge.innerHTML = price(b.close) + (s.countdown === false ? '' : '<small></small>')
    updateCountdown()
    quick.hidden =
      s.quickTrade === false ||
      !!s.account.pending ||
      (s.account.open && s.account.open.symbol !== symbol) ||
      s.account.status !== 'In progress'
    const currentPrice = price(b.close)
    if (quick.children[1].textContent !== currentPrice) quick.children[1].textContent = currentPrice
    // Keep the ticket and chart P&L in sync even before the next layout frame.
    if (s.account.open || s.account.pending)
      tradeLabels(width, height, b.close, api.flowSpace?.(symbol) || 0, xAt(ts.length - 1))
    refresh()
  }

  const xAt = (i) => scale.logicalToCoordinate(i)
  const yAt = (v) => main.priceToCoordinate(v)
  const tradeLabels = mountOrderLevels(
    el,
    symbol,
    api,
    yAt,
    (y) => main.coordinateToPrice(y),
    (next) => {
      tradeDrag = next
      if (next) hideActions()
      if (next)
        guide(
          next.be ? 'be' : next.key,
          next.values[next.key],
          next.x,
          yAt(next.values[next.key]),
          width,
          height,
        )
      else guide()
      refresh()
    },
  )
  function indexOf(t) {
    const time = bucket(t, tf, symbol),
      i = lower(ts, time)
    if (time >= ts[0] && i < ts.length) return i
    const edge = i === 0 ? 0 : ts.length - 1
    const gap = bucketDistance(ts[edge], time, tf, symbol)
    return edge + Math.max(-5000, Math.min(5000, gap))
  }
  function timeAt(i) {
    if (ts[i] != null) return ts[i]
    const edge = i < 0 ? 0 : ts.length - 1
    return shift(ts[edge], tf, i - edge, symbol)
  }
  const spacing = () => xAt(1) - xAt(0)
  const pos = (p) => [xAt(indexOf(p.t)) + (p.f ? p.f * spacing() : 0), yAt(p.v)]
  function pointerLocation(e) {
    const rect = el.getBoundingClientRect()
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top
    return { x, y, i: Math.round(scale.coordinateToLogical(x)) }
  }
  function point(e, magnet = true, smooth = false) {
    const { i, x, y } = pointerLocation(e),
      b = list[i]
    const raw = main.coordinateToPrice(y)
    if (smooth) {
      // Keep sub-bar precision on pen strokes. Anchors remain real candle times across gaps.
      const f = Math.round(((x - xAt(i)) / spacing()) * 1000) / 1000
      return { t: timeAt(i), f, v: Number(raw.toFixed(instrumentInfo.precision + 1)) }
    }
    let v = snap(raw)
    if (magnet && api.state().snap && b) {
      const match = [b.high, b.low, b.open, b.close].sort(
        (a, c) => Math.abs(a - raw) - Math.abs(c - raw),
      )[0]
      if (api.state().magnet === 2 || Math.abs(yAt(match) - y) < 12) v = snap(match)
    }
    return { t: timeAt(i), v }
  }
  function pinned(p) {
    if (!api.state().snap) return p
    return anchors.pin(p, list[lower(ts, p.t)], tf, api.now())
  }
  function blankCrosshair(e) {
    const { x, y, i } = pointerLocation(e)
    if (!list.length || x < 0 || y < 0 || x >= width || y >= height || list[i]) return guide()
    guide(
      'cursor',
      snap(main.coordinateToPrice(y)),
      xAt(i),
      y,
      width,
      height,
      timeFormatter(timeAt(i)),
    )
  }
  function placementGuide(e) {
    if (tradeDrag) return
    const plan = isPosition(draft?.type)
    const key = pickKey()
    if (!plan && !key && !isPosition(api.tool())) return guide()
    const { x, y, i } = pointerLocation(e)
    if (
      !plan &&
      (x < 0 ||
        y < 0 ||
        x > width ||
        y > height ||
        e.target.closest('.studies,.chart-trade,.trade-levels,.pine-legend'))
    )
      return guide()
    let level = key || 'entry'
    let value
    if (plan) {
      const prices = pricePlan(draft)
      if (drag?.handle === 'stop' || drag?.handle === 'target') level = drag.handle
      else if (!drag && pointer && Math.abs(e.clientY - pointer.y) >= 8)
        level = (e.clientY - pointer.y) * prices.side > 0 ? 'stop' : 'target'
      value = level === 'entry' ? prices.at : prices[level]
    } else value = key ? orderPickPrice(symbol, main, y) : point(e).v
    if (value == null) return guide()
    const py = yAt(value)
    const onScale = plan && draft.showPrices !== false && py >= 0 && py <= height
    guide(level, value, plan ? x : xAt(i), py, width, height, timeFormatter(timeAt(i)), onScale)
  }

  function research(s) {
    if (s.hideStudies) return ''
    const state = s.chartStudies[symbol]
    const options = state.options || {}
    const active = researchIds(s, symbol).filter(
      (id) => state[id] !== false && visibleStudy(options[id], tf),
    )
    if (!active.length) return ''
    const right = xAt(list.length - 1)
    if (right < 0 || right > width) return ''
    const t = api.now(),
      end = t + s.base
    const days = sessionBars(t, DAY).rows,
      day = days.at(-1),
      previous = days.at(-2)
    if (!day) return ''
    const first = Math.max(0, lower(ts, bucket(day.time, tf, symbol)))
    const start = Math.max(0, Math.min(xAt(first), right - 45))
    let out = ''
    const used = []
    function level(value, title, color, weight = 1) {
      const y = yAt(value)
      if (y < 0 || y > height) return
      out += stroke(start, y, Math.min(width, right + 12), y, lineInk(color), weight, '4 4')
      if (title && used.every((p) => Math.abs(p - y) > 12)) {
        used.push(y)
        const x = right + 42 < width ? right + 15 : right - 34
        out += text(x, y + 3, title, ink(color), 10)
      }
    }
    if (active.includes('session')) {
      const o = options.session || {}
      const color = lineInk(o.color || palette.accent)
      // The NY opening range is defined at 09:30 New York wall time even on UTC feeds.
      const bell = extra ? displayTime(day.time + 9.5 * 3600, 'UTC') : day.time + 15.5 * 3600
      if (o.opening !== false && tf <= 1800 && end > bell) {
        const a = lower(ts, bucket(bell, tf, symbol)),
          b = lower(ts, bell + 1800)
        if (b > a) {
          const half = spacing() / 2
          const x = xAt(a) - half,
            u = xAt(b) - half
          out +=
            box(x, 0, u, height, color + '04') +
            stroke(x, 0, x, height, color + '55', o.width, '3 4') +
            text(
              x + 4,
              height -
                (x < stamp.offsetLeft + stamp.offsetWidth && stamp.offsetWidth
                  ? stamp.offsetHeight + 10
                  : 9),
              'NY',
              ink(color),
              10,
            )
        }
      }
      if (previous && o.previous !== false)
        level(previous.close, 'Prev', o.prior || palette.axis, o.width)
    }
    if (active.includes('extremes')) {
      const o = options.extremes || {}
      if (o.high !== false) level(day.high, 'H', o.up || palette.gain, o.width)
      if (o.low !== false) level(day.low, 'L', o.down || palette.loss, o.width)
    }
    if (active.includes('open')) {
      const o = options.open || {}
      level(day.open, o.label === false ? '' : 'Open', o.color || palette.amber, o.width)
    }
    if (active.includes('equal')) {
      const o = options.equal || {}
      const color = lineInk(o.color || palette.accent)
      const closed = list.length - Number(afterBucket(ts.at(-1), tf, symbol) > end)
      for (const side of ['high', 'low']) {
        const found = equalSwings(list, closed, side, instrumentInfo.tick, o)
        if (!found) continue
        const high = side === 'high',
          y = yAt(found.v),
          x = xAt(found.i),
          u = xAt(found.to)
        const mid = (x + u) / 2,
          baseline = y + (high ? -5 : 13)
        out += stroke(x, y, u, y, color, o.width || 1.3, '2 2')
        if (
          baseline >= 11 &&
          baseline < height - 2 &&
          (mid - 12 > legend.offsetLeft + legend.offsetWidth ||
            baseline - 10 > legend.offsetTop + legend.offsetHeight ||
            baseline + 2 < legend.offsetTop)
        )
          out += text(mid, baseline, high ? 'EQH' : 'EQL', ink(color), 10, 'middle')
      }
    }
    if (active.includes('po3') && width - right > 62) {
      const o = options.po3 || {}
      const frame = o.frame ?? s.po3Frame
      const larger =
        frame > tf ? frame : [60, 900, 3600, 14400, DAY, WEEK, MONTH].find((size) => size > tf)
      let b, name
      if (larger) {
        b = larger === DAY ? day : largerBars(t, larger).rows.at(-1)
        name = label(larger)
      } else {
        const month = sessionDate(ts.at(-1), symbol).getUTCMonth()
        const quarter = list.slice(lower(ts, shift(ts.at(-1), MONTH, -(month % 3), symbol)))
        b = {
          open: quarter[0].open,
          close: quarter.at(-1).close,
          high: Math.max(...quarter.map((q) => q.high)),
          low: Math.min(...quarter.map((q) => q.low)),
        }
        name = '3M'
      }
      if (b) {
        const color = b.close >= b.open ? o.up : o.down
        const wick = b.close >= b.open ? palette.wickUp : palette.wickDown
        const x = width - 17,
          y = yAt(b.open),
          v = yAt(b.close),
          lo = yAt(b.low),
          hi = yAt(b.high)
        out +=
          stroke(x, hi, x, lo, color || wick, o.width || 1.4) +
          box(
            x - 6,
            Math.min(y, v),
            x + 6,
            Math.max(y, v, Math.min(y, v) + 1.2),
            color || tint(b),
          ) +
          text(x, Math.min(height - 8, lo + 14), name, palette.ink, 10, 'middle')
      }
    }
    return '<g class="research">' + out + '</g>'
  }

  let sessionCache
  function tradingSessions(s) {
    const o = s.chartStudies[symbol].sessions
    if (!o || s.hideStudies || tf >= DAY || !visibleStudy(o, tf)) return ''
    // Stream replaces the developing bar. Panning only changes the coordinates.
    const last = list.at(-1)
    if (sessionCache?.last !== last || sessionCache?.options !== o)
      sessionCache = { last, options: o, ranges: sessionRanges(list, symbol, o) }
    const half = spacing() / 2
    const alpha = Math.round((255 * o.opacity) / 100)
      .toString(16)
      .padStart(2, '0')
    let out = ''
    for (const range of sessionCache.ranges) {
      const x = xAt(range.start) - half
      const u = xAt(range.end) + half
      if (u < 0 || x > width) continue
      const top = yAt(range.high)
      const bottom = yAt(range.low)
      const color = o['color' + range.i]
      out += box(x, top, u, bottom, color + alpha, color + '88', o.width)
      if (o.lines)
        for (const price of [range.open, range.close])
          out += stroke(x, yAt(price), u, yAt(price), color, o.width, '4 3')
      if (o.average) out += stroke(x, yAt(range.average), u, yAt(range.average), color, o.width)
      const labels = []
      if (o.names) labels.push(o['name' + range.i])
      if (o.ticks)
        labels.push(Math.round((range.high - range.low) / instrumentInfo.tick) + ' ticks')
      if (o.average) labels.push('Avg ' + price(range.average))
      const left = Math.max(x, 0) + 3
      if (u - left > 40 && labels.length) {
        const label = labels.join(' · ')
        out += text(left, top - 5, u - left < label.length * 6 ? labels[0] : label, ink(color), 10)
      }
    }
    return '<g class="research trading-sessions">' + out + '</g>'
  }

  function fills(s) {
    if (s.hideFills) return ''
    let out = ''
    function printFill(trade, t, dir, entry) {
      if (t < ts[0] || t > api.now()) return
      const i = indexOf(t),
        b = list[i]
      if (!b) return
      const x = xAt(i)
      if (x < 0 || x > width) return
      const y = yAt(dir === 1 ? b.low : b.high) + dir * 6
      const tone = dir === 1 ? '#23b786' : '#e55066'
      const value = entry ? trade.entry : trade.exit
      const message =
        (entry ? 'Entry' : 'Exit') +
        ' · ' +
        quantity(trade.qty) +
        (extra ? ' · ' + instrumentInfo.label : ' ' + symbol) +
        ' · ' +
        price(value) +
        ' · ' +
        clock(displayTime(t, s.zone, 1, symbol))
      if (api.reviewFills) {
        // The gallery and editor mark the fill price itself. Keep both captions
        // legible for two executions on one candle, including a flat exit.
        const cy = yAt(value)
        if (cy == null || cy < 0 || cy > height) return
        const left = entry ? x > 62 : x + 62 > width
        const cx = x + (left ? -36 : 36)
        const offset = (
          entry
            ? api.entryOnly || trade.end > api.now() || trade.entry >= trade.exit
            : trade.exit > trade.entry
        )
          ? -16
          : 16
        const dy = Math.min(height - 11, Math.max(11, cy + offset))
        const color = dir === 1 ? '#147c64' : '#c53b55'
        out += svg(
          'g',
          { 'data-fill': entry ? 'Entry' : 'Exit' },
          svg('title', {}, escape(message)) +
            svg('path', { d: `M${x} ${cy}L${cx} ${dy}`, stroke: color, 'stroke-width': 1.5 }) +
            svg('circle', {
              cx: x,
              cy,
              r: 3.8,
              fill: color,
              stroke: palette.bg,
              'stroke-width': 1.5,
            }) +
            svg('rect', { x: cx - 21, y: dy - 10, width: 42, height: 20, rx: 4, fill: color }) +
            text(cx, dy + 4, entry ? 'Entry' : 'Exit', labelInk(color), 11, 'middle'),
        )
        return
      }
      out += svg(
        'g',
        { transform: 'translate(' + x + ' ' + y + ') scale(1 ' + dir + ')' },
        svg('title', {}, escape(message)) +
          svg('path', {
            d: 'M0 0 L6 7 H3 V13 H-3 V7 H-6 Z',
            fill: tone,
            stroke: palette.bg,
            'stroke-width': 0.8,
          }),
      )
    }
    function pair(trade) {
      if (trade.symbol !== symbol) return
      printFill(trade, trade.start, trade.dir, true)
      if (!api.entryOnly && trade.end != null) printFill(trade, trade.end, -trade.dir, false)
    }
    if (s.account.open) pair(s.account.open)
    const closed = s.account.trades
    for (let i = closed.length - 1; i >= 0 && closed[i].end >= ts[0]; i--) pair(closed[i])
    return '<g class="fills" pointer-events="none">' + out + '</g>'
  }

  // A break in an intraday feed is compressed on the time scale. Mark
  // unexpected gaps at the first bar after the gap, never before it.
  function gapMarkers() {
    if (tf > 900 || prefs.gapMarkers === false) return ''
    const r = scale.getVisibleLogicalRange()
    if (!r) return ''
    let out = '',
      previousX = -160
    for (
      let i = Math.max(1, Math.floor(r.from));
      i <= Math.min(ts.length - 1, Math.ceil(r.to));
      i++
    ) {
      const delta = ts[i] - ts[i - 1]
      if (chartBreak(symbol, ts[i - 1], ts[i], tf)?.kind !== 'gap') continue
      const x = xAt(i) - spacing() / 2
      if (x < 0 || x > width) continue
      out += stroke(x, 0, x, height, lineInk(palette.amber), 1, '3 6')
      if (x > previousX + 100) {
        out += text(
          Math.min(x + 5, width - 88),
          height - 33,
          'Gap · ' + Math.round((delta - tf) / 60) + ' min',
          ink(palette.amber),
          10,
        )
        previousX = x
      }
    }
    return out
  }
  // Measure text in CSS pixels so long readouts fit the narrow MES pane too.
  const metrics = document.createElement('canvas').getContext('2d')
  // The text stays the same when panning. Measuring it again on a dirty
  // document can force WebKit to lay out all the SVG labels synchronously.
  const widths = new Map()
  function measureLabel(font, line) {
    const key = font + '/' + line
    if (widths.has(key)) return widths.get(key)
    metrics.font = font
    const width = metrics.measureText(line).width
    if (widths.size >= 512) widths.clear()
    widths.set(key, width)
    return width
  }
  function fontsReady() {
    widths.clear()
    refresh()
  }
  document.fonts?.addEventListener('loadingdone', fontsReady)
  function labelInk(color) {
    return readableColor('', color)
  }
  function badgeAt(
    cx,
    cy,
    lines,
    color,
    kind,
    style,
    plan,
    { svg, text, join, translate } = markupKit,
  ) {
    const position = kind === 'entry' || kind === 'target' || kind === 'stop'
    const size = style?.size || 12,
      leading = size + (position ? 2 : 4)
    const font = (position ? '425 ' : '500 ') + size + 'px Inter, -apple-system, sans-serif'
    const w =
      Math.ceil(Math.max(...lines.map((l) => measureLabel(font, l) * (position ? 1.035 : 1.07)))) +
      (position ? 12 : 24)
    const h = leading * lines.length + (position ? 6 : 8)
    const scale = Math.min(1, (width - 6) / w, (height - 6) / h)
    if (scale <= 0) return ''
    const x = Math.max(3, Math.min(cx - (w * scale) / 2, width - w * scale - 3))
    const top = position && height > 180 ? 32 : 3
    const y = Math.max(top, Math.min(cy - (h * scale) / 2, height - h * scale - 3))
    // Reuse measured label bounds, without querying the SVG on every frame.
    if (plan) {
      plan.top = Math.min(plan.top, y)
      plan.bottom = Math.max(plan.bottom, y + h * scale)
      if (kind === 'entry') {
        plan.left = Math.min(plan.left, x)
        plan.right = Math.max(plan.right, x + w * scale)
      }
    }
    const ink = readableColor(style?.textColor, color)
    return svg(
      'g',
      {
        class: 'readout',
        'data-stat': kind,
        transform: translate(x, y) + ' scale(' + scale + ')',
      },
      join(
        svg('rect', { width: w, height: h, rx: 4, fill: color }),
        ...lines.map((l, i) => text(w / 2, leading + i * leading, l, ink, size, 'middle')),
      ),
    )
  }
  function dimensions(d, temporary = false) {
    const [x, y] = pos(d.a),
      [u, v] = pos(d.b)
    const span = measureSpan(d.a, d.b, indexOf(d.a.t), indexOf(d.b.t), list, symbol, tf, prefs.zone)
    const lines = measureLines(span, d.type, symbol)
    const down = span.change < 0
    const tone = appearance(d, palette).color
    if (
      Math.max(x, u) < 0 ||
      Math.min(x, u) > width ||
      Math.max(y, v) < 0 ||
      Math.min(y, v) > height
    )
      return ''
    const cx = (x + u) / 2,
      cy = (y + v) / 2
    const dash = { dashed: '8 5', dotted: '2 4', long: '14 6' }[d.dash] || ''
    const dimension = (a, b, c, e) => {
      const len = Math.hypot(c - a, e - b)
      if (!len) return ''
      const dx = (c - a) / len,
        dy = (e - b) / len
      const k = Math.min(6, len / 2)
      const arrow = (p, q, f) =>
        svg('path', {
          d:
            'M' +
            (p + f * dx * k + dy * k * 0.64) +
            ' ' +
            (q + f * dy * k - dx * k * 0.64) +
            'L' +
            p +
            ' ' +
            q +
            'L' +
            (p + f * dx * k - dy * k * 0.64) +
            ' ' +
            (q + f * dy * k + dx * k * 0.64),
          stroke: tone,
          'stroke-width': d.weight ?? 1.3,
          fill: 'none',
        })
      return stroke(a, b, c, e, tone, d.weight ?? 1.3, dash) + arrow(a, b, 1) + arrow(c, e, -1)
    }
    const offset = 10 + lines.length * 8
    const outside = down ? Math.max(y, v) + offset : Math.min(y, v) - offset
    const badgeY =
      outside < offset || outside > height - offset
        ? down
          ? Math.min(y, v) - offset
          : Math.max(y, v) + offset
        : outside
    const body =
      box(x, y, u, v, tone + '29') +
      (d.type === 'pricerange' ? '' : dimension(x, cy, u, cy)) +
      (d.type === 'daterange' ? '' : dimension(cx, y, cx, v)) +
      badgeAt(cx, badgeY, lines, tone, 'range')
    if (temporary) return svg('g', { class: 'ruler', 'pointer-events': 'none' }, body)
    return body + box(x, y, u, v, 'transparent', 'transparent', 12)
  }
  const directLabel = (type) =>
    [
      'line',
      'ray',
      'extended',
      'arrow',
      'channel',
      'horizontal',
      'hray',
      'vertical',
      'cross',
    ].includes(type)
  const profileCache = new WeakMap()
  const olderMinutes = api.olderMinutes?.(symbol, refresh)
  const detailSeconds = hasSeconds(symbol, source) ? api.profileSeconds?.(symbol, refresh) : null
  const sources = [
    { data: minutes, step: 60 },
    { data: feed, step: api.state().base },
  ]
  function profileSources(range) {
    const { start, end } = range
    if (end <= start) return { data: [] }
    // Short windows use second detail even during minute replay.
    if (
      end - start <= DAY &&
      detailSeconds &&
      (api.state().base !== 1 || start < Math.floor(feed[0] / DAY) * DAY)
    )
      return detailSeconds(start, end)
    const older = olderMinutes?.(start, end)
    return { ...older, data: [...(older?.data || []), ...sources] }
  }
  const calculate = createLiveProfile(symbol)
  const allMinutes = extra ? null : api.allMinutes?.(symbol, refresh)
  const calculatePrevious = createLiveProfile(symbol)
  let priorCache, priorMain

  function live(s, o) {
    const report = (msg) => {
      api.liveResult?.(symbol, null, msg)
      return ''
    }
    if (!o)
      return report(
        s.hideStudies
          ? 'Studies hidden. Enable a profile to show it.'
          : 'Choose Volume profile or TPO above.',
      )
    const view = scale.getVisibleLogicalRange()
    const first = view ? list[Math.max(0, Math.ceil(view.from - 0.5))] : null
    const last = view ? list[Math.min(list.length - 1, Math.floor(view.to + 0.5))] : null
    const composite = !extra && (o.scope === 'composite' || o.scope === 'year')
    const range = composite
      ? compositeRange(o.scope, api.days(), api.now(), s.base, o.mergeDays)
      : liveRange(
          o.scope,
          api.now(),
          s.base,
          tf,
          first && last ? { start: first.time, last: last.time } : null,
          symbol,
        )
    if (!range || range.start >= range.end)
      return report(
        o.scope === 'rth' ? 'Cash session opens at 09:30 ET.' : 'No revealed bars in range.',
      )
    const data = composite
      ? compositeSources(allMinutes, feed, s.base, range)
      : profileSources(range)
    if (data.error || data.loading)
      return report(data.error ? 'Profile history unavailable.' : 'Loading profile…')
    let p = calculate(data.data, range, o)
    if (!p) return report('No prints in this range.')
    if (o.priorRth && !extra) {
      const priorRange = previousRTH(sources, api.now(), symbol)
      if (priorRange) {
        const priorData = profileSources(priorRange)
        if (!priorData.loading && !priorData.error) {
          const priorRth = calculatePrevious(priorData.data, priorRange, o)
          if (priorRth) {
            if (priorMain !== p || priorCache?.priorRth !== priorRth) {
              priorMain = p
              priorCache = { ...p, priorRth }
            }
            p = priorCache
          }
        }
      }
    }
    api.liveResult?.(symbol, p)
    return liveMarkup(p, o, {
      svg,
      stroke,
      box,
      text,
      price,
      width,
      height,
      palette,
      yAt,
      dark: s.dark,
    })
  }
  function draw(d, index, plan, kit = markupKit) {
    const { svg, stroke, box, text, join, literal } = kit
    if (index >= 0) d = anchors.legacy(d, api.now())
    const [x, y] = pos(d.a),
      [u, v] = pos(d.b)
    const paint = appearance(d, palette)
    const { color, weight } = paint
    // Text inside the group stays local when the layer translates during a pan.
    function priceText(left, top, tone, anchor) {
      return svg(
        'g',
        {
          transform: kit.translate(left, top),
          ...(d.type === 'price' ? { class: 'readout' } : {}),
        },
        text(0, 0, price(d.a.v), d.type === 'price' ? labelInk(color) : ink(tone), 11, anchor),
      )
    }
    const active = (api.selected() === index || index < 0) && !d.fixed
    const dash = { dashed: '8 5', dotted: '2 4', long: '14 6' }[d.dash] || ''
    const fill =
      paint.fill.slice(0, 7) +
      Math.round((paint.opacity * 255) / 100)
        .toString(16)
        .padStart(2, '0')
    const line = (a, b, c, e, tone = color, pattern = dash) =>
      join(
        stroke(a, b, c, e, tone, weight, pattern),
        svg('line', {
          x1: a,
          y1: b,
          x2: c,
          y2: e,
          stroke: 'transparent',
          'stroke-width': 18,
          'stroke-linecap': 'round',
        }),
      )
    const shape = (tag, attrs, paint = fill) =>
      join(
        svg(tag, {
          ...attrs,
          fill: paint,
          stroke: color,
          'stroke-width': weight,
          'stroke-dasharray': dash || 'none',
          'stroke-linejoin': 'round',
        }),
        svg(tag, {
          ...attrs,
          fill: 'none',
          stroke: 'transparent',
          'stroke-width':
            d.type === 'rect'
              ? Math.min(18, Math.max(4, Math.min(attrs.height, attrs.width) / 3))
              : 18,
          'stroke-linejoin': 'round',
        }),
      )
    const head = (a, b, c, e) => {
      const theta = Math.atan2(e - b, c - a),
        len = 9 + weight
      return svg('polygon', {
        points: [
          [c, e],
          ...[theta - 0.48, theta + 0.48].map((q) => [
            c - len * Math.cos(q),
            e - len * Math.sin(q),
          ]),
        ]
          .map((p) => p.join(','))
          .join(' '),
        fill: color,
      })
    }
    function trend(a, b, c, e, left, right, tone = color) {
      const dx = c - a,
        dy = e - b
      if (!dx && !dy) return ''
      // Keep the extension long enough to reach either edge even when a
      // steep line starts outside the viewport.
      const k =
        (Math.hypot(width, height) + Math.hypot(a, b) + Math.hypot(c, e)) / Math.hypot(dx, dy)
      return line(
        left ? a - k * dx : a,
        left ? b - k * dy : b,
        right ? c + k * dx : c,
        right ? e + k * dy : e,
        tone,
      )
    }
    const handle = (cx, cy, id, kind, hint) => {
      if (d.fixed) return ''
      const rect = d.type === 'rect' || d.type === 'gann'
      const diagonal = (x - u) * (y - v) >= 0
      const cursor =
        rect && ['a', 'b', 'ab', 'ba'].includes(id)
          ? (id.length === 1) === diagonal
            ? 'nwse-resize'
            : 'nesw-resize'
          : id === 'horizontal' && ['vertical', 'vwap'].includes(d.type)
            ? 'ew-resize'
            : id === 'entry'
              ? 'move'
              : ''
      return join(
        svg(kind === 'square' ? 'rect' : 'circle', {
          ...(kind === 'square'
            ? { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9, rx: 1.75 }
            : { cx, cy, r: 4.7 }),
          stroke: '#2962ff',
          fill: '#ffffff',
          'stroke-width': 1.65,
          class: 'knot',
          'pointer-events': 'none',
        }),
        svg(
          'circle',
          {
            cx,
            cy,
            r: isPosition(d.type) && !active ? 5.5 : 13,
            fill: 'transparent',
            'data-handle': id,
            ...(cursor ? { style: 'cursor:' + cursor } : {}),
          },
          hint ? svg('title', {}, literal(hint)) : '',
        ),
      )
    }
    let out = '',
      handles = isPosition(d.type) ? '' : join(handle(x, y, 'a'), handle(u, v, 'b'))
    switch (d.type) {
      case 'line':
      case 'ray':
      case 'extended':
      case 'arrow':
        out = trend(
          x,
          y,
          u,
          v,
          d.type === 'extended' || d.extendLeft,
          d.type === 'extended' || d.type === 'ray' || d.extendRight,
        )
        if (d.type === 'arrow') out += head(x, y, u, v)
        break
      case 'channel': {
        const offset = d.c ? yAt(d.c.v) - y : -50
        out = svg('polygon', {
          points: [
            [x, y],
            [u, v],
            [u, v + offset],
            [x, y + offset],
          ]
            .map((q) => q.join(','))
            .join(' '),
          fill,
        })
        out += trend(x, y, u, v, false, false) + trend(x, y + offset, u, v + offset, false, false)
        out += line(x, y + offset / 2, u, v + offset / 2, color, '5 4')
        handles += handle(x, y + offset, 'c')
        break
      }
      case 'fibext': {
        const [cx, cy] = d.c ? pos(d.c) : [u, (y + v) / 2]
        out = line(x, y, u, v, color, '4 4') + line(u, v, cx, cy, color, '4 4')
        for (const z of d.levels || [0, 0.618, 1, 1.272, 1.618, 2, 2.618]) {
          const py = cy + (v - y) * z
          const end = d.extendRight
            ? width
            : Math.max(x, u, cx) + Math.max(52, Math.abs(u - x) * 0.4)
          out +=
            line(cx, py, end, py, z === 1 ? lineInk(palette.amber) : color) +
            text(cx + 4, py - 4, z, ink(color))
        }
        handles += handle(cx, cy, 'c')
        break
      }
      case 'vertical':
      case 'cross':
      case 'hray':
      case 'up':
      case 'down':
      case 'price': {
        const xx = Math.min(width - 8, Math.max(8, x))
        const yy = Math.min(height - 8, Math.max(8, y))
        if (d.type === 'vertical' || d.type === 'cross') out = line(x, 0, x, height)
        if (d.type === 'cross' || d.type === 'hray')
          out = join(
            out,
            line(d.type === 'hray' ? x : 0, y, width, y),
            priceText(d.type === 'hray' ? x + 6 : 12, y - 5, color),
          )
        if (d.type === 'price')
          out = join(
            line(x, y, x + 12, y),
            box(x + 12, y - 10, x + 92, y + 10, color),
            priceText(x + 52, y + 4, 'white', 'middle'),
          )
        if (d.type === 'up' || d.type === 'down') {
          const start = y + (d.type === 'up' ? 26 : -26)
          out = line(x, start, x, y) + head(x, start, x, y)
        }
        handles = handle(
          d.type === 'vertical' ? x : xx,
          d.type === 'vertical' ? yy : y,
          'horizontal',
        )
        break
      }
      case 'ellipse':
      case 'circle':
      case 'fibcircles': {
        const cx = d.type === 'ellipse' ? (x + u) / 2 : x,
          cy = d.type === 'ellipse' ? (y + v) / 2 : y
        if (d.type === 'ellipse')
          out = shape('ellipse', { cx, cy, rx: Math.abs(u - x) / 2, ry: Math.abs(v - y) / 2 })
        else {
          const distance = Math.hypot(u - x, v - y)
          const levels =
            d.type === 'circle' ? [1] : d.levels || [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]
          for (const ratio of levels) {
            const r = Math.abs(distance * ratio)
            out += shape('circle', { cx, cy, r }, d.type === 'circle' ? fill : 'none')
            if (d.type === 'fibcircles') out += text(cx + r + 3, cy - 3, ratio, ink(color))
          }
        }
        break
      }
      case 'triangle':
      case 'rotated':
      case 'arc': {
        const [cx, cy] = d.c
          ? pos(d.c)
          : [
              (x + u) / 2,
              d.type === 'triangle'
                ? Math.min(y, v) - Math.max(35, Math.abs(y - v) * 0.5)
                : y - Math.max(35, Math.abs(u - x) * 0.35),
            ]
        let third = [cx, cy]
        if (d.type === 'arc') {
          const path = 'M' + x + ' ' + y + ' Q' + cx + ' ' + cy + ' ' + u + ' ' + v
          out = shape('path', { d: path }, 'none')
          if (active)
            out += stroke(x, y, cx, cy, color, 1, '4 4') + stroke(cx, cy, u, v, color, 1, '4 4')
        } else {
          let points = [[x, y], [u, v], third]
          if (d.type === 'rotated') {
            const dx = u - x,
              dy = v - y
            const k = d.c ? ((cy - y) * dx - (cx - x) * dy) / Math.max(1, dx * dx + dy * dy) : 0.45
            third = [x - dy * k, y + dx * k]
            points = [[x, y], [u, v], [u - dy * k, v + dx * k], third]
          }
          out = shape('polygon', { points: points.map((p) => p.join(',')).join(' ') })
        }
        handles += handle(...third, 'c')
        break
      }
      case 'fibtime': {
        const step = indexOf(d.b.t) - indexOf(d.a.t)
        for (const z of d.levels || [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]) {
          const a = xAt(indexOf(d.a.t) + step * z)
          if (a >= 0 && a <= width)
            out += line(a, 0, a, height) + text(a + 4, height - 12, z, ink(color))
        }
        break
      }
      case 'fan': {
        for (const z of [1 / 8, 1 / 4, 1 / 3, 0.5, 1, 2, 3, 4, 8]) {
          const py = y + (v - y) * z
          out += trend(x, y, u, py, false, true, z === 1 ? lineInk(palette.amber) : color)
          out += text(u + 4, py - 4, z < 1 ? '1×' + Math.round(1 / z) : z + '×1', ink(color))
        }
        break
      }
      case 'vwap': {
        let volume = 0,
          amount = 0
        const first = indexOf(d.a.t)
        if (first < 0) {
          out = text(12, height - 45, 'VWAP anchor outside loaded bars', ink(color))
          break
        }
        const points = []
        for (let i = first; i < list.length; i++) {
          const b = list[i]
          volume += b.volume
          amount += (b.volume * (b.high + b.low + b.close)) / 3
          if (volume > 0) points.push([xAt(i), yAt(amount / volume)])
        }
        const coords = points.map((p) => p.join(',')).join(' ')
        out = shape('polyline', { points: coords }, 'none')
        if (points.length) out += text(points[0][0] + 4, points[0][1] - 5, 'VWAP', ink(color))
        handles = handle(x, points[0]?.[1] ?? y, 'horizontal')
        break
      }
      case 'callout':
        out = line(x, y, u, v) + head(u, v, x, y)
        break
      case 'horizontal':
        out = join(line(0, y, width, y), priceText(12, y - 5, color))
        handles = handle(Math.max(8, Math.min(width - 8, x)), y, 'horizontal')
        break
      case 'rect':
        {
          const a = d.extendLeft ? 0 : Math.min(x, u),
            b = d.extendRight ? width : Math.max(x, u)
          out = shape('rect', {
            x: a,
            y: Math.min(y, v),
            width: Math.max(0, b - a),
            height: Math.abs(v - y),
          })
          if (d.middle)
            out = join(out, stroke(a, (y + v) / 2, b, (y + v) / 2, paint.midColor, weight, '5 4'))
        }
        handles = join(
          handles,
          handle(x, v, 'ab'),
          handle(u, y, 'ba'),
          handle((x + u) / 2, y, 'ay'),
          handle((x + u) / 2, v, 'by'),
          handle(x, (y + v) / 2, 'ax'),
          handle(u, (y + v) / 2, 'bx'),
        )
        break
      case 'text':
        out = ''
        handles = handle(x - 6, y - 5, 'move')
        break
      case 'highlighter':
      case 'brush':
      case 'pathline':
      case 'path': {
        const marker = d.type === 'highlighter',
          path = isPath(d.type)
        const points = d.points.map((p) => pos(p).join(',')).join(' ')
        const attrs = {
          points,
          fill: 'none',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }
        out =
          svg('polyline', {
            ...attrs,
            'stroke-dasharray': dash || 'none',
            stroke: color,
            opacity: marker ? 0.45 : 1,
            'stroke-width': marker ? (d.weight || 1.5) * 10 : d.weight || 2,
          }) + svg('polyline', { ...attrs, stroke: 'transparent', 'stroke-width': 18 })
        if (d.type === 'pathline' && d.points.length > 1)
          out += head(...pos(d.points.at(-2)), ...pos(d.points.at(-1)))
        if (path) handles = d.points.map((p, i) => handle(...pos(p), 'p' + i)).join('')
        break
      }
      case 'gann': {
        out =
          box(x, y, u, v, palette.accent + '0b', color) +
          line(x, y, u, v, lineInk(palette.amber)) +
          line(x, v, u, y, color)
        handles += handle(x, v, 'ab') + handle(u, y, 'ba')
        for (const ratio of [0.25, 0.5, 0.75]) {
          const a = x + (u - x) * ratio,
            b = y + (v - y) * ratio
          const tone = ratio === 0.5 ? lineInk(palette.amber) : color
          out += stroke(a, y, a, v, tone, 1, '4 3') + stroke(x, b, u, b, tone, 1, '4 3')
          if (Math.abs(u - x) > 145 && Math.abs(v - y) > 110) {
            out += text(a, Math.min(y, v) - 5, ratio * 100 + '%', ink(tone), 10, 'middle')
            out += text(Math.min(x, u) - 4, b + 3, ratio * 100 + '%', ink(tone), 10, 'end')
          }
        }
        break
      }
      case 'fib':
        for (const z of d.levels || defaultLevels) {
          const py = v + (y - v) * z
          const tone =
            z === 0.5 ? lineInk(palette.amber) : z > 0.5 && z < 1 ? lineInk(palette.gain) : color
          const start = Math.min(x, u)
          out = join(
            out,
            line(d.extendLeft ? 0 : start, py, d.extendRight ? width : Math.max(x, u), py, tone),
            svg(
              'g',
              { transform: kit.translate(start + 3, py - 4) },
              text(0, 0, String(z), ink(tone)),
            ),
          )
        }
        break
      case 'long':
      case 'short': {
        const result = positionView(d, {
          list,
          tf,
          feed,
          minutes,
          olderMinutes,
          now: api.now(),
          base: api.state().base,
          x,
          y,
          u,
          v,
          xAt,
          indexOf,
          yAt,
          price,
          palette,
          paint,
          svg,
          stroke,
          box,
          text,
          line: active ? line : stroke,
          handle,
          join,
          badgeAt: (...args) => badgeAt(...args, plan, kit),
          width,
          height,
          active,
          account: api.state().account,
          symbol,
        })
        out = result.out
        handles = result.handles
        break
      }
      case 'sessionvp':
      case 'sessiontpo':
      case 'tpo':
      case 'profile': {
        const range = profileRange(d, tf, api.now(), api.state().base)
        const s = flowSettings(d)
        if (!active && !s.project && range.end <= ts[0] && range.end > range.start) {
          handles = ''
          break
        }
        const frame = d.profileFrame || tf
        const key = [
          range.start,
          range.end,
          s.rows,
          s.layout,
          s.area,
          s.method,
          s.block,
          s.balance,
          s.sampling,
          frame,
        ].join('/')
        let cached = profileCache.get(d)
        if (cached?.key !== key) {
          const older = profileSources(range)
          if (older?.loading || older?.error) {
            out = text(
              Math.max(4, Math.min(x, u)),
              Math.max(25, Math.min(height - 10, y)),
              older.error ? 'Profile history unavailable' : 'Loading profile…',
              palette.ink,
            )
            break
          }
          cached = {
            key,
            profile: buildProfile(older.data, range, d.type, s, frame, symbol),
          }
          profileCache.set(d, cached)
        }
        if (!cached.profile) {
          out = text(Math.min(x, u), y, 'No revealed bars in range', palette.axis)
          if (sessionTool(d.type)) handles = handle(x, y, 'horizontal')
          break
        }
        out = profileMarkup(cached.profile, d, s, {
          svg,
          stroke,
          box,
          text,
          price,
          handle,
          yAt,
          xAt,
          indexOf,
          spacing,
          width,
          height,
          palette,
          line,
          active,
          color,
        })
        handles = ''
        break
      }
      case 'pricerange':
      case 'daterange':
      case 'range':
      case 'measure':
        out = dimensions(d)
        break
      default:
        out = line(x, y, u, v)
    }
    const hint =
      !d.text &&
      active &&
      index >= 0 &&
      (directLabel(d.type) || (d.type === 'rect' && api.tool() === 'cursor'))
    if (d.text || hint) {
      const { left, top, angle, anchor, half } = labelPoint(d, paint, [x, y], [u, v], width, height)
      const size = hint ? 12 : paint.size
      out = join(
        out,
        svg(
          'g',
          {
            class: hint ? 'caption prompt' : 'caption',
            transform: kit.translate(left, top) + ' rotate(' + angle + ')',
            style:
              'font-style:' +
              (d.italic ? 'italic' : 'normal') +
              ';font-weight:' +
              (d.bold ? '700' : '400'),
          },
          join(
            ...(hint ? '+ Add text' : d.text)
              .split('\n')
              .map((l, i) =>
                text(
                  0,
                  i * (size + 4) - half + size * 0.35,
                  l,
                  hint ? ink('#2962ff') : paint.textColor,
                  size,
                  anchor,
                ),
              ),
          ),
        ),
      )
    }
    return svg(
      'g',
      {
        'data-index': index,
        class:
          'shape' +
          (d.type === 'rect' ? ' gap-box' : '') +
          (active ? ' selected' : '') +
          (d.fixed ? ' locked' : ''),
      },
      join(out, handles),
    )
  }
  function editorAnchor(d) {
    d = anchors.legacy(d, api.now())
    const rect = el.getBoundingClientRect()
    const p = labelPoint(d, appearance(d, palette), pos(d.a), pos(d.b), width, height)
    return { x: rect.left + p.left, y: rect.top + p.top, anchor: p.anchor, angle: p.angle }
  }

  // Keep the readout clear of the floating favorites strip without moving the strip.
  const favorites = root.parentElement?.querySelector('#favorites')
  let needLayout = true
  function relayout() {
    needLayout = true
    refresh()
  }
  // The plot may keep its width and height while an oscillator is added,
  // removed or resized. Track the price pane itself so SVGs stay aligned.
  const pricePane = plot.querySelector('canvas')?.parentElement
  // An occluded opener can deliver a detached plot's ResizeObserver late.
  // Size the canvas in the window that owns it, including on the first click
  // after dragging the window between displays.
  function sizeDetached() {
    if (disposed) return
    const w = plot.clientWidth,
      h = plot.clientHeight
    if (!w || !h) return
    chart.resize(w, h, true)
    const pane = chart.paneSize()
    if (pane.width !== width && api.windowsLinked?.()) api.align()
    width = pane.width
    height = pane.height
    relayout()
  }
  const screenObserver = api.detached ? new owner.ResizeObserver(sizeDetached) : null
  if (screenObserver) {
    screenObserver.observe(plot)
    owner.addEventListener('resize', sizeDetached)
    el.addEventListener('pointerdown', sizeDetached, true)
  }
  const paneObserver = new owner.ResizeObserver(() => {
    relayout()
    api.align()
  })
  if (pricePane) paneObserver.observe(pricePane)
  const props = root.parentElement?.querySelector('#drawingBar')
  const observer = favorites ? new MutationObserver(relayout) : null
  observer?.observe(favorites, { attributeFilter: ['class', 'style', 'hidden'] })
  if (props) observer?.observe(props, { attributeFilter: ['class', 'style', 'hidden'] })
  function fitLegend() {
    needLayout = false
    reflect()
    fitTape()
    if (!favorites) return
    const pane = el.getBoundingClientRect()
    const floating = [props, favorites].find((item) => {
      if (!item || item.hidden || getComputedStyle(item).visibility === 'hidden') return false
      const box = item.getBoundingClientRect()
      return (
        box.bottom > pane.top &&
        box.top < pane.top + 85 &&
        box.left < pane.right &&
        box.right > pane.left
      )
    })
    const bar = (floating || favorites).getBoundingClientRect()
    const left = bar.left - pane.left,
      right = bar.right - pane.left
    let style = { top: '', left: '', maxWidth: '' }
    if (
      bar.width &&
      bar.bottom > pane.top &&
      bar.top < pane.top + 85 &&
      left < width &&
      right > 0
    ) {
      if (left > 190) style.maxWidth = left - 21 + 'px'
      else if (width - right > 180) style.left = right + 8 + 'px'
      else style.top = bar.bottom - pane.top + 7 + 'px'
    }
    Object.assign(legend.style, style)
    legend.classList.toggle('compact', legend.clientWidth < 306)
  }
  const canSeek = (b) => !!b
  // Keep snapped drawing prices immediately beside the scale. The chart
  // can still show its free cursor price and ticks without clipping either.
  let previousLabels
  function showLevels(d, preview) {
    const levels = []
    function add(value, color, label = '') {
      if (!Number.isFinite(value)) return
      const y = yAt(value)
      if (y < 0 || y > height || levels.some((l) => l.value === value)) return
      levels.push({ value, color, y, label })
    }
    if (ruler) {
      const color = appearance(ruler, palette).color
      add(ruler.a.v, color)
      add(ruler.b.v, color)
    } else if (preview && !isPosition(draft?.type)) {
      add(preview.entry, levelColors.entry)
      add(preview.target, levelColors.target, 'TP ')
      add(preview.stop, levelColors.stop, 'SL ')
    } else if (
      d &&
      validPosition(d) &&
      d.showPrices !== false &&
      d.symbol === symbol &&
      visibleAt(d, tf) &&
      Math.max(pos(d.a)[0], pos(d.b)[0]) >= 0 &&
      Math.min(pos(d.a)[0], pos(d.b)[0]) <= width
    ) {
      const a = appearance(d, palette)
      const plan = pricePlan(d)
      add(plan.target, a.profitColor, draft ? 'TP ' : '')
      add(plan.at, '#616670')
      add(plan.stop, a.riskColor, draft ? 'SL ' : '')
    }
    levels.sort((a, b) => a.y - b.y)
    let top = 10
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i]
      level.y = Math.max(top, Math.min(height - 10 - 20 * (levels.length - 1 - i), level.y))
      top = level.y + 20
    }
    if (levels.length) labels.style.left = width + 'px'
    const markup = levels
      .map(
        ({ value, color, y, label }) =>
          '<span data-price="' +
          value +
          '" style="top:' +
          y +
          'px;background:' +
          escape(color) +
          ';color:' +
          labelInk(color) +
          '">' +
          label +
          price(value) +
          '</span>',
      )
      .join('')
    if (previousLabels !== markup) labels.innerHTML = previousLabels = markup
  }
  // Reserve the histogram's width once at the live edge. Preserve zoom,
  // manually panned history, and the original offset when the study is hidden.
  let reserved = 0,
    originalOffset = 0,
    previousSpace = ''
  function profileMargin(opts) {
    const percent = api.flowSpace?.(symbol) || 0
    const key = [percent, width, tf, !!opts].join('/')
    if (previousSpace === key) return
    previousSpace = key
    el.classList.toggle('with-flow', !!opts)
    reflect()
    const offset = scale.scrollPosition()
    if (!reserved) originalOffset = offset
    const atEdge =
      offset >= 0 && (!reserved || Math.abs(offset - reserved) < 1 || offset < reserved)
    const target = percent
      ? Math.max(
          originalOffset,
          Math.ceil(((width * percent) / 100 + 10) / scale.options().barSpacing),
        )
      : originalOffset
    reserved = percent ? target : 0
    if (!atEdge || Math.abs(offset - target) < 0.1 || !Number.isFinite(target)) return
    scale.scrollToPosition(target, false)
    api.align()
    refresh()
  }
  // The legend flexes across the chart but only its controls obscure text.
  function studyObstacles() {
    const pane = el.getBoundingClientRect()
    const boxes = []
    for (const item of [
      instrument,
      quoteRow,
      quick,
      ...studies.children,
      stamp,
      favorites,
      props,
    ]) {
      if (!item || item.hidden) continue
      const rect = item.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      boxes.push({
        l: rect.left - pane.left,
        r: rect.right - pane.left,
        t: rect.top - pane.top,
        b: rect.bottom - pane.top,
      })
    }
    return boxes
  }
  const drawings = drawingLayer(overlay, svgKit)
  const renderedDrawings = []
  let lastViewport
  function render() {
    if (disposed) return
    const s = api.state(),
      tool = api.tool()
    const size = chart.paneSize(0)
    width = size.width
    height = size.height
    const short = height < 170 && !!el.querySelector('.delta-readout')
    if (short !== el.classList.contains('short-price')) {
      el.classList.toggle('short-price', short)
      needLayout = true
    }
    if (needLayout && width && height) fitLegend()
    overlay.classList.toggle(
      'using',
      tool !== 'cursor' || !!drag || !!pickKey() || !!(ruler && !ruler.done),
    )
    overlay.classList.toggle('dragging', !!drag)
    overlay.style.clipPath =
      'inset(0 ' +
      chart.priceScale('right').width() +
      'px ' +
      Math.max(0, el.clientHeight - height) +
      'px 0)'
    el.classList.toggle(
      'focus',
      (api.isFocused?.() ?? s.active === symbol) && root.children.length > 1,
    )
    indicators.position()
    positionLegend()
    tapeStudy?.position()
    tradeLabels(width, height, list.at(-1)?.close, api.flowSpace?.(symbol) || 0, xAt(ts.length - 1))
    const ticket = api.orderPreview?.()
    const preview =
      ticket?.symbol === symbol && !s.account.open && !s.account.pending ? ticket : null
    orderLines(s.account, preview)
    if (aiming && (pickKey() || isPosition(tool) || isPosition(draft?.type)) && list.length)
      placementGuide(aiming)
    else if (!tradeDrag && marginCursor) blankCrosshair(marginCursor)
    else if (!tradeDrag) guide()
    renderedDrawings.length = 0
    if (!list.length || !width || !height) {
      hideActions()
      previousLabels = null
      labels.replaceChildren()
      return
    }
    // A time jump or horizontal pan may leave the saved price band
    // completely empty. Recover automatically without moving the time axis.
    if (anchoredPrice) {
      if (priceAxis.options().autoScale) anchoredPrice = false
      else if (
        !lockPrice() ||
        !visiblePriceOverlap(list, scale.getVisibleLogicalRange(), priceAxis.getVisibleRange())
      )
        fitPrice()
    }
    const lastY = yAt(list.at(-1).close)
    badge.hidden = prefs.lastStyle === -1 || lastY == null || lastY < 0 || lastY > height
    stamp.style.bottom = Math.max(34, el.clientHeight - height + 7) + 'px'
    badge.style.top = Math.max(16, Math.min(height - 16, lastY)) + 'px'
    const opts = visibleProfiles(s, symbol)
    profileMargin(opts)
    const structure = indicators.overlays.length
      ? structureMarkup(indicators.overlays, {
          xAt,
          yAt,
          width,
          height,
          spacing: spacing(),
          palette,
          stroke,
          box,
          text,
          svg,
          rows: list,
          reserved: studyObstacles(),
        })
      : ''
    const background =
      tradingSessions(s) +
      gapMarkers() +
      structure +
      research(s) +
      live(s, opts) +
      fills(s) +
      newsMarkers(
        s,
        {
          feed,
          minutes,
          base: s.base,
          times: ts,
          tf,
          through: api.now() + s.base - 1,
          range: scale.getVisibleLogicalRange(),
          xAt,
          yAt,
          spacing: spacing(),
          width,
          height,
          palette,
        },
        indicators.newsWick,
      )
    const origin = xAt(0),
      step = spacing()
    // Include both axes so price drags, replay autoscale and a linked pane
    // use the same path as a pan or wheel zoom.
    const viewport = [origin, step, lastY, yAt(list.at(-1).close + 1)]
    const moving = lastViewport && viewport.some((n, i) => n !== lastViewport[i])
    lastViewport = viewport
    drawings.begin(origin, step, width)
    let markup = ''
    const hidden = api.previewHide?.() ?? s.hide
    const plan = hidden ? null : activePlan()
    if (!hidden) {
      let selectedDrawing = ''
      s.drawings.forEach((saved, i) => {
        const d = api.preview?.(i) ?? saved
        if (isPosition(d.type) && !validPosition(d)) return
        if (opts?.hideManual && isProfile(d.type) && i !== api.selected()) return
        if (!visibleAt(d, tf) || d.symbol !== symbol || (drag?.index === i && !drag.copy)) return
        if (
          !['horizontal', 'hray', 'ray', 'extended', 'cross', 'fibtime', 'fan'].includes(d.type) &&
          !d.extendRight &&
          !isProfile(d.type) &&
          Math.max(d.a.t, d.b.t) < ts[0] &&
          !d.points?.some((p) => p.t >= ts[0])
        )
          return
        renderedDrawings[i] = d
        if (i === api.selected()) selectedDrawing = draw(d, i, plan)
        else drawings.add(d, i, draw)
      })
      markup += selectedDrawing
    }
    positionActions(plan)
    const selected = api.selected()
    showLevels(!hidden && (draft || (api.preview?.(selected) ?? s.drawings[selected])), preview)
    if (!hidden && draft) markup += draw(draft, -1)
    if (ruler) markup += dimensions(ruler, true)
    if (tool === 'selectBar' && picked != null && list[picked]) {
      const x = xAt(picked),
        t = list[picked].time
      markup +=
        box(x, 0, width, height, palette.accent + '15') +
        stroke(x, 0, x, height, palette.accent, 1.5)
      const left = Math.max(4, Math.min(width - 188, x + 5))
      markup +=
        box(left, height - 30, left + 184, height - 8, palette.accent) +
        text(
          left + 7,
          height - 15,
          canSeek(list[picked]) ? timeFormatter(t) : 'History only',
          labelInk(palette.accent),
        )
    }
    if (!hidden && isPath(tool) && draft)
      markup += text(12, height - 29, 'Double-click or press Enter to finish', palette.ink)
    const draggingView = navigation.dragging()
    const burst = performance.now() < burstUntil
    const fast = s.fastDrawingPreview === true
    drawings.paint(
      background,
      markup,
      (draggingView || ((fast || burst) && tool === 'cursor')) && !draft && !drag && !ruler
        ? { moving, draggingView, burst, fast, width, height, paper: palette.bg }
        : null,
    )
  }
  function refresh() {
    if (frame || disposed) return
    function paint() {
      cancelAnimationFrame(frame)
      clearTimeout(fallback)
      frame = 0
      render()
    }
    frame = requestAnimationFrame(paint)
    // WKWebView suspends animation frames under an occluded window.
    fallback = setTimeout(paint, 60)
  }
  scale.subscribeVisibleLogicalRangeChange(refresh)
  scale.subscribeSizeChange(() => {
    relayout()
    api.align()
  })
  // Read before and after the chart's own wheel handler. This respects
  // native trackpad deltas, spacing limits and forwarded drawing events.
  const zoomGestures = new WeakMap()
  function beginZoom(e) {
    if (!list.length || disposed) return
    if (e.type === 'wheel' || e.touches.length === 2) noteScroll()
    if (!lockPrice()) return
    let at = e
    if (e.type === 'touchmove') {
      if (e.touches.length !== 2) return
      const [a, b] = e.touches
      at = { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }
    } else if (!e.deltaY) return
    const { x, y } = pointerLocation(at)
    if (x < 0 || x >= width || y < 0 || y >= height) return
    zoomGestures.set(e, {
      range: priceAxis.getVisibleRange(),
      pivot: main.coordinateToPrice(y),
      spacing: scale.options().barSpacing,
    })
  }
  function finishZoom(e) {
    const gesture = zoomGestures.get(e)
    if (!gesture || disposed) return
    const { range, pivot, spacing } = gesture
    const next = scale.options().barSpacing
    if (spacing === next) return
    if (!range) return fitPrice()
    holdPrice(zoomPriceRange(range, pivot, spacing, next, instrumentInfo.tick))
  }
  for (const name of ['wheel', 'touchmove']) {
    plot.addEventListener(name, beginZoom, { capture: true, passive: true })
    plot.addEventListener(name, finishZoom, { passive: true })
  }
  // A wide transparent drawing target should not eat zoom on a trackpad.
  overlay.addEventListener(
    'wheel',
    (e) => {
      if (pointer || (e.ctrlKey && !api.keepIntervalRange?.())) return
      const canvas = plot.querySelector('canvas')
      if (!canvas) return
      const forwarded = new owner.WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: e.clientX,
        clientY: e.clientY,
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        shiftKey: e.shiftKey,
      })
      if (!canvas.dispatchEvent(forwarded)) e.preventDefault()
    },
    { passive: false },
  )
  el.addEventListener('wheel', refresh, { passive: true })

  function cancel() {
    hideActions()
    boxTap = null
    if (pointer && overlay.hasPointerCapture(pointer.id)) overlay.releasePointerCapture(pointer.id)
    pointer = draft = drag = picked = lastPointer = ruler = aiming = marginCursor = null
    guide()
    refresh()
  }
  const same = (a, b) => a.t === b.t && a.v === b.v && a.f === b.f
  const isPath = (type) => type === 'path' || type === 'pathline'
  const single = (type) =>
    sessionTool(type) ||
    ['horizontal', 'vertical', 'hray', 'cross', 'up', 'down', 'price', 'vwap'].includes(type)
  const freehand = (type) => type === 'brush' || type === 'highlighter'
  function finish() {
    if (!draft) return
    const d = draft,
      edit = drag
    cancel()
    if (edit && (edit.old !== api.state().drawings[edit.index] || !edit.moved || d === edit.old))
      return
    if (wickTool(d.type)) {
      d.wickVersion = 1
      if (d.type === 'hray') d.a = d.b = pinned(d.a)
      else if (!edit) d.b = pinned(d.b)
      else if (edit.handle === 'a' || edit.handle === 'b') d[edit.handle] = pinned(d[edit.handle])
    }
    if (d.points) {
      d.points = d.points.filter((p, i, a) => !i || !same(p, a[i - 1]))
      if (d.points.length < 2) return
      d.a = d.points[0]
      d.b = d.points.at(-1)
    }
    if (!edit && d.type === 'channel') {
      d.c = { t: d.a.t, v: snap(main.coordinateToPrice(yAt(d.a.v) - 50)) }
    }
    if (!edit && d.type === 'fibext') {
      d.c = { t: d.b.t, v: snap((d.a.v + d.b.v) / 2) }
    }
    if (!edit && d.type === 'callout') return api.text(d.a, symbol, d)
    if (edit?.copy) {
      delete d.planId
      delete d.planNotes
    }
    api.commit(d, edit?.copy ? undefined : edit?.index)
  }
  function resize(p, shifted) {
    const { basis: old, handle, start } = drag
    const dt = indexOf(p.t) - indexOf(start.t),
      dv = p.v - start.v
    const move = (q) => ({
      ...q,
      t: dt ? timeAt(indexOf(q.t) + dt) : q.t,
      v: freehand(old.type) ? q.v + dv : snap(q.v + dv),
    })
    if (isProfile(old.type) && !sessionTool(old.type) && dt) draft.profileFrame = tf
    if (handle === 'move') {
      if (dt && isPosition(old.type)) draft.planFrame = tf
      draft.a = move(old.a)
      draft.b = move(old.b)
      if (old.c) draft.c = move(old.c)
      if (old.points) draft.points = old.points.map(move)
    } else if (isPosition(old.type) && handle === 'entry') {
      draft = dragEntry(old, p, {
        dx: lastPointer.clientX - pointer.x,
        dy: lastPointer.clientY - pointer.y,
        indexOf,
        timeAt,
      })
    } else if (isPosition(old.type)) {
      const first = Math.min(old.a.t, old.b.t)
      draft = resizePlan(old, handle, p, timeAt(indexOf(first) + 1))
      if (handle === 'bx') draft.planFrame = tf
    } else if (handle === 'horizontal') {
      draft.a = draft.b = p
    } else if (handle.startsWith('p')) {
      const n = Number(handle.slice(1))
      if (shifted) p.v = old.points[n ? n - 1 : 1].v
      draft.points[n] = p
      draft.a = draft.points[0]
      draft.b = draft.points.at(-1)
    } else if (freehand(old.type)) {
      // Resize a freehand stroke using its opposite endpoint as a fixed anchor.
      const fixed = handle === 'a' ? old.b : old.a,
        origin = indexOf(fixed.t)
      const span = indexOf(old[handle].t) - origin,
        rise = old[handle].v - fixed.v
      draft.points = old.points.map((q) => ({
        ...q,
        t: span
          ? timeAt(origin + Math.round(((indexOf(q.t) - origin) * (indexOf(p.t) - origin)) / span))
          : q.t,
        v: rise ? fixed.v + ((q.v - fixed.v) * (p.v - fixed.v)) / rise : q.v,
      }))
      draft.points[handle === 'a' ? 0 : draft.points.length - 1] = p
      draft.a = draft.points[0]
      draft.b = draft.points.at(-1)
    } else {
      if (shifted && lineTool(old.type) && (handle === 'a' || handle === 'b'))
        p.v = old[handle === 'a' ? 'b' : 'a'].v
      if (handle === 'a' || handle === 'b' || handle === 'c') draft[handle] = p
      if (old.type === 'channel' && handle === 'a') {
        draft.c = { t: p.t, v: snap(old.c.v + p.v - old.a.v) }
      }
      if (handle === 'ax' || handle === 'ab') draft.a.t = p.t
      if (handle === 'ay' || handle === 'ba') draft.a.v = p.v
      if (handle === 'bx' || handle === 'ba') draft.b.t = p.t
      if (handle === 'by' || handle === 'ab') draft.b.v = p.v
    }
  }
  // Rulers belong to one plot and never enter the document or undo stack.
  // A click anchors, a second click pins. A drag pins on release.
  function clearOutside(e) {
    if (ruler && (!el.contains(e.target) || e.target.closest('.studies,.chart-trade,.pine-legend')))
      cancel()
  }
  document.addEventListener('pointerdown', clearOutside, true)
  function trackRuler(e) {
    if (pointer && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) >= 3)
      pointer.moved = true
    if (!pointer || pointer.moved) ruler.b = point(e)
    refresh()
  }
  function beginRuler(e, type) {
    hideActions()
    if (type === 'measure') api.deselect()
    else api.select(null)
    const a = point(e)
    ruler = { type: 'measure', a, b: a }
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY }
    if (e.isTrusted) overlay.setPointerCapture(e.pointerId)
    refresh()
  }
  let lastPointer, lastHit, lastTap, boxTap
  // The document may already have changed while the SVG awaits its next paint.
  function shapeAt(target) {
    const shape = target.closest('.shape')
    if (!shape || !overlay.contains(shape)) return null
    const index = Number(shape.dataset.index)
    const s = api.state(),
      d = s.drawings[index]
    return d && d === renderedDrawings[index] && d.symbol === symbol && !s.hide && visibleAt(d, tf)
      ? shape
      : null
  }
  // Keep the fill transparent to chart gestures. Only an unmoved tap can edit a box.
  function boxAt(e) {
    if (
      !plot.contains(e.target) ||
      api.state().hide ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey ||
      e.ctrlKey
    )
      return null
    const boxes = overlay.querySelectorAll('.gap-box:not(.locked) > rect:first-child')
    for (let i = boxes.length - 1; i >= 0; i--) {
      const { left, top, right, bottom } = boxes[i].getBoundingClientRect()
      if (e.clientX <= left || e.clientX >= right || e.clientY <= top || e.clientY >= bottom)
        continue
      const index = Number(boxes[i].parentNode.dataset.index)
      const d = api.state().drawings[index]
      if (d?.type === 'rect' && !d.fixed && d.symbol === symbol) return index
    }
    return null
  }
  const movedFromBox = (e) => Math.hypot(e.clientX - boxTap.x, e.clientY - boxTap.y) >= 4
  function shiftKey(e) {
    if (
      e.key === 'Shift' &&
      draft &&
      lastPointer &&
      !e.repeat &&
      (lineTool(draft.type) || isPath(draft.type))
    ) {
      extend(lastPointer, e.type === 'keydown')
      render()
    }
  }
  owner.addEventListener('keydown', shiftKey)
  owner.addEventListener('keyup', shiftKey)
  function extend(e, shifted = e.shiftKey) {
    if (!draft) return
    if (
      !drag &&
      pointer &&
      !freehand(draft.type) &&
      !isPath(draft.type) &&
      !isPosition(draft.type) &&
      Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 3 &&
      same(draft.a, draft.b)
    )
      return
    lastPointer = e
    const pen = freehand(draft.type)
    const origin = drag?.offset
    const location = origin ? { clientX: e.clientX - origin.dx, clientY: e.clientY - origin.dy } : e
    const p = point(location, !pen && drag?.handle !== 'move', pen && !drag)
    if (drag) {
      if (!drag.moved && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 3) return
      drag.moved = true
      resize(p, shifted)
    } else if (isPosition(draft.type)) {
      // A click places a complete bracket. Tiny pointer jitter cannot turn
      // it into a one-tick trade or move its entry.
      const movedX = e.clientX - pointer.x
      const movedY = Math.abs(e.clientY - pointer.y)
      const end = movedX >= 8 && p.t > draft.a.t ? p.t : pointer.end
      const size = movedY >= 8 ? point(e, false).v - draft.a.v : pointer.risk
      draft = startPlan(draft, end, size)
    } else {
      if (shifted && lineTool(draft.type)) p.v = draft.a.v
      if (shifted && isPath(draft.type)) p.v = draft.points.at(-2).v
      draft.b = p
      if (single(draft.type)) draft.a = p
      if (isPath(draft.type)) draft.points[draft.points.length - 1] = p
      if (freehand(draft.type) && !same(draft.points.at(-1), p)) {
        if (draft.points.length < 2000) draft.points.push(p)
        else draft.points[draft.points.length - 1] = p
      }
    }
    refresh()
  }
  el.addEventListener(
    'pointerdown',
    (e) => {
      boxTap = null
      if ((api.readOnly && !api.editDrawings) || e.target.closest('.trade-levels,.plan-actions'))
        return
      if (api.orderPick?.() && !pickKey()) return
      api.activate(symbol)
      if (
        e.button !== 0 ||
        e.ctrlKey ||
        pointer ||
        e.target.closest('.studies,.chart-trade,.pine-legend') ||
        !list.length
      )
        return
      lastHit = null
      const type = api.tool()
      const { i, x, y } = pointerLocation(e)
      if (x < 0 || y < 0 || x > width || y > height) {
        if (displayedPlan) {
          hideActions()
          api.select(null)
        }
        return
      }
      hideActions()
      if (pickKey()) {
        e.preventDefault()
        e.stopPropagation()
        const value = orderPickPrice(symbol, main, y)
        if (value != null) api.pickLevel(value)
        aiming = null
        guide()
        return
      }
      const target = drawings.target(e)
      const shape = shapeAt(target)
      if (shape && target !== e.target) e.stopPropagation()
      if (ruler?.done) cancel()
      if (
        ruler ||
        type === 'measure' ||
        (type === 'cursor' && e.shiftKey && !e.altKey && !target.closest('[data-handle]'))
      ) {
        e.preventDefault()
        e.stopPropagation()
        if (ruler) {
          trackRuler(e)
          ruler.done = true
        } else beginRuler(e, type)
        return
      }
      if (type === 'cursor') {
        const index = Number(shape?.dataset.index),
          old = api.state().drawings[index]
        if (!old || old.symbol !== symbol) {
          lastTap = null
          const box = boxAt(e)
          if (box != null) {
            if (isPosition(api.state().drawings[api.selected()]?.type)) api.select(null)
            boxTap = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              index: box,
              drawing: api.state().drawings[box],
              edit: api.selected() === box,
            }
            return
          }
          api.select(null)
          return
        }
        api.select(index)
        const isText = !!target.closest('.caption') || old.type === 'text'
        lastHit = { index, old, isText }
        if (old.fixed) return
        const edge = target.closest('[data-edge]')?.dataset.edge
        const offset = isText
          ? null
          : nearestHandle(shape.querySelectorAll('[data-handle]'), x - drawings.offset(shape), y) ||
            (edge ? { id: edge, dx: 0, dy: y - yAt(pricePlan(old)[edge]) } : null)
        // Both times can map to one candle after zooming out. Split the
        // shared hit area so either end can be extended without moving the other.
        if (offset?.id === 'entry' && offset.dx > 0 && indexOf(old.a.t) === indexOf(old.b.t))
          offset.id = 'bx'
        drag = {
          editOnClick: !e.altKey && !e.shiftKey && (isText || directLabel(old.type)),
          copy: e.altKey,
          offset: e.altKey || offset?.id === 'move' ? null : offset,
          index,
          old,
          basis: anchors.legacy(old, api.now()),
          start: point(e, false),
          handle: e.altKey ? 'move' : offset?.id || 'move',
        }
        draft = structuredClone(drag.basis)
      } else {
        e.preventDefault()
        if (type === 'selectBar') {
          if (canSeek(list[i])) api.seek(list[i].time, tf)
          return
        }
        const p = point(e, !freehand(type), freehand(type))
        if (type === 'text') return api.text(p, symbol)
        if (draft && type !== draft.type) cancel()
        if (draft && !isPath(type)) {
          extend(e)
          finish()
          return
        }
        if (!draft) {
          const first = wickTool(type) ? pinned(p) : p
          draft = { ...api.toolStyle(type), symbol, type, a: first, b: first }
          if (type === 'rect') draft.middle ??= true
          if (isProfile(type)) draft.profileFrame = tf
          if (type === 'up' || type === 'down')
            draft.color ??= type === 'up' ? palette.gain : palette.loss
          if (freehand(type)) draft.points = [p]
          if (isPath(type)) {
            draft.points = [p, p]
            overlay.focus({ preventScroll: true })
          }
        } else {
          extend(e)
          if (draft.points.length >= 500) return finish()
          draft.points.push(p)
        }
      }
      overlay.focus({ preventScroll: true })
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY }
      if (!drag && isPosition(type)) {
        const span = Math.max(
          1,
          Math.floor(Math.min(140, width * 0.25, Math.max(40, width - x - 12)) / spacing()),
        )
        pointer.end = timeAt(i + span)
        const depth = Math.max(20, Math.min(85, height * 0.12, y - 10, height - y - 10))
        pointer.risk = Math.abs(main.coordinateToPrice(y + depth) - main.coordinateToPrice(y))
        draft = startPlan({ ...draft, planFrame: tf }, pointer.end, pointer.risk)
      }
      if (e.isTrusted) overlay.setPointerCapture(e.pointerId)
      if (isPosition(draft?.type)) {
        aiming = e
        placementGuide(e)
      }
      e.preventDefault()
      refresh()
    },
    true,
  )
  overlay.setAttribute('tabindex', '-1')
  el.addEventListener('pointermove', (e) => {
    // Axis movement has no candle to hover. Don't recompute the quote,
    // indicators and linked cursor at the device's raw event rate.
    if (navigation.onAxis(e)) return
    if (!e.buttons && !navigation.dragging()) drawings.resumeHover()
    if (boxTap?.id === e.pointerId && movedFromBox(e)) boxTap = null
    if (pointer && e.pointerId !== pointer.id) return
    hoverAt(e)
    if (ruler && !ruler.done) trackRuler(e)
    else if (api.tool() === 'selectBar') {
      picked = pointerLocation(e).i
      refresh()
    } else if (draft) extend(e)
    else if (e.buttons) refresh()
    if (list.length && (pickKey() || isPosition(api.tool()) || isPosition(draft?.type))) {
      aiming = e
      placementGuide(e)
    }
  })
  el.addEventListener('pointerleave', () => {
    boxTap = null
    picked = null
    aiming = marginCursor = null
    if (!tradeDrag) guide()
    if (!disposed) {
      sync(null)
      api.flowHover?.(symbol, null)
      api.sync(symbol, null)
    }
    refresh()
  })
  el.addEventListener('pointerup', (e) => {
    if (boxTap?.id === e.pointerId) {
      const { index, drawing, edit } = boxTap
      const moved = movedFromBox(e)
      boxTap = null
      if (
        !moved &&
        api.tool() === 'cursor' &&
        api.state().drawings[index] === drawing &&
        boxAt(e) === index
      ) {
        overlay.focus({ preventScroll: true })
        api.select(index)
        if (edit) api.editText(index)
      }
      return
    }
    if (!pointer || e.pointerId !== pointer.id) return
    if (ruler) {
      trackRuler(e)
      ruler.done = !!pointer.moved
      pointer = null
      return
    }
    extend(e)
    pointer = null
    if (!draft) return
    if (drag && !drag.moved && !drag.copy && api.state().drawings[drag.index] === drag.old) {
      // WebKit can lose a native double-click when the SVG is redrawn
      // between taps. Keep the logical object as the double-click target.
      const { index, old, editOnClick } = drag
      const twice =
        !lastHit?.isText &&
        old === lastTap?.old &&
        e.timeStamp - lastTap.t < 400 &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 4
      cancel()
      lastTap =
        twice || lastHit?.isText ? null : { old, x: e.clientX, y: e.clientY, t: e.timeStamp }
      if (twice) api.edit(index)
      else if (editOnClick) api.editText(index)
      return
    }
    lastTap = null
    if (
      drag ||
      single(draft.type) ||
      isPosition(draft.type) ||
      freehand(draft.type) ||
      (!isPath(draft.type) && !same(draft.a, draft.b))
    )
      finish()
  })
  el.addEventListener('pointercancel', cancel)
  overlay.addEventListener('lostpointercapture', (e) => {
    if (pointer?.id === e.pointerId) cancel()
  })
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && isPath(draft?.type)) {
      e.preventDefault()
      e.stopPropagation()
      finish()
    }
  })
  function zoom(factor) {
    const range = scale.getVisibleLogicalRange()
    if (!range || !ts.length) return
    // Keep the live candle in place, or the center if viewing older history.
    const last = ts.length - 1
    const pivot = last >= range.from && last <= range.to ? last : (range.from + range.to) / 2
    const spacing = scale.options().barSpacing
    // A coarse chart linked to a short interval can already exceed 70px
    // per candle. Let it zoom all the way to the chart's two-bar limit.
    const ratio = spacing / Math.max(0.3, Math.min(chart.paneSize().width / 2, spacing * factor))
    if (lockPrice()) {
      const prices = priceAxis.getVisibleRange()
      if (prices)
        holdPrice(
          zoomPriceRange(
            prices,
            (prices.from + prices.to) / 2,
            spacing,
            spacing / ratio,
            instrumentInfo.tick,
          ),
        )
    }
    // The chart applies a requested logical range on its next layout pass.
    // Publish the resolved span exactly as we do for a trackpad zoom.
    wheelUntil = performance.now() + 240
    scale.setVisibleLogicalRange({
      from: pivot + (range.from - pivot - 0.5) * ratio + 0.5,
      to: pivot + (range.to - pivot + 0.5) * ratio - 0.5,
    })
    refresh()
  }
  function resetView() {
    previousSpace = ''
    reserved = 0
    wheelUntil = performance.now() + 240
    fitTape(true)
    fitPrice()
    refresh()
  }
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    if (e.target.closest('.plan-actions')) return
    if (api.readOnly && !api.editDrawings) return
    if (api.orderPick?.()) {
      api.deselect()
      return
    }
    if (!list.length) return
    lastTap = null
    if (draft || ruler) return api.deselect()
    if (api.tool() !== 'cursor') api.deselect()
    api.activate(symbol)
    const shape = shapeAt(drawings.target(e))
    const index = shape ? +shape.dataset.index : null
    api.select(index)
    const { x, y } = pointerLocation(e)
    const p = x >= 0 && x < width && y >= 0 && y < height ? point(e, false) : null
    api.contextMenu({ x: e.clientX, y: e.clientY, symbol, index, p, reset: resetView })
  })
  el.addEventListener('dblclick', (e) => {
    if (e.target.closest('.plan-actions')) return
    const target = drawings.target(e)
    if (target.closest('.plot')) {
      const { x, y } = pointerLocation(e)
      if (x >= width && y < height) return fitPrice()
    }
    if (api.readOnly && !api.editDrawings) return resetView()
    if (ruler || e.shiftKey || (!api.reviewFills && document.querySelector('dialog[open]'))) return
    if (api.tool() === 'cursor' && !pickKey()) {
      const index = boxAt(e)
      if (index != null) {
        if (document.querySelector('#inlineLabel')) return
        api.select(index)
        return api.editText(index)
      }
    }
    if (document.querySelector('#inlineLabel') && !target.closest('.caption') && !lastHit?.isText)
      document.querySelector('#inlineCaption').blur()
    if (isPath(draft?.type)) return finish()
    if (api.tool() === 'cursor') {
      const shape = shapeAt(target)
      if (shape) {
        const i = +shape.dataset.index,
          d = api.state().drawings[i]
        if (d && !d.fixed && (d.type === 'text' || target.closest('.caption')))
          return api.editText(i)
        return api.edit(i)
      }
      if (
        e.target === overlay &&
        !api.state().hide &&
        lastHit &&
        api.state().drawings[lastHit.index] === lastHit.old
      )
        return lastHit.isText && !lastHit.old.fixed
          ? api.editText(lastHit.index)
          : api.edit(lastHit.index)
    }
    if (e.target.closest('.studies,.chart-trade,.pine-legend') || api.tool() !== 'cursor') return
    resetView()
  })
  return {
    el,
    update,
    countdown: updateCountdown,
    sync,
    follow,
    rangeInfo,
    preserveRangeOnResize: (linked) => scale.applyOptions({ lockVisibleTimeRangeOnResize: linked }),
    runPine: pine.run,
    editorAnchor,
    journalShortcut,
    previewAppearance,
    zoom,
    resetView,
    fitPrice,
    holdPrice,
    refresh,
    cancel,
    destroy() {
      document.fonts?.removeEventListener('loadingdone', fontsReady)
      disposed = true
      navigation.stop()
      drawings.destroy()
      hideActions()
      document.removeEventListener('pointerdown', clearOutside, true)
      paneObserver.disconnect()
      destroyLegend()
      screenObserver?.disconnect()
      owner.removeEventListener('resize', sizeDetached)
      observer?.disconnect()
      clearTimeout(fallback)
      cancelAnimationFrame(frame)
      owner.removeEventListener('keydown', shiftKey)
      owner.removeEventListener('keyup', shiftKey)
      owner.removeEventListener('pointerup', release, true)
      owner.removeEventListener('pointercancel', release, true)
      owner.removeEventListener('blur', release)
      tapeStudy?.destroy()
      pine.destroy()
      indicators.destroy()
      chart.remove()
      el.remove()
    },
  }
}
