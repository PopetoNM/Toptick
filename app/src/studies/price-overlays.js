import { confirmed } from './liquidity.js'

const typical = (b) => (b.high + b.low + b.close) / 3
const overlay = true

// Seed each anchor with the pivot and the bars needed to confirm it.
// The chart starts plotting on the confirmation bar, never on the pivot.
function anchored(t, n, d) {
  const key = d > 0 ? 'top' : 'base'
  const fresh = confirmed(t, n, d)
  const prior = t.prev(key, null)
  if (!fresh && !prior) return NaN
  let volume = fresh ? 0 : prior.volume
  let value = fresh ? 0 : prior.value
  for (let k = fresh ? n : 0; k >= 0; k--) {
    const b = t.b(k)
    if (!(b.volume >= 0)) {
      t.put(key, null)
      return NaN
    }
    value += b.volume * typical(b)
    volume += b.volume
  }
  t.put(key, { value, volume })
  return volume > 0 ? value / volume : NaN
}

export const volumeOverlays = [
  {
    id: 'swing-vwap',
    name: 'Swing Anchored VWAP',
    alias: 'Auto anchored VWAP AVWAP swing high low fractal pivot',
    period: 5,
    max: 100,
    overlay,
    lines: ['From high', 'From low'],
    help: 'Volume-weighted typical price from the latest confirmed swing high and low. Length sets bars on each side. Each line starts on confirmation and includes the pivot and its confirming bars. Zero volume adds no weight.',
    calc: (t, n) => [anchored(t, n, 1), anchored(t, n, -1)],
  },
]

function alpha(t, n) {
  const b = t.b()
  const x = typical(b)
  const change = x - typical(t.b(1))
  const flow = x > 0 && b.volume >= 0 && Number.isFinite(change) ? x * b.volume : NaN
  const buyers = t.sum('buyers', flow * Number(change > 0), n)
  const sellers = t.sum('sellers', flow * Number(change < 0), n)
  const width = t.sma('range', t.tr(), n)
  const old = t.prev('trail')
  let stop = NaN
  if (buyers + sellers > 0) {
    const up = buyers >= sellers
    const limit = up ? b.low - width : b.high + width
    stop = !Number.isFinite(old) ? limit : up ? Math.max(limit, old) : Math.min(limit, old)
  }
  t.put('trail', stop)
  const signal = t.lag('signal', stop, 2)
  return Number.isFinite(stop) ? [stop, signal] : NaN
}

function pivotTrend(t, n) {
  const h = confirmed(t, n, 1)
  const l = confirmed(t, n, -1)
  const p = h && l ? null : h || l
  let center = t.prev('center')
  if (p) center = t.put('center', Number.isFinite(center) ? center + (p.p - center) / 3 : p.p)
  const width = 3 * t.rma('atr', t.tr(), 10)
  const old = t.prev('bands', null)
  if (!Number.isFinite(center + width)) return NaN
  let floor = center - width,
    ceiling = center + width
  if (old && t.b(1).close > old.floor) floor = Math.max(floor, old.floor)
  if (old && t.b(1).close < old.ceiling) ceiling = Math.min(ceiling, old.ceiling)
  const close = t.b().close
  const up = !old ? close >= center : old.up ? close >= old.floor : close > old.ceiling
  t.put('bands', { floor, ceiling, up })
  return [center, up ? floor : NaN, up ? NaN : ceiling]
}

export const trendOverlays = [
  {
    id: 'ssl',
    name: 'SSL Channel',
    alias: 'Semaphore signal level SSL high low crossover',
    period: 10,
    overlay,
    lines: ['SSL up', 'SSL down'],
    help: 'Simple averages of highs and lows swap positions when the close leaves the channel. The last direction persists between the lines. Waits for the first outside close.',
    calc(t, n) {
      const b = t.b()
      const h = t.sma('high', b.high, n),
        l = t.sma('low', b.low, n)
      const d = t.put('bias', b.close > h ? 1 : b.close < l ? -1 : t.prev('bias', 0))
      return d > 0 ? [h, l] : d < 0 ? [l, h] : NaN
    },
  },
  {
    id: 'alpha-trend',
    name: 'AlphaTrend',
    alias: 'Alpha trend money flow MFI ATR trail',
    period: 14,
    overlay,
    lines: ['Trail', 'Two bars back'],
    help: 'MFI at or above 50 ratchets a floor one mean true range below the low. Below 50 the ceiling trails one mean true range above the high. Compare with the line two bars ago. Blank when no volume trades on a change of typical price.',
    calc: alpha,
  },
  {
    id: 'pivot-supertrend',
    name: 'Pivot Point Supertrend',
    alias: 'PPST pivot super trend ATR stop',
    period: 2,
    max: 50,
    overlay,
    lines: ['Pivot center', 'Rising stop', 'Falling stop'],
    help: 'A confirmed pivot receives one third of the new center weight. Trail bands three Wilder ATR(10) from that center and switch on a close through the old stop. Length sets bars on each side. Skip simultaneous pivots.',
    calc: pivotTrend,
  },
]

export const channelOverlays = [
  {
    id: 'fib-bands',
    name: 'Fibonacci Bollinger Bands',
    alias: 'FBB fib bands VWMA deviations',
    period: 200,
    overlay,
    lines: ['VWMA', 'Upper 0.618', 'Lower 0.618', 'Upper 1', 'Lower 1'],
    help: 'Volume-weighted typical price with symmetric 0.618 and 1.0 multiples of three unweighted population standard deviations of typical price. Requires positive total volume.',
    calc(t, n) {
      const x = typical(t.b())
      const v = t.b().volume >= 0 ? t.b().volume : NaN
      const total = t.sum('volume', v, n)
      const m = t.sum('value', x * v, n) / total
      const radius = 3 * t.sd('sd', x, n)
      return total > 0 ? [m, m + 0.618 * radius, m - 0.618 * radius, m + radius, m - radius] : NaN
    },
  },
  {
    id: 'auto-envelope',
    name: 'Elder AutoEnvelope',
    alias: 'Automatic envelope EMA channel Alexander Elder',
    period: 22,
    overlay,
    lines: ['EMA', 'Upper', 'Lower'],
    help: 'An adaptive envelope around the closing EMA. Width is twice the root mean square distance of highs and lows from their concurrent EMA over the selected length.',
    calc(t, n) {
      const b = t.b()
      const mid = t.ema('ema', b.close, n)
      const width =
        2 * Math.sqrt(t.sma('distance', ((b.high - mid) ** 2 + (b.low - mid) ** 2) / 2, n))
      return [mid, mid + width, mid - width]
    },
  },
]

function vwma(t, key, n) {
  const b = t.b()
  const v = b.volume >= 0 ? b.volume : NaN
  const vol = t.sum(key + 'v', v, n)
  const value = t.sum(key + 'pv', b.close * v, n)
  return vol > 0 ? value / vol : NaN
}

export const averageOverlays = [
  {
    id: 'volume-hull',
    name: 'Volume Weighted Hull Moving Average',
    alias: 'VWHMA VW HMA volume Hull MA',
    period: 20,
    overlay,
    help: 'Double the half-length volume-weighted close average minus the full-length average, then smooth with a linear weighted average of rounded square-root length. Empty volume windows stay blank.',
    calc(t, n) {
      const x = 2 * vwma(t, 'fast', Math.floor(n / 2)) - vwma(t, 'slow', n)
      const size = Math.round(Math.sqrt(n))
      const window = t.put('window', [x, ...t.prev('window', []).slice(0, size - 1)])
      if (window.length < size) return NaN
      return (2 * window.reduce((sum, v, i) => sum + (size - i) * v, 0)) / (size * (size + 1))
    },
  },
  {
    id: 'hann',
    name: 'Ehlers Hann Moving Average',
    alias: 'Hann window Hanning FIR smoother',
    period: 14,
    overlay,
    help: 'Closing prices weighted by a symmetric raised cosine. The peak weight falls near the middle of the trailing window. The filter uses only revealed candles.',
    calc(t, n) {
      if (t.i + 1 < n) return NaN
      const weights =
        t.prev('weights', null) ||
        t.put(
          'weights',
          Array.from(
            { length: n },
            (_, i) => (1 - Math.cos((2 * Math.PI * (i + 1)) / (n + 1))) / (n + 1),
          ),
        )
      let sum = 0
      for (let i = 0; i < n; i++) sum += weights[i] * t.b(i).close
      return sum
    },
  },
]
