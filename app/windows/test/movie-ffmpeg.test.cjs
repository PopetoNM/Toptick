const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { movie } = require('../movie.cjs')

// The shipped encoder deliberately excludes lavfi, JPEG encoding and ffprobe.
// Keep independent local QA tools for fixture generation and output validation.
const full =
  process.env.TOPTICK_TEST_FFMPEG ||
  ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find(existsSync)
const ffmpeg = process.env.TOPTICK_FFMPEG || full
const fixtures = full || ffmpeg
const ffprobe =
  process.env.TOPTICK_FFPROBE ||
  (fixtures && join(dirname(fixtures), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'))
const integration = { skip: !ffmpeg && 'Set TOPTICK_FFMPEG to the local executable.' }
const begin = { action: 'begin', width: 1080, height: 1080, seconds: 6 }

function fixture(t, choose) {
  const dir = mkdtempSync(join(tmpdir(), 'Trade movie test '))
  const key = process.platform === 'win32' ? 'TEMP' : 'TMPDIR'
  const before = process.env[key]
  process.env[key] = dir
  const output = join(dir, 'Търговия #1.mp4')
  const api = movie({
    studio: dir,
    ffmpeg,
    // Test the same two-pass I/O on Mac with a local test encoder. Only
    // Windows runs exercise Media Foundation, using the product defaults.
    ...(process.platform !== 'win32' && {
      codecs: {
        video: ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'],
        audio: ['-c:a', 'aac', '-ar', '44100'],
      },
    }),
    choose:
      choose ||
      (async (ext) => {
        assert.equal(ext, 'mp4')
        return output
      }),
  })
  t.after(async () => {
    if (before === undefined) delete process.env[key]
    else process.env[key] = before
    await api.dispose()
    rmSync(dir, { recursive: true, force: true })
  })
  return { ...api, dir, output }
}

function frame({ width, height }, color = 'red') {
  const data = execFileSync(
    fixtures,
    [
      '-nostdin',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=${color}:s=${width}x${height}`,
      '-frames:v',
      '1',
      '-c:v',
      'mjpeg',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { windowsHide: true },
  )
  return { action: 'frame', data: data.toString('base64') }
}

async function record(handle, options) {
  const red = frame(options),
    blue = frame(options, 'blue')
  assert.equal(await handle(options), 'ok')
  for (let i = 0; i < options.seconds * 24; ++i)
    assert.equal(await handle(i < options.seconds * 12 ? red : blue), 'ok')
}

const matrix = process.env.TOPTICK_MOVIE_MATRIX === '1'
if (matrix) {
  assert(ffmpeg && existsSync(ffmpeg), 'Set TOPTICK_FFMPEG to the encoder under test.')
  assert(existsSync(ffprobe), 'Set TOPTICK_FFPROBE to an independent local ffprobe.')
}
const sizes = [begin, { ...begin, height: 1920 }, { ...begin, width: 1920 }]
const cases = matrix
  ? sizes.flatMap((size) =>
      [6, 9, 12].flatMap((seconds) => [false, true].map((audio) => [{ ...size, seconds }, audio])),
    )
  : sizes.map((size, i) => [{ ...size, seconds: 6 + 3 * i }, i > 0])

// Decode every frame, then verify the red/blue transition. Distinct test
// frequencies check that both AAC channels survive without a swap or downmix.
function checkDecoded(output, frames, withAudio) {
  const decode = (...args) =>
    execFileSync(
      fixtures,
      ['-nostdin', '-v', 'error', '-xerror', '-i', output, ...args, 'pipe:1'],
      { windowsHide: true },
    )
  const rgb = decode('-an', '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo')
  assert.equal(rgb.length, frames * 3)
  for (let i = 0; i < frames; i++) {
    const red = rgb[i * 3]
    const blue = rgb[i * 3 + 2]
    assert(i < frames / 2 ? red > 200 && blue < 60 : blue > 200 && red < 60)
  }
  if (!withAudio) return
  const audio = decode('-vn', '-ss', '1', '-t', '1', '-f', 's16le')
  assert.equal(audio.length, 44100 * 4)
  for (const [offset, hz] of [
    [0, 440],
    [2, 880],
  ]) {
    let cycles = 0
    for (let i = offset + 4; i < audio.length; i += 4)
      if (audio.readInt16LE(i - 4) <= 0 && audio.readInt16LE(i) > 0) cycles++
    assert(Math.abs(cycles - hz) < 3, `expected ${hz} Hz, got ${cycles}`)
  }
}

for (const [options, withAudio] of cases) {
  test(
    `encodes ${options.width}x${options.height} ${options.seconds * 24} H.264 frames ${withAudio ? 'with stereo AAC' : 'without sound'}`,
    integration,
    async (t) => {
      const { handle, output, dir } = fixture(t)
      const finish = { action: 'finish' }
      if (withAudio) {
        const { musicWav } = await import('../../src/trade-reel.js')
        const rate = 44100
        const tone = (hz) =>
          Float32Array.from(
            { length: rate * options.seconds },
            (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate),
          )
        finish.audio = Buffer.from(musicWav({ left: tone(440), right: tone(880), rate })).toString(
          'base64',
        )
      }
      writeFileSync(output, 'previous')
      await record(handle, options)
      assert.equal(readFileSync(output, 'utf8'), 'previous')
      assert.equal(await handle(finish), 'saved')
      assert.deepEqual(readdirSync(dir), ['Търговия #1.mp4'])
      const mp4 = readFileSync(output)
      assert.equal(mp4.toString('ascii', 4, 8), 'ftyp')
      assert.ok(mp4.indexOf('moov') > 0 && mp4.indexOf('moov') < mp4.indexOf('mdat'))
      if (matrix) checkDecoded(output, options.seconds * 24, withAudio)
      if (existsSync(ffprobe)) {
        const { streams } = JSON.parse(
          execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', output], {
            windowsHide: true,
          }),
        )
        assert.deepEqual(
          streams.map((s) => s.codec_name),
          withAudio ? ['h264', 'aac'] : ['h264'],
        )
        const [video, audio] = streams
        assert.equal(video.width, options.width)
        assert.equal(video.height, options.height)
        assert.equal(video.pix_fmt, 'yuv420p')
        assert.equal(video.color_space, 'bt709')
        assert.equal(video.color_range, 'tv')
        assert.equal(video.avg_frame_rate, '24/1')
        assert.equal(Number(video.nb_frames), options.seconds * 24)
        assert.equal(Number(video.duration), options.seconds)
        if (withAudio) {
          assert.equal(audio.channels, 2)
          assert.equal(Number(audio.sample_rate), 44100)
          assert.ok(Math.abs(Number(audio.duration) - options.seconds) < 0.03)
        }
      }
    },
  )
}

test(
  'rejects malformed, oversized, repeated and wrong-size frames and resets the job',
  integration,
  async (t) => {
    const { handle, dir } = fixture(t)
    const single = Buffer.from(frame(begin).data, 'base64')
    const bad = [
      { action: 'frame', data: '+/=' },
      { action: 'frame', data: 'A'.repeat(8_000_004) },
      { action: 'frame', data: single.subarray(0, -2).toString('base64') },
      { action: 'frame', data: Buffer.concat([single, single]).toString('base64') },
      frame({ ...begin, width: 1920 }),
      { action: 'finish' },
    ]
    for (const payload of bad) {
      await handle(begin)
      await assert.rejects(handle(payload), /Invalid media|decoded|Incomplete/)
      await assert.rejects(handle({ action: 'finish' }), /No current/)
      assert.deepEqual(readdirSync(dir), [])
    }
  },
)

test(
  'cancel and dispose stop the encoder and remove incomplete recordings',
  integration,
  async (t) => {
    const { handle, dir, dispose } = fixture(t)
    for (const options of [
      { ...begin, width: 1920, seconds: 9 },
      { ...begin, height: 1920, seconds: 12 },
    ]) {
      assert.equal(await handle(options), 'ok')
      assert.equal(await handle(frame(options)), 'ok')
      assert.equal(readdirSync(dir).length, 1)
      assert.equal(await handle({ action: 'cancel' }), 'ok')
      assert.deepEqual(readdirSync(dir), [])
    }
    await handle(begin)
    await dispose()
    assert.deepEqual(readdirSync(dir), [])
    await assert.rejects(handle(begin), /unavailable/)
  },
)

test(
  'disposing during finish interrupts FFmpeg before the save prompt',
  integration,
  async (t) => {
    const { handle, dispose, dir } = fixture(t, () => assert.fail('Unexpected save dialog'))
    await record(handle, begin)
    const finishing = handle({ action: 'finish' })
    await dispose()
    assert.equal(await finishing, 'cancelled')
    assert.deepEqual(readdirSync(dir), [])
  },
)

test('a failed or cancelled finish never changes the previous export', integration, async (t) => {
  let dialogs = 0
  const { handle, dir, output } = fixture(t, async () => {
    dialogs++
    return null
  })
  writeFileSync(output, 'keep')
  const { musicWav } = await import('../../src/trade-reel.js')
  const short = new Float32Array(44100)
  const audio = Buffer.from(musicWav({ left: short, right: short, rate: 44100 })).toString(
    'base64',
  )
  const pcm = new Float32Array(44100 * begin.seconds)
  const broken = Buffer.from(musicWav({ left: pcm, right: pcm, rate: 44100 }))
  broken.writeUInt16LE(0xffff, 20)
  for (const [payload, error] of [
    [frame(begin), /Too many/],
    [{ action: 'finish', audio: 'QUJD' }, /Invalid WAV/],
    [{ action: 'finish', audio }, /Invalid WAV/],
    [{ action: 'finish', audio: 'A'.repeat(50_000_004) }, /Invalid media/],
    [{ action: 'finish', audio: broken.toString('base64') }, /Audio export failed/],
    [{ action: 'finish' }, null],
  ]) {
    await record(handle, begin)
    if (error) await assert.rejects(handle(payload), error)
    else assert.equal(await handle(payload), 'cancelled')
    assert.deepEqual(readdirSync(dir), ['Търговия #1.mp4'])
    assert.equal(readFileSync(output, 'utf8'), 'keep')
  }
  assert.equal(dialogs, 1)
})
