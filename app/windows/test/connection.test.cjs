const { test } = require('node:test')
const assert = require('node:assert/strict')
const { writeFileSync, mkdtempSync, readFileSync, rmSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { vault, ticks } = require('../ticks.cjs')
const { seedTicks } = require('./replay-data.cjs')
const { weekly } = require('../weekly.cjs')
const { LSEError } = require('../lse-client.cjs')
const candidate = 'lse_live_' + 'test-only-fake'
const now = Date.parse('2026-12-23T13:00:00Z') / 1000
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'Toptick weekly test '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const storage = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => {
      assert.equal(value, candidate)
      return Buffer.from('mock protected data')
    },
    decryptStringAsync: async (bytes) => {
      assert.equal(bytes.toString(), 'mock protected data')
      return { result: candidate }
    },
  }
  const credentials = vault(root, storage)
  const update = weekly(root)
  const requests = []
  const config = {
    root,
    credentials,
    enabled: update.enabled,
    clock: () => now,
    prompt: async () => candidate,
    confirm: async () => false,
    source: (key) => ({
      latest: async () => {
        assert.equal(key, candidate)
        return now - 86400
      },
    }),
    run: async (task) => {
      requests.push(task)
    },
  }
  return { root, credentials, config, storage, update, requests }
}

test('connection returns only status, survives restart and respects weekly preference', async (t) => {
  const { root, credentials, config, storage, update, requests } = setup(t)
  const run = ticks(config)
  assert.equal(JSON.parse(await run({ action: 'load' })).connected, false)
  const result = await run({ action: 'connect' })
  assert.equal(JSON.parse(result).connected, true)
  assert.equal(result.includes(candidate), false)
  assert.equal(requests[0].latest, now - 86400)
  assert.equal(requests[0].force, true)
  assert.equal(readFileSync(join(root, 'lse-key.bin'), 'utf8'), 'mock protected data')
  const after = ticks({ ...config, credentials: vault(root, storage) })
  await update('disable')
  await after({ action: 'auto' })
  assert.equal(requests.length, 1)
  await after({ action: 'check' })
  assert.equal(requests.length, 2)
  await update('enable')
  await after({ action: 'auto' })
  assert.equal(requests[2].key, candidate)
  assert.equal(requests[2].force, false)
  await after({ action: 'disconnect' })
  assert.equal(credentials.connected(), true)
  const confirmed = ticks({ ...config, confirm: async () => true })
  assert.equal(JSON.parse(await confirmed({ action: 'disconnect' })).connected, false)
  assert.equal(credentials.connected(), false)
})
test('invalid, cancelled and rejected replacements keep the working connection', async (t) => {
  const { config, requests, credentials } = setup(t)
  await credentials.save(candidate)
  const invoke = (changes) => ticks({ ...config, ...changes })({ action: 'connect' })
  assert.equal(await invoke({ prompt: async () => null }), null)
  const invalid = await invoke({ prompt: async () => 'invalid', source: () => assert.fail() })
  assert.match(JSON.parse(invalid).status, /key format/)
  const rejected = await invoke({
    prompt: async () => candidate + '2',
    source: () => ({
      latest: async () => {
        throw new LSEError('access')
      },
    }),
  })
  assert.match(JSON.parse(rejected).status, /Access denied/)
  assert.equal(requests.length, 0)
  assert.equal(await credentials.load(), candidate)
})
test('no plaintext fallback, error or key leak when Windows protection is unavailable', async (t) => {
  const { root, config, storage } = setup(t)
  storage.isAsyncEncryptionAvailable = async () => false
  const result = await ticks(config)({ action: 'connect' })
  assert.equal(JSON.parse(result).connected, false)
  assert.equal(result.includes(candidate), false)
  assert.deepEqual(readdirSync(root), [])
})
test('due checks do not request credentials early and a locked vault keeps replay pages accessible', async (t) => {
  const { root, config, credentials, storage, requests } = setup(t)
  await seedTicks(root)
  await credentials.save(candidate)
  let reads = 0
  storage.isAsyncEncryptionAvailable = async () => {
    reads++
    return false
  }
  const run = ticks({ ...config, run: undefined })
  const cached = JSON.parse(await run({ action: 'auto' }))
  assert.equal(reads, 0)
  assert.equal(cached.ticks, 2160)
  assert.equal(cached.next, now + 7 * 86400)
  const manual = JSON.parse(await run({ action: 'check' }))
  assert.equal(reads, 1)
  assert.equal(requests.length, 0)
  assert.match(manual.status, /unlock/)
  const first = Number(Object.keys(cached.entry.days)[0])
  const tape = Buffer.from(await run({ action: 'tape', days: [first] }), 'base64')
  assert.equal(tape.length, 360 * 16)
  const bars = Buffer.from(await run({ action: 'bars', days: [first] }), 'base64')
  assert.equal(bars.readInt32LE(20), 7)
  await assert.rejects(run({ action: 'tape', days: [first, first + 1] }))
  await assert.rejects(run({ action: 'export' }))
})
test('only one update can write while the chart can still read committed days', async (t) => {
  const { root, config, credentials } = setup(t)
  await seedTicks(root)
  await credentials.save(candidate)
  const pause = Promise.withResolvers()
  const run = ticks({
    ...config,
    run: async (task) => (task.action === 'refresh' ? pause.promise : 'data'),
  })
  const pending = run({ action: 'check' })
  await assert.rejects(run({ action: 'disconnect' }))
  assert.equal(await run({ action: 'bars', days: [20802] }), 'data')
  pause.resolve()
  assert.equal(JSON.parse(await pending).ticks, 2160)
})

test('Local key problems are distinct from a rejection and never replace the saved key', async (t) => {
  const { config, credentials } = setup(t)
  await credentials.save(candidate)
  const invoke = ticks({
    ...config,
    prompt: async () => 'different_personal_format',
    source: () => ({
      checkFutures: async () => {
        throw new LSEError('key')
      },
    }),
  })
  const failed = JSON.parse(await invoke({ action: 'microConnect' }))
  assert.equal(failed.connected, true)
  assert.ok(!failed.keySaved)
  assert.match(failed.status, /rejected/)
  assert.equal(await credentials.load(), candidate)
  const locked = ticks({
    ...config,
    credentials: {
      load: async () => {
        throw Error()
      },
    },
  })
  assert.deepEqual(JSON.parse(await locked({ action: 'microFetch' })), { issue: 'locked' })
})

test('micro reconnect works independently of a damaged tick index across restarts', async (t) => {
  const { config, root, credentials, requests } = setup(t)
  await seedTicks(root)
  const index = join(root, 'Weekly', 'LSE-NASDAQ100', 'index-v1.json')
  writeFileSync(index, '{')
  config.source = () => ({ checkFutures: async () => {} })
  const run = ticks(config)
  const result = JSON.parse(await run({ action: 'microConnect' }))
  assert.equal(result.keySaved, true)
  assert.equal(await credentials.load(), candidate)
  assert.match(result.status, /Connected/)
  for (const action of ['load', 'auto', 'check']) {
    const reply = JSON.parse(await ticks(config)({ action }))
    assert.equal(reply.tickIssue, true)
    assert.equal(reply.entry, undefined)
    assert.equal(reply.next, now + 3600)
    assert.equal(reply.connected, true)
  }
  assert.equal(requests.length, 0)
  await run({ action: 'microFetch', symbol: 'MNQ', week: 20793 })
  assert.equal(requests[0].action, 'microFetch')
  assert.equal(requests[0].key, candidate)
  assert.equal(readFileSync(index, 'utf8'), '{')
})
