const zero = [0]
const pulse = { histogram: true, levels: zero }
const finite = Number.isFinite

function andean(t, n) {
  const { open, close } = t.b()
  const a = 2 / (n + 1)
  const smooth = (key, x, y, limit) => {
    const prior = t.prev(key, x)
    return t.put(key, limit(x, y, prior + a * (x - prior)))
  }
  const upper = smooth('up', close, open, Math.max)
  const upper2 = smooth('up2', close * close, open * open, Math.max)
  const lower = smooth('down', close, open, Math.min)
  const lower2 = smooth('down2', close * close, open * open, Math.min)
  const bull = Math.sqrt(Math.max(0, lower2 - lower * lower))
  const bear = Math.sqrt(Math.max(0, upper2 - upper * upper))
  return [bull, bear, t.ema('signal', Math.max(bull, bear), 9)]
}

function rsi(t, key, x, n) {
  const change = x - t.lag(key, x, 1)
  const up = t.rma(key + 'up', Math.max(0, change), n)
  const down = t.rma(key + 'down', Math.max(0, -change), n)
  return up + down === 0 ? 50 : (100 * up) / (up + down)
}

const typical = (b) => (b.high + b.low + b.close) / 3

function cci(t, n) {
  if (t.i + 1 < n) return NaN
  // Center before summing. On flat decimal quotes, a rounding error in the
  // raw mean would otherwise become a full directional vote after division.
  const x = typical(t.b())
  let offset = 0
  for (let i = 1; i < n; i++) offset += typical(t.b(i)) - x
  const mean = offset / n
  let sum = 0
  for (let i = 0; i < n; i++) sum += Math.abs(typical(t.b(i)) - x - mean)
  return sum === 0 || mean === 0 ? 0 : -offset / (0.015 * sum)
}

function woodies(t, n) {
  const trend = cci(t, n)
  const turbo = cci(t, 6)
  const prev = t.prev('run', 0)
  const run = t.put(
    'run',
    finite(trend) ? Math.sign(trend) * (prev * trend > 0 ? Math.abs(prev) + 1 : 1) : 0,
  )
  return [trend, turbo, !finite(trend) ? NaN : Math.abs(run) >= 6 ? Math.sign(run) * 100 : 0]
}

function chopZone(t, n) {
  const b = t.b()
  const top = t.highest('high', b.high, n),
    bottom = t.lowest('low', b.low, n)
  const avg = t.ema('ema', b.close, 34)
  const diff = avg - t.lag('prior', avg, 1)
  const price = typical(b)
  if (!(price > 0 && bottom > 0)) return NaN
  return top === bottom
    ? 0
    : (Math.atan((25 * bottom * diff) / ((top - bottom) * price)) * 180) / Math.PI
}

// The first turn becomes a candidate only after its right neighbor arrives.
// Carry at most one candidate and discard it at the zero line.
function twins(t) {
  const x = (t.b().high + t.b().low) / 2
  const now = t.sma('fast', x, 5) - t.sma('slow', x, 34)
  const last = t.lag('prior', now, 1)
  const before = t.lag('before', now, 2)
  const sign = Math.sign(now)
  if (!sign || sign * last <= 0) {
    t.put('peak', NaN)
    return finite(now) ? 0 : NaN
  }
  if (!(sign * before > 0 && sign * last > sign * before && sign * last > sign * now)) return 0
  const peak = t.prev('peak')
  t.put('peak', last)
  return sign * (peak - last) > 0 ? -sign : 0
}

// Compare completed histogram lobes of the same sign. The zero-crossing
// bar belongs to the new lobe, so its wick cannot change an older extreme.
function macdDivergence(t) {
  const b = t.b()
  const macd = t.ema('fast', b.close, 12) - t.ema('slow', b.close, 26)
  const hist = macd - t.ema('signal', macd, 9)
  const d = Math.sign(hist)
  const prev = t.prev('lobe', null)
  const price = d > 0 ? b.high : -b.low
  let result = 0
  if (prev && prev.d !== d) {
    const key = prev.d > 0 ? 'top' : 'base'
    const old = t.prev(key, null)
    if (old && prev.price > old.price && prev.peak < old.peak) result = -prev.d
    t.put(key, prev)
  }
  const same = prev?.d === d
  t.put(
    'lobe',
    d
      ? {
          d,
          price: same ? Math.max(price, prev.price) : price,
          peak: same ? Math.max(Math.abs(hist), prev.peak) : Math.abs(hist),
        }
      : null,
  )
  return result
}

function stochastic(t, n) {
  const high = t.highest('h', t.b().high, n),
    low = t.lowest('l', t.b().low, n)
  return high === low ? 50 : (100 * (t.b().close - low)) / (high - low)
}

function anti(t, n) {
  const k = t.sma('k', stochastic(t, n), 3)
  const d = t.sma('d', k, 10)
  const priorK = t.lag('pk', k, 1)
  const olderK = t.lag('ok', k, 2)
  const priorD = t.lag('pd', d, 1)
  const olderD = t.lag('od', d, 2)
  if (!finite(olderD)) return NaN
  if (d > priorD && priorD > olderD && k > priorK && priorK < olderK && priorK < priorD) return 1
  if (d < priorD && priorD < olderD && k < priorK && priorK > olderK && priorK > priorD) return -1
  return 0
}

export const momentumTools = [
  {
    id: 'andean',
    name: 'Andean Oscillator',
    alias: 'Andean bull bear exponential envelopes',
    period: 50,
    lines: ['Bull', 'Bear', 'Signal'],
    help: 'Separate exponential envelopes of opens, closes and their squares measure bullish and bearish dispersion in points. The signal is a nine-bar EMA of the stronger side.',
    calc: andean,
  },
  {
    id: 'rsioma',
    name: 'RSI of Moving Average',
    alias: 'RSIOMA relative strength index of MA',
    period: 14,
    lines: ['RSIOMA', 'Signal'],
    levels: [20, 50, 80],
    help: 'Wilder RSI of a closing-price EMA. Length controls both averages. The signal is a 21-bar EMA of this RSI. A flat input reads 50.',
    calc(t, n) {
      const value = rsi(t, 'rsi', t.ema('avg', t.b().close, n), n)
      return [value, t.ema('signal', value, 21)]
    },
  },
  {
    id: 'woodies',
    name: 'Woodies CCI',
    alias: 'Turbo CCI TCCI commodity channel index Woodie trend',
    period: 14,
    min: 7,
    lines: ['Trend CCI', 'Turbo CCI', 'Six-bar bias'],
    levels: [-200, -100, 0, 100, 200],
    help: 'Compare the selected typical-price CCI with a six-bar turbo CCI. A bias line marks +100 or −100 after six consecutive trend CCI readings above or below zero. Returns to zero on interruption.',
    calc: woodies,
  },
  {
    id: 'bxtrender',
    name: 'B-Xtrender',
    alias: 'BXtrender B X Trender short long momentum RSI',
    lines: ['Short momentum', 'Long trend'],
    levels: zero,
    help: 'Short momentum is RSI(5) of the 5 minus 20 EMA spread. Long trend is RSI(15) of the 20 EMA. Both are centered by subtracting 50.',
    calc(t) {
      const fast = t.ema('fast', t.b().close, 5)
      const slow = t.ema('slow', t.b().close, 20)
      return [rsi(t, 'short', fast - slow, 5) - 50, rsi(t, 'long', slow, 15) - 50]
    },
  },
  {
    id: 'ao-twins',
    name: 'Awesome Oscillator Twin Peaks',
    alias: 'AO twin troughs Bill Williams',
    ...pulse,
    help: 'Use the 5/34 median-price oscillator. A shallower second trough below zero gives +1, a lower second peak above zero gives −1. Confirm on the next bar. Touching or crossing zero resets the pair.',
    calc: twins,
  },
  {
    id: 'macd-divergence',
    name: 'MACD Histogram Divergence',
    alias: 'Elder MACD divergence bullish bearish',
    ...pulse,
    help: 'Compare successive positive or negative runs of the 12/26/9 histogram. Higher highs with weaker positive peaks give −1. Lower lows with shallower negative troughs give +1. Signals wait until the run ends at or across zero.',
    calc: macdDivergence,
  },
  {
    id: 'anti',
    name: 'Raschke Anti Setup',
    alias: 'Linda Bradford Raschke stochastic pullback anti pattern',
    period: 7,
    ...pulse,
    help: 'Smooth the selected stochastic over three bars for K and smooth K over ten for D. With D rising twice, a K trough below D followed by a rise gives +1. The mirror setup gives −1.',
    calc: anti,
  },
]

export const chop = {
  id: 'chop-zone',
  name: 'Chop Zone',
  alias: 'ChopZone EMA angle trend',
  period: 30,
  levels: [-5, 0, 5],
  help: 'Angle in degrees of the 34-bar EMA change scaled by 25 times the lookback low divided by typical price and the high-low span. Near zero signals little slope. Flat ranges read zero.',
  calc: chopZone,
}

export const volumeStochastic = {
  id: 'volume-stoch',
  name: 'Volume Weighted Stochastic',
  alias: 'VW stochastic VWSTOCH K D volume oscillator',
  period: 14,
  lines: ['Weighted K', 'Signal'],
  levels: [20, 80],
  help: 'Volume-weight the last three stochastic readings, then take a three-bar simple signal average. Length controls each high-low range. Empty volume windows stay blank and flat ranges contribute 50.',
  calc(t, n) {
    const k = stochastic(t, n)
    const v = t.b().volume >= 0 ? t.b().volume : NaN
    const sum = t.sum('weight', v, 3)
    const value = t.sum('value', k * v, 3)
    const weighted = sum > 0 ? value / sum : NaN
    return [weighted, t.sma('signal', weighted, 3)]
  },
}

export const mansfield = {
  id: 'mansfield',
  name: 'Mansfield Relative Strength',
  alias: 'Mansfield RS RSM Stan Weinstein',
  period: 52,
  paired: true,
  levels: zero,
  help: 'Percent deviation of the active MNQ / MES price ratio from its simple average. Length counts matching chart bars. Every missing peer restarts the window.',
  calc(t, n) {
    const b = t.b()
    const ratio = b.close > 0 && b.peer?.close > 0 ? b.close / b.peer.close : NaN
    return 100 * (ratio / t.sma('ratio', ratio, n) - 1)
  },
}
