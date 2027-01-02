import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { photoCredit } from '../src/reel-credits.js'

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const readText = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')

// Preflight the reviewed manifests and exact media before replacing an earlier
// build. Never glob media/ (it can contain private material and test renders).
export function packageMedia() {
  const root = 'dist/media'
  const provenance = JSON.parse(readText('media/reel-provenance.json'))
  const assets = new Map()
  const photos = []
  const music = []
  const pages = new Set()
  for (const name of ['garage-a', 'garage-b', 'soundtracks']) {
    const text = readText('media/' + name + '/catalog.json')
    if (sha256(text) !== provenance.catalogs[name]) throw Error('Review changed catalog ' + name)
    const input = JSON.parse(text)
    const songs = name === 'soundtracks'
    if (
      input.length !== (songs ? 30 : 20) ||
      new Set(input.map((c) => c.file)).size !== input.length
    )
      throw Error('Incomplete collection ' + name)
    for (const c of input) {
      if (!(songs ? /^[a-z0-9-]+\.mp3$/ : /^[a-z0-9-]+\.jpg$/).test(c.file))
        throw Error('Bad media filename ' + c.file)
      const path = name + '/' + c.file
      const bytes = readFileSync('media/' + path)
      const source = provenance.photos[c.file]
      if (sha256(bytes) !== (songs ? provenance.tracks[c.file] : source?.sha256))
        throw Error('Unreviewed media ' + path)
      assets.set(path, bytes)
      if (songs) {
        music.push(c.title + ' · ' + c.genre + ' · ' + c.bpm + ' BPM · ' + path)
      } else {
        if (
          !c.author ||
          !c.license ||
          !c.url ||
          !c.licenseUrl ||
          !source.changes ||
          !Number.isSafeInteger(source.pageId) ||
          source.pageId <= 0 ||
          !source.revision ||
          pages.has(source.pageId)
        )
          throw Error('Missing or duplicate credit on ' + path)
        pages.add(source.pageId)
        photos.push(
          [
            c.brand + ' ' + c.model + ' · ' + path,
            photoCredit({ ...c, source }),
            'Commons record · https://commons.wikimedia.org/w/index.php?oldid=' + source.revision,
          ].join('\n'),
        )
      }
    }
  }
  const lines =
    [
      'Toptick car photography',
      'The photographs have their own terms, separate from the software and music. Each entry identifies the source, selected licence or dedication, prior edits and Toptick changes. No endorsement is implied.',
      'Keep the credits and licence links with shared edits. Indicate further changes. The editor may crop, pan, zoom, shade and overlay each photo. Where ShareAlike applies, share adaptations under the same or a permitted compatible licence. Check the terms for the whole edit if it forms an adaptation. Other rights, including trademarks and likenesses, may require separate permission.',
      ...photos,
      'Toptick music',
      '© 2026 Plamen. Credit Toptick. The 30 original compositions, scores and recordings below are licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Share, adapt and synchronize them with credit, a license link and an indication of changes. No warranty. No endorsement. Separate terms apply to photos and user audio.',
      music.join('\n'),
    ].join('\n\n') + '\n'
  rmSync(root, { recursive: true, force: true })
  for (const [path, bytes] of assets) {
    const target = root + '/' + path
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  writeFileSync(root + '/Car-Credits.txt', lines)
  return lines
}
