const { createHash } = require('node:crypto')

const maxJSON = 512 * 1024
const maxCSV = 256 * 1024 * 1024
const day = 86400
const week = 7 * day
const iso = (t) => new Date(t * 1000).toISOString().replace('.000Z', 'Z')

// Only these local error codes and a numeric retry delay leave the client.
class LSEError extends Error {
  constructor(code, seconds) {
    super(code)
    this.code = code
    if (seconds !== undefined) this.seconds = seconds
  }
}

function check(ok, code = 'invalid') {
  if (!ok) throw new LSEError(code)
}

// Parse only whole UTC seconds with Date. Round-trip to catch normalized
// invalid dates (e.g. Feb 30 or 24:00), retaining nanoseconds separately.
function timestamp(text) {
  check(typeof text === 'string')
  const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z?)?$/.exec(text)
  check(m && !text.startsWith('0000'))
  const stamp = m[1] + 'T' + (m[2] ?? '00:00:00') + 'Z'
  const seconds = Date.parse(stamp) / 1000
  check(Number.isInteger(seconds) && iso(seconds) === stamp)
  return { seconds, nanoseconds: Number((m[3] ?? '').padEnd(9, '0')) }
}

function json(body) {
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    check(data && typeof data === 'object' && !Array.isArray(data))
    return data
  } catch {
    throw new LSEError('invalid')
  }
}

function retryDelay(header, body) {
  if (header && /^\d+$/.test(header) && Number(header) > 0) return Math.min(Number(header), week)
  let refusal
  try {
    refusal = json(body)
  } catch {
    return 60
  }
  const { code, retry_after: retry } = refusal
  if (Number.isSafeInteger(retry) && retry > 0) return Math.min(retry, week)
  const now = Math.floor(Date.now() / 1000)
  if (code === 'rows-exhausted') return day - (now % day)
  if (code === 'allowance-exhausted') return week - ((now - 4 * day) % week) // Monday UTC
  return 60
}

function estimate(status, body) {
  const {
    rows,
    estimated_bytes: bytes,
    ceiling_bytes: ceiling,
    code,
    error,
    message,
    download,
  } = json(body)
  check([rows, bytes, ceiling].every((n) => n == null || Number.isSafeInteger(n)))
  check([code, error, message].every((s) => s == null || typeof s === 'string'))
  if (download != null) throw new LSEError(download.status === 403 ? 'access' : 'invalid')
  check(error == null)
  const empty = message?.startsWith('No stored data for this selection')
  if (status === 404) {
    check(
      !rows &&
        !bytes &&
        !ceiling &&
        (code === 'date-not-trading' || (code === 'data-unavailable' && empty)),
      'unavailable',
    )
    return 0
  }
  check(code == null && rows != null && rows >= 0)
  if (rows === 0) {
    check(bytes === 0 && ceiling === 0 && empty)
    return 0
  }
  check(!empty && (bytes ?? 1) > 0 && (ceiling ?? 1) > 0)
  check(rows <= 2_500_000 && (bytes ?? 0) <= maxCSV, 'tooWide')
  return rows
}

// Include the header, allow a missing final newline and reject blank records.
function verifyRows(csv, rows) {
  let lines = 0
  for (let start = 0; start < csv.length; lines++) {
    const newline = csv.indexOf(10, start)
    const end = newline === -1 ? csv.length : newline
    check(end > start && (end > start + 1 || csv[start] !== 13))
    start = end + 1
  }
  check(lines === rows + 1)
}

function client(key) {
  async function get(endpoint, range = {}) {
    check(typeof key === 'string' && /^[!-~]+$/.test(key), 'key')
    const url = new URL('https://download.londonstrategicedge.com/v3/' + endpoint)
    if (endpoint !== 'usage') url.search = new URLSearchParams({
      market: 'futures',
      symbol: 'NASDAQ100',
      timeframe: 'tick',
      data: 'candles',
      format: 'csv',
      adjusted: '0',
      ...range,
    })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 45_000)
    try {
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]),
        headers: {
          'X-API-Key': key,
          'Accept-Encoding': 'identity',
          Accept: 'application/json, text/csv',
        },
      })
      timer.refresh()
      const { status, headers } = response
      check(!response.redirected && (!response.url || response.url === url.href))
      const csv = endpoint === 'export' && status === 200
      const limit = !csv ? maxJSON : range.timeframe === '1m' ? 12 * 1024 * 1024 : maxCSV
      const overflow = csv ? 'tooWide' : 'invalid'
      const length = headers.get('content-length')
      check(length == null || /^\d+$/.test(length))
      check(Number(length) <= limit, overflow)
      // Exports require an exact length. Fill one bounded buffer even for a
      // full 256 MiB response. JSON may arrive without a Content-Length.
      if (csv) check(Number(length) > 0 && String(Number(length)) === length)
      const data = Buffer.allocUnsafe(csv ? Number(length) : maxJSON)
      let size = 0
      if (response.body) {
        for await (const chunk of response.body) {
          timer.refresh()
          check(chunk.length <= limit - size, overflow)
          check(chunk.length <= data.length - size)
          data.set(chunk, size)
          size += chunk.length
        }
      }
      const body = data.subarray(0, size)
      if (status === 200 || (status === 404 && endpoint === 'estimate'))
        return { status, headers, body }
      if (
        status === 404 &&
        ['1s', '1m'].includes(range.timeframe) &&
        ['data-unavailable', 'date-not-trading'].includes(json(body).code)
      )
        throw new LSEError('missing')
      if (status === 401) throw new LSEError('key')
      if (status === 403) throw new LSEError('access')
      if (status === 413) throw new LSEError('tooWide')
      const retry = headers.get('retry-after')
      if (status === 429 || (status === 503 && retry != null))
        throw new LSEError('limited', retryDelay(retry, body))
      if (status === 404 || status === 408 || status >= 500) throw new LSEError('unavailable')
      throw new LSEError('invalid')
    } catch (error) {
      // Never retain an upstream error, response body, request or cause.
      if (error instanceof LSEError) throw error
      throw new LSEError('unavailable')
    } finally {
      clearTimeout(timer)
      controller.abort()
    }
  }

  async function checkFutures() {
    const { body } = await get('usage')
    const data = json(body)
    check(!data.error && !data.code && Array.isArray(data.markets))
    check(data.markets.includes('futures'), 'access')
  }

  async function latest() {
    const { body } = await get('preview')
    const p = json(body)
    check(
      p.code == null &&
        p.error == null &&
        p.market === 'futures' &&
        p.symbol === 'NASDAQ100' &&
        p.timeframe === 'tick' &&
        ['tick', 'candles'].includes(p.data) &&
        p.adjusted === false &&
        Array.isArray(p.rows),
    )
    check(p.rows.length, 'unavailable')
    let last = -Infinity
    for (const row of p.rows) {
      check(
        row?.kind === 'trade' &&
          Number.isFinite(row.price) &&
          row.price > 0 &&
          Number.isFinite(row.size) &&
          row.size > 0 &&
          row.time?.length >= 19,
      )
      last = Math.max(last, timestamp(row.time).seconds)
    }
    return last
  }

  async function ticks(from, to) {
    check(
      Number.isInteger(from) &&
        Number.isInteger(to) &&
        from >= 0 &&
        from < to &&
        to <= 253_402_300_799,
    )
    const range = { from: iso(from), to: iso(to) }
    const reply = await get('estimate', range)
    const rows = estimate(reply.status, reply.body)
    if (!rows) return { csv: Buffer.alloc(0), rows }
    return download(range, rows)
  }

  async function microCandles(symbol, from, to) {
    check(
      ['MNQ', 'MES'].includes(symbol) &&
        Number.isInteger(from) &&
        Number.isInteger(to) &&
        from > 0 &&
        from < to &&
        to - from <= 8 * day,
    )
    return download({
      symbol: symbol === 'MNQ' ? 'MICRONASDAQ100' : 'MICROSP500',
      timeframe: '1s',
      from: iso(from),
      to: iso(to),
    })
  }

  async function minuteCandles(symbol, from, to) {
    check(
      ['NQ', 'ES'].includes(symbol) &&
        Number.isSafeInteger(from) &&
        Number.isSafeInteger(to) &&
        from > 0 &&
        from < to &&
        to - from <= 28 * day &&
        from % 60 === 0 &&
        to % 60 === 0,
    )
    return download({
      symbol: symbol === 'NQ' ? 'NASDAQ100' : 'SP500',
      timeframe: '1m',
      from: iso(from),
      to: iso(to),
    })
  }

  async function download(range, expected) {
    const { body: csv, headers } = await get('export', range)
    const disposition = headers.get('content-disposition')
    if (range.timeframe === '1m' && disposition != null)
      check(
        new RegExp(
          '(?:^|;)\\s*filename\\s*=\\s*"?' + range.symbol + '_(?:futures_)?1m(?:_|\\.csv)',
          'i',
        ).test(disposition),
      )
    const rows = Number(headers.get('x-export-rows'))
    check(
      Number.isSafeInteger(rows) &&
        rows > 0 &&
        rows <= 2500000 &&
        (expected == null || rows === expected),
    )
    const mime = headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    check(
      ['text/csv', 'application/csv', 'application/octet-stream'].includes(mime) &&
        !headers.has('content-range') &&
        headers.get('content-length') === String(csv.length) &&
        headers.get('x-export-rows') === String(rows) &&
        headers.get('x-lse3-adjusted') === '0' &&
        headers.get('x-checksum-sha256')?.toLowerCase() ===
          createHash('sha256').update(csv).digest('hex'),
    )
    verifyRows(csv, rows)
    return { csv, rows }
  }
  return { latest, ticks, microCandles, minuteCandles, checkFutures }
}

module.exports = { client, timestamp, LSEError, check }
