const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
} = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { weekly, eastern } = require('../weekly.cjs')
const day = 86400
const iso = (t) => new Date(t * 1000).toISOString().replace('.000Z', 'Z')

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toptick-markets-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const f = {
    dir,
    nq: join(dir, 'weekly-v1.json'),
    es: join(dir, 'weekly-es-v1.json'),
    now: Date.parse('2026-03-10T18:00:00Z') / 1000,
    calls: [],
  }
  async function events(now, key) {
    assert.equal(key, 'fixture')
    f.calls.push('USD')
    const stamp = iso(eastern(now))
    return [
      {
        id: 'lse_1',
        title: 'Release',
        date: stamp.slice(0, 10),
        time: stamp.slice(11, 16),
        impact: 'high',
        actual: '',
        previous: '',
        forecast: '',
      },
    ]
  }
  async function minuteCandles(symbol, start, end) {
    f.calls.push(symbol)
    if (f.pause === symbol)
      await new Promise((resolve) => {
        f.resume = resolve
      })
    if (f.offline) throw Error('private-token')
    if (f.limited) throw Object.assign(Error('limited'), { retry: 7200 })
    assert.ok(end - start <= 28 * day && end <= f.now - day)
    const p = symbol === 'ES' ? 6000 : 21000
    const line = (t, v) => [iso(t), p, p + 1, p, p + 0.25, v, 1].join(',')
    return {
      csv: Buffer.from(
        [
          'time,open,high,low,close,volume,trades',
          line(start + 60, 1),
          line(f.wrong ? end : end - 60, 3),
        ].join('\n'),
      ),
      rows: 2,
    }
  }
  f.credentials = { connected: () => true, load: async () => 'fixture' }
  f.open = () =>
    weekly(dir, {
      credentials: f.credentials,
      source: (key) => {
        assert.equal(key, 'fixture')
        return { minuteCandles }
      },
      events,
      clock: () => f.now,
    })
  f.call = async (action) => JSON.parse(await f.open()(action))
  return f
}

test('fixed actions only, bounded ET minutes, per-symbol stores and retries', async (t) => {
  const f = fixture(t)
  for (const action of [
    'market:NQ:load\n',
    'market:ES:check',
    'market:../:delete',
    'market:YM:download',
    'market:ES:download:https://example.invalid',
    ['market:ES:load'],
    null,
  ]) {
    await assert.rejects(f.open()(action), /Unknown operation/)
  }
  assert.equal((await f.call('market:ES:load')).bytes, 0)
  assert.deepEqual(readdirSync(f.dir), [])
  assert.deepEqual(f.calls, [])
  const es = await f.call('market:ES:download')
  assert.deepEqual(f.calls, ['ES'])
  assert.deepEqual(es.bars.at(-1), [eastern(f.now - day - 60), 600000, 600100, 600000, 600025, 3])
  assert.equal(es.bars.length, 2)
  assert.equal(es.symbol, 'ES')
  assert.equal(es.bytes, Buffer.byteLength(JSON.stringify(JSON.parse(readFileSync(f.es)).bars)))
  assert.equal(es.news, undefined)
  assert.equal(existsSync(f.nq), false)
  assert.deepEqual(await f.call('market:ES:load'), es)
  f.wrong = true
  const rejected = await f.call('market:ES:download')
  assert.match(rejected.status, /invalid data/)
  assert.deepEqual(rejected.bars, es.bars)
  f.wrong = false
  f.limited = true
  assert.match((await f.call('market:ES:download')).status, /rate limited/)
  f.calls = []
  f.limited = false
  assert.deepEqual((await f.call('market:ES:download')).bars, es.bars)
  const nq = await f.call('market:NQ:download')
  assert.deepEqual(f.calls, ['NQ'])
  assert.equal(nq.bars.at(-1)[1], 2100000)
  assert.deepEqual((await f.call('load')).bars, nq.bars)
  f.now -= 2 * day
  assert.ok((await f.call('market:ES:load')).bars.length < es.bars.length)
  assert.equal((await f.call('market:ES:delete')).bytes, 0)
  assert.equal(existsSync(f.es), false)
  f.now += 2 * day
  assert.deepEqual(await f.call('market:NQ:load'), nq)
})

test('legacy NQ removal persists across restarts without affecting news, ticks, ES or preference', async (t) => {
  const f = fixture(t)
  const first = await f.call('auto')
  const legacy = JSON.parse(readFileSync(f.nq))
  legacy.version = 1
  delete legacy.legacyThrough
  delete legacy.symbol
  writeFileSync(f.nq, JSON.stringify(legacy))
  const ticks = join(f.dir, 'LSE-NASDAQ100')
  writeFileSync(ticks, 'ticks')
  const es = await f.call('market:ES:download')
  assert.deepEqual((await f.call('market:NQ:load')).bars, first.bars)
  f.offline = true
  const failed = await f.call('market:NQ:download')
  assert.deepEqual(failed.bars, first.bars)
  assert.doesNotMatch(JSON.stringify(failed), /private-token/)
  assert.equal(await f.open()('disable'), false)
  const removed = await f.call('market:NQ:delete')
  assert.equal(removed.bytes, 0)
  assert.equal(removed.removed, true)
  assert.deepEqual(removed.bars, [])
  assert.equal(f.open().enabled(), false)
  assert.deepEqual((await f.call('load')).news, first.news)
  assert.equal((await f.call('market:NQ:download')).removed, true)
  f.calls = []
  f.offline = false
  f.now += 8 * day
  await f.open()('enable')
  for (const action of ['auto', 'check']) {
    const packet = await f.call(action)
    assert.deepEqual(packet.bars, [])
    assert.equal(packet.next, f.now + 7 * day)
  }
  assert.deepEqual(f.calls, ['USD', 'USD'])
  assert.deepEqual(await f.call('market:ES:load'), es)
  const restored = await f.call('market:NQ:download')
  assert.equal(restored.removed, false)
  assert.deepEqual(restored.bars, (await f.call('load')).bars)
  assert.deepEqual(f.calls.slice(2), ['NQ'])
  f.calls = []
  f.now += 8 * day
  await f.call('auto')
  assert.ok(f.calls.includes('NQ') && !f.calls.includes('ES'))
  assert.equal(readFileSync(ticks, 'utf8'), 'ticks')
})

test('independent writers, safe reads during refresh and isolated corruption', async (t) => {
  const f = fixture(t)
  const run = f.open()
  f.pause = 'ES'
  const pending = run('market:ES:download')
  await assert.rejects(run('market:ES:delete'), /Already updating/)
  assert.deepEqual(JSON.parse(await run('market:ES:load')).bars, [])
  await assert.rejects(run('market:ES:download'), /Already updating/)
  const nq = JSON.parse(await run('market:NQ:download'))
  f.pause = null
  f.resume()
  const es = JSON.parse(await pending)
  assert.ok(es.bars.length && nq.bars.length)
  const original = readFileSync(f.nq)
  writeFileSync(f.nq, readFileSync(f.es))
  await assert.rejects(f.open()('market:NQ:delete'), /Original file kept/)
  assert.deepEqual(await f.call('market:ES:load'), es)
  writeFileSync(f.nq, original)
  writeFileSync(f.es, original)
  await assert.rejects(f.open()('market:ES:load'), /Original file kept/)
  assert.deepEqual(await f.call('market:NQ:load'), nq)
  await f.call('market:ES:delete')
  assert.equal(existsSync(f.es), false)
})

test('direct bounded 1m exports for exactly SP500 and NASDAQ100 validate symbol and checksum', async (t) => {
  const { createHash } = require('node:crypto')
  const f = fixture(t)
  let fault = ''
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const p = url.searchParams
    const symbol = p.get('symbol')
    calls.push(symbol)
    assert.equal(url.origin + url.pathname, 'https://download.londonstrategicedge.com/v3/export')
    assert.deepEqual(
      [...['market', 'timeframe', 'data', 'format', 'adjusted'].map((n) => p.get(n))],
      ['futures', '1m', 'candles', 'csv', '0'],
    )
    assert.equal(options.headers['X-API-Key'], 'fixture')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'manual')
    assert.equal(url.href.includes('fixture'), false)
    const start = Date.parse(p.get('from')) / 1000,
      end = Date.parse(p.get('to')) / 1000
    assert.ok(start >= f.now - 28 * day && end === f.now - day)
    const csv =
      '"time","open","high","low","close","volume","trades"\r\n' +
      [start, end - 60].map((t) => '"' + iso(t) + '",5000,5001,5000,5000.25,99,5').join('\r\n')
    return new Response(csv, {
      headers: {
        'content-disposition':
          'attachment; filename="' +
          (fault === 'symbol' ? 'MICROSP500' : symbol) +
          '_futures_1m_synthetic.csv"',
        'content-type': 'text/csv',
        'content-length': String(csv.length),
        'x-export-rows': '2',
        'x-lse3-adjusted': '0',
        'x-checksum-sha256':
          fault === 'checksum' ? '0'.repeat(64) : createHash('sha256').update(csv).digest('hex'),
      },
    })
  })
  const run = weekly(f.dir, { credentials: f.credentials, clock: () => f.now })
  for (const name of ['ES', 'NQ']) {
    const action = 'market:' + name + ':download'
    fault = ''
    const good = JSON.parse(await run(action))
    assert.equal(good.bars.at(-1)[5], 99)
    for (fault of ['checksum', 'symbol']) {
      const bad = JSON.parse(await run(action))
      assert.match(bad.status, /invalid data/)
      assert.deepEqual(bad.bars, good.bars)
    }
  }
  assert.deepEqual(calls, ['SP500', 'SP500', 'SP500', 'NASDAQ100', 'NASDAQ100', 'NASDAQ100'])
})
