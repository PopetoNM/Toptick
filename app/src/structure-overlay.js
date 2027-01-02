import { readableColor, readableGuide } from './contrast.js'

// Pick the last visible point on the actual divergence, including when the
// second pivot is beyond the right edge or the vertically zoomed price range.
function visibleTip(x, y, u, v, width, height) {
  let end = 1
  if (u > width && u > x) end = (width - x) / (u - x)
  if (v < 0 && v < y) end = Math.min(end, -y / (v - y))
  if (v > height && v > y) end = Math.min(end, (height - y) / (v - y))
  const left = x + (u - x) * end
  const top = y + (v - y) * end
  if (left >= -0.01 && top >= -0.01 && top <= height + 0.01) return { x: left, y: top }
}

const clamp = (n, low, high) => Math.max(low, Math.min(n, high))
const overlaps = (a, l, r, t, b) => a.l < r + 3 && a.r > l - 3 && a.t < b + 2 && a.b > t - 2

// SVG uses the chart's actual time and price transforms. Drawings and order
// controls stay above the studies and keep all pointer events.
export function structureMarkup(
  layers,
  { xAt, yAt, width, height, spacing, palette, stroke, box, text, svg, rows, reserved = [] },
) {
  if (!layers.length) return ''
  const paper = readableColor(palette.bg, '#ffffff', 1)
  const controls = Array.isArray(reserved) ? reserved : [reserved]
  const occupied = [...controls]
  let zones = '',
    lines = '',
    labels = '',
    leaders = ''
  const half = spacing / 2
  const origin = xAt(0)
  const captions = []
  const smt = []
  function wickEdge(l, r, y, dir) {
    let edge = y
    if (spacing > 0) {
      const first = Math.max(0, Math.floor((l - origin) / spacing))
      const last = Math.min(rows.length - 1, Math.ceil((r - origin) / spacing))
      for (let i = first; i <= last; i++)
        edge = dir > 0 ? Math.max(edge, yAt(rows[i].low)) : Math.min(edge, yAt(rows[i].high))
    }
    return edge
  }
  function place(value, color, l, r, t) {
    const b = t + 16
    occupied.push({ l, r, t, b })
    labels +=
      '<g>' +
      box(l, t, r, b, paper + 'ed') +
      text((l + r) / 2, t + 12, value, readableColor(color, paper), 11, 'middle') +
      '</g>'
  }
  function caption({ value, x, y, dir, color }) {
    const w = value.length * 6.4 + 10
    if (w + 8 > width || x < 0 || x > width) return
    const l = clamp(x - w / 2, 4, width - w - 4)
    const r = l + w
    const edge = wickEdge(l, r, y, dir)
    if (Math.abs(edge - y) > 34) return
    const t = dir > 0 ? edge + 5 : edge - 21
    if (t < 2 || t + 16 > height - 2 || occupied.some((a) => overlaps(a, l, r, t, t + 16))) return
    place(value, color, l, r, t)
  }

  // Prefer the signal side and clear candles. Moving to a nearby column often
  // avoids a tall wick without putting the caption far from its pivot.
  function findSlot(x, y, dir, w) {
    if (w + 8 > width || height < 20) return
    const center = clamp(x - w / 2, 4, width - w - 4)
    let best
    function column(l) {
      const r = l + w
      for (const side of [dir, -dir]) {
        const edge = wickEdge(l, r, y, side)
        const offset = side > 0 ? 5 : -21
        // If a wick fills the pane, a backed label may cover part of it.
        for (const start of edge === y ? [y] : [edge, y]) {
          let t = start + offset
          while (t >= 2 && t + 16 <= height - 2) {
            const hit = occupied.find((a) => overlaps(a, l, r, t, t + 16))
            if (hit) {
              t = side > 0 ? hit.b + 3 : hit.t - 19
              continue
            }
            const overWick = (edge - (t - offset)) * side > 0.01
            const score =
              Math.abs(l - center) +
              Math.abs(t + 8 - y) +
              (side === dir ? 0 : 30) +
              (overWick ? 75 : 0)
            if (!best || score < best.score) best = { l, r, t, b: t + 16, score }
            break
          }
        }
      }
    }
    column(center)
    // 13px is the minimum vertical distance from tip to label center.
    for (let dx = w / 2; dx < width && (!best || dx + 13 < best.score); dx += w / 2) {
      if (center - dx > 4 - w / 2) column(Math.max(4, center - dx))
      if (center + dx < width - w / 2 - 4) column(Math.min(width - w - 4, center + dx))
    }
    return best
  }
  // When the pane cannot fit all the names, pack just the letters into
  // free space. Retain the full contract and direction in each line title.
  function compactSlots() {
    const slots = []
    for (let t = height - 18; t >= 2; t -= 18) {
      for (let l = width - 36; l >= 4; l -= 35) {
        const r = l + 32
        if (!controls.some((a) => overlaps(a, l, r, t, t + 16))) slots.push({ l, r, t })
      }
    }
    return smt.map(({ x, y, dir }) => {
      let best = -1,
        distance = Infinity
      for (const [i, { l, t }] of slots.entries()) {
        const dy = t + 8 - y
        const score = Math.abs(l + 16 - x) + Math.abs(dy) + (dy * dir < 0 ? 20 : 0)
        if (score < distance) {
          distance = score
          best = i
        }
      }
      if (best !== -1) return slots.splice(best, 1)[0]
    })
  }
  function smtCaptions() {
    if (!smt.length) return
    // Keep every dot clear when fitting the labels, including older signals.
    for (const { x, y } of smt) occupied.push({ l: x - 2, r: x + 2, t: y - 2, b: y + 2 })
    const full = []
    for (const { x, y, dir } of smt) {
      const slot = findSlot(x, y, dir, 62)
      if (!slot) break
      occupied.push(slot)
      full.push(slot)
    }
    occupied.length = controls.length + smt.length
    const compact = full.length !== smt.length
    const slots = compact ? compactSlots() : full
    for (const [i, { x, y, value, color }] of smt.entries()) {
      if (!slots[i]) continue
      const { l, r, t } = slots[i]
      const tx = clamp(x, l + 5, r - 5)
      const ty = clamp(y, t, t + 16)
      if (Math.hypot(tx - x, ty - y) > 10)
        leaders += stroke(x, y, tx, ty, readableGuide(color, paper, 0xb3, 3), 1, '2 2')
      place(compact ? 'SMT' : value, color, l, r, t)
    }
  }
  for (const { spec, events } of layers) {
    let count = 0
    const { type } = spec
    for (let i = events.length - 1; i >= 0 && count < spec.marks; i--) {
      const { start, end, price, tip, leader, dir, filled } = events[i]
      const x = xAt(start),
        u = xAt(end)
      if (x == null || u == null || x > width || u + half < 0) continue
      const y = yAt(price),
        v = yAt(tip ?? price)
      if (y == null || v == null || Math.min(y, v) > height || Math.max(y, v) < 0) continue
      const tipPoint = type === 'smt' && visibleTip(x, y, u, v, width, height)
      if (type === 'smt' && !tipPoint) continue
      const swatch = dir > 0 ? spec.up : spec.down
      const color = readableColor(swatch, paper, 3)
      const name =
        type === 'smt' ? 'SMT ' + leader : type === 'sweep' ? 'Sweep' : type.toUpperCase()
      const group =
        '<g data-structure="' +
        type +
        '" data-direction="' +
        dir +
        '"><title>' +
        (dir > 0 ? 'Bullish ' : 'Bearish ') +
        name +
        '</title>'
      if (type === 'fvg') {
        const a = Math.max(0, x),
          b = Math.min(width, u + half)
        const fill = color + (filled ? '0d' : '1b')
        const inside = readableColor(fill, paper, 1)
        zones +=
          group +
          box(
            a,
            y,
            b,
            v,
            fill,
            readableGuide(color, inside, filled ? 0x40 : 0x78, filled ? 1.5 : 2),
            spec.width,
          ) +
          stroke(
            a,
            (y + v) / 2,
            b,
            (y + v) / 2,
            readableGuide(color, inside, filled ? 0x66 : 0xbf, filled ? 2 : 3),
            spec.width,
            '4 3',
          ) +
          '</g>'
      } else {
        const to = type === 'smt' ? v : y
        lines +=
          group +
          stroke(x, y, u, to, color, spec.width, type === 'sweep' ? '4 3' : '') +
          svg('circle', { cx: u, cy: to, r: 2.6, fill: color, stroke: paper }) +
          '</g>'
        if (tipPoint) smt.push({ value: name, ...tipPoint, dir, color: swatch })
        else captions.push({ value: name, x: u, y: to, dir, color: swatch })
      }
      count++
    }
  }
  // A liquidity sweep can end at exactly the same candle. Place SMT first,
  // independent of the order in which the user added studies.
  smtCaptions()
  captions.forEach(caption)
  return (
    '<g pointer-events="none" class="structure-studies">' +
    zones +
    leaders +
    lines +
    labels +
    '</g>'
  )
}
