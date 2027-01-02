import test from 'node:test'
import assert from 'node:assert/strict'
import { account, executeMarket, processBar, submitEntry } from '../src/engine.js'
import { duplicateDrawing } from '../src/geometry.js'
import { recordTrades, resumeJournal } from '../src/journal.js'
import { detectTradeContext } from '../src/journal-signals.js'
import { positionTrade } from '../src/journal-position.js'

const journal = { tf: 60, base: 60, drawings: [], source: 'pair-60' }
function feed(lows, highs = [], dir = 1) {
  return Int32Array.from(
    lows.flatMap((lo, i) => {
      const hi = highs[i] ?? 103
      return [
        i * 60,
        10000,
        (dir === 1 ? hi : 200 - lo) * 100,
        (dir === 1 ? lo : 200 - hi) * 100,
        10000,
        1,
      ]
    }),
  )
}
const lows = [99, 96, 98, 97, 95, 98]
const peer = [99, 95, 98, 97, 96, 98]
const highs = [102, 106, 103, 106, 101, 103]
const trade = {
  symbol: 'MNQ',
  start: 360,
  end: 480,
  dir: 1,
  entry: 100,
  stop: 94.75,
  target: 106,
  exit: 94.75,
  why: 'Stop',
}
function detect(t = {}, a = feed(lows, highs), b = feed(peer), j = {}) {
  return detectTradeContext({ ...trade, ...t }, { ...journal, ...j }, { MNQ: a, MES: b })
}
for (const dir of [1, -1]) {
  test(
    (dir > 0 ? 'long' : 'short') +
      ' finds an untouched target, paired SMT and a sweep near the original stop',
    () => {
      const result = detect(
        { dir, stop: 100, target: 100 + 6 * dir },
        feed(lows, highs, dir),
        feed(peer, [], dir),
        { initialStop: 100 - 5.25 * dir },
      )
      assert.equal(result.target.name, dir > 0 ? 'EQH' : 'EQL')
      assert.equal(result.target.price, 100 + 6 * dir)
      assert.deepEqual(result.confluences, ['Liq sweep', 'SMT'])
      assert.match(result.evidence.SMT, /MNQ swept .* MES held/)
      assert.match(result.evidence['Liq sweep'], /00:04:00 ET/)
    },
  )
}
test('both sweep, neither sweeps, no reclaim, distant stop and missing comparison data', () => {
  assert.deepEqual(detect({}, feed(lows), feed(lows)).confluences, ['Liq sweep'])
  assert.deepEqual(detect({}, feed(peer), feed(peer)).confluences, [])
  assert.deepEqual(detect({ stop: 85 }).confluences, ['SMT'])
  assert.deepEqual(detect({ stop: null }, feed(lows), null).confluences, [])
  const miss = feed(lows)
  miss[4 * 6 + 4] = 9550
  assert.deepEqual(detect({}, miss).confluences, [])
  const gap = feed(peer).filter((_, i) => Math.floor(i / 6) !== 3)
  assert.deepEqual(detect({}, feed(lows), gap).confluences, ['Liq sweep'])
  assert.equal(detect({}, feed(peer), feed(lows)).confluences.includes('SMT'), true)
})
test('signal calculations cannot see the entry bar, later candles or an incomplete previous bucket', () => {
  const a = feed([...lows, 80, 85, 90], [...highs, 118, 131, 136])
  const b = feed([...peer, 72, 81, 75])
  assert.deepEqual(detect({}, a, b), detect())
  assert.equal(detect({ start: 250 }, a, b).confluences.length, 0)
  assert.deepEqual(detect({ start: 420 }, feed(lows), feed(peer)).confluences, [])
  assert.deepEqual(detect({ start: 780 }, feed([...lows, ...Array(7).fill(99)])).confluences, [])
})
test('a swing target needs a confirmed level in the correct direction near TP or a voluntary profitable exit', () => {
  assert.equal(detect({}, feed(lows, [102, 106, 103, 104, 101, 103])).target.name, 'BSL')
  assert.equal(detect({}, feed(lows, [102, 106, 103, 106, 101, 107])).target, undefined)
  assert.equal(detect({ target: 115 }).target, undefined)
  assert.equal(detect({ target: 0, exit: 106 }).target, undefined)
  assert.equal(detect({ target: 0, exit: 106, why: 'Flatten' }).target.name, 'EQH')
})
test('legacy drawings match exact direction, trade window and order price, including improved fills and scale-outs', () => {
  const d = {
    symbol: 'MNQ',
    type: 'long',
    a: { t: 360, v: 100 },
    b: { t: 480, v: 95 },
    planFrame: 60,
  }
  const row = { ...trade, entry: 99, limit: 100 }
  const a = {
    trades: [
      row,
      { ...row, why: 'Reduce' },
      { ...row, dir: -1 },
      { ...row, symbol: 'MES' },
      { ...row, start: 540 },
    ],
  }
  assert.equal(positionTrade(d, a, 900).index, 1)
  assert.equal(positionTrade(d, { ...a, open: row }, 60).open, true)
  assert.equal(
    positionTrade(d, { trades: [trade].map((t) => ({ ...t, entry: 101 })) }, 60),
    undefined,
  )
  assert.equal(positionTrade({ ...d, type: 'rect' }, a, 60), undefined)
})
test('plan notes survive resting fill and restart, copied drawings and scale-outs stay independent', () => {
  const d = {
    type: 'long',
    symbol: 'MNQ',
    a: { t: 0, v: 100 },
    b: { t: 60, v: 95 },
    planId: 'p1',
    planNotes: { note: 'Reclaim', review: { grade: 'A', confluences: ['CISD'] } },
  }
  const item = {
    account: account({ classic: true, symbol: 'MNQ' }),
    source: 'pair-60',
    base: 60,
    drawings: [d],
    tf: { MNQ: 60 },
  }
  submitEntry(
    item.account,
    {
      symbol: 'MNQ',
      dir: 1,
      qty: 2,
      sl: 5.25,
      tp: 6,
      limit: 100,
      entryView: { tf: 60, planId: d.planId, planNotes: d.planNotes },
    },
    101,
    300,
  )
  item.account = JSON.parse(JSON.stringify(item.account))
  const a = item.account
  resumeJournal(item)
  processBar(a, { symbol: 'MNQ', time: 360, open: 100, low: 99, high: 101, close: 100 })
  assert.equal(a.open.note, 'Reclaim')
  assert.equal(positionTrade(d, a, 60).open, true)
  a.open.stop = 100
  executeMarket(a, { symbol: 'MNQ', dir: -1, qty: 1 }, 101, 420)
  recordTrades(item, item, { MNQ: feed(lows, highs), MES: feed(peer) })
  const first = a.trades[0]
  assert.deepEqual(first.review.confluences, ['CISD', 'Liq sweep', 'SMT'])
  assert.equal(first.review.grade, 'A')
  assert.equal(first.journal.initialStop, 94.75)
  assert.equal(first.journal.drawings[0].planNotes, undefined)
  first.review.grade = 'F'
  assert.equal(a.open.review.grade, 'A')
  executeMarket(a, { symbol: 'MNQ', dir: -1, qty: 1 }, 101, 480)
  recordTrades(item, item, { MNQ: feed(lows, highs), MES: feed(peer) })
  assert.equal(positionTrade(d, a, 60).index, 1)
  assert.equal(positionTrade(duplicateDrawing(d), a, 60), undefined)
  assert.equal(duplicateDrawing(d).planNotes, undefined)
  assert.equal(a.trades[1].review.grade, 'A')
})
