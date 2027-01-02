import { createPackage, listPackage, extractFile } from '@electron/asar'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { studio } from './runtime.mjs'

// A whole feed can be shipped or replaced independently of the desktop shell.
// Electron's filesystem reads the existing compressed day files directly in ASAR.
export const catalogs = ['History', 'Markets']
export async function packCatalogs(folder) {
  assert(process.argv.includes('--personal-history'), 'Only personal history packages are supported')
  {
    for (const name of catalogs) {
      const dir = join(studio, name)
      assert.deepEqual(readdirSync(dir), ['index.json'])
      assert.deepEqual(
        JSON.parse(readFileSync(join(dir, 'index.json'))),
        name === 'History' ? { personalHistory: true } : {},
      )
    }
  }
  mkdirSync(folder, { recursive: true })
  for (const name of catalogs) {
    await createPackage(join(studio, name), join(folder, name + '.asar'))
    console.log('Packed', name)
  }
}
export function verifyCatalogs(folder) {
  let files = 0,
    bytes = 0
  for (const name of catalogs) {
    const source = join(studio, name)
    const packed = join(folder, name + '.asar')
    const names = readdirSync(source, { recursive: true }).sort()
    assert.deepEqual(
      listPackage(packed)
        .map((p) => p.slice(1))
        .sort(),
      names,
    )
    for (const path of names) {
      const file = join(source, path)
      if (statSync(file).isDirectory()) continue
      const data = readFileSync(file)
      assert.ok(extractFile(packed, path).equals(data), name + '/' + path)
      files++
      bytes += data.length
    }
    const meta = JSON.parse(extractFile(packed, 'index.json'))
    for (const [key, feed] of Object.entries(meta)) {
      if (!['MNQ-1', 'MES-1'].includes(key)) continue
      console.log(key, feed.rows, new Date(feed.cursor * 1000).toISOString().slice(0, 19), 'ET')
    }
    console.log(
      name,
      'index',
      createHash('sha256').update(extractFile(packed, 'index.json')).digest('hex'),
    )
  }
  console.log('PASS matching archive files', files, bytes, 'bytes')
}
