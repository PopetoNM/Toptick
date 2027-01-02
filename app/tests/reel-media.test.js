import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { editShot } from '../src/reel-paint.js'

function collection(folder) {
  const local = (file) => readFileSync(new URL('../media/' + folder + '/' + file, import.meta.url))
  const rows = JSON.parse(local('catalog.json'))
  return rows.map((row) => {
    assert.match(row.file, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(jpg|mp3)$/)
    const bytes = local(row.file)
    assert.ok(bytes.length > 30000, row.file)
    return { ...row, hash: createHash('sha256').update(bytes).digest('hex') }
  })
}

test('the offline garage has four unique credited photographs per brand', () => {
  const photos = [...collection('garage-a'), ...collection('garage-b')]
  const brands = new Set(photos.map((p) => p.brand))
  assert.equal(photos.length, 40)
  assert.equal(brands.size, 10)
  assert.equal(new Set(photos.map((p) => p.hash)).size, 40)
  for (const brand of brands) {
    const models = photos.filter((p) => p.brand === brand).map((p) => p.model)
    assert.equal(new Set(models).size, 4, brand)
  }
  for (const p of photos) {
    assert.match(p.file, /\.jpg$/)
    assert.ok(p.author && p.model && p.brand)
    assert.match(p.license, /^CC/)
    assert.equal(new URL(p.url).hostname, 'commons.wikimedia.org')
    assert.equal(new URL(p.licenseUrl).hostname, 'creativecommons.org')
  }
})

test('all thirty included music choices show every car at each duration and trim', () => {
  const music = collection('soundtracks')
  assert.equal(music.length, 30)
  for (const key of ['title', 'file', 'hash'])
    assert.equal(new Set(music.map((s) => s[key])).size, 30)
  for (const track of music) {
    assert.match(track.file, /\.mp3$/)
    assert.ok(track.genre && track.bpm > 0)
    for (const duration of [6, 9, 12])
      for (const offset of [0, 0.1, 0.3]) {
        const shown = [0, 0, 0, 0]
        const count = duration * 24
        for (let frame = 0; frame < count; frame++) {
          const { index, local } = editShot(frame / (count - 1), duration, track.bpm, 4, offset)
          assert.ok(local >= 0 && local <= 1)
          shown[index]++
        }
        assert.ok(
          shown.every((frames) => frames >= 20),
          track.title,
        )
      }
  }
})
