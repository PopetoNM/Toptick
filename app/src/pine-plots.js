import { customSeriesDefaultOptions } from 'lightweight-charts'
import { market } from './markets.js'

const valid = (v) => Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER
const marker = (p) => p.style === 'plotshape' || p.style === 'plotchar'
const bars = (p) => p.style === 'histogram' || p.style === 'columns'
const step = (p) => p.style === 'stepline'
const broken = (p) => p?.style === 'linebr'

// Resolve fills within their two source plots' pane, including two forced overlays.
function selectPlots(result, overlay) {
  const local = result.plots.filter(
    (p) => p.style !== 'fill' && !!(result.overlay || p.forceOverlay) === overlay,
  )
  if (!local.length) return []
  const byName = new Map(local.map((p, index) => [p.title, index]))
  for (const p of result.plots) {
    if (p.style !== 'fill') continue
    const a = byName.get(p.plot1),
      b = byName.get(p.plot2)
    if (a != null && b != null) local.push({ ...p, a, b })
  }
  return local.map((p, index) => ({
    ...p,
    index,
    offset: Math.trunc(p.offset || 0),
    base: valid(p.histbase) ? p.histbase : 0,
    width: Math.min(4, Math.max(1, p.linewidth || 1)),
    location: String(p.location || 'AboveBar').toLowerCase(),
    shape: String(p.shape || 'shape_xcross').replace(/^shape_/, ''),
  }))
}

function sample(plot, source, row, overlay) {
  const value = plot.values?.[source]
  if (!valid(value) || plot.style === 'fill') return null
  if (!marker(plot) || plot.location === 'absolute') return value
  if (!value) return null
  // A relative signal belongs to the destination candle, even with an offset.
  if (overlay && plot.location === 'abovebar') return row.high
  if (overlay && plot.location === 'belowbar') return row.low
  return true // pinned to a pane edge, never a price
}

// A single custom series gives the whole study one native price scale and one
// update per candle. Keep the actual extrema, including area/histogram bases.
// Only allocate new arrays for changed bars, even when Pine returns a full window.
function pointAt(plots, rows, index, overlay, old) {
  const row = rows[index]
  let point = old?.time === row.time ? old : null
  for (const p of plots) {
    const source = index - p.offset
    const value = source >= 0 && source < rows.length ? sample(p, source, row, overlay) : null
    const color = p.colors?.[source] ?? p.color
    if (point && point.values[p.index] === value && point.colors[p.index] === color) continue
    if (!point || point === old) {
      point = {
        time: row.time,
        index,
        values: point?.values.slice() ?? [],
        colors: point?.colors.slice() ?? [],
      }
    }
    point.values[p.index] = value
    point.colors[p.index] = color
  }
  if (point === old) return old
  let low = Infinity,
    high = -Infinity,
    price,
    pinned = false
  for (const p of plots) {
    const value = point.values[p.index]
    if (value === true) pinned = true
    if (!valid(value)) continue
    low = Math.min(low, value)
    high = Math.max(high, value)
    if (bars(p) || p.style === 'area') {
      low = Math.min(low, p.base)
      high = Math.max(high, p.base)
    }
    if (!marker(p) && p.style !== 'hline' && price == null) {
      price = value
      point.color = point.colors[p.index]
    }
  }
  if (high !== -Infinity) point.range = [low, high, price ?? high]
  // v5 omits whitespace from the renderer. A pinned-only row needs a
  // placeholder for drawing, excluded from the visible price range below.
  else if (pinned) point.range = [0]
  return point
}

function pen(ctx, p) {
  ctx.lineWidth = p.width
  const style = String(p.linestyle || '')
  ctx.setLineDash(style.endsWith('dashed') ? [5, 4] : style.endsWith('dotted') ? [1, 3] : [])
}

// Batch equal-color segments into one path. Closing the entire band at once
// avoids seams between adjacent translucent tiles on high-DPI displays.
function trace(ctx, points, p, a, b, y, baseline) {
  const fill = b != null || baseline != null
  const upper = (i) => y(points[i].values[a.index])
  const lower = (i) => (b ? y(points[i].values[b.index]) : baseline)
  let run = [],
    ink
  if (!fill) pen(ctx, p)
  function flush() {
    if (run.length < 2) return
    const first = run[0]
    ctx.beginPath()
    ctx.moveTo(points[first].x, upper(first))
    for (let k = 1; k < run.length; k++) {
      const i = run[k],
        x = points[i].x
      if (step(a)) ctx.lineTo(x, upper(run[k - 1]))
      ctx.lineTo(x, upper(i))
    }
    if (fill) {
      for (let k = run.length - 1; k >= 0; k--) {
        const i = run[k],
          x = points[i].x
        ctx.lineTo(x, lower(i))
        if (b && step(b) && k) ctx.lineTo(x, lower(run[k - 1]))
      }
      ctx.closePath()
      ctx.fillStyle = ink
      ctx.fill('evenodd')
    } else {
      ctx.strokeStyle = ink
      ctx.stroke()
    }
  }
  const split = broken(a) || broken(b)
  for (let i = 0; i < points.length; i++) {
    const point = points[i]
    if (!valid(point.values[a.index]) || (b && !valid(point.values[b.index]))) continue
    const color = point.colors[p.index]
    const prev = run.at(-1)
    if (prev != null && split && point.index !== points[prev].index + 1) {
      flush()
      run = []
    } else if (run.length > 1 && color !== ink) {
      flush()
      run = [prev]
    }
    ink = color
    run.push(i)
  }
  flush()
}

function glyph(ctx, shape, r) {
  const dir = shape.endsWith('_up') ? -1 : 1
  ctx.beginPath()
  if (shape === 'circle') ctx.arc(0, 0, r, 0, Math.PI * 2)
  else if (shape === 'cross' || shape === 'xcross') {
    if (shape === 'xcross') ctx.rotate(Math.PI / 4)
    ctx.moveTo(-r, 0)
    ctx.lineTo(r, 0)
    ctx.moveTo(0, -r)
    ctx.lineTo(0, r)
    ctx.stroke()
    return
  } else if (shape === 'square') ctx.rect(-r, -r, 2 * r, 2 * r)
  else if (shape === 'diamond') {
    ctx.moveTo(0, -r)
    ctx.lineTo(r, 0)
    ctx.lineTo(0, r)
    ctx.lineTo(-r, 0)
  } else if (shape === 'flag') {
    ctx.moveTo(-r, r)
    ctx.lineTo(-r, -r)
    ctx.lineTo(r, -r)
    ctx.lineTo(r * 0.6, -r * 0.45)
    ctx.lineTo(r, 0)
    ctx.lineTo(-r + 1.5, 0)
    ctx.lineTo(-r + 1.5, r)
  } else {
    ctx.moveTo(0, dir * r)
    ctx.lineTo(r, shape.startsWith('arrow') ? 0 : -dir * r)
    if (shape.startsWith('arrow')) {
      ctx.lineTo(r * 0.35, 0)
      ctx.lineTo(r * 0.35, -dir * r)
      ctx.lineTo(-r * 0.35, -dir * r)
      ctx.lineTo(-r * 0.35, 0)
    }
    ctx.lineTo(-r, shape.startsWith('arrow') ? 0 : -dir * r)
  }
  ctx.closePath()
  ctx.fill()
}

function drawMarker(ctx, p, x, anchor, ink, height, spacing) {
  const char = p.style === 'plotchar'
  const label = !char && p.shape.startsWith('label')
  const text = (p.text || (char ? '★' : '')).split('\n')
  const bottom = p.location === 'bottom' || p.location === 'belowbar'
  const absolute = p.location === 'absolute'
  const r = Math.min(7, Math.max(4, spacing * 0.52))
  const half = label ? text.length * 6 + 3 : char ? 7 : r
  const outside = bottom ? 1 : -1
  const pinned = anchor == null
  const center = pinned
    ? bottom
      ? height - half - 4
      : half + 4
    : absolute
      ? anchor
      : anchor + outside * (half + 5)
  ctx.save()
  ctx.translate(x, center)
  ctx.lineWidth = 1.6
  ctx.fillStyle = ctx.strokeStyle = ink
  ctx.font = char ? '600 14px Inter, sans-serif' : '600 11px Inter, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (label) {
    const w = Math.max(7, ...text.map((s) => ctx.measureText(s).width / 2 + 5))
    const d = p.shape === 'label_up' ? -1 : 1
    ctx.beginPath()
    ctx.roundRect(-w, -half, 2 * w, 2 * half, 3)
    ctx.moveTo(-4, d * half)
    ctx.lineTo(0, d * (half + 4))
    ctx.lineTo(4, d * half)
    ctx.fill()
  } else if (!char) {
    ctx.save()
    glyph(ctx, p.shape, r)
    ctx.restore()
  }
  if (char || p.text) {
    const offset = char || label ? 0 : (pinned ? -outside : outside) * (r + 2 + 6 * text.length)
    ctx.fillStyle = char ? ink : p.textcolor || (label ? '#ffffff' : ink)
    text.forEach((s, i) => ctx.fillText(s, 0, offset + (i - (text.length - 1) / 2) * 12))
  }
  ctx.restore()
}

function paint({ context: ctx, mediaSize: { width, height } }, data, plots, y) {
  const { bars: items, barSpacing: spacing, visibleRange } = data
  if (!visibleRange || visibleRange.from >= visibleRange.to) return
  const origin = items[visibleRange.from]
  // Lightweight Charts computes x only for visible custom bars. Include one
  // neighbour on either side so lines meet the pane edges during a pan.
  const from = Math.max(0, visibleRange.from - 1)
  const to = Math.min(items.length, visibleRange.to + 1)
  const points = []
  for (let i = from; i < to; i++) {
    const item = items[i]
    points.push({ ...item.originalData, x: origin.x + (item.time - origin.time) * spacing })
  }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const p of plots) {
    if (p.style === 'fill') {
      const a = plots[p.a],
        b = plots[p.b]
      if (a.style === 'hline' && b.style === 'hline' && !p.colors) {
        const first = points[0].values
        if (!valid(first[p.a]) || !valid(first[p.b])) continue
        ctx.fillStyle = p.color
        ctx.fillRect(0, y(first[p.a]), width, y(first[p.b]) - y(first[p.a]))
      } else trace(ctx, points, p, a, b, y)
    } else if (p.style === 'area') trace(ctx, points, p, p, null, y, y(p.base))
  }
  for (const p of plots) {
    if (p.style === 'fill' || marker(p)) continue
    if (p.style === 'hline') {
      const value = points[0].values[p.index]
      if (!valid(value)) continue
      pen(ctx, p)
      ctx.strokeStyle = p.color
      ctx.beginPath()
      ctx.moveTo(0, y(value))
      ctx.lineTo(width, y(value))
      ctx.stroke()
    } else if (bars(p)) {
      const base = y(p.base)
      const w = p.style === 'columns' ? Math.max(0.5, spacing - 1) : Math.min(p.width, spacing)
      for (const point of points) {
        const v = point.values[p.index]
        if (!valid(v)) continue
        ctx.fillStyle = point.colors[p.index]
        ctx.fillRect(point.x - w / 2, base, w, y(v) - base)
      }
    } else if (p.style === 'circles' || p.style === 'cross') {
      ctx.setLineDash([])
      ctx.lineWidth = Math.max(1, p.width / 2)
      for (const point of points) {
        const v = point.values[p.index]
        if (!valid(v)) continue
        ctx.save()
        ctx.translate(point.x, y(v))
        ctx.fillStyle = ctx.strokeStyle = point.colors[p.index]
        glyph(ctx, p.style === 'circles' ? 'circle' : 'cross', p.width + 0.75)
        ctx.restore()
      }
    } else trace(ctx, points, p, p, null, y)
  }
  ctx.setLineDash([])
  for (const p of plots) {
    if (!marker(p)) continue
    for (const point of points) {
      const v = point.values[p.index]
      if (v == null) continue
      drawMarker(ctx, p, point.x, v === true ? null : y(v), point.colors[p.index], height, spacing)
    }
  }
  ctx.restore()
}

function mount(chart, overlay, main, symbol) {
  const { precision, scale } = market(symbol)
  let data,
    plots,
    key,
    hasPins = false,
    lastValueVisible = false,
    points = []
  const renderer = {
    draw(target, priceToCoordinate) {
      if (data)
        target.useMediaCoordinateSpace((scope) => paint(scope, data, plots, priceToCoordinate))
    },
  }
  const view = {
    renderer: () => renderer,
    defaultOptions: () => customSeriesDefaultOptions,
    priceValueBuilder: (point) => point.range,
    isWhitespace: (point) => !point.range,
    update(next) {
      data = next
    },
  }
  function autoscaleInfoProvider(original) {
    if (!hasPins) return original()
    const visible = chart.timeScale().getVisibleRange()
    if (!visible) return null
    let minValue = Infinity,
      maxValue = -Infinity
    for (const point of points) {
      if (point.time > visible.to) break
      if (point.time < visible.from || point.range?.length !== 3) continue
      minValue = Math.min(minValue, point.range[0])
      maxValue = Math.max(maxValue, point.range[1])
    }
    if (maxValue === -Infinity) return overlay ? null : original()
    return { priceRange: { minValue, maxValue } }
  }
  const series = chart.addCustomSeries(
    view,
    {
      priceLineVisible: false,
      lastValueVisible,
      autoscaleInfoProvider,
      priceFormat: { type: 'price', precision, minMove: 1 / scale },
    },
    overlay ? main.paneIndex() : chart.panes().length,
  )
  if (!overlay) {
    series.getPane().setStretchFactor(main.getStretchFactor() * 0.28)
    series.priceScale().applyOptions({ scaleMargins: { top: 0.12, bottom: 0.1 } })
  }

  return {
    paneElement: () => series.getPane().getHTMLElement(),
    write(title, next, rows) {
      plots = next
      const signature = JSON.stringify([
        title,
        plots.map(({ values, colors, ...options }) => options),
      ])
      const changed = signature !== key
      const last = points.length - 1
      let reset = changed || rows.length < points.length || rows.length - points.length > 120
      const updates = []
      hasPins = false
      for (let i = 0; i < rows.length; i++) {
        const old = points[i]
        const point = pointAt(plots, rows, i, overlay, changed ? undefined : old)
        if (point.range?.length === 1) hasPins = true
        if (point === old) continue
        points[i] = point
        // v5 historical updates replace an existing priced point. Inserting
        // into whitespace or removing an older price needs a full reset.
        if (old && (old.time !== point.time || (i < last && (!old.range || !point.range))))
          reset = true
        if (!reset) updates.push(point)
      }
      points.length = rows.length
      // Never show a guide or a signal as the indicator's current value.
      const current = !overlay && !!points.at(-1)?.color
      if (changed || lastValueVisible !== current) {
        key = signature
        lastValueVisible = current
        series.applyOptions({
          title: overlay ? '' : title.slice(0, 24),
          color: plots[0].color,
          lastValueVisible,
        })
      }
      if (reset || updates.length > 120) series.setData(points)
      else for (const point of updates) series.update(point, point.index < last)
    },
    remove() {
      chart.removeSeries(series)
      // Lightweight Charts 5 drops the pane from its model before resizing the canvas.
      if (!overlay) main.setStretchFactor(main.getStretchFactor())
      data = plots = null
      points = []
    },
  }
}

export function createPinePlots(chart, symbol) {
  const main = chart.panes()[0]
  const groups = new Map()
  let disposed = false
  return {
    paneElement: () => groups.get(false)?.paneElement(),
    update(result, rows) {
      if (disposed) return
      for (const overlay of [true, false]) {
        const plots = result ? selectPlots(result, overlay) : []
        if (!plots.length) {
          groups.get(overlay)?.remove()
          groups.delete(overlay)
          continue
        }
        // Retain the native series through script edits and pane reordering.
        if (!groups.has(overlay)) groups.set(overlay, mount(chart, overlay, main, symbol))
        groups.get(overlay).write(result.title, plots, rows)
      }
    },
    destroy() {
      disposed = true
      for (const group of groups.values()) group.remove()
      groups.clear()
    },
  }
}
