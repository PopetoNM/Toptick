import { test } from 'node:test'
import assert from 'node:assert/strict'
import { account, executeMarket, processBar } from '../src/engine.js'
import { resumeJournal, recordTrades, cleanSession, branchTitle } from '../src/journal.js'

function setup(symbol = 'MNQ') {
  const session = {
    name: 'Classic',
    account: account({ classic: true, symbol }),
    base: 60,
    source: symbol + '-60',
    tf: { [symbol]: 300 },
    drawings: [
      { symbol, type: 'text', text: 'My thesis', a: { t: 60, v: 20000 } },
      { symbol: 'MES', type: 'text', text: 'different market' },
    ],
  }
  resumeJournal(session)
  return session
}
test('journal snapshots distinct partial exits, reversals and brackets without touching the live drawings', () => {
  const s = setup()
  const a = s.account
  const order = (dir, qty, price, time) =>
    executeMarket(a, { symbol: 'MNQ', dir, qty, sl: 5, tp: 10 }, price, time)
  order(1, 3, 20000, 60)
  a.open.note = 'first trade'
  order(-1, 1, 20002, 60)
  recordTrades(s, s, {})
  s.drawings[0].a.v = 20020
  order(-1, 3, 20001, 60)
  recordTrades(s, s, {})
  assert.equal(a.open.dir, -1)
  a.open.note = 'new short'
  s.drawings.length = 0
  processBar(a, { symbol: 'MNQ', time: 120, open: 20000, high: 20002, low: 19980, close: 19982 })
  recordTrades(s, s, {})
  assert.deepEqual(
    a.trades.map((t) => t.note),
    ['first trade', 'first trade', 'new short'],
  )
  assert.deepEqual(
    a.trades.map((t) => t.journal.drawings.length),
    [1, 1, 0],
  )
  assert.deepEqual(
    a.trades.map((t) => t.journal.drawings[0]?.a.v),
    [20000, 20020, undefined],
  )
  const restored = JSON.parse(JSON.stringify(s))
  resumeJournal(restored)
  recordTrades(restored, restored, {})
  assert.deepEqual(restored, s)
})
test('new NQ trade retains only prices visible through its exit and skips legacy markings', () => {
  const s = setup('NQ')
  const a = s.account
  a.trades.push({ symbol: 'NQ', start: 0, end: 0 })
  resumeJournal(s)
  const feed = new Int32Array([
    0, 20000, 20000, 20000, 20000, 10, 60, 20100, 20100, 20100, 20100, 1, 120, 20200, 20200, 20200,
    20200, 1,
  ])
  executeMarket(a, { symbol: 'NQ', dir: 1, qty: 1 }, 200, 0)
  executeMarket(a, { symbol: 'NQ', dir: -1, qty: 1 }, 201, 60)
  recordTrades(s, s, { NQ: feed })
  const { bars, tf } = a.trades[1].journal
  assert.equal(a.trades[0].journal, undefined)
  assert.equal(tf, 300)
  assert.deepEqual(bars, [...feed.slice(0, 12)])
  feed.fill(0)
  assert.equal(bars[10], 20100)
})
test('old generated names normalize once and account rules survive repeated rewind', () => {
  const s = setup()
  s.classic = false
  s.name = 'Classic · Rewind · Rewind · Rewind · Rewind'
  cleanSession(s)
  cleanSession(s)
  assert.equal(s.name, 'Classic · Rewind 4')
  assert.equal(s.classic, true)
  const items = [{ name: 'Classic · Rewind' }, { name: 'Classic · Rewind 2' }]
  assert.equal(branchTitle(s.name, true, items), 'Classic · Rewind 3')
  assert.equal(branchTitle(s.name, false, items), 'Classic · Branch')
  s.account = account({ loss: 850 })
  s.name = 'My Rewind plan'
  cleanSession(s)
  assert.equal(s.classic, false)
  assert.equal(s.account.floor, 24150)
  assert.equal(s.name, 'My Rewind plan')
})

import { previewCandles, previewSvg, reviewFrame } from '../src/journal-charts.js'
import { setTag } from '../src/journal-form.js'

test('preview marks same-print entry and exit, never reading through the next candle', () => {
  const feed = Float64Array.from([
    0, 20200, 20300, 19800, 20000, 4, 60, 20000, 20400, 19950, 20025, 4, 120, 99900, 99900, 99900,
    99900, 2,
  ])
  const t = {
    symbol: 'MNQ',
    start: 60,
    end: 60,
    entry: 200.25,
    exit: 200.25,
    dir: -1,
    gross: 0,
    journal: { tf: 14400 },
  }
  const data = previewCandles(t, 60, feed)
  assert.equal(data.candles.length, 1)
  assert.equal(data.entry, 0)
  assert.equal(data.step, 14400)
  assert.equal(data.candles.at(-1).high, 204)
  assert.equal(data.candles.at(-1).close, t.exit)
  const svg = previewSvg(t, data)
  assert.match(svg, /data-fill="Entry"/)
  assert.match(svg, /data-fill="Exit"/)
  assert.doesNotMatch(svg, /NaN|Infinity|999\.00/)
  assert.equal(previewCandles({ ...t, end: 180 }, 60, feed), null)
  assert.equal(previewCandles({ ...t, start: -60 }, 60, feed), null)
})

test('chart frame covers longer positions, respects a useful custom interval and matches FX scale', () => {
  const t = {
    symbol: 'EURUSD',
    start: 0,
    end: 120,
    entry: 1.10101,
    exit: 1.10102,
    dir: 1,
    gross: 1,
  }
  const data = previewCandles(
    t,
    60,
    [0, 110.1, 110.101, 110.1, 110.101, 1, 120, 110.101, 110.102, 110.101, 110.102, 2],
  )
  assert.equal(data.candles[0].close, t.entry)
  assert.match(previewSvg(t, data), /1\.10102/)
  assert.equal(reviewFrame({ ...t, end: 5000, journal: { tf: 420 } }, 60), 420)
  assert.ok(reviewFrame({ ...t, end: 86400 }, 1) >= 86400 / 30)
})

test('custom tags toggle independently and a grade is a single explicit choice', () => {
  const r = {}
  setTag(r, 'grade', 'A+')
  setTag(r, 'grade', 'B')
  assert.equal(r.grade, 'B')
  setTag(r, 'grade', 'B')
  assert.equal(r.grade, '')
  setTag(r, 'grade', '?')
  setTag(r, 'confluences', ' Sweep ', true)
  setTag(r, 'confluences', 'sweep', true)
  setTag(r, 'confluences', 'FVG')
  setTag(r, 'targets', 'Sweep')
  setTag(r, '__proto__', 'unsafe')
  assert.deepEqual(r, { grade: '', confluences: ['Sweep', 'FVG'], targets: ['Sweep'] })
  setTag(r, 'confluences', 'Sweep')
  assert.deepEqual(r.confluences, ['FVG'])
  assert.deepEqual(r.targets, ['Sweep'])
})

test('a paired market order on the other symbol clock uses the last visible mark', () => {
  const t = {
    symbol: 'MNQ',
    journal: { tf: 1 },
    start: 47,
    end: 59,
    entry: 200,
    exit: 200.25,
    dir: 1,
    gross: 0.5,
  }
  const feed = [
    37, 20000, 20000, 20000, 20000, 1, 50, 20025, 20025, 20025, 20025, 1, 60, 20100, 20100, 20100,
    20100, 1,
  ]
  const preview = previewCandles(t, 1, feed, 'pair-1')
  assert.equal(preview.entry, 0)
  assert.equal(preview.candles.at(-1).time, 50)
  assert.equal(previewCandles({ ...t, end: 600 }, 1, feed, 'pair-1'), null)
  assert.equal(previewCandles(t, 1, feed, 'MNQ-1'), null)
})

import { detectDrawingContext, entryView, tradeSession } from '../src/journal-context.js'
import { submitEntry } from '../src/engine.js'

test('market entries keep the original pane, colors and timeframe across scale-ins, partials and reversals', () => {
  const s = setup()
  s.dark = true
  s.nightColors = { bg: '#141318', up: '#33ffff' }
  const a = s.account
  const order = (dir, qty, price, at) =>
    submitEntry(
      a,
      { symbol: 'MNQ', dir, qty, sl: 0, tp: 0, entryView: entryView(s, 'MNQ') },
      price,
      at,
    )
  order(1, 2, 200, 0)
  s.tf.MNQ = 60
  s.nightColors.bg = '#111111'
  order(1, 1, 201, 60)
  order(-1, 1, 202, 120)
  order(-1, 3, 200, 180)
  s.tf.MNQ = 900
  order(1, 1, 199, 240)
  recordTrades(s, s, {})
  assert.deepEqual(
    a.trades.map((t) => t.journal.tf),
    [300, 300, 60],
  )
  assert.deepEqual(
    a.trades.map((t) => t.journal.chart.nightColors.bg),
    ['#141318', '#141318', '#111111'],
  )
  assert.ok(a.trades.every((t) => !t.entryView))
  const preview = previewCandles(
    a.trades[0],
    60,
    [0, 20000, 20000, 20000, 20000, 20, 120, 20100, 20200, 20100, 20200, 20],
  )
  assert.match(previewSvg(a.trades[0], preview, s, { previewTheme: 'chart' }), /fill="#111111"/)
  assert.match(previewSvg(a.trades[0], preview, s, { previewTheme: 'chart' }), /fill="#33ffff"/)
})
const mark = (v, text, type = 'hray') => ({ symbol: 'MNQ', a: { t: 0, v }, type, text })
test('resting order survives a restart and same-bar target, detecting drawn levels and confluences', () => {
  const s = setup()
  s.drawings = [
    mark(210, 'EQH'),
    mark(190, 'Protected low · HRL'),
    mark(200, 'CISD'),
    mark(200, 'IFVG', 'text'),
  ]
  submitEntry(
    s.account,
    { symbol: 'MNQ', limit: 200, qty: 1, dir: 1, sl: 10, tp: 10, entryView: entryView(s, 'MNQ') },
    201,
    0,
  )
  s.account = JSON.parse(JSON.stringify(s.account))
  s.tf.MNQ = 60
  processBar(s.account, { symbol: 'MNQ', time: 60, open: 201, high: 211, low: 198, close: 210 })
  const feed = [60, 20100, 21100, 19800, 21000, 2]
  recordTrades(s, s, { MNQ: feed })
  const t = s.account.trades[0]
  assert.equal(t.journal.tf, 300)
  assert.equal(t.why, 'Target')
  assert.deepEqual(t.review.targets, ['EQH'])
  assert.deepEqual(t.journal.detected.target, { name: 'EQH', price: 210, evidence: 'Marked level' })
  assert.deepEqual(t.review.confluences, ['HRL at SL', 'Protected SL', 'CISD', 'IFVG'])
  setTag(t.review, 'targets', 'EQH')
  resumeJournal(s)
  recordTrades(s, s, { MNQ: feed })
  assert.deepEqual(t.review.targets, [])
})
test('only a favorable exit within one tick of a touched, visible, matching liquidity level is tagged', () => {
  const t = {
    symbol: 'MNQ',
    dir: -1,
    start: 60,
    end: 120,
    entry: 200,
    exit: 190.25,
    why: 'Flatten',
  }
  const data = [120, 19800, 20000, 19000, 19025, 10, 180, 19000, 19500, 18800, 18800, 2]
  const check = (d, patch = {}, feed = data) =>
    detectDrawingContext({ ...t, ...patch }, { base: 60, tf: 60, drawings: [d] }, feed).target
  const d = mark(190, 'Equal lows')
  assert.equal(check(d).name, 'EQL')
  for (const patch of [
    { symbol: 'MES' },
    { hidden: true },
    { exclude: ['Minutes'] },
    { text: 'EQH' },
    { a: { t: 180, v: 190 } },
    { a: { t: 0, v: 189.75 } },
    { text: '' },
  ])
    assert.equal(check({ ...d, ...patch }), undefined)
  for (const why of ['Stop', 'Risk limit', 'Data boundary', 'Target gap'])
    assert.equal(check(d, { why }), undefined)
  assert.equal(check(d, { entry: 189 }), undefined)
  assert.equal(check(d, {}, [120, 19800, 20000, 19025, 19025, 10, ...data.slice(6)]), undefined)
  assert.equal(check(d, {}, [0, ...data.slice(1)]), undefined)
})
test('unlabelled equal levels need two confirmed pivots before entry with no lookahead', () => {
  for (const dir of [1, -1]) {
    const level = 200 + dir * 10
    const j = { base: 60, tf: 60, drawings: [mark(level, '', 'horizontal')] }
    const t = { symbol: 'MNQ', start: 300, end: 360, entry: 200, exit: level, dir, why: 'Reduce' }
    const prices = (heights) =>
      heights.flatMap((h, i) => [
        i * 60,
        20000,
        20000 + (dir > 0 ? h : 0) * 100,
        20000 - (dir < 0 ? h : 0) * 100,
        20000,
        1,
      ])
    const detect = (hs) => detectDrawingContext(t, j, prices(hs)).target?.name
    assert.equal(detect([4, 10, 6, 10, 5, 7, 10]), dir > 0 ? 'EQH' : 'EQL')
    assert.equal(detect([4, 10, 6, 5, 10, 7, 10]), undefined)
    assert.equal(detect([4, 10, 6, 10, 11, 7, 10]), undefined)
    assert.equal(detect([4, 10, 6, 7, 8, 7, 10, 6, 10, 4]), undefined)
  }
})
test('time labels use New York session windows and DST on UTC sources', () => {
  for (const [hour, session] of [
    [1, 'Asia'],
    [2, 'London'],
    [8, 'NY AM'],
    [12, 'NY lunch'],
    [13, 'NY PM'],
    [17, 'Evening'],
    [20, 'Asia'],
  ])
    assert.equal(tradeSession({ symbol: 'MNQ', start: hour * 3600 }).name, session)
  for (const [month, hour] of [
    [0, 14],
    [6, 13],
  ]) {
    const t = tradeSession({
      symbol: 'EURUSD',
      start: Date.UTC(2024, month, 11, hour, 30, 1) / 1000,
    })
    assert.equal(t.name, 'NY AM')
    assert.equal(t.time, '09:30:01')
  }
})
test('a long one-second trade fits the gallery with all candles and both labels inside its bounds', () => {
  const t = {
    start: 300,
    end: 3900,
    entry: 200,
    exit: 201,
    symbol: 'MNQ',
    dir: 1,
    gross: 2,
    journal: { tf: 1 },
  }
  const feed = Array.from({ length: 3901 }, (_, i) => [i, 20000, 20100, 20000, 20100, 1]).flat()
  const data = previewCandles(t, 1, feed)
  assert.equal(data.step, 1)
  assert.equal(data.candles.length - data.entry, 3601)
  const svg = previewSvg(t, data)
  assert.match(svg, /data-frame="1"/)
  assert.doesNotMatch(svg, /rect x="-/)
  assert.equal(reviewFrame({ ...t, journal: null }, 1, 420), 420)
})

import {
  canFade,
  fadedSetup,
  linkPlanEdit,
  markFaded,
  removeFaded,
  restoreDrawings,
} from '../src/journal-position.js'
import { duplicateDrawing, reversePlan } from '../src/geometry.js'
const planFor = (type) => ({
  type,
  symbol: 'MNQ',
  planFrame: 60,
  a: { t: 60, v: 200 },
  b: { t: 300, v: 195 },
  reward: 10,
  planNotes: { note: 'Too early', review: { grade: 'B', targets: ['ATH'] } },
})
test('drawing undo and redo keep the latest journal and the original faded decision', () => {
  const s = setup()
  const d = planFor('long')
  delete d.planNotes
  const other = planFor('long')
  const moved = linkPlanEdit(d, { ...d, a: { ...d.a, v: 202 } })
  const locked = linkPlanEdit(moved, { ...moved, fixed: true })
  locked.planNotes = { note: 'Skipped', review: { grade: 'A' } }
  const fade = markFaded(s, locked, 60, s)
  const undo = restoreDrawings([other, locked], [moved, other])
  const original = restoreDrawings(undo, [d, other])
  assert.equal(original[0].a.v, 200)
  assert.deepEqual(original[0].planNotes, locked.planNotes)
  assert.equal(markFaded(s, original[0], 120, s), fade)
  assert.equal(s.fadedSetups.length, 1)
  assert.equal(fade.entry, 202)
  original[0].planNotes = { note: 'Updated after undo', review: { grade: 'C' } }
  const redo = restoreDrawings(restoreDrawings(original, undo), [other, locked])
  assert.equal(redo[0].planNotes.note, 'Too early')
  assert.equal(redo[1].planNotes.note, 'Updated after undo')
  assert.equal(redo[1].planNotes.review.grade, 'C')
  assert.equal(redo[1].planId, fade.planId)
  assert.equal(redo[1].fixed, true)
  assert.equal(linkPlanEdit(locked, reversePlan(locked)).planId, undefined)
  assert.equal(duplicateDrawing(locked).planId, undefined)
})
test('faded plans are idempotent and freeze chart, prices and review without affecting the account', () => {
  for (const type of ['long', 'short']) {
    const s = setup()
    const before = structuredClone(s.account)
    const drawing = planFor(type)
    s.drawings.push(drawing)
    const data = [60, 19900, 20000, 19800, 20000, 3, 120, 20000, 24000, 19500, 23800, 10]
    const f = markFaded(s, drawing, 60, s, data)
    assert.equal(f.dir, type === 'long' ? 1 : -1)
    assert.equal(f.stop, 200 - 5 * f.dir)
    assert.equal(f.target, 200 + 10 * f.dir)
    assert.equal(f.planId, drawing.planId)
    assert.ok(f.planId)
    assert.equal(f.journal.tf, 60)
    assert.equal(f.candles.length, 1)
    assert.equal(f.candles[0].high, 200)
    assert.equal(fadedSetup(s, drawing), f)
    assert.equal(fadedSetup(s, duplicateDrawing(drawing)), undefined)
    assert.equal(markFaded(s, drawing, 120, s, data), f)
    assert.equal(s.fadedSetups.length, 1)
    drawing.planNotes.review.targets.length = 0
    drawing.a.v = 400
    s.drawings.length = 0
    recordTrades(s, s, { MNQ: data })
    assert.deepEqual(s.account, before)
    const saved = JSON.parse(JSON.stringify(s)).fadedSetups[0]
    assert.deepEqual(saved.review.targets, ['ATH'])
    assert.equal(saved.entry, 200)
    assert.equal(saved.note, 'Too early')
    for (const key of ['net', 'gross', 'qty', 'end', 'exit', 'why']) assert.ok(!(key in saved))
    const svg = previewSvg(saved, { candles: saved.candles, step: saved.journal.tf, planned: true })
    assert.match(svg, /data-planned="TP"/)
    assert.doesNotMatch(svg, /data-fill|NaN|undefined|Infinity/)
    removeFaded(s, f.planId)
    assert.equal(s.fadedSetups, undefined)
  }
})
test('pending and executed plans cannot be marked faded and a later fill keeps the notes only once', () => {
  for (const close of [false, true]) {
    const s = setup()
    const d = planFor('long')
    const f = markFaded(s, d, 60, s)
    const entryView = { planId: f.planId, tf: 60, planNotes: d.planNotes }
    submitEntry(
      s.account,
      { symbol: 'MNQ', limit: 200, qty: 1, dir: 1, sl: 5, tp: 10, entryView },
      201,
      60,
    )
    assert.equal(canFade(s, d, 60), false)
    assert.equal(markFaded(s, d, 70, s), undefined)
    recordTrades(s, s, {})
    assert.equal(fadedSetup(s, d), f)
    processBar(s.account, {
      symbol: 'MNQ',
      time: 120,
      open: 201,
      high: close ? 212 : 202,
      low: 199,
      close: close ? 210 : 201,
    })
    recordTrades(s, s, {})
    assert.equal(s.fadedSetups, undefined)
    assert.equal(canFade(s, d, 60), false)
    const actual = close ? s.account.trades[0] : s.account.open
    assert.equal(actual.note, 'Too early')
    assert.deepEqual(actual.review.targets, ['ATH'])
  }
})
test('ATH requires a matching, visible marked high reached on a favorable long exit', () => {
  const t = { symbol: 'MNQ', dir: 1, start: 60, end: 120, entry: 200, exit: 210, why: 'Target' }
  const check = (text, patch = {}, change = {}, high = 21100) =>
    detectDrawingContext(
      { ...t, ...change },
      { tf: 60, base: 60, drawings: [{ ...mark(210, text), ...patch }] },
      [120, 20200, high, 20100, 21000, 3],
    ).target?.name
  for (const name of ['ATH', 'ath sweep', 'All-time high', 'All‑Time Highs', 'ALL TIME HIGH'])
    assert.equal(check(name), 'ATH')
  assert.equal(check('path'), undefined)
  assert.equal(check('ATH', { hidden: true }), undefined)
  assert.equal(check('ATH', {}, { dir: -1, entry: 220 }), undefined)
  assert.equal(check('ATH', {}, { why: 'Stop' }), undefined)
  assert.equal(check('ATH', {}, { exit: 209.75 }, 20975), undefined)
})
