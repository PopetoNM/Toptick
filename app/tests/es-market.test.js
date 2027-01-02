import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyBreak } from '../src/breaks.js'
import { account, bar, executeMarket, metrics, place, processBar, timeline } from '../src/engine.js'
import {
  available,
  calendarDay,
  catalogue,
  coversReplayTime,
  journalFeed,
  profileHistory,
  registerWeeklyHistory,
  symbols,
  windowAt,
} from '../src/history.js'
import { recordTrades, resumeJournal } from '../src/journal.js'
import {
  hasSeconds,
  isExtra,
  market,
  marketSymbols,
  pointValue,
  sourceZone,
} from '../src/markets.js'
import { firmRules, baseFirms as firms, nextAttempt } from '../src/prop.js'
import { secondSource, useSeconds } from '../src/replay-clock.js'
import { makeSession } from '../src/session-store.js'
import { chartSpecs, chooseWorkspace, setViewFrame } from '../src/workspace.js'

const open = Date.parse('2026-03-16T09:30:00Z') / 1000
const flat = (t, p = 600000, v = 1) => [t, p, p, p, p, v]
const buy = { symbol: 'ES', dir: 1, qty: 1, sl: 0, tp: 0 }

test('ES uses continuous SP500 minutes, Eastern sessions and full-size S&P ticks in every pane', () => {
  assert.ok(marketSymbols.includes('ES'))
  assert.equal(isExtra('ES'), false)
  assert.equal(market('ES').venue, 'London Strategic Edge · SP500')
  assert.equal(market('ES').tick, 0.25)
  assert.equal(sourceZone('ES'), 'ET')
  assert.deepEqual(['MNQ', 'MES', 'NQ', 'ES'].map(pointValue), [2, 5, 20, 50])
  assert.equal(hasSeconds('ES', 'ES-60'), false)
  assert.equal(secondSource('ES-60'), null)
  assert.throws(() => makeSession('ES-1', open), /ES/)
  const s = makeSession('ES-60', open)
  assert.equal(s.active, 'ES')
  assert.equal(s.both, false)
  assert.equal(s.base, 60)
  assert.equal(s.account.r.symbol, 'ES')
  assert.deepEqual(s.tf, { ES: 900 })
  assert.equal(useSeconds({ ...s, speed: 1 }, { ends: new Set() }), false)
  chooseWorkspace(s, 'grid')
  s.viewLink = true
  setViewFrame(s, 1)
  for (const { state } of chartSpecs(JSON.parse(JSON.stringify(s)))) {
    assert.equal(state.source, 'ES-60')
    assert.deepEqual(state.tf, { ES: 60 })
  }
  const close = open + 7.5 * 3600
  assert.equal(classifyBreak('ES', close, close + 3600).kind, 'maintenance')
  assert.equal(classifyBreak('ES', close, close + 7200).kind, 'gap')
})

test('ES refresh replaces only its calendar, journal feed, hourly context and profiles', async () => {
  const old = open - 180 * 86400
  const micro = { days: { [calendarDay(open)]: [open, open, 1] } }
  const catalog = { 'MNQ-60': micro, 'MES-60': micro }
  const pair = available(catalog, 'pair-60')
  const nq = registerWeeklyHistory(catalog, [flat(open, 2000000)])
  const rows = [
    flat(old),
    flat(old + 60, 600025, 3),
    flat(open, 605000),
    flat(open + 60, 605025, 0),
  ]
  const es = registerWeeklyHistory(catalog, rows, 'ES')
  assert.deepEqual(symbols('ES-60'), ['ES'])
  assert.deepEqual(symbols('pair-60'), ['MNQ', 'MES'])
  assert.deepEqual(available(catalog, 'pair-60'), pair)
  assert.equal(available(catalog, 'ES-60').size, 2)
  assert.equal(available(catalog, 'NQ-60').size, 1)
  const tape = await windowAt(catalog, 'ES-60', open)
  const other = await windowAt(catalog, 'NQ-60', open)
  const profile = profileHistory(catalog, 'ES', tape.minuteStart, assert.fail, 60, tape.id)
  const read = () => journalFeed(catalog, 'ES', 60, open, open + 60, tape.id)
  const journal = await read()
  assert.equal(tape.archive, es)
  assert.deepEqual(Object.keys(tape.data), ['ES'])
  assert.deepEqual([...tape.times], [open, open + 60])
  assert.deepEqual([...tape.longContext.ES], [old - 1800, 600000, 600025, 600000, 600025, 4])
  assert.equal(coversReplayTime(tape, catalog, 'ES-60', open), true)
  assert.deepEqual([...journal], rows.flat())
  rows[0][1] = 123
  for (const bad of [null, [], [flat(open), flat(open)], [flat(open, 600001)], [flat(open + 1)]]) {
    assert.throws(() => registerWeeklyHistory(catalog, bad, 'ES'), /ES/)
    assert.equal(catalog['ES-60'], es)
  }
  registerWeeklyHistory(catalog, [flat(open, 610000)], 'ES')
  assert.equal(coversReplayTime(tape, catalog, 'ES-60', open), false)
  assert.equal(coversReplayTime(other, catalog, 'NQ-60', open), true)
  assert.equal(catalog['NQ-60'], nq)
  assert.equal(other.data.NQ[1], 2000000)
  assert.equal(bar(tape.data.ES, 0, 'ES').close, 6050)
  assert.equal(journal[1], 600000)
  assert.equal((await read())[1], 610000)
  assert.deepEqual(
    [...profile(old, open).data[0].data],
    [...flat(old), ...flat(old + 60, 600025, 3)],
  )
})

test('a saved ES trade keeps only the original ES candles through its exit', async () => {
  const catalog = {}
  const rows = [flat(open), flat(open + 60, 600025), flat(open + 120, 600050)]
  registerWeeklyHistory(catalog, rows, 'ES')
  const tape = await windowAt(catalog, 'ES-60', open)
  const s = makeSession('ES-60', open, { classic: true, fee: 0 })
  resumeJournal(s)
  executeMarket(s.account, buy, 6000, open)
  executeMarket(s.account, { ...buy, dir: -1 }, 6000.25, open + 60)
  recordTrades(s, s, tape.data)
  registerWeeklyHistory(catalog, [flat(open, 620000)], 'ES')
  const [trade] = JSON.parse(JSON.stringify(s)).account.trades
  assert.equal(trade.net, 12.5)
  assert.equal(trade.journal.source, 'ES-60')
  assert.equal(trade.journal.base, 60)
  assert.deepEqual(trade.journal.bars, rows.slice(0, 2).flat())
})

test('missing, mislabelled or mixed ES archives never substitute another provider', async (t) => {
  const catalog = {}
  const nq = registerWeeklyHistory(catalog, [flat(open, 2000000)])
  const es = registerWeeklyHistory(catalog, [flat(open)], 'ES')
  for (const symbol of ['MES', 'MNQ', 'pair', 'ES-60', null])
    assert.throws(() => registerWeeklyHistory(catalog, [flat(open)], symbol))
  const history = {
    postMessage({ feed }) {
      assert.equal(feed, 'index')
      return JSON.stringify({ ...catalog, 'ES-1': es, 'MES-60': es })
    },
  }
  const previous = globalThis.window
  globalThis.window = { webkit: { messageHandlers: { history } } }
  t.after(() => {
    if (previous) globalThis.window = previous
    else delete globalThis.window
  })
  assert.deepEqual(Object.keys(await catalogue()), ['MES-60'])
  for (const entry of [undefined, nq, { ...es }]) {
    const index = { ...catalog, 'ES-60': entry }
    assert.equal(available(index, 'ES-60').size, 0)
    await assert.rejects(windowAt(index, 'ES-60', open))
    await assert.rejects(journalFeed(index, 'ES', 60, open, open), /ES-60/)
    assert.deepEqual(profileHistory(index, 'ES', Infinity, assert.fail)(open, open + 60).data, [])
  }
  for (const [symbol, base, source] of [
    ['ES', 1, 'ES-1'],
    ['ES', 60, 'NQ-1'],
    ['ES', 60, 'NQ-60'],
    ['NQ', 60, 'ES-60'],
    ['MES', 60, 'ES-60'],
  ]) {
    await assert.rejects(journalFeed(catalog, symbol, base, open, open, source))
    const read = profileHistory(catalog, symbol, Infinity, assert.fail, base, source)
    assert.deepEqual(read(open, open + 60).data, [])
  }
  const ES = Int32Array.from(flat(open))
  assert.throws(() => timeline({ ES }, 1, 'ES-1'))
  assert.throws(() => timeline({ ES }, 1, 'NQ-1'))
  assert.throws(() => timeline({ ES }, 60, 'NQ-60'))
  assert.throws(() => timeline({ MES: ES }, 60, 'ES-60'))
  assert.throws(() => timeline({ ES, NQ: ES }, 60))
  assert.throws(() => timeline({ ES, MES: ES }, 60))
})

test('ES orders, commissions, liquidation and the risk clock stay on the ES account', () => {
  const candle = { symbol: 'ES', time: open + 60, open: 6000, low: 5995, high: 6001, close: 6001 }
  for (const classic of [true, false]) {
    const a = account({ symbol: 'ES', fee: 2, loss: 100, classic })
    for (const symbol of [undefined, 'NQ', 'MNQ', 'MES', 'EURUSD', 'BTCUSDT']) {
      const other = account({ symbol, classic })
      assert.throws(() => place(other, buy))
      assert.throws(() => place(a, { ...buy, symbol }))
      processBar(other, candle, true)
      processBar(a, { ...candle, symbol }, true)
      assert.equal(other.lastBarTime, undefined)
      assert.equal(a.lastBarTime, undefined)
    }
    assert.throws(() => executeMarket(a, buy, 6000.1, open), /market price/)
    executeMarket(a, buy, 6000, open)
    assert.equal(metrics(a, 6000.25).unreal, 12.5)
    processBar(a, { ...candle, symbol: 'NQ' }, true)
    assert.equal(a.lastBarTime, open)
    processBar(a, candle, true)
    const [trade] = a.trades
    assert.equal(trade.why, classic ? 'Session close' : 'Risk limit')
    assert.equal(trade.gross, classic ? 50 : -100)
    assert.equal(trade.net, trade.gross - 4)
    assert.equal(a.balance, a.r.cash + trade.net)
  }
})

test('ES and NQ use identical mini commissions and limits for every prop and funded tier', () => {
  for (const [firm, f] of Object.entries(firms))
    for (const size of f.sizes) {
      const rules = (source) => firmRules({ firm, size, source, at: open })
      const es = rules('ES-60')
      assert.deepEqual(es, { ...rules('NQ-60'), symbol: 'ES' })
      assert.equal(es.max * 10, rules('pair-60').max)
      assert.equal(es.fee, f.fees[1])
      assert.throws(() => rules('ES-1'))
      const s = makeSession('ES-60', open, es)
      assert.throws(() => place(s.account, { ...buy, qty: es.max + 1 }), /Maximum/)
      s.account.status = 'Passed'
      const funded = nextAttempt(s, open, 'activate')
      assert.equal(funded.source, 'ES-60')
      assert.equal(funded.account.r.symbol, 'ES')
      assert.equal(funded.account.r.max, es.prop.fundedScaling[0]?.[1] ?? es.max)
    }
})
