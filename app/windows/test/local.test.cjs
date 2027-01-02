const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } = fs
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { deflateSync } = require('node:zlib')
const { history, store } = require('../storage.cjs')

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'Toptick test '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
// Pre-Studio replay with no startAt, mode flags, notes or deleted list.
const item = {
  id: 'a',
  name: 'London ⏱',
  source: 'pair-60',
  base: 60,
  at: 1796635740,
  active: 'MNQ',
  tf: { MNQ: 60, MES: 180 },
  account: { r: { cash: 25000 }, trades: [] },
  drawings: [{ name: 'London ⏱' }],
}
const snapshot = (changes) => JSON.stringify({ last: 'a', items: [{ ...item, ...changes }] })
const replay = snapshot()
const deleted = JSON.stringify({ last: '', items: [], deleted: [{ item, index: 0 }] })
test('saved drawings survive restart and the previous session remains available', (t) => {
  const dir = temp(t)
  store(dir).save(replay)
  const next = store(dir)
  assert.equal(next.initial, replay)
  next.save(deleted)
  assert.equal(store(dir).initial, deleted)
  assert.equal(readFileSync(join(dir, 'previous.json'), 'utf8'), replay)
  writeFileSync(join(dir, 'sessions.json'), '{')
  const restored = store(dir)
  assert.equal(restored.initial, replay)
  restored.save(replay)
  assert.equal(store(dir).initial, replay)
})
test('five saves on first launch retain the first checkpoint until the next launch', (t) => {
  const dir = temp(t)
  const first = store(dir)
  const current = join(dir, 'sessions.json')
  const previous = join(dir, 'previous.json')
  for (let notes = 1; notes <= 5; notes++) first.save(snapshot({ notes: String(notes) }))
  assert.equal(readFileSync(previous, 'utf8'), snapshot({ notes: '1' }))
  assert.equal(readFileSync(current, 'utf8'), snapshot({ notes: '5' }))
  writeFileSync(current, '{')
  const restored = store(dir)
  assert.equal(restored.initial, snapshot({ notes: '1' }))
  restored.save(snapshot({ notes: '6' }))
  assert.equal(readFileSync(previous, 'utf8'), snapshot({ notes: '1' }))
  store(dir).save(replay)
  assert.equal(readFileSync(previous, 'utf8'), snapshot({ notes: '6' }))
})
test('invalid replays and deleted rows cannot displace a healthy launch checkpoint', (t) => {
  const dir = temp(t)
  const current = join(dir, 'sessions.json')
  const previous = join(dir, 'previous.json')
  writeFileSync(previous, replay)
  const invalid = [
    snapshot({ at: null }),
    snapshot({ at: true }),
    snapshot({ source: undefined }),
    snapshot({ account: undefined }),
    snapshot({ account: { r: {}, trades: null } }),
    snapshot({ drawings: [null] }),
    ...[[null], {}, [{ id: 'a' }], [{ item: { ...item, at: null } }]].map((deleted) =>
      JSON.stringify({ last: item.id, items: [item], deleted }),
    ),
  ]
  for (const raw of invalid) {
    writeFileSync(current, raw)
    const data = store(dir)
    assert.equal(data.initial, replay)
    assert.equal(data.readOnly, false)
    assert.throws(() => data.save(raw))
    assert.equal(readFileSync(current, 'utf8'), raw)
    data.save(snapshot({ notes: 'Recovered' }))
    assert.equal(readFileSync(previous, 'utf8'), replay)
    assert.equal(store(dir).initial, snapshot({ notes: 'Recovered' }))
  }
})
test('a transient lock retries the same file before attempting recovery', (t) => {
  const dir = temp(t)
  const current = join(dir, 'sessions.json')
  const previous = join(dir, 'previous.json')
  const newest = snapshot({ notes: 'Latest' })
  writeFileSync(current, newest)
  writeFileSync(previous, replay)
  let locked = current
  t.mock.method(fs, 'readFileSync', (path, ...args) => {
    if (path === locked) {
      locked = null
      throw Object.assign(Error('Locked'), { code: 'EBUSY' })
    }
    return readFileSync(path, ...args)
  })
  t.mock.method(fs, 'existsSync', () => false)
  assert.equal(store(dir).initial, newest)
  assert.equal(locked, null)
  writeFileSync(current, '{')
  locked = previous
  assert.equal(store(dir).initial, replay)
  assert.equal(locked, null)
})
test('persistent I/O errors never promote the backup or create a default replay', (t) => {
  const dir = temp(t)
  const current = join(dir, 'sessions.json')
  const previous = join(dir, 'previous.json')
  writeFileSync(previous, replay)
  let locked, code
  t.mock.method(fs, 'readFileSync', (path, ...args) => {
    if (path === locked) throw Object.assign(Error('Cannot open'), { code })
    return readFileSync(path, ...args)
  })
  for (locked of [current, previous]) {
    const before = locked === current ? snapshot({ notes: 'Latest' }) : '{'
    writeFileSync(current, before)
    for (code of ['EBUSY', 'EACCES', 'EIO']) {
      const data = store(dir)
      assert.equal(data.readOnly, true)
      assert.equal(data.initial, null)
      assert.throws(() => data.save(deleted))
      assert.equal(readFileSync(current, 'utf8'), before)
      assert.equal(readFileSync(previous, 'utf8'), replay)
    }
  }
  rmSync(current)
  const data = store(dir)
  assert.equal(data.readOnly, true)
  assert.throws(() => data.save(replay))
  assert.equal(fs.existsSync(current), false)
})
test('refuses to overwrite corrupt saves or accept an unknown current replay', (t) => {
  const dir = temp(t)
  assert.throws(() => store(dir).save('{"last":"gone","items":[]}'))
  writeFileSync(join(dir, 'sessions.json'), 'broken')
  const data = store(dir)
  assert.equal(data.readOnly, true)
  assert.throws(() => data.save(replay))
  assert.equal(readFileSync(join(dir, 'sessions.json'), 'utf8'), 'broken')
})
test('trade files never mix NQ and MNQ or enable arbitrary filenames', (t) => {
  const dir = temp(t),
    { tape } = store(dir)
  const value = JSON.stringify({ text: 'time,price,side,volume', zone: 'ET', sides: 'databento' })
  tape({ action: 'save', symbol: 'NQ', value })
  assert.equal(store(dir).tape({ action: 'load', symbol: 'NQ' }), value)
  assert.equal(tape({ action: 'load', symbol: 'MNQ' }), '')
  assert.throws(() => tape({ action: 'save', symbol: 'NQ', value: '{}' }))
  assert.throws(() => tape({ action: 'load', symbol: '../sessions' }))
  tape({ action: 'remove', symbol: 'NQ' })
  assert.equal(tape({ action: 'load', symbol: 'NQ' }), '')
})
test('bounded local readers honor the two layouts and fail on incomplete pages', async (t) => {
  const dir = temp(t)
  for (const [folder, keys] of [
    ['History', ['MNQ-60', 'MNQ-1', 'MES-1', 'MES-60']],
    [
      'Markets',
      ['EURUSD', 'GBPJPY', 'GBPUSD', 'USDJPY', 'AUDUSD', 'NZDUSD', 'EURGBP', 'BTCUSDT'].map(
        (s) => s + '-60',
      ),
    ],
  ]) {
    const path = join(dir, folder)
    mkdirSync(path)
    const all = Object.fromEntries(keys.map((k) => [k, { days: { 20500: [0, 0, 1] } }]))
    writeFileSync(join(path, 'index.json'), JSON.stringify(all))
    if (folder === 'Markets') keys.push('BTCUSDT-takers')
    for (const name of keys) {
      mkdirSync(join(path, name))
      writeFileSync(
        join(path, name, '20500.z'),
        deflateSync(Buffer.alloc(folder === 'History' || name === 'BTCUSDT-takers' ? 24 : 28, 7)),
      )
    }
  }
  const read = history(dir)
  const meta = JSON.parse(await read({ feed: 'index' }))
  assert.equal(Object.keys(meta).length, 12)
  for (const feed of [...Object.keys(meta), 'BTCUSDT-takers']) {
    const buf = Buffer.from(await read({ feed, days: [20500] }), 'base64')
    assert.equal(buf.length, feed.startsWith('M') || feed.includes('takers') ? 24 : 28)
    assert.equal(buf[0], 7)
  }
  for (const data of [
    { feed: 'MES-60', days: [] },
    { feed: 'MNQ-1', days: Array(13).fill(20500) },
    { feed: 'EURUSD-60', days: [20501] },
    { feed: 'MNQ-1/../MES-60', days: [20500] },
    { feed: 'MNQ-1', days: ['20500'] },
    { feed: 'BTCUSDT-takers', days: [20500, 20500] },
  ])
    await assert.rejects(read(data))
  writeFileSync(join(dir, 'History', 'MNQ-60', '20500.z'), deflateSync(Buffer.alloc(12)))
  await assert.rejects(read({ feed: 'MNQ-60', days: [20500] }), /Incomplete/)
})

test('oversized and inaccessible trade files are not treated as missing or read into memory', (t) => {
  const dir = temp(t)
  const { tape } = store(dir)
  const load = () => tape({ action: 'load', symbol: 'MNQ' })
  const file = join(dir, 'Trades', 'MNQ.json')
  mkdirSync(join(dir, 'Trades'))
  writeFileSync(file, 'data')
  const stat = fs.lstatSync
  let locked = false
  t.mock.method(fs, 'lstatSync', (name, ...args) => {
    if (name !== file) return stat(name, ...args)
    if (locked) throw Object.assign(Error('Private path'), { code: 'EACCES' })
    return { isFile: () => true, size: 256 * 1024 * 1024 + 1 }
  })
  let reads = 0
  t.mock.method(fs, 'readFileSync', (name, ...args) => {
    if (name === file) reads++
    return readFileSync(name, ...args)
  })
  assert.throws(load, /Could not read the local trade tape/)
  locked = true
  assert.throws(load, /Could not read the local trade tape/)
  assert.equal(reads, 0)
})
