const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  appendFileSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

test('stage the x64 offline encoder with corresponding source and fail closed on drift', async (t) => {
  const { encoder, verifyEncoder } = await import('../runtime.mjs')
  const root = mkdtempSync(join(tmpdir(), 'Offline encoder '))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const tools = join(root, 'resources', 'tools')
  encoder(tools)
  const files = verifyEncoder(tools)
  const exe = readFileSync(join(tools, 'ffmpeg.exe'))
  const header = exe.readUInt32LE(60)
  assert.equal(exe.toString('latin1', 0, 2), 'MZ')
  assert.equal(exe.readUInt32LE(header), 0x4550)
  assert.equal(exe.readUInt16LE(header + 4), 0x8664)
  assert.equal(exe.readUInt32LE(header + 8), 0, 'deterministic PE timestamp')
  for (const option of [
    '--disable-network',
    '--disable-autodetect',
    '--disable-gpl',
    '--disable-version3',
    '--disable-nonfree',
    '--enable-mediafoundation',
    'LGPL version 2.1 or later',
    "--enable-encoder='h264_mf,aac_mf'",
    "--enable-decoder='mjpeg,pcm_s16le'",
    "--enable-protocol='file,pipe'",
  ])
    assert(exe.includes(option), option)
  assert(!exe.includes('--enable-nonfree'))
  assert(!exe.includes('/Users/'))
  assert(files.includes('source/build.sh'))
  assert(files.some((name) => /^source\/ffmpeg-.+\.tar\.xz$/.test(name)))
  assert(!files.some((name) => name.includes('x264')))
  for (const flag of ['--enable-gpl', '--enable-libx264', '--enable-nonfree', '--enable-version3'])
    assert(!exe.includes(flag))
  assert.match(
    readFileSync(join(tools, 'FFmpeg-LICENSE.txt'), 'utf8'),
    /Version 2.1, February 1999/,
  )

  for (const file of files) {
    const path = join(tools, file)
    appendFileSync(path, 'changed')
    assert.throws(
      () => verifyEncoder(tools),
      (error) => error.code === 'ERR_ASSERTION' && error.message.startsWith(file),
    )
    copyFileSync(join(__dirname, '..', 'encoder', file), path)
  }
  writeFileSync(join(tools, 'source', 'extra.txt'), 'unexpected')
  assert.throws(() => verifyEncoder(tools), /Unexpected encoder contents/)
  rmSync(join(tools, 'source'), { recursive: true })
  assert.throws(() => verifyEncoder(tools), /ENOENT/)
})

test('reject a missing or unreviewed playback DLL before packaging', async (t) => {
  const { verifyPlayback } = await import('../runtime.mjs')
  const root = mkdtempSync(join(tmpdir(), 'Playback DLL '))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  assert.throws(() => verifyPlayback(root), /ENOENT/)
  writeFileSync(join(root, 'ffmpeg.dll'), 'unapproved playback binary')
  assert.throws(() => verifyPlayback(root), /Unexpected playback codec build/)
})

test('setup and portable require matching source, credits and media notices', () => {
  const read = (file) => readFileSync(join(__dirname, '..', file), 'utf8')
  const setup = read('setup.nsi').replaceAll('\\', '/')
  const portable = read('portable/release.go')
  for (const name of [
    'resources/app/Toptick-source.zip',
    'resources/app/Studio/LICENSES.txt',
    'resources/app/Studio/media/Car-Credits.txt',
    'resources/tools/FFmpeg-LICENSE.txt',
    'resources/tools/source/ffmpeg-9.1.tar.xz',
    'resources/tools/source/build.sh',
    'LICENSES.chromium.html',
    'ffmpeg.dll',
  ]) {
    assert.ok(setup.includes('/' + name + '" 0 ${onFailure}'), name)
    assert.ok(portable.includes('"' + name + '"'), name)
  }
})
