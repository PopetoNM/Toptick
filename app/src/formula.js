import {
  calendarStudy,
  volumeCalculator,
  volumeLibrary,
  weightedAverage,
} from './volume-studies.js'

export const sources = {
  open: (b) => b.open,
  high: (b) => b.high,
  low: (b) => b.low,
  close: (b) => b.close,
  volume: (b) => b.volume,
  hl2: (b) => (b.high + b.low) / 2,
  hlc3: (b) => (b.high + b.low + b.close) / 3,
  ohlc4: (b) => (b.open + b.high + b.low + b.close) / 4,
}

// The live bar can change on every tick. Read from closed bars, and advance
// state only once, when a later bar has actually been revealed.
function smooth(n, wilder = false) {
  const alpha = wilder ? 1 / n : 2 / (n + 1)
  let value = NaN,
    count = 0
  return (x, commit) => {
    const next = !count ? x : value + (x - value) * (wilder && count < n ? 1 / (count + 1) : alpha)
    const length = Number.isFinite(x) ? count + 1 : 0
    if (commit) {
      count = length
      value = next
    }
    return wilder && length < n ? NaN : next
  }
}

// Keep the preceding n - 1 samples in a ring. Use centered differences
// for variance so a high futures price doesn't swamp small moves.
function rolling(n, mode) {
  const history = []
  let head = 0,
    sum = 0
  return (x, commit) => {
    if (!Number.isFinite(x)) {
      if (commit) {
        history.length = 0
        head = sum = 0
      }
      return NaN
    }
    let result = NaN
    if (history.length === n - 1) {
      result = (sum + x) / n
      if (mode === 'stdev') {
        let squares = (x - result) ** 2
        for (const v of history) squares += (v - result) ** 2
        result = Math.sqrt(squares / n)
      } else if (mode === 'highest' || mode === 'lowest') {
        const compare = mode === 'highest' ? Math.max : Math.min
        result = x
        for (const v of history) result = compare(result, v)
      }
    }
    if (commit && n > 1) {
      sum += x - (history[head] ?? 0)
      history[head] = x
      head = (head + 1) % (n - 1)
    }
    return result
  }
}

function relativeStrength(n) {
  const up = smooth(n, true),
    down = smooth(n, true)
  let last = NaN
  return (x, commit) => {
    const delta = x - last
    if (commit) last = x
    const gain = up(Math.max(0, delta), commit)
    const loss = down(Math.max(0, -delta), commit)
    return gain + loss === 0 ? 50 : (100 * gain) / (gain + loss)
  }
}

function trueRange(n) {
  const average = smooth(n, true)
  let last
  return (b, commit) => {
    const range = Math.max(b.high, last ?? b.high) - Math.min(b.low, last ?? b.low)
    if (commit) last = b.close
    return average(range, commit)
  }
}

function vwap(read, symbol) {
  const step = calendarStudy({ type: 'vwap' }, symbol, read)
  return (bar, commit) => step(bar, commit)[0]
}

const filters = {
  ema: smooth,
  rma: (n) => smooth(n, true),
  sma: (n) => rolling(n, 'sma'),
  stdev: (n) => rolling(n, 'stdev'),
  highest: (n) => rolling(n, 'highest'),
  lowest: (n) => rolling(n, 'lowest'),
  rsi: relativeStrength,
}
const operators = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => (b ? a / b : NaN),
}
export const maxPeriod = 1000
export const maxFormula = 320

// Parse one plot expression into fixed arithmetic and study functions.
// Nothing in the input can name a JS property, execute code, or index the tape.
export function compileFormula(code, symbol) {
  if (typeof code !== 'string' || code.length > maxFormula)
    throw Error('Use up to ' + maxFormula + ' characters.')
  const tokens = code.match(/\d+(?:\.\d*)?|\.\d+|[a-zA-Z_]\w*(?:\.\w+)?|\S/g) ?? []
  if (tokens.length > 96) throw Error('Simplify the expression to 96 tokens or fewer.')
  if (tokens.includes('[') || tokens.includes(']'))
    throw Error('Bar indexing is unavailable. Use a rolling function such as ta.sma(close, 20).')
  let i = 0
  function take(expected) {
    if (tokens[i++] !== expected) throw Error('Expected “' + expected + '”.')
  }
  function period() {
    const n = Number(tokens[i++])
    if (!Number.isInteger(n) || n < 1 || n > maxPeriod)
      throw Error('Use a whole period from 1 to ' + maxPeriod + '.')
    return n
  }
  function atom() {
    const t = tokens[i++]
    if (!t) throw Error('Expected a number, source or function.')
    if (t === '(') {
      const read = expression()
      take(')')
      return read
    }
    if (t === '-' || t === '+') {
      const read = atom()
      return (b, commit) => (t === '-' ? -1 : 1) * read(b, commit)
    }
    const literal = Number(t)
    if (Number.isFinite(literal)) return () => literal
    if (Object.hasOwn(sources, t)) return sources[t]
    if (t === 'ta.atr') {
      take('(')
      const run = trueRange(period())
      take(')')
      return run
    }
    const name = t.startsWith('ta.') ? t.slice(3) : ''
    if (!Object.hasOwn(filters, name) && !['ta.vwap', 'ta.vwma', 'math.abs'].includes(t))
      throw Error('Unsupported input “' + t + '”. See the formula guide.')
    take('(')
    const read = expression()
    if (t === 'ta.vwap' || t === 'math.abs') {
      take(')')
      return t === 'ta.vwap' ? vwap(read, symbol) : (b, commit) => Math.abs(read(b, commit))
    }
    take(',')
    const length = period()
    take(')')
    if (t === 'ta.vwma') {
      const step = weightedAverage({ period: length }, read)
      return (bar, commit) => step(bar, commit)[0]
    }
    const filter = filters[name](length)
    return (b, commit) => filter(read(b, commit), commit)
  }
  function expression(min = 1) {
    let read = atom()
    while (Object.hasOwn(operators, tokens[i])) {
      const op = tokens[i]
      const precedence = op === '*' || op === '/' ? 2 : 1
      if (precedence < min) break
      i++
      const left = read,
        right = expression(precedence + 1)
      read = (b, commit) => {
        const result = operators[op](left(b, commit), right(b, commit))
        return Number.isFinite(result) ? result : NaN
      }
    }
    return read
  }
  take('plot')
  take('(')
  const read = expression()
  take(')')
  if (i !== tokens.length) throw Error('Use one plot(...) expression only.')
  return (b, commit = true) => read(b, commit)
}

// One calculator per study instance, in the same order as its chart series.
export function calculator(spec, symbol) {
  const volumeStudy = Object.hasOwn(volumeLibrary, spec.type)
  if (volumeStudy) spec = { ...volumeLibrary[spec.type].settings, ...spec }
  const { type, source, period, deviations, fast, slow, signal, formula } = spec
  const read = sources[source]
  if (type === 'supertrend') {
    const atr = trueRange(period)
    let upper,
      lower,
      last,
      bullish = false
    return (bar, commit = true) => {
      const distance = atr(bar, commit) * spec.factor
      if (!Number.isFinite(distance)) return [NaN, NaN]
      const middle = sources.hl2(bar)
      const high =
        upper == null || last > upper ? middle + distance : Math.min(upper, middle + distance)
      const low =
        lower == null || last < lower ? middle - distance : Math.max(lower, middle - distance)
      const up = upper != null && (bullish ? bar.close >= low : bar.close > high)
      if (commit) {
        upper = high
        lower = low
        last = bar.close
        bullish = up
      }
      return up ? [low, NaN] : [NaN, high]
    }
  }
  if (type === 'stochrsi') {
    const rsi = relativeStrength(period)
    const minimum = rolling(spec.stochastic, 'lowest')
    const maximum = rolling(spec.stochastic, 'highest')
    const smoothK = rolling(spec.smoothK, 'sma')
    const smoothD = rolling(spec.smoothD, 'sma')
    return (bar, commit = true) => {
      const value = rsi(read(bar), commit)
      const low = minimum(value, commit)
      const range = maximum(value, commit) - low
      const k = smoothK(range === 0 ? 50 : (100 * (value - low)) / range, commit)
      return [k, smoothD(k, commit)]
    }
  }
  if (type === 'macd' || type === 'pvo') {
    const a = smooth(fast),
      b = smooth(slow),
      trigger = smooth(signal)
    return (bar, commit = true) => {
      const x = type === 'pvo' ? bar.volume : read(bar)
      const short = a(x, commit)
      const long = b(x, commit)
      let line = short - long
      if (type === 'pvo') line = long > 0 ? (line * 100) / long : NaN
      const avg = trigger(line, commit)
      return [line - avg, line, avg]
    }
  }
  if (type === 'efi') {
    let last
    const ema = smooth(period)
    return (bar, commit = true) => {
      const value = (bar.close - last) * bar.volume
      if (commit) last = bar.close
      return [ema(value, commit)]
    }
  }
  if (volumeStudy) return volumeCalculator(spec, symbol, read)
  if (type === 'bb' || type === 'donchian') {
    const channel = type === 'donchian'
    const a = rolling(period, channel ? 'highest' : 'sma')
    const b = rolling(period, channel ? 'lowest' : 'stdev')
    return (bar, commit) => {
      const x = a(channel ? bar.high : read(bar), commit)
      const y = b(channel ? bar.low : read(bar), commit)
      return channel ? [(x + y) / 2, x, y] : [x, x + deviations * y, x - deviations * y]
    }
  }
  let step
  if (type === 'custom') step = compileFormula(formula, symbol)
  else if (type === 'atr') step = trueRange(period)
  else {
    const filter = filters[type](period)
    step = (bar, commit) => filter(read(bar), commit)
  }
  return (bar, commit) => [step(bar, commit)]
}
