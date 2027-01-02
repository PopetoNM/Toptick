const { test } = require('node:test')
const assert = require('node:assert/strict')
const { inspect } = require('node:util')
const { createHash } = require('node:crypto')
const { client, timestamp } = require('../lse-client.cjs')
const { message } = require('../lse-store.cjs')

const marker = 'offline-test-header'
const from = 1_792_589_657
const to = from + 60
const preview = {
  market: 'futures',
  symbol: 'NASDAQ100',
  timeframe: 'tick',
  data: 'tick',
  adjusted: false,
  rows: [
    { time: '2026-10-21T13:35:16.999999999Z', price: 20870.5, size: 1, kind: 'trade' },
    { time: '2026-10-21 13:34:17.213383276', price: 20870.25, size: 2, kind: 'trade' },
  ],
}
const csv =
  '"time","price","size","kind"\r\n' +
  '"2026-10-21 13:34:17.213383276",20870.25,2,"trade"\r\n' +
  '"2026-10-21 13:35:16.999999999",20870.5,1,"trade"'
const estimate = { rows: 2, estimated_bytes: 150, ceiling_bytes: 512 }
const exported = (body = csv, headers = {}, status = 200) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-length': String(Buffer.byteLength(body)),
      'x-export-rows': '2',
      'x-lse3-adjusted': '0',
      'x-checksum-sha256': createHash('sha256').update(body).digest('hex').toUpperCase(),
      ...headers,
    },
  })

// Every call, including unexpected retries, stops at this in-process stub.
function fixture(t) {
  const queue = []
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options })
    const reply = queue.shift()
    if (reply instanceof Error) throw reply
    if (reply === undefined) throw Error('Unexpected request')
    return reply instanceof Response ? reply : Response.json(reply)
  })
  t.after(() => assert.equal(queue.length, 0))
  const source = client(marker)
  return {
    requests,
    checkFutures(...replies) {
      queue.push(...replies)
      return source.checkFutures()
    },
    latest(...replies) {
      queue.push(...replies)
      return source.latest()
    },
    ticks(...replies) {
      queue.push(...replies)
      return source.ticks(from, to)
    },
  }
}

test('UTC validation preserves the last nanosecond and rejects normalized dates', () => {
  assert.deepEqual(timestamp('1969-12-31T23:59:59.999999999Z'), {
    seconds: -1,
    nanoseconds: 999999999,
  })
  assert.deepEqual(timestamp('2000-02-29'), { seconds: 951782400, nanoseconds: 0 })
  assert.deepEqual(timestamp('2026-10-21 13:34:17.0012'), { seconds: from, nanoseconds: 1_200_000 })
  for (const bad of [
    '0000-01-01',
    '1900-02-29',
    '2026-04-31',
    '2026-10-21T24:00:00',
    '2026-10-21 13:34:60',
    '2026-10-21 13:34:17.',
    '2026-10-21 13:34:17.1234567890',
    '2026-10-21 13:34:17Z\n',
    '2026-10-21T13:34:17+03:00',
  ])
    assert.throws(() => timestamp(bad), { code: 'invalid' })
})

test('fixed private GETs, both preview variants and exact verified CSV bytes', async (t) => {
  const f = fixture(t)
  assert.equal(await f.latest(preview), to - 1)
  assert.equal(await f.latest({ ...preview, data: 'candles' }), to - 1)
  for (const body of [csv, csv.replaceAll('\r\n', '\n') + '\n']) {
    assert.deepEqual(await f.ticks(estimate, exported(body)), { csv: Buffer.from(body), rows: 2 })
  }
  assert.deepEqual(
    f.requests.map(({ url }) => url.pathname),
    ['/v3/preview', '/v3/preview', '/v3/estimate', '/v3/export', '/v3/estimate', '/v3/export'],
  )
  for (const { url, options } of f.requests) {
    assert.equal(url.origin, 'https://download.londonstrategicedge.com')
    assert.equal(url.href.includes(marker), false)
    const query = {
      market: 'futures',
      symbol: 'NASDAQ100',
      timeframe: 'tick',
      data: 'candles',
      format: 'csv',
      adjusted: '0',
    }
    if (url.pathname !== '/v3/preview')
      Object.assign(query, { from: '2026-10-21T13:34:17Z', to: '2026-10-21T13:35:17Z' })
    assert.deepEqual([...url.searchParams], Object.entries(query))
    assert.equal(options.method, 'GET')
    assert.equal(options.body, undefined)
    assert.equal(options.redirect, 'manual')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.headers['X-API-Key'], marker)
    assert.equal(options.headers['Accept-Encoding'], 'identity')
    assert.ok(options.signal instanceof AbortSignal)
  }
})

test('invalid inputs never issue a request and previews fail closed', async (t) => {
  const f = fixture(t)
  for (const key of ['', ' ', marker + '\r\nHeader: value', marker + '\n', 'ä'])
    await assert.rejects(client(key).latest(), { code: 'key' })
  for (const [a, b] of [
    [0, 0],
    [1, 0],
    [0.1, 1],
    [-1, 0],
    [0, 253402300800],
  ])
    await assert.rejects(client(marker).ticks(a, b), { code: 'invalid' })
  assert.equal(f.requests.length, 0)
  for (const override of [
    { market: 'cme' },
    { symbol: 'NQ' },
    { data: 'quotes' },
    { timeframe: '1m' },
    { adjusted: true },
    { error: marker },
    { code: 'error' },
    { rows: [null] },
    ...[{ kind: 'quote' }, { price: 0 }, { price: '1' }, { size: 0 }, { time: '2026-10-21' }].map(
      (row) => ({ rows: [{ ...preview.rows[0], ...row }] }),
    ),
  ])
    await assert.rejects(f.latest({ ...preview, ...override }), { code: 'invalid' })
  await assert.rejects(f.latest({ ...preview, rows: [] }), { code: 'unavailable' })
})

test('only explicit empty estimates become gaps and positive estimates require an export', async (t) => {
  const f = fixture(t)
  const message = 'No stored data for this selection: weekend.'
  const missing = (data) => Response.json(data, { status: 404 })
  for (const reply of [
    { rows: 0, estimated_bytes: 0, ceiling_bytes: 0, message },
    missing({ code: 'date-not-trading' }),
    missing({ code: 'data-unavailable', message }),
  ])
    assert.deepEqual(await f.ticks(reply), { csv: Buffer.alloc(0), rows: 0 })
  assert.equal(f.requests.length, 3)
  for (const reply of [
    { rows: 0 },
    { rows: false },
    { rows: -1 },
    { rows: 1, error: 'failed' },
    { rows: 1, message },
    { rows: 0, estimated_bytes: 1, ceiling_bytes: 0, message },
    { rows: 2, estimated_bytes: 0 },
  ])
    await assert.rejects(f.ticks(reply), { code: 'invalid' })
  for (const code of ['symbol-unknown', 'data-unavailable', 'date-not-trading'])
    await assert.rejects(f.ticks(missing({ code, rows: code === 'date-not-trading' ? 1 : 0 })), {
      code: 'unavailable',
    })
  await assert.rejects(f.ticks(estimate, missing({ code: 'data-unavailable', message })), {
    code: 'unavailable',
  })
  await assert.rejects(f.ticks({ download: { status: 403 } }), { code: 'access' })
  for (const reply of [{ rows: 2_500_001 }, { rows: 2, estimated_bytes: 268435457 }])
    await assert.rejects(f.ticks(reply), { code: 'tooWide' })
})

test('bounded downloads reject partial content, bad metadata, bad digest and wrong row count', async (t) => {
  const f = fixture(t)
  for (const [header, value] of Object.entries({
    'x-export-rows': '1',
    'x-checksum-sha256': '0'.repeat(64),
    'x-lse3-adjusted': '1',
    'content-length': '130',
    'content-type': 'application/json',
  })) {
    const missing = exported()
    missing.headers.delete(header)
    await assert.rejects(f.ticks(estimate, missing), { code: 'invalid' })
    await assert.rejects(f.ticks(estimate, exported(csv, { [header]: value })), { code: 'invalid' })
  }
  for (const response of [
    exported(csv, { 'content-range': 'bytes 0-130/512' }),
    exported(csv, {}, 206),
    exported(csv, { 'content-length': '132' }),
    exported(csv + '\n\n'),
    exported(csv.split('\r\n').slice(0, 2).join('\n')),
  ])
    await assert.rejects(f.ticks(estimate, response), { code: 'invalid' })
  await assert.rejects(f.ticks(estimate, exported(csv, { 'content-length': '268435457' })), {
    code: 'tooWide',
  })
  await assert.rejects(f.latest(new Response(' '.repeat(524289))), { code: 'invalid' })
})

test('redirects, bad responses, network errors and diagnostics never expose the header', async (t) => {
  const f = fixture(t)
  assert.equal(inspect(client(marker), { showHidden: true }).includes(marker), false)
  const badStream = new ReadableStream({
    start(controller) {
      controller.error(Error(marker))
    },
  })
  for (const [reply, expected] of [
    [new Response(marker), 'invalid'],
    [Error(marker), 'unavailable'],
    [new Response(badStream), 'unavailable'],
    [Response.redirect('https://example.invalid/' + marker, 307), 'invalid'],
    ...[
      [401, 'key'],
      [403, 'access'],
      [413, 'tooWide'],
      [404, 'unavailable'],
      [502, 'unavailable'],
      [503, 'unavailable'],
      [400, 'invalid'],
    ].map(([status, code]) => [new Response(marker, { status }), code]),
  ]) {
    await assert.rejects(f.latest(reply), (error) => {
      assert.equal(error.code, expected)
      assert.equal(inspect(error, { showHidden: true }).includes(marker), false)
      assert.equal(message(error).includes(marker), false)
      return true
    })
  }
  assert.equal(f.requests.length, 11)
  assert.equal(message(Error(marker)).includes(marker), false)
  assert.equal(message({ code: '__proto__' }), message(null))
})

test('retry delays prefer the header, then body, then the daily or Monday UTC reset', async (t) => {
  const f = fixture(t)
  t.mock.method(Date, 'now', () => Date.parse('2026-12-19T23:30:00Z'))
  for (const [status, retry, body, seconds] of [
    [429, '5', { retry_after: 20 }, 5],
    [429, '0', { retry_after: 20 }, 20],
    [429, null, {}, 60],
    [429, '999999', {}, 604800],
    [503, '30', {}, 30],
    [429, null, { code: 'rows-exhausted' }, 1800],
    [429, null, { code: 'allowance-exhausted' }, 86400 + 1800],
  ]) {
    const headers = retry ? { 'retry-after': retry } : {}
    await assert.rejects(f.latest(Response.json(body, { status, headers })), {
      code: 'limited',
      seconds,
    })
  }
})

test('Candle account validation uses the usage endpoint without requiring NQ ticks', async (t) => {
  const f = fixture(t)
  await f.checkFutures({ markets: ['forex', 'futures'] })
  assert.equal(f.requests[0].url.href, 'https://download.londonstrategicedge.com/v3/usage')
  assert.equal(f.requests[0].options.headers['X-API-Key'], marker)
  await assert.rejects(f.checkFutures({ markets: ['forex'] }), { code: 'access' })
  await assert.rejects(f.checkFutures(new Response('{}', { status: 401 })), { code: 'key' })
  await assert.rejects(f.checkFutures({}), { code: 'invalid' })
})
