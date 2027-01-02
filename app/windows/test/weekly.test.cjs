const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { weekly, eastern, calendar, quotes } = require('../weekly.cjs')
const { LSEError } = require('../lse-client.cjs')
const utc = (value) => Date.parse(value) / 1000,
  now = utc('2026-03-10T18:00:00Z'),
  day = 86400
const iso = (t) => new Date(t * 1000).toISOString().replace('.000Z', 'Z')
const header = '"time","open","high","low","close","volume","trades"'
const line = (t, price = 21000) =>
  '"' + iso(t) + '",' + [price, price + 1, price, price + 0.25, 410, 17].join(',')
const file = (...rows) => ({ csv: Buffer.from([header, ...rows].join('\r\n')), rows: rows.length })
const event = (id, t) => ({
  id: 'lse_' + id,
  title: 'Report ' + id,
  time: iso(eastern(t)).slice(11, 16),
  date: iso(eastern(t)).slice(0, 10),
  impact: 'medium',
  actual: '2',
  forecast: '1',
  previous: '3',
})
function setup(t, stamp = now) {
  const dir = mkdtempSync(join(tmpdir(), 'weekly-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const f = { stamp, dir, news: 0, prices: 0, reads: 0, file: join(dir, 'weekly-v1.json') }
  const fake = 'offline-fixture'
  f.read = () =>
    weekly(dir, {
      credentials: {
        connected: () => !f.offline,
        load: async () => {
          f.reads++
          return fake
        },
      },
      clock: () => f.stamp,
      source: (key) => ({
        minuteCandles: async (symbol, start, end) => {
          assert.equal(symbol, 'NQ')
          assert.equal(key, fake)
          f.prices++
          if (f.limited) throw new LSEError('limited', 10800)
          if (f.bad) return file(line(start))
          return file(line(start), line(end - 60))
        },
      }),
      events: async (now, key) => {
        assert.equal(key, fake)
        f.news++
        if (f.skipNews) throw Error(fake)
        return [event(f.news, now - 3600), event(100, now + 60)]
      },
    })
  f.call = async (action) => JSON.parse(await f.read()(action))
  return f
}
test('New York time observes both DST changes', () => {
  for (const [q, offset] of [
    ['2026-03-08T06:59:00Z', -5],
    ['2026-03-08T07:00:00Z', -4],
    ['2026-11-01T05:59:00Z', -4],
    ['2026-11-01T06:00:00Z', -5],
  ])
    assert.equal(eastern(utc(q)) - utc(q), offset * 3600)
})
test('completed calendar only, 100k bound and no source, ID or object injection', () => {
  const valid = event(1, now)
  assert.deepEqual(calendar([{ ...valid, extra: 'ignored' }, event(2, now + 60)], now), [valid])
  for (const raw of [
    [],
    [valid, valid],
    [{ ...valid, id: 'ff_1' }],
    [{ ...valid, title: 'x\n' }],
    [{ ...valid, date: '2026-02-29' }],
    new Array(100001),
  ])
    assert.throws(() => calendar(raw, now))
  const many = Array.from({ length: 10001 }, (_, i) => event(i, now))
  assert.equal(calendar(many, now).length, many.length)
})
test('reject bad ticks, OHLC, fractional sizes, row counts, order and times outside window', () => {
  const t = now - 60
  assert.deepEqual(quotes(file(line(t)), t, now), [[t, 2100000, 2100100, 2100000, 2100025, 410]])
  for (const bad of [
    line(now),
    line(t + 1),
    line(t - 60),
    line(t, 21000.01),
    line(t).replace('21001', '20000'),
    line(t).replace('410', '2.1'),
    line(t).replace('410', '2147483648'),
    line(t).replace('Z', '.01Z'),
  ])
    assert.throws(() => quotes(file(bad), t, now))
  for (const bad of [
    file(line(t), line(t)),
    { ...file(line(t)), rows: 2 },
    file(line(t), line(t - 60)),
  ])
    assert.throws(() => quotes(bad, t - 60, now))
})
for (const seconds of [0, 37])
  test('initial 28-day lookback and 24-hour delay at offset ' + seconds, async (t) => {
    const f = setup(t, now + seconds)
    const data = await f.call('auto')
    assert.deepEqual(data.bars[0], [
      eastern(now - 28 * day + (seconds ? 60 : 0)),
      2100000,
      2100100,
      2100000,
      2100025,
      410,
    ])
    assert.equal(data.bars.at(-1)[0], eastern(now - day - 60))
    assert.equal(data.next, f.stamp + 7 * day)
    assert.equal(data.legacyThrough, 0)
    assert.equal(data.news['2026-03-10'][0][6], 'calendar')
    assert.deepEqual(await f.call('load'), data)
    assert.deepEqual(await f.call('auto'), data)
    assert.deepEqual([f.prices, f.news, f.reads], [1, 1, 1])
    f.stamp -= day
    const earlier = await f.call('check')
    assert.equal(earlier.bars.length, 1)
    assert.deepEqual(earlier.news, {})
    assert.equal(f.reads, 1)
  })
test('disconnected, disabled or cooling down never reads a personal key', async (t) => {
  const f = setup(t)
  f.offline = true
  const p = await f.call('auto')
  assert.match(p.status, /connect London Strategic Edge/)
  assert.deepEqual([f.prices, f.news, f.reads], [0, 0, 0])
  f.offline = false
  f.skipNews = true
  const q = await f.call('check')
  assert.ok(q.bars.length > 0)
  assert.doesNotMatch(JSON.stringify(q) + readFileSync(f.file, 'utf8'), /offline-fixture/)
  f.stamp = q.next
  f.skipNews = false
  assert.equal(await f.read()('disable'), false)
  assert.equal(await f.read()('auto'), null)
  assert.equal(await f.read()('enable'), true)
  const r = await f.call('auto')
  assert.deepEqual(q.bars, r.bars)
  assert.deepEqual([f.prices, f.news, f.reads], [1, 2, 2])
})
test('old prefix is immutable, calendar changes atomically and damaged caches survive', async (t) => {
  const f = setup(t)
  const data = await f.call('auto')
  const old = JSON.parse(readFileSync(f.file))
  old.version = 1
  delete old.legacyThrough
  old.events[0].id = 'ff_old'
  old.bars.at(-1)[5] = 888
  writeFileSync(f.file, JSON.stringify(old))
  const cut = data.bars.at(-1)[0]
  f.stamp += 7 * day
  f.skipNews = true
  const first = await f.call('auto')
  assert.equal(first.legacyThrough, cut)
  assert.equal(first.bars.find((r) => r[0] === cut)[5], 888)
  assert.ok(first.bars.at(-1)[0] > cut)
  assert.equal(first.news['2026-03-10'][0][6], 'quark')
  f.skipNews = false
  f.bad = true
  const second = await f.call('check')
  assert.deepEqual(first.bars, second.bars)
  assert.match(second.status, /stale feed/)
  assert.deepEqual(Object.keys(second.news), ['2026-03-17'])
  assert.equal(second.legacyThrough, cut)
  writeFileSync(f.file, 'not-json')
  await assert.rejects(f.read()('check'), /Original file kept/)
  assert.equal(readFileSync(f.file, 'utf8'), 'not-json')
})
test('rate limit survives restart and manual requests', async (t) => {
  const f = setup(t)
  f.limited = true
  assert.equal((await f.call('auto')).next, now + 10800)
  await f.call('check')
  assert.equal(f.prices, 1)
  f.stamp += 10800
  f.limited = false
  assert.ok((await f.call('auto')).bars.length)
})
test('production adapters pass the same key to the bounded candle and calendar endpoints in sequence', async (t) => {
  const { createHash } = require('node:crypto')
  const f = setup(t)
  const paths = []
  const key = 'synthetic-key'
  t.mock.method(globalThis, 'fetch', async (raw, options) => {
    const url = new URL(raw)
    assert.equal(url.origin, 'https://download.londonstrategicedge.com')
    assert.equal(options.headers['X-API-Key'], key)
    assert.equal(url.href.includes(key), false)
    paths.push(url.pathname)
    const prices = url.pathname === '/v3/export'
    const csv = prices
      ? file(line(now - day * 28), line(now - day - 60)).csv
      : Buffer.from(
          'id,date,time,datetime,region_code,event,period_hint,actual,previous,consensus,forecast\n1,2026-03-10,13:30,2026-03-10 13:30:00,US,Report,,2,1,3,\n',
        )
    return new Response(csv, {
      headers: {
        'content-type': 'text/csv',
        'content-length': String(csv.length),
        'x-export-rows': prices ? '2' : '1',
        'x-lse3-adjusted': '0',
        'x-checksum-sha256': createHash('sha256').update(csv).digest('hex'),
      },
    })
  })
  const run = weekly(f.dir, {
    clock: () => now,
    credentials: { connected: () => true, load: async () => key },
  })
  const raw = await run('check')
  const result = JSON.parse(raw)
  assert.deepEqual(paths, ['/v3/export', '/v3/reference/export'])
  assert.equal(result.bars.length, 2)
  assert.equal(result.news['2026-03-10'][0][0], '09:30')
  assert.equal(result.news['2026-03-10'][0][6], 'calendar')
  assert.equal((raw + readFileSync(f.file, 'utf8')).includes(key), false)
})
