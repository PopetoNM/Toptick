import test from 'node:test'
import assert from 'node:assert/strict'
import { bar, executeMarket, lower, timeline } from '../src/engine.js'
import {
  available,
  calendarDay,
  catalogue,
  coversReplayTime,
  journalFeed,
  profileHistory,
  registerWeeklyHistory,
  windowAt,
} from '../src/history.js'
import { hasSeconds, market } from '../src/markets.js'
import { makeSession } from '../src/session-store.js'
import { chartSpecs, chooseWorkspace, setViewFrame } from '../src/workspace.js'
import {
  nextUpdateIndex,
  playbackMode,
  secondCursor,
  secondSource,
  switchPace,
  useSeconds,
} from '../src/replay-clock.js'
import { stream } from '../src/chart.js'
import { compositeSources } from '../src/composite.js'
import { createLiveProfile, liveOptions } from '../src/live-flow.js'
import { volumeNote } from '../src/flow-chart.js'
import { volumeHelp } from '../src/volume-studies.js'
import { resumeJournal, recordTrades } from '../src/journal.js'
import { previewCandles, previewSvg } from '../src/journal-charts.js'
import { reelData } from '../src/trade-reel.js'
import { paintReel } from '../src/reel-paint.js'

const DAY = 86400
const open = Date.parse('2026-03-16T09:30:00Z') / 1000
const flat = (t, p = 2000000, v = 1) => [t, p, p, p, p, v]
const packed = (rows) => Buffer.from(Int32Array.from(rows.flat()).buffer).toString('base64')
const credit = /Data: London Strategic Edge · 1s replay from ticks/

// Give both providers identical dates but conspicuously different prices and volumes.
function fixture(t, rows, minutes = rows.map(([time, ...rest]) => [time - (time % 60), ...rest])) {
  const calls = []
  const days = {}
  for (const [time] of rows) {
    const bounds = (days[calendarDay(time)] ??= [time, time, 0])
    bounds[1] = time
    bounds[2]++
  }
  const entry = {
    days,
    finished: true,
    rows: rows.length,
    first: rows[0][0],
    cursor: rows.at(-1)[0],
  }
  const catalog = { 'NQ-1': entry }
  registerWeeklyHistory(
    catalog,
    minutes.map(([time]) => flat(time, 3000000, 900)),
  )
  const previous = globalThis.window
  const lseTicks = {
    async postMessage({ action, days }) {
      calls.push({ action, days })
      assert.ok(['bars', 'minutes'].includes(action))
      assert.ok(days.length && days.at(-1) - days[0] < (action === 'bars' ? 10 : 160))
      const data = action === 'bars' ? rows : minutes
      return packed(data.filter(([time]) => days.includes(calendarDay(time))))
    },
  }
  globalThis.window = {
    webkit: { messageHandlers: { lseTicks, history: { postMessage: assert.fail } } },
  }
  t.after(() => {
    if (previous) globalThis.window = previous
    else delete globalThis.window
  })
  return { calls, catalog, entry, lseTicks }
}

test('new NQ sessions stay on their selected provider in single, linked and restored panes', () => {
  for (const classic of [false, true]) {
    const s = makeSession('NQ-1', open, { classic, fee: 1 })
    assert.deepEqual(s.tf, { NQ: 15 })
    assert.equal(s.active, 'NQ')
    assert.equal(s.account.r.symbol, 'NQ')
    assert.equal(s.account.r.classic, classic)
    assert.equal(s.both, false)
    assert.equal(s.base, 1)
    assert.equal(hasSeconds(s.active, s.source), true)
    assert.equal(playbackMode(s), 'updates')
    switchPace(s, 'bars')
    setViewFrame(s, 1)
    assert.equal(s.tf.NQ, 1)
    chooseWorkspace(s, 'grid')
    s.viewLink = true
    for (const frame of [3600, 5, 60, 1]) {
      setViewFrame(s, frame)
      for (const { state } of chartSpecs(s)) {
        assert.equal(state.source, 'NQ-1')
        assert.deepEqual(state.tf, { NQ: frame })
      }
    }
    switchPace(s, 'updates')
    const restored = JSON.parse(JSON.stringify(s))
    assert.equal(playbackMode(restored), 'updates')
    assert.ok(chartSpecs(restored).every(({ state }) => state.tf.NQ === 1))
    assert.equal(market('NQ', restored.source).size, 20)
    assert.equal(market('NQ', restored.source).tick, 0.25)
    for (const note of [
      volumeNote('NQ', restored.source),
      volumeHelp('vwap', 'NQ', restored.source),
    ]) {
      assert.match(note, /London Strategic Edge/)
      assert.doesNotMatch(note, /Yahoo/)
    }
  }
  const minuteReplay = makeSession('NQ-60', open)
  assert.deepEqual(minuteReplay.tf, { NQ: 900 })
  setViewFrame(minuteReplay, 1)
  assert.deepEqual(minuteReplay.tf, { NQ: 60 })
  assert.equal(hasSeconds('NQ', minuteReplay.source), false)
  assert.equal(useSeconds({ ...minuteReplay, speed: 1 }, { ends: new Set() }), false)
  assert.throws(() => switchPace(minuteReplay, 'updates'), /one-second/)
  assert.equal(secondSource('NQ-60'), null)
  assert.equal(secondSource('NQ-1'), null)
  assert.equal(secondSource('pair-60'), 'pair-1')
  assert.equal(secondSource('MNQ-60'), 'MNQ-1')
  assert.equal(secondSource('MES-60'), 'MES-1')
})

test('LSE replay, chart context and sparse updates never use the independent minute feed or a future candle', async (t) => {
  const earlier = open - 5 * DAY
  const rows = [flat(earlier + 6), flat(open + 2, 2000025, 3), flat(open + 9, 2000050, 4)]
  const { catalog, calls } = fixture(t, rows, [
    flat(earlier),
    [open, 2000025, 2000050, 2000025, 2000050, 7],
  ])
  const minuteReplay = await windowAt(catalog, 'NQ-60', open)
  assert.equal(minuteReplay.data.NQ[1], 3000000)
  assert.deepEqual(calls, [])
  const tape = await windowAt(catalog, 'NQ-1', open + 2)
  assert.deepEqual(calls, [
    { action: 'bars', days: [calendarDay(open)] },
    { action: 'minutes', days: [calendarDay(earlier)] },
  ])
  assert.equal(tape.id, 'NQ-1')
  assert.equal(tape.base, 1)
  assert.deepEqual([...tape.times], [open + 2, open + 9])
  assert.equal(tape.times[nextUpdateIndex(tape, 0, 'NQ')], open + 9)
  assert.deepEqual([...tape.context.NQ], flat(earlier))
  assert.equal(tape.longContext.NQ, undefined)
  assert.equal(bar(tape.data.NQ, 0, 'NQ').close, 20000.25)
  const read = stream(tape.data.NQ, tape.context.NQ, 100, tape.longContext.NQ, 'NQ')
  for (const tf of [60, 3600, DAY]) {
    const candles = read(open + 2, tf).rows
    assert.deepEqual(
      candles.map((c) => c.volume),
      [1, 3],
    )
    assert.equal(candles.at(-1).high, 20000.25)
    assert.equal(read(open + 9, tf).rows.at(-1).volume, 7)
    assert.equal(read(open + 2, tf).rows.at(-1).volume, 3)
  }
  assert.equal(secondCursor(minuteReplay, tape, 0), null)
  assert.throws(() => timeline(tape.data, 1), /NQ/)
  assert.throws(() => timeline(tape.data, 1, 'NQ-60'), /NQ/)
  assert.throws(() => timeline(minuteReplay.data, 60, 'NQ-1'), /NQ/)
  assert.throws(() => timeline({ ...tape.data, MES: tape.data.NQ }, 1, 'NQ-1'), /NQ/)
})

test('NQ composite profiles use LSE minutes through midnight and only revealed seconds after it', async (t) => {
  const yesterday = open - DAY
  const rows = [flat(yesterday, 2000000, 2), flat(open, 2000025, 3), flat(open + 3, 2000050, 4)]
  const { catalog, calls } = fixture(t, rows, [
    rows[0],
    [open, 2000025, 2000050, 2000025, 2000050, 7],
  ])
  const tape = await windowAt(catalog, 'NQ-1', open)
  const minutes = profileHistory(catalog, 'NQ', Infinity, () => {}, 60, tape.id)
  const range = { start: yesterday, end: open + 1 }
  const sources = () => compositeSources(minutes, tape.data.NQ, 1, range)
  assert.equal(sources().loading, true)
  await new Promise(setImmediate)
  assert.equal(sources().loading, false)
  const calculate = createLiveProfile('NQ')
  const result = () => calculate(sources().data, range, liveOptions('NQ'))
  assert.equal(result().volume, 5)
  range.end = open + 4
  assert.equal(result().volume, 9)
  const seconds = profileHistory(catalog, 'NQ', Infinity, () => {}, 1, tape.id)
  assert.ok(seconds(open, open + 4).loading)
  await new Promise(setImmediate)
  assert.deepEqual([...seconds(open, open + 4).data[0].data], rows.slice(1).flat())
  const n = calls.length
  const minuteReplay = profileHistory(catalog, 'NQ', Infinity, assert.fail, 60, 'NQ-60')
  assert.equal(minuteReplay(yesterday, open).data[0].data[1], 3000000)
  const blocked = profileHistory(catalog, 'NQ', Infinity, assert.fail, 1, 'NQ-60')
  assert.deepEqual(blocked(open, open + 4).data, [])
  assert.equal(calls.length, n)
})

test('append-only LSE trades reopen from bounded native reads and carry credit through export', async (t) => {
  const rows = [0, 1, 2, 10, 11, 12, 21, 22, 23].map((d) => flat(open + d * DAY, 2000000 + d * 25))
  const { catalog, calls } = fixture(t, rows)
  const s = makeSession('NQ-1', open, { classic: true, fee: 0 })
  resumeJournal(s)
  const order = { symbol: 'NQ', dir: 1, qty: 1 }
  executeMarket(s.account, order, 20000, open)
  executeMarket(s.account, { ...order, dir: -1 }, 20000.25, open + DAY)
  const data = Int32Array.from(rows.flat())
  recordTrades(s, s, { NQ: data })
  const trade = JSON.parse(JSON.stringify(s)).account.trades[0]
  assert.equal(trade.gross, 5)
  assert.equal(trade.journal.source, 'NQ-1')
  assert.equal(trade.journal.base, 1)
  assert.equal(trade.journal.bars, undefined)
  const bars = await journalFeed(catalog, 'NQ', 1, open, rows.at(-1)[0], trade.journal.source)
  assert.deepEqual(bars, data)
  assert.equal(calls.length, 3)
  const preview = previewCandles(trade, 1, bars)
  assert.match(previewSvg(trade, preview), credit)
  const reel = reelData(trade, bars, 1)
  assert.match(reel.credit, credit)
  assert.equal(reel.candles.at(-1).time, trade.end)
  assert.equal(
    reelData({ ...trade, journal: { source: 'NQ-60' } }, null, 60).credit,
    'Data: London Strategic Edge · 1m candles',
  )
  const labels = []
  const ctx = new Proxy(
    {
      fillText: (s) => labels.push(s),
      measureText: () => ({ width: 40 }),
      createLinearGradient: () => ({ addColorStop() {} }),
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  )
  const previous = globalThis.Path2D
  globalThis.Path2D = class {}
  t.after(() => {
    if (previous) globalThis.Path2D = previous
    else delete globalThis.Path2D
  })
  paintReel(
    { width: 1080, height: 1080, getContext: () => ctx },
    reel,
    { chart: 'candles', handle: '' },
    1,
  )
  assert.ok(labels.some((s) => credit.test(s)))
})

test('NQ registration, missing data and malformed native replies fail closed', async (t) => {
  const { catalog, entry, calls, lseTicks } = fixture(t, [flat(open)])
  const history = globalThis.window.webkit.messageHandlers.history
  history.postMessage = ({ feed }) => {
    assert.equal(feed, 'index')
    return JSON.stringify({ ...catalog, 'MNQ-1': entry })
  }
  assert.deepEqual(Object.keys(await catalogue()), ['MNQ-1'])
  assert.equal(available(catalog, 'NQ-1').size, 1)
  assert.equal(available({ 'NQ-1': catalog['NQ-60'] }, 'NQ-1').size, 0)
  assert.equal(available({ 'NQ-60': entry }, 'NQ-60').size, 0)
  await assert.rejects(journalFeed(catalog, 'NQ', 60, open, open, 'NQ-1'))
  await assert.rejects(journalFeed(catalog, 'NQ', 1, open, open, 'NQ-60'))
  await assert.rejects(journalFeed({}, 'NQ', 60, open, open))
  assert.deepEqual(calls, [])
  for (const reply of ['', packed([flat(open + 1)]), packed([flat(open), flat(open)])]) {
    lseTicks.postMessage = () => reply
    await assert.rejects(windowAt(catalog, 'NQ-1', open), /NQ-1/)
  }
  assert.equal((await windowAt(catalog, 'NQ-60', open)).data.NQ[1], 3000000)
})

test('contiguous ET midnight across LSE windows keeps the same second cursor and no false trade exit', async (t) => {
  const midnight = (calendarDay(open) + 7) * DAY
  const { catalog } = fixture(t, [flat(open), flat(midnight - 1), flat(midnight)])
  const first = await windowAt(catalog, 'NQ-1', open)
  assert.equal(first.more, calendarDay(midnight))
  assert.equal(first.ends.has(first.times.length - 1), false)
  const next = await windowAt(catalog, 'NQ-1', first.times.at(-1))
  assert.equal(next.times[lower(next.times, midnight)], midnight)
})

test('same-day jumps can continue on loaded NQ bars and bounded backtests until the archive changes', async (t) => {
  const { catalog } = fixture(t, [flat(open), flat(open + 60)])
  for (const id of ['NQ-60', 'NQ-1']) {
    const tape = await windowAt(catalog, id, open)
    assert.equal(coversReplayTime(tape, catalog, id, open), true)
    assert.equal(coversReplayTime(tape, { ...catalog, [id]: { ...catalog[id] } }, id, open), false)
    assert.equal(coversReplayTime(tape, catalog, id, open, open + 10), false)
  }
  const id = 'MNQ-1',
    endAt = open + 60
  const tape = { id, a: calendarDay(open) - 2, b: calendarDay(open), endAt, times: [open, endAt] }
  assert.equal(coversReplayTime(tape, catalog, id, endAt, endAt), true)
  assert.equal(coversReplayTime(tape, catalog, id, open + 23, endAt), false)
  assert.equal(coversReplayTime(tape, catalog, 'MES-1', endAt, endAt), false)
})
