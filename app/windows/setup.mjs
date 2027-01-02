// Per-user setup and signed-feed update package. Never upload, sign or change a release channel here.
import './verify.mjs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  createReadStream,
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { join, dirname, relative, sep } from 'node:path'
import { strict as assert } from 'node:assert'
import { build, work } from './runtime.mjs'

const version = JSON.parse(readFileSync(join(build, 'resources', 'app', 'package.json'))).version
assert.match(version, /^\d+\.\d+\.\d+-preview\.\d+$/)
const patch = process.argv.includes('--update')
const output = 'Toptick-' + version + (patch ? '-Update-x64.exe' : '-Setup-x64.exe')
const list = readdirSync(build, { recursive: true }).sort()
const files = [],
  dirs = []
let bytes = 0
for (const name of list) {
  assert(/^[a-zA-Z0-9._ /-]+$/.test(name))
  const info = lstatSync(join(build, name))
  if (info.isDirectory()) dirs.push(name)
  else {
    assert(info.isFile())
    bytes += info.size
    files.push(name)
  }
}
const windowsPath = (path) => path.split(sep).join('\\')
const code = ['!macro Payload']
let folder
// Day files inside both archives are already compressed.
for (const packed of [false, true]) {
  code.push('SetCompress ' + (packed ? 'off' : 'auto'))
  for (const name of files.filter((p) => p.endsWith('.asar') === packed)) {
    const dir = dirname(name)
    if (folder !== dir) {
      folder = dir
      code.push(
        'SetOutPath "$INSTDIR\\Incoming' + (dir === '.' ? '' : '\\' + windowsPath(dir)) + '"',
      )
    }
    code.push('File "' + relative(import.meta.dirname, join(build, name)) + '"')
  }
}
code.push('SetCompress auto', '!macroend', '!macro RemovePayload slot')
const base = '$INSTDIR\\${slot}'
for (const name of [...files, 'Uninstall.exe'])
  code.push('Delete "' + base + '\\' + windowsPath(name) + '"')
for (const dir of dirs.reverse()) code.push('RMDir "' + base + '\\' + windowsPath(dir) + '"')
code.push('RMDir "' + base + '"', '!macroend')
writeFileSync(join(work, 'payload.nsh'), code.join('\n') + '\n')
const local = join(work, 'tooling', 'makensis', '3.13')
const compiler = existsSync(join(local, 'bin', 'makensis'))
  ? join(local, 'bin', 'makensis')
  : 'makensis'
const dest = join(dirname(build), output)
const temp = join(work, output)
execFileSync(
  compiler,
  [
    '-V3',
    ...(patch ? ['-DUPDATE_ONLY'] : []),
    '-DVERSION=' + version,
    '-DNUMERIC=' + version.replace('-preview.', '.'),
    '-DSIZE_KB=' + Math.ceil(bytes / 1024),
    '-DOUTPUT=' + temp,
    join(import.meta.dirname, 'setup.nsi'),
  ],
  {
    stdio: 'inherit',
    env:
      compiler === 'makensis'
        ? process.env
        : { ...process.env, NSISDIR: join(local, 'share', 'nsis') },
  },
)
assert(lstatSync(temp).size < 2 ** 31, 'Setup exceeds the NSIS size limit')
const hash = createHash('sha256')
for await (const chunk of createReadStream(temp)) hash.update(chunk)
renameSync(temp, dest)
writeFileSync(dest + '.sha256', hash.digest('hex') + '  ' + output + '\n')
console.log('Windows build', dest)
