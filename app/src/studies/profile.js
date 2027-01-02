// Fixed memory. A price exactly on a boundary belongs to the upper row,
// except the window high. A zero-range window has just one price.
const ROWS = 32
const finite = Number.isFinite
const percent = (part, total) => (total > 0 ? (100 * part) / total : NaN)
const vpHelp =
  'Estimate over 32 equal price rows. Each chart bar splits volume equally across rows from low through high, without trade or side data.'
const mpHelp =
  'TPO approximation over 32 equal price rows. Each chart bar counts once per row from low through high, regardless of volume or elapsed time.'
const bothHelp =
  '32 equal price rows. Each chart bar adds one TPO per row from low through high and splits volume evenly across them. No trade or side data.'
const areaHelp =
  'Value expands from the busiest row toward the heavier neighbor through 70%, taking both on ties. Peak ties favor the center, then lower price.'

function grid(t, n, offset = 0) {
  if (t.i + 1 < offset + n) return null
  let low = Infinity,
    high = -Infinity
  for (let j = offset; j < offset + n; j++) {
    const b = t.b(j)
    if (!finite(b.low) || !finite(b.high) || b.high < b.low) return null
    low = Math.min(low, b.low)
    high = Math.max(high, b.high)
  }
  if (!finite(high - low)) return null
  const size = high === low ? 1 : ROWS
  const step = (high - low) / size
  // Decimal boundaries can land just below their exact row after subtraction.
  // Limit compensation to rounding error and a millionth of a row at most.
  const rounding = 4 * Number.EPSILON * Math.max(Math.abs(low), Math.abs(high))
  const tolerance = step ? Math.min(1e-6, rounding / step) : 0
  return { low, high, size, step, tolerance }
}
function row(g, x) {
  if (!g.step) return finite(x) ? 0 : NaN
  const i = Math.floor((x - g.low) / g.step + g.tolerance)
  return Math.max(0, Math.min(g.size - 1, i))
}
const center = (g, i) => g.low + (i + 0.5) * g.step

// Range additions via first differences avoid visiting every price of every
// candle. The last prefix sum ends at the grid high. No persistent bins to
// rebase or mutate as the range slides or the current bar is previewed.
function profile(t, n, volume, offset = 0, g = grid(t, n, offset)) {
  if (!g) return null
  const w = new Float64Array(g.size)
  let total = 0
  for (let j = offset; j < offset + n; j++) {
    const b = t.b(j)
    const a = row(g, b.low),
      z = row(g, b.high)
    const width = z - a + 1
    const weight = volume ? b.volume : width
    if (!finite(weight) || weight < 0) return null
    total += weight
    const each = volume ? weight / width : 1
    w[a] += each
    if (z + 1 < g.size) w[z + 1] -= each
  }
  if (!(total > 0 && finite(total))) return null
  const eps = total * 1e-12
  let running = 0,
    poc = 0
  for (let i = 0; i < g.size; i++) {
    running += w[i]
    w[i] = running > eps ? running : 0
    const diff = w[i] - w[poc]
    if (
      diff > eps ||
      (Math.abs(diff) <= eps && Math.abs(2 * i + 1 - g.size) < Math.abs(2 * poc + 1 - g.size))
    )
      poc = i
  }
  return { g, w, total, poc, eps }
}

function area({ w, poc, total, eps, g }) {
  let left = poc,
    right = poc,
    inside = w[poc]
  while (inside + eps < 0.7 * total && (left > 0 || right + 1 < w.length)) {
    const up = w[right + 1] ?? -Infinity
    const down = w[left - 1] ?? -Infinity
    if (up + eps >= down) inside += w[++right]
    if (down + eps >= up) inside += w[--left]
  }
  return { low: g.low + left * g.step, high: g.low + (right + 1) * g.step, point: center(g, poc) }
}
function valueLevels(p) {
  const { low, point, high } = area(p)
  return [point, high, low]
}
function quantile({ w, total, g, eps }, fraction) {
  let target = fraction * total
  for (let i = 0; i < w.length; i++) {
    target -= w[i]
    if (target <= eps) return center(g, i)
  }
  return NaN
}
function overlap(a, b) {
  const union = Math.max(a.high, b.high) - Math.min(a.low, b.low)
  const shared = Math.min(a.high, b.high) - Math.max(a.low, b.low)
  return union === 0 ? 100 : percent(Math.max(shared, 0), union)
}

function oneProfile(volume, studies) {
  return studies.map(({ help, read, ...study }) => ({
    period: 50,
    ...study,
    help: help + ' ' + (volume ? vpHelp : mpHelp),
    calc(t, n) {
      const p = profile(t, n, volume)
      return p ? read(p, t, n) : NaN
    },
  }))
}

// Distance in rows keeps the small central moments accurate even on high
// nominal prices. Convert to price units only for the standard deviation.
function moment({ w, total, g }, k) {
  let mean = 0,
    variance = 0,
    higher = 0
  for (let i = 0; i < w.length; i++) mean += i * (w[i] / total)
  for (let i = 0; i < w.length; i++) {
    const d = i - mean
    variance += d * d * (w[i] / total)
    if (k > 2) higher += d ** k * (w[i] / total)
  }
  if (k === 2) return Math.sqrt(variance) * g.step
  return variance > 0 ? higher / variance ** (k / 2) - (k === 4 ? 3 : 0) : NaN
}

// Walk away from the POC in both directions. The strongest rise out of
// an intervening trough identifies a second distribution, even on a shelf.
function secondNode({ w, poc, eps, g }) {
  let prominence = eps,
    peak,
    valley
  for (const step of [-1, 1]) {
    let bottom = poc
    for (let i = poc + step; i >= 0 && i < w.length; i += step) {
      if (w[i] < w[bottom] - eps) bottom = i
      if (w[i] - w[bottom] > prominence + eps) {
        prominence = w[i] - w[bottom]
        peak = i
        valley = bottom
      }
    }
  }
  return peak == null ? NaN : [center(g, peak), center(g, valley)]
}

const volumeStudies = oneProfile(true, [
  {
    id: 'volume-value',
    name: 'Rolling Volume Profile',
    alias: 'VP VPOC VAH VAL Volume by Price',
    overlay: true,
    lines: ['VPOC', 'VAH', 'VAL'],
    help: 'Volume point of control at the row center and outer value area edges. ' + areaHelp,
    read: valueLevels,
  },
  {
    id: 'volume-quartiles',
    name: 'Volume Price Quartiles',
    alias: 'Volume Median IQR',
    overlay: true,
    lines: ['Median', 'Q3', 'Q1'],
    help: 'Row centers where cumulative volume from the low first reaches 50%, 75% and 25%. The outer lines mark the rows bounding the middle half.',
    read: (p) => [quantile(p, 0.5), quantile(p, 0.75), quantile(p, 0.25)],
  },
  {
    id: 'poc-shelf',
    name: 'High Volume Node Bounds',
    alias: 'HVN Full Width at Half Maximum',
    overlay: true,
    lines: ['Shelf high', 'Shelf low'],
    help: 'Outer edges of consecutive rows around the volume peak with at least half its volume. Peak ties favor the center, then lower price.',
    read({ w, poc, eps, g }) {
      let a = poc,
        z = poc
      const threshold = w[poc] / 2 - eps
      while (a > 0 && w[a - 1] >= threshold) a--
      while (z + 1 < w.length && w[z + 1] >= threshold) z++
      return [g.low + (z + 1) * g.step, g.low + a * g.step]
    },
  },
  {
    id: 'double-distribution',
    name: 'Secondary Volume Node & Valley',
    alias: 'Double Distribution HVN LVN',
    overlay: true,
    lines: ['Second peak', 'Valley'],
    help: 'From the volume peak, find the largest rebound in row volume after a dip on either side. Marks the rebound high and intervening trough at row centers. Blank without a rebound.',
    read: secondNode,
  },
  {
    id: 'value-width',
    name: 'Value Area Width Ratio',
    alias: 'VA width',
    help:
      'Volume value area width as a percent of the entire range. Small values indicate tight concentration. A flat range has no ratio. ' +
      areaHelp,
    read(p) {
      const a = area(p)
      return percent(a.high - a.low, p.g.high - p.g.low)
    },
  },
  {
    id: 'poc-share',
    name: 'Volume POC Share',
    alias: 'VPOC concentration',
    help: 'Percent of all volume in the busiest single price row. A high share identifies concentration at one price zone.',
    read: ({ w, poc, total }) => percent(w[poc], total),
  },
  {
    id: 'price-dispersion',
    name: 'Volume Profile Dispersion',
    help: 'Population standard deviation of row centers weighted by volume, in price units. Measures the width of the whole distribution including tails.',
    read: (p) => moment(p, 2),
  },
  {
    id: 'skewness',
    name: 'Volume Profile Skewness',
    levels: [0],
    help: 'Standardized third moment of price rows weighted by volume. Positive means a longer or heavier upper tail. Blank without dispersion.',
    read: (p) => moment(p, 3),
  },
  {
    id: 'kurtosis',
    name: 'Volume Profile Excess Kurtosis',
    levels: [0],
    help: 'Standardized fourth moment of price rows weighted by volume, minus three. Extreme outlying volume raises the reading. Blank without dispersion.',
    read: (p) => moment(p, 4),
  },
  {
    id: 'entropy',
    name: 'Volume Profile Entropy',
    alias: 'Shannon entropy',
    help: 'Shannon entropy in bits of the volume shares by price. Zero means one occupied row and five means equal volume across all 32 rows.',
    read({ w, total }) {
      let bits = 0
      for (const x of w) if (x > 0) bits -= (x / total) * Math.log2(x / total)
      return bits
    },
  },
  {
    id: 'gini',
    name: 'Volume Profile Gini Coefficient',
    help: 'Inequality of row volumes including empty rows. Zero means an even spread and values near one indicate concentration. A flat range counts as one row.',
    read({ w, total }) {
      const ranked = w.slice().sort()
      let gini = 0
      for (let i = 0; i < ranked.length; i++) gini += (2 * i + 1 - ranked.length) * ranked[i]
      return Math.max(0, gini / (ranked.length * total))
    },
  },
  {
    id: 'roughness',
    name: 'Volume Profile Roughness',
    alias: 'Total variation',
    help: 'Sum of absolute volume differences between neighboring rows divided by twice total volume, in percent. Alternating thick and thin rows raise the reading.',
    read({ w, total }) {
      let change = 0
      for (let i = 1; i < w.length; i++) change += Math.abs(w[i] - w[i - 1])
      return percent(change, 2 * total)
    },
  },
  {
    id: 'symmetry',
    name: 'Auction Mirror Symmetry',
    help: 'Percent of volume matched when the profile is reflected about the range midpoint. 100 means each upper row has the same volume as its lower counterpart.',
    read({ w, total }) {
      let unmatched = 0
      for (let i = 0; i < Math.floor(w.length / 2); i++)
        unmatched += Math.abs(w[i] - w[w.length - 1 - i])
      return Math.max(0, 100 - percent(unmatched, total))
    },
  },
  {
    id: 'clusters',
    name: 'High Volume Node Count',
    alias: 'HVN clusters',
    help: 'Counts separate groups of consecutive rows above the mean row volume, including empty rows in that mean. Multiple groups suggest a split auction.',
    read({ w, total, eps }) {
      const threshold = total / w.length + eps
      let groups = 0
      for (let i = 0; i < w.length; i++)
        if (w[i] > threshold && (!i || w[i - 1] <= threshold)) groups++
      return groups
    },
  },
])

// Single-print tails end at the first row with multiple visits or no visits.
// Without any repeated row the whole range is unconfirmed, with no inside.
function tails(w) {
  let a = 0,
    b = w.length - 1
  while (a < w.length && w[a] === 1) a++
  while (b >= 0 && w[b] === 1) b--
  return { a, b }
}
function runs(w, target, from = 0, to = w.length - 1) {
  let total = 0,
    longest = 0,
    length = 0
  for (let i = from; i <= to; i++) {
    if (w[i] !== target) length = 0
    else {
      total++
      longest = Math.max(longest, ++length)
    }
  }
  return [total, longest]
}

const timeStudies = oneProfile(false, [
  {
    id: 'market-value',
    name: 'Rolling Market Profile',
    alias: 'TPO Time Price Opportunity TPOC VAH VAL',
    overlay: true,
    lines: ['TPOC', 'VAH', 'VAL'],
    help: 'Time point of control at the row center and outer value area edges. ' + areaHelp,
    read: valueLevels,
  },
  {
    id: 'single-prints',
    name: 'Interior Single Prints',
    alias: 'TPO singles',
    lines: ['Total rows', 'Longest run'],
    help: 'Counts rows touched by exactly one bar between the first and last repeated rows. The longest contiguous run highlights a thin interior zone.',
    read({ w }) {
      const first = w.findIndex((x) => x > 1)
      if (first === -1) return [0, 0]
      let last = w.length - 1
      while (w[last] <= 1) last--
      return runs(w, 1, first, last)
    },
  },
  {
    id: 'excess',
    name: 'Auction Excess Tails',
    alias: 'Buying tail Selling tail',
    lines: ['Upper rows', 'Lower rows'],
    help: 'Counts consecutive single-print rows inward from each extreme. Long tails can suggest rejection. Both counts are zero without any repeated row.',
    read({ w }) {
      if (!w.some((x) => x > 1)) return [0, 0]
      const { a, b } = tails(w)
      return [w.length - 1 - b, a]
    },
  },
  {
    id: 'poor-extremes',
    name: 'Poor High & Low Tests',
    alias: 'TPO unfinished auction',
    lines: ['High tests', 'Low tests'],
    levels: [2],
    help: 'Bar counts in the highest and lowest price rows. Two or more visits suggest an extreme without clear excess. Row overlap can group different tick prices.',
    read: ({ w }) => [w[w.length - 1], w[0]],
  },
  {
    id: 'gaps',
    name: 'Unauctioned Price Rows',
    alias: 'Profile gaps',
    lines: ['Empty rows', 'Largest gap'],
    help: 'Counts rows untouched by any bar and the longest run of such rows. These gaps can reflect missing bars as well as jumps between prices.',
    read: ({ w }) => runs(w, 0),
  },
  {
    id: 'density',
    name: 'Market Profile TPO Density',
    help: 'Mean bar visits per occupied price row. Higher values indicate repeated trade ranges at the same prices.',
    read({ w, total }) {
      let count = 0
      for (const x of w) if (x > 0) count++
      return total / count
    },
  },
  {
    id: 'tpo-balance',
    name: 'TPO Balance Around Control',
    alias: 'TPO Count Imbalance',
    levels: [0],
    histogram: true,
    help: 'Opportunities above minus below the time POC as a percent of all opportunities outside it. Peak ties favor the center, then lower price. Positive means more activity above.',
    read({ w, poc, total }) {
      let balance = 0
      for (let i = 0; i < w.length; i++) balance += Math.sign(i - poc) * w[i]
      return percent(balance, total - w[poc])
    },
  },
  {
    id: 'revisits',
    name: 'Auction Revisit Rate',
    help: 'Percent of all row entries that return to previously visited prices. Consecutive bars covering the same row count as one visit until a bar misses it.',
    read({ g, w }, t, n) {
      let entries = 0,
        occupied = 0,
        lastLow = 0,
        lastHigh = -1
      for (const x of w) if (x > 0) occupied++
      for (let j = n - 1; j >= 0; j--) {
        const a = row(g, t.b(j).low),
          z = row(g, t.b(j).high)
        entries += z - a + 1 - Math.max(0, Math.min(lastHigh, z) - Math.max(lastLow, a) + 1)
        lastLow = a
        lastHigh = z
      }
      return percent(entries - occupied, entries)
    },
  },
  {
    id: 'dwell',
    name: 'Longest Stay at TPO Control',
    alias: 'POC dwell time',
    help: 'Longest uninterrupted run of bars touching the current busiest time row. Peak ties favor the center, then lower price. High readings suggest sustained acceptance.',
    read({ poc, g }, t, n) {
      let current = 0,
        longest = 0
      for (let j = 0; j < n; j++) {
        const b = t.b(j)
        current = row(g, b.low) <= poc && row(g, b.high) >= poc ? current + 1 : 0
        longest = Math.max(longest, current)
      }
      return longest
    },
  },
  {
    id: 'close-retention',
    name: 'Close Retention at TPO Control',
    help: 'Percent of bars visiting the time POC that also close in that row. Peak ties favor the center, then lower price. Low readings mean frequent passes without settling there.',
    read({ poc, g, w }, t, n) {
      let closes = 0
      for (let j = 0; j < n; j++) {
        const c = t.b(j).close
        if (!finite(c)) return NaN
        if (row(g, c) === poc) closes++
      }
      return percent(closes, w[poc])
    },
  },
])

const rotations = [
  {
    id: 'rotation-factor',
    name: 'Market Profile Rotation Factor',
    alias: 'RF',
    period: 20,
    levels: [0],
    histogram: true,
    help: 'For each chart bar, score high and low separately against the previous bar. Higher adds one, lower subtracts one and ties add zero. Sum N scores for directional rotation.',
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      return t.sum('rotation', Math.sign(b.high - p.high) + Math.sign(b.low - p.low), n)
    },
  },
  {
    id: 'one-time-framing',
    name: 'One Time Framing',
    alias: 'OTF',
    period: 30,
    levels: [0],
    lines: ['Higher lows', 'Lower highs'],
    help: 'Consecutive higher lows above zero and lower highs below zero, each capped at N comparisons. An inside bar can extend both runs. Equal extremes stop a run.',
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const valid = b.high >= b.low && p.high >= p.low
      const up = t.put('higher', valid && b.low > p.low ? Math.min(n, t.prev('higher', 0) + 1) : 0)
      const down = t.put(
        'lower',
        valid && b.high < p.high ? Math.max(-n, t.prev('lower', 0) - 1) : 0,
      )
      return valid ? [up, down] : NaN
    },
  },
]

const mixedStudies = [
  {
    id: 'control-gap',
    name: 'Volume vs Time POC Gap',
    alias: 'VPOC TPOC divergence',
    levels: [0],
    help: 'Volume POC minus time POC in price rows. Positive means the heaviest volume is above the busiest time row. Peak ties favor the center, then lower price.',
    read: (v, m) => v.poc - m.poc,
  },
  {
    id: 'value-agreement',
    name: 'Volume & Time Value Agreement',
    help:
      'Intersection of volume and time value areas as a percent of their combined outer span. 100 means identical boundaries. ' +
      areaHelp,
    read: (v, m) => overlap(area(v), area(m)),
  },
  {
    id: 'distribution-divergence',
    name: 'Volume vs Time Divergence',
    alias: 'Jensen-Shannon divergence',
    help: 'Jensen–Shannon divergence in bits between volume and TPO shares by row. Zero means identical distributions. A larger value suggests uneven volume per visit.',
    read(v, m) {
      let bits = 0
      for (let i = 0; i < v.w.length; i++) {
        const x = v.w[i] / v.total,
          y = m.w[i] / m.total
        if (x > 0) bits += x * Math.log2((2 * x) / (x + y))
        if (y > 0) bits += y * Math.log2((2 * y) / (x + y))
      }
      return Math.max(0, bits / 2)
    },
  },
  {
    id: 'volume-per-tpo',
    name: 'Peak Volume per TPO',
    overlay: true,
    help: 'Center of the row with the most allocated volume per bar visit, excluding rows visited only once. Equal rates favor the lower row. Highlights heavy activity relative to time spent.',
    read(v, m) {
      let best = 0,
        index
      for (let i = 0; i < v.w.length; i++) {
        if (m.w[i] < 2) continue
        const rate = v.w[i] / m.w[i]
        if (rate > best + v.eps) {
          index = i
          best = rate
        }
      }
      return index == null ? NaN : center(v.g, index)
    },
  },
  {
    id: 'single-volume',
    name: 'Volume in Single Prints',
    help: 'Percent of volume located in rows visited by just one chart bar, including extreme tails. A large share means relatively little repeat participation.',
    read(v, m) {
      let singles = 0
      for (let i = 0; i < v.w.length; i++) if (m.w[i] === 1) singles += v.w[i]
      return percent(singles, v.total)
    },
  },
  {
    id: 'close-intensity',
    name: 'Volume Intensity at Close',
    levels: [1],
    help: 'Volume per TPO in the closing row divided by volume per TPO across the entire profile. Above one indicates unusually heavy volume per visit at the close.',
    read(v, m, t) {
      const i = row(v.g, t.b().close)
      return m.w[i] ? v.w[i] / v.total / (m.w[i] / m.total) : NaN
    },
  },
].map(({ help, read, ...study }) => ({
  period: 50,
  ...study,
  help: help + ' ' + bothHelp,
  calc(t, n) {
    const v = profile(t, n, true)
    if (!v) return NaN
    const m = profile(t, n, false, 0, v.g)
    return m ? read(v, m, t) : NaN
  },
}))

const acceptance = oneProfile(true, [
  {
    id: 'close-percentile',
    name: 'Volume Price Percentile',
    alias: 'Volume Below Price',
    levels: [25, 50, 75],
    help: 'Percent of volume below the close counting half of the closing row. A high reading puts most of the estimated volume below price.',
    read({ w, g, total }, t) {
      const i = row(g, t.b().close)
      let below = w[i] / 2
      for (let j = 0; j < i; j++) below += w[j]
      return percent(below, total)
    },
  },
  {
    id: 'relative-node',
    name: 'Volume at Closing Price',
    alias: 'Relative node strength',
    help: 'Closing row volume as a percentage of the busiest row. Near 100 means price is in a high-volume zone. Near zero suggests thin participation.',
    read: ({ w, g, poc }, t) => percent(w[row(g, t.b().close)], w[poc]),
  },
  {
    id: 'thin-path',
    name: 'Thin Path to Volume Control',
    alias: 'Low volume pocket LVN',
    help: 'Longest consecutive stretch below half the average row volume between the closing row and the volume POC, in price units. Peak ties favor the center, then lower price.',
    read({ w, g, total, poc, eps }, t) {
      const close = row(g, t.b().close)
      if (!finite(close)) return NaN
      let length = 0,
        longest = 0
      for (let i = Math.min(close, poc); i <= Math.max(close, poc); i++) {
        length = w[i] < total / w.length / 2 - eps ? length + 1 : 0
        longest = Math.max(longest, length)
      }
      return g.step * longest
    },
  },
  {
    id: 'last-test',
    name: 'Bars Since Volume POC Test',
    alias: 'VPOC age',
    help: 'Bars since the current volume POC row last overlapped a candle range. Zero means it is under test now. Peak ties favor the center, then lower price.',
    read({ poc, g }, t, n) {
      for (let j = 0; j < n; j++) {
        const b = t.b(j)
        if (row(g, b.low) <= poc && row(g, b.high) >= poc) return j
      }
      return NaN
    },
  },
  {
    id: 'control-crossings',
    name: 'Volume Control Crossings',
    alias: 'VPOC rotations',
    help: 'Counts switches between closes above and below the current volume POC row within the window. Closes inside it hold the last side. Peak ties favor the center, then lower price.',
    read({ poc, g }, t, n) {
      let side = 0,
        crossings = 0
      for (let j = n - 1; j >= 0; j--) {
        const c = t.b(j).close
        if (!finite(c)) return NaN
        const next = Math.sign(row(g, c) - poc)
        if (side * next < 0) crossings++
        if (next) side = next
      }
      return crossings
    },
  },
])

// These studies test a new bar against the previous N bars only. In
// particular, the bar cannot move its own breakout threshold or erase a
// failure by contributing a lot of volume to its new price.
function previousValue(t, n) {
  const prior = profile(t, n, true, 1)
  return prior && area(prior)
}

const liveTests = [
  {
    id: 'value-excursion',
    name: 'Distance Outside Prior Value',
    levels: [0],
    histogram: true,
    help:
      'Signed distance in prior value widths beyond the previous N bars’ volume value area. Zero inside, positive above, negative below. Blank for zero width. ' +
      areaHelp,
    calc(t, n) {
      const a = previousValue(t, n)
      if (!a || a.high === a.low) return NaN
      const x = t.b().close
      return (x - Math.max(a.low, Math.min(x, a.high))) / (a.high - a.low)
    },
  },
  {
    id: 'value-streak',
    name: 'Time Outside Developing Value',
    levels: [0],
    histogram: true,
    help:
      'Consecutive closes above or below the preceding N bars’ volume value area, positive above and negative below. The reference rolls each bar. Zero on a return to value. ' +
      areaHelp,
    calc(t, n) {
      const a = previousValue(t, n)
      const prev = t.prev('streak', 0),
        c = t.b().close
      const direction = !a || !finite(c) ? NaN : c > a.high ? 1 : c < a.low ? -1 : 0
      const streak = finite(direction) ? direction * (1 + Math.max(0, prev * direction)) : 0
      t.put('streak', streak)
      return finite(direction) ? streak : NaN
    },
  },
  {
    id: 'failed-auctions',
    name: 'Failed Value Breaks',
    alias: 'Value rejection',
    lines: ['Upside failures %', 'Downside failures %'],
    help:
      'Percent of the last N bars starting inside prior volume value, piercing a boundary and closing back inside. Each bar uses the N bars before it. A two-sided rejection counts on both lines. ' +
      areaHelp,
    calc(t, n) {
      const a = previousValue(t, n)
      const b = t.b()
      const valid = a && finite(b.open) && finite(b.close) && b.high >= b.low
      const back =
        valid && b.open >= a.low && b.open <= a.high && b.close >= a.low && b.close <= a.high
      const upper = t.sma('upper', valid ? Number(back && b.high > a.high) : NaN, n)
      const lower = t.sma('lower', valid ? Number(back && b.low < a.low) : NaN, n)
      return finite(upper + lower) ? [100 * upper, 100 * lower] : NaN
    },
  },
  {
    id: 'untested-control',
    name: 'Nearest Untested Volume POC',
    alias: 'Naked POC NPOC Virgin VPOC',
    overlay: true,
    help: 'Closest prior rolling N-bar volume peak center untouched by every later bar range. Expires after N bars. Peak ties favor center then lower price. Gaps without a touch leave it active. Blank if none remain.',
    calc(t, n) {
      const prior = profile(t, n, true, 1)
      const { high, low, close } = t.b()
      const last = t.prev('untested', [])
      const active = []
      let nearest = NaN,
        distance = Infinity
      // Store at most N [price, creation index] pairs, newest first.
      // Only a new array is staged, so previews cannot retire a level.
      function consider(price, created) {
        if (t.i - created > n || (low <= price && price <= high)) return
        active.push(price, created)
        const gap = Math.abs(price - close)
        if (gap < distance) {
          nearest = price
          distance = gap
        }
      }
      if (high >= low && finite(close)) {
        if (prior) consider(center(prior.g, prior.poc), t.i - 1)
        for (let i = 0; i < last.length; i += 2) consider(last[i], last[i + 1])
      }
      t.put('untested', active)
      return nearest
    },
  },
].map((study) => ({ period: 50, ...study, help: study.help + ' ' + vpHelp }))

// A second nonoverlapping sample permits a post-auction test of fixed levels.
// Use separate grids for actual price boundaries. Comparing probability mass
// row by row instead requires exactly the same grid on both sides.
const transitions = [
  {
    id: 'poc-migration',
    name: 'Volume POC Migration',
    levels: [0],
    help: 'Change in volume peak center in price units. Positive means control migrated upward. Peak ties favor center then lower price.',
    read: (p, q) => center(p.g, p.poc) - center(q.g, q.poc),
  },
  {
    id: 'value-overlap',
    name: 'Successive Value Area Overlap',
    help:
      'Intersection of two volume value areas as a percent of their combined outer span. Identical areas score 100 and disjoint areas score zero. ' +
      areaHelp,
    read: (p, q) => overlap(area(p), area(q)),
  },
  {
    id: 'value-expansion',
    name: 'Value Area Expansion',
    levels: [0],
    help:
      'Percentage change in volume value area width. Positive means broader acceptance. A flat prior range has no ratio. ' +
      areaHelp,
    read(p, q) {
      const a = area(p),
        b = area(q)
      return percent(a.high - a.low, b.high - b.low) - 100
    },
  },
  {
    id: 'displacement',
    name: 'Volume Distribution Displacement',
    alias: 'Earth mover distance Wasserstein',
    shared: true,
    help: 'Average price distance needed to move the older volume distribution into the newer one. Compares normalized shares on a common price grid and counts shifts in either direction.',
    read(p, q) {
      let difference = 0,
        distance = 0
      for (let i = 0; i < p.w.length - 1; i++) {
        difference += p.w[i] / p.total - q.w[i] / q.total
        distance += Math.abs(difference)
      }
      return p.g.step * distance
    },
  },
  {
    id: 'new-volume',
    name: 'Volume in New Price Rows',
    alias: 'Price discovery',
    shared: true,
    help: 'Percent of newer volume in rows with zero prior volume on a common price grid. Includes filled gaps inside the older range as well as range extensions.',
    read(p, q) {
      let fresh = 0
      for (let i = 0; i < p.w.length; i++) if (!q.w[i]) fresh += p.w[i]
      return percent(fresh, p.total)
    },
  },
  {
    id: 'value-retention',
    name: 'Prior Value Retention',
    lines: ['Close %', 'Volume %'],
    help:
      'Percent of newer closes and estimated volume inside the older volume value area. Volume uses newer row centers. Compare time spent closing inside with participation there. ' +
      areaHelp,
    read(p, q, t, n) {
      const a = area(q)
      let count = 0,
        weight = 0
      for (let i = 0; i < n; i++) {
        const c = t.b(i).close
        if (!finite(c)) return NaN
        if (c >= a.low && c <= a.high) count++
      }
      for (let i = 0; i < p.w.length; i++) {
        const price = center(p.g, i)
        if (price >= a.low && price <= a.high) weight += p.w[i]
      }
      return [percent(count, n), percent(weight, p.total)]
    },
  },
  {
    id: 'value-traverse',
    name: 'Value Area Traversal',
    alias: 'Market profile 80 percent rule',
    lines: ['From above %', 'From below %'],
    help:
      'After a close reenters prior volume value from outside, tracks the deepest subsequent close toward the far edge before exiting the entry side. Best progress per side, zero without reentry. A traversal is 100%, with no assumed odds. ' +
      areaHelp,
    read(p, q, t, n) {
      const a = area(q)
      const width = a.high - a.low
      if (!width) return NaN
      let fromAbove = 0,
        fromBelow = 0,
        origin = 0
      for (let i = n - 1; i >= 0; i--) {
        const prev = t.b(i + 1).close,
          c = t.b(i).close
        if (!finite(prev + c)) return NaN
        if (c >= a.low && c <= a.high) {
          if (prev > a.high) origin = 1
          if (prev < a.low) origin = -1
        }
        if (origin === 1) fromAbove = Math.max(fromAbove, Math.min(100, percent(a.high - c, width)))
        if (origin === -1) fromBelow = Math.max(fromBelow, Math.min(100, percent(c - a.low, width)))
        if (c < a.low || c > a.high) origin = 0
      }
      return [fromAbove, fromBelow]
    },
  },
].map(({ help, shared, read, ...study }) => ({
  period: 30,
  ...study,
  help: help + ' Compares adjacent N-bar windows. ' + vpHelp,
  calc(t, n) {
    if (t.i + 1 < 2 * n) return NaN
    const g = shared ? grid(t, 2 * n) : undefined
    const p = profile(t, n, true, 0, g)
    const q = profile(t, n, true, n, g)
    return p && q ? read(p, q, t, n) : NaN
  },
}))

// Bar proxies only. Use relative log moves instead of differences of large
// log prices. These estimates do not have access to quotes or actual fills.
const logRatio = (x, y) => (x > 0 && y > 0 ? Math.log(x / y) : NaN)
const logMidDistance = (price, b) => (logRatio(price, b.high) + logRatio(price, b.low)) / 2

function rollSpread(t, n) {
  if (t.i < n + 1) return NaN
  let mx = 0,
    my = 0,
    covariance = 0
  for (let j = 0; j < n; j++) {
    const x = t.b(j).close - t.b(j + 1).close
    const y = t.b(j + 1).close - t.b(j + 2).close
    mx += (x - mx) / (j + 1)
    covariance += (x - mx) * (y - my)
    my += (y - my) / (j + 1)
  }
  return 2 * Math.sqrt(Math.max(0, -covariance / (n - 1)))
}

// EDGE (Ardia, Guidotti & Kroencke). Two estimates of squared spread use
// range midpoints and the close-to-open gap. First determine the incidence
// of informative opens and closes, then de-mean only on active transitions.
function edge(t, n) {
  if (t.i < n) return NaN
  let active = 0,
    opens = 0,
    closes = 0,
    opening = 0,
    movement = 0,
    gap = 0
  for (let j = 0; j < n; j++) {
    const b = t.b(j),
      p = t.b(j + 1)
    if (
      !(b.high >= b.low && b.low > 0 && p.high >= p.low && p.low > 0 && b.open > 0 && p.close > 0)
    )
      return NaN
    if (b.high === b.low && b.low === p.close) continue
    active++
    opens += Number(b.open !== b.high) + Number(b.open !== b.low)
    closes += Number(p.close !== p.high) + Number(p.close !== p.low)
    opening -= logMidDistance(b.open, b)
    movement -= logMidDistance(p.close, b)
    gap += logRatio(b.open, p.close)
  }
  if (active < 2 || !opens || !closes) return NaN
  let first = 0,
    second = 0,
    varFirst = 0,
    varSecond = 0
  for (let j = 0; j < n; j++) {
    const b = t.b(j),
      p = t.b(j + 1)
    let x = 0,
      y = 0
    if (b.high !== b.low || b.low !== p.close) {
      const o = -logMidDistance(b.open, b) - opening / active
      const m = -logMidDistance(p.close, b) - movement / active
      const jump = logRatio(b.open, p.close)
      const close = logMidDistance(p.close, p)
      x = -4 * n * ((o * logMidDistance(b.open, p)) / opens + (m * close) / closes)
      y = -4 * n * ((o * jump) / opens + ((jump - gap / active) * close) / closes)
    }
    const dx = x - first,
      dy = y - second
    first += dx / (j + 1)
    second += dy / (j + 1)
    varFirst += dx * (x - first)
    varSecond += dy * (y - second)
  }
  const sum = varFirst + varSecond
  const square = sum > 0 ? (varSecond * first + varFirst * second) / sum : (first + second) / 2
  return 10000 * Math.sqrt(Math.abs(square))
}

// For FHT, Phi^-1((1 + fraction)/2) = sqrt(2) erf^-1(fraction).
// Winitzki's closed form is accurate to a few tenths of a percent here.
function zeroQuantile(fraction) {
  const a = 0.147
  const log = Math.log1p(-fraction * fraction)
  const base = 2 / (Math.PI * a) + log / 2
  return Math.sqrt(2 * (Math.sqrt(base * base - log / a) - base))
}
const costs = [
  {
    id: 'roll-spread',
    name: 'Roll Implied Spread',
    period: 30,
    help: 'Spread proxy in price points from twice the square root of negative lag-one sample covariance of N paired close changes. Nonnegative covariance reads zero. Other reversals can mimic bid–ask bounce.',
    calc: rollSpread,
  },
  {
    id: 'corwin-schultz',
    name: 'Corwin–Schultz Spread',
    alias: 'High Low Spread CS',
    period: 20,
    help: 'Mean estimated spread in basis points from overlapping pairs of one- and two-bar log ranges. Negative pair estimates are set to zero. Designed for daily bars. Unadjusted gaps can bias the estimate.',
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const ranges = Math.hypot(logRatio(b.high, b.low), logRatio(p.high, p.low))
      const combined = logRatio(Math.max(b.high, p.high), Math.min(b.low, p.low))
      const alpha = Math.max(0, (ranges - combined) / (Math.SQRT2 - 1))
      return t.sma('spread', 20000 * Math.tanh(alpha / 2), n)
    },
  },
  {
    id: 'abdi-ranaldo',
    name: 'Abdi–Ranaldo Spread',
    alias: 'CHL Close High Low',
    period: 20,
    help: 'Daily spread proxy in basis points. Uses the prior log close relative to each of two successive log high–low midpoints. Negative mean cross-products read zero. Bar gaps and trends can distort this estimate.',
    calc(t, n) {
      const p = t.b(1)
      const cross = logMidDistance(p.close, p) * logMidDistance(p.close, t.b())
      return 20000 * Math.sqrt(Math.max(0, t.sma('cross', cross, n)))
    },
  },
  {
    id: 'edge',
    name: 'EDGE Effective Spread',
    alias: 'Ardia Guidotti Kroencke',
    period: 30,
    min: 3,
    help: 'OHLC spread proxy in basis points. Combines two price-noise estimates by inverse variance, taking the root of the absolute result. Requires two active transitions and informative opens and closes. Most useful on daily bars.',
    calc: edge,
  },
  {
    id: 'fht',
    name: 'Fong–Holden–Trzcinka Spread',
    alias: 'FHT Zeros',
    period: 60,
    min: 3,
    help: 'Friction proxy in basis points using the unchanged-close fraction and population log-return deviation. Uses an approximate normal quantile. All unchanged reads blank. Price rounding and stale bars can inflate this daily model.',
    calc(t, n) {
      const r = logRatio(t.b().close, t.b(1).close)
      const sd = t.sd('returns', r, n)
      const fraction = t.sma('zeros', finite(r) ? Number(r === 0) : NaN, n)
      return fraction < 1 ? 20000 * sd * zeroQuantile(fraction) : NaN
    },
  },
  {
    id: 'martin',
    name: 'Martin Liquidity Index',
    alias: 'MLI',
    period: 20,
    help: 'Sum of squared close changes divided bar by bar by reported volume. Higher readings mean more price movement per volume unit. Uses chart volume without contract multipliers. Blank if any volume is zero.',
    calc(t, n) {
      const b = t.b()
      return t.sum('impact', b.volume > 0 ? (b.close - t.b(1).close) ** 2 / b.volume : NaN, n)
    },
  },
  {
    id: 'hasbrouck',
    name: 'Hasbrouck Price Impact Proxy',
    alias: 'Square root lambda',
    period: 50,
    min: 3,
    help: 'Slope of log returns in basis points against the square root of close × volume in millions, signed by each bar’s close change. Omits contract multipliers and has no trade directions. Blank if the signed quantity is constant.',
    calc(t, n) {
      if (t.i < n) return NaN
      let mx = 0,
        my = 0,
        xx = 0,
        xy = 0
      for (let j = 0; j < n; j++) {
        const b = t.b(j)
        const y = 10000 * logRatio(b.close, t.b(j + 1).close)
        const x = Math.sign(y) * Math.sqrt((b.close * b.volume) / 1e6)
        const dx = x - mx
        mx += dx / (j + 1)
        my += (y - my) / (j + 1)
        xx += dx * (x - mx)
        xy += dx * (y - my)
      }
      return xx > 0 ? xy / xx : NaN
    },
  },
  {
    id: 'impact-elasticity',
    name: 'Price Impact Elasticity',
    alias: 'Power law exponent',
    period: 50,
    min: 4,
    levels: [0.5],
    help: 'Log–log slope of absolute close-to-close log returns against bar volume, omitting flat and zero-volume bars. A slope of 0.5 fits square-root scaling. Requires four usable bars. Association only, without individual orders or trade direction.',
    calc(t, n) {
      if (t.i < n) return NaN
      let mx = 0,
        my = 0,
        xx = 0,
        xy = 0,
        count = 0
      for (let j = 0; j < n; j++) {
        const b = t.b(j)
        const move = Math.abs(logRatio(b.close, t.b(j + 1).close))
        if (!finite(move + b.volume) || b.volume < 0) return NaN
        if (!move || !b.volume) continue
        const x = Math.log(b.volume),
          y = Math.log(move)
        const dx = x - mx
        count++
        mx += dx / count
        my += (y - my) / count
        xx += dx * (x - mx)
        xy += dx * (y - my)
      }
      return count >= 4 && xx > 0 ? xy / xx : NaN
    },
  },
]

export default [
  ...volumeStudies,
  ...timeStudies,
  ...rotations,
  ...mixedStudies,
  ...acceptance,
  ...liveTests,
  ...transitions,
  ...costs,
]
