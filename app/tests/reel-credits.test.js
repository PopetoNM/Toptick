import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { exportCredits, frameCredits, photoCredit } from '../src/reel-credits.js'
import { creditedPng } from '../src/reel-png.js'
import { editShot } from '../src/reel-paint.js'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url))
const json = (file) => JSON.parse(read(file))
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const sourceHash = (file) => hash(read(file).toString().replaceAll('\r\n', '\n'))
const evidence = json('media/reel-provenance.json')
const shots = ['garage-a', 'garage-b'].flatMap((folder) =>
  json('media/' + folder + '/catalog.json').map((c) => ({
    ...c,
    folder,
    source: evidence.photos[c.file],
  })),
)
const tracks = json('media/soundtracks/catalog.json')
const licences = {
  'CC BY 2.0': 'licenses/by/2.0/',
  'CC BY-SA 2.0': 'licenses/by-sa/2.0/',
  'CC BY-SA 3.0': 'licenses/by-sa/3.0/',
  'CC BY-SA 3.0 DE': 'licenses/by-sa/3.0/de/',
  'CC BY-SA 4.0': 'licenses/by-sa/4.0/',
  'CC0 1.0': 'publicdomain/zero/1.0/',
}

test('the 70 media files, three catalogs and original generator match the reviewed records', () => {
  for (const folder of ['garage-a', 'garage-b', 'soundtracks'])
    assert.equal(sourceHash('media/' + folder + '/catalog.json'), evidence.catalogs[folder])
  assert.equal(sourceHash('scripts/compose-tracks.py'), evidence.generatorSha256)
  assert.equal(Object.keys(evidence.photos).length, 40)
  assert.equal(Object.keys(evidence.tracks).length, 30)
  for (const c of shots)
    assert.equal(hash(read('media/' + c.folder + '/' + c.file)), c.source.sha256)
  for (const track of tracks)
    assert.equal(hash(read('media/soundtracks/' + track.file)), evidence.tracks[track.file])
})

test('credits identify the author, source, edits and applicable terms on every photo', () => {
  assert.equal(new Set(shots.map((c) => c.source.pageId)).size, 40)
  assert.equal(shots.filter((c) => c.license.includes('BY-SA')).length, 34)
  for (const c of shots) {
    const s = c.source
    assert.match(s.sourceSha1, /^[a-f0-9]{40}$/)
    assert.ok(s.revision > 0 && s.pageId > 0)
    assert.equal(c.licenseUrl, 'https://creativecommons.org/' + licences[c.license])
    const full = photoCredit(c)
    const frame = frameCredits(c).join('\n')
    assert.ok(full.includes(c.url) && full.includes(s.changes))
    assert.ok(frame.includes('https://commons.wikimedia.org/?curid=' + s.pageId))
    assert.ok(frame.includes('Photo adapted'))
    for (const text of [full, frame]) {
      for (const detail of [c.author, c.licenseUrl, s.prior, s.sourceNotice, s.credit, s.title])
        if (detail) assert.ok(text.includes(detail), c.file + ' ' + detail)
      assert.equal(text.includes('ShareAlike'), c.license.includes('BY-SA'))
    }
  }
  const byFile = (file) => photoCredit(shots.find((c) => c.file === file))
  assert.match(byFile('959.jpg'), /© M 93 \/ Wikimedia Commons \/ CC BY-SA 3.0 \(DE\)/)
  assert.match(byFile('911-gt2-rs.jpg'), /U1Quattro cropped/)
  assert.match(byFile('one-1.jpg'), /MrWalkr[\s\S]+CC BY-SA 4\.0/)
})

test('source kits retain offline photo credits, revision links and soundtrack names', () => {
  const notice = read('media/Car-Credits.txt').toString().replaceAll('\r\n', '\n')
  for (const c of shots) {
    assert.ok(notice.includes(photoCredit(c)), c.file)
    assert.ok(
      notice.includes('https://commons.wikimedia.org/w/index.php?oldid=' + c.source.revision),
    )
  }
  for (const t of tracks) assert.ok(notice.includes(t.title) && notice.includes(t.file), t.file)
})

test('four-shot movies credit each active photo and music, PNGs credit only the final shot', () => {
  for (let i = 0; i < shots.length; i += 4) {
    const mix = shots.slice(i, i + 4)
    const movie = exportCredits(mix, tracks[0], 'Data credit', false)
    const image = exportCredits(mix, tracks[0], 'Data credit', true)
    assert.ok(movie.includes(tracks[0].title) && !image.includes(tracks[0].title))
    for (const c of mix) {
      assert.ok(movie.includes(photoCredit(c)))
      assert.equal(image.includes(c.url), c === mix.at(-1))
    }
    for (let n = 0; n < 144; n++) {
      const { index } = editShot(n / 143, 6, tracks[0].bpm, 4)
      const lines = frameCredits(mix[index], tracks[0], 'Data credit')
      assert.equal(lines.length, 6)
      assert.ok(lines[0].includes('Data credit') && lines[0].includes(tracks[0].title))
      assert.ok(lines[4].includes('curid=' + mix[index].source.pageId))
    }
  }
  assert.equal(exportCredits([], null, '', true), '')
  assert.deepEqual(frameCredits(null, null, ''), [])
})

test('PNG iTXt retains Unicode credits without changing pixels or the IEND chunk', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const description = photoCredit(shots.find((c) => c.file === '959.jpg'))
  const saved = Buffer.from(creditedPng(png, description))
  const at = png.length - 12
  const size = saved.readUInt32BE(at)
  assert.deepEqual(saved.subarray(0, at), png.subarray(0, at))
  assert.deepEqual(saved.subarray(at + size + 12), png.subarray(at))
  const chunk = saved.subarray(at + 4, at + 8 + size)
  assert.equal(chunk.toString('utf8'), 'iTXtDescription\0\0\0\0\0' + description)
  assert.equal(saved.readUInt32BE(at + 8 + size), crc32(chunk))
  assert.equal(creditedPng(png, ''), png)
  assert.throws(() => creditedPng(png.subarray(0, 16), 'notice'), /PNG credits/)
})
