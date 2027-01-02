// Fetch only release archives whose digests are pinned by the locked electron package.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const version = require('electron/package.json').version
const checksums = require('electron/checksums.json')
export const root = resolve(import.meta.dirname, '..')
export const work = join(root, 'build', 'windows-test')
const output = process.argv.includes('--personal-history')
  ? join(root, 'build', 'personal')
  : join(root, 'build')
export const studio = join(output, 'Toptick.app', 'Contents', 'Resources', 'Studio')
export const build = join(output, 'Toptick-win32-x64')
export const shellFiles = [
  'entry.cjs',
  'main.cjs',
  'storage.cjs',
  'preload.cjs',
  'weekly.cjs',
  'calendar.cjs',
  'update.cjs',
  'update-menu.cjs',
  'movie.cjs',
  'connection.cjs',
  'key.html',
  'key-preload.cjs',
  'ticks.cjs',
  'tick-worker.cjs',
  'lse-client.cjs',
  'lse-store.cjs',
  'lse-page.cjs',
  'lse-micro.cjs',
]
function verifiedDownload(url, digest) {
  const name = url.split('/').at(-1)
  mkdirSync(work, { recursive: true })
  const file = join(work, name)
  if (!existsSync(file)) {
    execFileSync('curl', [
      '-q',
      '-fsSL',
      '--retry',
      '3',
      '--proto',
      '=https',
      '--proto-redir',
      '=https',
      url,
      '-o',
      file + '.part',
    ])
    renameSync(file + '.part', file)
  }
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== digest) {
    rmSync(file)
    throw Error('Runtime checksum mismatch')
  }
  console.log('Verified', name)
  return file
}
// Only Electron's separate Chromium-branded FFmpeg build may ship.
// Use the exact same Electron version and check the archive and library.
const playbackSHA256 = '22996d33741bc8eeea2417d739d22b73fe810647303c14b5843196268c8ba4d7'
export function verifyPlayback(dest) {
  const dll = join(dest, 'ffmpeg.dll')
  assert(lstatSync(dll).isFile(), 'Expected a separate playback DLL')
  assert.equal(
    createHash('sha256').update(readFileSync(dll)).digest('hex'),
    playbackSHA256,
    'Unexpected playback codec build',
  )
}

export async function runtime(target, dest) {
  const name = `electron-v${version}-${target}.zip`
  if (!checksums[name]) throw Error('Unsupported runtime')
  const file = verifiedDownload(
    `https://github.com/electron/electron/releases/download/v${version}/${name}`,
    checksums[name],
  )
  if (dest) {
    // Both supported build hosts ship libarchive. Use the system binary
    // directly and keep its default path and symlink safety checks enabled.
    const tar =
      process.platform === 'win32'
        ? join(process.env.SystemRoot, 'System32', 'tar.exe')
        : '/usr/bin/tar'
    mkdirSync(dest, { recursive: true })
    const extract = (path, ...args) =>
      execFileSync(tar, [
        '-xf',
        path,
        '-C',
        dest,
        '--no-same-owner',
        '--no-same-permissions',
        ...args,
      ])
    if (target !== 'win32-x64') throw Error('Playback library only verified for Windows x64')
    const library = 'ffmpeg-v' + version + '-' + target + '.zip'
    const player = verifiedDownload(
      'https://github.com/electron/electron/releases/download/v' + version + '/' + library,
      checksums[library],
    )
    extract(file, '--exclude', 'ffmpeg.dll')
    assert(
      !existsSync(join(dest, 'ffmpeg.dll')),
      'Default playback library must stay outside the package',
    )
    extract(player, 'ffmpeg.dll')
    verifyPlayback(dest)
  }
}
// Ship corresponding source and notices with the exact offline encoder in
// Setup, Update and Portable. The pinned manifest is also the file allowlist.
const encoderManifest = '276408d3abb2e437830023a1c9eb092b4ea41f5d5e47741c3fa810877f57ba25'

export function verifyEncoder(dir) {
  function checked(name, digest) {
    const file = join(dir, name)
    assert(lstatSync(file).isFile(), name)
    const data = readFileSync(file)
    assert.equal(createHash('sha256').update(data).digest('hex'), digest, name)
    return data
  }
  assert(lstatSync(dir).isDirectory() && lstatSync(join(dir, 'source')).isDirectory())
  const sums = checked('SHA256SUMS', encoderManifest).toString('utf8')
  const files = ['SHA256SUMS']
  for (const line of sums.trimEnd().split('\n')) {
    const [digest, name] = line.split('  ')
    checked(name, digest)
    files.push(name)
  }
  const actual = readdirSync(dir, { recursive: true }).map((name) => name.replaceAll('\\', '/'))
  assert.deepEqual(actual.sort(), [...files, 'source'].sort(), 'Unexpected encoder contents')
  return files
}

export function encoder(dest) {
  const dir = join(import.meta.dirname, 'encoder')
  const files = verifyEncoder(dir)
  mkdirSync(join(dest, 'source'), { recursive: true })
  for (const name of files) copyFileSync(join(dir, name), join(dest, name))
  verifyEncoder(dest)
}
