import { confirmed, legs, orderBlock, gap, bounds } from './liquidity.js'

const swing = { period: 3, max: 50 }
const wings = ' Length sets the bars on each side of a confirmed swing.'
const zone = { overlay: true, lines: ['Upper', 'Midpoint', 'Lower'] }
const pulse = { histogram: true, levels: [0] }

// A failed swing needs a close beyond the reaction extreme strictly
// BETWEEN the pivot and its raid. Track it as we go, even on long legs.
function probe(t, n, d) {
  const key = d > 0 ? 'peak' : 'trough'
  const pivot = confirmed(t, n, d)
  const old = t.prev(key, null)
  const b = t.b()
  const reaction = (bar) => (d > 0 ? bar.low : bar.high)
  const extend = d > 0 ? Math.min : Math.max
  const broken = old && (d > 0 ? b.high > old.price : b.low < old.price)
  let next = null
  if (pivot) {
    let trigger = reaction(b)
    for (let k = 1; k < n; k++) trigger = extend(trigger, reaction(t.b(k)))
    next = { price: pivot.p, trigger }
  } else if (old && !broken) next = { price: old.price, trigger: extend(old.trigger, reaction(b)) }
  t.put(key, next)
  return broken ? old : null
}

function failure(t, n) {
  const b = t.b()
  const high = probe(t, n, 1)
  const low = probe(t, n, -1)
  const trap = high || low
  const d = high ? -1 : 1
  let pending = t.prev('pending', null)
  let result = 0
  if (pending && (t.i - pending.i > 20 || (b.close - pending.tip) * pending.d < 0)) pending = null
  if (pending && (b.close - pending.trigger) * pending.d > 0) {
    result = pending.d
    pending = null
  }
  if (trap && !(high && low) && (b.close - trap.price) * d > 0)
    pending = { i: t.i, d, trigger: trap.trigger, tip: high ? b.high : b.low }
  t.put('pending', pending)
  return t.i < 2 * n + 2 ? NaN : result
}

// The shoulder becomes tradable on the break of the neckline. The
// shoulder itself is historical and is never drawn back onto its pivot.
function quasimodo(t, n) {
  const {
    points: [head, neck, shoulder],
    changed,
  } = legs(t, n)
  const b = t.b()
  let candidate = t.prev('candidate', null)
  let live = t.prev('live', null)
  if (changed) {
    candidate =
      shoulder && (head.p - shoulder.p) * head.d > 0 && (shoulder.p - neck.p) * head.d > 0
        ? { d: head.d, neck: neck.p, head: head.p, shoulder: shoulder.p }
        : null
  }
  if (candidate && (b.close - candidate.head) * candidate.d > 0) candidate = null
  if (candidate && (b.close - candidate.neck) * candidate.d < 0) {
    live = { ...candidate, i: t.i }
    candidate = null
  }
  if (live && (t.i - live.i > 50 || (b.close - live.head) * live.d > 0)) live = null
  t.put('candidate', candidate)
  t.put('live', live)
  return live ? [live.shoulder, live.head, live.neck] : NaN
}

function reclaimed(t, n) {
  const { flipped } = orderBlock(t, n)
  const b = t.b()
  let broken = t.prev('broken', null)
  let live = t.prev('reclaimed', null)
  const failed = (z) => (z.d > 0 ? b.close < z.low : b.close > z.high)
  if (live && (t.i - live.i > 50 || failed(live))) live = null
  if (broken && t.i - broken.i > 50) broken = null
  if (broken && failed(broken)) {
    live = { ...broken, d: -broken.d, i: t.i }
    broken = null
  }
  t.put('broken', flipped || broken)
  return bounds(t.put('reclaimed', live))
}

function breakaway(t, n) {
  const high = t.highest('h', t.b(2).high, n)
  const low = t.lowest('l', t.b(2).low, n)
  const z = gap(t)
  const b = t.b()
  const middle = t.b(1)
  let live = t.prev('live', null)
  if (live && (t.i - live.i > n || (live.d > 0 ? b.low <= live.high : b.high >= live.low)))
    live = null
  if (
    z &&
    (z.d > 0
      ? middle.open <= high && middle.close > high && b.low > high
      : middle.open >= low && middle.close < low && b.high < low)
  )
    live = z
  return bounds(t.put('live', live))
}

export const liquiditySetups = [
  {
    id: 'sfp',
    name: 'Swing Failure Pattern',
    alias: 'SFP ICT liquidity grab confirmation SMC',
    ...swing,
    ...pulse,
    help:
      'After a one-sided swing breach and close back inside, wait up to 20 bars for a close beyond the intervening reaction extreme. A close past the raid cancels. +1 bullish, −1 bearish.' +
      wings,
    calc: failure,
  },
  {
    id: 'quasimodo',
    name: 'Quasimodo Levels',
    alias: 'QM QML over and under supply demand SMC',
    ...swing,
    overlay: true,
    lines: ['Left shoulder', 'Head', 'Neckline'],
    help:
      'A new higher high or lower low followed by a close through the intervening swing activates the prior shoulder. Levels expire after 50 bars or a close beyond the head.' +
      wings,
    calc: quasimodo,
  },
  {
    id: 'reclaimed-ob',
    name: 'Reclaimed Order Block',
    alias: 'ICT SMC reclaimed OB breaker block',
    ...swing,
    ...zone,
    help:
      'Track the latest failed displacement order block. A second close through the opposite edge within 50 bars restores its original direction. Ends on another failure or after 50 bars.' +
      wings,
    calc: reclaimed,
  },
  {
    id: 'breakaway-fvg',
    name: 'Breakaway Fair Value Gap',
    alias: 'ICT BISI SIBI FVG imbalance breakout',
    period: 20,
    ...zone,
    help: 'A three-bar gap where the middle body breaks the previous N-bar high or low and the third candle stays entirely beyond it. Show the newest untouched gap for N bars or until the first wick retest.',
    calc: breakaway,
  },
]

function strat(bar, prev) {
  const high = bar.high > prev.high,
    low = bar.low < prev.low
  return high && low ? 3 : Number(high) - Number(low)
}

export const barSetups = [
  {
    id: 'strat-212',
    name: 'The Strat 2-1-2',
    alias: 'TheStrat 212 continuation reversal inside bar price action',
    ...pulse,
    help: 'A directional candle, an inside candle, then a one-sided break of the inside range. + for up, − for down. Magnitude 1 continues the first direction, 2 reverses it. Outside bars are excluded.',
    calc(t) {
      if (t.i < 3) return NaN
      const first = strat(t.b(2), t.b(3)),
        last = strat(t.b(), t.b(1))
      if (Math.abs(first) !== 1 || Math.abs(last) !== 1 || strat(t.b(1), t.b(2)) !== 0) return 0
      return last * (first === last ? 1 : 2)
    },
  },
  {
    id: 'mother-bar',
    name: 'Mother Bar Compression',
    alias: 'Master candle inside bars coil consolidation price action',
    period: 3,
    max: 50,
    overlay: true,
    lines: ['High', 'Low', 'Upside target', 'Downside target'],
    help: 'After N consecutive candles contained in the same mother range, show its edges and one-range projections. A wick outside ends the setup and starts a new range.',
    calc(t, n) {
      let box = t.prev('box', null)
      const b = t.b()
      if (!box || b.high > box.high || b.low < box.low) box = { i: t.i, high: b.high, low: b.low }
      t.put('box', box)
      const r = box.high - box.low
      return r > 0 && t.i - box.i >= n ? [box.high, box.low, box.high + r, box.low - r] : NaN
    },
  },
]
