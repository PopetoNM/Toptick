import { bar, bucket, clock, gapLimit, lower, series } from './engine.js'
import { displayTime } from './chart-time.js'
import { market } from './markets.js'
import { visibleAt } from './drawing-style.js'
import { themeKey } from './preferences.js'

// Keep the submitting pane's chart even if another pane is selected before
// a limit fills, or the trader switches resolutions to manage the position.
export function entryView(view, symbol) {
  const key = themeKey(view)
  return {
    tf: view.tf?.[symbol] || view.base,
    chart: {
      dark: !!view.dark,
      [key]: { ...view[key] },
      borders: view.borders ?? !view.dark,
      showWicks: view.showWicks !== false,
      gridH: !!view.gridH,
      gridV: !!view.gridV,
      candleStyle: view.candleStyle || 'candles',
    },
  }
}

// ICT session windows in New York wall time. FX and crypto store UTC.
export function tradeSession(t) {
  const local = displayTime(t.start, 'ET', 1, t.symbol)
  const hour = (((local % 86400) + 86400) % 86400) / 3600
  const name =
    hour >= 20 || hour < 2
      ? 'Asia'
      : hour < 8
        ? 'London'
        : hour < 12
          ? 'NY AM'
          : hour < 13
            ? 'NY lunch'
            : hour < 17
              ? 'NY PM'
              : 'Evening'
  return { name, time: clock(local), local }
}

const levels = [
  ['ATH', 1, /\b(?:ATH|all\s*time\s*highs?)\b/i],
  ['EQH', 1, /\b(?:EQH|equal highs?)\b/i],
  ['EQL', -1, /\b(?:EQL|equal lows?)\b/i],
  ['PDH', 1, /\b(?:PDH|(?:previous|prior) day(?:'s)? high)\b/i],
  ['PDL', -1, /\b(?:PDL|(?:previous|prior) day(?:'s)? low)\b/i],
  ['PWH', 1, /\b(?:PWH|(?:previous|prior) week(?:'s)? high)\b/i],
  ['PWL', -1, /\b(?:PWL|(?:previous|prior) week(?:'s)? low)\b/i],
  ['BSL', 1, /\b(?:BSL|buy[ -]?side liquidity)\b/i],
  ['SSL', -1, /\b(?:SSL|sell[ -]?side liquidity)\b/i],
  ...['Asia', 'London', 'NY', 'Session'].flatMap((name) => [
    [name + ' high', 1, new RegExp('\\b' + name + ' high\\b', 'i')],
    [name + ' low', -1, new RegExp('\\b' + name + ' low\\b', 'i')],
  ]),
]
const setups = [
  ['CISD', /\bCISD\b/i],
  ['Liq sweep', /\b(?:liq(?:uidity)? )?sweep\b/i],
  ['LRL', /\bLRL\b/i],
  ['SMT', /\bSMT\b/i],
  ['IFVG', /\b(?:IFVG|invers(?:e|ion) FVG)\b/i],
  ['FVG', /\bFVG\b/i],
  ['Order block', /\b(?:OB|order block)\b/i],
]
const flatLines = new Set(['line', 'extended', 'ray', 'arrow'])
const pointLevels = new Set(['horizontal', 'hray', 'text', 'callout', 'price', 'cross'])
function band(d, tick) {
  if (!Number.isFinite(d.a?.v)) return
  const p = d.a.v
  if (pointLevels.has(d.type)) return [p, p]
  if (!Number.isFinite(d.b?.v)) return
  if (d.type === 'rect' || (flatLines.has(d.type) && Math.abs(p - d.b.v) <= tick))
    return [Math.min(p, d.b.v), Math.max(p, d.b.v)]
}

// An unlabelled horizontal drawing is evidence only when two distinct,
// already-confirmed pivots at its price predate the entry. Never use the
// exit candle or a future shoulder to "confirm" the earlier setup.
function equalPivots(rows, level, dir, tick) {
  const edge = dir > 0 ? 'high' : 'low'
  let last = -Infinity,
    hits = 0
  for (let i = 1; i < rows.length - 1; i++) {
    const v = rows[i][edge]
    if ((v - level) * dir > tick) hits = 0
    if (Math.abs(v - level) > tick || i - last < 2) continue
    if ((v - rows[i - 1][edge]) * dir > 0 && (v - rows[i + 1][edge]) * dir > 0) {
      hits++
      last = i
    }
  }
  return hits >= 2
}

export function detectDrawingContext(t, journal, feed) {
  const tick = market(t.symbol).tick
  const tolerance = tick + Number.EPSILON * Math.max(Math.abs(t.exit), 1)
  const tf = journal.tf || journal.base
  const row = feed?.length ? bar(feed, lower(feed, t.end + 1, 6) - 1, t.symbol) : null
  const lag = journal.source?.startsWith('pair-') ? gapLimit(journal.base) : journal.base - 1
  const confluences = new Set()
  let target, candles
  const eligible =
    row &&
    t.end - row.time <= lag &&
    t.dir * (t.exit - t.entry) > 0 &&
    ['Target', 'Flatten', 'Reduce', 'Reverse'].includes(t.why)
  function evidence(d, through) {
    if (d.symbol !== t.symbol || !visibleAt(d, tf) || !Number.isFinite(d.a?.t) || d.a.t > through)
      return
    const range = band(d, tick)
    if (!range) return
    const [lo, hi] = range
    const label = String(d.text || '')
      .trim()
      .replace(/[_‐‑–—-]+/g, ' ')
    const near = (v) => Number.isFinite(v) && v >= lo - tolerance && v <= hi + tolerance
    return { lo, hi, label, near }
  }
  // Old journals have only one snapshot. An empty entry snapshot is meaningful.
  for (const d of journal.entryDrawings ?? journal.drawings) {
    const entry = evidence(d, t.start)
    if (!entry?.label) continue
    const { near, label } = entry
    if (near(journal.entryPrice ?? t.entry)) {
      const match = setups.find(([, pattern]) => pattern.test(label))
      if (match) confluences.add(match[0])
    }
    if (near(journal.initialStop ?? t.stop)) {
      if (/\bHRL\b/i.test(label)) confluences.add('HRL at SL')
      if (/\bprotected (?:SL|stop|high|low)\b/i.test(label)) confluences.add('Protected SL')
    }
  }
  if (!eligible) return { target, confluences: [...confluences] }
  for (const d of journal.drawings) {
    const exit = evidence(d, t.end)
    if (!exit?.near(t.exit)) continue
    const { lo, hi, label } = exit
    const level = Math.abs(t.exit - lo) <= Math.abs(t.exit - hi) ? lo : hi
    if (Math.abs(t.exit - level) > tolerance || row.low > level || row.high < level) continue
    const named = levels.find(([, side, pattern]) => side === t.dir && pattern.test(label))
    if (named) {
      target = { name: named[0], price: level, evidence: 'Marked level' }
      break
    }
    if (
      label ||
      d.a.t > t.start ||
      !(flatLines.has(d.type) || ['horizontal', 'hray'].includes(d.type))
    )
      continue
    candles ??= series(feed, bucket(t.start, tf, t.symbol) - 1, tf, 120, t.symbol)
    if (equalPivots(candles, level, t.dir, tolerance))
      target = {
        name: t.dir > 0 ? 'EQH' : 'EQL',
        price: level,
        evidence: 'Two equal ' + (t.dir > 0 ? 'highs' : 'lows'),
      }
  }
  return { target, confluences: [...confluences] }
}
