// During navigation only, paint the same projected shapes onto one surface.
// The full SVG (with handles, titles and hover readouts) stays available for
// editing. No chart data, prices or timestamps are interpolated here.
const dashes = new Map([
  ['5 4', [5, 4]],
  ['8 5', [8, 5]],
  ['2 4', [2, 4]],
  ['14 6', [14, 6]],
  ['4 5', [4, 5]],
])
const solid = []
const placement = /^translate\(([^ ]+) ([^)]+)\)(?: (rotate|scale)\(([^)]+)\))?$/

export function paintShapes(ctx, shapes, paper) {
  function paint(node, box, label) {
    const { tag, attrs: a, children } = node
    if (
      a.class === 'knot' ||
      a.class === 'plan-stats' ||
      a.stroke === 'transparent' ||
      tag === 'circle'
    )
      return
    if (tag === 'g') {
      const m = a.transform && placement.exec(a.transform)
      if (m) {
        ctx.save()
        ctx.translate(+m[1], +m[2])
        if (m[3] === 'scale') ctx.scale(+m[4], +m[4])
        else if (m[3] === 'rotate') ctx.rotate((+m[4] * Math.PI) / 180)
      }
      for (const child of children)
        paint(child, box, a.class === 'caption' || a.class === 'readout' ? a : label)
      if (m) ctx.restore()
      return
    }
    if (tag === 'text') {
      const caption = label?.class === 'caption'
      const style = label?.style || ''
      const weight = caption ? (style.includes('700') ? 700 : 400) : label ? 425 : 550
      ctx.font =
        (style.includes('italic') ? 'italic ' : '') +
        weight +
        ' ' +
        a['font-size'] +
        'px Inter, -apple-system, sans-serif'
      ctx.textAlign =
        a['text-anchor'] === 'middle' ? 'center' : a['text-anchor'] === 'end' ? 'right' : 'left'
      if (!label || (caption && box)) {
        ctx.lineWidth = label ? 2 : 2.4
        ctx.strokeStyle = paper
        ctx.setLineDash(solid)
        ctx.strokeText(node.text, a.x, a.y)
      }
      ctx.fillStyle = a.fill
      ctx.fillText(node.text, a.x, a.y)
      return
    }
    ctx.beginPath()
    if (tag === 'line') {
      ctx.moveTo(a.x1, a.y1)
      ctx.lineTo(a.x2, a.y2)
    } else if (tag === 'rect') {
      if (!a.width || !a.height) return
      if (a.rx) ctx.roundRect(a.x || 0, a.y || 0, a.width, a.height, a.rx)
      else ctx.rect(a.x, a.y, a.width, a.height)
      if (a.fill && a.fill !== 'none') {
        ctx.fillStyle = a.fill
        ctx.fill()
      }
    } else return
    if (a.stroke && a.stroke !== 'none' && a['stroke-width'] !== 0) {
      ctx.setLineDash(dashes.get(a['stroke-dasharray']) || solid)
      ctx.strokeStyle = a.stroke
      ctx.lineWidth = a['stroke-width'] ?? 1
      ctx.stroke()
    }
  }
  ctx.lineJoin = 'round'
  for (const shape of shapes) paint(shape, shape.attrs.class.includes('gap-box'))
}

// A profile or freehand path can sit between hundreds of ordinary drawings.
// Keep those tools as SVG between canvas runs, in document order. Bound total
// bitmap storage and fall back to the original SVG for highly interleaved sets.
export function motionStack(overlay, over, createSurface) {
  const layers = []
  function trim(length) {
    while (layers.length > length) {
      const { svg, surface } = layers.pop()
      svg?.remove()
      surface?.destroy()
    }
  }
  function show(shapes, shift, view) {
    const runs = []
    let vectors = '',
      count = 0
    for (const shape of shapes) {
      if (typeof shape === 'string') {
        vectors += shape
        continue
      }
      if (!runs.length || vectors) {
        if (runs.length === 3) return false
        runs.push({ vectors, shapes: [] })
        vectors = ''
      }
      runs.at(-1).shapes.push(shape)
      count++
    }
    if (count < 48) return false
    const budget = 12000000 / runs.length
    if (vectors) runs.push({ vectors })
    trim(runs.length)
    for (const [i, run] of runs.entries()) {
      const layer = layers[i]
      // When the set changes during playback a former trailing SVG may
      // become a canvas run or vice versa.
      if (layer && (!!run.vectors !== !!layer.svg || (!run.shapes && layer.surface))) trim(i)
      const current = (layers[i] ??= {})
      if (run.vectors && !current.svg) {
        current.svg = overlay.ownerDocument.createElementNS(overlay.namespaceURI, 'g')
        current.svg.setAttribute('aria-hidden', 'true')
        current.svg.setAttribute('data-axis-preview', '')
        overlay.insertBefore(current.svg, over)
      }
      if (current.svg && current.markup !== run.vectors)
        current.svg.innerHTML = current.markup = run.vectors
      if (!run.shapes) continue
      current.surface ??= createSurface(overlay, over)
      if (!current.surface?.show(run.shapes, shift, view, budget)) return false
    }
    return true
  }
  return { show, destroy: () => trim(0) }
}

export function motionSurface(overlay, over) {
  const doc = overlay.ownerDocument
  const host = doc.createElementNS(overlay.namespaceURI, 'foreignObject')
  const canvas = doc.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  host.setAttribute('pointer-events', 'none')
  host.setAttribute('aria-hidden', 'true')
  canvas.style.display = 'block'
  host.style.display = 'none'
  host.append(canvas)
  overlay.insertBefore(host, over)
  // Reuse the Retina backing store across a burst of trackpad gestures,
  // then release it when the user stops or switches to a smaller timeframe.
  let release
  return {
    show(shapes, shift, { width, height, paper }, budget = 12000000) {
      clearTimeout(release)
      // Cap the backing store on very large displays and preserve Retina
      // detail at the normal size. Coordinates remain in chart pixels.
      const ratio = Math.min(
        doc.defaultView.devicePixelRatio || 1,
        2,
        8192 / width,
        8192 / height,
        Math.sqrt(budget / (width * height)),
      )
      const w = Math.ceil(width * ratio),
        h = Math.ceil(height * ratio)
      if (
        canvas.width !== w ||
        canvas.height !== h ||
        canvas.style.width !== width + 'px' ||
        canvas.style.height !== height + 'px'
      ) {
        host.setAttribute('width', width)
        host.setAttribute('height', height)
        canvas.style.width = width + 'px'
        canvas.style.height = height + 'px'
        canvas.width = w
        canvas.height = h
      }
      if (ctx.isContextLost?.()) return false
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
      ctx.clearRect(0, 0, width, height)
      ctx.translate(shift, 0)
      paintShapes(ctx, shapes, paper)
      if (host.style.display) host.style.display = ''
      return true
    },
    hide() {
      host.style.display = 'none'
      clearTimeout(release)
      release = setTimeout(() => {
        canvas.width = canvas.height = 0
      }, 5000)
    },
    destroy() {
      clearTimeout(release)
      canvas.width = canvas.height = 0
      host.remove()
    },
  }
}
