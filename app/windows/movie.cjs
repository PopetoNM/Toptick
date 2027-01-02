// Companion to native/TradeMovie.swift. Only the host supplies paths.
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { constants, mkdtempSync, renameSync } = require('node:fs')
const { copyFile, lstat, readFile, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { dirname, extname, isAbsolute, join } = require('node:path')

const fps = 24
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const endJpeg = Buffer.from([0xff, 0xd9])

function local(file) {
  return (
    typeof file === 'string' &&
    isAbsolute(file) &&
    !/^[\\/]{2}/.test(file) &&
    (process.platform !== 'win32' || /^[A-Za-z]:[\\/][^:]+$/.test(file))
  )
}

async function asset(studio, { folder, file }) {
  if (
    !['garage-a', 'garage-b', 'soundtracks'].includes(folder) ||
    typeof file !== 'string' ||
    file.length > 100 ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]*\.(jpg|mp3)$/.test(file) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(file)
  )
    throw Error('Unknown media selection.')
  const media = join(studio, 'media'),
    section = join(media, folder),
    path = join(section, file)
  try {
    // lstat also excludes symbolic links and Windows directory junctions.
    if (!(await lstat(media)).isDirectory() || !(await lstat(section)).isDirectory()) throw Error()
    const stat = await lstat(path)
    if (!stat.isFile() || !stat.size || stat.size >= 8_000_000) throw Error()
    const data = await readFile(path)
    if (data.length !== stat.size) throw Error()
    return data.toString('base64')
  } catch {
    throw Error('Unavailable media.')
  }
}

function bytes(text, limit) {
  // Buffer.from alone silently ignores invalid characters and trailing input.
  if (typeof text === 'string' && text.length && text.length <= limit && text.length % 4 === 0) {
    const data = Buffer.from(text, 'base64')
    if (data.toString('base64') === text) return data
  }
  throw Error('Invalid media or frame too large.')
}

// Check the JPEG frame header before passing a single canvas image to the decoder.
function validFrame(data, { width, height }) {
  if (data[0] !== 0xff || data[1] !== 0xd8) return false
  let sized = false
  for (let i = 2; i + 4 < data.length; ) {
    if (data[i++] !== 0xff) return false
    const marker = data[i++]
    const size = data.readUInt16BE(i)
    if (size < 2 || i + size >= data.length) return false
    if (marker === 0xc0 || marker === 0xc2) {
      if (
        sized ||
        size < 8 ||
        data.readUInt16BE(i + 3) !== height ||
        data.readUInt16BE(i + 5) !== width
      )
        return false
      sized = true
    }
    if (marker === 0xda)
      return (
        sized && i + size < data.length - 2 && data.indexOf(endJpeg, i + size) === data.length - 2
      )
    i += size
  }
  return false
}

function wav(text, seconds) {
  const data = bytes(text, 50_000_000)
  if (
    data.length < 44 ||
    data.toString('latin1', 0, 4) !== 'RIFF' ||
    data.readUInt32LE(4) !== data.length - 8 ||
    data.toString('latin1', 8, 12) !== 'WAVE'
  )
    throw Error('Invalid WAV.')
  // musicWav supplies a full-length PCM track. Honor extra RIFF chunks, but
  // don't let a truncated or empty data chunk silently produce a silent MP4.
  let bytesPerSecond = 0
  for (let i = 12; i + 8 <= data.length; ) {
    const type = data.toString('latin1', i, i + 4)
    const size = data.readUInt32LE(i + 4)
    i += 8
    if (i + size > data.length) break
    if (type === 'fmt ' && size >= 16) bytesPerSecond = data.readUInt32LE(i + 8)
    if (type === 'data') {
      if (bytesPerSecond && size >= bytesPerSecond * seconds) return data
      break
    }
    i += size + (size % 2)
  }
  throw Error('Invalid WAV.')
}

// Encode while frames arrive. A second pass only copies the video and adds AAC
// when the renderer supplies its finished soundtrack.
function encoder(ffmpeg, cwd, args, output) {
  const child = spawn(
    ffmpeg,
    [
      '-nostdin',
      '-loglevel',
      'error',
      '-xerror',
      '-progress',
      'pipe:1',
      ...args,
      '-map_metadata',
      '-1',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      output,
    ],
    { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
  )
  let progress = '',
    failed = false
  child.stdout.on('data', (data) => {
    progress = (progress + data).slice(-4096)
  })
  const closed = new Promise((resolve) => child.once('close', resolve))
  function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    return closed
  }
  function fail() {
    failed = true
    stop()
  }
  child.on('error', () => {
    failed = true
  })
  child.stdin.on('error', fail)
  return {
    ready: once(child, 'spawn').catch(() => {
      throw Error('Video encoder unavailable.')
    }),
    stop,
    async write(data) {
      const timer = setTimeout(fail, 10_000)
      try {
        const error = await new Promise((resolve) => child.stdin.write(data, resolve))
        if (error || failed) throw Error('Could not write frame.')
      } finally {
        clearTimeout(timer)
      }
    },
    async finish(frames, audio) {
      const timer = setTimeout(fail, 60_000)
      try {
        child.stdin.end(audio)
        const code = await closed
        const count = [...progress.matchAll(/^frame= *(\d+)$/gm)].at(-1)
        if (failed || code !== 0 || Number(count?.[1]) !== frames)
          throw Error(audio ? 'Audio export failed.' : 'Video encoding failed.')
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

// The host owns these switches. IPC requests can only supply frames and audio.
// Windows N editions may need the optional Media Feature Pack.
const systemCodecs = {
  video: ['-c:v', 'h264_mf', '-pix_fmt', 'nv12'],
  audio: ['-c:a', 'aac_mf', '-ar', '44100'],
}

function movie({ studio, ffmpeg, choose, codecs = systemCodecs }) {
  let job,
    busy = false,
    disposed = false,
    interrupted = false

  async function reset() {
    const current = job
    job = null
    if (!current) return
    await current.encoder?.stop()
    await rm(current.dir, { recursive: true, force: true, maxRetries: 3 })
  }

  async function save(ext, source) {
    if (interrupted) return 'cancelled'
    const target = await choose(ext)
    if (interrupted || target === null) return 'cancelled'
    if (!local(target) || extname(target).toLowerCase() !== '.' + ext)
      throw Error('Invalid save location.')
    // Stage alongside the chosen file so the rename also works across drives.
    const part = join(dirname(target), '.' + randomUUID() + '.tmp')
    try {
      if (ext === 'png') await writeFile(part, source, { flag: 'wx', mode: 0o600, flush: true })
      else await copyFile(source, part, constants.COPYFILE_EXCL)
      if (interrupted) return 'cancelled'
      renameSync(part, target)
      return 'saved'
    } finally {
      await rm(part, { force: true })
    }
  }

  async function run(payload) {
    switch (payload?.action) {
      case 'asset':
        return asset(studio, payload)
      case 'image': {
        const data = bytes(payload.data, 18_000_000)
        if (!data.subarray(0, png.length).equals(png)) throw Error('Invalid PNG.')
        return save('png', data)
      }
      case 'begin': {
        const { width, height, seconds } = payload
        if (
          ![6, 9, 12].includes(seconds) ||
          !(
            (width === 1080 && [1080, 1920].includes(height)) ||
            (width === 1920 && height === 1080)
          )
        )
          throw Error('Unsupported movie dimensions.')
        if (!local(ffmpeg)) throw Error('Video encoder unavailable.')
        if (job) await reset()
        if (interrupted) return 'cancelled'
        const dir = mkdtempSync(join(tmpdir(), 'Toptick-movie-'))
        job = { width, height, seconds, dir, frames: 0 }
        job.encoder = encoder(
          ffmpeg,
          dir,
          [
            '-protocol_whitelist',
            'pipe',
            '-f',
            'image2pipe',
            '-framerate',
            String(fps),
            '-c:v',
            'mjpeg',
            // The decoder also counts stride and alignment padding.
            '-max_pixels',
            String((width + 128) * (height + 128)),
            '-err_detect',
            'explode',
            '-noautorotate',
            '-i',
            'pipe:0',
            '-an',
            ...codecs.video,
            '-vf',
            'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709',
            '-colorspace',
            'bt709',
            '-color_range',
            'tv',
            '-b:v',
            '6000000',
            '-g',
            '48',
          ],
          'silent.mp4',
        )
        await job.encoder.ready
        return 'ok'
      }
      case 'frame': {
        const current = job
        if (!current) throw Error('No current export.')
        if (current.frames >= current.seconds * fps) throw Error('Too many frames.')
        const data = bytes(payload.data, 8_000_000)
        if (!validFrame(data, current)) throw Error('The frame could not be decoded.')
        await current.encoder.write(data)
        current.frames++
        return 'ok'
      }
      case 'finish': {
        const current = job
        if (!current) throw Error('No current export.')
        const { frames, seconds, dir } = current
        if (frames !== seconds * fps) throw Error('Incomplete recording.')
        const audio = payload.audio === undefined ? undefined : wav(payload.audio, seconds)
        await current.encoder.finish(frames)
        if (audio && !interrupted) {
          current.encoder = encoder(
            ffmpeg,
            dir,
            [
              '-protocol_whitelist',
              'file',
              '-f',
              'mp4',
              '-i',
              'silent.mp4',
              '-protocol_whitelist',
              'pipe',
              '-f',
              'wav',
              '-i',
              'pipe:0',
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-c:v',
              'copy',
              ...codecs.audio,
              '-ac',
              '2',
              '-b:a',
              '192k',
              '-t',
              String(seconds),
            ],
            'card.mp4',
          )
          await current.encoder.ready
          await current.encoder.finish(frames, audio)
        }
        const result = await save('mp4', join(dir, audio ? 'card.mp4' : 'silent.mp4'))
        await reset()
        return result
      }
      default:
        throw Error('Unknown export operation.')
    }
  }

  return {
    async handle(payload) {
      if (payload?.action === 'cancel') {
        interrupted = true
        await reset()
        return 'ok'
      }
      if (busy || disposed) throw Error('The video editor is busy or unavailable.')
      busy = true
      interrupted = false
      try {
        return await run(payload)
      } catch (error) {
        await reset()
        if (interrupted) return 'cancelled'
        if (
          codecs === systemCodecs &&
          /encoding failed|Audio export failed|write frame|encoder unavailable/.test(error.message)
        )
          throw Error(
            error.message +
              ' Check Windows Media Foundation. On Windows N, install the Media Feature Pack in Optional features and restart Windows.',
          )
        throw error
      } finally {
        busy = false
      }
    },
    dispose() {
      disposed = interrupted = true
      return reset()
    },
  }
}

module.exports = { movie }
