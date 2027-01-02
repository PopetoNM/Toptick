import test from 'node:test'
import assert from 'node:assert/strict'
import {
  microHistory,
  microJobs,
  weekOf,
  firstDay,
  lastDay,
  addMicroPages,
} from '../src/micro-history.js'
import {
  available,
  windowAt,
  journalFeed,
  profileHistory,
  microSpan,
  coversReplayTime,
} from '../src/history.js'
import { makeSession } from '../src/session-store.js'
import { market, providerCredit } from '../src/markets.js'
import { sessionMarkets } from '../src/session-design.js'
import { fadedReader } from '../src/faded-outcome.js'

const open = (d) => d * 86400 + 34200
const page = (symbol, week = firstDay) => ({
  symbol,
  week,
  days: [[week + 1, open(week + 1), open(week + 1) + 2, 2, 1]],
})
const pair = (week) => ['MNQ', 'MES'].map((s) => page(s, week))
const id = 'pair-lse-1'
function fixture(pages = [], handler = ({ symbol, week }) => ({ page: page(symbol, week) })) {
  const req = [],
    changes = [],
    stored = [],
    index = {},
    ticks = { connected: true }
  let timer,
    now = 1000
  const service = microHistory({
    bridge: {
      async postMessage(q) {
        if (q.action === 'microList') return JSON.stringify(pages)
        assert.equal(q.action, 'microFetch')
        req.push(q)
        return JSON.stringify(await handler(q))
      },
    },
    index,
    ticks: { state: () => ticks },
    clock: () => now,
    delay(fn, ms) {
      timer = { fn, ms }
      return timer
    },
    cancel() {
      timer = undefined
    },
    persist: (s) => stored.push(s),
    notify: (s) => changes.push(s),
  })
  async function tick() {
    assert.ok(timer)
    const { fn, ms } = timer
    timer = undefined
    now += ms / 1000
    await fn()
  }
  return { service, tick, req, index, changes, stored, ticks, wait: () => timer?.ms }
}

test('Both months at the bounds and all 399 weeks are scheduled once, requested week first', () => {
  assert.equal(new Date(firstDay * 86400000).toISOString().slice(0, 10), '2019-05-05')
  assert.equal(new Date(lastDay * 86400000).toISOString().slice(0, 10), '2026-12-21')
  for (const date of [firstDay, firstDay + 1404, lastDay]) {
    const jobs = microJobs(date, true)
    assert.equal(jobs.length, 798)
    assert.equal(new Set(jobs.map((x) => JSON.stringify(x))).size, 798)
    assert.deepEqual(jobs.slice(0, 2), microJobs(date, false))
    assert.equal(jobs[0].week, weekOf(date))
    assert.ok(
      jobs.every(({ week }) => week >= firstDay && week <= lastDay && week === weekOf(week)),
    )
  }
  for (const day of [firstDay - 1, lastDay + 1, NaN, firstDay + 0.1])
    assert.throws(() => microJobs(day, true))
})
test('Personal key download is opt-in, pauses and resumes with just the outstanding market', async () => {
  const a = fixture()
  await a.service.init()
  assert.equal(a.wait(), undefined)
  const day = firstDay + 1
  a.service.start(day)
  await a.tick()
  assert.equal(a.wait(), 1200)
  assert.deepEqual(a.service.coverage(day).options, ['MNQ-lse-1'])
  a.service.pause(true)
  assert.equal(a.wait(), undefined)
  const b = fixture([page('MNQ')])
  await b.service.init(a.stored.at(-1))
  assert.equal(b.wait(), undefined)
  b.service.pause(false)
  await b.tick()
  assert.deepEqual(b.changes, ['MES'])
  assert.deepEqual(b.service.coverage(day).options, [id, 'MNQ-lse-1', 'MES-lse-1'])
  assert.equal(b.stored.at(-1), null)
  assert.equal(b.wait(), undefined)
  assert.deepEqual(b.service.coverage(day + 1).options, [])
})
test('Throttle survives restart, and a disconnected key never starts an export', async () => {
  const a = fixture([], () => ({ issue: 'limited', seconds: 3600 }))
  await a.service.init()
  a.service.start(firstDay, true)
  await a.tick()
  assert.equal(a.wait(), 3600000)
  const b = fixture()
  await b.service.init(a.stored.at(-1))
  await b.tick()
  assert.equal(b.wait(), 3600000)
  assert.equal(b.req.length, 0)
  b.ticks.busy = true
  await b.tick()
  assert.equal(b.wait(), 4000)
  b.ticks.busy = false
  b.ticks.connected = false
  await b.tick()
  assert.equal(b.wait(), undefined)
  assert.equal(b.service.state().plan.paused, true)
  assert.equal(b.req.length, 0)
})
test('A provider-confirmed gap does not stall other contracts or get marked complete', async () => {
  const a = fixture([], ({ symbol }) =>
    symbol === 'MNQ' ? { issue: 'missing' } : { page: page(symbol) },
  )
  await a.service.init()
  a.service.start(firstDay)
  await a.tick()
  const b = fixture()
  await b.service.init(a.stored.at(-1))
  await b.tick()
  assert.deepEqual(b.changes, ['MES'])
  assert.equal(b.service.state().plan.paused, true)
  assert.deepEqual(b.service.coverage(firstDay + 1).missing, ['MNQ'])
  assert.equal(b.service.coverage(firstDay + 1).complete, false)
  b.service.pause(false)
  await b.tick()
  assert.deepEqual(b.changes, ['MES', 'MNQ'])
  assert.equal(b.service.state().plan, null)
})
test('The full plan survives restart, skips every saved block and ends with all 798 exports', async () => {
  const a = fixture()
  await a.service.init()
  a.service.start(20250, true)
  for (let i = 0; i < 100; i++) await a.tick()
  const b = fixture(a.req.map(({ symbol, week }) => page(symbol, week)))
  await b.service.init(a.stored[0])
  for (let i = 100; i < 798; i++) await b.tick()
  assert.equal(b.service.state().done, 798)
  assert.equal(b.service.state().plan, null)
  assert.equal(b.wait(), undefined)
  assert.equal(b.req.length, 698)
  assert.deepEqual(b.service.coverage(lastDay).count, [399, 399])
})
test('Invalid blocks, wrong market and an unavailable provider keep previous weeks untouched', async () => {
  const index = {}
  for (const bad of [
    { ...page('MNQ'), week: 0 },
    page('NQ'),
    { ...page('MNQ'), days: [] },
    { ...page('MNQ'), days: [[firstDay, 0, 1, 1, 1]] },
    {
      ...page('MES', weekOf(lastDay)),
      days: [[lastDay, open(lastDay), lastDay * 86400 + 43200, 1, 1]],
    },
  ]) {
    assert.throws(() => addMicroPages(index, [page('MNQ'), bad]))
    assert.deepEqual(index, {})
  }
  for (const answer of [
    { issue: 'access' },
    { issue: 'unavailable' },
    { page: page('MES') },
    { page: page('MNQ', firstDay + 14) },
  ]) {
    const a = fixture(pair(firstDay), () => answer)
    await a.service.init()
    a.service.start(firstDay + 7)
    await a.tick()
    assert.equal(a.service.state().plan.paused, true)
    assert.equal(a.wait(), undefined)
    assert.deepEqual(a.service.coverage(firstDay + 1).count, [1, 1])
  }
})
test('The picker, paired replay, journal and volume profile stay on personal LSE bars across disjoint weeks', async (t) => {
  const previous = globalThis.window
  t.after(() => {
    if (previous) globalThis.window = previous
    else delete globalThis.window
  })
  const calls = []
  const first = firstDay + 1,
    at = open(first)
  const lseTicks = {
    async postMessage({ action, symbol, days, step }) {
      assert.equal(action, 'microRead')
      calls.push([symbol, days, step])
      const p = symbol === 'MNQ' ? 750000 : 290000
      const rows = days.flatMap((d) =>
        step === 60
          ? [open(d), p, p, p, p, 10]
          : [open(d), p, p, p, p, 4, open(d) + 2, p, p, p, p, 6],
      )
      return Buffer.from(Int32Array.from(rows).buffer).toString('base64')
    },
  }
  globalThis.window = {
    webkit: { messageHandlers: { lseTicks, history: { postMessage: assert.fail } } },
  }
  const original = { days: { [first]: [at, at + 60, 61] }, rows: 61 }
  const index = { 'MNQ-1': original, 'MES-1': original }
  addMicroPages(index, [...pair(firstDay), ...pair(firstDay + 14), page('MNQ', firstDay + 7)])
  assert.deepEqual(microSpan(index, id, first), [firstDay, firstDay + 6])
  assert.deepEqual([...available(index, id).keys()], [first, first + 14])
  assert.equal(available(index, 'pair-1').get(first)[1], at + 60)
  assert.equal(available(index, id).get(first)[1], at + 2)
  const s = makeSession(id, at)
  assert.equal(s.base, 1)
  assert.equal(s.both, true)
  assert.equal(market(s.active, id).venue, 'London Strategic Edge')
  assert.match(providerCredit(id), /1s candles/)
  assert.equal(sessionMarkets(['pair-60', 'pair-1', id], id, () => true).length, 2)
  const tape = await windowAt(index, id, at)
  assert.deepEqual([...tape.times], [at, at + 2])
  assert.equal(tape.more, undefined)
  assert.equal(tape.data.MES[1], 290000)
  assert.equal(tape.data.MNQ[5], 4)
  assert.equal(coversReplayTime(tape, index, id, at), true)
  await assert.rejects(windowAt(index, id, open(first + 7)), /Download/)
  assert.equal((await journalFeed(index, 'MNQ', 1, at, at + 2, id))[1], 750000)
  await assert.rejects(journalFeed(index, 'MES', 1, at, at + 2, 'MNQ-lse-1'), /mismatch/)
  const reader = fadedReader(index)
  assert.equal((await reader('MES', 1, at, at + 2, id)).data.MES[5], 4)
  const { promise, resolve } = Promise.withResolvers()
  const profile = profileHistory(index, 'MNQ', first + 1, resolve, 60, id)
  assert.ok(profile(at, at + 4).loading)
  await promise
  assert.equal(profile(at, at + 4).data[0].data[5], 10)
  addMicroPages(index, [page('MES', firstDay + 7)])
  assert.equal(coversReplayTime(tape, index, id, at), false)
  assert.equal((await windowAt(index, id, at)).more, first + 7)
  assert.deepEqual((await windowAt(index, id, open(first + 14))).context.MES.length, 12)
  assert.equal(index['MNQ-1'], original)
  lseTicks.postMessage = async () => ''
  await assert.rejects(windowAt(index, id, at), /Incomplete/)
})

test('All prop presets accept each personal source with the same micro limits and fees', async () => {
  const { firms, firmRules, nextAttempt } = await import('../src/prop.js')
  const at = open(firstDay + 1)
  for (const [firm, info] of Object.entries(firms)) {
    for (const size of info.sizes) {
      const stage =
        info.plans?.find((p) => p.size === size)?.eval === null ? 'funded' : 'evaluation'
      const read = (source) => firmRules({ firm, size, stage, at, source })
      for (const symbol of ['MNQ', 'MES', 'pair']) {
        const source = symbol + '-lse-1'
        const rules = read(source)
        assert.deepEqual(rules, read(symbol + '-1'))
        const s = makeSession(source, at, rules)
        if (stage === 'funded') {
          assert.equal(s.account.r.prop.stage, 'funded')
          assert.throws(() => nextAttempt(s, at + 1, 'activate'))
          continue
        }
        s.account.status = 'Passed'
        assert.equal(nextAttempt(s, at + 1, 'activate', 'standard').source, source)
      }
      for (const invalid of ['NQ-lse-1', 'pair-lse-60', 'BTCUSDT-lse-1'])
        assert.throws(() => read(invalid))
    }
  }
})

test('Dec 7 micros distinguish locked storage from rejection and resume the selected week', async () => {
  const d = Date.UTC(2026, 11, 7) / 86400000
  for (const [issue, msg] of [
    ['locked', /unlock/],
    ['key', /recognize/],
  ]) {
    let blocked = true
    const a = fixture([], ({ symbol, week }) =>
      blocked ? { issue } : { page: page(symbol, week) },
    )
    await a.service.init()
    a.service.start(d)
    await a.tick()
    assert.equal(a.service.state().plan.paused, true)
    assert.match(a.service.state().notice, msg)
    blocked = false
    a.service.pause(false)
    await a.tick()
    await a.tick()
    assert.equal(a.service.coverage(d).complete, true)
    assert.ok(a.req.every((j) => j.week === d - 1))
  }
})
