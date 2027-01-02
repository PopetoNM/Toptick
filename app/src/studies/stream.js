// Inputs are the chart's displayed candles. Each calculator sees one provisional
// bar plus a fixed-size history. Only a closed bar advances any state.
const missing = Object.freeze({
  time: NaN,
  open: NaN,
  high: NaN,
  low: NaN,
  close: NaN,
  volume: NaN,
})
const finite = Number.isFinite
const clean = (x) => (finite(x) && Math.abs(x) <= Number.MAX_SAFE_INTEGER ? x : NaN)

class Tape {
  constructor(symbol) {
    this.symbol = symbol
    this.i = 0
    this.bars = new Array(1024)
    this.state = new Map()
    this.series = new Map()
  }
  b(k = 0) {
    if (k === 0) return this.current
    if (!Number.isInteger(k) || k < 0 || k > 1023 || k > this.i) return missing
    return this.bars[(this.i - k) & 1023]
  }
  tr(k = 0) {
    const { high, low } = this.b(k)
    const previous = this.b(k + 1).close
    return finite(previous) ? Math.max(high, previous) - Math.min(low, previous) : high - low
  }
  prev(key, value = NaN) {
    return this.state.has(key) ? this.state.get(key) : value
  }
  put(key, value) {
    if (this.commit) this.next.set(key, value)
    return value
  }
  smooth(key, x, n, wilder) {
    const old = this.series.get(key)
    const count = finite(x) ? (old?.count || 0) + 1 : 0
    const alpha = wilder ? 1 / Math.min(n, count) : 2 / (n + 1)
    const value = !count ? NaN : count === 1 ? x : old.value + (x - old.value) * alpha
    if (this.commit) this.series.set(key, { count, value })
    return wilder && count < n ? NaN : value
  }
  ema(key, x, n) {
    return this.smooth(key, x, n, false)
  }
  rma(key, x, n) {
    return this.smooth(key, x, n, true)
  }
  rolling(key, x, n, mode) {
    let v = this.series.get(key)
    if (!v) {
      v = { buffer: new Float64Array(n), index: 0, count: 0 }
      this.series.set(key, v)
    }
    const { buffer, index, count } = v
    const samples = finite(x) ? Math.min(n, count + 1) : 0
    let value = NaN
    if (mode === 'lag') value = count === n ? buffer[index] : NaN
    else if (samples === n) {
      value = x
      let m2 = 0,
        size = 1
      for (let j = 0; j < n; j++) {
        if (j === index) continue
        const y = buffer[j]
        if (mode === 'high') value = Math.max(value, y)
        else if (mode === 'low') value = Math.min(value, y)
        else if (mode === 'sd') {
          const delta = y - value
          value += delta / ++size
          m2 += delta * (y - value)
        } else value += y
      }
      if (mode === 'sd') value = Math.sqrt(Math.max(0, m2 / n))
      else if (mode === 'sma') value /= n
    }
    if (this.commit) {
      buffer[index] = x
      v.index = (index + 1) % n
      v.count = mode === 'lag' ? Math.min(n, count + 1) : samples
    }
    return value
  }
  lag(key, x, n) {
    return this.rolling(key, x, n, 'lag')
  }
  sum(key, x, n) {
    return this.rolling(key, x, n, 'sum')
  }
  sma(key, x, n) {
    return this.rolling(key, x, n, 'sma')
  }
  sd(key, x, n) {
    return this.rolling(key, x, n, 'sd')
  }
  highest(key, x, n) {
    return this.rolling(key, x, n, 'high')
  }
  lowest(key, x, n) {
    return this.rolling(key, x, n, 'low')
  }
}

export function runner(study, period = study.period, symbol = 'MNQ') {
  const t = new Tape(symbol)
  t.next = new Map()
  const count = study.lines?.length ?? 1
  return (bar, commit = true, peer) => {
    t.current = study.paired ? { ...bar, peer: peer?.time === bar.time ? peer : undefined } : bar
    t.commit = commit
    const result = study.calc(t, period)
    if (commit) {
      t.bars[t.i++ & 1023] = t.current
      for (const [key, value] of t.next) t.state.set(key, value)
      t.next.clear()
    }
    if (count === 1) return [clean(Array.isArray(result) ? result[0] : result)]
    return Array.from({ length: count }, (_, i) => clean(result?.[i]))
  }
}
