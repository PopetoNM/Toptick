import { createTape } from '../src/tape-engine.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chartSpecs,
  chooseWorkspace,
  setViewFrame,
  toggleViewLink,
  viewState,
} from '../src/workspace.js'
import { compositeRange, compositeSources } from '../src/composite.js'
import { profileSlices } from '../src/orderflow.js'
import { jumpCandidate, resolveJump, sessionsFor } from '../src/jumps.js'
import { studyPoints } from '../src/flow-study.js'

const state = () => ({
  source: 'pair-60',
  active: 'MNQ',
  base: 60,
  tf: { MNQ: 14400, MES: 14400 },
  drawings: [],
  account: {},
  indicators: { MNQ: ['ema'] },
})
const at = (label) => Date.parse(label + 'Z') / 1000
const floor = (t) => Math.floor(t / 86400)
const dates = (...dates) => new Map(dates.map(([a, b]) => [floor(at(a)), [at(a), at(b)]]))
const week = dates(
  ['2026-12-03T00:00', '2026-12-03T23:59'],
  ['2026-12-04T00:00', '2026-12-04T16:59'],
  ['2026-12-06T18:00', '2026-12-06T23:59'],
  ['2026-12-07T00:00', '2026-12-07T23:59'],
)

test('four independent views share execution and drawings without aliasing studies', () => {
  const s = state()
  chooseWorkspace(s, 'grid')
  s.paneFocus = 2
  setViewFrame(s, 1800)
  const q = viewState(s, 2)
  q.indicators.MNQ = ['rsi']
  q.pine.MNQ = [{ id: 'p' }]
  q.hideStudies = true
  q.drawings.push({ id: 'line' })
  assert.equal(q.account, s.account)
  assert.equal(s.drawings.length, 1)
  assert.deepEqual(s.indicators.MNQ, ['ema'])
  assert.equal(s.hideStudies, undefined)
  toggleViewLink(s)
  assert.deepEqual(
    chartSpecs(s).map((c) => c.state.tf.MNQ),
    [1800, 1800, 1800, 1800],
  )
  const restored = JSON.parse(JSON.stringify(s))
  chooseWorkspace(restored, 'single')
  chooseWorkspace(restored, 'grid')
  assert.deepEqual(
    chartSpecs(restored).map((c) => c.state.tf.MNQ),
    [14400, 60, 1800, 3600],
  )
  assert.deepEqual(viewState(restored, 2).pine.MNQ, [{ id: 'p' }])
})
test('auction layout persists profile choices without changing original pair', () => {
  const s = state()
  chooseWorkspace(s, 'auction')
  assert.equal(viewState(s, 0).orderFlow.MNQ.scope, 'composite')
  assert.equal(viewState(s, 1).tape.study, 'cvd')
  viewState(s, 0).orderFlow.MNQ.mergeDays = 9
  setViewFrame(s, 300)
  chooseWorkspace(s, 'pair')
  assert.deepEqual(
    chartSpecs(s).map((p) => p.symbol),
    ['MNQ', 'MES'],
  )
  assert.equal(s.tf.MNQ, 14400)
  assert.equal(s.orderFlow, undefined)
  chooseWorkspace(s, 'auction')
  assert.equal(viewState(s, 0).orderFlow.MNQ.mergeDays, 9)
  assert.equal(viewState(s, 0).tf.MNQ, 300)
})
test('merged profiles count futures sessions across weekends and the evening roll', () => {
  const now = at('2026-12-07T09:30')
  assert.deepEqual(compositeRange('composite', week, now, 60, 3), {
    start: at('2026-12-02T18:00'),
    end: now + 60,
  })
  assert.equal(
    compositeRange('composite', week, at('2026-12-07T18:10'), 1, 2).start,
    at('2026-12-06T18:00'),
  )
  assert.equal(
    compositeRange('year', week, at('2026-12-31T18:00'), 1).start,
    at('2026-12-31T18:00'),
  )
})
test('minute pages ending after midnight never duplicate daily seconds or introduce future volume', () => {
  const start = at('2026-12-06T23:59'),
    range = { start, end: start + 63 }
  const row = (t, v) => [t, 100, 100, 100, 100, v]
  const older = {
    data: Int32Array.from([...row(start, 11), ...row(start + 60, 21), ...row(start + 120, 99)]),
    step: 60,
  }
  const seconds = Int32Array.from([
    ...row(start + 59, 1),
    ...row(start + 61, 6),
    ...row(start + 62, 8),
    ...row(start + 63, 7),
  ])
  const sources = compositeSources(() => ({ data: [older] }), seconds, 1, range)
  const parts = profileSlices(sources.data, range)
  assert.deepEqual(
    parts.map(({ data, from, to }) =>
      Array.from(data.subarray(from, to)).filter((_, i) => i % 6 === 5),
    ),
    [[11], [6, 8]],
  )
})
test('jump uses next observed session and skips missing named starts', async () => {
  const s = state(),
    targets = sessionsFor(s)
  assert.equal(jumpCandidate(s, week, at('2026-12-04T16:59'), targets[4]), at('2026-12-06T18:00'))
  const found = await resolveJump(s, week, at('2026-12-03T09:29'), targets[0], async (_, time) => ({
    times: [time + (time < at('2026-12-07T00:00') ? 3600 : 3)],
  }))
  assert.equal(found.tape.times[found.i], at('2026-12-07T09:30:03'))
  assert.equal(jumpCandidate(s, week, at('2026-12-07T18:00'), targets[0]), null)
})
test('FX/crypto New York jump follows DST while custom times remain UTC', () => {
  const s = { active: 'BTCUSDT', customJumps: [{ name: 'My open', minute: 570 }] }
  for (const [date, hour] of [
    ['2026-03-06', 14],
    ['2026-03-09', 13],
  ]) {
    const start = date + 'T00:00',
      hours = dates([start, date + 'T23:59'])
    assert.equal(
      jumpCandidate(s, hours, at(start), sessionsFor(s)[0]),
      at(date + 'T' + hour + ':30'),
    )
    assert.equal(jumpCandidate(s, hours, at(start), sessionsFor(s).at(-1)), at(date + 'T09:30'))
  }
})
test('flow study only plots observed shared timestamps, including zero and rewind', () => {
  const rows = [{ time: 60 }, { time: 180 }]
  const bars = [
    { time: 0, delta: 1 },
    { time: 60, delta: -4 },
    { time: 120, delta: 13 },
    { time: 180, delta: 0 },
    { time: 240, delta: 9 },
  ]
  const data = studyPoints(rows, bars, 'delta', { gain: 'g', loss: 'r' })
  assert.deepEqual(data, [
    { time: 60, value: -4, color: 'r' },
    { time: 180, value: 0, color: 'g' },
  ])
  assert.equal(studyPoints(rows.slice(0, 1), bars, 'delta', {}).length, 1)
  assert.equal(studyPoints(rows, bars, 'trades', {}).length, 0)
})

test('footprint columns preserve empty minutes, respect cutoff and rebuild after rewind', async () => {
  const tape = createTape()
  const s = { base: 1, tape: { source: 'NQ', ladder: 'clusters' } }
  const start = at('2026-12-07T09:30')
  const input = (t) => ({ s, symbol: 'MNQ', now: () => start + t })
  await tape.restore('NQ', {
    text: 'timestamp,price,size,side\n2026-12-07 09:30:01,26500,5,B\n2026-12-07 09:32:01,26500,3,S\n2026-12-07 09:32:59,26500.25,4,B',
  })
  const first = tape.footprint(input(121)).ladder
  assert.deepEqual(
    first.columns.map((c) => c.delta),
    [5, 0, -3],
  )
  assert.deepEqual(
    first.rows[0].cells.map((c) => c?.volume),
    [5, undefined, 3],
  )
  assert.deepEqual(
    tape.footprint(input(179)).ladder.columns.map((c) => c.delta),
    [5, 0, 1],
  )
  assert.deepEqual(tape.footprint(input(121)).ladder, first)
  assert.equal(tape.footprint(input(120)).ladder.poc, null)
})
