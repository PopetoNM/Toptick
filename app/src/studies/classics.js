// Named studies checked against the TA-Lib, Tulip, Stock Indicators and
// StockCharts reference lists. Periods count chart candles unless noted.
const center = { levels: [0] }
const overlay = { overlay: true }
function entry(id, name, alias, help, calc, options = {}) {
  return { id, name, alias, help, calc, ...options }
}
const clamp = (x) => Math.min(1, Math.max(-1, x))
const fraction = (x, y) => (y === 0 ? 0 : x / y)
const special = [
  [10, 10],
  [15, 10],
  [20, 10],
  [30, 15],
  [40, 50],
  [65, 65],
  [75, 75],
  [100, 100],
  [195, 130],
  [265, 130],
  [390, 130],
  [530, 195],
]
function direction(t, n) {
  const up = t.b().high - t.b(1).high,
    down = t.b(1).low - t.b().low
  return [
    t.rma('up', Number.isFinite(up + down) ? (up > down ? Math.max(0, up) : 0) : NaN, n),
    t.rma('down', Number.isFinite(up + down) ? (down > up ? Math.max(0, down) : 0) : NaN, n),
  ]
}
function fit(t, n) {
  const half = (n - 1) / 2,
    base = t.b().close
  let total = 0,
    cross = 0,
    squares = 0
  for (let i = 0; i < n; i++) {
    const y = t.b(i).close - base
    total += y
    cross += y * (half - i)
    squares += y * y
  }
  const xx = (n * (n * n - 1)) / 12
  return {
    intercept: base + total / n - (half * cross) / xx,
    angle: (Math.atan(cross / xx) * 180) / Math.PI,
    correlation: clamp(
      fraction(cross, Math.sqrt(Math.max(0, xx * (squares - (total * total) / n)))),
    ),
  }
}
function fractals(t, n) {
  const mid = t.b(n)
  let top = true,
    bottom = true
  for (let k = 0; k <= 2 * n; k++) {
    if (k === n) continue
    top &&= mid.high > t.b(k).high
    bottom &&= mid.low < t.b(k).low
  }
  return [top, bottom]
}
export default [
  entry(
    'special-k',
    'Pring’s Special K',
    'Special K',
    'Weighted sum of twelve smoothed rates of change from 10 to 530 bars. The first reading requires 725 bars. The signal uses two successive 100-bar averages.',
    (t) => {
      let value = 0
      for (const [i, [lag, smoothing]] of special.entries()) {
        const prior = t.b(lag).close
        value +=
          (1 + (i % 4)) *
          t.sma('roc' + i, prior > 0 ? 100 * (t.b().close / prior - 1) : NaN, smoothing)
      }
      return [value, t.sma('signal', t.sma('slow', value, 100), 100)]
    },
    { ...center, lines: ['Special K', 'Signal'] },
  ),
  entry(
    'pso',
    'Premier Stochastic Oscillator',
    'PSO',
    'Stochastic position centered on 50, scaled by a tenth, then smoothed twice by 5-bar EMAs and compressed to ±1.',
    (t, n) => {
      const h = t.highest('h', t.b().high, n),
        l = t.lowest('l', t.b().low, n)
      const k = h === l ? 0 : 10 * ((t.b().close - l) / (h - l) - 0.5)
      return Math.tanh(t.ema('b', t.ema('a', k, 5), 5) / 2)
    },
    { period: 8, levels: [-0.9, -0.2, 0.2, 0.9] },
  ),
  entry(
    'apo',
    'Absolute Price Oscillator',
    'APO',
    'Spread in points between a fast simple average and a 26-bar simple average. The length sets the fast window.',
    (t, n) => t.sma('fast', t.b().close, n) - t.sma('slow', t.b().close, 26),
    { period: 12, max: 25, ...center },
  ),
  entry(
    'er',
    'Kaufman Efficiency Ratio',
    'ER KER',
    'Absolute net movement divided by total absolute movement. One is a straight path and zero is no net change.',
    (t, n) =>
      fraction(
        Math.abs(t.b().close - t.b(n).close),
        t.sum('path', Math.abs(t.b().close - t.b(1).close), n),
      ),
    { period: 10, levels: [0.3, 0.7] },
  ),
  entry(
    'cti',
    'Correlation Trend Indicator',
    'CTI',
    'Pearson correlation of close with time. A steady downtrend approaches −1 and a steady uptrend approaches +1.',
    (t, n) => fit(t, n).correlation,
    { period: 20, levels: [-0.8, 0, 0.8] },
  ),
  entry(
    'angle',
    'Linear Regression Angle',
    'LRA',
    'Angle in degrees of the fitted slope in price points per bar. Values depend on the instrument’s price units.',
    (t, n) => fit(t, n).angle,
    { period: 14, ...center },
  ),
  entry(
    'intercept',
    'Linear Regression Intercept',
    'LRI',
    'Fitted price at the beginning of each lookback, displayed on the current bar.',
    (t, n) => fit(t, n).intercept,
    { period: 14, ...overlay },
  ),
  entry(
    'aroon-osc',
    'Aroon Oscillator',
    'AROONOSC',
    'Aroon Up minus Aroon Down. Positive readings indicate a more recent high. The latest equal extreme wins.',
    (t, n) => {
      if (t.i < n) return NaN
      let h = 0,
        l = 0
      for (let i = 1; i <= n; i++) {
        if (t.b(i).high > t.b(h).high) h = i
        if (t.b(i).low < t.b(l).low) l = i
      }
      return (100 * (l - h)) / n
    },
    { period: 25, levels: [-50, 0, 50] },
  ),
  entry(
    'dm',
    'Wilder Directional Movement',
    'DM +DM -DM',
    'Wilder smoothed sums of upward and downward range expansion in points, before normalizing by true range.',
    (t, n) => direction(t, n).map((x) => n * x),
    { period: 14, lines: ['+DM', '−DM'] },
  ),
  entry(
    'dx',
    'Directional Movement Strength',
    'DX',
    'Absolute gap between the directional indexes divided by their sum, in percent. This is the input to ADX before its final smoothing.',
    (t, n) => {
      const [a, b] = direction(t, n)
      return 100 * fraction(Math.abs(a - b), a + b)
    },
    { period: 14, levels: [20, 40] },
  ),
  entry(
    'rolling-pivots',
    'Rolling Pivot Points',
    'Rolling floor pivots',
    'Floor pivot, supports and resistances from the previous N completed bars. Excludes the developing bar.',
    (t, n) => {
      const prev = t.b(1)
      const h = t.highest('h', prev.high, n),
        l = t.lowest('l', prev.low, n),
        p = (h + l + prev.close) / 3
      return [p, 2 * p - l, 2 * p - h, p + h - l, p - h + l]
    },
    { period: 20, ...overlay, lines: ['Pivot', 'R1', 'S1', 'R2', 'S2'] },
  ),
  entry(
    'fractal',
    'Williams Fractals',
    'Williams Fractal',
    'Strict local highs (−1) and lows (+1) shown on the confirmation bar. Length counts candles on each side. Simultaneous high and low score zero.',
    (t, n) => {
      const [h, l] = fractals(t, n)
      return t.i < 2 * n ? NaN : Number(l) - Number(h)
    },
    { period: 2, max: 100, histogram: true },
  ),
  entry(
    'fcb',
    'Fractal Chaos Bands',
    'FCB',
    'Latest confirmed swing high and low. Length counts candles on each side. Lines begin on the confirmation bar.',
    (t, n) => {
      const [h, l] = fractals(t, n)
      return [
        h ? t.put('top', t.b(n).high) : t.prev('top'),
        l ? t.put('bottom', t.b(n).low) : t.prev('bottom'),
      ]
    },
    { period: 2, max: 100, ...overlay, lines: ['Upper', 'Lower'] },
  ),
  entry(
    'swma',
    'Symmetrically Weighted Moving Average',
    'SWMA',
    'Four-bar moving average with symmetric weights 1, 2, 2, 1.',
    (t) => (t.b().close + 2 * t.b(1).close + 2 * t.b(2).close + t.b(3).close) / 6,
    overlay,
  ),
  entry(
    'distance',
    'Distance from Highs and Lows',
    'Distance to extremes',
    'Signed percent change from the highest high and lowest low in the window to the latest close.',
    (t, n) => {
      const h = t.highest('h', t.b().high, n),
        l = t.lowest('l', t.b().low, n)
      return [100 * (t.b().close / h - 1), 100 * (t.b().close / l - 1)]
    },
    { period: 63, lines: ['From high', 'From low'], ...center },
  ),
  entry(
    'midpoints',
    'Price Midpoints',
    'MIDPOINT MIDPRICE',
    'Midpoint of the closing-price range and midpoint of the full high-low range. Wider separation indicates asymmetric wicks.',
    (t, n) => {
      const b = t.b()
      return [
        (t.highest('ch', b.close, n) + t.lowest('cl', b.close, n)) / 2,
        (t.highest('h', b.high, n) + t.lowest('l', b.low, n)) / 2,
      ]
    },
    { period: 14, ...overlay, lines: ['Close midpoint', 'Range midpoint'] },
  ),
  entry(
    'prices',
    'Candle Price Averages',
    'Median price Typical price Weighted close Average price HL2 HLC3 HLCC4 OHLC4',
    'Compares four common price transforms used as indicator inputs on the same candle.',
    (t) => {
      const { high, low, open, close } = t.b()
      return [
        (high + low) / 2,
        (high + low + close) / 3,
        (high + low + 2 * close) / 4,
        (open + high + low + close) / 4,
      ]
    },
    { ...overlay, lines: ['Median', 'Typical', 'Weighted close', 'Average price'] },
  ),
]
