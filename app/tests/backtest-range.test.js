import test from 'node:test'
import assert from 'node:assert/strict'
import { backtestEnd, makeSession, trashSession, restoreSession } from '../src/session-store.js'
import { available, calendarDay, registerWeeklyHistory, windowAt } from '../src/history.js'
import { executeMarket, processBar, submitEntry, bar } from '../src/engine.js'

const DAY = 86400
const fri = Date.UTC(2026, 11, 4) / 1000
const minute = (t) => [t, 2000000, 2000025, 1999975, 2000000, 10]
const packed = (rows) => Buffer.from(Int32Array.from(rows.flat()).buffer).toString('base64')
const dayEnd = fri + DAY - 1

test('calendar cutoffs include the selected day and survive save, delete, restore and branching', () => {
  const at = fri + 15 * 3600
  assert.equal(backtestEnd(fri, at, at), dayEnd)
  assert.equal(backtestEnd(null, at, at), null)
  for (const t of [NaN, fri + 1, fri + DAY, fri - DAY]) assert.throws(() => backtestEnd(t, at, at))
  assert.equal(Object.hasOwn(makeSession('pair-1', at), 'endAt'), false)
  const session = makeSession('pair-1', at, {}, 'CPI', dayEnd)
  const db = JSON.parse(JSON.stringify({ items: [session], last: session.id }))
  trashSession(db, session.id)
  restoreSession(db, session.id)
  assert.equal(structuredClone(db.items[0]).endAt, dayEnd)
})
test('a closed weekend selects the earlier last print and never limits the next unbounded replay', async () => {
  const catalog = {}
  const at = fri + 16 * 3600
  registerWeeklyHistory(catalog, [at, at + 60, fri + 2 * DAY + 18 * 3600].map(minute))
  const end = backtestEnd(fri + DAY, at, fri + 3 * DAY)
  const t = await windowAt(catalog, 'NQ-60', at, end)
  assert.deepEqual(t.dayList, [calendarDay(at)])
  assert.equal(t.times.at(-1), at + 60)
  assert.equal(t.data.NQ.length, 12)
  assert.equal(t.more, undefined)
  assert(t.ends.has(1))
  assert.equal(t.endAt, end)
  await assert.rejects(windowAt(catalog, 'NQ-60', end + 1, end), /past the end/)
  const full = await windowAt(catalog, 'NQ-60', at)
  assert.equal(full.times.length, 3)
  assert.equal(full.endAt, null)
  assert.equal(available(catalog, 'NQ-60').size, 2)
})
test('a long backtest continues across a block boundary but flattens at the chosen midnight', async () => {
  const catalog = {}
  const rows = Array.from({ length: 69 }, (_, i) => [
    minute(fri + i * DAY),
    minute(fri + i * DAY + DAY - 60),
  ]).flat()
  registerWeeklyHistory(catalog, rows)
  const end = dayEnd + 66 * DAY
  const t = await windowAt(catalog, 'NQ-60', fri, end)
  assert.equal(t.more, calendarDay(end))
  assert(!t.ends.has(t.times.length - 1))
  const last = await windowAt(catalog, 'NQ-60', t.times.at(-1), end)
  assert.equal(last.more, undefined)
  assert.equal(last.times.at(-1), end - 59)
  assert(last.ends.has(last.times.length - 1))
})
test('paired seconds finish on the last common print and LSE never requests a later page', async (t) => {
  const prior = globalThis.window
  t.after(() => {
    if (prior) globalThis.window = prior
    else delete globalThis.window
  })
  const at = dayEnd - 2
  const d = calendarDay(at)
  const index = {}
  const rows = {}
  for (const id of ['MNQ-1', 'MES-1', 'NQ-1']) {
    const stop = id === 'MES-1' ? at + 1 : at + 2
    index[id] = {
      finished: true,
      rows: stop - at + 2,
      days: { [d]: [at, stop, stop - at + 1], [d + 1]: [at + 3, at + 3, 1] },
    }
    rows[id] = Array.from({ length: stop - at + 1 }, (_, i) => minute(at + i))
  }
  const receive = ({ feed = 'NQ-1', days }) => {
    if (feed.endsWith('-3600')) return ''
    assert.deepEqual(days, [d])
    return packed(rows[feed])
  }
  globalThis.window = {
    webkit: {
      messageHandlers: { history: { postMessage: receive }, lseTicks: { postMessage: receive } },
    },
  }
  const pair = await windowAt(index, 'pair-1', at, dayEnd)
  assert.deepEqual([...pair.times], [at, at + 1])
  assert.equal(pair.more, undefined)
  assert(pair.ends.has(1))
  const ticks = await windowAt(index, 'NQ-1', at, dayEnd)
  assert.equal(ticks.times.at(-1), dayEnd)
  assert.equal(ticks.more, undefined)
})
test('last candle closes an open position once, cancels untouched orders and respects brackets', async () => {
  const at = fri + 15 * 3600,
    catalog = {}
  registerWeeklyHistory(catalog, [at, at + 60, fri + DAY].map(minute))
  const tape = await windowAt(catalog, 'NQ-60', at, dayEnd)
  const account = () => makeSession('NQ-60', at, { classic: true }, 'Test', dayEnd).account
  const order = { symbol: 'NQ', qty: 1, dir: 1, sl: 0, tp: 0 }
  const tick = { ...bar(tape.data.NQ, 1, 'NQ'), symbol: 'NQ' }
  const close = (a) => processBar(a, tick, false, tape.ends.has(1), 'Backtest end')
  const a = account()
  executeMarket(a, order, 20000, at)
  close(a)
  close(a)
  assert.equal(a.open, null)
  assert.equal(a.trades.length, 1)
  assert.equal(a.trades[0].why, 'Backtest end')
  const b = account()
  submitEntry(b, { ...order, limit: 19000 }, 20000, at)
  assert(b.pending)
  close(b)
  assert.equal(b.pending, null)
  assert.equal(b.trades.length, 0)
  const c = account()
  executeMarket(c, { ...order, tp: 0.25 }, 20000, at)
  close(c)
  assert.equal(c.trades[0].why, 'Target')
})
