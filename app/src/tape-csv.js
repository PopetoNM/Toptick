// Keep whole seconds and nanos separate. A floating-point epoch rounds late
// trades (e.g. 59.999999999) into the next replay bar.
export const tradeWidth = 5 // ET second, nanoseconds, quarter ticks, size, aggressor
// A full NQ session can contain millions of trades. Bound the text, the
// typed array, and the per-line split separately, including on restore.
const maxTrades = 3_000_000
const maxLine = 16 * 1024
export function checkTapeSize(bytes) {
  if (bytes > 128 * 1024 * 1024)
    throw Error('Choose a trade CSV up to 128 MiB. Split larger exports by session.')
}

function countTrades(text) {
  let records = 0
  for (let from = 0; from < text.length; ) {
    const next = text.indexOf('\n', from)
    const end = next < 0 ? text.length : next
    if (end - from > maxLine) throw Error('CSV line exceeds 16,384 characters.')
    if (end > from && text.slice(from, end).trim() && ++records > maxTrades + 1)
      throw Error('Choose a CSV with up to 3,000,000 trades. Split larger exports by session.')
    from = end + 1
  }
  return Math.max(0, records - 1)
}

const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  hourCycle: 'h23',
})

function timestampReader(zone) {
  // The modern New York offset is constant within each UTC hour.
  const offsets = new Map()
  function toET(utc) {
    const hour = Math.floor(utc / 3600)
    if (!offsets.has(hour)) {
      const local = Number(eastern.format(hour * 3600000))
      offsets.set(hour, (((local - (hour % 24) + 36) % 24) - 12) * 3600)
    }
    return utc + offsets.get(hour)
  }
  let previous, wall
  return (value) => {
    // Unix epochs and explicit offsets always identify an instant.
    const epoch = /^(\d{10})(?:\.(\d{1,9})|((?:\d{3}){1,3}))?$/.exec(value)
    if (epoch) return [toET(Number(epoch[1])), Number((epoch[2] || epoch[3] || '').padEnd(9, '0'))]
    const iso = /^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:?\d\d)?$/i.exec(
      value,
    )
    if (!iso) throw Error('Use YYYY-MM-DD HH:mm:ss, ISO 8601 or a Unix timestamp.')
    const [, base, fraction = '', suffix] = iso
    const key = base + (suffix || '')
    if (previous !== key) {
      const normalized = base.replace(' ', 'T').toUpperCase()
      const ms = Date.parse(normalized + 'Z')
      if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== normalized)
        throw Error('Invalid calendar date or clock time.')
      wall = ms / 1000
      if (suffix || zone === 'UTC') {
        if (suffix && suffix.length > 1) {
          const hours = Number(suffix.slice(1, 3)),
            minutes = Number(suffix.slice(-2))
          if (hours > 23 || minutes > 59) throw Error('Invalid UTC offset.')
          wall -= (hours * 3600 + minutes * 60) * (suffix[0] === '+' ? 1 : -1)
        }
        wall = toET(wall)
      } else {
        const est = toET(wall + 18000) === wall
        const edt = toET(wall + 14400) === wall
        if (est === edt) throw Error('Ambiguous or missing ET hour. Include a UTC offset.')
      }
      previous = key
    }
    return [wall, Number(fraction.padEnd(9, '0'))]
  }
}

function fields(line, delimiter) {
  if (!line.includes('"')) return line.split(delimiter).map((value) => value.trim())
  const cells = []
  let i = 0
  while (i <= line.length) {
    let value = ''
    if (line[i] === '"') {
      i++
      while (true) {
        const end = line.indexOf('"', i)
        if (end < 0) throw Error('Unclosed quote.')
        value += line.slice(i, end)
        i = end + 1
        if (line[i] !== '"') break
        value += '"'
        i++
      }
      if (i < line.length && line[i] !== delimiter) throw Error('Unexpected text after quote.')
    } else {
      const end = line.indexOf(delimiter, i)
      value = line.slice(i, end < 0 ? undefined : end)
      if (value.includes('"')) throw Error('Misplaced quote.')
      i += value.length
    }
    cells.push(value.trim())
    i++
  }
  return cells
}

function columns(header) {
  const names = header.map((name) => name.toLowerCase().replace(/[_\s-]/g, ''))
  const find = (...aliases) => {
    for (const alias of aliases) {
      const index = names.indexOf(alias)
      if (index >= 0) {
        if (index !== names.lastIndexOf(alias)) throw Error('Duplicate column ' + alias + '.')
        return index
      }
    }
    return -1
  }
  const keys = {
    timestamp: find('tsevent', 'timestamp', 'datetime', 'time'),
    date: find('date'),
    price: find('price', 'tradeprice', 'last'),
    size: find('quantity', 'qty', 'size', 'volume', 'tradesize'),
    side: find('aggressorside', 'aggressor', 'side'),
    symbols: ['rawsymbol', 'contract', 'symbol', 'ticker', 'instrument']
      .map((key) => find(key))
      .filter((index) => index >= 0),
    id: find('instrumentid'),
    action: find('action'),
  }
  for (const key of ['timestamp', 'price', 'size', 'side'])
    if (keys[key] < 0)
      throw Error('Missing ' + key + ' column. Expected timestamp, price, quantity, side.')
  if (names[keys.timestamp] !== 'time') keys.date = -1
  return keys
}

function priceTicks(value, databento) {
  // Validate the literal before converting it, including all sub-cent digits.
  if (databento && /^[1-9]\d{9,14}$/.test(value) && Number(value) % 250000000 === 0)
    return Number(value) / 250000000
  if (!/^\d{1,6}(?:\.(?:25|5|75|0)0*)?$/.test(value) || Number(value) <= 0)
    throw Error('Price must be a positive multiple of 0.25.')
  return Number(value) * 4
}

function direction(value, databento) {
  const side = value.toUpperCase()
  if (databento) {
    if (side === 'B') return 1
    if (side === 'A') return -1
    if (side === 'N') return 0
    throw Error('Databento expects B (buy), A (sell) or N (unknown).')
  }
  if (['B', 'BUY', 'ASK', 'AT ASK'].includes(side)) return 1
  if (['S', 'SELL', 'BID', 'AT BID'].includes(side)) return -1
  throw Error('Use BUY/SELL or B/S. For B/A choose Databento.')
}

// Keep duplicate prints and original input order at identical timestamps.
function chronological(data) {
  const indices = Uint32Array.from({ length: data.length / tradeWidth }, (_, i) => i * tradeWidth)
  indices.sort((a, b) => data[a] - data[b] || data[a + 1] - data[b + 1])
  const sorted = new Float64Array(data.length)
  let to = 0
  for (const from of indices) for (let j = 0; j < tradeWidth; j++) sorted[to++] = data[from + j]
  return sorted
}

export async function parseTapeCSV(
  text,
  { symbol, sides = 'standard', zone = sides === 'databento' ? 'UTC' : 'ET' },
) {
  if (!['NQ', 'MNQ'].includes(symbol)) throw Error('Select NQ or MNQ.')
  if (!['ET', 'UTC'].includes(zone) || !['standard', 'databento'].includes(sides))
    throw Error('Select a time zone and aggressor convention.')
  if (typeof text !== 'string' || !text.length) throw Error('Empty CSV.')
  const databento = sides === 'databento'
  const parseTime = timestampReader(zone)
  const contracts = []
  checkTapeSize(text.length)
  const buffer = new Float64Array(countTrades(text) * tradeWidth)
  let from = 0,
    n = 0,
    sorted = true,
    contract,
    instrument,
    keys,
    delimiter,
    width,
    total = 0
  for (let line = 1; from < text.length; line++) {
    if (line % 16384 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    const next = text.indexOf('\n', from)
    const raw = text.slice(from, next < 0 ? undefined : next).trim()
    from = next < 0 ? text.length : next + 1
    if (!raw) continue
    try {
      if (!keys) {
        delimiter = raw.includes('\t') ? '\t' : raw.includes(';') ? ';' : ','
        const header = fields(raw, delimiter)
        keys = columns(header)
        if (
          !databento &&
          keys.action >= 0 &&
          header.some((key) => /^ts_event$/i.test(key)) &&
          header.some((key) => /^(?:rtype|ts_recv)$/i.test(key))
        )
          throw Error('For a Databento trades export, select Databento B / A.')
        width = header.length
        continue
      }
      const row = fields(raw, delimiter)
      if (row.length !== width) throw Error('Wrong column count.')
      if (keys.action >= 0 && !/^(?:T|TRADE)$/i.test(row[keys.action]))
        throw Error('Only trades are supported. Export the trades schema.')
      for (const index of keys.symbols) {
        const name = row[index].toUpperCase().replace(/^\//, '')
        const root = /^(MNQ|NQ)(?:[HMUZ](?:\d{1,2}|20\d\d)|\.[CVN]\.0|1!)?$/.exec(name)?.[1]
        if (root !== symbol)
          throw Error('Expected only ' + symbol + ' contracts. Check the symbol.')
        if (contracts[index] && contracts[index] !== name)
          throw Error('Export one contract at a time.')
        contracts[index] = name
        if (/Q[HMUZ]/.test(name)) {
          if (contract && /Q[HMUZ]/.test(contract) && contract !== name)
            throw Error('Conflicting contract symbols.')
          contract = name
        } else contract ??= name
      }
      if (keys.id >= 0) {
        const id = row[keys.id]
        if (!id || (instrument && instrument !== id))
          throw Error('Expected a single instrument ID.')
        instrument = id
      }
      const [time, nanos] = parseTime(
        (keys.date >= 0 ? row[keys.date] + ' ' : '') + row[keys.timestamp],
      )
      const size = Number(row[keys.size])
      if (!/^\d+(?:\.0+)?$/.test(row[keys.size]) || !Number.isSafeInteger(size) || size <= 0)
        throw Error('Quantity must be a positive whole number.')
      total += size
      if (!Number.isSafeInteger(total)) throw Error('Total volume exceeds integer precision.')
      if (
        n &&
        (time < buffer[n - tradeWidth] ||
          (time === buffer[n - tradeWidth] && nanos < buffer[n - tradeWidth + 1]))
      )
        sorted = false
      buffer[n++] = time
      buffer[n++] = nanos
      buffer[n++] = priceTicks(row[keys.price], databento)
      buffer[n++] = size
      buffer[n++] = direction(row[keys.side], databento)
    } catch (error) {
      throw Error('CSV line ' + line + ' · ' + error.message)
    }
  }
  if (!n) throw Error('No trade rows. Export timestamp, price, quantity and side.')
  const rows = buffer.subarray(0, n)
  return { symbol, contract, instrument, data: sorted ? rows : chronological(rows) }
}
