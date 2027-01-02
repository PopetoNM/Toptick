const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createHash } = require('node:crypto')
const { deflateSync } = require('node:zlib')
const { client, LSEError } = require('../lse-client.cjs')
const { TickPage, midnight } = require('../lse-page.cjs')
const { tickStore, message } = require('../lse-store.cjs')

const day = 86400
const week = 7 * day
const unix = (iso) => Date.parse(iso) / 1000
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 19)
const now = unix('2026-12-23T13:00:00Z')
const first = unix('2026-12-15') / day
const open = first * day + 34200
const header = 'time,price,size,kind\r\n'
const prints = (data, rows = data.split('\n').length) => ({ csv: Buffer.from(header + data), rows })
const empty = { csv: Buffer.alloc(0), rows: 0 }
const ints = (buf) => Array.from({ length: buf.length / 4 }, (_, i) => buf.readInt32LE(i * 4))

function setup(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'Toptick LSE '))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const store = (capacity = () => 5_000_000_000) => tickStore(dir, { capacity })
  return { dir, store, index: join(dir, 'index-v1.json') }
}

// Same ET fixture as tests/LSETickTests.swift: 360 trades in two minutes.
function fixture(time = now) {
  return {
    time,
    ranges: [],
    previews: 0,
    async latest() {
      this.previews++
      return this.time - day
    },
    async ticks(from, to) {
      this.ranges.push([from, to])
      const d = Math.floor((from - 5 * 3600) / day)
      if (d === this.limited) throw new LSEError('limited', 7200)
      if (this.split && to - from > 50000) throw new LSEError('tooWide')
      if (d === this.missing) return empty
      const hour = (d + 4) % 7 === 0 ? 23 : 14
      let data = header,
        rows = 0
      for (let i = 0; i < 120; i++) {
        const second = d * day + hour * 3600 + 1800 + i
        if (second < from || second >= to) continue
        const stamp = iso(second),
          price = 20000 + (i % 5)
        data += (stamp + '.000000001,' + price + '.25,2,trade\n').repeat(2)
        data += stamp + '.9,' + price + '.50,3.00,trade\n'
        rows += 3
      }
      if (!rows) return empty
      return { csv: Buffer.from(data), rows: d === this.corrupt ? rows + 1 : rows }
    },
  }
}

test('ET calendar bounds include 23/25-hour Sundays and midnight rollover is half-open', () => {
  for (const [date, start, hours] of [
    ['2026-03-08', '05', 23],
    ['2026-11-01', '04', 25],
    ['2026-12-15', '05', 24],
  ]) {
    const d = unix(date) / day
    const from = midnight(d),
      to = midnight(d + 1)
    assert.equal(from, unix(date + 'T' + start + ':00:00Z'))
    assert.equal(to - from, hours * 3600)
    const page = new TickPage()
    const csv = Buffer.from(
      '\uFEFF"time","price","size","kind"\r\n' +
        '"' +
        iso(from) +
        '.000000001Z","20000.25000","2.0","trade"\r\n' +
        iso(to - 1) +
        '.999999999Z,20000.5,1,trade',
    )
    page.append({ csv, rows: 2 }, from, to)
    assert.deepEqual(ints(page.finish(d).tape), [
      d * day,
      1,
      2000025,
      2,
      (d + 1) * day - 1,
      999999999,
      2000050,
      1,
    ])
    for (const t of [from - 1, to])
      assert.throws(() => new TickPage().append(prints(iso(t) + ',20000,1,trade'), from, to))
  }
})

test('reject unsupported, overflowing, unordered or incomplete rows, including across slices', () => {
  const from = midnight(first),
    to = midnight(first + 1)
  const stamp = '2026-12-15 14:30:00'
  const trade = stamp + ',20000,1,trade'
  for (const bad of [
    ...[
      '20000.1,2,trade',
      '20000.25001,2,trade',
      '20000,0.5,trade',
      '20000,0,trade',
      '0,1,trade',
      '20000,2,quote',
      '20000,2147483648,trade',
      '21474836.50,1,trade',
      '1e4,1,trade',
      '20000,1,trade,extra',
      '20000,1',
    ].map((tail) => prints(stamp + ',' + tail)),
    prints(stamp + '.1111111111,20000,1,trade'),
    prints(stamp + '.Z,20000,1,trade'),
    prints(stamp + '.1,20000,1,trade\n' + stamp + '.01,20001,3,trade'),
    prints(stamp + ',20000,2147483647,trade\n' + trade),
    prints(stamp + ',20000,2147483647,trade\n2026-12-15 14:30:01,20000,1,trade'),
    prints(trade, 2),
    prints(trade + '\n' + trade, 1),
    prints(trade, 6_000_001),
    { csv: Buffer.from('time,size,price,kind\n' + trade), rows: 1 },
  ])
    assert.throws(() => new TickPage().append(bad, from, to), LSEError)
  const page = new TickPage()
  page.append(prints(stamp + '.9,20000,1,trade'), from, to)
  assert.throws(() => page.append(prints(trade), from, to), { code: 'invalid' })
  assert.throws(() => page.append(prints(trade, 6_000_000), from, to), { code: 'unsupported' })
})

test('fresh archive, complete days only, exact cents, duplicates and offline OHLCV replay', async (t) => {
  const { store, dir } = setup(t)
  const source = fixture()
  const archive = store()
  assert.deepEqual(archive.snapshot(), {
    checked: 0,
    next: 0,
    limitedUntil: 0,
    empty: [],
    status: '',
  })
  assert.deepEqual(archive.read('tape', [first]), Buffer.alloc(0))
  assert.deepEqual(fs.readdirSync(dir), [])
  await archive.refresh(source, now, false, now)
  assert.equal(source.previews, 0)
  const days = [0, 1, 2, 3, 5, 6].map((n) => first + n)
  assert.deepEqual(
    source.ranges,
    days.map((d) => [midnight(d), midnight(d + 1)]),
  )
  const offline = tickStore(dir)
  const { entry, checked, ticks, next, empty } = offline.snapshot()
  assert.equal(checked, now)
  assert.equal(next, now + week)
  assert.equal(ticks, 2160)
  assert.deepEqual(empty, [])
  assert.deepEqual(Object.keys(entry.days).map(Number), days)
  assert.equal(entry.first, open)
  assert.equal(entry.cursor, open + 6 * day + 119)
  assert.equal(entry.rows, 720)
  assert.equal(entry.finished, true)
  assert.deepEqual(entry.days[first], [open, open + 119, 120])
  const tape = offline.read('tape', [first])
  assert.ok(Buffer.isBuffer(tape))
  assert.equal(tape.length, 360 * 16)
  assert.deepEqual(ints(tape.subarray(0, 48)), [
    open,
    1,
    2000025,
    2,
    open,
    1,
    2000025,
    2,
    open,
    900000000,
    2000050,
    3,
  ])
  const bars = offline.read('bars', days)
  assert.equal(bars.length, 720 * 24)
  assert.deepEqual(ints(bars.subarray(0, 24)), [open, 2000025, 2000050, 2000025, 2000050, 7])
  const minutes = offline.read('minutes', [first, first + 4, first + 6])
  assert.equal(minutes.length, 4 * 24)
  assert.deepEqual(ints(minutes.subarray(0, 24)), [open, 2000025, 2000450, 2000025, 2000450, 420])
  assert.equal(minutes.readInt32LE(48), open + day * 6)
})

test('a concurrent reader sees only committed days and no upstream diagnostic survives a restart', async (t) => {
  const { store, index } = setup(t)
  const marker = 'offline-sensitive-marker'
  const csv = header + '2026-12-15 14:30:00.123456789,20000.25,2,trade'
  const calls = []
  let during, replay
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url.pathname)
    if (calls.length === 1) return Response.json({ rows: 1 })
    if (calls.length === 2) {
      return new Response(csv, {
        headers: {
          'content-type': 'text/csv',
          'content-length': String(csv.length),
          'x-export-rows': '1',
          'x-lse3-adjusted': '0',
          'x-checksum-sha256': createHash('sha256').update(csv).digest('hex'),
        },
      })
    }
    during = store().snapshot()
    replay = store().read('tape', [first])
    return Response.json({ message: marker, retry_after: 300 }, { status: 429 })
  })
  await store().refresh(client(marker), now, false, now - day)
  assert.deepEqual(calls, ['/v3/estimate', '/v3/export', '/v3/estimate'])
  assert.equal(during.ticks, 1)
  assert.equal(during.next, now + 3600)
  assert.deepEqual(ints(replay), [open, 123456789, 2000025, 2])
  assert.equal(store().snapshot().limitedUntil, now + 300)
  assert.equal(fs.readFileSync(index, 'utf8').includes(marker), false)
  assert.deepEqual(store().read('tape', [first]), replay)
  assert.equal(calls.length, 3)
})

test('weekly restart, rate limit, split request, late gap recovery and idempotent force', async (t) => {
  const { store } = setup(t)
  const source = Object.assign(fixture(), { limited: first + 1, split: true })
  const archive = store()
  await archive.refresh(source, now)
  assert.equal(archive.snapshot().ticks, 360)
  assert.equal(archive.snapshot().limitedUntil, now + 7200)
  const a = midnight(first),
    b = midnight(first + 1),
    m = (a + b) / 2
  assert.deepEqual(source.ranges.slice(0, 3), [
    [a, b],
    [a, m],
    [m, b],
  ])
  assert.equal(store().due(now + 7199, true), false)
  await store().refresh(source, now + 7199, true)
  assert.equal(source.previews, 1)
  Object.assign(source, { limited: null, split: false, missing: first + 2 })
  const resume = now + 7200
  await store().refresh(source, resume)
  assert.equal(archive.snapshot().ticks, 5 * 360)
  assert.equal(archive.snapshot().limitedUntil, 0)
  assert.deepEqual(archive.snapshot().empty, [first + 2])
  assert.equal(archive.read('tape', [first + 2]).length, 0)
  const requests = source.ranges.length
  await store().refresh(source, resume + week - 1)
  await store().refresh(source, resume - 1, true)
  assert.equal(source.previews, 2)
  assert.equal(source.ranges.length, requests)
  Object.assign(source, { missing: null, time: now + week })
  await store().refresh(source, resume + week)
  assert.equal(archive.snapshot().ticks, 12 * 360)
  assert.deepEqual(archive.snapshot().empty, [])
  assert.equal(source.ranges[requests][0], midnight(first + 2))
  const count = source.ranges.length
  await archive.refresh(source, resume + week, true)
  assert.equal(source.ranges.length, count)
  assert.match(archive.snapshot().status, /No new complete/)
  Object.assign(source, { corrupt: first + 14, time: now + 2 * week })
  await archive.refresh(source, resume + 2 * week)
  assert.equal(archive.snapshot().ticks, 12 * 360)
  assert.match(archive.snapshot().status, /validation/)
})

test('catch-up is bounded to ten dates, older gaps stay visible and former weeks remain playable', async (t) => {
  const { store } = setup(t)
  const archive = store()
  const source = Object.assign(fixture(), { missing: first + 1 })
  await archive.refresh(source, now)
  const old = archive.read('tape', [first])
  source.time = now + 3 * week
  source.missing = null
  await archive.refresh(source, source.time)
  assert.equal(archive.snapshot().next, source.time + 3600)
  assert.match(archive.snapshot().status, /Progress saved/)
  assert.equal(source.ranges.at(-1)[1], midnight(first + 17))
  await store().refresh(source, source.time + 3600)
  await store().refresh(source, source.time + 7200)
  assert.equal(archive.snapshot().next, source.time + 7200 + week)
  assert.deepEqual(archive.snapshot().empty, [first + 1])
  assert.equal(archive.snapshot().ticks, 23 * 360)
  assert.deepEqual(archive.read('tape', [first]), old)
})

test('failed second slice, disk guards and interrupted writes publish no partial day', async (t) => {
  const { store, dir } = setup(t)
  const archive = store()
  const source = fixture()
  source.ticks = async (from, to) => {
    if (to - from > day / 2) throw new LSEError('tooWide')
    if (from === midnight(first)) return prints(iso(from) + ',20000,1,trade')
    throw new LSEError('unavailable')
  }
  await archive.refresh(source, now)
  assert.equal(archive.snapshot().ticks, undefined)
  assert.deepEqual(fs.readdirSync(dir), ['index-v1.json'])
  const low = store(() => 1_628_000_000)
  const good = fixture()
  await low.refresh(good, now, true)
  assert.equal(good.ranges.length, 0)
  assert.match(low.snapshot().status, /1\.5 GB/)
  let checks = 0
  await store(() => (++checks === 1 ? 3_000_000_000 : 1_500_000_001)).refresh(good, now, true)
  assert.equal(checks, 2)
  assert.match(low.snapshot().status, /1\.5 GB/)
  const blocked = join(dir, first + '.bars')
  fs.mkdirSync(blocked)
  await archive.refresh(good, now, true)
  assert.equal(archive.read('tape', [first]).length, 0)
  assert.equal(
    fs.readdirSync(dir).some((file) => file.endsWith('.tmp')),
    false,
  )
  fs.rmdirSync(blocked)
  await store().refresh(good, now, true)
  assert.equal(archive.snapshot().ticks, 2160)
})

test('unavailable, stale, future and denied previews preserve local data and redact errors', async (t) => {
  const { store, index } = setup(t)
  const archive = store(),
    source = fixture()
  await archive.refresh(source, now)
  const offline = archive.read('bars', [first])
  const marker = 'offline-sensitive-marker'
  for (const [failure, delay] of [
    [new LSEError('unavailable'), 3600],
    [Error(marker), 7200],
    [new LSEError('key'), day],
    [new LSEError('access'), day],
    [new LSEError('limited', 10), 60],
  ]) {
    await store().refresh(
      {
        latest: async () => {
          throw failure
        },
      },
      now,
      true,
    )
    assert.equal(archive.snapshot().next, now + delay)
    assert.equal(archive.snapshot().status, message(failure))
    assert.equal(fs.readFileSync(index, 'utf8').includes(marker), false)
  }
  for (const latest of [now - 14 * day, now + 361, 0, 2147483647, NaN]) {
    await store().refresh(source, now + 60, true, latest)
    assert.match(archive.snapshot().status, /validation|no recent/)
  }
  assert.deepEqual(store().read('bars', [first]), offline)
})

test('invalid replay ranges, corrupt index, digest, missing and over-expanding files fail closed', async (t) => {
  const { store, dir, index } = setup(t)
  const archive = store()
  for (const [series, days] of [
    ['tape', [1, 2]],
    ['bars', [2, 1]],
    ['minutes', [1, 1]],
    ['bars', [1.5]],
    ['minutes', []],
    ['bars', [0]],
    ['bars', [24855]],
    ['tape', Array(1)],
    ['../tape', [first]],
    ['constructor', [first]],
    ['bars', Array.from({ length: 11 }, (_, i) => i + 1)],
    ['minutes', Array.from({ length: 161 }, (_, i) => i + 1)],
  ])
    assert.throws(() => archive.read(series, days), { code: 'invalid' })
  await archive.refresh(fixture(), now)
  const original = JSON.parse(fs.readFileSync(index, 'utf8'))
  const tape = join(dir, first + '.tape')
  const untouched = fs.readFileSync(tape)
  const bad = structuredClone(original)
  bad.days[first].tape.count = 96_000_016
  for (const raw of [
    '{',
    JSON.stringify(bad),
    JSON.stringify({ ...original, status: 'untrusted' }),
  ]) {
    fs.writeFileSync(index, raw)
    assert.throws(() => archive.snapshot(), { code: 'damaged' })
    await assert.rejects(archive.refresh(fixture(), now + week), { code: 'damaged' })
    assert.equal(fs.readFileSync(index, 'utf8'), raw)
    assert.deepEqual(fs.readFileSync(tape), untouched)
  }
  fs.writeFileSync(index, JSON.stringify(original))
  fs.writeFileSync(tape, Buffer.from([1]))
  assert.throws(() => archive.read('tape', [first]), { code: 'damaged' })
  fs.unlinkSync(tape)
  assert.throws(() => archive.read('tape', [first]), { code: 'damaged' })
  for (const size of [16, 360 * 16 + 1]) {
    const encoded = deflateSync(Buffer.alloc(size))
    original.days[first].tape.digest = createHash('sha256').update(encoded).digest('hex')
    fs.writeFileSync(index, JSON.stringify(original))
    fs.writeFileSync(tape, encoded)
    assert.throws(() => archive.read('tape', [first]), { code: 'damaged' })
  }
  assert.equal(archive.read('tape', [first + 1]).length, 360 * 16)
})
