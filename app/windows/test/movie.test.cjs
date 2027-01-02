const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { movie } = require('../movie.cjs')

function fixture(t, choose = () => assert.fail('Unexpected save dialog')) {
  const studio = mkdtempSync(join(tmpdir(), 'Trade card test '))
  const api = movie({ studio, ffmpeg: join(studio, 'missing.exe'), choose })
  t.after(async () => {
    await api.dispose()
    rmSync(studio, { recursive: true, force: true })
  })
  return { ...api, studio }
}
const image = {
  action: 'image',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
}
const begin = { action: 'begin', width: 1080, height: 1080, seconds: 6 }

test('reads only bundled JPEG and MP3 leaf names below the native size limit', async (t) => {
  const { handle, studio } = fixture(t)
  const media = join(studio, 'media')
  const asset = (folder, file) => handle({ action: 'asset', folder, file })
  for (const [folder, file] of [
    ['garage-a', '911-Turbo_1.jpg'],
    ['garage-b', 'b'.repeat(96) + '.jpg'],
    ['soundtracks', '123.mp3'],
  ]) {
    mkdirSync(join(media, folder), { recursive: true })
    const bytes = Buffer.from([255, 7, 85, 0, 3])
    writeFileSync(join(media, folder, file), bytes)
    assert.equal(await asset(folder, file), bytes.toString('base64'))
  }
  for (const bad of [
    null,
    1,
    {},
    '',
    'abc.png',
    'a.JPG',
    '../a.jpg',
    'a\\b.jpg',
    '/a.jpg',
    'NUL.jpg',
    'a.jpg:stream',
    'sound.mp3\n',
    '.a.jpg',
    'b'.repeat(97) + '.jpg',
  ])
    await assert.rejects(asset('garage-a', bad), /Unknown media/)
  for (const folder of [null, 'garage-a/..', 'Garage-a', 'images'])
    await assert.rejects(asset(folder, '911-Turbo_1.jpg'), /Unknown media/)
  const large = join(media, 'garage-a', 'large.jpg')
  writeFileSync(large, '')
  truncateSync(large, 8_000_000)
  mkdirSync(join(media, 'garage-a', 'directory.jpg'))
  for (const file of ['large.jpg', 'missing.jpg', 'directory.jpg'])
    await assert.rejects(asset('garage-a', file), /Unavailable media/)
})

test('rejects linked directories and files', async (t) => {
  const { handle, studio } = fixture(t)
  const outside = join(studio, 'outside')
  const media = join(studio, 'media')
  mkdirSync(outside)
  mkdirSync(media)
  writeFileSync(join(outside, 'a.jpg'), 'external')
  symlinkSync(outside, join(media, 'garage-a'), 'junction')
  await assert.rejects(
    handle({ action: 'asset', folder: 'garage-a', file: 'a.jpg' }),
    /Unavailable/,
  )
  if (process.platform !== 'win32') {
    mkdirSync(join(media, 'garage-b'))
    symlinkSync(join(outside, 'a.jpg'), join(media, 'garage-b', 'a.jpg'))
    await assert.rejects(
      handle({ action: 'asset', folder: 'garage-b', file: 'a.jpg' }),
      /Unavailable/,
    )
  }
})

test('PNG save replaces only the chosen file and never leaves partial output', async (t) => {
  let destination = null
  const { handle, studio } = fixture(t, async (ext) => {
    assert.equal(ext, 'png')
    return destination
  })
  const output = join(studio, 'trade.PNG')
  writeFileSync(output, 'keep')
  assert.equal(await handle({ ...image, path: output }), 'cancelled')
  for (destination of ['relative.png', '//server/share/file.png', join(studio, 'bad.mp4')])
    await assert.rejects(handle(image), /save location/)
  assert.equal(readFileSync(output, 'utf8'), 'keep')
  destination = output
  assert.equal(await handle(image), 'saved')
  assert.deepEqual(readFileSync(output), Buffer.from(image.data, 'base64'))
  destination = join(studio, 'folder.png')
  mkdirSync(destination)
  await assert.rejects(handle(image))
  assert.deepEqual(readdirSync(studio).sort(), ['folder.png', 'trade.PNG'])
})

test('invalid images and noncanonical or oversized base64 are rejected before selection', async (t) => {
  const { handle } = fixture(t)
  for (const data of [
    '',
    undefined,
    null,
    1,
    '!!!!',
    image.data + '====',
    image.data + '\n',
    'A'.repeat(18_000_004),
  ])
    await assert.rejects(handle({ ...image, data }), /Invalid media/)
  await assert.rejects(handle({ ...image, data: 'QUJD' }), /Invalid PNG/)
})

test('busy requests cannot replace a save in progress, and disposal invalidates its result', async (t) => {
  let resolve
  const { studio, handle, dispose } = fixture(
    t,
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const active = handle(image)
  await assert.rejects(handle(image), /busy/)
  await dispose()
  resolve(join(studio, 'late.png'))
  assert.equal(await active, 'cancelled')
  assert.deepEqual(readdirSync(studio), [])
  await assert.rejects(handle(image), /unavailable/)
})

test('invalid operations, formats, out-of-order frames, and unavailable encoders fail safely', async (t) => {
  const { handle, studio } = fixture(t)
  for (const payload of [null, {}, { action: 'testMovie' }, { action: 'save' }])
    await assert.rejects(handle(payload), /Unknown export/)
  for (const bad of [
    { width: '1080' },
    { width: 1920, height: 1920 },
    { seconds: '9' },
    { seconds: 0 },
    { seconds: 8 },
    { seconds: 12.01 },
    { height: 1079 },
  ])
    await assert.rejects(handle({ ...begin, ...bad }), /dimensions/)
  for (const action of ['frame', 'finish']) await assert.rejects(handle({ action }), /No current/)
  assert.equal(await handle({ action: 'cancel' }), 'ok')
  await assert.rejects(handle(begin), /encoder unavailable/)
  for (const ffmpeg of [null, 'ffmpeg', '//server/share/ffmpeg.exe'])
    await assert.rejects(movie({ studio, ffmpeg }).handle(begin), /encoder unavailable/)
})
