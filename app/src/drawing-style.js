import { readableColor } from './contrast.js'

// Templates are transferable appearance only. Never copy a drawing's caption,
// price, time, order levels, lock or visibility into another session.
export const styleKeys = [
  'color',
  'weight',
  'dash',
  'levels',
  'opacity',
  'fill',
  'extendLeft',
  'extendRight',
  'size',
  'textColor',
  'align',
  'valign',
  'bold',
  'italic',
  'middle',
  'midColor',
  'rotate',
  'showPrices',
  'alwaysShow',
  'compact',
  'flow',
  'profitOpacity',
  'riskOpacity',
  'profitColor',
  'riskColor',
]
export const styleOf = (d) =>
  structuredClone(
    Object.fromEntries(styleKeys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]])),
  )
// Keep legacy overrides on each replay until the user chooses a new shared
// default for that tool. An explicit empty style means factory settings.
export function toolStyle(db, session, type) {
  const shared = db.toolDefaults?.[type]
  const local = session?.toolDefaults?.[type]
  const legacy =
    shared ?? local ?? db.items.find((item) => item.toolDefaults?.[type])?.toolDefaults[type]
  return styleOf(legacy || {})
}
export const remembersStyle = (db, type) => db.rememberTools?.[type] !== false
export function rememberStyle(db, drawing, remember = remembersStyle(db, drawing.type)) {
  const type = drawing.type
  if (remember !== remembersStyle(db, type)) (db.rememberTools ??= {})[type] = remember
  if (remember) (db.toolDefaults ??= {})[type] = styleOf(drawing)
}
export function styled(d, style) {
  const next = { ...d }
  for (const k of styleKeys) delete next[k]
  return { ...next, ...styleOf(style) }
}
export const labelable = (type) =>
  ![
    'long',
    'short',
    'profile',
    'tpo',
    'sessionvp',
    'sessiontpo',
    'vwap',
    'measure',
    'range',
    'daterange',
    'pricerange',
    'brush',
    'highlighter',
  ].includes(type)
export const startsLabel = (event, drawing) =>
  drawing &&
  !drawing.fixed &&
  labelable(drawing.type) &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !event.isComposing &&
  (event.key === 'F2' || (event.key.length === 1 && event.key !== ' '))
export const filledShape = (type) =>
  ['rect', 'circle', 'ellipse', 'triangle', 'rotated', 'channel'].includes(type)
export const angled = (type) => ['line', 'ray', 'extended', 'arrow', 'channel'].includes(type)
export const frameGroup = (tf) =>
  tf < 60
    ? 'Seconds'
    : tf < 3600
      ? 'Minutes'
      : tf < 86400
        ? 'Hours'
        : tf < 604800
          ? 'Days'
          : tf < 2592000
            ? 'Weeks'
            : 'Months'
export const visibleAt = (d, tf) => !d.hidden && !d.exclude?.includes(frameGroup(tf))
export function appearance(d, p) {
  const position = d.type === 'long' || d.type === 'short'
  const note = ['text', 'callout'].includes(d.type)
  const range = ['measure', 'range', 'pricerange', 'daterange'].includes(d.type)
  const color =
    d.color ||
    (['profile', 'tpo', 'sessionvp', 'sessiontpo'].includes(d.type) ? '#e14858' : null) ||
    (range
      ? d.b?.v < d.a?.v && d.type !== 'daterange'
        ? '#f23645'
        : '#2962ff'
      : d.type === 'highlighter'
        ? '#efae17'
        : d.type === 'up'
          ? p.gain
          : d.type === 'down'
            ? p.loss
            : p.drawing)
  return {
    color,
    weight: d.weight ?? (d.type === 'brush' ? 2 : d.type === 'highlighter' ? 1.5 : 1),
    dash: d.dash || 'solid',
    fill: d.fill || (d.type === 'rect' && !d.color ? p.zone : color),
    opacity: d.opacity ?? (d.type === 'rect' ? 38 : 11),
    textColor: d.textColor || (position ? '#ffffff' : color),
    size: d.size || (position ? 12 : 14),
    profitOpacity: d.profitOpacity ?? 20,
    riskOpacity: d.riskOpacity ?? 20,
    align: d.align || (note ? 'left' : 'center'),
    valign: d.valign || (filledShape(d.type) ? 'inside' : 'top'),
    rotate: d.rotate ?? angled(d.type),
    midColor: d.midColor || '#9c27b0',
    profitColor: d.profitColor || (position ? '#089981' : p.gain),
    riskColor: d.riskColor || (position ? '#f23645' : p.loss),
  }
}

// The toolbar and template editor use appearance() directly. Keep contrast
// corrections on this fresh render style so switching back restores the swatches.
export function drawingPaint(d, palette) {
  const paint = appearance(d, palette)
  const { bg } = palette
  paint.color = readableColor(paint.color, bg, 3)
  if (typeof paint.fill !== 'string') paint.fill = paint.color
  if (d.type === 'long' || d.type === 'short') {
    // Each price badge checks its text against its own solid background.
    paint.profitColor = readableColor(paint.profitColor, bg, 3)
    paint.riskColor = readableColor(paint.riskColor, bg, 3)
    return paint
  }
  let behindText = bg
  if (filledShape(d.type)) {
    // Keep shading subtle. Match the SVG's actual eight-bit fill opacity
    // before checking labels and the dashed midpoint inside a gap.
    paint.fill = readableColor(paint.fill, bg, 1.3)
    const alpha = Math.round((paint.opacity * 255) / 100)
      .toString(16)
      .padStart(2, '0')
    const inside = readableColor(paint.fill + alpha, bg, 1)
    if (paint.valign === 'inside') behindText = inside
    if (d.type === 'rect') paint.midColor = readableColor(paint.midColor, inside, 3)
  }
  paint.textColor = readableColor(paint.textColor, behindText)
  return paint
}

// Both the canvas label and inline editor share a screen-space anchor.
// Reverse strokes should never produce upside-down text.
export function labelPoint(d, style, [x, y], [u, v], width, height) {
  const { align, valign, size, rotate } = style
  const count = (d.text || '').split('\n').length
  const half = ((count - 1) * (size + 4)) / 2
  const factor = align === 'left' ? 0 : align === 'right' ? 1 : 0.5
  const offset =
    valign === 'top' ? -half - size / 2 - 4 : valign === 'bottom' ? half + size / 2 + 4 : 0
  let angle = 0,
    left = x,
    top = y
  if (d.type === 'text') top += half
  else if (d.type === 'callout') {
    left = u + 4
    top = v + offset
  } else if (['horizontal', 'hray', 'cross'].includes(d.type)) {
    const a = d.type === 'hray' ? Math.max(0, x) + 84 : 98
    left = a + (width - 12 - a) * factor
    top += offset
  } else if (d.type === 'vertical') {
    left += size
    top = height / 2
    angle = -90
  } else if (angled(d.type)) {
    if (x > u) {
      ;[u, x] = [x, u]
      ;[y, v] = [v, y]
    }
    const theta = rotate ? Math.atan2(v - y, u - x) : 0
    left = x + (u - x) * factor - Math.sin(theta) * offset
    top = y + (v - y) * factor + Math.cos(theta) * offset
    angle = (theta * 180) / Math.PI
  } else {
    if (d.type === 'circle') {
      const r = Math.hypot(u - x, v - y)
      u = x + r
      v = y + r
      x -= r
      y -= r
    }
    left = Math.min(x, u) + Math.abs(u - x) * factor + (1 - 2 * factor) * 5
    top =
      (valign === 'top' ? Math.min(y, v) : valign === 'bottom' ? Math.max(y, v) : (y + v) / 2) +
      offset
  }
  return { left, top, angle, half, anchor: ['start', 'middle', 'end'][factor * 2] }
}

export function nearestHandle(nodes, x, y) {
  let best = 13.01,
    nearest
  for (const node of nodes) {
    const dx = x - Number(node.getAttribute('cx')),
      dy = y - Number(node.getAttribute('cy'))
    const dist = Math.hypot(dx, dy)
    if (dist < best) {
      best = dist
      nearest = { id: node.dataset.handle, dx, dy }
    }
  }
  return nearest
}
