import { bucket, lower, series, gapLimit, orderExits } from './engine.js'
import { market, formatPrice, providerCredit, snapPrice } from './markets.js'
import { fadedReader, showFadedOutcome } from './faded-outcome.js'
import { fadedSummary } from './faded-performance.js'
import { calendarDay, journalFeed } from './history.js'
import { setupView, setupCandles } from './journal-setup.js'
import { label, frames } from './chart.js'
import { spreadLabels } from './order-levels.js'
import { light, night, paletteFor, themeKey } from './preferences.js'
import { escapeHtml } from './markup.js'

// The storage resolution and the timeframe used to enter are independent.
export function reviewFrame(t, base, fallback) {
  const saved = t.journal?.tf || fallback
  if (Number.isSafeInteger(saved) && saved >= base) return saved
  const span = t.end - t.start
  return frames.find((n) => n >= Math.max(60, base) && n >= span / 26) || frames.at(-1)
}

// The paired replay clock also advances on the other symbol's prints. Market
// orders on those instants use the last visible mark of the traded symbol.
export function reviewBounds(t, base, data, source = t.journal?.source) {
  const first = lower(data, t.start + 1, 6) - 1
  const last = lower(data, t.end + 1, 6) - 1
  const lag = source?.startsWith('pair-') ? gapLimit(base) : base - 1
  if (first < 0 || last < first || t.start - data[first * 6] > lag || t.end - data[last * 6] > lag)
    return null
  return { first, last, entryBar: data[first * 6], exitBar: data[last * 6] }
}

export function previewCandles(t, base, data, source, fallback) {
  if (!data?.length) return null
  const step = reviewFrame(t, base, fallback)
  const bounds = reviewBounds(t, base, data, source)
  if (!bounds) return null
  const size = Math.ceil((t.end - bounds.entryBar) / step) + 52
  const rows = series(data, t.end, step, size, t.symbol)
  const first = rows.findIndex((b) => b.time === bucket(bounds.entryBar, step, t.symbol))
  if (first < 0) return null
  const count = rows.length - first
  const entry = Math.min(first, Math.max(12, Math.min(42, 34 - count)))
  return { candles: rows.slice(first - entry), entry, step }
}

const validPrice = (v) => Number.isFinite(v) && v > 0

// A closed trade's stop can already have been trailed or removed. The entry
// snapshot wins. Older orders stored distances, sometimes pinned to a trigger.
// Never use the exit, a later drawing or a candle extreme as a missing bracket.
function previewLevels(t, planned) {
  if (planned) return { entry: t.entry, stop: t.stop, target: t.target }
  const snapshot = t.journal ?? t.entryView
  const entry = [t.journal?.entryPrice, t.entryView?.price, t.entry].find(validPrice)
  // A weighted average from scale-ins isn't an execution price.
  const canUseDistances =
    validPrice(entry) &&
    entry === t.entry &&
    snapPrice(t.symbol, entry) === entry &&
    !(t.journal?.entryQty < t.qty) &&
    [1, -1].includes(t.dir)
  const distances = canUseDistances ? orderExits(t, entry) : {}
  return {
    entry,
    stop: [snapshot?.initialStop, validPrice(t.sl) && distances.stop, t.stop].find(validPrice),
    target: [snapshot?.initialTarget, validPrice(t.tp) && distances.target, t.target].find(
      validPrice,
    ),
    exit: t.exit,
  }
}

function fixedChart(dark) {
  const up = dark ? '#69dfbc' : '#068269'
  const down = dark ? '#ff8780' : '#d3454c'
  return {
    dark,
    gridH: true,
    gridV: true,
    borders: false,
    showWicks: true,
    candleStyle: 'candles',
    [themeKey({ dark })]: {
      bg: dark ? '#151719' : '#fafbfc',
      grid: dark ? '#282c30' : '#e8ebee',
      axis: dark ? '#a4abb4' : '#596572',
      ink: dark ? '#eef1f4' : '#212934',
      amber: dark ? '#ffd18b' : '#945707',
      up,
      down,
      wickUp: up,
      wickDown: down,
      gain: up,
      loss: down,
    },
  }
}

function luminance(color) {
  const rgb = Number.parseInt(String(color).slice(1, 7), 16)
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return (
    0.2126 * linear((rgb >> 16) / 255) +
    0.7152 * linear(((rgb >> 8) & 255) / 255) +
    0.0722 * linear((rgb & 255) / 255)
  )
}

// Snapshots own the interval, prices and drawings. Both the SVG and the full
// review chart get a fresh palette from the session being inspected.
export function journalChart(item, theme) {
  const fixed = theme === 'dark' || theme === 'light'
  const view = fixed ? fixedChart(theme === 'dark') : item
  const { dark, gridH, gridV, borders, showWicks, candleStyle } = view
  const p = paletteFor(view)
  if (!fixed) {
    // A custom background can invert the chart's nominal light/dark mode.
    const bg = luminance(p.bg)
    const readable = (color) => {
      const fg = luminance(color)
      return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5
    }
    const fallback = readable('#000000') ? light : night
    for (const key of ['axis', 'ink', 'gain', 'loss', 'amber']) {
      if (readable(p[key])) continue
      p[key] = readable(fallback[key]) ? fallback[key] : fallback === light ? '#000000' : '#ffffff'
    }
  }
  return { dark, gridH, gridV, borders, showWicks, candleStyle, [themeKey(view)]: p }
}

// Keep the full tape up to the exit (or the decision for a plan). Combine
// dense bars as OHLC so each visible body and wick still has room to render.
function thumbnailBars(preview, cutoff) {
  const rows = []
  let entry = 0
  const source = Array.isArray(preview.candles) ? preview.candles : []
  for (const [i, b] of source.entries()) {
    if (Number.isFinite(cutoff) && b?.time > cutoff) break
    if (!b || ![b.open, b.high, b.low, b.close].every(validPrice)) continue
    if (i < preview.entry) entry++
    rows.push(b)
  }
  if (rows.length <= 38) return { bars: rows, entry }
  const bars = []
  const column = (i) => Math.floor((i * 38) / rows.length)
  rows.forEach((b, i) => {
    const bar = bars[column(i)]
    if (!bar) bars.push({ ...b })
    else {
      bar.high = Math.max(bar.high, b.high)
      bar.low = Math.min(bar.low, b.low)
      bar.close = b.close
    }
  })
  return { bars, entry: column(entry), grouped: true }
}

function candle(b, cx, width, y, p, view) {
  const up = b.close >= b.open
  const hollow = view.candleStyle === 'hollow'
  const border = hollow || (view.borders ?? !view.dark)
  const wick =
    view.showWicks === false
      ? ''
      : `<path stroke="${up ? p.wickUp : p.wickDown}" stroke-width="1.45" d="M${cx} ${y(b.high)}V${y(b.low)}"/>`
  const top = y(Math.max(b.open, b.close))
  const height = Math.max(1.6, +Math.abs(y(b.open) - y(b.close)).toFixed(3))
  return `${wick}<rect x="${cx - width / 2}" y="${top}" width="${width}" height="${height}" rx=".65" fill="${up ? (hollow ? p.bg : p.up) : p.down}" stroke="${border ? (up ? p.borderUp : p.borderDown) : 'none'}"/>`
}

export function previewSvg(
  t,
  preview,
  item = t.journal?.chart ?? t.entryView?.chart ?? {},
  appearance,
) {
  preview ??= { step: t.journal?.tf || item.tf?.[t.symbol] || t.journal?.base || item.base }
  const { planned, step } = preview
  const view = journalChart(item, appearance?.previewTheme)
  const p = view[themeKey(view)]
  for (const key of Object.keys(p)) p[key] = escapeHtml(p[key])
  const {
    bars,
    entry: index,
    grouped,
  } = thumbnailBars(preview, planned ? t.start : (t.end ?? t.start))
  const { entry, stop, target, exit } = previewLevels(t, planned)
  const levels = appearance?.levels !== false
  const credit = providerCredit(t.journal?.source || item.source)
  const frame = Number.isSafeInteger(step) && step > 0 ? label(step) : ''
  const kind = planned ? (t.status && t.status !== 'faded' ? 'Plan' : 'Faded') : 'Taken'
  const rows = [
    { name: 'TP', value: target, color: p.gain, zone: 'reward', side: t.dir },
    { name: planned ? 'Plan' : 'Entry', value: entry, color: p.ink },
    { name: 'Exit', value: exit, color: p.amber },
    { name: 'SL', value: stop, color: p.loss, zone: 'risk', side: -t.dir },
  ].filter((r) => validPrice(r.value) && (levels || !r.zone))
  const prices = rows.map((r) => r.value)
  for (const b of bars) prices.push(b.high, b.low, b.open, b.close)
  const low = prices.length ? Math.min(...prices) : 0
  const high = prices.length ? Math.max(...prices) : 0
  const span = Math.max(market(t.symbol).tick * 4, high - low)
  const y = (v) => +(94 + ((low + (high - low) / 2 - v) / span) * 148).toFixed(3)

  // Reserve some space to the right of short and same-candle trades. A box
  // projects the saved bracket, while markers stay on the actual fill bars.
  const right = levels ? 305 : 481
  const entryLimit = levels ? right * 0.68 : right
  const last = bars.length - 1
  const first = planned ? last : Math.min(index, last)
  const dx = Math.min(20, (right - 32) / Math.max(1, last), (entryLimit - 16) / Math.max(1, first))
  const start = Math.round(Math.min(entryLimit - first * dx, (right - last * dx) / 2))
  const x = (i) => Math.round(start + i * dx)
  const xe = bars.length ? x(first) : Math.round(right * 0.28)
  const xx = bars.length ? x(last) : t.start === t.end ? xe : right - 22
  const width = Math.max(3, Math.round(dx * 0.65))
  const price = (v) => formatPrice(t.symbol, v)
  const description = rows.map((r) => r.name + ' ' + price(r.value)).join(', ')
  const caption = bars.length
    ? frame + (grouped ? ' · grouped' : '')
    : preview.loading
      ? 'Loading candles…'
      : 'No candles'
  const grid = [
    ...(view.gridH ? [36, 76, 116, 156].map((py) => `M0 ${py}H${right}`) : []),
    ...(view.gridV ? [1, 2, 3, 4].map((i) => `M${(right * i) / 5} 0V200`) : []),
  ]
  let boxes = ''
  for (const row of rows) {
    row.y = y(row.value)
    if (!row.zone || !validPrice(entry)) continue
    // A legacy stop moved through breakeven is a level, never downside risk.
    if (!((row.value - entry) * row.side > 0)) {
      row.color = p.axis
      continue
    }
    const top = Math.min(y(entry), row.y)
    const height = +Math.abs(y(entry) - row.y).toFixed(3)
    boxes += `<rect data-zone="${row.zone}" x="${xe}" y="${top}" width="${right - xe}" height="${height}" fill="${row.color}" fill-opacity="${planned ? '.09' : '.19'}" stroke="${row.color}" stroke-opacity=".65"${planned ? ' stroke-dasharray="5 4"' : ''}/>`
  }

  // Fan out the labels independently of their exact price coordinates, even
  // when the exit equals TP, SL or entry. Keep the footer clear for attribution.
  const guides = levels
    ? spreadLabels(rows, 176)
        .map(({ name, value, color, y, center }) => {
          const pos = center + 3
          const text = price(value)
          const size = Math.min(17, 152 / text.length)
          const left = name === 'Exit' ? xx : xe
          return `<g data-level="${name}" data-price="${value}"${planned ? ` data-planned="${name}"` : ''}>
      <path d="M${left} ${y}H${right}L332 ${pos}" stroke="${color}" stroke-width="1.5" stroke-opacity=".85" fill="none"${planned || name === 'Exit' ? ' stroke-dasharray="5 4"' : ''}/>
      <rect x="332" y="${pos - 12}" width="158" height="24" rx="5" fill="${color}" fill-opacity=".09"/>
      <text x="340" y="${pos + 5.5}" fill="${color}" font-size="16" font-weight="650">${name}</text>
      <text x="482" y="${pos + 5.5}" fill="${color}" font-size="${size}" font-weight="550" text-anchor="end">${text}</text>
    </g>`
        })
        .join('')
    : ''
  function marker(name, value, cx, color, radius) {
    if (planned || !validPrice(value)) return ''
    return `<g data-fill="${name}" data-price="${value}"><circle cx="${cx}" cy="${y(value)}" r="${radius}" fill="${color}" stroke="${p.bg}" stroke-width="2"/></g>`
  }
  const same = validPrice(entry) && validPrice(exit) && Math.hypot(xe - xx, y(entry) - y(exit)) < 12
  let missing = ''
  if (levels && validPrice(entry)) {
    if (!validPrice(stop)) missing = validPrice(target) ? 'No saved SL' : 'No saved bracket'
    else if (!validPrice(target)) missing = 'No saved TP'
  }
  const footer = [planned && kind, caption, missing].filter(Boolean).join(' · ')
  const footerSize = credit && footer ? Math.min(15, 320 / footer.length) : 15
  return `<svg viewBox="0 0 498 200" data-frame="${frame ? step : ''}" data-kind="${kind}" role="img" aria-label="${kind}, ${caption}, ${description}" font-family="Inter, system-ui, sans-serif" font-variant-numeric="tabular-nums">
    <rect width="498" height="200" fill="${p.bg}"/>
    <path d="${grid.join('')}" stroke="${p.grid}" fill="none"/>
    ${boxes}
    ${bars.map((b, i) => candle(b, x(i), width, y, p, view)).join('')}
    ${guides}
    ${marker('Entry', entry, xe, p.ink, same ? 8 : 5.5)}
    ${marker('Exit', exit, xx, p.amber, same ? 4 : 5.5)}
    <text x="12" y="193" font-size="${footerSize}" font-weight="550" fill="${p.axis}">${footer}</text>
    ${credit ? `<text x="486" y="193" text-anchor="end" fill="${p.axis}" font-size="12">${credit}</text>` : ''}
  </svg>`
}

export function setupSvg(p, item, appearance, { candles = p.candles, loading = false } = {}) {
  return previewSvg(
    { ...p, start: p.at },
    { candles, step: p.journal.tf, planned: true, loading },
    item,
    appearance,
  )
}

export function setupThumbnail(p, item, appearance) {
  if (p.candles?.length) return `<span class="jt-preview">${setupSvg(p, item, appearance)}</span>`
  const key = p.planIndex != null ? 'plan' : 'faded'
  return `<span class="jt-preview" data-setup-preview="${key}" data-row="${p.planIndex ?? p.fadedIndex}">Loading chart…</span>`
}

// Keep archive reads local to the visible cards. A saved decision or exit
// already has its own snapshot. Only read missing or re-anchored pictures.
export function previewReader(catalog) {
  let cache
  return async (p, item, appearance) => {
    let candles = p.candles
    if (!candles?.length && catalog) {
      try {
        const source = p.journal.source || item.source
        const base = p.journal.base || item.base
        const key = [source, p.symbol, base, calendarDay(p.at)].join('/')
        if (cache?.key !== key)
          cache = { key, data: await journalFeed(catalog, p.symbol, base, p.at, p.at, source) }
        candles = setupCandles(p, cache.data)
      } catch {
        // A removed market still has its saved levels, never substitute other bars.
      }
    }
    return setupSvg(p, item, appearance, { candles })
  }
}

// The Faded filter needs all outcomes, including cards below the fold. Use
// the same serial reader for both cards and totals. Other views stay lazy.
export function watchPreviews(root, item, catalog, appearance = {}) {
  let cache,
    busy = false,
    disposed = false
  const pending = new Set()
  const readFaded = fadedReader(catalog)
  const readSetup = previewReader(catalog)
  const publishSummary = () => {
    if (summary && !pending.size) summary.innerHTML = fadedSummary(estimates, item.hidePL)
  }
  const summary = root.querySelector('[data-faded-summary]')
  const estimates = []
  async function draw() {
    if (busy) return
    busy = true
    try {
      while (pending.size && !disposed) {
        const node = pending.values().next().value
        pending.delete(node)
        if (node.dataset.setupPreview) {
          const list = node.dataset.setupPreview === 'plan' ? item.positionPlans : item.fadedSetups
          const setup = list?.[Number(node.dataset.row)]
          if (setup) {
            const svg = await readSetup(setupView(item, setup), item, appearance)
            if (disposed) return
            if (node.isConnected) node.innerHTML = svg
          }
          publishSummary()
          continue
        }
        if (node.dataset.checkFaded != null) {
          const setup = item.fadedSetups?.[Number(node.dataset.checkFaded)]
          if (setup && node.dataset.outcome === 'loading') {
            const estimate = await showFadedOutcome(node, setup, item, readFaded, () => disposed)
            if (disposed || !node.isConnected) return
            if (summary) {
              estimates.push(estimate)
              publishSummary()
            }
          }
          continue
        }
        const t = item.account.trades[Number(node.dataset.preview)]
        const base = t.journal?.base || item.base
        let preview
        try {
          const source = t.journal?.source || item.source
          const key = [source, t.symbol, base, calendarDay(t.start), calendarDay(t.end)].join('/')
          let data = t.journal?.bars
          if (!data?.length) {
            if (cache?.key !== key)
              cache = {
                key,
                data: await journalFeed(catalog, t.symbol, base, t.start, t.end, source),
              }
            data = cache.data
          }
          if (disposed || !node.isConnected) return
          preview = previewCandles(t, base, data, source, item.tf?.[t.symbol])
        } catch {
          // Local history can be removed. The journal's own prices still apply.
        }
        if (disposed || !node.isConnected) return
        node.innerHTML = previewSvg(t, preview, item, appearance)
      }
    } finally {
      busy = false
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) pending.add(target)
        else {
          pending.delete(target)
          if (target.firstElementChild) target.textContent = 'Loading chart…'
        }
      }
      draw()
    },
    { root: root.querySelector('.ses-scroll'), rootMargin: '250px' },
  )
  for (const el of root.querySelectorAll(
    '[data-preview], [data-check-faded], [data-setup-preview]',
  )) {
    if (summary) pending.add(el)
    else observer.observe(el)
  }
  if (summary) draw()
  return () => {
    disposed = true
    observer.disconnect()
    pending.clear()
    cache = null
  }
}
