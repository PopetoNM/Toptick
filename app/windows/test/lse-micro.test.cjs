const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const fs = require('node:fs')
const { client } = require('../lse-client.cjs')
const { microStore, parseWeek } = require('../lse-micro.cjs')
const { ticks } = require('../ticks.cjs')

const week = 18021,
  start = week * 86400 + 18 * 3600
const one = '"2019-05-05 22:00:00",7500,7501,7499,7500.25,8,2'
const two = '"2019-05-05 22:00:03",7500.25,7502,7500,7501.75,3,2'
const header = '"time","open","high","low","close","volume","trades"'
const file = (...lines) => Buffer.from([header, ...lines].join('\r\n') + '\r\n')
function setup(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'lse-micro-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'Weekly', 'LSE-Micros')
  return { root, dir, store: microStore(dir) }
}
const values = (buf) => Array.from({ length: buf.length / 4 }, (_, i) => buf.readInt32LE(i * 4))
function ok(csv, rows, extra = {}) {
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv',
      'content-length': String(csv.length),
      'x-export-rows': String(rows),
      'x-lse3-adjusted': '0',
      'x-checksum-sha256': createHash('sha256').update(csv).digest('hex'),
      ...extra,
    },
  })
}
test('LSE micros fetch once per instrument, use ET bounds and preserve one-second volume across worker restarts', async (t) => {
  const { root, dir, store } = setup(t)
  const key = 'lse_live_offline_test'
  const sessions = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin + url.pathname, 'https://download.londonstrategicedge.com/v3/export')
    assert.equal(options.headers['X-API-Key'], key)
    assert.equal(url.href.includes(key), false)
    const q = Object.fromEntries(url.searchParams)
    sessions.push(q.symbol)
    assert.deepEqual(q, {
      market: 'futures',
      data: 'candles',
      format: 'csv',
      adjusted: '0',
      symbol: sessions.length === 1 ? 'MICRONASDAQ100' : 'MICROSP500',
      timeframe: '1s',
      from: '2019-05-05T04:00:00Z',
      to: '2019-05-12T04:00:00Z',
    })
    return ok(file(one, two, '"2019-05-06 13:30:01",7501,7501,7501,7501,0,0'), 3)
  })
  for (const sym of ['MNQ', 'MES']) {
    const page = await store.fetchWeek(client(key), sym, week)
    assert.deepEqual(page.days, [
      [week, start, start + 3, 2, 1],
      [week + 1, (week + 1) * 86400 + 34201, (week + 1) * 86400 + 34201, 1, 1],
    ])
    assert.deepEqual(await microStore(dir).fetchWeek(client(key), sym, week), page)
  }
  assert.deepEqual(sessions, ['MICRONASDAQ100', 'MICROSP500'])
  const host = ticks({ root, credentials: { connected: () => false } })
  assert.equal(JSON.parse(await host({ action: 'microList' })).length, 2)
  const bytes = await host({ action: 'microRead', symbol: 'MNQ', days: [week], step: 1 })
  assert.deepEqual(values(Buffer.from(bytes, 'base64')), [
    start,
    750000,
    750100,
    749900,
    750025,
    8,
    start + 3,
    750025,
    750200,
    750000,
    750175,
    3,
  ])
  assert.deepEqual(values(store.read('MES', [week], 60)), [
    start,
    750000,
    750200,
    749900,
    750175,
    11,
  ])
  assert.throws(() => store.read('MNQ', [week, week], 1))
  assert.throws(() => store.read('MNQ', [week], 15))
  fs.writeFileSync(join(dir, 'MNQ-' + week, week + '.bars'), 'bad')
  assert.throws(() => store.read('MNQ', [week], 1), /damaged/)
  assert.equal(store.read('MES', [week], 1).length, 48)
})
test('Spring, autumn and the last partial week have exact UTC bounds', async (t) => {
  const { store } = setup(t)
  const cases = [
    ['2026-03-08', '05', '2026-03-15T04:00:00Z'],
    ['2026-11-01', '04', '2026-11-08T05:00:00Z'],
    ['2026-12-20', '05', '2026-12-21T17:00:00Z'],
  ]
  for (const [d, h, end] of cases) {
    let seen
    await assert.rejects(
      store.fetchWeek(
        {
          async microCandles(s, a, b) {
            seen = [s, a, b]
            throw Error('offline')
          },
        },
        'MES',
        Date.parse(d) / 86400000,
      ),
      /offline/,
    )
    assert.deepEqual(seen, [
      'MES',
      Date.parse(d + 'T' + h + ':00:00Z') / 1000,
      Date.parse(end) / 1000,
    ])
  }
  assert.deepEqual(store.list(), [])
})
test('Only explicit missing-data responses can skip a week, corrupt exports are never registered', async (t) => {
  const { store, dir } = setup(t)
  const body = file(one, two)
  const replies = [
    new Response('{"code":"data-unavailable"}', { status: 404 }),
    new Response('{"code":"unknown"}', { status: 404 }),
    new Response('{}', { status: 429, headers: { 'retry-after': '90' } }),
    ok(body, 2, { 'x-checksum-sha256': '0'.repeat(64) }),
    ok(file(one, one), 2),
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift())
  for (const code of ['missing', 'unavailable', 'limited', 'invalid', 'invalid']) {
    await assert.rejects(store.fetchWeek(client('offline'), 'MNQ', week), { code })
    assert.deepEqual(fs.readdirSync(dir), [])
  }
  for (const [sym, d] of [
    ['NQ', week],
    ['MNQ', week + 1],
    ['MES', week - 7],
    ['MES', 20814],
  ])
    await assert.rejects(store.fetchWeek({}, sym, d))
})
test('Mixed or invalid bars fail closed without rounding or filling gaps', () => {
  for (const bad of [
    one,
    two.replace('7502', '7500'),
    two.replace('7501.75', '7501.77'),
    two.replace(',3,2', ',3.000000000000000001,2'),
    two.replace(',3,2', ',-1,2'),
    two.replace('22:00:03', '22:00:03.5'),
    two.replace('2019', '2020'),
  ])
    assert.throws(() => parseWeek({ csv: file(one, bad), rows: 2 }, start, start + 60, assert.fail))
})
test('Connecting from micros verifies and saves one personal key without downloading NQ ticks', async (t) => {
  const { root } = setup(t)
  let saved
  const host = ticks({
    root,
    credentials: {
      connected: () => !!saved,
      save: (key) => {
        saved = key
      },
    },
    prompt: async () => 'lse_live_mock_key',
    source: () => ({ checkFutures: async () => {}, latest: assert.fail }),
    run: assert.fail,
  })
  const info = JSON.parse(await host({ action: 'microConnect' }))
  assert.equal(saved, 'lse_live_mock_key')
  assert.equal(info.connected, true)
  assert.equal(JSON.stringify(info).includes(saved), false)
})
test('A personal-only build requires an explicit manifest and no bundled market series', (t) => {
  const { root } = setup(t)
  const { history } = require('../storage.cjs')
  const path = (name) => join(root, name, 'index.json')
  for (const name of ['Markets', 'History']) {
    fs.mkdirSync(join(root, name))
    fs.writeFileSync(path(name), '{}')
  }
  assert.throws(() => history(root), /Missing local feed/)
  fs.writeFileSync(path('History'), '{"personalHistory":true}')
  const read = history(root)
  fs.writeFileSync(path('Markets'), '{"MNQ-1":{}}')
  assert.throws(() => history(root), /Unexpected bundled/)
  return Promise.all([
    assert.rejects(read({ feed: 'MNQ-1', days: [week] })),
    read({ feed: 'index' }).then((raw) =>
      assert.deepEqual(JSON.parse(raw), { personalHistory: true }),
    ),
  ])
})
