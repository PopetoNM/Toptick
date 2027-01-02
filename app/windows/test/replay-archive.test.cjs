const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { deflateSync } = require('node:zlib')
const { history, ReplayArchiveError } = require('../storage.cjs')
const d = Date.UTC(2026, 11, 7) / 86400000
const first = d * 86400 + 34200
function setup(t) {
  const base = fs.mkdtempSync(join(tmpdir(), 'replay-archive-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'ReplayArchive')
  for (const name of ['Markets', 'History']) {
    fs.mkdirSync(join(base, name))
    fs.writeFileSync(
      join(base, name, 'index.json'),
      name === 'History' ? '{"personalHistory":true}' : '{}',
    )
  }
  const dir = join(root, 'History'),
    feed = 'MNQ-1',
    bytes = Buffer.alloc(24)
  bytes.writeUInt32LE(first)
  const manifest = {
    [feed]: {
      first,
      cursor: first,
      rows: 1,
      files: 4,
      finished: true,
      days: { [d]: [first, first, 1] },
    },
  }
  const read = () => history(base, false, root)
  const write = () => fs.writeFileSync(join(dir, 'index.json'), JSON.stringify(manifest))
  function install() {
    fs.mkdirSync(join(dir, feed), { recursive: true })
    write()
    fs.writeFileSync(join(dir, feed, d + '.z'), deflateSync(bytes))
    fs.writeFileSync(join(dir, 'MNQ-3600.bin'), bytes)
  }
  return { root, dir, feed, bytes, manifest, read, install, write }
}
test('An optional archive supplements an empty personal install and survives restart', async (t) => {
  const { read, install, bytes, feed } = setup(t)
  assert.deepEqual(JSON.parse(await read()({ feed: 'index' })), { personalHistory: true })
  install()
  for (let n = 0; n < 2; n++) {
    const load = read()
    assert.equal(JSON.parse(await load({ feed: 'index' })).replayArchive[feed].rows, 1)
    assert.equal(await load({ feed, days: [d] }), bytes.toString('base64'))
    assert.equal(await load({ feed: 'MNQ-3600' }), bytes.toString('base64'))
    await assert.rejects(load({ feed, days: [d + 1] }), ReplayArchiveError)
    await assert.rejects(load({ feed: '../History/MNQ-1', days: [d] }), ReplayArchiveError)
  }
})
test('Corrupt rows, injected feed keys and damaged manifests fail locally', async (t) => {
  const { read, install, dir, manifest, feed, write } = setup(t)
  install()
  fs.writeFileSync(join(dir, feed, d + '.z'), deflateSync(Buffer.alloc(48)))
  await assert.rejects(read()({ feed, days: [d] }), ReplayArchiveError)
  manifest[feed].rows = 2
  write()
  assert.throws(read, ReplayArchiveError)
  manifest[feed].rows = 1
  manifest['NQ-1'] = manifest[feed]
  write()
  assert.throws(read, ReplayArchiveError)
})
test('A link in place of a local feed folder cannot leave the archive', async (t) => {
  const { read, install, dir, feed } = setup(t)
  install()
  const load = read()
  fs.renameSync(join(dir, feed), join(dir, 'renamed'))
  fs.symlinkSync(
    join(dir, 'renamed'),
    join(dir, feed),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  await assert.rejects(load({ feed, days: [d] }), ReplayArchiveError)
})
