import test from 'node:test'
import assert from 'node:assert/strict'
import {
  available,
  calendarDay,
  nearest,
  nextOpen,
  profileHistory,
  registerWeeklyHistory,
  symbols,
  windowAt,
} from '../src/history.js'
import {
  hasSeconds,
  isExtra,
  market,
  marketSymbols,
  setMinuteProvider,
  minuteProvider,
  providerCredit,
  pointValue,
  sourceZone,
} from '../src/markets.js'
import {
  account,
  bar,
  executeMarket,
  lower,
  metrics,
  place,
  processBar,
  timeline,
} from '../src/engine.js'
import { chartSpecs, chooseWorkspace, setViewFrame, workspaceOptions } from '../src/workspace.js'
import { resolveJump, sessionsFor } from '../src/jumps.js'
import { classifyBreak } from '../src/breaks.js'
import { stream } from '../src/chart.js'
import { newsForDay, registerWeeklyNews } from '../src/news.js'
import { volumeNote } from '../src/flow-chart.js'
import { createLiveProfile, liveOptions } from '../src/live-flow.js'
import { buildProfile, flowSettings } from '../src/orderflow.js'
import { positionOutcome } from '../src/position-view.js'
import { startPlan } from '../src/geometry.js'

const DAY = 86400
const et = (stamp) => Date.parse(stamp + 'Z') / 1000
const flat = (t, price = 2010000, volume = 1) => [t, price, price, price, price, volume]
const session = () => ({ source: 'NQ-60', active: 'NQ', base: 60, tf: { NQ: 900 } })

test('NQ is an ET E-mini with no paired workspace, MNQ tape preset or subminute charts', () => {
  assert.ok(marketSymbols.includes('NQ'))
  assert.equal(isExtra('NQ'), false)
  assert.equal(market('NQ').venue, 'London Strategic Edge · NASDAQ100')
  assert.equal(sourceZone('NQ'), 'ET')
  assert.equal(market('NQ').tick, 0.25)
  assert.deepEqual(['MNQ', 'MES', 'NQ'].map(pointValue), [2, 5, 20])
  assert.deepEqual(['MNQ', 'MES', 'NQ'].map(hasSeconds), [true, true, false])
  assert.match(volumeNote('NQ'), /London Strategic Edge · NASDAQ100/)
  assert.doesNotMatch(volumeNote('NQ'), /Alltra/)
  assert.match(volumeNote('MNQ'), /Alltra/)
  const s = session()
  assert.deepEqual(
    workspaceOptions(s, 'NQ').map(([id]) => id),
    ['single', 'side', 'stack', 'grid'],
  )
  assert.throws(() => chooseWorkspace(s, 'auction'), /MNQ/)
  chooseWorkspace(s, 'grid')
  s.viewLink = true
  setViewFrame(s, 15)
  for (const pane of chartSpecs(s)) {
    assert.equal(pane.symbol, 'NQ')
    assert.deepEqual(pane.state.tf, { NQ: 60 })
  }
})

test('standalone NQ orders, bars, fees and session close cannot affect other instruments', () => {
  const order = { symbol: 'NQ', dir: -1, qty: 2, sl: 0, tp: 0 }
  const candle = { symbol: 'NQ', time: 120, open: 20100, high: 20100, low: 20099, close: 20099 }
  for (const classic of [false, true]) {
    const a = account({ symbol: 'NQ', classic, fee: 1 })
    for (const symbol of ['MNQ', 'MES', 'BTCUSDT', 'EURUSD']) {
      const other = account({ symbol, classic })
      assert.throws(() => place(other, order))
      assert.throws(() => place(a, { ...order, symbol }))
      processBar(other, candle, true)
      assert.equal(other.lastBarTime, undefined)
    }
    assert.throws(() => executeMarket(a, order, 20100.1, 60), /market price/)
    executeMarket(a, order, 20100, 60)
    assert.equal(metrics(a, 20099.75).unreal, 10)
    processBar(a, { ...candle, symbol: 'MNQ' }, true)
    assert.equal(a.lastBarTime, 60)
    processBar(a, candle, true)
    assert.equal(a.trades[0].why, 'Session close')
    assert.equal(a.trades[0].gross, 40)
    assert.equal(a.trades[0].net, 36)
    assert.equal(a.balance, a.r.cash + 36)
  }
})

test('offline NQ selection, date jumps and real gaps leave paired dates and prices independent', async () => {
  const fri = et('2026-12-18T16:59')
  const sun = et('2026-12-20T18:00')
  const mon = et('2026-12-21T09:30')
  const micro = { days: { [calendarDay(fri)]: [fri - 60, fri, 2] } }
  const catalog = { 'MNQ-60': micro, 'MES-60': micro }
  const pair = available(catalog, 'pair-60')
  const times = [fri, sun, mon - 60, mon, mon + 60]
  const entry = registerWeeklyHistory(
    catalog,
    times.map((t) => flat(t)),
  )
  assert.deepEqual(Object.keys(catalog), ['MNQ-60', 'MES-60', 'NQ-60'])
  assert.equal(catalog['NQ-60'], entry)
  assert.deepEqual(entry.days[calendarDay(mon)], [mon - 60, mon + 60, 3])
  assert.equal(entry.first, fri)
  assert.equal(entry.cursor, mon + 60)
  assert.equal(entry.rows, 5)
  assert.equal(catalog['MNQ-60'], micro)
  assert.equal(catalog['MES-60'], micro)
  assert.deepEqual(available(catalog, 'pair-60'), pair)
  assert.deepEqual(symbols('pair-60'), ['MNQ', 'MES'])
  assert.deepEqual(symbols('NQ-60'), ['NQ'])
  assert.equal(available(catalog, 'NQ-1').size, 0)
  assert.equal(available(catalog, 'NQ-3600').size, 0)
  await assert.rejects(windowAt(catalog, 'NQ-1', mon))
  assert.deepEqual(profileHistory(catalog, 'NQ', Infinity, assert.fail, 1)(fri, mon).data, [])
  const s = session()
  const load = (id, at) => windowAt(catalog, id, at)
  const tape = await load(s.source, fri)
  assert.deepEqual(Object.keys(tape.data), ['NQ'])
  assert.ok(tape.data.NQ instanceof Int32Array)
  assert.throws(() => timeline({ ...tape.data, MNQ: tape.data.NQ }, 60))
  assert.throws(() => timeline(tape.data, 1))
  assert.deepEqual([...tape.times], times)
  assert.deepEqual([...tape.breaks], [0, 1, 4])
  assert.equal(classifyBreak('NQ', fri, sun).kind, 'weekend')
  assert.equal(classifyBreak('NQ', sun, mon - 60).kind, 'gap')
  assert.equal(nearest(tape.days, fri + DAY), calendarDay(sun))
  assert.equal(nextOpen(tape.days, fri), mon)
  for (const [id, expected] of [
    ['ny', mon],
    ['next', sun],
  ]) {
    const target = sessionsFor(s).find((item) => item.id === id)
    const result = await resolveJump(s, tape.days, fri, target, load)
    assert.equal(result.tape.times[result.i], expected)
  }
})

test('earlier hours, minute profiles and position drawings meet at midnight without future data', async () => {
  const t = et('2026-01-06T00:00')
  const at = t + 159 * DAY
  const more = t + 225 * DAY
  const rows = [
    [t - 120, 2010000, 2010025, 2009975, 2010025, 3],
    [t - 60, 2010025, 2010100, 2010000, 2010050, 5],
    flat(t, 2010050, 7),
    flat(t + 60, 2012000, 1000),
    flat(at),
    flat(more - 60),
    flat(more),
  ]
  const catalog = {}
  registerWeeklyHistory(catalog, rows)
  const tape = await windowAt(catalog, 'NQ-60', at)
  const feed = tape.data.NQ
  const hours = tape.longContext.NQ
  assert.equal(tape.more, calendarDay(more))
  assert.equal(tape.ends.has(tape.times.length - 1), false)
  assert.equal((await windowAt(catalog, 'NQ-60', more)).times.at(-1), more)
  assert.equal(feed[0], t)
  assert.deepEqual([...hours], [t - 3600, 2010000, 2010100, 2009975, 2010050, 8])
  const read = stream(feed, null, 50, hours, 'NQ')
  const olderMinutes = profileHistory(catalog, 'NQ', tape.minuteStart, assert.fail)
  const history = profileHistory(catalog, 'NQ', Infinity, assert.fail)
  const older = olderMinutes(t - 120, t + 120).data
  assert.deepEqual([...older[0].data], rows.slice(0, 2).flat())
  const plan = startPlan({ type: 'long', symbol: 'NQ', a: { v: 20100, t: t - 120 } }, t, 1)
  const calculate = createLiveProfile('NQ')
  for (const [now, volume] of [
    [t, 15],
    [t + 60, 1015],
    [t, 15],
  ]) {
    const list = read(now, DAY).rows
    assert.equal(list.length, 1)
    assert.equal(list[0].volume, volume)
    assert.equal(list[0].time, t - 21600)
    const range = { start: t - 120, end: now + 60 }
    const all = history(range.start, range.end).data
    const p = calculate(all, range, liveOptions('NQ'))
    assert.equal(p.volume, volume)
    assert.equal(p.last, now)
    assert.equal(p.resolution, '1m')
    assert.equal(p.close, list[0].close)
    for (const type of ['profile', 'tpo']) {
      const settings = flowSettings({ symbol: 'NQ', type })
      const fixed = buildProfile(
        [...older, { data: feed, step: 60 }],
        range,
        type,
        settings,
        DAY,
        'NQ',
      )
      assert.equal(fixed.volume, volume)
      assert.equal(fixed.resolution, '1m')
    }
    const outcome = positionOutcome(plan, { feed, olderMinutes, now, tf: DAY, base: 60 })
    assert.equal(outcome.status, 'target')
    assert.equal(outcome.time, t - 60)
  }
})

test('refresh replaces NQ minutes and hours together while existing windows and profiles stay intact', async () => {
  const t = et('2026-01-05T09:30')
  const at = t + 180 * DAY
  const catalog = {}
  const rows = [flat(t), flat(at)]
  const first = registerWeeklyHistory(catalog, rows)
  const tape = await windowAt(catalog, 'NQ-60', at)
  const previous = profileHistory(catalog, 'NQ', Infinity, assert.fail)
  rows[0][1] = 123
  for (const invalid of [
    [],
    [flat(t), flat(t)],
    [flat(at), flat(t)],
    [flat(t + 1)],
    [flat(t, 2010001)],
    [flat(t, 2010000, -1)],
    [flat(t, 2010000, 0x80000000)],
    [flat(t).slice(0, 5)],
    [[t, 2010000, 2000000, 1990000, 2010000, 10]],
  ]) {
    assert.throws(() => registerWeeklyHistory(catalog, invalid), /NQ/)
    assert.equal(catalog['NQ-60'], first)
  }
  const otherCatalog = { ...catalog }
  registerWeeklyHistory(catalog, [flat(t, 2050000, 9), flat(at, 2070000), flat(at + 60)])
  const fresh = await windowAt(catalog, 'NQ-60', at)
  const current = profileHistory(catalog, 'NQ', Infinity, assert.fail)
  assert.equal(current(t, t + 60).data[0].data[1], 2050000)
  assert.equal(fresh.data.NQ[1], 2070000)
  assert.equal(fresh.longContext.NQ[5], 9)
  assert.equal(fresh.times.at(-1), at + 60)
  assert.equal(tape.times.at(-1), at)
  assert.equal(tape.data.NQ[1], 2010000)
  assert.equal(tape.longContext.NQ[5], 1)
  assert.equal(previous(t, t + 60).data[0].data[1], 2010000)
  assert.deepEqual((await windowAt(otherCatalog, 'NQ-60', at)).longContext, tape.longContext)
})

test('synthetic minutes replay offline at the ET release and market open', async (t) => {
  const close = et('2026-12-15T17:00')
  const release = et('2026-12-16T08:30')
  const open = et('2026-12-16T09:30')
  const rows = [
    flat(close),
    flat(close + 3600),
    flat(release),
    [open, 2100000, 2100250, 2099750, 2100025, 85],
  ]
  registerWeeklyNews({
    '2026-12-16': [['08:30', 'high', 'Fixture report', '2', '1', '3', 'calendar']],
  })
  t.after(() => registerWeeklyNews({}))
  const catalog = {}
  registerWeeklyHistory(catalog, rows)
  const tape = await windowAt(catalog, 'NQ-60', open)
  assert.deepEqual(
    [...tape.times],
    rows.map((r) => r[0]),
  )
  const report = newsForDay(session(), calendarDay(open)).find((r) => r.title === 'Fixture report')
  assert.equal(report.time, release)
  assert.equal(tape.times[lower(tape.times, release)], release)
  assert.equal(nextOpen(tape.days, release), open)
  assert.deepEqual(bar(tape.data.NQ, lower(tape.times, open), 'NQ'), {
    time: open,
    open: 21000,
    high: 21002.5,
    low: 20997.5,
    close: 21000.25,
    volume: 85,
  })
  assert.equal(classifyBreak('NQ', close, close + 3600).kind, 'maintenance')
  assert.equal(classifyBreak('NQ', close, close + 7200).kind, 'gap')
})

test('legacy prefix is explicit on chart, profile and export and never affects NQ ticks', (t) => {
  const cut = et('2026-12-15T16:59')
  t.after(() => setMinuteProvider('NQ', [], 0))
  setMinuteProvider('NQ', [flat(cut)], cut)
  assert.match(minuteProvider('NQ'), /Yahoo Finance · saved history/)
  setMinuteProvider('NQ', [flat(cut), flat(cut + 3600)], cut)
  for (const text of [market('NQ').venue, providerCredit('NQ-60'), volumeNote('NQ')])
    assert.match(text, /Yahoo Finance through 2026-12-15 16:59 ET, then London Strategic Edge/)
  assert.match(providerCredit('NQ-60'), /^Data: London Strategic Edge/)
  assert.doesNotMatch(providerCredit('NQ-1'), /Yahoo/)
  assert.doesNotMatch(minuteProvider('ES'), /Yahoo/)
})
