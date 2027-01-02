const { test } = require('node:test')
const assert = require('node:assert/strict')
const { sign, generateKeyPairSync, createHash } = require('node:crypto')
const {
  createReadStream,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  existsSync,
} = require('node:fs')
const { Readable } = require('node:stream')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { feed, catalog, channel, updater, newer, verified, asset } = require('../update.cjs')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const key = publicKey.export({ format: 'jwk' }).x
const current = '3.2.7-preview.2',
  prior = '3.2.7-preview.1'
function envelope(data) {
  const payload = Buffer.from(JSON.stringify(data))
  return JSON.stringify({
    payload: payload.toString('base64'),
    signature: sign(null, payload, privateKey).toString('base64'),
  })
}
function make(t, version = prior) {
  const dir = mkdtempSync(join(tmpdir(), 'windows-update-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'Toptick-Update.exe')
  mkdirSync(join(dir, 'catalog'))
  const files = {}
  for (const id of [...catalog, 'Setup', 'Update']) {
    if (catalog.includes(id)) writeFileSync(join(dir, 'catalog', id), id)
    files[id] = { size: id.length, sha256: createHash('sha256').update(id).digest('hex') }
  }
  const info = { version: current, channel, files }
  const opts = { dir, resources: dir, key, version, downloadOptions: { retryDelayMs: 1 } }
  let now = 0
  const requests = []
  opts.clock = () => now
  opts.fetcher = async (url, params) => {
    requests.push(url)
    assert.equal(params.redirect, 'manual')
    assert.equal(params.credentials, 'omit')
    if (url === feed) return new Response(envelope(info))
    for (const id of ['Setup', 'Update']) {
      if (
        url ===
        'https://github.com/PopetoNM/Toptick/releases/download/windows-v' +
          current +
          '/' +
          asset(current, id)
      )
        return new Response(id)
    }
    assert.fail('Unexpected URL')
  }
  const create = () => updater(opts)
  return { dir, opts, info, requests, file, create, step: (ms) => (now += ms) }
}
test('version order is numeric and filenames cannot change location', () => {
  assert.ok(newer('3.2.7-preview.10', current))
  assert.ok(!newer(current, current))
  assert.ok(!newer(prior, current))
  for (const invalid of ['3.2.7-preview.1/', '3.2.7-preview.01', '3.2.7', '70000.1.1-preview.0'])
    assert.throws(() => asset(invalid, 'Setup'))
})
test('accepts only signed bounded Windows manifests', (t) => {
  const { info } = make(t)
  const encoded = envelope(info)
  assert.deepEqual(verified(encoded, key), info)
  assert.throws(() => verified(encoded))
  const parsed = JSON.parse(encoded)
  parsed.payload = JSON.parse(envelope({ ...info, version: prior })).payload
  assert.throws(() => verified(JSON.stringify(parsed), key))
  assert.throws(() => verified(envelope({ ...info, channel: 'other' }), key))
  info.files.Setup.size = 2 ** 31
  assert.throws(() => verified(envelope(info), key))
})
test('one download, verifies before exit, no launch until asked', async (t) => {
  const { create, file, requests } = make(t)
  const service = create()
  assert.deepEqual(await Promise.all([service.checkNow(), service.checkNow(true)]), [
    current,
    current,
  ])
  assert.equal(requests.length, 2)
  assert.equal(service.status().ready, current)
  assert.equal(readFileSync(file, 'utf8'), 'Update')
  const launched = []
  assert.equal(await service.apply((path) => launched.push(path)), true)
  assert.deepEqual(launched, [file])
  assert.equal(await service.apply(assert.fail), false)
})
test('rejects modified staged data and can recover', async (t) => {
  const { file, create } = make(t)
  const s = create()
  await s.checkNow()
  writeFileSync(file, 'Uxxxxx')
  assert.equal(await s.apply(assert.fail), false)
  assert.equal(await create().checkNow(), current)
  assert.equal(readFileSync(file, 'utf8'), 'Update')
})
test('signed installer fallback on an archive mismatch and explicit repair', async (t) => {
  t.mock.method(require('node:fs'), 'statfsSync', () => ({ bavail: 6e9, bsize: 1 }))
  const { create, dir, file, opts } = make(t)
  writeFileSync(join(dir, 'catalog', catalog[1]), 'Otherxx.asar')
  await create().checkNow()
  assert.equal(readFileSync(file, 'utf8'), 'Setup')
  opts.version = current
  await create().checkNow(true, true)
  assert.equal(readFileSync(file, 'utf8'), 'Setup')
  opts.version = '4.0.0-preview.1'
  await assert.rejects(create().checkNow(true, true))
})
test('repair preserves the app and refuses to transfer until there is room for Setup', async (t) => {
  const { create, file, requests, info } = make(t)
  let free = 3e9 + info.files.Setup.size
  t.mock.method(require('node:fs'), 'statfsSync', () => ({ bavail: free, bsize: 1 }))
  const service = create()
  await assert.rejects(service.checkNow(true, true), { code: 'ENOSPC' })
  assert.deepEqual(requests, [feed])
  assert.equal(existsSync(file), false)
  assert.equal(await service.apply(assert.fail), false)
  free++
  await service.checkNow(true, true)
  assert.equal(readFileSync(file, 'utf8'), 'Setup')
})
test('no repeat checks within a day, no downgrade, including after restart', async (t) => {
  const { requests, step, create, info } = make(t, current)
  await create().checkNow()
  info.version = prior
  step(86400000 - 1)
  await create().checkNow()
  assert.deepEqual(requests, [feed])
  step(2)
  assert.equal(await create().checkNow(), null)
  assert.deepEqual(requests, [feed, feed])
})
test('automatic preference persists, manual check still available', async (t) => {
  const { create, requests } = make(t)
  create().toggle(false)
  const s = create()
  await s.checkNow()
  assert.equal(requests.length, 0)
  assert.equal(await s.checkNow(true), current)
  s.toggle(false)
  assert.equal(await s.apply(assert.fail), false)
})
test('incomplete previous install rechecks the signed manifest and reuses verified bytes', async (t) => {
  const { requests, create } = make(t)
  await create().checkNow()
  assert.equal(await create().checkNow(), current)
  assert.equal(requests.length, 3)
  assert.equal(requests.at(-1), feed)
})
test('startup feed retries a connection loss, a partial response and a busy server before downloading', async (t) => {
  const { opts, create, file } = make(t)
  let checks = 0
  const get = opts.fetcher
  opts.fetcher = async (url, params) => {
    if (url === feed) {
      checks++
      if (checks === 1) throw Error('offline')
      if (checks === 2)
        return new Response(
          new ReadableStream({
            start(ctrl) {
              ctrl.enqueue(Buffer.from('{"payload":'))
            },
            pull(ctrl) {
              ctrl.error(Error('connection interrupted'))
            },
          }),
        )
      if (checks === 3) return new Response(null, { status: 503 })
    }
    return get(url, params)
  }
  assert.equal(await create().checkNow(), current)
  assert.equal(checks, 4)
  assert.equal(readFileSync(file, 'utf8'), 'Update')
})
test('feed retries stop on cancel or a permanent response', async (t) => {
  const { opts, create, file } = make(t)
  for (const response of [
    new Response(null, { status: 404 }),
    new Response(null, { status: 429, headers: { 'retry-after': '90' } }),
    new Response(JSON.stringify({ payload: 'invalid', signature: 'invalid' })),
  ]) {
    let checks = 0
    opts.fetcher = async () => {
      checks++
      return response
    }
    await assert.rejects(create().checkNow(true))
    assert.equal(checks, 1)
  }
  let checks = 0
  opts.fetcher = async () => {
    checks++
    return new Response(null, { status: 429, headers: { 'retry-after': '20' } })
  }
  const service = create()
  const pending = service.checkNow(true)
  await new Promise((resolve) => setImmediate(resolve))
  service.cancel()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(checks, 1)
  assert.ok(!existsSync(file))
})
test('offline retry backoff and manual retry', async (t) => {
  const { step, opts, create } = make(t)
  let count = 0
  opts.fetcher = async () => {
    count++
    throw Error('offline')
  }
  await assert.rejects(create().checkNow())
  step(3500000)
  await create().checkNow()
  assert.equal(count, 4)
  step(100000)
  await assert.rejects(create().checkNow())
  await assert.rejects(create().checkNow(true))
  assert.equal(count, 12)
})
for (const data of ['UPDATE', 'Update!']) {
  test('discard invalid payload of length ' + data.length, async (t) => {
    const fixture = make(t)
    const { file, opts, create } = fixture
    const get = opts.fetcher
    opts.fetcher = (url, params) => (url === feed ? get(url, params) : new Response(data))
    const s = create()
    await assert.rejects(s.checkNow())
    assert.ok(!existsSync(file) && !existsSync(partial(fixture)))
    assert.equal(await s.apply(assert.fail), false)
  })
}
test('restricts redirects and enforces manifest size without content-length', async (t) => {
  const { opts, create } = make(t)
  for (const location of [
    'https://unrelated.example',
    'http://github.com',
    'https://github.com:444/',
  ]) {
    opts.fetcher = async () => new Response(null, { status: 302, headers: { location } })
    await assert.rejects(create().checkNow(true))
  }
  opts.fetcher = async () => new Response(' '.repeat(17000))
  await assert.rejects(create().checkNow(true))
})

function partial(fixture, type = 'Update') {
  const { file, info } = fixture
  return [file, info.version, type, info.files[type].sha256, 'part'].join('.')
}

function intercept({ opts }, handler) {
  const get = opts.fetcher
  const requests = []
  opts.fetcher = (url, params) => {
    if (url === feed) return get(url, params)
    const range = new Headers(params.headers).get('range')
    requests.push({ url, range })
    return handler(range, requests.length, params, url)
  }
  return requests
}

function ranged(range, bytes = 'Update', body) {
  const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(range).map(Number)
  return new Response(body ?? bytes.slice(start, end + 1), {
    status: 206,
    headers: {
      'content-range': `bytes ${start}-${end}/${bytes.length}`,
      'content-length': end - start + 1,
    },
  })
}

test('real HTTP cut at 50% resumes inside the range from bytes on disk', async (t) => {
  const fixture = make(t)
  const { opts, create, file } = fixture
  const ranges = []
  let first
  const server = createServer((req, res) => {
    ranges.push(req.headers.range)
    if (ranges.length === 1) {
      first = res
      res.writeHead(206, { 'Content-Range': 'bytes 0-5/6', 'Content-Length': 6 })
      res.write('Upd')
    } else {
      res.writeHead(206, { 'Content-Range': 'bytes 3-5/6', 'Content-Length': 3 })
      res.end('ate')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  intercept(fixture, (_, __, params) => fetch('http://127.0.0.1:' + server.address().port, params))
  const progress = []
  opts.notify = () => {
    const p = service.status().progress
    if (p !== undefined) progress.push(p)
    if (p === 50) {
      assert.equal(readFileSync(partial(fixture), 'utf8'), 'Upd')
      first.destroy()
    }
  }
  const service = create()
  assert.equal(await service.checkNow(), current)
  assert.deepEqual(ranges, ['bytes=0-5', 'bytes=3-5'])
  assert.deepEqual(progress, [0, 50, 100])
  assert.equal(readFileSync(file, 'utf8'), 'Update')
  assert.ok(!existsSync(partial(fixture)))
})

test('idle timeout cancels a stalled stream and retries the missing bytes', async (t) => {
  const fixture = make(t)
  fixture.opts.downloadOptions.idleMs = 100
  let cancelled = 0,
    firstSignal
  const requests = intercept(fixture, (range, n, { signal }) => {
    if (n > 1) return ranged(range)
    firstSignal = signal
    return ranged(
      range,
      'Update',
      new ReadableStream({
        start(controller) {
          controller.enqueue(Buffer.from('Upd'))
        },
        cancel() {
          cancelled++
        },
      }),
    )
  })
  assert.equal(await fixture.create().checkNow(), current)
  assert.ok(firstSignal.aborted)
  assert.equal(cancelled, 1)
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=0-5', 'bytes=3-5'],
  )
})

test('an active stream can outlive the idle timeout', async (t) => {
  const fixture = make(t)
  fixture.opts.downloadOptions.idleMs = 150
  let i = 0
  const requests = intercept(fixture, (range) =>
    ranged(
      range,
      'Update',
      new ReadableStream({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 40))
          controller.enqueue(Buffer.from('Update'[i++]))
          if (i === 6) controller.close()
        },
      }),
    ),
  )
  assert.equal(await fixture.create().checkNow(), current)
  assert.equal(requests.length, 1)
})

test('cancel keeps only the partial and a restart rechecks the signed feed and resumes', async (t) => {
  const fixture = make(t)
  const { create, opts, file } = fixture
  let cancelled = false
  const requests = intercept(fixture, (range, n) =>
    n > 1
      ? ranged(range)
      : ranged(
          range,
          'Update',
          new ReadableStream({
            start(controller) {
              controller.enqueue(Buffer.from('Upd'))
            },
            cancel() {
              cancelled = true
            },
          }),
        ),
  )
  opts.notify = () => {
    if (service.status().progress === 50) service.cancel()
  }
  const service = create()
  await assert.rejects(service.checkNow(), { name: 'AbortError' })
  assert.ok(cancelled && !existsSync(file))
  assert.equal(await service.apply(assert.fail), false)
  assert.equal(readFileSync(partial(fixture), 'utf8'), 'Upd')
  assert.equal(await create().checkNow(), current)
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=0-5', 'bytes=3-5'],
  )
  assert.deepEqual(fixture.requests, [feed, feed])
  assert.equal(readFileSync(file, 'utf8'), 'Update')
})

test('bounded retries for incomplete bodies, then resume after restart', async (t) => {
  const fixture = make(t)
  const { create, file } = fixture
  const requests = intercept(fixture, (_, n) => new Response(n <= 5 ? 'Upd' : 'Update'))
  const service = create()
  await assert.rejects(service.checkNow())
  assert.equal(requests.length, 5)
  assert.ok(!existsSync(file))
  assert.equal(readFileSync(partial(fixture), 'utf8'), 'Upd')
  assert.equal(await service.apply(assert.fail), false)
  // The host ignores Range. Do not append the same prefix twice.
  assert.equal(await create().checkNow(true), current)
  assert.equal(requests.at(-1).range, 'bytes=3-5')
  assert.equal(readFileSync(file, 'utf8'), 'Update')
})

test('ranges are bounded, follow one redirect and renew an expired asset URL', async (t) => {
  const fixture = make(t)
  fixture.opts.downloadOptions.chunkSize = 2
  const cdn = 'https://release-assets.githubusercontent.com/file?sig='
  let redirects = 0
  const requests = intercept(fixture, (range, n, params, url) => {
    if (url.startsWith('https://github.com/')) {
      return new Response(null, { status: 302, headers: { location: cdn + ++redirects } })
    }
    if (n === 4) return new Response(null, { status: 403 })
    return ranged(range)
  })
  assert.equal(await fixture.create().checkNow(), current)
  assert.equal(redirects, 2)
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=0-1', 'bytes=0-1', 'bytes=2-3', 'bytes=4-5', 'bytes=4-5', 'bytes=4-5'],
  )
  assert.equal(requests[2].url, cdn + '1')
  assert.equal(requests.at(-1).url, cdn + '2')
  assert.ok(!readFileSync(join(fixture.dir, 'checks.json'), 'utf8').includes('sig='))
})

test('bad status, range, encoding, length and redirect are rejected before writes', async (t) => {
  const fixture = make(t)
  const path = partial(fixture)
  writeFileSync(path, 'Upd')
  const good = 'bytes 3-5/6'
  const invalid = [
    [206, {}],
    [206, { 'content-range': 'bytes 2-5/6' }],
    [206, { 'content-range': 'bytes 3-4/6' }],
    [206, { 'content-range': 'bytes 3-5/7' }],
    [206, { 'content-range': good, 'content-length': '4' }],
    [206, { 'content-range': good, 'content-encoding': 'gzip' }],
    [200, { 'content-length': '3' }],
    [200, { 'content-range': good }],
    [416, { 'content-range': 'bytes */6' }],
    [302, { location: 'https://user@github.com/file' }],
    [302, { location: 'https://unrelated.example/file' }],
  ]
  let response
  const requests = intercept(fixture, () => response)
  for (const [status, headers] of invalid) {
    response = new Response('ate', { status, headers })
    await assert.rejects(fixture.create().checkNow(true))
    assert.equal(readFileSync(path, 'utf8'), 'Upd')
    assert.ok(!existsSync(fixture.file))
  }
  assert.equal(requests.length, invalid.length)
})

test('damaged prefix triggers one clean download, oversized and complete parts are handled', async (t) => {
  const fixture = make(t)
  const path = partial(fixture)
  const requests = intercept(fixture, (range) => ranged(range))
  for (const data of ['bad', 'TOOBIG!', 'xxxxxx', 'Update']) {
    writeFileSync(path, data)
    assert.equal(await fixture.create().checkNow(), current)
    assert.equal(readFileSync(fixture.file, 'utf8'), 'Update')
    assert.ok(!existsSync(path))
    rmSync(fixture.file)
  }
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=3-5', 'bytes=0-5', 'bytes=0-5', 'bytes=0-5'],
  )
})

test('only obsolete updater parts are cleaned up on selection and on no update', async (t) => {
  const fixture = make(t)
  const path = partial(fixture)
  const stale = [
    fixture.file + '.part',
    partial(fixture, 'Setup'),
    path.replace(current, prior),
    path.replace(fixture.info.files.Update.sha256, 'a'.repeat(64)),
  ]
  const other = fixture.file + '.personal.part'
  for (const name of [...stale, other]) writeFileSync(name, 'abc')
  const requests = intercept(fixture, (range) => ranged(range))
  assert.equal(await fixture.create().checkNow(), current)
  assert.equal(requests[0].range, 'bytes=0-5')
  assert.ok(stale.every((name) => !existsSync(name)))
  writeFileSync(path, 'Upd')
  fixture.opts.version = current
  assert.equal(await fixture.create().checkNow(), null)
  assert.ok(!existsSync(path) && existsSync(other))
})

test('failed newer download neither leaks the redirect token nor replaces a verified update', async (t) => {
  const fixture = make(t)
  let failed = false
  const token = 'sensitive-test-url'
  const requests = intercept(fixture, (range, n, params, url) => {
    if (!failed) return ranged(range)
    if (url.startsWith('https://github.com/'))
      return new Response(null, {
        status: 302,
        headers: { location: 'https://objects.githubusercontent.com/file?sig=' + token },
      })
    throw Error('failed ' + url)
  })
  const service = fixture.create()
  assert.equal(await service.checkNow(), current)
  fixture.info.version = '3.2.7-preview.3'
  fixture.info.files.Update.sha256 = 'a'.repeat(64)
  failed = true
  await assert.rejects(service.checkNow(true), (e) => !String(e.stack).includes(token))
  assert.ok(requests.length <= 11)
  assert.equal(service.status().ready, current)
  assert.equal(readFileSync(fixture.file, 'utf8'), 'Update')
  assert.equal(await service.apply((path) => assert.equal(path, fixture.file)), true)
})

test('header timeout and transient HTTP failure retry the same range', async (t) => {
  const fixture = make(t)
  fixture.opts.downloadOptions.idleMs = 100
  const requests = intercept(fixture, (range, n) => {
    if (n === 1) return new Promise(() => {})
    if (n === 2) return new Response(null, { status: 503 })
    return ranged(range)
  })
  assert.equal(await fixture.create().checkNow(), current)
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=0-5', 'bytes=0-5', 'bytes=0-5'],
  )
})

test('disabling automatic updates aborts the retry delay and leaves manual retry available', async (t) => {
  const fixture = make(t)
  fixture.opts.downloadOptions.retryDelayMs = 60000
  const requests = intercept(fixture, (range, n) => {
    if (n > 1) return ranged(range)
    setImmediate(() => service.toggle(false))
    return new Response(null, { status: 429, headers: { 'retry-after': '30' } })
  })
  const service = fixture.create()
  await assert.rejects(service.checkNow(), { name: 'AbortError' })
  assert.equal(requests.length, 1)
  assert.equal(service.status().enabled, false)
  assert.equal(await service.checkNow(true), current)
})

test('slow full response overwrites a partial when the host ignores ranges', async (t) => {
  const fixture = make(t)
  writeFileSync(partial(fixture), 'WRONG')
  fixture.opts.downloadOptions.idleMs = 150
  let i = 0
  const requests = intercept(
    fixture,
    () =>
      new Response(
        new ReadableStream({
          async pull(controller) {
            await new Promise((resolve) => setTimeout(resolve, 40))
            controller.enqueue(Buffer.from('Update'[i++]))
            if (i === 6) controller.close()
          },
        }),
        { headers: { 'Content-Length': 6 } },
      ),
  )
  assert.equal(await fixture.create().checkNow(), current)
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=5-5'],
  )
  assert.equal(readFileSync(fixture.file, 'utf8'), 'Update')
})

test('offline release stream without length or range headers installs once', async (t) => {
  const fixture = make(t)
  const archive = join(fixture.dir, asset(current, 'Update'))
  writeFileSync(archive, 'Update')
  fixture.opts.downloadOptions.chunkSize = 2
  const requests = intercept(fixture, () => new Response(Readable.toWeb(createReadStream(archive))))
  const service = fixture.create()
  assert.equal(await service.checkNow(), current)
  assert.equal(requests.length, 1)
  assert.equal(
    await service.apply((path) => assert.equal(readFileSync(path, 'utf8'), 'Update')),
    true,
  )
})

test('setup defaults to 32 MiB requests and defers a long rate limit', async (t) => {
  const fixture = make(t)
  t.mock.method(require('node:fs'), 'statfsSync', () => ({ bavail: 6e9, bsize: 1 }))
  fixture.info.files.Setup.size = 2 ** 31 - 1
  const requests = intercept(
    fixture,
    () =>
      new Response(null, {
        status: 429,
        headers: { 'retry-after': '3600' },
      }),
  )
  const service = fixture.create()
  await assert.rejects(service.checkNow(true, true))
  assert.deepEqual(
    requests.map((r) => r.range),
    ['bytes=0-33554431'],
  )
  assert.ok(requests[0].url.endsWith(asset(current, 'Setup')))
  assert.ok(!existsSync(partial(fixture, 'Setup')))
})

test('status follows transfer, validation and install handoff, with no raw URLs', async (t) => {
  const { opts, create } = make(t)
  const events = []
  opts.notify = () => events.push(service.status())
  const service = create()
  await service.checkNow()
  assert.equal(service.status().stage, 'ready')
  assert.equal(service.status().target, current)
  assert.deepEqual(
    [...new Set(events.map((e) => e.stage))],
    ['checking', 'verify', 'download', 'ready'],
  )
  assert.deepEqual(
    events.filter((e) => e.stage === 'download').map((e) => e.progress),
    [0, 100],
  )
  assert.equal(events.at(-2).stage, 'verify')
  assert.equal(events.at(-2).progress, undefined)
  assert.equal(await service.apply(async () => {}), true)
  assert.equal(events.at(-1).stage, 'install')
  assert.equal(create().interruptedInstall, true)
  opts.version = current
  assert.equal(create().interruptedInstall, false)
  assert.doesNotMatch(JSON.stringify(events), /https:|signature|\.exe/)
})
test('unverified packages, offline checks and operator cancellation have distinct outcomes', async (t) => {
  const { opts, create } = make(t)
  opts.fetcher = async () => new Response('{"invalid":true}')
  const service = create()
  await assert.rejects(service.checkNow())
  assert.equal(service.status().code, 102)
  opts.fetcher = async () => {
    throw Error('offline')
  }
  const other = create()
  await assert.rejects(other.checkNow(true))
  assert.equal(other.status().code, 101)
  const pending = other.checkNow(true)
  other.cancel()
  await assert.rejects(pending)
  assert.equal(other.status().stage, 'idle')
  assert.equal(other.status().code, undefined)
})
test('failed installation reports a code and does not claim delivery', async (t) => {
  const { create } = make(t)
  const service = create()
  await service.checkNow()
  await assert.rejects(
    service.apply(async () => {
      throw Error('failed')
    }),
  )
  assert.equal(service.status().code, 105)
  assert.equal(create().interruptedInstall, false)
  const { updateIssue } = require('../update.cjs')
  assert.equal(updateIssue({ code: 'ENOSPC' }), 103)
  assert.equal(updateIssue({ code: 'EPERM' }), 104)
})

test('only a verified feed advances the last check, retained across restarts and toggles', async (t) => {
  const { create, opts, step } = make(t, current)
  const before = create()
  assert.equal(before.status().checked, 0)
  step(1798800000123)
  await before.checkNow()
  assert.equal(before.status().checked, 1798800000)
  before.toggle(false)
  const after = create()
  assert.equal(after.status().checked, 1798800000)
  assert.equal(after.status().enabled, false)
  step(15000)
  opts.fetcher = async () => new Response('invalid')
  await assert.rejects(create().checkNow(true))
  assert.equal(create().status().checked, 1798800000)
})

test('a failed install is not applied on every exit and can be retried explicitly', async (t) => {
  const {create, step, requests} = make(t)
  const service=create()
  await service.checkNow()
  assert.equal(await service.apply(async()=>{}),true)
  for(let day=0;day<14;day++){
    step(86400001)
    const reopened=create()
    await assert.rejects(reopened.checkNow(),{code:'EINSTALL'})
    assert.equal(reopened.status().code,105)
    assert.equal(await reopened.apply(assert.fail),false)
    await create().checkNow()
    assert.equal(requests.length,3+day)
  }
  const retry=create()
  assert.equal(await retry.checkNow(true),current)
  assert.equal(await retry.apply(async()=>{}),true)
})

test('two weeks of current-version checks preserve the app, shortcuts and sessions',async t=>{
  const {create,dir,step,requests}=make(t,current)
  const files=['Programs/Toptick/Current/Toptick.exe','Programs/Toptick/Previous/Toptick.exe','Desktop/Toptick.lnk','Toptick/Replays/sessions.json']
  for(const name of files){
    mkdirSync(join(dir,name,'..'),{recursive:true})
    writeFileSync(join(dir,name),name)
  }
  for(let day=0;day<14;day++){
    step(86400001)
    const service=create()
    await service.checkNow()
    assert.equal(await service.apply(assert.fail),false)
    await create().checkNow()
    assert.equal(requests.length,day+1)
    for(const name of files) assert.equal(readFileSync(join(dir,name),'utf8'),name)
  }
})
