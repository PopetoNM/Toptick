const { Worker } = require('node:worker_threads')
const { join } = require('node:path')
const { existsSync, readFileSync, rmSync, statSync } = require('node:fs')
const { atomicWrite } = require('./storage.cjs')
const { client } = require('./lse-client.cjs')
const { tickStore, message } = require('./lse-store.cjs')

const credentialsError =
  'Windows could not unlock your personal key. Cached ticks are still available.'
function vault(dir, storage) {
  const path = join(dir, 'lse-key.bin')
  const available = async () => {
    if (!(await storage.isAsyncEncryptionAvailable())) throw Error('Encryption unavailable')
  }
  async function save(key) {
    await available()
    const bytes = await storage.encryptStringAsync(key)
    if (!bytes?.length) throw Error('Could not protect this key')
    atomicWrite(path, bytes)
  }
  return {
    connected: () => existsSync(path),
    save,
    async load() {
      await available()
      if (statSync(path).size > 16384) throw Error('Invalid credentials')
      const { result, shouldReEncrypt } = await storage.decryptStringAsync(readFileSync(path))
      if (shouldReEncrypt) await save(result)
      return result
    },
    remove: () => rmSync(path, { force: true }),
  }
}
function runWorker(workerData) {
  return new Promise((resolve, reject) => {
    const task = new Worker(join(__dirname, 'tick-worker.cjs'), { workerData })
    const failed = () => reject(Error('Could not read the local tick archive.'))
    task.once('error', failed)
    task.once('exit', failed)
    task.once('message', ({ error, value }) => (error ? reject(Error(error)) : resolve(value)))
  })
}
function ticks({
  root,
  credentials,
  enabled,
  prompt,
  confirm,
  signup,
  source = client,
  run = runWorker,
  clock = () => Math.floor(Date.now() / 1000),
}) {
  const dir = join(root, 'Weekly', 'LSE-NASDAQ100')
  const cache = tickStore(dir)
  let busy = false
  function state(notice, keySaved = false) {
    let data
    try {
      data = cache.snapshot()
    } catch (error) {
      if (error.code !== 'damaged') throw error
      // The independent MNQ/MES service can still use a verified key.
      data = {
        tickIssue: true,
        next: clock() + 3600,
        checked: 0,
        limitedUntil: 0,
        empty: [],
        status: '',
      }
    }
    data.connected = credentials.connected()
    if (keySaved) data.keySaved = true
    if (notice) data.status = notice
    else if (!data.connected) data.status = ''
    return JSON.stringify(data)
  }
  return async ({ action, days, symbol, week, step }) => {
    if (['microList', 'microRead', 'microFetch'].includes(action)) {
      const job = { dir: join(root, 'Weekly', 'LSE-Micros'), action, days, symbol, week, step }
      if (action !== 'microFetch') return run(job)
      if (busy) throw Error('A download is already running.')
      busy = true
      try {
        try {
          job.key = await credentials.load()
        } catch {
          return JSON.stringify({ issue: 'locked' })
        }
        return await run(job)
      } finally {
        busy = false
      }
    }
    if (['bars', 'minutes', 'tape'].includes(action)) return run({ dir, action, days })
    if (
      !['auto', 'check', 'load', 'connect', 'microConnect', 'disconnect', 'signup'].includes(
        action,
      ) ||
      busy
    )
      throw Error('Tick service unavailable')
    if (action === 'load') return state()
    if (action === 'auto' && !enabled()) return null
    busy = true
    try {
      if (action === 'signup') {
        await signup()
        return null
      }
      if (action === 'disconnect') {
        if (!(await confirm())) return null
        credentials.remove()
        return state()
      }
      const force = action !== 'auto'
      let key, latest
      if (action === 'connect' || action === 'microConnect') {
        const candidate = await prompt()
        if (candidate === null) return null
        if (typeof candidate !== 'string' || !/^[!-~]{16,512}$/.test(candidate))
          return state('Check the key format. Paste the complete API key without spaces.')
        key = candidate
        // Never replace a working key until the provider accepts the new one.
        try {
          if (action === 'microConnect') await source(key).checkFutures()
          else latest = await source(key).latest()
        } catch (error) {
          return state(message(error))
        }
        try {
          await credentials.save(key)
          if (action === 'microConnect') return state('Connected to London Strategic Edge.', true)
        } catch {
          return state(credentialsError)
        }
      } else {
        if (!credentials.connected()) return state()
        try {
          if (!cache.due(clock(), force)) return state()
        } catch (error) {
          if (error.code !== 'damaged') throw error
          return state()
        }
        try {
          key = await credentials.load()
        } catch {
          return state(credentialsError)
        }
      }
      try {
        await run({ dir, action: 'refresh', now: clock(), key, force, latest })
      } catch {
        return state('Tick update interrupted. Saved days are still available.')
      }
      return state()
    } finally {
      busy = false
    }
  }
}
module.exports = { ticks, vault }
