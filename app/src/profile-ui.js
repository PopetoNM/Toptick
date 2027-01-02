import { flowSettings, isTPO, profileMethods, sessionTool, sierraMethod } from './orderflow.js'
import { formatPrice, isExtra, market } from './markets.js'
import { formatVolume, tpoColumns, tpoRow, volumeNote } from './flow-chart.js'

export function profileControls(type, { select, check, color, field }, symbol, source) {
  const extra = isExtra(symbol)
  const tpo = isTPO(type),
    session = sessionTool(type)
  const row = (...body) => '<div class="row">' + body.join('') + '</div>'
  const flags = (...body) => '<div class="pref-grid">' + body.join('') + '</div>'
  const number = (id, label, min, max) =>
    field('flow-' + id, label, min, min).replace(' required', ' max="' + max + '" required')
  const inputs =
    (!extra || tpo
      ? row(
          extra ? '' : select('flow-method', 'Value area method', profileMethods),
          tpo
            ? select('flow-tpoLayout', 'Time blocks', [
                ['merged', 'Merged'],
                ['split', 'Split by period'],
              ])
            : '',
        )
      : '') +
    row(
      select('flow-layout', 'Rows layout', [
        ['rows', 'Number of rows'],
        ['ticks', 'Ticks per row'],
      ]),
      number('rows', 'Row size', 1, 800),
    ) +
    row(
      select(
        'flow-mode',
        tpo ? 'TPO display' : 'Volume',
        tpo
          ? [
              ['letters', 'Letters'],
              ['blocks', 'Blocks'],
            ]
          : [
              ['split', extra ? 'Candle up / down' : 'Up / Down'],
              ['total', 'Total'],
              ...(extra ? [] : [['delta', 'Delta (est.)']]),
            ],
      ),
      number('area', 'Value area (%)', 1, 100),
    ) +
    (tpo
      ? row(
          select(
            'flow-block',
            'Block size',
            [5, 10, 15, 30, 60, 120, 240].map((n) => [n, n + ' minutes']),
          ),
          number('balance', 'Initial balance (blocks)', 1, 24),
        )
      : extra
        ? ''
        : row(
            select('flow-sampling', 'Calculation interval', [
              ['detail', 'Finest local bars'],
              ['futures', 'Futures · one interval lower'],
            ]),
          )) +
    (session
      ? extra
        ? '<p class="flow-note">Daily sessions start at 00:00 UTC.</p>'
        : row(
            select('flow-session', 'Trading session · New York', [
              ['eth', 'Electronic · 18:00 – 17:00'],
              ['overnight', 'Overnight · 18:00 – 09:30'],
              ['rth', 'US cash (RTH) · 09:30 – 16:00'],
            ]),
          )
      : row(check('flow-follow', 'Extend range through replay cursor'))) +
    '<p class="flow-note">' +
    (tpo
      ? 'One print per price row per time block. The first block starts at the selected ' +
        (session ? 'session open.' : 'range start.') +
        ' Letters collapse to bars when space is tight.'
      : volumeNote(symbol, source)) +
    (extra
      ? ''
      : ' Centered rows include both sides on ties and count the row that reaches the target.') +
    '</p>'
  const style =
    row(
      color('flow-up', tpo ? 'Blocks' : 'Up / Total'),
      tpo ? '' : color('flow-down', 'Down'),
      color('flow-va', 'VAH / VAL'),
    ) +
    row(
      select('flow-placement', 'Placement', [
        ['left', 'Left'],
        ['right', 'Right'],
      ]),
      number('width', 'Width (%)', 5, 100),
      number('opacity', 'Opacity (%)', 1, 100),
    ) +
    flags(
      check('flow-showPoc', 'POC'),
      check('flow-showHigh', 'VAH'),
      check('flow-showLow', 'VAL'),
      check('flow-labels', 'Labels'),
      check('flow-values', 'Row values'),
      check('flow-project', 'Extend levels'),
      ...(tpo
        ? [check('flow-showBalance', 'Initial balance'), check('flow-singles', 'Single prints')]
        : []),
    )
  return { inputs, style }
}
export const flowValues = (d) =>
  Object.fromEntries(Object.entries(flowSettings(d)).map(([k, v]) => ['flow-' + k, v]))
export function readFlow(form, d) {
  const settings = flowSettings(d)
  for (const key in settings) {
    const input = form.elements.namedItem('flow-' + key)
    if (input)
      settings[key] =
        typeof settings[key] === 'number'
          ? Number(input.value)
          : input.type === 'checkbox'
            ? input.checked
            : input.value
  }
  return settings
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
  .format
const alpha = (color, opacity) =>
  color.slice(0, 7) +
  Math.round(255 * opacity)
    .toString(16)
    .padStart(2, '0')
const clamp = (v, l, h) => Math.max(l, Math.min(h, v))

// Rendering is separate from the price bins so a pan or scale change only
// repositions the profile. Never fill the entire range with a mouse target.
export function profileMarkup(
  p,
  d,
  s,
  {
    svg,
    stroke,
    box,
    text,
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
  },
) {
  const m = market(p.symbol)
  const extra = isExtra(p.symbol)
  const price = (value) => formatPrice(p.symbol, value)
  const halfTick = m.tick / 2
  const tpo = isTPO(d.type),
    right = s.placement === 'right',
    delta = !tpo && !extra && s.mode === 'delta'
  const amountLabel = extra && !tpo ? (n) => formatVolume(p.symbol, n) : number
  const start = xAt(indexOf(p.first)),
    end = xAt(indexOf(p.last))
  const left = start - spacing() / 2,
    edge = end + spacing() / 2
  if ((edge < 0 && !s.project) || left > width) return ''
  const x1 = clamp(left, 1, width - 2),
    x2 = clamp(edge, 2, width - 1)
  const x = right ? x2 : x1,
    dir = right ? -1 : 1
  const top = yAt(p.rows.at(-1).high + halfTick),
    bottom = yAt(p.rows[0].low - halfTick)
  const size = Math.max(1, ((x2 - x1) * s.width) / 100)
  const peak = Math.max(...p.rows.map((r) => (delta ? Math.abs(r.up - r.down) : r.count))) || 1
  const columns = tpo && tpoColumns(p, s, peak, size)
  let body = ''
  if (edge > 0) {
    if (active)
      body +=
        stroke(x1, top, x1, bottom, palette.axis, 1, '3 4') +
        stroke(x2, top, x2, bottom, palette.axis, 1, '3 4')
    p.rows.forEach((r, i) => {
      if (!r.count) return
      const a = yAt(r.high + halfTick),
        b = yAt(r.low - halfTick)
      if (b < 0 || a > height) return
      const y = (a + b) / 2,
        h = b - a,
        gap = Math.min(1, h * 0.12)
      const inArea = i >= p.area.low && i <= p.area.high
      const opacity = (s.opacity / 100) * (inArea ? 1 : 0.38)
      const amount = delta ? r.up - r.down : r.count
      const length = (dir * size * Math.abs(amount)) / peak
      const split = !tpo && s.mode === 'split'
      const value = split ? amountLabel(r.up) + ' / ' + amountLabel(r.down) : amountLabel(amount)
      const title =
        price(r.low) +
        (r.low === r.high ? '' : ' – ' + price(r.high)) +
        ' · ' +
        (tpo
          ? r.count +
            ' TPO' +
            (r.count <= 80 ? ' · ' + r.letters : '') +
            (p.singles.has(i) ? ' · single print' : '')
          : delta
            ? 'Est. Δ ' + value
            : (extra ? m.venue + ' · ' + m.volume + ' ' : 'Vol ') +
              amountLabel(r.count) +
              (split ? ' · ↑ ' + amountLabel(r.up) + ' ↓ ' + amountLabel(r.down) : ''))
      let bar = svg('title', {}, title)
      let tip = x + length
      if (tpo) {
        tip = x + dir * (columns.split ? columns.width : columns.step * r.count)
        bar += tpoRow(r, columns, {
          svg,
          box,
          palette,
          x,
          right,
          a,
          b,
          fade: opacity,
          color: s.up,
          letters: s.mode === 'letters',
          single: s.singles && p.singles.has(i),
          latest: r.lastBlock === p.latestBlock,
          peak: s.showPoc && i === p.area.poc,
        })
      } else {
        const base = amount < 0 ? s.down : s.up
        const cut = split ? x + (length * r.up) / r.count : tip
        bar += box(x, a + gap, cut, b, alpha(base, opacity))
        if (split) bar += box(cut, a + gap, tip, b, alpha(s.down, opacity))
      }
      if (s.values && h > 11)
        bar += text(tip + dir * 4, y + 3.5, value, palette.ink, 10, right ? 'end' : 'start')
      body += svg('g', { 'data-row': i }, bar)
    })
    if (tpo && s.showBalance && p.ib) {
      const bx = clamp(x - dir * 5, 4, width - 4),
        y1 = yAt(p.ib[1]),
        y2 = yAt(p.ib[0])
      body += svg(
        'g',
        { 'data-ib': true },
        svg('title', {}, 'Initial balance · ' + price(p.ib[0]) + ' – ' + price(p.ib[1])) +
          stroke(bx, y1, bx, y2, palette.amber, 2) +
          stroke(bx - 3, y1, bx + 3, y1, palette.amber, 2) +
          stroke(bx - 3, y2, bx + 3, y2, palette.amber, 2),
      )
    }
    const name = (sessionTool(d.type) ? s.session.toUpperCase() + ' ' : '') + (tpo ? 'TPO' : 'VP')
    const detail =
      name +
      '  ' +
      (tpo
        ? number(p.area.total) + ' · ' + s.block + 'm'
        : extra
          ? amountLabel(p.volume) + ' ' + m.volume
          : compact(p.volume) + ' · est.') +
      '  ·  ' +
      p.resolution +
      (active || p.adjusted || sierraMethod(s.method) ? '  ·  ' + p.stride + 't' : '') +
      (tpo && columns.split ? '  ·  split' : '')
    const summary =
      detail.length * 6.4 + 18 <= width
        ? detail
        : (tpo ? 'TPO' : 'VP') + ' · ' + p.resolution + ' · ' + p.stride + 't'
    const sy = clamp(top - 12, 72, height - 12)
    const w = summary.length * 6.4 + 12
    const sx = clamp(right ? x - w : x, sy < 220 && width > w + 200 ? 190 : 3, width - w - 3)
    body += svg(
      'g',
      { class: 'flow-head' },
      svg('rect', {
        x: sx,
        y: sy - 10,
        width: w,
        height: 19,
        rx: 4,
        fill: alpha(palette.bg, 0.94),
      }) +
        (summary === detail ? '' : svg('title', {}, detail)) +
        text(sx + 6, sy + 3.5, summary, palette.ink, 10.5),
    )
  }
  const levels = [
    ['VAH', p.vah, s.showHigh, s.va],
    ['POC', p.poc, s.showPoc, color],
    ['VAL', p.val, s.showLow, s.va],
  ]
  const until = s.project ? width : x2
  let last = -20,
    underlay = ''
  const shown = levels.filter(([, , on]) => on)
  const bottomInset = shown.some(([, v]) => yAt(v) > height) ? 48 : 12
  const topInset = shown.some(([, v]) => yAt(v) < 0) ? 98 : 12
  for (const [i, [name, v, , tone]] of shown.entries()) {
    const y = yAt(v)
    const off = y < 0 ? '↑' : y > height ? '↓' : ''
    let mark = off
      ? ''
      : name === 'POC'
        ? line(x1, y, until, y, tone)
        : stroke(x1, y, until, y, tone, 1, '4 3')
    if (tpo) {
      // Draw guides behind the glyphs. The price tags stay in front.
      underlay += mark
      mark = ''
    }
    if (s.labels) {
      const cy = clamp(
        Math.max(last + 18, y),
        topInset,
        height - bottomInset - 18 * (shown.length - i - 1),
      )
      last = cy
      let labelX = off ? width - 105 : right && !s.project ? x1 : until - 104
      if (tpo && !off) {
        const pad = columns.width + (s.values ? 30 : 4)
        if (right && labelX + 104 > x - pad && labelX < x) labelX = x - pad - 104
        if (!right && labelX < x + pad && labelX + 104 > x) labelX = x + pad
      }
      const sx = clamp(labelX, 2, width - 105)
      mark +=
        svg('rect', {
          x: sx,
          y: cy - 8,
          width: 102,
          height: 16,
          rx: 3,
          fill: alpha(palette.bg, 0.95),
        }) +
        text(sx + 4, cy + 3.5, off + name, tone, 10) +
        text(sx + 98, cy + 3.5, price(v), tone, 10.5, 'end')
    }
    body += svg('g', { 'data-level': name, 'data-price': v }, mark)
  }
  const mid = clamp((Math.max(0, top) + Math.min(height, bottom)) / 2, 12, height - 12)
  const handles = sessionTool(d.type)
    ? handle(xAt(indexOf(d.a.t)), mid, 'horizontal')
    : handle(xAt(indexOf(d.a.t)), mid, 'ax') + handle(xAt(indexOf(d.b.t)), mid, 'bx')
  return (
    svg(
      'g',
      {
        class: 'flow-profile',
        'data-volume': p.volume,
        'data-count': p.area.total,
        'data-step': p.stride,
        'data-method': s.method,
        'data-singles': p.singles?.size ?? 0,
      },
      underlay + body,
    ) + handles
  )
}
