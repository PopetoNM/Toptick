import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, lstatSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { NtExecutable, NtExecutableResource, Resource } from 'resedit'
import { build, studio, shellFiles as shell, verifyEncoder, verifyPlayback } from './runtime.mjs'
import { verifyCatalogs } from './catalog.mjs'
import { listPackage, extractFile } from '@electron/asar'
execFileSync('python3', [
  join(import.meta.dirname, '..', 'scripts', 'source.py'),
  '--verify',
  join(build, 'resources', 'app', 'Toptick-source.zip'),
])
const app = join(build, 'resources', 'app'),
  target = join(app, 'Studio')
const data = readFileSync(join(build, 'Toptick.exe'))
const exe = NtExecutable.from(data)
const res = NtExecutableResource.from(exe)
assert.equal(exe.newHeader.fileHeader.machine, 0x8664)
const version = Resource.VersionInfo.fromEntries(res.entries)[0]
const values = version.getStringValues({ lang: 1033, codepage: 1200 })
assert.equal(values.ProductName, 'Toptick')
assert.equal(values.OriginalFilename, 'Toptick.exe')
assert.equal(Resource.IconGroupEntry.fromEntries(res.entries)[0].icons.length, 7)
assert.equal(existsSync(join(build, 'resources', 'default_app.asar')), false)
const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
assert.equal(manifest.private, true)
assert.equal(manifest.license, 'AGPL-3.0-only')
const sourceHash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
assert.equal(
  sourceHash(join(app, 'Toptick-source.zip')),
  sourceHash(join(studio, '..', 'Toptick-source.zip')),
)
assert.equal(manifest.main, 'entry.cjs')
assert.equal(manifest.scripts, undefined)
assert.equal(
  manifest.version,
  JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'))).version,
)
assert.equal(values.ProductVersion, manifest.version)
assert.deepEqual(readdirSync(join(build, 'resources')).sort(), ['app', 'catalog', 'tools'])
assert.deepEqual(
  readdirSync(app).sort(),
  [...shell, 'Studio', 'package.json', 'Toptick-source.zip'].sort(),
)
for (const source of shell)
  assert.deepEqual(
    readFileSync(join(app, source)),
    readFileSync(join(import.meta.dirname, source)),
  )
assert.deepEqual(
  readdirSync(target).sort(),
  [
    'LICENSES.txt',
    'media',
    'app.js',
    'style.css',
    'index.html',
    'inter.woff2',
    'bridge.js',
    'pine-worker.js',
    'mark.svg',
  ].sort(),
)
assert.equal(
  readFileSync(join(target, 'bridge.js'), 'utf8'),
  readFileSync(join(import.meta.dirname, 'bridge.js'), 'utf8'),
)
assert.equal(
  readFileSync(join(target, 'pine-worker.js'), 'utf8'),
  readFileSync(join(studio, 'pine-runtime.js'), 'utf8') +
    '\n' +
    readFileSync(join(import.meta.dirname, 'pine-worker.js'), 'utf8'),
)
const html = readFileSync(join(target, 'index.html'), 'utf8')
assert.ok(
  html.includes("worker-src 'self'") &&
    html.includes("connect-src 'none'") &&
    html.includes("form-action 'none'") &&
    !html.includes('unsafe-eval'),
)
for (const f of ['LICENSE', 'LICENSES.chromium.html', 'icudtl.dat', 'ffmpeg.dll', 'resources.pak'])
  assert.ok(lstatSync(join(build, f)).size > 0)
console.log(
  'PASS Windows x64 header, version, 7 icons, dependencies, isolated renderer, and file allowlists',
)
let files = 0,
  bytes = 0
function compare(dir) {
  const from = join(studio, dir),
    to = join(target, dir)
  assert.deepEqual(readdirSync(to).sort(), readdirSync(from).sort())
  for (const name of readdirSync(from)) {
    const p = join(to, name)
    const stat = lstatSync(p)
    if (stat.isDirectory()) {
      compare(join(dir, name))
      continue
    }
    assert.ok(stat.isFile() && !stat.isSymbolicLink())
    assert.ok(readFileSync(p).equals(readFileSync(join(from, name))), name)
    files++
    bytes += stat.size
  }
}
compare('media')
console.log('PASS matching media', files, bytes, 'bytes')
for (const name of ['style.css', 'inter.woff2', 'LICENSES.txt', 'mark.svg'])
  assert.deepEqual(readFileSync(join(target, name)), readFileSync(join(studio, name)))
const js = readFileSync(join(target, 'app.js'), 'utf8')
for (const value of [
  'Windows encrypts it',
  'By update',
  'Create limit order',
  'Use drawing distances',
  '1s replay from ticks',
  'Open journal',
  'Ctrl+Shift+Enter',
])
  assert(js.includes(value), value)
for (const v of ['Mac Keychain', 'Ctrl+/Ctrl', 'Ctrl+ / Ctrl']) assert(!js.includes(v), v)
verifyPlayback(build)
const tools = join(build, 'resources', 'tools')
verifyEncoder(tools)
const encoder = readFileSync(join(tools, 'ffmpeg.exe'))
assert.equal(encoder.readUInt16LE(encoder.readUInt32LE(60) + 4), 0x8664)
const catalog = join(build, 'resources', 'catalog')
assert.deepEqual(readdirSync(catalog).sort(), ['History.asar', 'Markets.asar'])
if (process.argv.includes('--personal-history')) {
  for (const [file, index] of [
    ['History.asar', { personalHistory: true }],
    ['Markets.asar', {}],
  ]) {
    const path = join(catalog, file)
    assert.deepEqual(
      listPackage(path).map((member) => member.slice(1)),
      ['index.json'],
    )
    assert.deepEqual(JSON.parse(extractFile(path, 'index.json')), index)
  }
}
verifyCatalogs(catalog)
console.log('PASS Studio, chart controls and Windows x64 encoder')
console.log('Executable SHA-256', createHash('sha256').update(data).digest('hex'))
