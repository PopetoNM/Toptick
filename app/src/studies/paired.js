// The chart supplies a peer only for the exact same bucket. A missing peer
// breaks the window. Never substitute the next quote or carry a close forward.
const relative = (x, y) => (y > 0 && x > 0 ? x / y : NaN)
const change = (a, b) => relative(a, b) - 1
const avg = (x) => x.reduce((s, v) => s + v, 0) / x.length
const rms = (x) => Math.sqrt(avg(x.map((v) => v * v)))
const sd = (x, m = avg(x)) => rms(x.map((v) => v - m))
const divide = (x, y) => (y ? x / y : NaN)
const diff = (a, b) => a.map((v, i) => v - b[i])
function moments(x, y) {
  const mx = avg(x),
    my = avg(y)
  let xx = 0,
    yy = 0,
    xy = 0
  for (let i = 0; i < x.length; i++) {
    const a = x[i] - mx,
      b = y[i] - my
    xx += a * a
    yy += b * b
    xy += a * b
  }
  const beta = divide(xy, yy)
  return { beta, alpha: mx - beta * my, correlation: divide(xy, Math.sqrt(xx * yy)) }
}
function ranks(x) {
  const order = x.map((_, i) => i).sort((a, b) => x[a] - x[b])
  const r = []
  for (let i = 0; i < x.length; ) {
    let j = i + 1
    while (j < x.length && x[order[j]] === x[order[i]]) j++
    const mid = (i + j - 1) / 2
    while (i < j) r[order[i++]] = mid
  }
  return r
}
function pair(id, name, help, calc, opts = {}) {
  return {
    id,
    name,
    help: help + ' Compares this chart with the other MNQ / MES contract on matching bars.',
    paired: true,
    calc,
    ...opts,
  }
}
function windowStudy(id, name, help, read, options = {}) {
  return pair(
    id,
    name,
    help,
    (t, n) => {
      if (t.i < n) return NaN
      const a = [],
        b = [],
        rows = []
      for (let i = 0; i <= n; i++) {
        const row = t.b(i)
        if (!(row.close > 0 && row.peer?.close > 0)) return NaN
        rows.push(row)
        if (i) {
          a.push(change(rows[i - 1].close, row.close))
          b.push(change(rows[i - 1].peer.close, row.peer.close))
        }
      }
      return read(a, b, rows, n)
    },
    { period: 30, min: 3, levels: [0], ...options },
  )
}
const ratio = (row) => relative(row.close, row.peer?.close)
const capture = (a, b, s) => {
  let x = 0,
    y = 0
  for (let i = 0; i < a.length; i++)
    if (s * b[i] > 0) {
      x += a[i]
      y += b[i]
    }
  return 100 * divide(x, y)
}
export default [
  pair(
    'relative',
    'Price Relative',
    'Ratio of closing prices. A rising line means the active contract is outperforming.',
    (t) => ratio(t.b()),
    { alias: 'PRS Relative Strength Ratio' },
  ),
  windowStudy(
    'spread',
    'Performance Spread',
    'Difference between the two cumulative percentage returns over the window, in percentage points.',
    (a, b, r, n) =>
      100 * (change(r[0].close, r[n].close) - change(r[0].peer.close, r[n].peer.close)),
  ),
  windowStudy(
    'correlation',
    'Return Correlation',
    'Pearson correlation of one-bar simple returns, from −1 to +1.',
    (a, b) => moments(a, b).correlation,
    { alias: 'CC Correlation Coefficient', levels: [-0.8, 0, 0.8] },
  ),
  windowStudy(
    'rank',
    'Spearman Rank Correlation',
    'Correlation of ranked returns with average ranks for ties. Reduces the influence of outliers.',
    (a, b) => moments(ranks(a), ranks(b)).correlation,
    { alias: 'Spearman rho' },
  ),
  windowStudy(
    'lead',
    'Lead / Lag Correlation',
    'First line compares chart returns with prior peer returns. Second compares peer returns with prior chart returns.',
    (a, b) => [
      moments(a.slice(0, -1), b.slice(1)).correlation,
      moments(b.slice(0, -1), a.slice(1)).correlation,
    ],
    { lines: ['Peer leads', 'Chart leads'] },
  ),
  windowStudy(
    'beta',
    'Rolling Beta',
    'Slope of chart returns regressed on peer returns with an intercept.',
    (a, b) => moments(a, b).beta,
    { alias: 'Beta coefficient', levels: [0, 1] },
  ),
  windowStudy(
    'conditional',
    'Upside / Downside Beta',
    'Separate slopes on positive and negative peer bars. Each line needs at least two distinct peer returns of its sign.',
    (a, b) =>
      [1, -1].map(
        (s) =>
          moments(
            a.filter((_, i) => s * b[i] > 0),
            b.filter((v) => s * v > 0),
          ).beta,
      ),
    { lines: ['Upside', 'Downside'], levels: [0, 1] },
  ),
  windowStudy(
    'alpha',
    'Jensen’s Alpha',
    'Regression intercept in basis points per bar, assuming a zero risk-free rate.',
    (a, b) => 1e4 * moments(a, b).alpha,
  ),
  windowStudy(
    'residual',
    'Residual Momentum',
    'Current chart return less the prediction from the preceding bars of the window, in basis points.',
    (a, b) => {
      const { beta, alpha } = moments(a.slice(1), b.slice(1))
      return 1e4 * (a[0] - alpha - beta * b[0])
    },
    { histogram: true },
  ),
  windowStudy(
    'specific',
    'Idiosyncratic Volatility',
    'Root mean square residual of the return regression in basis points per bar.',
    (a, b) => {
      const { beta, alpha } = moments(a, b)
      return 1e4 * rms(a.map((v, i) => v - alpha - beta * b[i]))
    },
    { levels: [] },
  ),
  windowStudy(
    'tracking',
    'Tracking Error',
    'Population standard deviation of chart minus peer returns in basis points per bar.',
    (a, b) => 1e4 * sd(diff(a, b)),
    { levels: [] },
  ),
  windowStudy(
    'information',
    'Information Ratio',
    'Average active return divided by tracking error, without annualization.',
    (a, b) => {
      const d = diff(a, b)
      return divide(avg(d), sd(d))
    },
    { alias: 'IR' },
  ),
  windowStudy(
    'volatility',
    'Relative Realized Volatility',
    'Ratio of chart to peer return standard deviation. Values above one mean the chart fluctuates more.',
    (a, b) => divide(sd(a), sd(b)),
    { levels: [1] },
  ),
  windowStudy(
    'capture',
    'Up / Down Market Capture',
    'Sum of chart returns as a percent of summed peer returns, split by the sign of the peer return.',
    (a, b) => [capture(a, b, 1), capture(a, b, -1)],
    { lines: ['Up capture', 'Down capture'], levels: [0, 100] },
  ),
  windowStudy(
    'batting',
    'Relative Batting Average',
    'Percent of bars where the chart outperformed its peer. Ties count as half.',
    (a, b) => 50 + 50 * avg(diff(a, b).map(Math.sign)),
    { levels: [50] },
  ),
  windowStudy(
    'agreement',
    'Directional Agreement',
    'Percent of bars moving in the same direction. Discards bars where either contract closed unchanged.',
    (a, b) =>
      100 *
      avg(
        a
          .map((x, i) => x * b[i])
          .filter(Boolean)
          .map((v) => Number(v > 0)),
      ),
    { levels: [50] },
  ),
  windowStudy(
    'zscore',
    'Log Ratio Z-Score',
    'Distance of the current log price ratio from its rolling mean in population standard deviations.',
    (a, b, r, n) => {
      const x = r.slice(0, n).map((row) => Math.log(ratio(row)))
      return divide(x[0] - avg(x), sd(x))
    },
    { levels: [-2, 0, 2] },
  ),
  windowStudy(
    'hedge',
    'Price Hedge Ratio',
    'Point change in this price per point change in the paired price by least squares on close-to-close differences. Contract multipliers are excluded.',
    (a, b, r) =>
      moments(
        a.map((v, i) => r[i].close - r[i + 1].close),
        b.map((v, i) => r[i].peer.close - r[i + 1].peer.close),
      ).beta,
  ),
  windowStudy(
    'volume',
    'Paired Volume Correlation',
    'Pearson correlation between the two bar volume series.',
    (a, b, r, n) =>
      moments(
        r.slice(0, n).map((v) => v.volume),
        r.slice(0, n).map((v) => v.peer.volume),
      ).correlation,
  ),
  windowStudy(
    'breadth',
    'Relative Volume Share',
    'Percentage of combined contract volume on the active chart over the window.',
    (a, b, r, n) => {
      let x = 0,
        y = 0
      for (let i = 0; i < n; i++) {
        x += r[i].volume
        y += r[i].peer.volume
      }
      return 100 * divide(x, x + y)
    },
    { levels: [50] },
  ),
]
