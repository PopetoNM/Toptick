import { market } from './markets.js'

// Decimal text is authoritative. Never round a sub-tick quote or a fractional satoshi.
function fixed(value, places) {
  const match = /^(\d{1,12})(?:\.(\d{1,18}))?$/.exec(value)
  if (match) {
    const fraction = match[2] || ''
    if (!/[1-9]/.test(fraction.slice(places))) {
      const result = Number(match[1] + fraction.slice(0, places).padEnd(places, '0'))
      if (Number.isSafeInteger(result)) return result
    }
  }
  throw Error('Expected a nonnegative number with at most ' + places + ' decimal places.')
}

function time(value) {
  // Binance changed from milliseconds to microseconds in 2025.
  if (/^\d{10}(?:000){0,2}$/.test(value)) return +value.slice(0, 10)
  const match =
    /^(?:(\d{4})[-./]?(\d\d)[-./]?(\d\d)|(\d\d)\.(\d\d)\.(\d{4}))[T ](\d\d):?(\d\d)(?::?00(?:\.0+)?)?(?:Z| ?(?:GMT)?([+-])(\d\d):?(\d\d))?$/i.exec(
      value,
    )
  if (match) {
    const y = +(match[1] || match[6]),
      m = +(match[2] || match[5]),
      d = +(match[3] || match[4])
    const h = +match[7],
      mm = +match[8],
      oh = +(match[10] || 0),
      om = +(match[11] || 0)
    const stamp = Date.UTC(y, m - 1, d, h, mm)
    if (
      m >= 1 &&
      m <= 12 &&
      h < 24 &&
      mm < 60 &&
      oh < 24 &&
      om < 60 &&
      new Date(stamp).getUTCDate() === d
    )
      return stamp / 1000 - (match[9] === '-' ? -1 : 1) * (oh * 3600 + om * 60)
  }
  throw Error('Use minute opens in UTC (YYYY-MM-DD HH:mm), ISO 8601 or Unix time.')
}

function layout(cells, btc) {
  const names = cells.map((x) => x.toLowerCase().replace(/[\s._<>-]/g, ''))
  const find = (...choices) => {
    for (const name of choices) {
      const i = names.indexOf(name)
      if (i !== -1) {
        if (names.lastIndexOf(name) !== i) throw Error('Duplicate column: ' + name)
        return i
      }
    }
    return -1
  }
  if (!names.includes('open')) {
    if (btc) {
      if (cells.length !== 12)
        throw Error(
          'Use raw Binance spot 1m klines or include headers for BTC volume, taker buys and trades.',
        )
      return { t: 0, o: 1, h: 2, l: 3, c: 4, v: 5, closeTime: 6, trades: 8, buy: 9 }
    }
    const split = cells.length === 7 && /^\d{2}:?\d{2}/.test(cells[1])
    if (!split && cells.length !== 6)
      throw Error(
        'Expected time,open,high,low,close,volume or Date,Time,Open,High,Low,Close,Volume.',
      )
    return split
      ? { date: 0, t: 1, o: 2, h: 3, l: 4, c: 5, v: 6 }
      : { t: 0, o: 1, h: 2, l: 3, c: 4, v: 5 }
  }
  const map = {
    header: true,
    t: find('opentime', 'timestamp', 'datetime', 'gmttime', 'utctime', 'time', 'date'),
    o: find('open'),
    h: find('high'),
    l: find('low'),
    c: find('close'),
    v: find('volume', 'basevolume', 'baseassetvolume', 'bidvolume', 'tickvol', 'tickvolume', 'vol'),
    symbol: find('symbol', 'ticker', 'instrument', 'pair'),
  }
  if (names[map.t] === 'time') map.date = find('date')
  if ([map.t, map.o, map.h, map.l, map.c, map.v].includes(-1))
    throw Error('Expected UTC time, open, high, low, close and volume.')
  if (btc) {
    map.closeTime = find('closetime')
    map.buy = find(
      'takerbuybasevolume',
      'takerbuybaseassetvolume',
      'takerbuyvolume',
      'takerbuyvol',
      'takerbuybase',
      'takerbuy',
    )
    map.trades = find('trades', 'numberoftrades', 'tradecount', 'numtrades', 'count')
    if (map.buy < 0 || map.trades < 0)
      throw Error('BTCUSDT needs taker_buy_base_volume and trades for signed flow.')
  }
  return map
}

function reader(symbol) {
  const { precision, kind } = market(symbol)
  const btc = kind === 'crypto'
  let delimiter, columns, width
  return (line) => {
    delimiter ??= line.includes('\t') ? '\t' : line.includes(';') ? ';' : ','
    const fields = line.split(delimiter).map((s) => {
      const value = s.trim()
      if (!value.includes('"')) return value
      if (!/^"[^"]*"$/.test(value)) throw Error('Invalid quoted CSV field.')
      return value.slice(1, -1).trim()
    })
    if (!columns) {
      width = fields.length
      columns = layout(fields, btc)
      if (columns.header) return
    }
    const k = columns
    if (fields.length !== width) throw Error('Column count changed.')
    if (k.symbol >= 0 && fields[k.symbol].toUpperCase().replace(/[/_-]/g, '') !== symbol)
      throw Error('Symbol does not match ' + symbol + '.')
    const stamp = (k.date >= 0 ? fields[k.date] + ' ' : '') + fields[k.t]
    const t = time(stamp)
    if (t <= 0 || t > 2147483647 || t % 60)
      throw Error('Expected a whole minute between 1970 and January 2038.')
    const o = fixed(fields[k.o], precision),
      h = fixed(fields[k.h], precision),
      l = fixed(fields[k.l], precision),
      c = fixed(fields[k.c], precision)
    if (l <= 0 || h > 2147483647 || l > Math.min(o, c) || h < Math.max(o, c))
      throw Error('Invalid OHLC range.')
    if (!btc) {
      const raw = fields[k.v]
      const v = Number(raw)
      if (!/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw) || !(v <= Number.MAX_SAFE_INTEGER))
        throw Error('Invalid FX volume.')
      return [t, o, h, l, c, v]
    }
    if (k.closeTime >= 0) {
      const end = fields[k.closeTime]
      if (!/^\d{10}(?:\d{3}){0,2}$/.test(end) || +end + 1 !== (t + 60) * 10 ** (end.length - 10))
        throw Error('Choose Binance 1m klines with matching close times.')
    }
    const volume = fixed(fields[k.v], 8),
      buy = fixed(fields[k.buy], 8),
      trades = fixed(fields[k.trades], 0)
    if (
      buy > volume ||
      trades > 4294967295 ||
      (trades === 0) !== (volume === 0) ||
      (!volume && h !== l)
    )
      throw Error('BTC volume, taker buys or trade count do not agree.')
    return [t, o, h, l, c, volume, buy, trades]
  }
}

// Blob slices bound memory and give the renderer a chance to paint progress
// while importing multi-year exports. File names and CSV text stay transient.
export async function* csvMinutes(symbol, files, progress) {
  const total = files.reduce((n, f) => n + f.size, 0)
  if (!total) throw Error('Choose a nonempty CSV file.')
  let done = 0
  for (const [i, file] of files.entries()) {
    const parse = reader(symbol)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let carry = '',
      line = 0,
      count = 0
    const size = 256 * 1024
    try {
      for (let offset = 0; offset < file.size; offset += size) {
        const chunk = await file.slice(offset, offset + size).arrayBuffer()
        const more = offset + size < file.size
        const lines = (carry + decoder.decode(chunk, { stream: more })).split('\n')
        carry = more ? lines.pop() : ''
        if (carry.length > 4096) throw Error('CSV line too long.')
        const batch = []
        for (const input of lines) {
          line++
          if (input.length > 4096) throw Error('CSV line too long.')
          const row = input.trim()
          if (!row) continue
          const minute = parse(row)
          if (minute) {
            count++
            batch.push(minute)
          }
        }
        if (batch.length) yield batch
        done += chunk.byteLength
        progress?.(done / total)
      }
      if (!count) throw Error('No minute candles found.')
    } catch (error) {
      throw Error('File ' + (i + 1) + ', line ' + Math.max(1, line) + ' · ' + error.message)
    }
  }
}
