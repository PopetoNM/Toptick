import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import * as engine from '../src/engine.js'
import * as history from '../src/history.js'
import * as clock from '../src/replay-clock.js'
import * as markets from '../src/markets.js'
import { classifyBreak } from '../src/breaks.js'
import { makeSession } from '../src/session-store.js'
import { fadedOutcome, fadedReader } from '../src/faded-outcome.js'
import { fadedEstimate } from '../src/faded-performance.js'
import { markFaded, checkEntries, recordPlan } from '../src/journal-position.js'
import { recordTrades } from '../src/journal.js'
import { reviewBounds } from '../src/journal-charts.js'
import { reversePlan } from '../src/geometry.js'

const day = 86400
const friday = Date.UTC(2026, 11, 4) / 1000
const at = friday + 9.5 * 3600
const row = (t, o, h = o, l = o, c = o, volume = 1) => [
  t,
  o * 100,
  h * 100,
  l * 100,
  c * 100,
  volume,
]
const order = (symbol, fields) => ({ symbol, dir: 1, qty: 1, sl: 0, tp: 0, ...fields })
const originalWindow = globalThis.window

function archive(t, feeds, onRead = () => {}) {
  const catalog = {}
  for (const [feed, rows] of Object.entries(feeds)) {
    const days = {}
    for (const [time] of rows) {
      const bounds = (days[history.calendarDay(time)] ??= [time, time, 0])
      bounds[1] = time
      bounds[2]++
    }
    catalog[feed] = { days, finished: true, rows: rows.length }
  }
  function postMessage({ feed, days }) {
    onRead(feed, days)
    const rows = feeds[feed]?.filter(([time]) => days.includes(history.calendarDay(time))) ?? []
    return Buffer.from(Int32Array.from(rows.flat()).buffer).toString('base64')
  }
  globalThis.window = { webkit: { messageHandlers: { history: { postMessage } } } }
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  })
  return catalog
}

// Run the app's actual replay loop in memory, replacing only UI, storage and frame scheduling.
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
const methods = [
  'advance',
  'forward',
  'ensureAhead',
  'indexAt',
  'play',
  'finerPlayback',
  'beginSeconds',
]
const functions = methods.map(
  (name) => app.match(new RegExp('^(?:async )?function ' + name + '\\([\\s\\S]*?^\\}', 'm'))[0],
)
async function replay(s, catalog) {
  const time = await history.windowAt(catalog, s.source, s.at, s.endAt)
  let frame,
    ms = 0
  const noop = () => {}
  const env = {
    ...engine,
    ...history,
    ...clock,
    ...markets,
    classifyBreak,
    recordTrades,
    checkEntries,
    s,
    catalog,
    time,
    feeds: time.data,
    charts: {},
    playing: false,
    loading: false,
    panel: '',
    playbackId: 0,
    timer: null,
    replayFallback: null,
    resumeClock: null,
    stamp: engine.clock,
    focused: () => s,
    active: () => s.active,
    $: () => ({}),
    performance: { now: () => ms },
    requestAnimationFrame: (fn) => {
      frame = fn
    },
    cancelAnimationFrame: noop,
    setTimeout: noop,
    clearTimeout: noop,
    show: noop,
    layout: noop,
    render: noop,
    chrome: noop,
    showPace: noop,
    reviewExit: () => false,
    side: noop,
  }
  return Function(
    ...Object.keys(env),
    'frame',
    `"use strict"
    const now = () => time.times[s.i]
    const save = () => { s.at = now(); recordTrades(s, s, feeds) }
    const pause = () => { playing = false }
    ${app.slice(app.indexOf('const atEnd ='), app.indexOf('async function source('))}
    ${functions.join('\n')}
    s.i = indexAt(time, s.at)
    return { now, advance, forward, ensureAhead, play, frame, atEnd, get data() { return feeds } }
  `,
  )(...Object.values(env), async (delta = 100) => {
    await setImmediate()
    assert.ok(frame, 'playback stopped before the next frame')
    const tick = frame
    frame = null
    tick((ms += delta))
    await setImmediate()
  })
}

const micro = {
  'MNQ-60': [row(at, 100), row(at + 60, 100, 103, 98, 98, 4), row(at + 120, 99)],
  'MNQ-1': [
    row(at + 59, 100),
    row(at + 60, 100),
    row(at + 61, 101),
    row(at + 62, 103),
    row(at + 63, 98),
    row(at + 120, 99),
  ],
}

for (const pending of [false, true]) {
  test(
    (pending ? 'working order' : 'open trade') +
      ' retains minute fills if second history omits the entry',
    async (t) => {
      for (const [speed, stage] of [
        [25, 'before'],
        [10, 'before'],
        [10, 'reading'],
        [10, 'cached'],
      ]) {
        const s = makeSession('MNQ-60', at, { classic: true, fee: 0 })
        s.speed = speed
        const submit = () =>
          engine.submitEntry(
            s.account,
            order('MNQ', { sl: 2, tp: 2, ...(pending && { stopEntry: 101 }) }),
            100,
            at,
          )
        let reads = 0
        const catalog = archive(t, micro, (feed) => {
          if (feed === 'MNQ-1' && ++reads === 1 && stage === 'reading') submit()
        })
        const p = await replay(s, catalog)
        if (stage === 'before') submit()
        p.play()
        await p.frame(50)
        if (stage === 'cached') submit()
        assert.equal(reads, 1)
        assert.ok(pending ? s.account.pending : s.account.open)
        for (let i = 0; i < 30 && !s.account.trades.length; i++) await p.frame(250)
        const [trade] = s.account.trades
        assert.equal(s.source, 'MNQ-60')
        assert.equal(trade.why, 'Stop')
        assert.equal(trade.net, -4)
        assert.equal(trade.journal.source, 'MNQ-60')
        assert.ok(reviewBounds(trade, trade.journal.base, p.data.MNQ))
      }
    },
  )
}

for (const pending of [false, true])
  test(
    (pending ? 'Working' : 'Open') +
      ' orders on complete seconds have identical outcomes at all clock speeds',
    async (t) => {
      const complete = { ...micro, 'MNQ-1': [row(at, 100), ...micro['MNQ-1'].slice(1)] }
      const results = []
      for (const speed of [2, 10, 25, 100]) {
        const s = makeSession('MNQ-60', at, { classic: true, fee: 0 })
        s.speed = speed
        const p = await replay(s, archive(t, complete))
        engine.submitEntry(
          s.account,
          order('MNQ', { sl: 2, tp: 2, ...(pending && { stopEntry: 101 }) }),
          100,
          at,
        )
        p.play()
        for (let i = 0; i < 60 && !s.account.trades.length; i++) await p.frame(250)
        const trade = s.account.trades[0]
        assert.equal(s.source, 'MNQ-1')
        assert.ok(reviewBounds(trade, trade.journal.base, p.data.MNQ))
        results.push([trade.net, trade.why, trade.end])
      }
      for (const result of results) assert.deepEqual(result, results[0])
      assert.equal(results[0][0], pending ? 4 : 6)
    },
  )
test('flat promotion reveals only due seconds and subsequent fills follow real seconds', async (t) => {
  const s = makeSession('MNQ-60', at, { classic: true, fee: 0 })
  s.speed = 10
  const p = await replay(s, archive(t, micro))
  p.play()
  await p.frame(50)
  assert.equal(s.source, 'MNQ-60')
  await p.frame(50)
  assert.equal(s.source, 'MNQ-1')
  assert.equal(p.now(), at + 60)
  engine.executeMarket(s.account, order('MNQ', { sl: 2, tp: 2 }), 100, p.now())
  await p.frame()
  assert.equal(s.account.trades.length, 0)
  await p.frame()
  assert.equal(s.account.trades[0].why, 'Target gap')
  assert.equal(s.account.trades[0].end, at + 62)
})

test('extending a completed backtest ratchets EOD only across a futures session boundary', async () => {
  for (const sameSession of [false, true]) {
    const start = friday + (sameSession ? 24 : 17) * 3600 - 120
    const next = sameSession ? friday + day : friday + 2 * day + 18 * 3600
    const catalog = {}
    history.registerWeeklyHistory(catalog, [
      row(start, 20000),
      row(start + 60, 20000, 20040, 20000, 20040),
      row(next, 20040),
      row(next + 60, 20040, 20040, 19980, 20040),
      row(next + 120, 20040),
    ])
    const s = makeSession('NQ-60', start, { fee: 0 }, 'Test', friday + day - 1)
    const p = await replay(s, catalog)
    engine.executeMarket(s.account, order('NQ'), 20000, start)
    p.advance(1)
    assert.equal(s.account.trades[0].why, 'Backtest end')
    const restored = JSON.parse(JSON.stringify(s))
    delete restored.endAt
    const full = await replay(restored, catalog)
    full.advance(2)
    const a = restored.account
    assert.equal(a.floor, sameSession ? 24000 : 24800)
    assert.equal(a.trades.length, 1)
    engine.executeMarket(a, order('NQ'), 20040, next)
    full.advance(3)
    assert.equal(a.status, sameSession ? 'In progress' : 'Failed')
    if (!sameSession) assert.equal(a.trades[1].exit, 19990)
  }
})

test('best day at exactly 40% passes, one cent short and fractional cents do not', () => {
  for (const short of [0, 0.01]) {
    const a = engine.account()
    a.pnl = { 1: 512.2, 2: 384.3, 3: 384 - short }
    a.balance += 1280.5 - short
    engine.processBar(a, { time: at, symbol: 'MNQ', open: 100, low: 100, high: 100, close: 100 })
    const m = engine.metrics(a, 0)
    assert.equal(m.needed, 1280.5)
    assert.equal(a.status, short ? 'In progress' : 'Passed')
    if (!short) assert.equal(m.ratio, 40)
  }
  assert.equal(engine.profitGoal(engine.defaults, 512.21), 1280.53)
  assert.equal(engine.profitGoal({ target: 100, consistency: 0 }, 512.21), 100)
})

test('paired fades ignore solo wicks on either leg but keep hits on the last shared bar', async (t) => {
  for (const base of [1, 60])
    for (const symbol of ['MNQ', 'MES']) {
      const source = 'pair-' + base
      const resume = at + engine.gapLimit(base) + 5 * base
      const rows = [
        row(at, 100),
        row(at + base, 101),
        row(at + 2 * base, 102),
        row(at + 10 * base, 100),
        row(resume, 100),
      ]
      const catalog = archive(t, {
        [symbol + '-' + base]: rows,
        [(symbol === 'MNQ' ? 'MES' : 'MNQ') + '-' + base]: [rows[0], rows[1], rows.at(-1)],
      })
      const plan = {
        symbol,
        dir: 1,
        entry: 100,
        target: 102,
        stop: 98,
        start: at,
        journal: { base, source },
      }
      const s = makeSession(source, at + base, { classic: true })
      const read = fadedReader(catalog)
      assert.equal((await fadedOutcome(plan, s, read)).state, 'active')
      s.at = resume
      const outcome = await fadedOutcome(plan, s, read)
      assert.equal(outcome.state, 'gap')
      assert.equal(fadedEstimate(plan, outcome, s), null)
      assert.equal((await fadedOutcome({ ...plan, target: 101 }, s, read)).at, at + base)
      const solo = { ...plan, journal: { base, source: symbol + '-' + base } }
      assert.equal((await fadedOutcome(solo, s, read)).at, at + 2 * base)
    }
})

test('paired fades at midnight preserve a shared wick without loading tomorrow’s prices', async (t) => {
  const midnight = friday + day
  const reads = []
  const catalog = archive(
    t,
    {
      'MNQ-1': [row(midnight - 3, 100), row(midnight - 1, 102), row(midnight + 1, 105)],
      'MES-1': [
        row(midnight - 3, 5000),
        row(midnight - 2, 5000),
        row(midnight, 5000),
        row(midnight + 1, 5000),
      ],
    },
    (_, days) => reads.push(...days),
  )
  const plan = { symbol: 'MNQ', entry: 100, dir: 1, target: 102, stop: 98, start: midnight - 3 }
  const s = makeSession('pair-1', midnight - 1)
  const read = fadedReader(catalog)
  assert.equal((await fadedOutcome(plan, s, read)).at, midnight - 1)
  assert.equal((await fadedOutcome({ ...plan, target: 105 }, s, read)).state, 'active')
  assert.ok(!reads.includes(history.calendarDay(midnight)))
  s.at = midnight + 1
  assert.equal((await fadedOutcome({ ...plan, target: 105 }, s, read)).at, midnight + 1)
})

test('flipped drawings leave the original faded plan and notes intact after the new fill', () => {
  const s = makeSession('MNQ-1', at)
  const long = {
    symbol: 'MNQ',
    type: 'long',
    a: { t: at, v: 100 },
    b: { t: at + 10, v: 98 },
    reward: 3,
    planNotes: { note: 'Skipped long', review: { grade: 'B' } },
  }
  const original = markFaded(s, long, at, s)
  const short = reversePlan(long)
  s.drawings = [short]
  assert.equal(short.planId, undefined)
  assert.equal(short.planNotes, undefined)
  const flipped = markFaded(s, short, at, s)
  assert.equal(flipped.dir, -1)
  assert.notEqual(flipped.planId, original.planId)
  engine.executeMarket(
    s.account,
    order('MNQ', { dir: -1, entryView: { planId: short.planId, planNotes: short.planNotes } }),
    100,
    at,
  )
  recordTrades(s, s, {})
  assert.equal(s.account.open.note, undefined)
  assert.equal(s.account.open.review, undefined)
  assert.deepEqual(s.fadedSetups, [original])
  assert.equal(original.note, 'Skipped long')
  assert.equal(original.review.grade, 'B')
})

test('a week-long hole advances on the next step or elapsed tick without revealing the next price early', async (t) => {
  const next = at + 7 * day
  const catalog = archive(t, {
    'MNQ-1': [row(at, 100), row(at + 1, 100), row(next, 101), row(next + 1, 102)],
  })
  for (const elapsed of [false, true]) {
    const s = makeSession('MNQ-1', at + 1)
    s.byUpdate = !elapsed
    const p = await replay(s, catalog)
    await p.ensureAhead()
    assert.equal(p.now(), at + 1)
    assert.equal(engine.series(p.data.MNQ, p.now(), 1, 1)[0].close, 100)
    if (elapsed) {
      s.speed = 10
      p.play()
      await p.frame()
    } else await p.forward()
    assert.equal(p.now(), next)
    assert.equal(engine.series(p.data.MNQ, p.now(), 1, 1)[0].close, 101)
  }
  const cutoff = makeSession('MNQ-1', at + 1, {}, 'Test', friday + day - 1)
  const p = await replay(cutoff, catalog)
  await p.ensureAhead()
  assert.ok(p.atEnd())
  assert.equal(p.data.MNQ.at(-6), at + 1)
})

test('a long paired gap skips dates without shared runs and avoids loading the entire missing leg', async (t) => {
  const unavailable = at + 12 * day
  const empty = at + 18 * day
  const next = at + 30 * day
  const reads = []
  const catalog = archive(
    t,
    {
      'MNQ-1': [at, unavailable, empty, empty + 700, next, next + 1].map((time) => row(time, 100)),
      'MES-1': [at, empty + 350, next, next + 1].map((time) => row(time, 5000)),
    },
    (feed, days) => {
      if (feed === 'MNQ-1') reads.push(...days)
    },
  )
  const p = await replay(makeSession('pair-1', at), catalog)
  await p.ensureAhead()
  await p.forward()
  assert.equal(p.now(), next)
  assert.ok(!reads.includes(history.calendarDay(unavailable)))
})

test('minute playback crosses a gap longer than the 65-day lookahead', async () => {
  const next = at + 170 * day
  const catalog = {}
  history.registerWeeklyHistory(catalog, [row(at, 20000), row(next, 20100), row(next + 60, 20200)])
  const s = makeSession('NQ-60', at)
  s.step = 60
  const p = await replay(s, catalog)
  await p.ensureAhead()
  await p.forward()
  assert.equal(p.now(), next)
})

test('flat replay skips candles but remembers the first touch of each unfilled position', async (t) => {
  const s = makeSession('MNQ-60', at, { classic: true })
  const p = await replay(s, archive(t, { 'MNQ-60': micro['MNQ-60'] }))
  const d = { symbol: 'MNQ', type: 'short', a: { t: at, v: 102 }, b: { t: at + 180, v: 104 } }
  s.drawings.push(d)
  const plan = recordPlan(s, d, at, s, p.data.MNQ)
  assert.equal(plan.status, 'pending')
  p.advance(2)
  assert.equal(plan.status, 'missed')
  assert.equal(plan.touchedAt, at + 60)
  assert.equal(s.account.trades.length, 0)
})
