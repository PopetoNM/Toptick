import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { strict as assert } from 'node:assert'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'
import {
  runtime,
  root,
  studio,
  work,
  build,
  encoder,
  verifyEncoder,
  verifyPlayback,
  shellFiles,
} from './runtime.mjs'
import { packCatalogs, verifyCatalogs } from './catalog.mjs'

const source = import.meta.dirname
const stage = join(work, 'staging')
const app = join(stage, 'resources', 'app'),
  target = join(app, 'Studio')
const meta = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
function patchIcon() {
  const bin = join(stage, 'electron.exe')
  const exe = NtExecutable.from(readFileSync(bin), { ignoreCert: true })
  const res = NtExecutableResource.from(exe)
  const icons = [16, 24, 32, 48, 64, 128, 256].map((n) => {
    const f = join(work, 'app-' + n + '.png')
    execFileSync('sips', [
      '-z',
      String(n),
      String(n),
      join(root, 'brand', 'avatar.png'),
      '--out',
      f,
    ])
    return Data.RawIconItem.from(readFileSync(f), n, n, 32)
  })
  const ico = new Data.IconFile()
  ico.icons = icons.map((data) => ({ data }))
  writeFileSync(join(work, 'Toptick.ico'), Buffer.from(ico.generate()))
  const group = Resource.IconGroupEntry.fromEntries(res.entries)[0]
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons)
  const vi = Resource.VersionInfo.fromEntries(res.entries)[0]
  const numericVersion = meta.version.replace('-preview.', '.')
  vi.setFileVersion(numericVersion, 1033)
  vi.setProductVersion(numericVersion, 1033)
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      ProductVersion: meta.version,
      FileDescription: 'Toptick • Windows preview',
      ProductName: 'Toptick',
      CompanyName: 'Plamen',
      OriginalFilename: 'Toptick.exe',
      InternalName: 'Toptick',
      LegalCopyright: 'Toptick • Chromium and Electron notices included',
    },
  )
  vi.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  writeFileSync(join(stage, 'Toptick.exe'), Buffer.from(exe.generate()))
  rmSync(bin)
}
function studioFiles() {
  mkdirSync(target, { recursive: true })
  const archive = join(studio, '..', 'Toptick-source.zip')
  execFileSync('python3', [join(root, 'scripts', 'source.py'), '--verify', archive])
  copyFileSync(archive, join(app, 'Toptick-source.zip'))
  for (const f of shellFiles) copyFileSync(join(source, f), join(app, f))
  const { devDependencies, scripts, ...manifest } = meta
  writeFileSync(join(app, 'package.json'), JSON.stringify(manifest, null, 2))
  for (const f of ['style.css', 'inter.woff2', 'LICENSES.txt', 'mark.svg'])
    copyFileSync(join(studio, f), join(target, f))
  cpSync(join(studio, 'media'), join(target, 'media'), { recursive: true })
  const read = (f) => readFileSync(join(studio, f), 'utf8')
  const html = read('index.html')
    .replace("frame-src 'none'", "worker-src 'self'; frame-src 'none'")
    .replace(
      '<script src="app.js">',
      '<script src="bridge.js"></script>\n    <script src="app.js">',
    )
  assert(html.includes('bridge.js'))
  writeFileSync(join(target, 'index.html'), html)
  copyFileSync(join(source, 'bridge.js'), join(target, 'bridge.js'))
  writeFileSync(
    join(target, 'pine-worker.js'),
    read('pine-runtime.js') + '\n' + readFileSync(join(source, 'pine-worker.js'), 'utf8'),
  )
  // esbuild uses Unicode escapes in the minified bundle.
  const js = read('app.js')
    .replaceAll('It stays in Mac Keychain.', 'Windows encrypts it for this account.')
    .replace(/(?:\\u2318|⌘)V or Ctrl\+V/gi, 'Ctrl+V')
    .replace(/(?:\\u2318|⌘)\s*\/\s*Ctrl\s*\+?\s*/gi, 'Ctrl+')
    .replace(/Ctrl\+Shift Enter/g, 'Ctrl+Shift+Enter')
    .replace(/(?:\\u2318|⌘) Enter/gi, 'Ctrl+Enter')
    .replace(/(?:\\u2318|⌘)/gi, 'Ctrl+')
    .replace(/(?:\\u2325|⌥)/gi, 'Alt+')
    .replace(/(?:\\u21e7|⇧)/gi, 'Shift+')
  writeFileSync(join(target, 'app.js'), js)
}
const refresh = process.argv.includes('--refresh-shell')
const catalogs = join(stage, 'resources', 'catalog')
const destination = refresh ? join(build, 'resources', 'app') : build
rmSync(stage, { recursive: true, force: true })
studioFiles()
if (refresh) {
  const prior = JSON.parse(readFileSync(join(destination, 'package.json')))
  assert.equal(prior.version, meta.version, 'Version changed. Run a full stage.')
  verifyPlayback(build)
  verifyEncoder(join(build, 'resources', 'tools'))
  verifyCatalogs(join(build, 'resources', 'catalog'))
} else {
  await runtime('win32-x64', stage)
  rmSync(join(stage, 'resources', 'default_app.asar'))
  patchIcon()
  encoder(join(stage, 'resources', 'tools'))
  await packCatalogs(catalogs)
  verifyCatalogs(catalogs)
}
// Only replace prior Windows development output after complete staging.
const previous = join(work, 'previous-stage')
assert(!existsSync(previous), 'Preserve previous-stage before retrying')
if (existsSync(destination)) {
  const prior = JSON.parse(
    readFileSync(
      refresh
        ? join(destination, 'package.json')
        : join(destination, 'resources', 'app', 'package.json'),
    ),
  )
  assert.equal(prior.name, meta.name)
  renameSync(destination, previous)
}
try {
  renameSync(refresh ? app : stage, destination)
} catch (error) {
  if (existsSync(previous)) renameSync(previous, destination)
  throw error
}
rmSync(previous, { recursive: true, force: true })
rmSync(stage, { recursive: true, force: true })
console.log('Local only', join(build, 'Toptick.exe'))
