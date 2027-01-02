const { timestamp, check } = require('./lse-client.cjs')
const { eastern } = require('./weekly.cjs')

const day = 86400
const maxInt = 2147483647
const tickLimit = 6_000_000

// New York switches at 02:00 local. The offset at 00:00 UTC is still
// correct at local midnight. Resolve both ends independently on DST days.
function midnight(d) {
  const t = d * day
  return t + (t - eastern(t))
}

// Parse exact cents and whole contracts. Extra decimal places must be zero.
function number(text, scale, allowZero = false) {
  let value = 0,
    dot = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '.' && !dot && i > 0) {
      dot = true
      continue
    }
    const digit = text.charCodeAt(i) - 48
    check(digit >= 0 && digit <= 9)
    if (dot && !scale) {
      check(digit === 0, 'unsupported')
    } else {
      if (dot) scale--
      value = value * 10 + digit
      check(value <= maxInt)
    }
  }
  while (scale-- > 0) value *= 10
  check(text.length && (allowZero || value > 0) && value <= maxInt)
  return value
}

function add(bars, time, price, size) {
  const n = bars.length
  if (!n || bars[n - 6] !== time) {
    bars.push(time, price, price, price, price, size)
    return
  }
  check(bars[n - 1] <= maxInt - size)
  bars[n - 4] = Math.max(price, bars[n - 4])
  bars[n - 3] = Math.min(price, bars[n - 3])
  bars[n - 2] = price
  bars[n - 1] += size
}

class TickPage {
  parts = []
  count = 0
  bars = []
  minutes = []
  lastNanos = 0

  append({ csv, rows }, from, to) {
    check(Buffer.isBuffer(csv) && Number.isSafeInteger(rows))
    if (rows === 0 && !csv.length) return
    check(rows > 0 && rows <= tickLimit - this.count, 'unsupported')

    // Scan scalar fields in-place. Avoid a CSV-sized string or arrays of
    // millions of split lines. Latin-1 keeps non-ASCII bytes distinguishable.
    let cursor = csv[0] === 239 && csv[1] === 187 && csv[2] === 191 ? 3 : 0
    function field(last = false) {
      let start = cursor
      while (cursor < csv.length && csv[cursor] !== 44 && csv[cursor] !== 10) cursor++
      let end = cursor
      check(end > start && last === (end === csv.length || csv[end] === 10))
      if (end < csv.length) cursor++
      if (last && csv[end - 1] === 13) end--
      if (csv[start] === 34 && csv[end - 1] === 34) {
        start++
        end--
      }
      return csv.toString('latin1', start, end)
    }
    check(field() === 'time' && field() === 'price' && field() === 'size' && field(true) === 'kind')

    // Windows x64 and arm64 are little-endian, like Studio's Int32 pages.
    const tape = new Int32Array(rows * 4)
    let prefix = '',
      time = 0
    for (let i = 0; i < tape.length; i += 4) {
      const stamp = field()
      check(stamp.length >= 19 && stamp.length <= 30)
      if (!prefix || !stamp.startsWith(prefix)) {
        prefix = stamp.slice(0, 19)
        const { seconds } = timestamp(prefix)
        check(seconds >= from && seconds < to)
        time = eastern(seconds)
        check(time > 0 && time <= maxInt)
      }
      const suffix = /^(?:\.(\d{1,9}))?Z?$/.exec(stamp.slice(19))
      check(suffix)
      const nanos = Number((suffix[1] ?? '').padEnd(9, '0'))
      const price = number(field(), 2)
      const size = number(field(), 0)
      check(price % 25 === 0 && field(true) === 'trade', 'unsupported')
      const previous = this.bars.at(-6)
      check(previous == null || time > previous || (time === previous && nanos >= this.lastNanos))
      // Equal prints are distinct trades, including across export slices.
      tape[i] = time
      tape[i + 1] = this.lastNanos = nanos
      tape[i + 2] = price
      tape[i + 3] = size
      add(this.bars, time, price, size)
      add(this.minutes, time - (time % 60), price, size)
    }
    check(cursor === csv.length)
    this.parts.push(Buffer.from(tape.buffer))
    this.count += rows
  }

  finish(d) {
    const first = this.bars[0],
      last = this.bars.at(-6)
    check(Math.floor(first / day) === d && Math.floor(last / day) === d)
    return {
      first,
      last,
      tape: this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts),
      bars: Buffer.from(new Int32Array(this.bars).buffer),
      minutes: Buffer.from(new Int32Array(this.minutes).buffer),
    }
  }
}

module.exports = { TickPage, tickLimit, midnight, number }
