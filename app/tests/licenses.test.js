import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { exportCredits, frameCredits } from '../src/reel-credits.js'
import { providerCredit } from '../src/markets.js'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const json = (file) => JSON.parse(read(file))
const hash = (file) => createHash('sha256').update(read(file)).digest('hex')

test('desktop app licenses are explicit and match the original legal texts', () => {
  for (const prefix of ['', 'windows/']) {
    assert.equal(json(prefix + 'package.json').license, 'AGPL-3.0-only')
    assert.equal(json(prefix + 'package-lock.json').packages[''].license, 'AGPL-3.0-only')
  }
  assert.equal(hash('LICENSE'), '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0')
  assert.equal(hash('licenses/AGPL-3.0.txt'), hash('LICENSE'))
  assert.equal(
    hash('licenses/CC-BY-4.0.txt'),
    '9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411',
  )
  assert.match(read('NOTICE.md'), /AGPL-3.0-only/)
  assert.match(read('media/Car-Credits.txt'), /creativecommons.org\/licenses\/by\/4.0\//)
})

test('built-in music credits identify the work, rights, edits and license in exports', () => {
  const { musicLicense: grant, tracks } = json('media/reel-provenance.json')
  assert.equal(grant.spdx, 'CC-BY-4.0')
  const data = providerCredit('pair-lse-1')
  for (const track of json('media/soundtracks/catalog.json')) {
    assert.ok(tracks[track.file])
    const movie = exportCredits([], track, data, false)
    const frame = frameCredits(null, track, data).join('\n')
    for (const value of [
      track.title,
      grant.attribution,
      grant.notice,
      grant.url,
      'CC BY 4.0',
      'Data: London Strategic Edge',
    ]) {
      assert.ok(movie.includes(value) && frame.includes(value), value)
    }
    assert.match(movie, /synchronized/)
    assert.equal(exportCredits([], track, data, true), data)
  }
  assert.equal(exportCredits([], undefined, data, false), data)
})

test('branded personal builds isolate profile, updates, installer and source access', () => {
  const info = read('native/Info.plist')
  assert.match(info, /<key>CFBundleDisplayName<\/key>\s*<string>Toptick<\/string>/)
  assert.match(info, /local.plamen.Toptick.personal/)
  assert.match(read('native/LSETickBridge.swift'), /local.plamen.Toptick.personal.lse/)
  assert.match(read('windows/main.cjs'), /app.getPath\('appData'\), 'Toptick Personal'/)
  for (const file of ['native/Info.plist', 'windows/update.cjs', 'windows/portable/release.go']) {
    assert.match(read(file), /main\/personal\/Toptick-/)
    assert.doesNotMatch(read(file), /main\/Toptick-/)
  }
  for (const file of ['windows/update.cjs', 'windows/portable/release.go'])
    assert.ok(read(file).includes('Toptick.Personal.Windows.x64.v1'))
  assert.doesNotMatch(read('windows/setup.nsi'), /KeepCatalog|CreateHardLink/)
  for (const file of [
    'windows/setup.nsi',
    'windows/portable/release.go',
    'windows/main.cjs',
    'native/App.swift',
  ])
    assert.ok(read(file).includes('Toptick-source'), file)
})
