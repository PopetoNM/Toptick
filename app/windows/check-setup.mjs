import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  lstatSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { build, work } from './runtime.mjs'

const { version } = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json')))
const patch = process.argv.includes('--update')
const name = 'Toptick-' + version + (patch ? '-Update-x64.exe' : '-Setup-x64.exe')
const installer = join(dirname(build), name)
async function hash(path) {
  const digest = createHash('sha256')
  for await (const b of createReadStream(path)) digest.update(b)
  return digest.digest('hex')
}
assert.equal(
  readFileSync(installer + '.sha256', 'utf8').trim(),
  (await hash(installer)) + '  ' + name,
)
const local = join(work, 'tooling', 'sevenzip', '26.06_1', 'libexec', '7zz')
const temp = mkdtempSync(join(work, 'setup-check-'))
try {
  execFileSync(existsSync(local) ? local : '7zz', ['x', '-y', '-o' + temp, installer], {
    stdio: 'inherit',
  })
  const source = join(temp, 'Incoming')
  const all = readdirSync(build, { recursive: true })
    .sort()
  const unpacked = readdirSync(source, { recursive: true }).sort()
  assert.deepEqual(unpacked, [...all, 'Uninstall.exe'].sort())
  assert.equal(readFileSync(join(source, 'Uninstall.exe')).toString('ascii', 0, 2), 'MZ')
  let files = 0,
    bytes = 0
  for (const name of all) {
    const from = join(build, name)
    const file = lstatSync(from)
    if (file.isDirectory()) continue
    const dest = join(source, name)
    assert.ok(file.isFile() && lstatSync(dest).isFile())
    assert.equal(await hash(dest), await hash(from), name)
    files++
    bytes += file.size
  }
  console.log(
    'PASS installer SHA-256, uninstall executable and',
    files,
    'matching files,',
    bytes,
    'bytes',
  )
} finally {
  rmSync(temp, { recursive: true, force: true })
}
