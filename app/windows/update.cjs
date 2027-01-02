// The renderer cannot choose a URL, a program or an installation path.
const { createHash, createPublicKey, verify } = require('node:crypto')
const { join, basename, dirname } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { atomicWrite } = require('./storage.cjs')
// Electron normally treats .asar paths as directories. Hash the raw files.
const fs = process.versions.electron ? require('original-fs') : require('node:fs')

const channel = 'Toptick.Personal.Windows.x64.v1'
const publicKey = 'HXMeR2w9GvySUeqWokXLykVVkMIylMm108rAuW1DLj8='
const feed = 'https://raw.githubusercontent.com/PopetoNM/Toptick/main/personal/Toptick-Windows.json'
const release = 'https://github.com/PopetoNM/Toptick/releases/download/'
const catalog = ['History.asar', 'Markets.asar']
const hour = 3600000
const check = (condition) => {
  if (!condition) throw Error('Invalid Windows update')
}

function components(value) {
  check(typeof value === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}-preview\.\d{1,5}$/.test(value))
  const parts = value.replace('-preview.', '.').split('.').map(Number)
  check(
    parts.every((v) => v <= 65535) &&
      parts.slice(0, 3).join('.') + '-preview.' + parts[3] === value,
  )
  return parts
}
function newer(a, b) {
  const x = components(a),
    y = components(b)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
function asset(version, type) {
  components(version)
  check(type === 'Setup' || type === 'Update')
  return 'Toptick-' + version + '-' + type + '-x64.exe'
}
function verified(raw, key = publicKey) {
  check(raw.length <= 16384)
  const { signature, payload } = JSON.parse(raw)
  check(typeof signature === 'string' && typeof payload === 'string')
  const bytes = Buffer.from(payload, 'base64')
  const spki = createPublicKey({
    format: 'jwk',
    key: {
      kty: 'OKP',
      crv: 'Ed25519',
      x: Buffer.from(key, 'base64').toString('base64url'),
    },
  })
  check(verify(null, bytes, spki, Buffer.from(signature, 'base64')))
  const info = JSON.parse(bytes)
  check(info.channel === channel)
  components(info.version)
  for (const id of ['Setup', 'Update', ...catalog]) {
    const { size, sha256 } = info.files[id]
    check(
      Number.isSafeInteger(size) &&
        size > 0 &&
        size < 2 ** 31 &&
        typeof sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(sha256),
    )
  }
  return info
}
// Keep signed redirect URLs in memory only, including on transport errors.
class Interrupted extends Error {
  constructor(wait = 0) {
    super('Windows update download interrupted')
    this.wait = wait
  }
}
function cancel(stream) {
  stream?.cancel().catch(() => {})
}
async function request(fetcher, url, signal, headers) {
  for (let i = 0; i < 4; i++) {
    if (signal.aborted) throw new Interrupted()
    let response, stop
    try {
      const aborted = new Promise((_, reject) => {
        stop = () => reject(new Interrupted())
        signal.addEventListener('abort', stop, { once: true })
      })
      response = await Promise.race([
        fetcher(url, {
          redirect: 'manual',
          signal,
          headers,
          credentials: 'omit',
          cache: 'no-store',
        }),
        aborted,
      ])
    } catch {
      throw new Interrupted()
    } finally {
      signal.removeEventListener('abort', stop)
    }
    if (![301, 302, 303, 307, 308].includes(response.status)) return { response, url }
    cancel(response.body)
    const location = response.headers.get('location')
    check(location && URL.canParse(location, url))
    const next = new URL(location, url)
    check(
      next.protocol === 'https:' &&
        !next.username &&
        !next.password &&
        !next.port &&
        [
          'github.com',
          'release-assets.githubusercontent.com',
          'objects.githubusercontent.com',
          'raw.githubusercontent.com',
        ].includes(next.hostname),
    )
    url = next.href
  }
  throw Error('Too many redirects')
}
async function* bytes(body, signal) {
  check(body)
  const reader = body.getReader()
  const stop = () => cancel(reader)
  signal.addEventListener('abort', stop, { once: true })
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read().catch(() => {
        throw new Interrupted()
      })
      if (done) return
      if (value.length) yield value
    }
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
    reader.releaseLock()
  }
}
async function readFeed(
  fetcher,
  signal = new AbortController().signal,
  { retryDelayMs = 1000 } = {},
) {
  // Recover a short outage at startup before deferring the check for an hour.
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const timeout = AbortSignal.timeout(15000)
    try {
      return await fetchFeed(fetcher, AbortSignal.any([signal, timeout]))
    } catch (error) {
      signal.throwIfAborted()
      if (attempt >= 3 || (!(error instanceof Interrupted) && !timeout.aborted)) throw error
      await delay(Math.max(error.wait ?? 0, retryDelayMs * 2 ** attempt), undefined, { signal })
    }
  }
}
async function fetchFeed(fetcher, timeout) {
  const { response } = await request(fetcher, feed, timeout)
  if (response.status !== 200 || Number(response.headers.get('content-length')) > 16384) {
    cancel(response.body)
    checkTransientStatus(response)
    throw Error('Invalid Windows update feed')
  }
  const chunks = []
  let size = 0
  for await (const data of bytes(response.body, timeout)) {
    size += data.length
    check(size <= 16384)
    chunks.push(data)
  }
  timeout.throwIfAborted()
  return Buffer.concat(chunks).toString('utf8')
}
async function digest(file, signal) {
  const hash = createHash('sha256')
  for await (const data of fs.createReadStream(file, { signal })) hash.update(data)
  return hash.digest('hex')
}
async function matches(file, item, signal) {
  try {
    const stat = fs.lstatSync(file)
    return stat.isFile() && stat.size === item.size && (await digest(file, signal)) === item.sha256
  } catch {
    signal?.throwIfAborted()
    return false
  }
}
function cleanParts(destination, keep) {
  const dir = dirname(destination)
  const name = basename(destination)
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.name.startsWith(name + '.') || entry.isDirectory()) continue
    const suffix = entry.name.slice(name.length)
    if (
      entry.name !== keep &&
      (suffix === '.part' ||
        /^\.\d+\.\d+\.\d+-preview\.\d+\.(Setup|Update)\.[a-f0-9]{64}\.part$/.test(suffix))
    )
      fs.unlinkSync(join(dir, entry.name))
  }
}

function checkTransientStatus({ headers, status }) {
  if (status === 408 || status === 429 || (status >= 500 && status <= 599)) {
    const after = headers.get('retry-after')
    let wait = status === 429 ? 15000 : 0
    if (after) wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()
    check(wait <= 60000) // Leave longer outages to the scheduled check.
    throw new Interrupted(wait)
  }
}
function validateRange(response, start, end, size) {
  checkTransientStatus(response)
  const { headers, status } = response
  const range = headers.get('content-range')
  const encoding = headers.get('content-encoding')
  const length = headers.get('content-length')
  check(!encoding || encoding.toLowerCase() === 'identity')
  if (status === 206) check(range === `bytes ${start}-${end}/${size}`)
  else check(status === 200 && range === null)
  const count = status === 206 ? end - start + 1 : size
  check(length === null || (/^\d+$/.test(length) && Number(length) === count))
}

// Write sequentially and resume at the last completed disk write, even within a range.
async function transfer(
  fetcher,
  origin,
  file,
  start,
  size,
  progress,
  { signal, chunkSize = 32 * 1024 * 1024, idleMs = 45000, retryDelayMs = 1000 },
) {
  let url = origin,
    offset = start,
    failures = 0,
    consecutive = 0
  const report = () => progress(Math.floor((100 * offset) / size))
  report()
  while (offset < size) {
    signal.throwIfAborted()
    const first = offset
    const end = Math.min(first + chunkSize, size) - 1
    const idle = new AbortController()
    const attempt = AbortSignal.any([signal, idle.signal])
    const timer = setTimeout(() => idle.abort(), idleMs)
    try {
      const cached = url !== origin
      const result = await request(fetcher, url, attempt, { Range: `bytes=${first}-${end}` })
      const { response } = result
      url = result.url
      try {
        // A cached GitHub release URL can expire during a long download.
        if (cached && [401, 403, 404, 410, 618].includes(response.status)) {
          url = origin
          throw new Interrupted()
        }
        validateRange(response, first, end, size)
      } catch (error) {
        cancel(response.body)
        throw error
      }
      // A 200 starts at zero. Rewrite the prefix so a slow full response
      // refreshes the idle timer without moving the resume offset backwards.
      let position = response.status === 206 ? first : 0
      const limit = response.status === 206 ? end + 1 : size
      for await (const chunk of bytes(response.body, attempt)) {
        if (position + chunk.length > limit) {
          await file.truncate(first)
          throw Error('Oversized update')
        }
        for (let i = 0; i < chunk.length; ) {
          if (attempt.aborted) throw new Interrupted()
          const { bytesWritten } = await file.write(chunk, i, chunk.length - i, position)
          check(bytesWritten > 0)
          position += bytesWritten
          offset = Math.max(offset, position)
          i += bytesWritten
          timer.refresh()
          report()
        }
      }
      if (position !== limit || attempt.aborted) throw new Interrupted()
      consecutive = 0
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof Interrupted) || ++consecutive > 4 || ++failures > 12) throw error
      if (consecutive >= 2) url = origin
      clearTimeout(timer)
      await delay(Math.max(error.wait, retryDelayMs * 2 ** (consecutive - 1)), undefined, {
        signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }
}

async function download(fetcher, info, type, destination, progress, options = {}) {
  const expected = info.files[type]
  const url = release + 'windows-v' + info.version + '/' + asset(info.version, type)
  const tmp = [destination, info.version, type, expected.sha256, 'part'].join('.')
  const { signal = new AbortController().signal } = options
  cleanParts(destination, basename(tmp))
  let stat = fs.lstatSync(tmp, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.size > expected.size)) {
    fs.unlinkSync(tmp)
    stat = undefined
  }
  for (;;) {
    signal.throwIfAborted()
    const start = stat?.size || 0
    if (start < expected.size) {
      const disk = fs.statfsSync(dirname(destination))
      if (disk.bavail * disk.bsize <= expected.size - start + (type === 'Setup' ? 3e9 : 750e6))
        throw Object.assign(Error('Insufficient update space'), { code: 'ENOSPC' })
      const file = await fs.promises.open(tmp, stat ? 'r+' : 'wx', 0o600)
      try {
        await transfer(fetcher, url, file, start, expected.size, progress, { ...options, signal })
        await file.sync()
      } finally {
        await file.close()
        if (!start && fs.lstatSync(tmp, { throwIfNoEntry: false })?.size === 0) fs.unlinkSync(tmp)
      }
    }
    signal.throwIfAborted()
    options.verifying?.()
    const valid = await matches(tmp, expected, signal)
    signal.throwIfAborted()
    if (valid) {
      fs.renameSync(tmp, destination)
      return
    }
    fs.unlinkSync(tmp)
    // Only a reused prefix warrants a second, clean download.
    check(start > 0)
    stat = undefined
  }
}

// Stable support codes only. Do not send signed URLs, raw errors or local paths to Studio.
function updateIssue(error) {
  if (error?.code === 'EINSTALL') return 105
  if (error?.code === 'ENOSPC') return 103
  if (['EACCES', 'EPERM', 'EROFS', 'EBUSY'].includes(error?.code)) return 104
  if (error instanceof Interrupted || ['TimeoutError', 'AbortError'].includes(error?.name))
    return 101
  if (
    error instanceof SyntaxError ||
    error?.message?.startsWith('Invalid Windows update') ||
    error?.message === 'Oversized update'
  )
    return 102
  return 107
}

function updater({
  dir,
  resources,
  version,
  fetcher = fetch,
  automaticDefault = true,
  key = publicKey,
  clock = Date.now,
  notify = () => {},
  downloadOptions,
}) {
  components(version)
  fs.mkdirSync(dir, { recursive: true })
  const file = join(dir, 'Toptick-Update.exe')
  const state = join(dir, 'checks.json')
  let config = {},
    busy,
    controller,
    automatic,
    ready,
    stage = 'idle',
    code,
    target,
    progress
  try {
    config = JSON.parse(fs.readFileSync(state, 'utf8')) || {}
  } catch {}
  // A silent installer runs after exit. Surface a failed handoff on the next launch.
  let interruptedInstall = false
  try {
    interruptedInstall = config.version === version && newer(config.installing, version)
  } catch {
    /* No pending handoff. */
  }
  let enabled = typeof config.automatic === 'boolean' ? config.automatic : automaticDefault
  let checked = Number.isSafeInteger(config.checked) && config.checked > 0 ? config.checked : 0
  let next = config.version === version && Number.isSafeInteger(config.next) ? config.next : 0
  let failedVersion = interruptedInstall ? config.installing : undefined
  const save = (installing = failedVersion) =>
    atomicWrite(state, JSON.stringify({ automatic: enabled, checked, next, version, installing }))
  function report(nextStage, failure) {
    stage = nextStage
    code = failure
    if (stage !== 'download') progress = undefined
    notify()
  }
  function toggle(value) {
    atomicWrite(state, JSON.stringify({ automatic: value, checked, next: 0, version, installing: failedVersion }))
    enabled = value
    next = 0
    if (!value) {
      ready = undefined
      if (automatic) controller?.abort()
    }
    if (!value && !busy) report('idle')
    else notify()
  }
  async function run(manual, repair, signal) {
    const info = verified(await readFeed(fetcher, signal, downloadOptions), key)
    signal.throwIfAborted()
    checked = Math.floor(clock() / 1000)
    // A previous silent installer returned us to the same build. Continue
    // checking for newer releases, but retry this one only on an explicit
    // request. Otherwise every normal exit can start the failed swap again.
    if (!manual && !repair && info.version === failedVersion) {
      target = info.version
      ready = undefined
      throw Object.assign(Error('Previous Windows installation did not complete'), { code: 'EINSTALL' })
    }
    if (repair) check(!newer(version, info.version))
    if (!repair && !newer(info.version, version)) {
      ready = undefined
      fs.rmSync(file, { force: true })
      cleanParts(file)
    } else {
      target = info.version
      report('verify')
      let type = repair ? 'Setup' : 'Update'
      for (const name of repair ? [] : catalog) {
        if (!(await matches(join(resources, 'catalog', name), info.files[name], signal))) {
          type = 'Setup'
          break
        }
      }
      const selected = info.files[type]
      const staged = await matches(file, selected, signal)
      signal.throwIfAborted()
      if (staged) cleanParts(file)
      else {
        // A quit during a manual check should not defer resumption until tomorrow.
        if (next) {
          next = 0
          save()
        }
        await download(
          fetcher,
          info,
          type,
          file,
          (p) => {
            if (p !== progress) {
              stage = 'download'
              progress = p
              notify()
            }
          },
          { ...downloadOptions, signal, verifying: () => report('verify') },
        )
      }
      ready = enabled || manual ? { version: info.version, selected } : undefined
      if (ready) failedVersion = undefined
    }
    next = ready ? 0 : clock() + 24 * hour
    save()
    return ready?.version || null
  }
  function checkNow(manual = false, repair = false) {
    if (busy) return busy
    if (!manual && (!enabled || ready || (next > clock() && next <= clock() + 24 * hour)))
      return Promise.resolve()
    stage = 'checking'
    code = target = undefined
    automatic = !manual
    controller = new AbortController()
    busy = run(manual, repair, controller.signal)
      .then((result) => {
        stage = ready ? 'ready' : 'current'
        return result
      })
      .catch((error) => {
        stage = controller.signal.aborted ? 'idle' : 'error'
        code = controller.signal.aborted ? undefined : updateIssue(error)
        next = controller.signal.aborted ? 0 : clock() + (code === 105 ? 24 : 1) * hour
        save()
        controller.signal.throwIfAborted()
        throw error
      })
      .finally(() => {
        busy = undefined
        controller = undefined
        progress = undefined
        notify()
      })
    notify()
    return busy
  }
  // Recheck the staged bytes immediately before handing off on normal exit.
  async function apply(install) {
    const pending = ready
    if (!pending || ready !== pending) return false
    if (!(await matches(file, pending.selected))) {
      report('error', 102)
      return false
    }
    if (ready !== pending) return false
    report('install')
    try {
      await install(file)
    } catch (error) {
      report('error', 105)
      throw error
    }
    next = 0
    save(pending.version)
    ready = undefined
    return true
  }
  return {
    checkNow,
    interruptedInstall,
    cancel: () => controller?.abort(),
    apply,
    toggle,
    status: () => ({
      version,
      enabled,
      checked,
      busy: !!busy,
      stage,
      code,
      target,
      progress,
      ready: ready?.version,
    }),
  }
}
module.exports = {
  updateIssue,
  channel,
  publicKey,
  feed,
  catalog,
  asset,
  verified,
  newer,
  readFeed,
  digest,
  download,
  updater,
}
