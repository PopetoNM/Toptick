import { frameCredits } from './reel-credits.js'
import { progressAt } from './trade-reel.js'

const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x))
const ease = (t) => t * t * (3 - 2 * t)

// Snap the three transitions to a nearby beat, while keeping equal screen time
// for each car even when the soundtrack or movie length changes.
export function editShot(p, seconds, bpm, n, trim = 0) {
  const beats = (seconds * bpm) / 60
  const shift = ((trim * bpm) / 60) % 1
  const at = (i) =>
    !bpm || !i || i === n ? i / n : (Math.round((i * beats) / n + shift) - shift) / beats
  let index = 0
  while (index < n - 1 && p >= at(index + 1)) index++
  const local = clamp((p - at(index)) / (at(index + 1) - at(index)))
  return { index, local }
}
function scene(ctx, w, h, style, media, p) {
  ctx.fillStyle = style.color
  ctx.fillRect(0, 0, w, h)
  const shots = style.shots
  if (!shots?.length && !media) return null
  const { index, local } = editShot(
    p,
    style.seconds,
    style.motion === 'cut' ? style.bpm : 0,
    shots?.length || 1,
    style.offset,
  )
  const photo = shots?.[index]
  const image = photo?.img || media
  const mw = image.videoWidth || image.naturalWidth,
    mh = image.videoHeight || image.naturalHeight
  if (!(mw && mh)) return
  const active = style.motion !== 'still' && !image.videoWidth
  const beat = style.bpm ? ((p * style.seconds + style.offset) * style.bpm) / 60 : 0
  const kick = style.motion === 'cut' && style.bpm ? Math.exp(-(beat % 1) * 10) * 0.025 : 0
  const travel = active ? ease(local) : 0
  const scale = Math.max(w / mw, h / mh)
  const zoom = active ? 1.025 + (index % 2 ? 1 - travel : travel) * 0.105 + kick : 1
  const cropW = mw * scale * zoom,
    cropH = mh * scale * zoom
  const offset = active ? (travel - 0.5) * (index % 2 ? -0.22 : 0.22) : 0
  const x = (w - cropW) * (0.5 + offset),
    y = (h - cropH) * (0.5 + offset * 0.42)
  ctx.drawImage(image, x, y, cropW, cropH)
  // Keep the entire car inside portrait shots. The full-bleed layer supports
  // the foreground photo where the original is wider than the export frame.
  if (photo && mw / mh > (w / h) * 1.12) {
    ctx.fillStyle = '#09090cd4'
    ctx.fillRect(0, 0, w, h)
    const width = w * zoom
    const height = (width * mh) / mw
    const y = h * 0.51 - height * 0.5
    ctx.drawImage(image, (w - width) * (0.5 + offset), y, width, height)
    const vignette = ctx.createLinearGradient(0, y, 0, y + height)
    for (const [at, color] of [
      [0, '#08090c'],
      [0.25, '#08090c00'],
      [0.77, '#08090c00'],
      [1, '#08090c'],
    ])
      vignette.addColorStop(at, color)
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, w, h)
  }
  if (style.motion === 'cut' && index > 0 && local < 0.09) {
    ctx.fillStyle = 'rgba(255,255,255,' + 0.42 * (1 - local / 0.09) + ')'
    ctx.fillRect(0, 0, w, h)
  }
  const shade = ctx.createLinearGradient(0, 0, 0, h)
  for (const [stop, amount] of [
    [0, 0.5],
    [0.23, 0.22],
    [0.48, 0],
    [0.68, 0.22],
    [1, 0.68],
  ])
    shade.addColorStop(stop, 'rgba(3,5,8,' + amount + ')')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'rgba(2,4,8,' + style.dim / 100 + ')'
  ctx.fillRect(0, 0, w, h)
  return photo
}
function drawMark(ctx, x, y, r) {
  ctx.save()
  ctx.translate(x - r, y - r)
  ctx.scale(r / 12, r / 12)
  ctx.fillStyle = 'white'
  ctx.fill(new Path2D('M0 8 5 3H24L19 8H15L9 14V8ZM9 16 15 10H21L9 22 3 16 6 13Z'))
  ctx.restore()
}

export function paintReel(canvas, data, style, fraction, media) {
  const ctx = canvas.getContext('2d', { alpha: false })
  const { width: w, height: h } = canvas
  const tall = h > w,
    wide = w > h,
    cx = w / 2,
    sz = tall ? 1.12 : 1
  const raw = clamp(fraction)
  ctx.save()
  const photo = scene(ctx, w, h, style, media, raw)
  const intro =
    photo && style.motion === 'cut'
      ? Math.min(0.13, (style.bpm ? 120 / style.bpm : 0.8) / style.seconds)
      : 0
  const p = clamp((raw - intro) / (1 - intro))
  const fg = '#fff',
    soft = '#ffffffe0'
  const text = (value, x, y, size, weight = 600, color = fg, max = w * 0.9, align = 'center') => {
    ctx.fillStyle = color
    ctx.font = weight + ' ' + size + 'px Inter,sans-serif'
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.fillText(value, x, y, max)
  }
  const pill = (x, y, width, height, color, r = height / 2) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x - width / 2, y - height / 2, width, height, r)
    ctx.fill()
  }
  const line = (x, y, x2, y2, width, color) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  const credits = frameCredits(photo, style.track, data.credit)
  const creditTop = h - 26 - (credits.length - 1) * 25
  if (credits.length) {
    const shade = ctx.createLinearGradient(0, creditTop - 34, 0, creditTop - 8)
    shade.addColorStop(0, '#06070a00')
    shade.addColorStop(1, '#06070abf')
    ctx.fillStyle = shade
    ctx.fillRect(0, creditTop - 34, w, h - creditTop + 34)
    for (const [i, line] of credits.entries())
      text(line, cx, creditTop + i * 25, 20, 540, fg, w * 0.94)
  }
  if (intro && raw < intro) {
    const progress = ease(clamp((raw / intro) * 1.6))
    ctx.shadowColor = '#080a1099'
    ctx.shadowBlur = 15
    ctx.globalAlpha = clamp(7 * (1 - raw / intro))
    text(photo.brand.toUpperCase(), cx, h * 0.185, 34, 720)
    text(photo.model, cx, h * 0.185 + 78, 76 + progress * 4, 780)
    text(data.symbol + '   /   ' + data.stamp, cx, Math.min(h * 0.825, creditTop - 48), 28, 600)
    ctx.restore()
    return
  }
  const head = tall ? 318 : 115
  const baseline = tall ? 995 : 563
  const footer = tall ? h - 310 : Math.min(h - 106, creditTop - 48)
  const cols = data.display
  const n = cols.length
  const span = wide ? 960 : tall ? 795 : 700
  const left = cx - span / 2,
    right = cx + span / 2
  const top = tall ? 478 : 218,
    band = tall ? 324 : 184
  const gap = span / Math.max(1, n - 1)
  const px = (i) => (n === 1 ? cx : left + gap * i)
  const hi = data.maxPrice,
    lo = data.minPrice
  const py = (price) => top + band * (hi === lo ? 0.5 : (hi - price) / (hi - lo))
  const ratio = data.candles.length > 1 ? data.entryIndex / (data.candles.length - 1) : 0
  const enterX = n === 1 ? cx : left + ratio * span
  const exitX = n ? px(n - 1) : right
  const enterY = py(data.inPrice),
    exitY = py(data.outPrice)
  const anim = progressAt(p, ratio)
  ctx.shadowColor = '#03040c9e'
  ctx.shadowBlur = 12
  ctx.shadowOffsetY = 3
  const meta =
    data.stamp + '   ·   ' + (data.interval ? data.interval + '   ·   ' : '') + data.direction
  ctx.font = '720 ' + 41 * sz + 'px Inter,sans-serif'
  const width = ctx.measureText(data.symbol).width
  ctx.font = '540 ' + 26 * sz + 'px Inter,sans-serif'
  const start = cx - (width + ctx.measureText(meta).width + 86) / 2
  const halo = ctx.createLinearGradient(start, head - 25, start + 56, head + 26)
  halo.addColorStop(0, '#18d5c6')
  halo.addColorStop(1, '#1269be')
  pill(start + 26, head, 54, 54, halo)
  drawMark(ctx, start + 26, head, 19)
  text(data.symbol, start + 69, head + 1, 41 * sz, 720, fg, width + 8, 'left')
  text(meta, start + 86 + width, head + 2, 26 * sz, 540, soft, 520, 'left')
  ctx.shadowBlur = 5
  ctx.shadowOffsetY = 1
  const last = anim.line * Math.max(n - 1, 0)
  const body = clamp(gap * 0.68, 1, 14)
  const monochrome = style.chart === 'mono'
  const palette = style.chart === 'candles' ? style.palette : null
  const seriesStyle = palette ? style.candleStyle : style.chart
  const up = palette?.up || (monochrome ? '#fff' : '#52e3bd')
  const down = palette?.down || (monochrome ? '#a1a5b1' : '#ff7680')
  ctx.save()
  // Dark custom colors need a light outline over black and deep shadows.
  if (palette) {
    const dark = (s) =>
      /^#[0-9a-f]{6}$/i.test(s) &&
      parseInt(s.slice(1, 3), 16) * 0.299 +
        parseInt(s.slice(3, 5), 16) * 0.587 +
        parseInt(s.slice(5, 7), 16) * 0.114 <
        74
    if ([up, down, palette.wickDown, palette.wickUp].some(dark)) {
      // Underpaint all the visible candles in one stroke so adjacent
      // outlines never obscure earlier candles or lighten the whole photo.
      if (n > 200 && seriesStyle !== 'line' && seriesStyle !== 'area') {
        ctx.save()
        ctx.shadowBlur = 0
        ctx.shadowOffsetY = 0
        ctx.strokeStyle = '#f0f5f9cd'
        ctx.lineWidth = body + 3
        ctx.lineCap = 'round'
        ctx.beginPath()
        for (let i = 0; i <= Math.floor(last); i++) {
          const c = cols[i]
          const wicks = style.showWicks || seriesStyle === 'bars'
          ctx.moveTo(px(i), py(wicks ? c.high : Math.max(c.open, c.close)))
          ctx.lineTo(px(i), py(wicks ? c.low : Math.min(c.open, c.close)) + 1)
        }
        ctx.stroke()
        ctx.restore()
      }
      ctx.shadowColor = '#ffffffde'
      ctx.shadowBlur = 4
      ctx.shadowOffsetY = 0
    }
  }
  if (n > 200) ctx.shadowBlur = 0
  if ((seriesStyle === 'line' || seriesStyle === 'area') && n > 1) {
    ctx.beginPath()
    ctx.moveTo(px(0), py(cols[0].close))
    for (let i = 1; i <= Math.ceil(last); i++) {
      const a = cols[i - 1].close,
        b = cols[i].close
      ctx.lineTo(px(Math.min(i, last)), py(a + (b - a) * clamp(last - i + 1)))
    }
    ctx.lineJoin = 'round'
    ctx.strokeStyle = palette?.accent || fg
    ctx.lineWidth = 4
    ctx.stroke()
    if (seriesStyle === 'area') {
      ctx.lineTo(px(last), top + band)
      ctx.lineTo(px(0), top + band)
      const grad = ctx.createLinearGradient(0, top, 0, top + band)
      grad.addColorStop(0, palette.accent + '88')
      grad.addColorStop(1, palette.accent + '00')
      ctx.fillStyle = grad
      ctx.fill()
    }
  } else if (n) {
    for (let i = 0; i <= Math.floor(last); i++) {
      const { open, close, high, low } = cols[i]
      const x = px(i)
      const bull = close >= open,
        color = bull ? up : down
      const wick = palette ? (bull ? palette.wickUp : palette.wickDown) : color
      if (seriesStyle === 'bars') {
        line(x, py(high), x, py(low), 2, color)
        line(x - body * 0.65, py(open), x, py(open), 2, color)
        line(x, py(close), x + body * 0.65, py(close), 2, color)
        continue
      }
      if (!palette || style.showWicks)
        line(x, py(high), x, py(low), clamp(body * 0.4, 1, 2.2), wick)
      const y = Math.min(py(open), py(close)),
        height = Math.max(2, Math.abs(py(close) - py(open)))
      ctx.fillStyle = bull && seriesStyle === 'hollow' ? palette.bg : color
      ctx.fillRect(x - body / 2, y, body, height)
      if (body > 2 && palette && (style.borders || seriesStyle === 'hollow')) {
        ctx.strokeStyle = bull ? palette.borderUp : palette.borderDown
        ctx.lineWidth = 1.2
        ctx.strokeRect(x - body / 2, y, body, height)
      }
    }
  } else {
    text('RECORDED FILLS', cx, top + band / 2, 22, 650, soft)
  }
  ctx.restore()
  // Even adjacent entry and exit candles need distinct marker reveals.
  const entryShown = ratio > 0.92 ? clamp((p - (0.05 + ratio * 0.67) + 0.025) / 0.025) : anim.entry
  if (entryShown && n) {
    const f = clamp((p - 0.72) / 0.06)
    ctx.save()
    ctx.globalAlpha = 0.68
    ctx.setLineDash([6, 6])
    if (f)
      line(enterX, enterY, enterX + (exitX - enterX) * f, enterY + (exitY - enterY) * f, 2.4, fg)
    ctx.restore()
  }
  function marker(x, y, name, amount, above, close) {
    if (!amount) return
    ctx.save()
    ctx.globalAlpha = amount
    const offset = close ? (name === 'Entry' ? -61 : 61) : 0
    const mx = x + offset,
      my = y + (above ? -1 : 1) * (52 + 9 * (1 - amount))
    line(x, y, mx, my, 2, fg)
    pill(x, y, 16, 16, '#111821')
    pill(x, y, 11, 11, fg)
    const width = name === 'Entry' ? 100 : 80
    pill(mx, my, width, 43, fg, 10)
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
    text(name, mx, my + 1, 24, 740, '#0e1114')
    ctx.restore()
  }
  const lowEntry = enterY > exitY || (enterY === exitY && data.direction === 'LONG')
  const close = exitX - enterX < 120
  marker(enterX, enterY, 'Entry', entryShown, !lowEntry, close)
  marker(exitX, exitY, 'Exit', anim.exit, lowEntry, close)
  // WebKit can paint shadows even at zero opacity. Never draw unrevealed text.
  if (anim.result < 1) {
    ctx.save()
    ctx.globalAlpha = 1 - anim.result
    text(n ? 'Trade replay' : 'Fills only', cx, baseline, 58 * sz, 710)
    ctx.restore()
  }
  if (anim.result > 0) {
    ctx.save()
    ctx.globalAlpha = anim.result
    ctx.shadowBlur = 19
    text(
      style.amount ? data.cash : 'Trade closed',
      cx,
      baseline + 18 * (1 - anim.result),
      style.amount ? 132 * sz : 88 * sz,
      770,
      fg,
      wide ? 1100 : w * 0.88,
    )
    ctx.restore()
  }
  const base = tall ? 1175 : 686
  const row = tall ? 76 : 56
  const table = [
    ['Entry', entryShown ? data.entry : '—'],
    ['Exit', anim.exit ? data.exit : '—'],
    ['Size', data.quantity],
    ['Duration', anim.exit ? data.duration : '—'],
  ]
  if (n && data.mode === 'Same bar' && data.duration === '0s') table[3][1] = 'Same bar'
  for (const [i, [k, v]] of table.entries()) {
    text(k, cx - 54, base + row * i, 30 * sz, 500, soft, 220, 'right')
    text(v, cx - 9, base + row * i, 32 * sz, 670, fg, 440, 'left')
  }
  const byline = style.handle.trim()
  const name = byline ? byline + '   ·   SIMULATED' : 'SIMULATED'
  ctx.font = '580 21px Inter,sans-serif'
  const sigW = Math.min(445, ctx.measureText(name).width)
  const sigX = cx - (214 + sigW) / 2
  drawMark(ctx, sigX + 19, footer, 20)
  text('Toptick', sigX + 48, footer, 33, 740, fg, 133, 'left')
  line(sigX + 194, footer - 14, sigX + 194, footer + 14, 2, '#ffffff8a')
  text(name, sigX + 214, footer, 21, 580, soft, 445, 'left')
  ctx.restore()
}
