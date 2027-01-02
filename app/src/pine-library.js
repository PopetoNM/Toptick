// Original Pine v6 implementations of standard technical studies. Each row
// exposes the exact script executed locally, including its editable defaults.
function study(slug, name, overlay, body, keywords = '') {
  return {
    slug,
    name,
    overlay,
    keywords,
    source: `//@version=6
indicator("${name}", overlay=${overlay})

${body.trim()}`,
  }
}

export const pineLibrary = [
  study(
    'ao',
    'Awesome Oscillator',
    false,
    `
fast = input.int(5, "Fast length", minval=1)
slow = input.int(34, "Slow length", minval=2)
ao = ta.sma(hl2, fast) - ta.sma(hl2, slow)
plot(ao, "AO", style=plot.style_histogram, color=ao > ao[1] ? #26A69A : #EF5350, linewidth=2)`,
  ),
  study(
    'stoch',
    'Stochastic',
    false,
    `
length = input.int(14, "K length", minval=1)
smoothK = input.int(1, "K smoothing", minval=1)
smoothD = input.int(3, "D smoothing", minval=1)
k = ta.sma(ta.stoch(close, high, low, length), smoothK)
d = ta.sma(k, smoothD)
plot(k, "%K", color=#448AFF)
plot(d, "%D", color=#FF9800)
hline(80, "Upper")
hline(20, "Lower")`,
    'k d oscillator',
  ),
  study(
    'wma',
    'Weighted Moving Average',
    true,
    `
length = input.int(9, "Length", minval=1)
src = input.source(close, "Source")
plot(ta.wma(src, length), "WMA", color=#448AFF, linewidth=2)`,
  ),
  study(
    'hma',
    'Hull Moving Average',
    true,
    `
length = input.int(9, "Length", minval=2)
src = input.source(close, "Source")
plot(ta.hma(src, length), "HMA", color=#26A69A, linewidth=2)`,
  ),
  study(
    'dema',
    'Double Exponential Moving Average',
    true,
    `
length = input.int(9, "Length", minval=1)
src = input.source(close, "Source")
first = ta.ema(src, length)
second = ta.ema(first, length)
plot(2 * first - second, "DEMA", color=#26A69A, linewidth=2)`,
  ),
  study(
    'tema',
    'Triple Exponential Moving Average',
    true,
    `
length = input.int(9, "Length", minval=1)
src = input.source(close, "Source")
first = ta.ema(src, length)
second = ta.ema(first, length)
third = ta.ema(second, length)
plot(3 * (first - second) + third, "TEMA", color=#AA80FF, linewidth=2)`,
  ),
  study(
    'chop',
    'Choppiness Index',
    false,
    `
length = input.int(14, "Length", minval=2)
span = ta.highest(high, length) - ta.lowest(low, length)
total = math.sum(ta.tr(true), length)
chop = span > 0 ? 100 * math.log10(total / span) / math.log10(length) : na
plot(chop, "CHOP", color=#448AFF)
hline(61.8, "Upper")
hline(38.2, "Lower")`,
  ),
  study(
    'cci',
    'Commodity Channel Index',
    false,
    `
length = input.int(20, "Length", minval=1)
src = input.source(hlc3, "Source")
plot(ta.cci(src, length), "CCI", color=#448AFF)
hline(100, "Upper")
hline(-100, "Lower")`,
  ),
  study(
    'mom',
    'Momentum',
    false,
    `
length = input.int(10, "Length", minval=1)
src = input.source(close, "Source")
plot(ta.mom(src, length), "Momentum", color=#448AFF)
hline(0, "Zero")`,
  ),
  study(
    'roc',
    'Rate of Change',
    false,
    `
length = input.int(9, "Length", minval=1)
src = input.source(close, "Source")
plot(ta.roc(src, length), "ROC", color=#448AFF)
hline(0, "Zero")`,
  ),
  study(
    'wpr',
    'Williams %R',
    false,
    `
length = input.int(14, "Length", minval=1)
top = ta.highest(high, length)
bottom = ta.lowest(low, length)
wr = top > bottom ? -100 * (top - close) / (top - bottom) : na
plot(wr, "%R", color=#AA80FF)
hline(-20, "Upper")
hline(-80, "Lower")`,
    'williams r',
  ),
  study(
    'kc',
    'Keltner Channels',
    true,
    `
length = input.int(20, "Length", minval=1)
atrLength = input.int(10, "ATR length", minval=1)
mult = input.float(2.0, "Multiplier", minval=0.1)
src = input.source(close, "Source")
basis = ta.ema(src, length)
width = mult * ta.atr(atrLength)
plot(basis, "Basis", color=#FF9800)
plot(basis + width, "Upper", color=#448AFF)
plot(basis - width, "Lower", color=#448AFF)`,
    'atr envelope',
  ),
  study(
    'bbp',
    'Bollinger Bands %B',
    false,
    `
length = input.int(20, "Length", minval=2)
mult = input.float(2.0, "Multiplier", minval=0.1)
src = input.source(close, "Source")
basis = ta.sma(src, length)
dev = mult * ta.stdev(src, length)
plot(dev > 0 ? (src - basis + dev) / (2 * dev) : na, "%B", color=#448AFF)
hline(1, "Upper")
hline(0, "Lower")`,
    'percent b',
  ),
  study(
    'bbw',
    'Bollinger Bands Width',
    false,
    `
length = input.int(20, "Length", minval=2)
mult = input.float(2.0, "Multiplier", minval=0.1)
src = input.source(close, "Source")
basis = ta.sma(src, length)
dev = mult * ta.stdev(src, length)
plot(basis != 0 ? 200 * dev / basis : na, "BBW", color=#448AFF)`,
    'bandwidth',
  ),
  study(
    'stdev',
    'Standard Deviation',
    false,
    `
length = input.int(20, "Length", minval=2)
src = input.source(close, "Source")
plot(ta.stdev(src, length), "StdDev", color=#448AFF)`,
    'volatility stddev',
  ),
  study(
    'cmo',
    'Chande Momentum Oscillator',
    false,
    `
length = input.int(9, "Length", minval=1)
src = input.source(close, "Source")
delta = ta.change(src)
up = math.sum(math.max(delta, 0), length)
down = math.sum(math.max(-delta, 0), length)
plot(up + down > 0 ? 100 * (up - down) / (up + down) : na, "CMO", color=#448AFF)
hline(0, "Zero")`,
  ),
]
