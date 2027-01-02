// A flat directional window has no bias. A percentage change from a zero
// base, on the other hand, has no price interpretation and stays blank.
const { abs, max, min, sign } = Math
const finite = Number.isFinite
const plots = (...xs) => (xs.every(finite) ? xs : NaN)
const divide = (x, y, flat = 0) => (y === 0 ? (x === 0 ? flat : NaN) : x / y)
const share = (up, down) => divide(100 * up, up + down, 50)
const delta = (t, k = 1) => t.b().close - t.b(k).close
const percent = (x, base) => (base === 0 ? NaN : (100 * (x - base)) / base)
const roc = (t, n) => percent(t.b().close, t.b(n).close)
const midpoint = (b) => (b.high + b.low) / 2
const typical = (b) => (b.high + b.low + b.close) / 3

function strength(t, key, d, n) {
  return share(t.rma(key + 'Up', max(d, 0), n), t.rma(key + 'Down', max(-d, 0), n))
}
function twice(t, key, x, n, m) {
  return t.ema(key + 'Second', t.ema(key + 'First', x, n), m)
}
function position(t, key, x, n) {
  const low = t.lowest(key + 'Low', x, n),
    high = t.highest(key + 'High', x, n)
  return divide(100 * (x - low), high - low, 50)
}
function spread(t, fast = 12, slow = 26) {
  return t.ema('fast', t.b().close, fast) - t.ema('slow', t.b().close, slow)
}

// Small rolling windows of derived observations in chronological order.
// The previous window belongs to the closed bar, including during previews.
function windowOf(t, key, x, n) {
  const previous = t.prev(key, [])
  return t.put(key, finite(x) ? previous.slice(1 - n).concat(x) : [])
}

// Endpoint of a least-squares line on evenly spaced bars. Subtract the
// newest value first so the slope keeps its precision on expensive symbols.
function endpoint(xs) {
  const last = xs.at(-1),
    n = xs.length
  let sum = 0,
    moment = 0
  for (let i = 0; i < n; i++) {
    const d = xs[i] - last
    sum += d
    moment += (2 * i + 1 - n) * d
  }
  return last + (sum + (3 * moment) / (n + 1)) / n
}
function streak(t) {
  const direction = sign(delta(t))
  const old = t.prev('run', 0)
  return t.put('run', !direction ? 0 : direction + (direction * old > 0 ? old : 0))
}
function vigorWeight(t, key, x) {
  const xs = windowOf(t, key, x, 4)
  return xs.length === 4 ? (xs[0] + 2 * xs[1] + 2 * xs[2] + xs[3]) / 6 : NaN
}

export default [
  {
    id: 'wavetrend',
    name: 'WaveTrend',
    alias: 'WT',
    period: 10,
    levels: [-60, 0, 60],
    lines: ['Wave', 'Signal'],
    help: 'Typical price relative to its EMA, scaled by 0.015 times the EMA of absolute deviations. Compare the 21-bar smoothed wave with its four-bar average.',
    calc(t, n) {
      const x = typical(t.b()),
        d = x - t.ema('basis', x, n)
      const wave = t.ema('wave', divide(d, 0.015 * t.ema('dev', abs(d), n)), 21)
      return plots(wave, t.sma('signal', wave, 4))
    },
  },
  {
    id: 'squeeze',
    name: 'Squeeze Momentum',
    alias: 'SQZMOM',
    period: 20,
    min: 3,
    levels: [0],
    lines: ['Momentum', 'Squeeze'],
    help: 'Fits a line to the close minus the average of the range midpoint and mean close. Its endpoint shows momentum in points. Squeeze reads 1 when two standard deviations fit inside 1.5 average true ranges, otherwise 0.',
    calc(t, n) {
      const { high, low, close } = t.b()
      const mid = (t.highest('high', high, n) + t.lowest('low', low, n)) / 2
      const x = close - (mid + t.sma('mean', close, n)) / 2
      const xs = windowOf(t, 'deviations', x, n)
      const bands = 2 * t.sd('bands', close, n),
        channel = 1.5 * t.sma('range', t.tr(), n)
      return xs.length === n && finite(bands + channel)
        ? plots(endpoint(xs), Number(bands < channel))
        : NaN
    },
  },
  {
    id: 'ppo',
    name: 'Percentage Price Oscillator',
    alias: 'PPO',
    period: 26,
    min: 13,
    lines: ['PPO', 'Signal', 'Difference'],
    levels: [0],
    help: 'Spread between the 12-bar EMA and the selected slower EMA as a percent of the slower EMA. The difference measures distance from the nine-bar signal EMA.',
    calc(t, n) {
      const fast = t.ema('fast', t.b().close, 12),
        slow = t.ema('slow', t.b().close, n)
      const value = percent(fast, slow),
        signal = t.ema('signal', value, 9)
      return plots(value, signal, value - signal)
    },
  },
  {
    id: 'tsi',
    name: 'True Strength Index',
    alias: 'TSI',
    period: 25,
    levels: [-25, 0, 25],
    lines: ['TSI', 'Signal'],
    help: 'Smooths both signed and absolute close changes first over the selected length, then over 13 bars. The ratio runs from −100 to 100. Signal is a seven-bar EMA.',
    calc(t, n) {
      const d = delta(t)
      const value = divide(100 * twice(t, 'signed', d, n, 13), twice(t, 'absolute', abs(d), n, 13))
      return plots(value, t.ema('signal', value, 7))
    },
  },
  {
    id: 'trix',
    name: 'TRIX',
    alias: 'Triple Exponential Oscillator',
    period: 15,
    levels: [0],
    lines: ['TRIX', 'Signal'],
    help: 'One-bar percent change of the triple-smoothed closing price. A positive value means the third EMA is rising. The signal is a nine-bar EMA.',
    calc(t, n) {
      const triple = t.ema('third', twice(t, 'close', t.b().close, n, n), n)
      const value = percent(triple, t.lag('previous', triple, 1))
      return plots(value, t.ema('signal', value, 9))
    },
  },
  {
    id: 'ultimate',
    name: 'Ultimate Oscillator',
    alias: 'UO ULTOSC',
    period: 7,
    max: 125,
    levels: [30, 50, 70],
    help: 'Compares buying pressure above the true low with true range over one, two and four times the period. Short to long weights are 4, 2 and 1. Above 50 favors buyers.',
    calc(t, n) {
      const b = t.b(),
        bp = b.close - min(b.low, t.b(1).close)
      const tr = t.i ? t.tr() : NaN
      const pressure = (k) =>
        divide(t.sum('buy' + k, bp, n * k), t.sum('range' + k, tr, n * k), 0.5)
      return (100 * (4 * pressure(1) + 2 * pressure(2) + pressure(4))) / 7
    },
  },
  {
    id: 'smi',
    name: 'Stochastic Momentum Index',
    alias: 'SMI',
    period: 10,
    levels: [-40, 0, 40],
    lines: ['SMI', 'Signal'],
    help: 'Measures where the close sits relative to the midpoint of the recent high–low range. Both displacement and half-range pass through two three-bar EMAs. Signal is another three-bar EMA.',
    calc(t, n) {
      const b = t.b(),
        top = t.highest('high', b.high, n),
        bottom = t.lowest('low', b.low, n)
      const d = twice(t, 'offset', b.close - (top + bottom) / 2, 3, 3)
      const width = twice(t, 'width', top - bottom, 3, 3)
      const value = divide(200 * d, width)
      return plots(value, t.ema('signal', value, 3))
    },
  },
  {
    id: 'kst',
    name: 'Know Sure Thing',
    alias: 'KST',
    levels: [0],
    lines: ['KST', 'Signal'],
    help: 'Combines 10, 15, 20 and 30-bar percent changes with weights 1 through 4. The first three use 10-bar averages and the last uses 15. Compare with the nine-bar signal average.',
    calc(t) {
      const part = (n, m) => t.sma('roc' + n, roc(t, n), m)
      const value = part(10, 10) + 2 * part(15, 10) + 3 * part(20, 10) + 4 * part(30, 15)
      return plots(value, t.sma('signal', value, 9))
    },
  },
  {
    id: 'stc',
    name: 'Schaff Trend Cycle',
    alias: 'STC',
    period: 10,
    levels: [25, 75],
    help: 'Applies two stochastic passes to the 23 and 50-bar EMA spread. Each pass moves halfway toward the new reading, holding its last rank on flat ranges. Guides mark 25 and 75.',
    calc(t, n) {
      function pass(key, x) {
        const lo = t.lowest(key + 'Low', x, n),
          hi = t.highest(key + 'High', x, n)
        const prior = t.prev(key + 'Rank')
        const rank = t.put(
          key + 'Rank',
          hi === lo ? (finite(prior) ? prior : 50) : (100 * (x - lo)) / (hi - lo),
        )
        const old = t.prev(key + 'Smooth')
        return t.put(key + 'Smooth', finite(old) ? old + 0.5 * (rank - old) : rank)
      }
      return pass('second', pass('first', spread(t, 23, 50)))
    },
  },
  {
    id: 'coppock',
    name: 'Coppock Curve',
    alias: 'Coppock',
    period: 10,
    levels: [0],
    help: 'Linearly weighted average of the sum of 11 and 14-bar percentage changes. A turn upward below zero marks improving long-horizon momentum. The original timing uses monthly bars.',
    calc(t, n) {
      const xs = windowOf(t, 'changes', roc(t, 11) + roc(t, 14), n)
      if (xs.length < n) return NaN
      let sum = 0
      for (let i = 0; i < n; i++) sum += (i + 1) * xs[i]
      return (2 * sum) / (n * (n + 1))
    },
  },
  {
    id: 'elder-ray',
    name: 'Elder-Ray Index',
    alias: 'Bull Power Bear Power',
    period: 13,
    levels: [0],
    lines: ['Bull Power', 'Bear Power'],
    help: 'High and low minus the closing-price EMA, in points. Both lines above zero put the entire bar above the average. Both below zero put it below.',
    calc(t, n) {
      const b = t.b(),
        avg = t.ema('basis', b.close, n)
      return plots(b.high - avg, b.low - avg)
    },
  },
  {
    id: 'connors-rsi',
    name: 'Connors RSI',
    alias: 'CRSI ConnorsRSI',
    period: 100,
    levels: [10, 90],
    help: 'Averages three-bar RSI, two-bar RSI of the signed closing streak and the percent of prior returns strictly below the current one. Period controls the return comparison window.',
    calc(t, n) {
      const run = streak(t)
      const price = strength(t, 'price', delta(t), 3)
      const runs = strength(t, 'streak', run - t.lag('previousStreak', run, 1), 2)
      const x = roc(t, 1),
        xs = windowOf(t, 'returns', x, n + 1)
      if (xs.length <= n) return NaN
      let below = 0
      for (let i = 0; i < n; i++) if (xs[i] < x) below++
      return (price + runs + (100 * below) / n) / 3
    },
  },
  {
    id: 'cutler-rsi',
    name: 'Cutler RSI',
    alias: 'Simple RSI',
    period: 14,
    levels: [30, 50, 70],
    lines: ['Cutler', 'Wilder'],
    help: 'Shows the share of gains in the last full window of absolute price changes alongside Wilder’s recursive RSI. The gap reveals how much older changes still affect Wilder’s reading.',
    calc(t, n) {
      const d = delta(t)
      const simple = share(t.sum('gains', max(0, d), n), t.sum('losses', max(0, -d), n))
      return plots(simple, strength(t, 'wilder', d, n))
    },
  },
  {
    id: 'qqe',
    name: 'Quantitative Qualitative Estimation',
    alias: 'QQE',
    period: 14,
    levels: [30, 50, 70],
    lines: ['Smoothed RSI', 'Trailing Level'],
    help: 'Five-bar EMA of RSI with a trailing line spaced by 4.236 times the twice-smoothed absolute RSI change. Both smoothing lengths are twice the RSI period minus one. Crossings switch the active side.',
    calc(t, n) {
      const x = t.ema('smooth', strength(t, 'rsi', delta(t), n), 5)
      const prev = t.lag('previous', x, 1)
      const d = 4.236 * twice(t, 'width', abs(x - prev), 2 * n - 1, 2 * n - 1)
      const lo = t.prev('lo'),
        hi = t.prev('hi')
      const lower = t.put('lo', prev > lo && x > lo ? max(lo, x - d) : x - d)
      const upper = t.put('hi', prev < hi && x < hi ? min(hi, x + d) : x + d)
      const bull = t.put(
        'bull',
        !finite(lo)
          ? x >= prev
          : prev <= hi && x > hi
            ? true
            : prev >= lo && x < lo
              ? false
              : t.prev('bull'),
      )
      return plots(x, bull ? lower : upper)
    },
  },
  {
    id: 'dpo',
    name: 'Detrended Price Oscillator',
    alias: 'DPO',
    period: 20,
    min: 3,
    levels: [0],
    help: 'Subtracts the current moving average from the close half a period plus one bar ago, rounding down. Values appear when known, with no backdating. Zero crossings help time price cycles.',
    calc(t, n) {
      return t.b(Math.floor(n / 2) + 1).close - t.sma('mean', t.b().close, n)
    },
  },

  // Relative strength and short-term reversals.
  {
    id: 'ultimate-rsi',
    name: 'Ultimate RSI',
    alias: 'Range-Adjusted RSI',
    period: 14,
    levels: [20, 50, 80],
    lines: ['RSI', 'Signal'],
    help: 'A new closing high or low counts as a move across the entire closing range. Other bars use the actual close change. Wilder smoothing turns those moves into a strength score with a 14-bar EMA signal.',
    calc(t, n) {
      const c = t.b().close
      const top = t.highest('high', c, n),
        bottom = t.lowest('low', c, n)
      const previousHigh = t.lag('priorHigh', top, 1),
        previousLow = t.lag('priorLow', bottom, 1)
      const d = !finite(previousHigh + previousLow)
        ? NaN
        : top > previousHigh
          ? top - bottom
          : bottom < previousLow
            ? bottom - top
            : delta(t)
      const x = strength(t, 'range', d, n)
      return plots(x, t.ema('signal', x, 14))
    },
  },
  {
    id: 'dynamic-zone',
    name: 'Dynamic Zone RSI',
    alias: 'DZRSI',
    period: 70,
    min: 10,
    lines: ['RSI', 'Upper', 'Lower'],
    help: 'Compares 14-bar RSI with the 90th and 10th percentiles of its prior readings. The period sets the number of completed RSI values. A move outside the bands is unusual for the recent market.',
    calc(t, n) {
      const x = strength(t, 'rsi', delta(t), 14)
      const sample = windowOf(t, 'history', t.lag('prior', x, 1), n)
      if (sample.length < n) return NaN
      const xs = sample.slice().sort((a, b) => a - b)
      return plots(x, xs[Math.ceil(0.9 * n) - 1], xs[Math.ceil(0.1 * n) - 1])
    },
  },
  {
    id: 'rsi-divergence',
    name: 'RSI Divergence',
    alias: 'Regular and hidden divergence',
    period: 14,
    levels: [0],
    histogram: true,
    help: 'Compares RSI at consecutive price pivots with two bars on each side. Positive means bullish at lows, negative bearish at highs. Magnitude 1 marks regular divergence and 2 hidden. Prints two bars after the pivot. Dual pivots are ignored.',
    calc(t, n) {
      const rsi = strength(t, 'rsi', delta(t), n)
      const x = t.lag('atPivot', rsi, 2)
      const { high, low } = t.b(2)
      const peak = high > max(t.b(4).high, t.b(3).high, t.b(1).high, t.b().high)
      const trough = low < min(t.b(4).low, t.b(3).low, t.b(1).low, t.b().low)
      const ready = t.i >= 4 && finite(x)
      const up = ready && trough && !peak,
        down = ready && peak && !trough
      const a = t.prev('low', null),
        b = t.prev('high', null)
      t.put('low', up ? [low, x] : a)
      t.put('high', down ? [high, x] : b)
      if (!ready) return NaN
      if (up && a) return low < a[0] && x > a[1] ? 1 : low > a[0] && x < a[1] ? 2 : 0
      if (down && b) return high > b[0] && x < b[1] ? -1 : high < b[0] && x > b[1] ? -2 : 0
      return 0
    },
  },
  {
    id: 'rmi',
    name: 'Relative Momentum Index',
    alias: 'RMI',
    period: 20,
    levels: [30, 50, 70],
    help: 'Applies Wilder smoothing to positive and negative five-bar moves. A reading above 50 means the larger moves have favored higher prices.',
    calc(t, n) {
      return strength(t, 'momentum', delta(t, 5), n)
    },
  },
  {
    id: 'dymi',
    name: 'Dynamic Momentum Index',
    alias: 'DYMI',
    period: 14,
    min: 5,
    max: 30,
    levels: [30, 50, 70],
    help: 'Shortens the gain-share window when five-bar volatility rises above its ten-bar average. The selected base length scales inversely with volatility, rounded down and limited to 5–30 bars.',
    calc(t, n) {
      const sigma = t.sd('dispersion', t.b().close, 5)
      const normal = t.sma('normal', sigma, 10)
      if (!finite(normal)) return NaN
      const length = sigma === 0 ? 30 : min(30, max(5, Math.floor((n * normal) / sigma)))
      let up = 0,
        down = 0
      for (let j = 0; j < length; j++) {
        const d = t.b(j).close - t.b(j + 1).close
        up += max(d, 0)
        down += max(-d, 0)
      }
      return share(up, down)
    },
  },
  {
    id: 'imi',
    name: 'Intraday Momentum Index',
    alias: 'IMI',
    period: 14,
    levels: [30, 50, 70],
    help: 'Up candle bodies as a percent of all absolute body movement in the window. Ignores gaps. Readings above 50 favor gains from open to close.',
    calc(t, n) {
      const d = t.b().close - t.b().open
      return share(t.sum('up', max(d, 0), n), t.sum('down', max(-d, 0), n))
    },
  },
  {
    id: 'pinball',
    name: 'Momentum Pinball',
    alias: 'Connors Raschke',
    period: 3,
    levels: [30, 70],
    help: 'Wilder RSI applied to the one-bar percent return. High readings mean returns are becoming more positive, even if the price itself is still falling.',
    calc(t, n) {
      const r = roc(t, 1)
      return strength(t, 'acceleration', r - t.lag('prior', r, 1), n)
    },
  },
  {
    id: 'tdi',
    name: 'Traders Dynamic Index',
    alias: 'TDI',
    period: 13,
    lines: ['Price Line', 'Trade Signal', 'Base Line', 'Upper', 'Lower'],
    help: 'Compares two and seven-bar averages of RSI with its 34-bar baseline. Bands sit 1.6185 standard deviations away. Expansion signals more variation in momentum.',
    calc(t, n) {
      const x = strength(t, 'rsi', delta(t), n)
      const mid = t.sma('mid', x, 34),
        width = 1.6185 * t.sd('width', x, 34)
      return plots(t.sma('fast', x, 2), t.sma('slow', x, 7), mid, mid + width, mid - width)
    },
  },
  {
    id: 'composite-index',
    name: 'Brown Composite Index',
    alias: 'Constance Brown',
    period: 14,
    lines: ['Composite', 'Fast', 'Slow'],
    help: 'Adds the nine-bar change in RSI to a three-bar average of three-bar RSI. Watch turns against its 13 and 33-bar averages. The composite can move outside the RSI scale.',
    calc(t, n) {
      const d = delta(t),
        x = strength(t, 'main', d, n)
      const ci = x - t.lag('earlier', x, 9) + t.sma('smooth', strength(t, 'short', d, 3), 3)
      return plots(ci, t.sma('fast', ci, 13), t.sma('slow', ci, 33))
    },
  },
  {
    id: 'derivative',
    name: 'Derivative Oscillator',
    alias: 'Brown DO',
    period: 14,
    levels: [0],
    histogram: true,
    help: 'Smooths RSI with five and three-bar EMAs, then subtracts a nine-bar average of that result. Positive bars mean smoothed strength is above its recent baseline.',
    calc(t, n) {
      const x = twice(t, 'smooth', strength(t, 'rsi', delta(t), n), 5, 3)
      return x - t.sma('baseline', x, 9)
    },
  },
  {
    id: 'dv2',
    name: 'Varadi DV2',
    alias: 'David Varadi',
    period: 252,
    max: 500,
    levels: [10, 50, 90],
    help: 'Percentile of the two-bar mean close-to-midpoint ratio within the selected window, typically 252 daily bars. Ties receive half credit. Low values flag unusually weak closes.',
    calc(t, n) {
      const b = t.b(),
        mid = midpoint(b)
      const x = t.sma('ratio', mid === 0 ? NaN : b.close / mid, 2)
      const xs = windowOf(t, 'ranks', x, n)
      if (xs.length < n) return NaN
      let rank = 0
      for (const y of xs) rank += y < x ? 1 : y === x ? 0.5 : 0
      return (100 * rank) / n
    },
  },
  {
    id: 'streak',
    name: 'Up/Down Streak',
    alias: 'Consecutive closes',
    levels: [0],
    histogram: true,
    help: 'Counts consecutive higher closes above zero and lower closes below zero. An unchanged close resets the count and a reversal starts a new streak at one.',
    calc(t) {
      const run = streak(t)
      return t.i ? run : NaN
    },
  },
  {
    id: 'rss',
    name: 'Relative Spread Strength',
    alias: 'RSS',
    period: 5,
    levels: [30, 50, 70],
    help: 'Tracks RSI of the spread between the 10 and 40-bar simple moving averages. Period sets the Wilder length. A five-bar average of RSI above 50 indicates a strengthening spread.',
    calc(t, n) {
      const c = t.b().close,
        diff = t.sma('fast', c, 10) - t.sma('slow', c, 40)
      const rsi = strength(t, 'spread', diff - t.lag('previous', diff, 1), n)
      return t.sma('signal', rsi, 5)
    },
  },

  // Pressure within and between bars.
  {
    id: 'rvi',
    name: 'Relative Vigor Index',
    alias: 'RVGI RVI',
    period: 10,
    levels: [0],
    lines: ['Vigor', 'Signal'],
    help: 'Divides smoothed open-to-close movement by smoothed range. Both use four-bar 1–2–2–1 weights before averaging over the period. The signal uses the same four-bar weights.',
    calc(t, n) {
      const { open, close, high, low } = t.b()
      const a = t.sum('bodySum', vigorWeight(t, 'body', close - open), n)
      const b = t.sum('rangeSum', vigorWeight(t, 'range', high - low), n)
      const x = divide(a, b)
      return plots(x, vigorWeight(t, 'signal', x))
    },
  },

  {
    id: 'demarker',
    name: 'DeMarker',
    alias: 'DeM',
    period: 14,
    levels: [0.3, 0.7],
    help: 'Compares extensions above prior highs with extensions below prior lows. Both can contribute on an outside bar. A value of 0.5 indicates equal pressure.',
    calc(t, n) {
      const b = t.b(),
        p = t.b(1)
      const up = t.sum('up', max(b.high - p.high, 0), n),
        down = t.sum('down', max(p.low - b.low, 0), n)
      return divide(up, up + down, 0.5)
    },
  },
  {
    id: 'wad',
    name: 'Williams Accumulation/Distribution',
    alias: 'WAD',
    levels: [0],
    help: 'Price-only running total from zero. Higher closes add distance above the true low, lower closes subtract distance below the true high. Unchanged closes add nothing.',
    calc(t) {
      const { close, high, low } = t.b(),
        prev = t.b(1).close
      const move =
        close > prev ? close - min(low, prev) : close < prev ? close - max(high, prev) : 0
      return t.put('total', t.prev('total', 0) + move)
    },
  },

  {
    id: 'psy',
    name: 'Psychological Line',
    alias: 'PSY',
    period: 12,
    levels: [25, 50, 75],
    help: 'Percentage of bars closing higher than the preceding bar, regardless of move size. Ties count toward the window but add no advance.',
    calc(t, n) {
      const d = delta(t)
      return 100 * t.sma('advance', finite(d) ? Number(d > 0) : NaN, n)
    },
  },
  {
    id: 'rei',
    name: 'Range Expansion Index',
    alias: 'DeMark REI',
    period: 8,
    levels: [-60, 0, 60],
    help: 'Adds two-bar changes in highs and lows when both DeMark overlap tests pass. Divides by all absolute two-bar changes. Readings near ±100 indicate one-sided expansion.',
    calc(t, n) {
      const b = t.b(),
        past = t.b(2)
      const h = b.high - past.high,
        l = b.low - past.low
      const highOK =
        b.high >= min(t.b(5).low, t.b(6).low) || past.high >= min(t.b(7).close, t.b(8).close)
      const lowOK =
        b.low <= max(t.b(5).high, t.b(6).high) || past.low <= max(t.b(7).close, t.b(8).close)
      const signed = t.sum('qualified', t.i < 8 ? NaN : highOK && lowOK ? h + l : 0, n)
      return divide(100 * signed, t.sum('total', abs(h) + abs(l), n))
    },
  },
  {
    id: 'demarker-ii',
    name: 'DeMarker II',
    alias: 'DeM II',
    period: 14,
    levels: [0.3, 0.7],
    help: 'Adds the high’s positive excursion above the prior close to the distance from low to close. Compares this with the opposite selling pressure. A reading above 0.5 favors buyers.',
    calc(t, n) {
      const { high, low, close } = t.b(),
        prev = t.b(1).close
      const up = t.sum('buy', max(high - prev, 0) + (close - low), n)
      const down = t.sum('sell', max(prev - low, 0) + (high - close), n)
      return divide(up, up + down, 0.5)
    },
  },

  {
    id: 'rex',
    name: 'Rex Oscillator',
    alias: 'True Bar Value',
    period: 14,
    levels: [0],
    lines: ['Rex', 'Signal'],
    help: 'Averages true bar value, the signed body plus the lower-side close distance minus the upper-side distance. A 14-bar signal average helps identify changes in pressure.',
    calc(t, n) {
      const { high, low, open, close } = t.b()
      const x = t.sma('value', close - open + (close - low) - (high - close), n)
      return plots(x, t.sma('signal', x, 14))
    },
  },
  {
    id: 'arbr',
    name: 'Popularity and Willingness',
    alias: 'ARBR BRAR',
    period: 26,
    levels: [100],
    lines: ['AR', 'BR'],
    help: 'AR compares summed upside and downside excursions from the open. BR uses positive excursions from the previous close. At 100 both sides balance. A one-sided rise with no downside leaves the ratio blank.',
    calc(t, n) {
      const { high, low, open } = t.b(),
        prev = t.b(1).close
      const ar = divide(100 * t.sum('above', high - open, n), t.sum('below', open - low, n), 100)
      const br = divide(
        100 * t.sum('bull', max(high - prev, 0), n),
        t.sum('bear', max(prev - low, 0), n),
        100,
      )
      return plots(ar, br)
    },
  },
  {
    id: 'cr',
    name: 'CR Energy Index',
    alias: 'CR',
    period: 26,
    levels: [100],
    lines: ['CR', 'Lagged Mean'],
    help: 'Ratio of summed positive high and low excursions around the previous bar midpoint, scaled to 100 at balance. Compare with the ten-bar mean delayed five bars. Blank when only upside exists.',
    calc(t, n) {
      const prev = midpoint(t.b(1))
      const up = t.sum('up', max(t.b().high - prev, 0), n)
      const down = t.sum('down', max(prev - t.b().low, 0), n)
      const x = divide(100 * up, down, 100)
      return plots(x, t.lag('delay', t.sma('average', x, 10), 5))
    },
  },
  {
    id: 'eco',
    name: 'Ergodic Candlestick Oscillator',
    alias: 'Blau ECO',
    period: 32,
    levels: [0],
    lines: ['ECO', 'Signal'],
    help: 'Smooths candle bodies and high–low ranges separately using the chosen EMA length and then five bars. Their ratio in percent measures sustained body direction. Signal is a five-bar EMA.',
    calc(t, n) {
      const { open, high, low, close } = t.b()
      const x = divide(
        100 * twice(t, 'body', close - open, n, 5),
        twice(t, 'range', high - low, n, 5),
      )
      return plots(x, t.ema('signal', x, 5))
    },
  },
  {
    id: 'pzo',
    name: 'Price Zone Oscillator',
    alias: 'PZO',
    period: 14,
    levels: [-40, 0, 40],
    help: 'Divides the EMA of closes signed by the direction of each close change by the ordinary close EMA. An unchanged close contributes zero to the numerator. Values above zero favor advances.',
    calc(t, n) {
      const c = t.b().close
      return divide(100 * t.ema('signed', sign(delta(t)) * c, n), t.ema('price', c, n))
    },
  },

  // Range, rank and distance oscillators.
  {
    id: 'accelerator',
    name: 'Accelerator Oscillator',
    alias: 'AC Bill Williams',
    period: 5,
    levels: [0],
    histogram: true,
    help: 'Subtracts a moving average of the Awesome Oscillator from its current value. The underlying oscillator uses 5 and 34-bar midpoint averages. Positive bars mark above-average momentum.',
    calc(t, n) {
      const x = midpoint(t.b()),
        ao = t.sma('short', x, 5) - t.sma('long', x, 34)
      return ao - t.sma('ao', ao, n)
    },
  },
  {
    id: 'kdj',
    name: 'KDJ',
    alias: 'Random Index',
    period: 9,
    levels: [20, 80],
    lines: ['K', 'D', 'J'],
    help: 'K moves one third toward the latest close location in the price range. D follows K at the same rate. Both start at 50. J equals three times K minus twice D and can overshoot 0–100.',
    calc(t, n) {
      const b = t.b(),
        hi = t.highest('high', b.high, n),
        lo = t.lowest('low', b.low, n)
      const raw = divide(100 * (b.close - lo), hi - lo, 50)
      const k = t.put('k', finite(raw) ? (2 * t.prev('k', 50) + raw) / 3 : 50)
      const d = t.put('d', (2 * t.prev('d', 50) + k) / 3)
      return finite(raw) ? plots(k, d, 3 * k - 2 * d) : NaN
    },
  },
  {
    id: 'dss',
    name: 'Bressert Double Smoothed Stochastic',
    alias: 'DSS',
    period: 13,
    levels: [20, 80],
    lines: ['DSS', 'Signal'],
    help: 'Passes the close’s position in the price range through a two-bar EMA, then measures its position again in the smoothed range. A second two-bar EMA produces DSS. Signal is a three-bar EMA.',
    calc(t, n) {
      const b = t.b(),
        hi = t.highest('high', b.high, n),
        lo = t.lowest('low', b.low, n)
      const first = t.ema('first', divide(100 * (b.close - lo), hi - lo, 50), 2)
      const second = t.ema('second', position(t, 'k', first, n), 2)
      return plots(second, t.ema('signal', second, 3))
    },
  },
  {
    id: 'pgo',
    name: 'Pretty Good Oscillator',
    alias: 'PGO Mark Johnson',
    period: 14,
    levels: [-3, 0, 3],
    help: 'Distance from the simple average close divided by the exponential average of true range. A value of +3 puts price three typical ranges above the average.',
    calc(t, n) {
      const c = t.b().close
      const mean = t.sma('mean', c, n)
      const range = t.ema('range', t.tr(), n)
      return range === 0 && finite(mean) ? 0 : divide(c - mean, range)
    },
  },
  {
    id: 'disparity',
    name: 'Disparity Index',
    alias: 'BIAS Kairi Relative Index',
    period: 14,
    levels: [0],
    help: 'How far the closing price has moved above or below its simple moving average, as a percentage of that average. A negative reading means a discount to the recent mean on positive prices.',
    calc(t, n) {
      const x = t.b().close
      return percent(x, t.sma('base', x, n))
    },
  },
  {
    id: 'rci',
    name: 'Rank Correlation Index',
    alias: 'RCI Spearman',
    period: 9,
    max: 100,
    levels: [-80, 0, 80],
    help: 'Spearman correlation between closing price and time, multiplied by 100. Ties use their average rank. A steady sequence of higher closes scores +100, regardless of spacing.',
    calc(t, n) {
      if (t.i < n - 1) return NaN
      const xs = Array.from({ length: n }, (_, i) => ({ i, price: t.b(n - 1 - i).close }))
      xs.sort((a, b) => a.price - b.price)
      const center = (n - 1) / 2
      let covariance = 0,
        ss = 0
      for (let i = 0; i < n; ) {
        if (!finite(xs[i].price)) return NaN
        let j = i + 1
        while (j < n && xs[j].price === xs[i].price) j++
        const rank = (i + j - 1) / 2 - center
        ss += (j - i) * rank * rank
        while (i < j) covariance += rank * (xs[i++].i - center)
      }
      return divide(100 * covariance, Math.sqrt((ss * n * (n * n - 1)) / 12))
    },
  },
  {
    id: 'rainbow',
    name: 'Rainbow Oscillator',
    alias: 'Widner',
    period: 10,
    levels: [0],
    lines: ['Oscillator', 'Width'],
    help: 'Ten successive two-bar averages form a ribbon. The oscillator measures distance from the ribbon mean, and width measures the span of price and the ribbon. Both are percentages of the recent price range.',
    calc(t, n) {
      const b = t.b(),
        range = t.highest('high', b.high, n) - t.lowest('low', b.low, n)
      let x = b.close,
        top = x,
        low = x,
        total = 0
      for (let k = 1; k <= 10; k++) {
        x = t.sma('layer' + k, x, 2)
        top = max(top, x)
        low = min(low, x)
        total += b.close - x
      }
      return plots(divide(10 * total, range), divide(100 * (top - low), range))
    },
  },
  {
    id: 'lwti',
    name: 'Williams Large Trade Index',
    alias: 'LWTI Larry Williams',
    period: 8,
    levels: [50],
    help: 'Averages the change over one full period and scales it by average true range. A reading above 50 indicates positive momentum. The index can exceed 0–100 and uses price alone.',
    calc(t, n) {
      return 50 + divide(50 * t.sma('movement', delta(t, n), n), t.rma('atr', t.tr(), n))
    },
  },
  {
    id: 'rti',
    name: 'Relative Trend Index',
    alias: 'RTI',
    period: 100,
    min: 10,
    levels: [20, 50, 80],
    lines: ['RTI', 'Signal'],
    help: 'Locates the close between the 10th percentile of lower and 90th percentile of upper observations. Each observation is the close ± one two-bar standard deviation. Extremes can exceed the scale. Signal is a 20-bar EMA.',
    calc(t, n) {
      const x = t.b().close,
        sd = t.sd('dev', x, 2)
      const upper = windowOf(t, 'upper', x + sd, n)
      const lower = windowOf(t, 'lower', x - sd, n)
      let value = NaN
      if (upper.length === n && lower.length === n) {
        const a = lower.slice().sort((a, b) => a - b)[Math.round(n * 0.1) - 1]
        const b = upper.slice().sort((a, b) => a - b)[Math.round(n * 0.9) - 1]
        value = divide(100 * (x - a), b - a, 50)
      }
      return plots(value, t.ema('signal', value, 20))
    },
  },
  {
    id: 'bb-impulse',
    name: 'Bollinger Band Impulse',
    alias: 'BBImpulse',
    period: 20,
    levels: [-0.5, 0, 0.5],
    histogram: true,
    help: 'One-bar change in fractional location between Bollinger bands set two standard deviations from the mean. A gain of 0.5 represents half a band width. Flat windows use the midpoint.',
    calc(t, n) {
      const c = t.b().close,
        mean = t.sma('mean', c, n)
      const width = 4 * t.sd('sd', c, n)
      const loc = width === 0 ? 0 : (c - mean) / width
      return loc - t.lag('prior', loc, 1)
    },
  },

  // Composite and smoothed momentum.
  {
    id: 'pmo',
    name: 'Price Momentum Oscillator',
    alias: 'PMO',
    period: 35,
    min: 3,
    levels: [0],
    lines: ['PMO', 'Signal'],
    help: 'Smooths one-bar percent changes at twice the reciprocal of the period, multiplies by ten, then smooths at 2/20. Compare the result with a ten-bar EMA signal.',
    calc(t, n) {
      // EMA length N−1 gives the PMO smoothing factor 2/N.
      const x = t.ema('second', 10 * t.ema('first', roc(t, 1), n - 1), 19)
      return plots(x, t.ema('signal', x, 10))
    },
  },
  {
    id: 'cmi',
    name: 'Chande Composite Momentum Index',
    alias: 'CMI',
    levels: [-50, 0, 50],
    help: 'Equally blends the 5, 10 and 20-bar Chande momentum scores, then applies a three-bar EMA. Positive scores across multiple horizons push the composite toward +100.',
    calc(t) {
      const d = abs(delta(t))
      const score = (n) => divide(100 * delta(t, n), t.sum('path' + n, d, n))
      return t.ema('smoothed', (score(5) + score(10) + score(20)) / 3, 3)
    },
  },
  {
    id: 'tmo',
    name: 'True Momentum Oscillator',
    alias: 'TMO',
    period: 14,
    levels: [0],
    lines: ['Momentum', 'Signal'],
    help: 'Scores the current close against each open in the window, adding one for a win and subtracting one for a loss. Five and three-bar EMAs smooth the score. Signal is another three-bar EMA.',
    calc(t, n) {
      let score = 0
      for (let j = 0; j < n; j++) score += sign(t.b().close - t.b(j).open)
      const x = twice(t, 'smooth', score, 5, 3)
      return plots(x, t.ema('signal', x, 3))
    },
  },
  {
    id: 'szo',
    name: 'Sentiment Zone Oscillator',
    alias: 'SZO',
    period: 14,
    levels: [-12, 0, 12],
    help: 'Triple exponential moving average of closing direction scaled by 100. Higher closes score +1, lower closes −1 and ties zero. The lag correction allows brief overshoots.',
    calc(t, n) {
      const a = t.ema('first', sign(delta(t)), n)
      const b = t.ema('second', a, n)
      return 100 * (3 * (a - b) + t.ema('third', b, n))
    },
  },

  {
    id: 'ash',
    name: 'Absolute Strength Oscillator',
    alias: 'Absolute Strength Histogram ASH',
    period: 9,
    levels: [0],
    lines: ['Bulls', 'Bears'],
    help: 'The RSI method of absolute strength. Smooths upward and downward close changes separately with the selected EMA then a three-bar EMA. Compare the two magnitudes in price points.',
    calc(t, n) {
      const d = delta(t)
      return plots(twice(t, 'bull', max(d, 0), n, 3), twice(t, 'bear', max(-d, 0), n, 3))
    },
  },
  {
    id: 'slow-rsi',
    name: 'Apirine Slow RSI',
    alias: 'SRSI',
    period: 14,
    levels: [30, 50, 70],
    help: 'Uses the distance of each close from a six-bar EMA as the input to Wilder gain and loss smoothing. Above 50 means positive deviations dominate.',
    calc(t, n) {
      const c = t.b().close
      return strength(t, 'deviation', c - t.ema('basis', c, 6), n)
    },
  },
  {
    id: 'cumulative-rsi',
    name: 'Connors Cumulative RSI',
    alias: 'CumRSI',
    period: 2,
    max: 20,
    help: 'Sums two-bar RSI readings across the selected number of bars. The scale runs from zero to 100 times the period. Low totals indicate weakness sustained over several bars.',
    calc(t, n) {
      return t.sum('total', strength(t, 'short', delta(t), 2), n)
    },
  },
  {
    id: 'macd-v',
    name: 'MACD-V',
    alias: 'Volatility Normalized MACD',
    period: 26,
    min: 13,
    lines: ['MACD-V', 'Signal'],
    levels: [-150, -50, 0, 50, 150],
    help: 'Spread between the 12-bar and slower closing EMAs in hundredths of an average true range. ATR uses the slower period. The nine-bar signal EMA tracks turns in volatility-adjusted momentum.',
    calc(t, n) {
      const value = divide(100 * spread(t, 12, n), t.rma('atr', t.tr(), n))
      return plots(value, t.ema('signal', value, 9))
    },
  },
  {
    id: 'macd-leader',
    name: 'MACD Leader',
    alias: 'Siligardos',
    lines: ['Leader', 'MACD'],
    levels: [0],
    help: 'Adds smoothed deviations from the 12 and 26-bar EMAs to their spread. The leader reacts sooner to changing price speed. Compare its turns with the unadjusted spread.',
    calc(t) {
      const c = t.b().close
      const fast = t.ema('fast', c, 12),
        slow = t.ema('slow', c, 26)
      const adjustment = t.ema('fastError', c - fast, 12) - t.ema('slowError', c - slow, 26)
      return plots(fast - slow + adjustment, fast - slow)
    },
  },
  {
    id: 'twiggs',
    name: 'Twiggs Momentum',
    period: 21,
    levels: [0],
    help: 'Log ratio of the present close to a ten-bar EMA sampled one full period ago, scaled by 100. The historical average reduces jumps caused by a single large move leaving the window. Requires positive prices.',
    calc(t, n) {
      const c = t.b().close,
        base = t.lag('reference', t.ema('mean', c, 10), n)
      return base > 0 && c > 0 ? 100 * Math.log(c / base) : NaN
    },
  },
  {
    id: 'elder-sroc',
    name: 'Elder Smoothed Rate of Change',
    alias: 'S-ROC',
    period: 21,
    levels: [0],
    help: 'Percent change in a 13-bar price EMA over the selected horizon. Smoothing both endpoints dampens isolated price spikes. A move above zero means the smoothed price has risen.',
    calc(t, n) {
      const x = t.ema('base', t.b().close, 13)
      return percent(x, t.lag('previous', x, n))
    },
  },
  {
    id: 'acceleration',
    name: 'Price Acceleration',
    period: 10,
    levels: [0],
    histogram: true,
    help: 'Change in average speed between two consecutive windows, divided by the period. Positive acceleration means price is rising faster or falling more slowly. Units are points per bar squared.',
    calc(t, n) {
      return (delta(t, n) - (t.b(n).close - t.b(2 * n).close)) / (n * n)
    },
  },

  {
    id: 'breakout-pressure',
    name: 'Breakout Pressure',
    period: 20,
    levels: [0],
    histogram: true,
    help: 'Distance closed beyond the previous high–low channel in units of its width, smoothed with a five-bar EMA. Closes inside the prior range add no pressure. A flat prior channel contributes zero.',
    calc(t, n) {
      const c = t.b().close,
        p = t.b(1)
      const top = t.highest('high', p.high, n),
        bottom = t.lowest('low', p.low, n)
      const excess = max(0, c - top) + min(0, c - bottom)
      return t.ema('pressure', top === bottom ? 0 : excess / (top - bottom), 5)
    },
  },
  {
    id: 'information-discreteness',
    name: 'Information Discreteness',
    alias: 'Frog in the Pan',
    period: 126,
    levels: [0],
    help: 'Multiplies the direction of the net price change by the percentage of down bars minus up bars. Negative values point to persistent moves, positive values to a move driven by fewer large jumps.',
    calc(t, n) {
      return -100 * sign(delta(t, n)) * t.sma('direction', sign(delta(t)), n)
    },
  },
  {
    id: 'echo',
    name: 'Momentum Echo',
    alias: 'Novy-Marx Intermediate Momentum',
    lines: ['Intermediate', 'Recent'],
    levels: [0],
    help: 'Compares returns from 252 to 126 bars ago with those from 126 to 21 bars ago. Skips the latest 21 bars. On daily equities this approximates months 12–6 versus 6–1.',
    calc(t) {
      const mid = t.b(126).close
      return plots(percent(mid, t.b(252).close), percent(t.b(21).close, mid))
    },
  },
  {
    id: 'risk-adjusted',
    name: 'Risk-Adjusted Momentum',
    alias: 'Volatility Scaled Momentum',
    period: 126,
    min: 10,
    levels: [0],
    help: 'Net percent change divided by the root sum of squared one-bar percent returns over the same period. Sustained moves score higher in magnitude than choppy paths with the same net return.',
    calc(t, n) {
      const realized = Math.sqrt(t.sum('squares', roc(t, 1) ** 2, n))
      return divide(roc(t, n), realized)
    },
  },
  {
    id: 'high-momentum',
    name: '52-Week High Momentum',
    alias: 'George Hwang',
    period: 252,
    max: 500,
    levels: [100],
    help: 'Closing price as a percentage of the highest close in the selected window. The default 252 trading days approximates a year on daily charts. Values near 100 indicate proximity to a high. Requires positive prices.',
    calc(t, n) {
      const c = t.b().close,
        peak = t.highest('peak', c, n)
      return c > 0 && peak > 0 ? (100 * c) / peak : NaN
    },
  },
  {
    id: 'impulse-macd',
    name: 'Impulse MACD',
    alias: 'IMACD',
    period: 34,
    levels: [0],
    lines: ['Impulse', 'Signal', 'Difference'],
    help: 'Distance of the double EMA of typical price outside Wilder-smoothed highs and lows. Inside the channel the impulse is zero. Signal is a nine-bar mean.',
    calc(t, n) {
      const b = t.b()
      const upper = t.rma('upper', b.high, n),
        lower = t.rma('lower', b.low, n)
      const ema = t.ema('a', typical(b), n)
      const center = 2 * ema - t.ema('b', ema, n)
      const value = max(0, center - upper) + min(0, center - lower)
      const signal = t.sma('signal', value, 9)
      return plots(value, signal, value - signal)
    },
  },
]
