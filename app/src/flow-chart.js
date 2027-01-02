import { practice } from './practice-feed.js'
import { formatPrice, isExtra, market } from './markets.js'
import { maxColumns } from './orderflow.js'

const fractional = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format
const fxTotal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format
const fxSmall = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format
export function formatVolume(symbol, n) {
  if (n > 0 && n < 1e-8) return n.toExponential(3)
  // Avoid displaying float32 bid-size noise as extra precision in totals.
  if (market(symbol).kind === 'fx') return n >= 100 ? fxTotal(n) : fxSmall(n)
  return fractional(n)
}
export function volumeNote(symbol, id) {
  const m = market(symbol, id)
  const source =
    m.kind === 'fx'
      ? m.venue + ' · ' + m.volume + ' covers this feed only.'
      : m.kind === 'crypto'
        ? m.venue + ' · Volume is measured in ' + m.volume + ' traded on this venue.'
        : ['NQ', 'ES'].includes(symbol)
          ? m.venue + (id === 'NQ-1' ? ' · 1s replay from ticks.' : ' · 1m OHLCV.')
          : m.venue === 'London Strategic Edge'
            ? 'London Strategic Edge · 1s candles.'
            : practice(id)
              ? 'Generated practice OHLCV.'
              : 'Alltra synthetic OHLCV.'
  return (
    source +
    ' Volume is spread across each bar’s price range. ' +
    (isExtra(symbol)
      ? 'Up/down follows candle direction. Flat candles count as up. This profile uses no aggressor data.'
      : 'Up/down and estimated delta use candle direction. No bid/ask data in this profile.')
  )
}

export const flowThemes = {
  aqua: ['#20c1d2', '#eb528a', '#497fe1'],
  blue: ['#307efb', '#83bfff', '#268dca'],
  graphite: ['#22262c', '#5c6167', '#59616f'],
}
// In split mode the column comes from elapsed time, not the ordinal of
// the touch in this row. Missing periods must leave empty space.
export function tpoColumns(p, settings, peak, width) {
  const split = settings.tpoLayout === 'split' && p.latestBlock < maxColumns
  const columns = split ? p.latestBlock + 1 : peak
  const step = Math.min(14, width / columns)
  return { split, step, width: columns * step }
}
const alpha = (color, fraction) =>
  color +
  Math.round(Math.max(0, Math.min(1, fraction)) * 255)
    .toString(16)
    .padStart(2, '0')

// Both chart studies use the same coordinates. Right-anchored profiles
// align to the right while keeping time running from left to right.
export function tpoRow(
  row,
  columns,
  { svg, box, palette, x, right, a, b, fade, color, letters, latest, peak, single },
) {
  const { step, split } = columns
  const n = row.blocks ?? row.count
  const width = split ? columns.width : n * step
  const left = right ? x - width : x
  const h = b - a
  const gap = Math.min(0.85, h * 0.12)
  const y = a + gap / 2
  const height = Math.max(0.45, h - gap)
  const readable = letters && step >= 7.4 && h >= 10.5 && n === row.letters.length
  const size = Math.min(12, h - 0.7, step * 1.35)
  const cell = (j) => left + (split ? row.periods[j] : j) * step
  const tone = single ? palette.amber : color
  const tint = readable ? (peak ? 0.36 : 0.14) : 1
  // Avoid thousands of individual SVG nodes. Compress adjacent block runs
  // into one path when there is no space to separate their edges.
  let shape = ''
  const separate = step >= 3 && h > 3
  const gapX = separate ? 0.75 : 0
  for (let j = 0; j < n; ) {
    const begin = cell(j)
    if (!separate && !split) j = n - 1
    else if (!separate) while (j + 1 < n && row.periods[j + 1] === row.periods[j] + 1) j++
    const w = cell(j) + step - begin - gapX
    shape +=
      'M' +
      (begin + gapX / 2).toFixed(2) +
      ' ' +
      y.toFixed(2) +
      'h' +
      w.toFixed(2) +
      'v' +
      height.toFixed(2) +
      'h-' +
      w.toFixed(2) +
      'Z'
    j++
  }
  let body = readable ? svg('path', { d: shape, fill: alpha(palette.bg, 0.91) }) : ''
  body += svg('path', { d: shape, fill: alpha(tone, fade * tint) })
  if (latest) {
    const start = cell(n - 1)
    const line = readable ? 1.4 : Math.max(1, Math.min(2.2, step))
    body += box(start + step - line, y, start + step, y + height, alpha(palette.ink, 0.88))
  }
  if (readable) {
    body += svg(
      'text',
      {
        class: 'flow-letters',
        x: row.periods.map((_, j) => (cell(j) + step / 2).toFixed(2)).join(' '),
        y: (a + b) / 2 + size * 0.35,
        'text-anchor': 'middle',
        'font-size': size,
        fill: alpha(peak ? palette.ink : tone, Math.min(1, fade + 0.35)),
      },
      row.letters,
    )
  }
  return svg(
    'g',
    {
      'data-tpo-layout': split ? 'split' : 'merged',
      ...(single ? { 'data-single': true } : {}),
      ...(peak ? { 'data-tpo-peak': true } : {}),
      ...(latest ? { 'data-latest': row.lastBlock } : {}),
    },
    body,
  )
}

// Draw against the price scale, independent of candle spacing and time anchors.
// Labels may shift to stay legible. Leader lines still meet the exact price.
export function liveMarkup(p, o, { svg, stroke, box, text, width, height, palette, yAt, dark }) {
  const extra = isExtra(p.symbol)
  const halfTick = market(p.symbol).tick / 2
  const showDelta = !extra && o.mode === 'delta'
  const colors =
    dark && o.theme === 'graphite' ? ['#dadce1', '#a8abb2', '#d5d9de'] : flowThemes[o.theme]
  const [up, down, time] = [o.up || colors[0], o.down || colors[1], o.time || colors[2]]
  const cap = (width * Math.min(o.width, o.vp && o.tpo ? 36 : 55)) / 100
  const opacity = o.opacity / 100
  let body = '',
    rules = '',
    labels = ''
  const two = o.vp && o.tpo
  const priorType = o.vp ? 'vp' : 'tpo'
  const prior = !extra && o.priorRth && p.priorRth?.[priorType]
  const labelBounds = []
  const peakDelta = showDelta ? Math.max(1, ...p.rows.map((r) => Math.abs(2 * r.up - r.volume))) : 1
  const rows = p.rows.map((r) => {
    const a = yAt(r.high + halfTick),
      b = yAt(r.low - halfTick)
    const h = Math.abs(b - a)
    return { a: Math.min(a, b), b: Math.max(a, b), h, mid: (a + b) / 2 }
  })
  for (const name of ['vp', 'tpo']) {
    const dist = p[name]
    if (!o[name] || !dist) continue
    const tpo = name === 'tpo',
      left = (o.placement === 'left') !== (two && tpo)
    const inset = tpo && o.ib && p.ib ? 11 : 2
    const start = left ? inset : width - inset,
      dir = left ? 1 : -1
    const accent = tpo ? time : palette.ink
    const lightLabel =
      [1, 3, 5].reduce(
        (sum, idx, i) => sum + [0.299, 0.587, 0.114][i] * parseInt(accent.slice(idx, idx + 2), 16),
        0,
      ) > 155
    const prefix = tpo ? 't' : 'v'
    const edge = (x) => start + dir * x
    const columns = tpo && tpoColumns(p, o, dist.max, Math.max(1, cap - inset + 2))
    const block = tpo ? columns.step : cap / dist.max
    const extent = tpo ? columns.width : cap
    if (o.shade)
      body += box(0, rows[dist.high].a, width, rows[dist.low].b, alpha(tpo ? time : up, 0.045))
    for (const [i, r] of p.rows.entries()) {
      const { a, b, h, mid } = rows[i]
      if (b < 0 || a > height) continue
      const val = tpo ? r.blocks : r.volume
      if (!val) continue
      const delta = !tpo && showDelta ? 2 * r.up - r.volume : null
      const length =
        delta != null ? (cap * Math.abs(delta)) / peakDelta : columns.split ? extent : val * block
      const fade = opacity * (i >= dist.low && i <= dist.high ? 1 : 0.48)
      const end = a + Math.max(0.45, h - Math.min(h * 0.14, 0.8))
      const bar = (from, to, color) => box(edge(from), a, edge(to), end, alpha(color, fade))
      if (tpo) {
        body += tpoRow(r, columns, {
          svg,
          box,
          palette,
          x: start,
          right: !left,
          a,
          b,
          fade,
          color: time,
          letters: o.letters,
          single: o.singles && p.singles.has(i),
          latest: o.developing && r.lastBlock === p.latestBlock,
          peak: o.showPOC && i === dist.poc,
        })
      } else if (o.mode === 'split') {
        const split = r.up * block
        body += bar(0, split, up) + bar(split, length, down)
      } else body += bar(0, length, delta < 0 ? down : up)
      if (o.values && h >= 12 && width >= 360) {
        const n =
          extra && !tpo
            ? formatVolume(p.symbol, val)
            : Math.round(delta ?? val).toLocaleString('en-US')
        body += text(edge(length + 4), mid + 3.5, n, palette.ink, 10, left ? 'start' : 'end')
      }
    }
    if (tpo && o.ib && p.ib) {
      const x = edge(-7)
      let bracket = stroke(x, yAt(p.ib[1]), x, yAt(p.ib[0]), palette.amber, 2.5)
      for (const value of p.ib)
        bracket += stroke(x, yAt(value), edge(-1), yAt(value), palette.amber, 1.5)
      rules += svg(
        'g',
        { 'data-ib': true, 'data-ib-high': p.ib[1], 'data-ib-low': p.ib[0] },
        bracket,
      )
    }

    const items = [
      ['VAH', dist.vah],
      ['POC', dist.price],
      ['VAL', dist.val],
    ]
      .filter(([k]) => o['show' + k])
      .map(([k, v]) => ({ k, v, y: yAt(v) }))
      .filter(({ y }) => y >= 0 && y < height)
      .sort((a, b) => a.y - b.y)
    let prev = 2
    for (const [i, { k, v, y }] of items.entries()) {
      const peak = k === 'POC'
      const ink = peak ? accent : tpo ? time : palette.axis
      const Y = Math.round(y) + 0.5
      const lane = (two ? width / 2 : width) - inset
      const margin = o.values && width >= 360 ? (tpo ? 29 : 52) : 0
      const lineStart = tpo || margin ? extent + margin + 1 : 0
      const target = two ? edge(lane) : left ? width : 0
      if (lineStart < lane)
        rules += svg(
          'g',
          { 'data-level': prefix + k, 'data-price': v },
          stroke(
            edge(lineStart),
            Y,
            target,
            Y,
            alpha(ink, peak ? 0.93 : 0.8),
            peak ? 1.35 : 1,
            peak ? '' : '4 3',
          ),
        )
      const offset = extent + margin + 5
      const room = lane - offset - 3
      if (!o.labels || room < 38 || height < items.length * 17 + 2) continue
      const compact = room < 101 || width < (two ? 515 : 300)
      const tag = prefix + k + (compact ? '' : '  ' + formatPrice(p.symbol, v))
      const len = compact ? 38 : 101
      const x = edge(offset)
      const yLabel = Math.min(height - (items.length - i) * 17, Math.max(prev, Y - 8))
      prev = yLabel + 17
      const a = left ? x : x - len
      labelBounds.push({ x: a, end: a + len, y: yLabel })
      if (Math.abs(yLabel + 8 - Y) > 2) labels += stroke(x - dir * 8, Y, x, yLabel + 8, ink)
      labels +=
        svg('rect', {
          x: a,
          y: yLabel,
          width: len,
          height: 16,
          rx: 2,
          fill: peak ? accent : alpha(palette.bg, 0.94),
        }) +
        text(
          a + len / 2,
          yLabel + 11.5,
          tag,
          peak ? (lightLabel ? '#141518' : '#ffffff') : ink,
          10.5,
          'middle',
        )
    }
  }
  // Keep the prior session in the open price lane. With both studies on,
  // plot prior volume levels and keep both sets of prices in the panel.
  if (prior) {
    const pad = cap + 5 + (o.values && width >= 360 ? 48 : 0)
    const x1 = two || o.placement === 'left' ? pad : 0
    const x2 = width - (two || o.placement === 'right' ? pad : 0)
    const full = x2 - x1 >= 326
    const len = full ? 118 : 51
    const x = (x1 + x2 - len) / 2
    const ink = palette.amber
    for (const [k, v] of [
      ['VAH', prior.vah],
      ['POC', prior.price],
      ['VAL', prior.val],
    ]) {
      if (!o['show' + k]) continue
      const y = Math.round(yAt(v)) + 0.5
      if (y < 0 || y >= height || x2 <= x1) continue
      const peak = k === 'POC'
      const label = (full ? 'Prior ' : 'p') + (priorType === 'vp' ? 'v' : 't') + k
      rules += svg(
        'g',
        { 'data-prior-rth': k, 'data-price': v, 'data-type': priorType },
        stroke(x1, y, x2, y, alpha(ink, peak ? 0.92 : 0.72), peak ? 1.5 : 1, peak ? '7 3' : '2 4'),
      )
      if (!o.labels || x2 - x1 < len + 4) continue
      const top = Math.max(2, Math.min(height - 18, y - 8))
      const Y = [0, 17, -17, 34, -34, 51, -51]
        .map((d) => top + d)
        .find(
          (candidate) =>
            candidate >= 1 &&
            candidate <= height - 17 &&
            !labelBounds.some(
              (b) => x < b.end + 2 && x + len > b.x - 2 && Math.abs(candidate - b.y) < 17,
            ),
        )
      if (Y === undefined) continue
      labelBounds.push({ x, end: x + len, y: Y })
      if (Math.abs(Y + 8 - y) > 2) labels += stroke(x - 3, y, x, Y + 8, ink)
      labels +=
        svg('rect', { x, y: Y, width: len, height: 16, rx: 2, fill: alpha(palette.bg, 0.97) }) +
        text(
          x + len / 2,
          Y + 11.5,
          label + (full ? '  ' + formatPrice(p.symbol, v) : ''),
          ink,
          10.5,
          'middle',
        )
    }
  }
  return svg(
    'g',
    {
      class: 'live-flow',
      'pointer-events': 'none',
      'data-volume': p.volume,
      'data-tpo': p.tpo?.total || 0,
      'data-vp-poc': p.vp?.price ?? '',
      'data-tpo-poc': p.tpo?.price ?? '',
      'data-last': p.last,
      'data-scope': o.scope,
      'data-method': o.method,
      'data-step': p.stride,
      'data-singles': p.singles.size,
      'data-vp-vah': p.vp?.vah ?? '',
      'data-vp-val': p.vp?.val ?? '',
      'data-tpo-vah': p.tpo?.vah ?? '',
      'data-tpo-val': p.tpo?.val ?? '',
      'data-prior-rth-poc': prior?.price ?? '',
    },
    body + rules + labels,
  )
}
