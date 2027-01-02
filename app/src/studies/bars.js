// All offsets are chart bars, including across session boundaries. Synthetic
// charts advance on the close, so they never have to guess which wick came first.
const { abs, max, min, sign } = Math
const finite = Number.isFinite
const span = (b) => b.high - b.low
const body = (b) => b.close - b.open
const size = (b) => abs(body(b))
const top = (b) => max(b.open, b.close)
const bottom = (b) => min(b.open, b.close)
const upper = (b) => b.high - top(b)
const lower = (b) => bottom(b) - b.low
const mid = (b) => (b.high + b.low) / 2
const contains = (b, x) => b.low <= x && x <= b.high
const outside = (x, b) => (x > b.high ? 1 : x < b.low ? -1 : 0)
const overlap = (a, b, c, d) => max(0, min(b, d) - max(a, c))
const ratio = (x, y) => (y === 0 ? 0 : x / y)
const pct = (x, y) => 100 * ratio(x, y)
const clip = (x) => max(0, min(1, x))
const pulse = { histogram: true, levels: [0] }
const ohlc = { overlay: true, lines: ['Open', 'High', 'Low', 'Close'] }

function streak(t, d) {
  const prior = t.prev('streak', 0)
  return t.put('streak', d === sign(prior) ? prior + d : d)
}

function heikin(t, b = t.b()) {
  const open = t.prev('haOpen', (b.open + b.close) / 2)
  const close = (b.open + b.high + b.low + b.close) / 4
  t.put('haOpen', (open + close) / 2)
  return [open, max(open, b.high), min(open, b.low), close]
}

function endpoint(t, n, field) {
  // Least-squares projection at the right edge, computed about the sample mean.
  const mean = t.sma(field, t.b()[field], n)
  if (!finite(mean)) return NaN
  let sum = 0
  for (let k = 0; k < n; k++) sum += ((n - 1) / 2 - k) * (t.b(k)[field] - mean)
  return mean + (6 * sum) / (n * (n + 1))
}

// Freeze the first nonzero Wilder ATR as a grid unit. Recalculating the grid
// from the latest ATR would move old boxes every time the displayed range grew.
function grid(t, n) {
  const atr = t.rma('atr', t.tr(), n)
  const locked = t.prev('grid', null)
  if (locked || !(atr > 0)) return locked
  return t.put('grid', { unit: atr, origin: t.b().close })
}

function boxCount(price, edge, unit) {
  // Subtracting two large prices can put an exact box one ulp below
  // its boundary. Allow only the roundoff attributable to those prices.
  const tolerance = min(1e-8, ((abs(price) + abs(edge)) * Number.EPSILON) / unit)
  return sign(price - edge) * Math.floor(abs(price - edge) / unit + tolerance)
}

const transforms = [
  {
    id: 'heikin-ashi',
    name: 'Heikin Ashi',
    alias: 'HA',
    ...ohlc,
    help: 'Synthetic OHLC. The close averages all four prices. The open is the previous synthetic body midpoint, seeded with the first real body midpoint.',
    calc: (t) => heikin(t),
  },
  {
    id: 'smoothed-ha',
    name: 'Smoothed Heikin Ashi',
    alias: 'SHA',
    ...ohlc,
    period: 10,
    help: 'Smooth each real price by EMA before the recursive Heikin Ashi transform. A second EMA of the same length smooths the four synthetic lines.',
    calc(t, n) {
      const b = t.b()
      const a = heikin(t, {
        open: t.ema('o', b.open, n),
        high: t.ema('h', b.high, n),
        low: t.ema('l', b.low, n),
        close: t.ema('c', b.close, n),
      })
      return a.map((v, k) => t.ema('post' + k, v, n))
    },
  },
  {
    id: 'ha-flip',
    name: 'Heikin Ashi Reversal Price',
    overlay: true,
    help: 'Real close that would leave the current synthetic body flat. Above it the candle is bullish. Accounts for a close that would extend the current high or low.',
    calc(t) {
      const b = t.b()
      const [open] = heikin(t)
      if (!t.i) return NaN
      const target = 4 * open - b.open - b.high - b.low
      if (target > b.high) return (target + b.high) / 2
      if (target < b.low) return (target + b.low) / 2
      return target
    },
  },
  {
    id: 'ha-trend',
    name: 'Heikin Ashi Clean Trend',
    ...pulse,
    help: 'Counts consecutive rising Heikin Ashi bodies without a lower shadow, or falling bodies without an upper shadow. Negative counts mark declines. A shadow against the move resets the count.',
    calc(t) {
      const [o, h, l, c] = heikin(t)
      return streak(t, c > o && l === o ? 1 : c < o && h === o ? -1 : 0)
    },
  },
  {
    id: 'regression-bars',
    name: 'Linear Regression Candles',
    alias: 'LinReg Candles',
    period: 11,
    ...ohlc,
    help: 'Fits a separate least-squares line to each OHLC series and plots the latest endpoints. Synthetic extremes expand if needed to contain the fitted open and close.',
    calc(t, n) {
      const o = endpoint(t, n, 'open'),
        h = endpoint(t, n, 'high'),
        l = endpoint(t, n, 'low'),
        c = endpoint(t, n, 'close')
      return finite(o + h + l + c) ? [o, max(h, o, c), min(l, o, c), c] : NaN
    },
  },
  {
    id: 'value-chart',
    name: 'Value Chart',
    period: 5,
    max: 7,
    lines: ['Open', 'High', 'Low', 'Close'],
    levels: [-8, -4, 0, 4, 8],
    help: 'Short-window value bars. Distances from the mean high-low midpoint use one fifth of the mean bar range as a unit. ±4 and ±8 mark increasingly stretched prices.',
    calc(t, n) {
      const b = t.b()
      const center = t.sma('center', mid(b), n)
      const unit = t.sma('unit', span(b), n) / 5
      return unit > 0 ? [b.open, b.high, b.low, b.close].map((x) => (x - center) / unit) : NaN
    },
  },
  {
    id: 'line-break',
    name: 'Line Break Chart',
    alias: 'Three Line Break',
    overlay: true,
    period: 3,
    lines: ['Line open', 'Line close'],
    help: 'A new close extends the last line or reverses through the far edge of the last N completed lines. Uses available lines at startup. Unchanged lines carry forward.',
    calc(t, n) {
      const c = t.b().close
      const lines = t.prev('lines', [])
      const [o, p] = lines.at(-1) ?? [t.b(1).close, t.b(1).close]
      if (!finite(p)) return NaN
      const d = sign(c - p),
        last = sign(p - o)
      if (!d) return [o, p]
      const reversal = last && d !== last
      if (reversal && lines.some(([a, b]) => (d > 0 ? c <= max(a, b) : c >= min(a, b))))
        return [o, p]
      const next = [reversal ? o : p, c]
      t.put('lines', [...lines.slice(1 - n), next])
      return next
    },
  },
  {
    id: 'renko',
    name: 'Renko Bricks',
    overlay: true,
    lines: ['Brick open', 'Brick close'],
    period: 14,
    help: 'Last completed close-based brick. Size and origin lock at the first positive N-bar Wilder ATR and its close. Continuations need one brick, reversals two. Flat until the first brick.',
    calc(t, n) {
      const fixed = grid(t, n)
      if (!fixed) return NaN
      const { unit, origin } = fixed
      const [open, close] = t.prev('brick', [origin, origin])
      const count = boxCount(t.b().close, close, unit)
      if (abs(count) < (count * (close - open) < 0 ? 2 : 1)) return [open, close]
      return t.put('brick', [close + (count - sign(count)) * unit, close + count * unit])
    },
  },
  {
    id: 'point-figure',
    name: 'Point and Figure Column',
    alias: 'P&F PnF',
    period: 14,
    ...pulse,
    help: 'Signed box count in the current X (+) or O (−) column. Uses closes and a three-box reversal. Box size and origin lock at the first positive N-bar Wilder ATR and its close.',
    calc(t, n) {
      const fixed = grid(t, n)
      if (!fixed) return NaN
      const { unit, origin } = fixed
      const [edge, column] = t.prev('column', [origin, 0])
      const boxes = boxCount(t.b().close, edge, unit)
      const flip = boxes * column < 0
      if (abs(boxes) < (flip ? 3 : 1)) return column
      const length = flip ? boxes : column + boxes
      t.put('column', [edge + boxes * unit, length])
      return length
    },
  },
  {
    id: 'kagi',
    name: 'Kagi Reversal Line',
    period: 14,
    overlay: true,
    lines: ['Kagi', 'Reversal'],
    help: 'Tracks the extreme close of a Kagi leg and the price that would reverse it. One prior Wilder ATR sets the reversal distance at each turn and stays fixed along that leg.',
    calc(t, n) {
      const atr = t.rma('atr', t.tr(1), n)
      const c = t.b().close
      const [edge, d, step] = t.prev('leg', [t.b(1).close, 0, atr])
      if (!(step > 0)) return NaN
      const flip = d && d * (c - edge) <= -step
      const direction = flip ? -d : d || sign(c - edge)
      const next = direction * (c - edge) > 0 ? c : edge
      const unit = flip && atr > 0 ? atr : step
      t.put('leg', [next, direction, unit])
      return [next, next - direction * unit]
    },
  },
]

function location(b) {
  return ratio(b.close - b.low - (b.high - b.close), span(b))
}

const pressure = [
  {
    id: 'bop',
    name: 'Balance of Power',
    alias: 'BOP',
    ...pulse,
    help: 'Signed open-to-close movement divided by the bar range. +1 and −1 mean the body spans the entire range. A flat bar reads zero.',
    calc: (t) => ratio(body(t.b()), span(t.b())),
  },
  {
    id: 'qstick',
    name: 'Qstick',
    alias: 'Chande Kroll',
    period: 8,
    levels: [0],
    help: 'Average signed candle body in points. Positive values mean closes above their own opens have outweighed negative bodies.',
    calc: (t, n) => t.sma('body', body(t.b()), n),
  },
  {
    id: 'clv',
    name: 'Close Location Value',
    alias: 'CLV',
    ...pulse,
    help: 'The close on a scale from −1 at the low to +1 at the high. The midpoint and flat bars read zero regardless of candle color.',
    calc: (t) => location(t.b()),
  },
  {
    id: 'composition',
    name: 'Candle Anatomy',
    alias: 'Body and Wick Percentages',
    lines: ['Upper wick', 'Body', 'Lower wick'],
    help: 'How much of the range each wick and the real body occupy, in percent. Flat bars show zero on all three lines.',
    calc(t) {
      const b = t.b()
      return [upper(b), size(b), lower(b)].map((x) => pct(x, span(b)))
    },
  },
  {
    id: 'shadow-balance',
    name: 'Wick Pressure',
    period: 14,
    ...pulse,
    help: 'Total lower minus upper shadow length as a percentage of all shadow length. Positive values show more rejection below the bodies. No shadows reads zero.',
    calc(t, n) {
      const u = t.sum('upper', upper(t.b()), n),
        l = t.sum('lower', lower(t.b()), n)
      return pct(l - u, l + u)
    },
  },
  {
    id: 'wick-stack',
    name: 'Stacked Wicks',
    period: 10,
    lines: ['Upper', 'Lower'],
    help: 'Counts earlier upper wicks sharing a price interval with the current upper wick, and likewise for lower wicks. Touching at a single price does not count.',
    calc(t, n) {
      if (t.i < n) return NaN
      const b = t.b()
      let u = 0,
        l = 0
      for (let k = 1; k <= n; k++) {
        const a = t.b(k)
        if (overlap(top(a), a.high, top(b), b.high) > 0) u++
        if (overlap(a.low, bottom(a), b.low, bottom(b)) > 0) l++
      }
      return [u, l]
    },
  },
  {
    id: 'wick-refill',
    name: 'Wick Refill',
    lines: ['Prior upper', 'Prior lower'],
    help: 'Percentage of each previous wick now covered by the real body. A gap across a wick leaves it uncovered. Absent wicks read zero.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b()
      return [
        pct(overlap(top(a), a.high, bottom(b), top(b)), upper(a)),
        pct(overlap(a.low, bottom(a), bottom(b), top(b)), lower(a)),
      ]
    },
  },
  {
    id: 'body-surprise',
    name: 'Candle Body Z-Score',
    period: 20,
    levels: [-2, 0, 2],
    help: 'Signed body minus the mean signed body of the previous N bars, in prior population standard deviations. Blank when the reference bodies have identical sizes and directions.',
    calc(t, n) {
      const x = body(t.b(1))
      const mean = t.sma('mean', x, n),
        dev = t.sd('dev', x, n)
      return dev > 0 ? (body(t.b()) - mean) / dev : NaN
    },
  },
  {
    id: 'color-run',
    name: 'Candle Color Streak',
    ...pulse,
    help: 'Consecutive closes above their own open count up. Closes below their own open count down. A flat body resets the streak.',
    calc: (t) => streak(t, sign(body(t.b()))),
  },
  {
    id: 'persistence',
    name: 'Candle Color Persistence',
    period: 20,
    lines: ['After green', 'After red'],
    levels: [50],
    help: 'Percentage of positive bodies followed by another positive body, and negative by negative, across N pairs. Excludes pairs containing a flat body. Missing directions read zero.',
    calc(t, n) {
      const a = sign(body(t.b(1))),
        b = sign(body(t.b()))
      const up = t.sum('up', t.i ? +(a > 0 && b !== 0) : NaN, n)
      const down = t.sum('down', t.i ? +(a < 0 && b !== 0) : NaN, n)
      const uu = t.sum('uu', +(a > 0 && b > 0), n),
        dd = t.sum('dd', +(a < 0 && b < 0), n)
      return finite(up + down) ? [pct(uu, up), pct(dd, down)] : NaN
    },
  },
  {
    id: 'extreme-finish',
    name: 'Strong Close Frequency',
    period: 20,
    lines: ['Top quarter', 'Bottom quarter'],
    help: 'Percentage of bars closing in each outer quarter of the range. Flat bars count toward the sample but neither extreme.',
    calc(t, n) {
      const x = location(t.b())
      const up = t.sma('top', +(x >= 0.5), n),
        down = t.sma('bottom', +(x <= -0.5), n)
      return finite(up + down) ? [100 * up, 100 * down] : NaN
    },
  },
  {
    id: 'body-conflict',
    name: 'Candle Color Divergence',
    period: 20,
    lines: ['Green below', 'Red above'],
    help: 'Percentage of bars that closed green but below the previous close, or red but above it. High readings reveal gaps masking the intrabar direction.',
    calc(t, n) {
      const b = t.b(),
        delta = b.close - t.b(1).close
      const up = t.sma('up', t.i ? +(delta < 0 && body(b) > 0) : NaN, n)
      const down = t.sma('down', t.i ? +(delta > 0 && body(b) < 0) : NaN, n)
      return finite(up + down) ? [100 * up, 100 * down] : NaN
    },
  },
  {
    id: 'follow-excursion',
    name: 'Next Bar Excursions',
    alias: 'MFE MAE',
    period: 14,
    lines: ['Favorable', 'Adverse'],
    help: 'Average points reached from each open with and against the previous body direction. Both distances are positive. Pairs after flat bodies are excluded.',
    calc(t, n) {
      const b = t.b(),
        d = sign(body(t.b(1)))
      const count = t.sum('count', abs(d), n)
      const fav = t.sum('fav', d > 0 ? b.high - b.open : d < 0 ? b.open - b.low : 0, n)
      const adv = t.sum('adv', d > 0 ? b.open - b.low : d < 0 ? b.high - b.open : 0, n)
      return count > 0 ? [fav / count, adv / count] : NaN
    },
  },
  {
    id: 'path-efficiency',
    name: 'OHLC Path Efficiency',
    period: 14,
    levels: [0],
    help: 'Net close change as a signed percentage of the shortest path visiting both extremes in each bar, including jumps between bars. Actual intrabar travel may be longer.',
    calc(t, n) {
      const b = t.b()
      const distance = abs(b.open - t.b(1).close) + 2 * span(b) - size(b)
      return pct(b.close - t.b(n).close, t.sum('distance', distance, n))
    },
  },
  {
    id: 'body-payoff',
    name: 'Bull and Bear Body Size',
    period: 20,
    lines: ['Bull mean', 'Bear mean'],
    help: 'Mean size in points of rising and falling bodies separately. Compares impact per candle independently of how often each side occurs. No observations reads zero.',
    calc(t, n) {
      const x = body(t.b())
      const up = t.sum('up', max(x, 0), n),
        down = t.sum('down', max(-x, 0), n)
      const bulls = t.sum('bulls', +(x > 0), n),
        bears = t.sum('bears', +(x < 0), n)
      return finite(up + down) ? [ratio(up, bulls), ratio(down, bears)] : NaN
    },
  },
]

// Bar-to-bar tests use the preceding completed bar as their frame of
// reference. For example, a probe of a high and a close above it are different
// events. A bar may probe both sides but can only close through one side.
const interactions = [
  {
    id: 'shared-range',
    name: 'Common Range Width',
    period: 5,
    levels: [0],
    help: 'Lowest high minus highest low as a percentage of the total N-bar span. Above zero there is a price band shared by every bar. Negative values measure the separation.',
    calc(t, n) {
      const b = t.b()
      const shared = t.lowest('ceiling', b.high, n) - t.highest('floor', b.low, n)
      const width = t.highest('high', b.high, n) - t.lowest('low', b.low, n)
      return width === 0 ? 100 : pct(shared, width)
    },
  },
  {
    id: 'close-traffic',
    name: 'Close Revisit Density',
    period: 20,
    lines: ['Bodies', 'Wicks only'],
    help: 'Percentage of prior bars whose real bodies contain the latest close, versus those reaching it only by wick. Endpoints of the body count as body visits.',
    calc(t, n) {
      if (t.i < n) return NaN
      const x = t.b().close
      let inside = 0,
        tails = 0
      for (let k = 1; k <= n; k++) {
        const a = t.b(k)
        if (x >= bottom(a) && x <= top(a)) inside++
        else if (contains(a, x)) tails++
      }
      return [pct(inside, n), pct(tails, n)]
    },
  },
  {
    id: 'untouched',
    name: 'Untouched Price Age',
    period: 50,
    lines: ['At high', 'At low'],
    help: 'Number of consecutive preceding bars whose ranges did not include the current high or low. Capped at the lookback. Zero means the previous bar reached that price.',
    calc(t, n) {
      if (t.i < n) return NaN
      const age = (x) => {
        for (let k = 1; k <= n; k++) if (contains(t.b(k), x)) return k - 1
        return n
      }
      return [age(t.b().high), age(t.b().low)]
    },
  },
  {
    id: 'body-overlap',
    name: 'Body Overlap by Direction',
    period: 10,
    lines: ['Same color', 'Opposite color'],
    help: 'Percentage of total real body length retracing the preceding body. Separates pairs of matching colors from pairs of opposing colors. Flat bodies add no length.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const shared = overlap(bottom(a), top(a), bottom(b), top(b))
      const same = t.sum('same', body(a) * body(b) > 0 ? shared : 0, n)
      const opposite = t.sum('opposite', body(a) * body(b) < 0 ? shared : 0, n)
      const length = t.sum('length', t.i ? size(b) : NaN, n)
      return finite(length) ? [pct(same, length), pct(opposite, length)] : NaN
    },
  },
  {
    id: 'retained-extension',
    name: 'Range Extension Held',
    ...pulse,
    help: 'Net extension beyond the previous range still held at the close, as a signed percentage of the total extension on both sides. A return inside reads zero.',
    calc(t) {
      const a = t.b(1),
        b = t.b()
      const extension = max(0, b.high - a.high) + max(0, a.low - b.low)
      return pct(max(0, b.close - a.high) - max(0, a.low - b.close), extension)
    },
  },
  {
    id: 'prior-zones',
    name: 'Previous Candle Zones',
    lines: ['Open', 'Close'],
    levels: [-2, 0, 2],
    help: 'Maps the current open and close onto the prior candle. Zero is in its body, ±1 in its wicks and ±2 beyond its extremes. Positive is above.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1)
      const zone = (x) => 2 * outside(x, a) || (x > top(a) ? 1 : x < bottom(a) ? -1 : 0)
      return [zone(t.b().open), zone(t.b().close)]
    },
  },
  {
    id: 'retracement',
    name: 'Body Retracement',
    lines: ['Deepest', 'At close'],
    levels: [50, 100],
    help: 'Percent of the preceding real body retraced from its close, at the deepest counter-move and at this close. Capped at 100 on a full retrace. A previous flat body reads zero.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b()
      const depth = (x) => 100 * clip(ratio(a.close - x, body(a)))
      return [depth(body(a) > 0 ? b.low : b.high), depth(b.close)]
    },
  },
  {
    id: 'stairs',
    name: 'Stair Step Count',
    ...pulse,
    help: 'Counts consecutive bars with both a higher high and higher low, or both a lower high and lower low. Negative counts mark falling steps. Tied or opposing moves reset the count.',
    calc(t) {
      const a = t.b(1),
        b = t.b()
      const h = sign(b.high - a.high),
        l = sign(b.low - a.low)
      const run = streak(t, h === l ? h : 0)
      return t.i ? run : NaN
    },
  },
  {
    id: 'range-run',
    name: 'Range Expansion Streak',
    ...pulse,
    help: 'Positive counts show how many times the high-low range has grown in a row. Negative counts track consecutive contractions. Equal ranges reset the count.',
    calc(t) {
      const run = streak(t, t.i ? sign(span(t.b()) - span(t.b(1))) : 0)
      return t.i ? run : NaN
    },
  },
  {
    id: 'body-escape',
    name: 'Body Outside Prior Range',
    lines: ['Above', 'Below'],
    help: 'Share of the current real body above or below the preceding high-low range, in percent. A body can span both boundaries. Flat bodies read zero.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b()
      const above = max(0, top(b) - max(bottom(b), a.high))
      const below = max(0, min(top(b), a.low) - bottom(b))
      return [pct(above, size(b)), pct(below, size(b))]
    },
  },
  {
    id: 'halfback',
    name: 'Midpoint Test Rate',
    alias: 'Halfback',
    period: 20,
    lines: ['Test', 'Hold after test'],
    help: 'Percent of prior midpoints reached by the next bar. Hold is the share of those tests closing on the same side as the previous close. Exact midpoint closes do not hold.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b(),
        x = mid(a)
      const test = contains(b, x)
      const count = t.sum('count', t.i ? +test : NaN, n)
      const held = t.sum('held', +(test && (a.close - x) * (b.close - x) > 0), n)
      return finite(count) ? [pct(count, n), pct(held, count)] : NaN
    },
  },
  {
    id: 'conversion',
    name: 'Breakout Conversion Rate',
    period: 20,
    lines: ['Above highs', 'Below lows'],
    help: 'Of bars exceeding their preceding high or low, what percentage close beyond that boundary? Counts both tests on two-sided bars. Untested sides read zero.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const hi = t.sum('hi', t.i ? +(b.high > a.high) : NaN, n)
      const lo = t.sum('lo', t.i ? +(b.low < a.low) : NaN, n)
      const bull = t.sum('bull', +(b.close > a.high), n),
        bear = t.sum('bear', +(b.close < a.low), n)
      return finite(hi + lo) ? [pct(bull, hi), pct(bear, lo)] : NaN
    },
  },
  {
    id: 'breakout-outcomes',
    name: 'Breakout Follow-Through',
    period: 20,
    lines: ['Extended', 'Failed'],
    help: 'For closes beyond the preceding range, tracks how often the next close extends past the breakout bar or falls back across the broken boundary. Percent of resolved and stalled attempts combined.',
    calc(t, n) {
      const a = t.b(2),
        b = t.b(1),
        c = t.b().close
      const d = outside(b.close, a)
      const total = t.sum('total', t.i >= 2 ? abs(d) : NaN, n)
      const extended = t.sum('extend', +(d !== 0 && outside(c, b) === d), n)
      const failed = t.sum('fail', +(d !== 0 && outside(c, a) !== d), n)
      return finite(total) ? [pct(extended, total), pct(failed, total)] : NaN
    },
  },
  {
    id: 'range-traversal',
    name: 'Range Traversal',
    levels: [-100, 0, 100],
    help: 'How far the body crossed the preceding range, in percent of that range. Travel outside its boundaries is ignored. A complete downward crossing reads −100.',
    calc(t) {
      const a = t.b(1),
        b = t.b()
      return pct(sign(body(b)) * overlap(a.low, a.high, bottom(b), top(b)), span(a))
    },
  },
  {
    id: 'two-way',
    name: 'Two-Way Extension',
    period: 14,
    levels: [0, 50, 100],
    help: 'Of all points gained past prior highs and lows, what share was matched by an equal push on the opposite side of the same bar? 100 means balanced extensions, zero one-sided or none.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const up = max(0, b.high - a.high),
        down = max(0, a.low - b.low)
      return pct(t.sum('matched', 2 * min(up, down), n), t.sum('all', up + down, n))
    },
  },
]

// A window is empty space between consecutive high-low ranges. Even a large
// opening jump may leave no window if the bar trades back through the edge.
const windowSize = (a, b) => max(0, b.low - a.high) - max(0, a.low - b.high)
const jump = (a, b) => b.open - a.close

const gaps = [
  {
    id: 'window',
    name: 'Full Range Gap',
    alias: 'Rising Falling Window',
    ...pulse,
    help: 'Signed width in points between adjacent non-overlapping ranges. A higher range is positive, a lower range negative. A touch or overlap reads zero.',
    calc: (t) => windowSize(t.b(1), t.b()),
  },
  {
    id: 'drift',
    name: 'Gap and Body Drift',
    period: 20,
    lines: ['Gaps', 'Bodies'],
    levels: [0],
    help: 'Total points from close-to-open jumps and open-to-close moves across N bars. The lines add to net price change. Opposite signs reveal intrabar moves fighting the gaps.',
    calc(t, n) {
      const drift = t.sum('jumps', jump(t.b(1), t.b()), n)
      return finite(drift) ? [drift, t.b().close - t.b(n).close - drift] : NaN
    },
  },
  {
    id: 'jump-fade',
    name: 'Opening Jump Retracement',
    period: 20,
    lines: ['Touched', 'Held at close'],
    levels: [50, 100],
    help: 'Share of all close-to-open jump points retraced on their own bars, measured by both wicks and closes. Each jump contributes at most its size. A larger spread means more fills were given back.',
    calc(t, n) {
      const b = t.b(),
        gap = jump(t.b(1), b)
      const length = t.sum('length', abs(gap), n)
      const test = t.sum('test', min(abs(gap), gap > 0 ? b.open - b.low : b.high - b.open), n)
      const held = t.sum('held', min(abs(gap), max(0, -sign(gap) * body(b))), n)
      return finite(length) ? [pct(test, length), pct(held, length)] : NaN
    },
  },
  {
    id: 'open-windows',
    name: 'Unfilled Range Gaps',
    period: 20,
    lines: ['Up gaps', 'Down gaps'],
    help: 'Remaining points in all full range gaps formed over N bars. Later wicks reduce each gap. Reaching or crossing the far edge retires it, even on a jump.',
    calc(t, n) {
      if (t.i < n) return NaN
      // Scan newest to oldest. The running extremes already include every
      // later bar, so an earlier partial fill can never be undone.
      let low = t.b().low,
        high = t.b().high,
        up = 0,
        down = 0
      for (let k = 0; k < n; k++) {
        const a = t.b(k + 1)
        up += max(0, low - a.high)
        down += max(0, a.low - high)
        low = min(low, a.low)
        high = max(high, a.high)
      }
      return [up, down]
    },
  },
  {
    id: 'fill-age',
    name: 'Range Gap Closure Age',
    period: 30,
    ...pulse,
    help: 'Age in bars of the oldest full range gap first filled on this bar, up to N bars back. Positive for an up gap, negative for a down gap. A move across the far edge completes the fill.',
    calc(t, n) {
      if (t.i < n + 1) return NaN
      const b = t.b()
      let low = t.b(1).low,
        high = t.b(1).high,
        age = 0
      for (let k = 1; k <= n; k++) {
        const a = t.b(k + 1)
        if (low > a.high && b.low <= a.high) age = k
        if (high < a.low && b.high >= a.low) age = -k
        low = min(low, a.low)
        high = max(high, a.high)
      }
      return age
    },
  },
  {
    id: 'gap-survival',
    name: 'Range Gap Survival',
    period: 30,
    lines: ['Intact', 'Partial', 'Filled'],
    help: 'Counts full range gaps by status after three further bars. The window ends three bars ago so every candidate gets the same time. A cross through a gap counts as a fill.',
    calc(t, n) {
      const a = t.b(4),
        b = t.b(3)
      const gap = windowSize(a, b)
      const low = t.lowest('low', t.b().low, 3),
        high = t.highest('high', t.b().high, 3)
      const distance = gap > 0 ? low - a.high : a.low - high
      const count = t.sum('count', t.i >= 4 ? +(gap !== 0) : NaN, n)
      const open = t.sum('open', +(gap !== 0 && distance >= abs(gap)), n)
      const filled = t.sum('filled', +(gap !== 0 && distance <= 0), n)
      return finite(count) ? [open, count - open - filled, filled] : NaN
    },
  },
  {
    id: 'gap-defense',
    name: 'First Gap Retest',
    period: 20,
    ...pulse,
    help: 'Tracks the newest full range gap for N bars. On the first touch of its near edge, +1 marks an up gap defended by a close above it, −1 a down gap defended below. A full fill cancels the setup.',
    calc(t, n) {
      const b = t.b(),
        a = t.b(1)
      const zone = t.prev('zone', null)
      let active = zone && t.i - zone.i <= n ? zone : null
      let result = 0
      if (active) {
        const { d, near, far } = active
        const x = d > 0 ? b.low : b.high
        if (d * (x - near) <= 0) {
          if (d * (x - far) > 0 && d * (b.close - near) > 0) result = d
          active = null
        }
      }
      const d = sign(windowSize(a, b))
      t.put(
        'zone',
        d ? { d, near: d > 0 ? b.low : b.high, far: d > 0 ? a.high : a.low, i: t.i } : active,
      )
      return t.i >= 2 ? result : NaN
    },
  },
  {
    id: 'island',
    name: 'Island Reversal',
    period: 5,
    ...pulse,
    help: 'Looks for a cluster of up to N bars isolated by opposite full gaps sharing a price interval. Plots the island length, positive for a bottom and negative for a top, on the exit gap.',
    calc(t, n) {
      if (t.i < n + 1) return NaN
      const b = t.b()
      const d = sign(windowSize(t.b(1), b))
      if (!d) return 0
      let low = t.b(1).low,
        high = t.b(1).high
      for (let k = 1; k <= n; k++) {
        const before = t.b(k + 1)
        if (d > 0 ? high < min(before.low, b.low) : low > max(before.high, b.high)) return d * k
        low = min(low, before.low)
        high = max(high, before.high)
      }
      return 0
    },
  },
  {
    id: 'oops',
    name: 'Oops Reversal',
    alias: 'Larry Williams Oops',
    ...pulse,
    help: 'Close-confirmed reversal after opening completely outside the prior range. +1 for an open below the low and close back above it, −1 for the mirror move through the high.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b()
      return b.open < a.low && b.close > a.low ? 1 : b.open > a.high && b.close < a.high ? -1 : 0
    },
  },
  {
    id: 'gap-go',
    name: 'Gap and Go',
    ...pulse,
    help: 'A full gap followed by a close past the gap bar in the same direction. The second bar must leave some gap open. +1 for upside continuation, −1 for downside.',
    calc(t) {
      if (t.i < 2) return NaN
      const a = t.b(2),
        b = t.b(1),
        c = t.b()
      const d = sign(windowSize(a, b))
      if (d > 0 && c.low > a.high && c.close > b.high) return 1
      if (d < 0 && c.high < a.low && c.close < b.low) return -1
      return 0
    },
  },
  {
    id: 'exhaustion-gap',
    name: 'Exhaustion Gap Reversal',
    period: 10,
    ...pulse,
    help: 'After a gap clears all N preceding ranges in the direction of their net move, a close through the full gap on the next bar signals exhaustion. +1 for a bullish reversal, −1 bearish.',
    calc(t, n) {
      const a = t.b(2),
        b = t.b(1),
        c = t.b().close
      const high = t.highest('high', a.high, n),
        low = t.lowest('low', a.low, n)
      if (!finite(high + low)) return NaN
      const move = a.close - t.b(n + 1).open
      if (move > 0 && b.low > high && c < a.high) return -1
      if (move < 0 && b.high < low && c > a.low) return 1
      return 0
    },
  },
]

// A setup is evaluated on the bar that confirms it. All comparison ranges
// end before the trigger bar. Strict comparisons exclude tied records.
function rangeRecord(t, n, k = 1) {
  const x = span(t.b(k)),
    y = span(t.b(k + 1))
  const low = t.lowest('small', y, n - 1),
    high = t.highest('large', y, n - 1)
  if (!finite(low + high)) return NaN
  return x < low ? -1 : x > high ? 1 : 0
}

function pair(a, b) {
  return { high: max(a.high, b.high), low: min(a.low, b.low) }
}

const setups = [
  {
    id: 'microchannel',
    name: 'Microchannel Length',
    alias: 'Brooks',
    lines: ['Bull', 'Bear'],
    help: 'Number of consecutive bars without a lower low for a bull microchannel or without a higher high for a bear microchannel. A sequence must advance at least once. Both can coexist during compression.',
    calc(t) {
      const a = t.b(1),
        b = t.b()
      const [up, down, rising, falling] = t.prev('channel', [1, 1, false, false])
      const bull = b.low >= a.low ? up + 1 : 1,
        bear = b.high <= a.high ? down + 1 : 1
      const higher = bull > 1 && (rising || b.low > a.low)
      const lower = bear > 1 && (falling || b.high < a.high)
      t.put('channel', [bull, bear, higher, lower])
      return t.i ? [higher ? bull : 0, lower ? bear : 0] : NaN
    },
  },
  {
    id: 'pullback-count',
    name: 'High 1 / High 2 and Low 1 / Low 2',
    alias: 'Brooks second entry H1 H2 L1 L2',
    period: 20,
    ...pulse,
    help: 'In a rising N-bar EMA, count the first two higher highs each preceded by a non-advancing high. Mirror for a falling EMA and lower lows. Reset on a slope change or a new trend extreme.',
    calc(t, n) {
      const b = t.b(),
        a = t.b(1)
      const ema = t.ema('average', b.close, n)
      const d = sign(ema - t.prev('previous', ema))
      t.put('previous', ema)
      const edge = d > 0 ? b.high : b.low
      const last = d > 0 ? a.high : a.low
      const old = t.prev('attempt', null)
      const reset = !old || d !== old.d || !d
      const paused = d * (edge - last) <= 0
      const start = !reset && old.paused && !paused
      const count = reset ? 0 : old.count + Number(start)
      const extreme = reset || d * (edge - old.extreme) > 0
      t.put('attempt', {
        d,
        paused,
        count: extreme ? 0 : count,
        extreme: extreme ? edge : old.extreme,
      })
      if (t.i < 2) return NaN
      return start && count <= 2 ? d * count : 0
    },
  },
  {
    id: 'gimmee',
    name: 'Gimmee Bar Break',
    alias: 'Bollinger reversal',
    period: 20,
    min: 3,
    ...pulse,
    help: 'A green bar tests the lower two-deviation Bollinger Band and closes back inside, then the next bar closes above its high (+1). Mirror a red bar at the upper band for −1.',
    calc(t, n) {
      const a = t.b(1),
        c = t.b().close
      const mean = t.sma('mean', a.close, n),
        width = 2 * t.sd('deviation', a.close, n)
      if (!finite(width)) return NaN
      if (!width || abs(a.close - mean) >= width) return 0
      if (body(a) > 0 && a.low <= mean - width && c > a.high) return 1
      if (body(a) < 0 && a.high >= mean + width && c < a.low) return -1
      return 0
    },
  },
  {
    id: 'double-bar',
    name: 'Double Bar High or Low Break',
    alias: 'DBHLC DBLHC',
    ...pulse,
    help: 'Two bars share an exact low and the second closes above the first high (+1), or share a high and close below the first low (−1). Both ranges must be positive.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b()
      if (!span(a) || !span(b)) return 0
      if (b.low === a.low && b.close > a.high) return 1
      if (b.high === a.high && b.close < a.low) return -1
      return 0
    },
  },
  {
    id: 'range-break',
    name: 'Narrow and Wide Range Breakouts',
    alias: 'NR7 WR7 Breakout',
    period: 7,
    lines: ['Narrow', 'Wide'],
    levels: [0],
    help: 'The prior bar must be strictly narrowest or widest among N ranges. A close above its high gives +1, below its low −1. Separate lines distinguish contraction from expansion.',
    calc(t, n) {
      const record = rangeRecord(t, n)
      const d = outside(t.b().close, t.b(1))
      return finite(record) ? [record < 0 ? d : 0, record > 0 ? d : 0] : NaN
    },
  },
  {
    id: 'two-bar-nr',
    name: 'Two-Bar Narrow Range Breakout',
    alias: 'Crabel 2NR',
    period: 20,
    ...pulse,
    help: 'The combined span of the prior pair must be smaller than the other N−1 overlapping two-bar spans. A close beyond both highs gives +1, below both lows −1.',
    calc(t, n) {
      const p = pair(t.b(1), t.b(2))
      const prior = t.lowest('prior', span(pair(t.b(2), t.b(3))), n - 1)
      if (!finite(prior)) return NaN
      return span(p) < prior ? outside(t.b().close, p) : 0
    },
  },
  {
    id: 'nr-failure',
    name: 'Narrow Range Breakout Failure',
    period: 7,
    ...pulse,
    help: 'After a close breaks the narrowest of N bars, the very next close must cross its opposite edge. +1 for a failed downside break, −1 for a failed upside break.',
    calc(t, n) {
      const record = rangeRecord(t, n, 2)
      if (!finite(record)) return NaN
      const a = t.b(2),
        d = outside(t.b(1).close, a)
      return record < 0 && d && outside(t.b().close, a) === -d ? -d : 0
    },
  },
  {
    id: 'wide-halfback',
    name: 'Wide Range Halfback Hold',
    period: 7,
    ...pulse,
    help: 'The widest of N bars closes in its outer quarter. The next bar retests its midpoint and closes back in that quarter without breaching the far extreme. Positive for an upper hold, negative for a lower hold.',
    calc(t, n) {
      const record = rangeRecord(t, n)
      if (!finite(record)) return NaN
      const a = t.b(1),
        b = t.b()
      if (record !== 1 || !contains(b, mid(a))) return 0
      if (location(a) >= 0.5 && b.low >= a.low && b.close >= a.high - span(a) / 4) return 1
      if (location(a) <= -0.5 && b.high <= a.high && b.close <= a.low + span(a) / 4) return -1
      return 0
    },
  },
  {
    id: 'contraction',
    name: 'Contraction Release',
    period: 3,
    ...pulse,
    help: 'After N strictly shrinking bar ranges, the trigger range must expand beyond the largest of them. A close above the whole sequence gives +1, below −1.',
    calc(t, n) {
      if (t.i < n) return NaN
      let high = t.b(1).high,
        low = t.b(1).low
      for (let k = 2; k <= n; k++) {
        if (span(t.b(k)) <= span(t.b(k - 1))) return 0
        high = max(high, t.b(k).high)
        low = min(low, t.b(k).low)
      }
      return span(t.b()) > span(t.b(n)) ? outside(t.b().close, { high, low }) : 0
    },
  },
  {
    id: 'stretch-break',
    name: 'Stretch Breakout',
    alias: 'Crabel Stretch',
    period: 10,
    ...pulse,
    help: 'Stretch is the prior N-bar mean distance from open to the nearer extreme. Requires a close beyond both the open plus or minus stretch and the preceding range, without touching the opposite stretch. Sign shows direction.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const unit = t.sma('stretch', min(a.open - a.low, a.high - a.open), n)
      if (!finite(unit)) return NaN
      if (!unit) return 0
      if (b.low > b.open - unit && b.close > max(b.open + unit, a.high)) return 1
      if (b.high < b.open + unit && b.close < min(b.open - unit, a.low)) return -1
      return 0
    },
  },
  {
    id: 'eighty-twenty',
    name: '80/20 Reversal',
    alias: 'Raschke 80 20',
    ...pulse,
    help: 'The previous open and close occupy opposite outer fifths. The next bar extends through the closing extreme but finishes back inside the prior range. +1 at a rejected low, −1 at a rejected high.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b(),
        fifth = span(a) / 5
      if (!fifth || b.close <= a.low || b.close >= a.high) return 0
      if (a.open >= a.high - fifth && a.close <= a.low + fifth && b.low < a.low) return 1
      if (a.open <= a.low + fifth && a.close >= a.high - fifth && b.high > a.high) return -1
      return 0
    },
  },
  {
    id: 'wick-break',
    name: 'Rejection Wick Confirmation',
    ...pulse,
    help: 'A wick occupies at least two thirds of the preceding range. A close through the opposite extreme without revisiting the wick tip confirms rejection. Positive for a lower shadow, negative for an upper one.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b(),
        cutoff = (2 * span(a)) / 3
      if (!cutoff) return 0
      if (lower(a) >= cutoff && b.low > a.low && b.close > a.high) return 1
      if (upper(a) >= cutoff && b.high < a.high && b.close < a.low) return -1
      return 0
    },
  },
  {
    id: 'wick-trap',
    name: 'Failed Wick Rejection',
    ...pulse,
    help: 'The previous candle leaves at least half its range as one wick. The next real body starts inside that range and closes through the wick tip. Positive for an upper break, negative for a lower break.',
    calc(t) {
      if (!t.i) return NaN
      const a = t.b(1),
        b = t.b()
      if (!span(a) || !contains(a, b.open)) return 0
      if (upper(a) >= span(a) / 2 && b.close > a.high) return 1
      if (lower(a) >= span(a) / 2 && b.close < a.low) return -1
      return 0
    },
  },
  {
    id: 'body-break',
    name: 'Body Range Breakout',
    period: 10,
    ...pulse,
    help: 'Marks a close beyond all N preceding real bodies while still inside their wick extremes. +1 breaks up, −1 breaks down. Requires an open inside the body band.',
    calc(t, n) {
      const b = t.b(),
        a = t.b(1)
      const hi = t.highest('top', top(a), n),
        lo = t.lowest('base', bottom(a), n)
      const high = t.highest('high', a.high, n),
        low = t.lowest('low', a.low, n)
      if (!finite(hi + lo)) return NaN
      if (b.open > hi || b.open < lo || !contains({ high, low }, b.close)) return 0
      return outside(b.close, { high: hi, low: lo })
    },
  },
  {
    id: 'break-retest',
    name: 'First Breakout Retest',
    period: 20,
    ...pulse,
    help: 'A close breaks the N-bar high or low. The first return within N bars must touch the broken boundary and close back outside. +1 for support, −1 for resistance. A newer break replaces the level.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const high = t.highest('high', a.high, n),
        low = t.lowest('low', a.low, n)
      const old = t.prev('test', null)
      let active = old && t.i - old.i <= n ? old : null
      let result = 0
      if (active) {
        const { d, price } = active
        if (contains(b, price) && d * (b.close - price) > 0) result = d
        if (contains(b, price) || d * (b.close - price) <= 0) active = null
      }
      const d = outside(b.close, { high, low })
      t.put('test', d ? { d, price: d > 0 ? high : low, i: t.i } : active)
      return t.i > n ? result : NaN
    },
  },
  {
    id: 'measured-move',
    name: 'Range Breakout Price Objective',
    alias: 'Measured Move',
    period: 20,
    overlay: true,
    lines: ['Breakout', 'Target'],
    help: 'Projects the preceding N-bar range width from a broken high or low on a closing break. Freezes the projection until hit, closed back inside or N bars old. New breaks are ignored while it is active.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const high = t.highest('high', a.high, n),
        low = t.lowest('low', a.low, n)
      const old = t.prev('projection', null)
      let next = old
      if (old) {
        const { d, edge, target, i } = old
        if (
          t.i - i >= n ||
          d * (b.close - edge) <= 0 ||
          (d > 0 ? b.high >= target : b.low <= target)
        )
          next = null
      }
      if (!next && high > low) {
        const d = outside(b.close, { high, low })
        const edge = d > 0 ? high : low
        const target = edge + d * (high - low)
        if (d && d * (target - b.close) > 0) next = { d, edge, target, i: t.i }
      }
      t.put('projection', next)
      return next ? [next.edge, next.target] : NaN
    },
  },
]
export default [...transforms, ...pressure, ...interactions, ...gaps, ...setups]
