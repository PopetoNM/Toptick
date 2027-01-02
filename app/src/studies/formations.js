// Confirm a running extreme after n bars on its right. The opposite candidate
// starts on the NEXT bar, since the high/low order inside a bar is unknown.
// Ignore an ambiguous initial outside bar until one of its extremes is retested.
// x is the actual extreme's index, never the index at which we emit a value.
function swings(t, n) {
  const { high, low, close } = t.b()
  if (
    !(
      Number.isFinite(high) &&
      Number.isFinite(low) &&
      Number.isFinite(close) &&
      close >= low &&
      close <= high
    )
  ) {
    t.put('legs', null)
    return null
  }
  let { top, bottom, points = [] } = t.prev('legs', null) || {}
  const last = points.at(-1)?.side
  if (last !== 1 && (!top || high >= top.y)) top = { x: t.i, y: high, side: 1 }
  if (last !== -1 && (!bottom || low <= bottom.y)) bottom = { x: t.i, y: low, side: -1 }

  let candidate
  if (last) candidate = last > 0 ? bottom : top
  else if (top.x !== bottom.x) candidate = top.x < bottom.x ? top : bottom

  const turn = candidate && t.i - candidate.x >= n ? candidate : null
  if (turn) {
    // Nine points cover both double shoulders and a full impulse plus ABC.
    points = [...points.slice(-8), turn]
    // The next swing can start before this one confirms. Seed it from the
    // entire right-hand window, newest first so ties keep the later index.
    const side = -turn.side
    const key = side > 0 ? 'high' : 'low'
    let y = t.b()[key],
      x = t.i
    for (let k = 1; k < n; k++) {
      const price = t.b(k)[key]
      if (side * (price - y) > 0) {
        y = price
        x = t.i - k
      }
    }
    top = side > 0 ? { x, y, side } : null
    bottom = side < 0 ? { x, y, side } : null
  }
  t.put('legs', { top, bottom, points })
  return { points, turn }
}

const confirmed =
  'Length counts bars without matching or extending the extreme. Turns appear at confirmation.'
const direction = '+1 up, −1 down, 0 otherwise.'
const defaults = { period: 3, min: 2, max: 100 }
const distance = (a, b) => Math.abs(a.y - b.y)
const slope = (a, b) => (b.y - a.y) / (b.x - a.x)
const extend = (a, b, x) => b.y + slope(a, b) * (x - b.x)
const between = (v, min, max) => v >= min - 1e-9 && v <= max + 1e-9
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance + 1e-9
const spread = (...values) => Math.max(...values) - Math.min(...values)

// Mirror once so that each detector starts at a high. The same geometry
// handles both orientations. Results are converted back to chart coordinates.
function pattern(id, name, count, help, match, wait = false) {
  return {
    id,
    name,
    ...defaults,
    histogram: true,
    levels: [0],
    help: [
      help,
      wait
        ? 'Watch closes from confirmation for up to one pattern span. A close past the opposite edge cancels.'
        : '',
      direction,
      confirmed,
    ]
      .filter(Boolean)
      .join(' '),
    calc(t, n) {
      const state = swings(t, n)
      const ready = state && state.points.length >= count
      let fresh
      if (ready && state.turn) {
        const points = state.points.slice(-count)
        const sign = points[0].side
        const normalized = points.map(({ x, y }) => ({ x, y: y * sign }))
        const result = match(normalized)
        if (!wait) return result ? sign * result : 0
        if (result) {
          const expiry = t.i + points.at(-1).x - points[0].x
          fresh = { ...result, sign, until: Math.min(result.until ?? expiry, expiry) }
        }
      }
      if (!wait) return ready ? 0 : NaN
      const pending = t.prev('setup', null)
      let signal = 0
      let next = null
      if (ready) {
        // Evaluate an existing setup first, even if a new turn confirms now.
        for (const box of [pending, fresh]) {
          if (!box || t.i > box.until) continue
          const hi = boundary(box.upper, t.i)
          const lo = boundary(box.lower, t.i)
          if (hi <= lo) continue
          const price = box.sign * t.b().close
          const side = price > hi ? 1 : price < lo ? -1 : 0
          if (!side) next = box
          else if (!box.bias || side === box.bias) {
            signal = side * box.sign
            next = null
            break
          }
        }
      }
      t.put('setup', next)
      return ready ? signal : NaN
    },
  }
}

const boundary = (edge, x) => (typeof edge === 'number' ? edge : extend(edge[0], edge[1], x))
const band = (upper, lower, bias = 0) => ({ upper, lower, bias })
const breakout = (...args) => pattern(...args, true)

// Local M/W and reversal structures. Compare deviations with the depth of the
// formation so the same tolerances apply to small and large contracts.
function shoulders([a, b, c, d, e]) {
  const height = c.y - Math.max(b.y, d.y)
  return (
    Math.min(a.y, e.y) > Math.max(b.y, d.y) &&
    c.y - Math.max(a.y, e.y) >= 0.18 * height &&
    near(a.y, e.y, 0.2 * height) &&
    near(b.y, d.y, 0.25 * height) &&
    between((c.x - a.x) / (e.x - c.x), 0.4, 2.5)
  )
}

function oneTwoThree([a, b, c, d, e]) {
  // C is the trend extreme (point 1), D the reaction and E the failed retest.
  return c.y > a.y && d.y > b.y && between((e.y - d.y) / (c.y - d.y), 0.25, 0.85)
}

const reversals = [
  breakout(
    'double-top-bottom',
    'Double Top / Bottom',
    3,
    'Two peaks or troughs within 10% of the deeper leg. A close through the intervening swing confirms the reversal.',
    ([a, b, c]) => {
      const rim = Math.max(a.y, c.y)
      if (near(a.y, c.y, 0.1 * (rim - b.y))) return band(rim, b.y, -1)
    },
  ),
  breakout(
    'triple-top-bottom',
    'Triple Top / Bottom',
    5,
    'Three extremes within 12% of the range, with reactions within 25%. A close past both reactions confirms.',
    ([a, b, c, d, e]) => {
      const rim = Math.max(a.y, c.y, e.y)
      const neck = Math.min(b.y, d.y)
      const h = rim - neck
      if (spread(a.y, c.y, e.y) <= 0.12 * h && near(b.y, d.y, 0.25 * h)) return band(rim, neck, -1)
    },
  ),
  breakout(
    'head-shoulders',
    'Head and Shoulders',
    5,
    'Head clears shoulders by at least 18% of height. Shoulders match within 20%, necks within 25%, left and right durations within a factor of 2.5. Watches the sloping neckline in either direction.',
    (p) => {
      const [, b, c, d] = p
      if (shoulders(p)) return band(c.y, [b, d], -1)
    },
  ),
  breakout(
    'complex-head-shoulders',
    'Complex Head and Shoulders',
    9,
    'Two shoulders on each side of the head. All four must cluster within 25% of depth. Uses the neckline between the two inner reactions.',
    ([a, b, c, d, e, f, g, h, i]) => {
      const height = e.y - Math.max(d.y, f.y)
      if (
        shoulders([c, d, e, f, g]) &&
        e.y - Math.max(a.y, i.y) >= 0.18 * height &&
        spread(a.y, c.y, g.y, i.y) <= 0.25 * height &&
        spread(b.y, d.y, f.y, h.y) <= 0.3 * height
      )
        return band(e.y, [d, f], -1)
    },
  ),
  breakout(
    'bump-run',
    'Bump and Run Reversal',
    6,
    'A rising or falling base line, then a final drive at least twice as steep as the prior push and twice as far from the base. Watches for a break back through the base.',
    ([a, b, c, d, e, f]) => {
      // First point is a high, so the baseline runs across falling highs.
      const lead = b.y - extend(a, c, b.x)
      const bump = f.y - extend(a, c, f.x)
      if (
        c.y < a.y &&
        d.y < b.y &&
        e.y < c.y &&
        near(extend(a, c, e.x), e.y, 0.35 * Math.abs(lead)) &&
        lead < 0 &&
        bump <= 2 * lead &&
        slope(d, f) <= 2 * slope(b, d)
      )
        return band([a, c], f.y, 1)
    },
  ),
  breakout(
    'rounding-turn',
    'Rounding Top / Bottom',
    9,
    'Swing approximation of a rounded turn. Five extremes trace a dome or bowl, flattening at the centre, with matching rims. Watches the outer reaction level.',
    ([a, b, c, d, e, f, g, h, i]) => {
      const depth = e.y - Math.min(b.y, h.y)
      if (
        a.y < c.y &&
        c.y < e.y &&
        e.y > g.y &&
        g.y > i.y &&
        slope(a, c) > slope(c, e) &&
        slope(e, g) > slope(g, i) &&
        d.y > b.y &&
        f.y > h.y &&
        near(a.y, i.y, 0.2 * depth) &&
        near(b.y, h.y, 0.2 * depth)
      )
        return band(e.y, Math.min(b.y, h.y), -1)
    },
  ),
  breakout(
    'v-turn',
    'V Reversal',
    3,
    'A thrust at least twice the prior leg. Watches for a close retracing the entire thrust within 1.5 times its duration from the extreme.',
    ([a, b, c]) => {
      if (c.y - b.y >= 2 * (a.y - b.y))
        return { ...band(c.y, b.y, -1), until: c.x + 1.5 * (c.x - b.x) }
    },
  ),
  breakout(
    'cup-handle',
    'Cup and Handle',
    7,
    'An approach at least as large as the cup precedes two rims matching within 10% of depth around a three-turn basin. Handle retraces 10–40% of cup depth in less time than the cup. Watches the rim break, including inverted cups.',
    ([a, b, c, d, e, f, g]) => {
      // Inverted cup: two low rims, high basin and a shallow upward handle.
      const rim = Math.min(b.y, f.y)
      const depth = Math.max(c.y, e.y) - rim
      if (
        a.y - b.y >= depth &&
        near(b.y, f.y, 0.1 * depth) &&
        near(c.y, e.y, 0.2 * depth) &&
        d.y > rim + 0.5 * depth &&
        between((g.y - f.y) / depth, 0.1, 0.4) &&
        g.x - f.x < f.x - b.x
      )
        return band(g.y, rim, -1)
    },
  ),
  breakout(
    'one-two-three',
    '1-2-3 Reversal',
    5,
    'After a higher high and higher low or the mirror, a failed retest recovers 25–85% of the reaction. Triggers through point 2.',
    (p) => oneTwoThree(p) && band(p[2].y, p[3].y, -1),
  ),
  breakout(
    'two-b',
    '2B Reversal',
    5,
    'After a trending pair of swings the next extreme exceeds its predecessor by up to 25% of the last reaction. A close back inside that old extreme triggers.',
    ([a, b, c, d, e]) => {
      if (c.y > a.y && d.y > b.y && e.y > c.y && e.y - c.y <= 0.25 * (c.y - d.y))
        return band(e.y, c.y, -1)
    },
  ),
  breakout(
    'ross-hook',
    'Ross Hook',
    7,
    'Following a 1-2-3 turn, the next swing breaks point 2. A pullback holds inside point 3. Triggers on continuation through the hook extreme.',
    (p) => {
      const [, , , d, e, f, g] = p
      if (oneTwoThree(p) && f.y < d.y && g.y < e.y) return band(g.y, f.y, -1)
    },
  ),
  breakout(
    'three-pushes',
    'Three Push Exhaustion',
    7,
    'Three advances past prior extremes with successively smaller gains, plus rising reactions or the mirror. Confirms through the final reaction.',
    ([a, b, c, d, e, f, g]) => {
      const first = c.y - a.y,
        second = e.y - c.y,
        third = g.y - e.y
      if (first > second && second > third && third > 0 && b.y < d.y && d.y < f.y)
        return band(g.y, f.y, -1)
    },
  ),
  breakout(
    'wolfe-wave',
    'Wolfe Wave',
    5,
    'Converging 1–3 and 2–4 lines. Point 4 lies inside 1–2, point 5 overshoots 1–3. Watches a close back across 1–3.',
    ([a, b, c, d, e]) => {
      if (
        c.y > a.y &&
        d.y > b.y &&
        d.y < a.y &&
        slope(b, d) > slope(a, c) &&
        extend(b, d, e.x) < extend(a, c, e.x) &&
        e.y > extend(a, c, e.x)
      )
        return band(e.y, [a, c], -1)
    },
  ),
  breakout(
    'range-trap',
    'Rectangle False Break',
    6,
    'Two flat pairs of extremes, then a range break and return. A close past the middle of the old range confirms the trap.',
    ([a, b, c, d, e, f]) => {
      const h = a.y - b.y
      if (
        near(a.y, c.y, 0.1 * h) &&
        near(b.y, d.y, 0.1 * h) &&
        e.y > Math.max(a.y, c.y) + 0.1 * h &&
        f.y < Math.min(a.y, c.y)
      )
        return band(e.y, (a.y + b.y + c.y + d.y) / 4, -1)
    },
  ),
  breakout(
    'throwback',
    'Breakout Retest',
    6,
    'A break of two matching extremes by at least 20% of range, then a retest within 10% of the old boundary. Triggers on a new extreme.',
    ([a, b, c, d, e, f]) => {
      const h = a.y - Math.min(b.y, d.y)
      if (
        near(a.y, c.y, 0.1 * h) &&
        e.y >= Math.max(a.y, c.y) + 0.2 * h &&
        near(f.y, (a.y + c.y) / 2, 0.1 * h)
      )
        return band(e.y, f.y, 1)
    },
  ),
  breakout(
    'relief-bounce',
    'Dead Cat Bounce',
    5,
    'A sudden move at least twice both prior swings and twice their average speed, then a 15–50% relief move. Watches a resumption through the shock extreme in either direction.',
    ([a, b, c, d, e]) => {
      const shock = c.y - d.y
      if (
        shock >= 2 * Math.max(distance(a, b), distance(b, c)) &&
        shock / (d.x - c.x) >= ((distance(a, b) + distance(b, c)) * 2) / (c.x - a.x) &&
        between((e.y - d.y) / shock, 0.15, 0.5)
      )
        return band(e.y, d.y, -1)
    },
  ),
]

// Fit each rail through the first and third contact. Use the same time
// interval for both slopes even if the swings have very different durations.
function rails([a, b, c, d, e, f]) {
  const width = extend(a, e, b.x) - b.y
  if (
    width <= 0 ||
    extend(b, f, a.x) >= a.y ||
    extend(a, e, f.x) <= f.y ||
    !near(extend(a, e, c.x), c.y, 0.12 * width) ||
    !near(extend(b, f, d.x), d.y, 0.12 * width)
  )
    return
  const scale = (f.x - b.x) / width
  const upper = slope(a, e) * scale
  const lower = slope(b, f) * scale
  const diff = upper - lower
  const flatHigh = Math.abs(upper) <= 0.12
  const flatLow = Math.abs(lower) <= 0.12
  let shape
  if (flatHigh && flatLow) shape = 'rectangle'
  else if (flatHigh || flatLow) {
    if (diff < -0.2) shape = 'flat-triangle'
    if (diff > 0.2) shape = 'flat-broadening'
  } else if (upper * lower < 0) {
    shape = diff < 0 ? 'triangle' : 'megaphone'
  } else if (Math.abs(diff) <= 0.12) shape = 'channel'
  else if (diff < -0.2) shape = 'wedge'
  else if (diff > 0.2) shape = 'broadening-wedge'
  return { shape, box: band([a, e], [b, f]) }
}

function railPattern(id, name, description) {
  return breakout(
    id,
    name,
    6,
    description +
      ' Three touches per line. Flatness and middle-touch tolerance use 12% of initial width. Signals the first close outside.',
    (points) => {
      const fit = rails(points)
      if (fit?.shape === id) return fit.box
    },
  )
}

function pause([a, b, c, d, e, f], pennant) {
  // Downward pole followed by five alternating correction points.
  const pole = a.y - b.y
  const width = c.y - b.y
  const upper = slope(c, e)
  const lower = slope(b, f)
  if (
    pole < 2.5 * width ||
    Math.max(c.y, e.y) - b.y > 0.5 * pole ||
    b.x - a.x > f.x - b.x ||
    d.y <= b.y ||
    f.y <= d.y ||
    !near(extend(b, f, d.x), d.y, 0.15 * width) ||
    extend(c, e, f.x) <= f.y
  )
    return
  if (pennant ? upper < 0 : upper > 0 && Math.abs(upper - lower) * (f.x - b.x) <= 0.15 * width)
    return band([c, e], [b, f], -1)
}

const formations = [
  railPattern(
    'triangle',
    'Symmetrical Triangle',
    'Lower highs and higher lows form converging lines.',
  ),
  railPattern(
    'flat-triangle',
    'Ascending / Descending Triangle',
    'One flat side and one approaching side narrow the formation by over 20%.',
  ),
  railPattern(
    'wedge',
    'Rising / Falling Wedge',
    'Both lines slope the same way, narrowing by over 20%.',
  ),
  railPattern(
    'megaphone',
    'Broadening Formation',
    'Higher highs and lower lows form an expanding megaphone.',
  ),
  railPattern(
    'flat-broadening',
    'Right-Angled Broadening Formation',
    'One flat side and one receding side widen the range by over 20%.',
  ),
  railPattern(
    'broadening-wedge',
    'Broadening Wedge',
    'Both lines slope the same way, widening by over 20%.',
  ),
  railPattern(
    'rectangle',
    'Rectangle Breakout',
    'Nearly horizontal support and resistance define a trading range.',
  ),
  railPattern(
    'channel',
    'Trend Channel Breakout',
    'Parallel rising or falling lines with at most 12% change in width.',
  ),
  breakout(
    'flag',
    'Flag',
    6,
    'Pole at least 2.5 times the initial pause range. A parallel countertrend channel gives back at most half the pole. Only a break in the pole direction counts.',
    (p) => pause(p, false),
  ),
  breakout(
    'pennant',
    'Pennant',
    6,
    'Pole at least 2.5 times the initial pause range. Converging highs and lows give back at most half the pole. Only a break in the pole direction counts.',
    (p) => pause(p, true),
  ),
  breakout(
    'diamond',
    'Diamond',
    8,
    'An expanding pair of extremes, then two nested pairs. Last pair spans less than 65% of maximum width. Watches the two contracting edges.',
    ([a, b, c, d, e, f, g, h]) => {
      if (
        c.y > a.y &&
        d.y < b.y &&
        c.y > e.y &&
        e.y > g.y &&
        d.y < f.y &&
        f.y < h.y &&
        g.y - h.y < 0.65 * (c.y - d.y)
      )
        return band([c, g], [d, h])
    },
  ),
  breakout(
    'measured-move',
    'Measured Move',
    3,
    'A 33–67% correction sets a target one full first leg beyond the correction. Signals a close through that target before the correction extreme fails.',
    ([a, b, c]) => {
      const leg = a.y - b.y
      if (between((c.y - b.y) / leg, 0.33, 0.67)) return band(c.y, c.y - leg, -1)
    },
  ),
  pattern(
    'staircase',
    'Staircase Trend',
    6,
    'Three pairs of strictly higher highs and lows or lower highs and lows. Marks each complete staircase in the direction of progress.',
    ([a, b, c, d, e, f]) => {
      if (a.y < c.y && c.y < e.y && b.y < d.y && d.y < f.y) return 1
      if (a.y > c.y && c.y > e.y && b.y > d.y && d.y > f.y) return -1
    },
  ),
]

function impulse([a, b, c, d, e, f]) {
  // Standard non-diagonal impulse, excluding truncated fifths.
  return (
    c.y < a.y && d.y < b.y && e.y < b.y && f.y < d.y && c.y - d.y >= Math.min(a.y - b.y, e.y - f.y)
  )
}

const waves = [
  pattern(
    'elliott-impulse',
    'Elliott Impulse',
    6,
    'Five-wave impulse direction. Wave 2 holds the origin, 3 is not shortest, 4 stays clear of 1, and 5 sets a new extreme. Local swing rules only.',
    (p) => impulse(p) && -1,
  ),
  pattern(
    'elliott-zigzag',
    'Elliott Zigzag Correction',
    9,
    'After a five-wave impulse, B retraces 25–80% of A and C passes A. Marks the original trend direction at C. No lower-degree wave count.',
    (p) => {
      const [, , , , , f, g, h, i] = p
      return impulse(p) && between((g.y - h.y) / (g.y - f.y), 0.25, 0.8) && i.y > g.y && -1
    },
  ),
  pattern(
    'elliott-flat',
    'Elliott Flat Correction',
    9,
    'After a five-wave impulse, B retraces 90–110% of A and C ends within 20% of the A extreme. Marks the original trend at C. Local geometry only.',
    (p) => {
      const [, , , , , f, g, h, i] = p
      const length = g.y - f.y
      return (
        impulse(p) && between((g.y - h.y) / length, 0.9, 1.1) && near(i.y, g.y, 0.2 * length) && -1
      )
    },
  ),
]

// Ratios are absolute distances, identical for rising and falling versions.
// Named XABCD families need confluence of B, C, CD projection and D location.
// Fixed Fibonacci targets allow +/- 0.04 ratio units, ranges are inclusive.
const target = (ratio, value) => near(ratio, value, 0.04)
function xabcd(id, name, bRange, projection, dTarget) {
  const bText = Array.isArray(bRange) ? bRange.join('–') : bRange + ' ±0.04'
  return pattern(
    id,
    name,
    5,
    'Harmonic reversal at D. AB/XA ' +
      bText +
      ', BC/AB 0.382–0.886, CD/BC ' +
      projection.join('–') +
      ', AD/XA ' +
      dTarget +
      ' ±0.04.',
    ([x, a, b, c, d]) => {
      const xa = distance(x, a),
        ab = distance(a, b),
        bc = distance(b, c)
      const retrace = ab / xa
      const bFits = Array.isArray(bRange) ? between(retrace, ...bRange) : target(retrace, bRange)
      return (
        bFits &&
        between(bc / ab, 0.382, 0.886) &&
        between(distance(c, d) / bc, ...projection) &&
        target(distance(a, d) / xa, dTarget) &&
        -1
      )
    },
  )
}
const harmonics = [
  pattern(
    'abcd',
    'AB=CD',
    4,
    'Harmonic reversal at D when CD matches AB within 7%, BC retraces 38.2–88.6%, and leg durations are within a factor of two.',
    ([a, b, c, d]) => {
      const ab = distance(a, b)
      return (
        between(distance(b, c) / ab, 0.382, 0.886) &&
        near(distance(c, d) / ab, 1, 0.07) &&
        between((d.x - c.x) / (b.x - a.x), 0.5, 2) &&
        1
      )
    },
  ),
  xabcd('gartley', 'Gartley', 0.618, [1.13, 1.618], 0.786),
  xabcd('bat', 'Bat', [0.382, 0.5], [1.618, 2.618], 0.886),
  xabcd('butterfly', 'Butterfly', 0.786, [1.618, 2.24], 1.27),
  xabcd('crab', 'Crab', [0.382, 0.618], [2.24, 3.618], 1.618),
  pattern(
    'cypher',
    'Cypher',
    5,
    'Harmonic reversal at D. B retraces 38.2–61.8% of XA, XC spans 127.2–141.4% of XA, and D retraces 78.6% of XC within 4 percentage points.',
    ([x, a, b, c, d]) => {
      const xa = distance(x, a),
        xc = distance(x, c)
      return (
        between(distance(a, b) / xa, 0.382, 0.618) &&
        between(xc / xa, 1.272, 1.414) &&
        target(distance(c, d) / xc, 0.786) &&
        -1
      )
    },
  ),
  pattern(
    'shark',
    'Shark',
    5,
    'OXABC harmonic reversal at C. A is inside OX. AB/XA 1.13–1.618, BC/AB 1.618–2.24, XC/OX near 0.886 or 1.13 (±0.04).',
    ([o, x, a, b, c]) => {
      const xa = distance(x, a),
        ab = distance(a, b),
        xc = distance(x, c) / distance(o, x)
      return (
        a.y < o.y &&
        between(ab / xa, 1.13, 1.618) &&
        between(distance(b, c) / ab, 1.618, 2.24) &&
        (target(xc, 0.886) || target(xc, 1.13)) &&
        -1
      )
    },
  ),
  pattern(
    'five-zero',
    'Harmonic 5-0',
    6,
    'OXABCD reversal at D. A is inside OX. AB extends XA by a factor of 1.13–1.618, BC spans 1.618–2.24 AB and D retraces 50% of BC within 4 percentage points.',
    ([o, x, a, b, c, d]) => {
      const ab = distance(a, b),
        bc = distance(b, c)
      return (
        a.y < o.y &&
        between(ab / distance(x, a), 1.13, 1.618) &&
        between(bc / ab, 1.618, 2.24) &&
        target(distance(c, d) / bc, 0.5) &&
        1
      )
    },
  ),
  pattern(
    'three-drives',
    'Three Drives',
    6,
    'Harmonic reversal after three drives with 61.8–78.6% pullbacks. Drives 2 and 3 each extend the prior pullback by a factor of 1.272–1.618, with durations within a factor of two.',
    ([a, b, c, d, e, f]) => {
      const bc = distance(b, c),
        cd = distance(c, d),
        de = distance(d, e)
      return (
        between(bc / distance(a, b), 0.618, 0.786) &&
        between(cd / bc, 1.272, 1.618) &&
        between(de / cd, 0.618, 0.786) &&
        between(distance(e, f) / de, 1.272, 1.618) &&
        between((d.x - c.x) / (f.x - e.x), 0.5, 2) &&
        1
      )
    },
  ),
]

function tool(id, name, count, help, measure, options = {}) {
  return {
    id,
    name,
    ...defaults,
    ...options,
    help: help + ' ' + confirmed,
    calc(t, n) {
      const state = swings(t, n)
      if (!state || state.points.length < count) return NaN
      return measure(state.points.slice(-count), t)
    },
  }
}

const overlays = (...lines) => ({ overlay: true, lines })
const ratios = [0.236, 0.382, 0.5, 0.618, 0.786]
const retrace = (a, b, r) => b.y + (a.y - b.y) * r
const signed = { histogram: true, levels: [0] }
const swingTools = [
  tool(
    'zigzag',
    'Confirmed ZigZag',
    1,
    'Holds the last confirmed swing price as a step. No backfill to the extreme bar or provisional final leg.',
    ([a]) => a.y,
    { overlay: true },
  ),
  tool(
    'swing-size',
    'Swing Size',
    2,
    'Signed change in price points between the two latest confirmed turns. Positive values are up legs.',
    ([a, b]) => b.y - a.y,
    signed,
  ),
  tool(
    'swing-clock',
    'Swing Duration',
    2,
    'Bars between the last two extremes and bars since the latest confirmed extreme, including its confirmation delay.',
    ([a, b], t) => [b.x - a.x, t.i - b.x],
    { lines: ['Completed leg', 'Elapsed'] },
  ),
  tool(
    'swing-retracement',
    'Live Swing Retracement',
    2,
    'Current close as a percentage retracement of the last confirmed leg. Negative values extend it. Above 100 means a full reversal.',
    ([a, b], t) => (100 * (b.y - t.b().close)) / (b.y - a.y),
    { levels: [0, 50, 100] },
  ),
  tool(
    'swing-efficiency',
    'Swing Efficiency',
    6,
    'Signed net move divided by the path length of five completed swings, in percent. Near zero indicates backtracking.',
    (p) => {
      let path = 0
      for (let k = 1; k < p.length; k++) path += distance(p[k - 1], p[k])
      return (100 * (p[5].y - p[0].y)) / path
    },
    { levels: [-100, 0, 100] },
  ),
  tool(
    'swing-symmetry',
    'Swing Symmetry',
    4,
    'Last drive as a percentage of the preceding drive in the same direction. At 100 the lengths or durations match.',
    ([a, b, c, d]) => [(100 * distance(c, d)) / distance(a, b), (100 * (d.x - c.x)) / (b.x - a.x)],
    { lines: ['Distance %', 'Time %'], levels: [100] },
  ),
  tool(
    'swing-overlap',
    'Swing Overlap',
    4,
    'Shared price interval of two successive same-direction drives divided by their combined span. High percentages indicate congestion.',
    ([a, b, c, d]) => {
      const hi = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y))
      const lo = Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y))
      return (100 * Math.max(0, hi - lo)) / spread(a.y, b.y, c.y, d.y)
    },
    { levels: [0, 50, 100] },
  ),
  tool(
    'swing-lines',
    'Swing Trend Lines',
    4,
    'Projects the latest pair of highs and pair of lows until they intersect or one formation span passes after the last extreme.',
    ([a, b, c, d], t) => {
      if (t.i - d.x > d.x - a.x) return NaN
      const first = extend(a, c, t.i),
        second = extend(b, d, t.i)
      const [high, low] = a.side > 0 ? [first, second] : [second, first]
      return high > low ? [high, low] : NaN
    },
    overlays('Highs', 'Lows'),
  ),
  tool(
    'pitchfork',
    'Andrews Pitchfork',
    3,
    'Median from the first extreme through the midpoint of the next two, with parallels through those extremes. Stops one formation span past the last extreme.',
    ([a, b, c], t) => {
      if (t.i - c.x > c.x - a.x) return NaN
      const rate = ((b.y + c.y) / 2 - a.y) / ((b.x + c.x) / 2 - a.x)
      const at = (p) => p.y + rate * (t.i - p.x)
      const first = at(b),
        second = at(c)
      return [Math.max(first, second), at(a), Math.min(first, second)]
    },
    overlays('Upper', 'Median', 'Lower'),
  ),
]

const fibonacci = [
  tool(
    'fib-retracement',
    'Fibonacci Retracement',
    2,
    'Static pullback prices from the end of the last confirmed swing toward its origin. Includes the conventional 50% midpoint.',
    ([a, b]) => ratios.map((r) => retrace(a, b, r)),
    overlays('23.6%', '38.2%', '50%', '61.8%', '78.6%'),
  ),
  tool(
    'fib-extension',
    'Trend-Based Fibonacci Extension',
    3,
    'Projects the first leg from the third extreme, in the original direction. A 100% projection gives equal legs.',
    ([a, b, c]) => [0.618, 1, 1.272, 1.618, 2.618].map((r) => c.y + (b.y - a.y) * r),
    overlays('61.8%', '100%', '127.2%', '161.8%', '261.8%'),
  ),
  tool(
    'fib-fan',
    'Fibonacci Fan',
    2,
    'Rays from the first extreme through 38.2%, 50% and 61.8% retracements at the second extreme. Stops after one more leg duration.',
    ([a, b], t) => {
      const run = (t.i - a.x) / (b.x - a.x)
      return run <= 2 ? [0.382, 0.5, 0.618].map((r) => a.y + run * (retrace(a, b, r) - a.y)) : NaN
    },
    overlays('38.2%', '50%', '61.8%'),
  ),
  tool(
    'fib-channel',
    'Fibonacci Channel',
    3,
    'Baseline joins the first and third extremes. The middle extreme sets the signed channel width. Projects parallels for one more formation span.',
    ([a, b, c], t) => {
      if (t.i - c.x > c.x - a.x) return NaN
      const width = b.y - extend(a, c, b.x)
      const base = extend(a, c, t.i)
      return [0, 0.618, 1, 1.618].map((r) => base + r * width)
    },
    overlays('Base', '61.8%', '100%', '161.8%'),
  ),
  tool(
    'fib-zones',
    'Fibonacci Time Zones',
    2,
    'Bars remaining until the next 2, 3, 5, 8, 13, 21 or 34 multiple of the last leg duration from its start. Zero on a zone. Resets on each confirmed turn.',
    ([a, b], t) => {
      for (const k of [2, 3, 5, 8, 13, 21, 34]) {
        const left = a.x + k * (b.x - a.x) - t.i
        if (left >= 0) return left
      }
      return NaN
    },
    { levels: [0] },
  ),
  tool(
    'fib-cluster',
    'Fibonacci Confluence',
    4,
    'Nearest midpoint of matching retracements from two of the last three legs. Checks 23.6%, 38.2%, 50%, 61.8% and 78.6%. Match tolerance is 3% of the shorter leg. Blank without a match.',
    (p, t) => {
      const close = t.b().close
      let nearest = NaN,
        gap = Infinity
      for (let i = 0; i < 2; i++) {
        for (let j = i + 1; j < 3; j++) {
          const tolerance = 0.03 * Math.min(distance(p[i], p[i + 1]), distance(p[j], p[j + 1]))
          for (const r of ratios) {
            const first = retrace(p[i], p[i + 1], r)
            for (const s of ratios) {
              const other = retrace(p[j], p[j + 1], s)
              const mid = (first + other) / 2
              if (near(first, other, tolerance) && Math.abs(close - mid) < gap) {
                nearest = mid
                gap = Math.abs(close - mid)
              }
            }
          }
        }
      }
      return nearest
    },
    { overlay: true },
  ),
]

export default [...reversals, ...formations, ...waves, ...harmonics, ...swingTools, ...fibonacci]
