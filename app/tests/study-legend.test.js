import test from 'node:test'
import assert from 'node:assert/strict'
import { studyRows } from '../src/study-legend.js'
import { getIndicators, indicatorCount, researchCount } from '../src/indicators.js'
import {
  researchIds,
  restoreResearch,
  setResearch,
  sessionRanges,
  sessionDefaults,
  visibleStudy,
  visibleProfiles,
  pineCount,
} from '../src/study-options.js'
import { chooseWorkspace, viewState } from '../src/workspace.js'

const state = () => ({
  source: 'pair-60',
  active: 'MNQ',
  tf: { MNQ: 60, MES: 900 },
  base: 60,
  drawings: [{ type: 'ray' }],
})
const rows = (s, symbol = 'MNQ', overrides = {}) =>
  studyRows({
    s,
    symbol,
    api: { tape: {} },
    pine: { get: () => null },
    changed() {},
    ...overrides,
  })
const find = (s, id, symbol) => rows(s, symbol).find((row) => row.id === id)

test('hiding research preserves the row, removing persists across a reload, and the picker restores it', () => {
  let s = state()
  s.chartStudies = { MNQ: { open: false, options: { equal: { ticks: 3 } } } }
  assert.equal(find(s, 'open').hidden, true)
  find(s, 'open').toggle()
  assert.equal(researchCount(s, 'MNQ'), 5)
  find(s, 'equal').toggle()
  assert.equal(find(s, 'equal').hidden, true)
  find(s, 'equal').remove()
  setResearch(s, 'MNQ', false)
  setResearch(s, 'MNQ', true)
  s = JSON.parse(JSON.stringify(s))
  assert.equal(find(s, 'equal'), undefined)
  assert.equal(researchCount(s, 'MNQ'), 4)
  assert.equal(researchCount(s, 'MES'), 5)
  for (const id of researchIds(s, 'MNQ')) find(s, id).remove()
  assert.deepEqual(rows(s), [])
  s.hideStudies = true
  restoreResearch(s, 'MNQ', 'equal')
  assert.deepEqual(researchIds(s, 'MNQ'), ['equal'])
  assert.equal(s.chartStudies.MNQ.options.equal.ticks, 3)
  assert.equal(find(s, 'equal').hidden, false)
  assert.equal(s.hideStudies, false)
  assert.deepEqual(s.drawings, [{ type: 'ray' }])
})

test('legacy flags, duplicate built-ins and Pine copies are addressed independently', () => {
  const s = { ...state(), ema: true, volume: true, research: false }
  find(s, 'indicator-0').remove()
  assert.deepEqual(getIndicators(s, 'MNQ'), [{ type: 'volume' }])
  assert.equal(getIndicators(s, 'MES').length, 2)
  s.indicators.MNQ = [
    { type: 'ema', period: 10 },
    { type: 'ema', period: 10, width: 3 },
  ]
  find(s, 'indicator-1').toggle()
  assert.equal(indicatorCount(s, 'MNQ'), 1)
  assert.equal(find(s, 'indicator-0').hidden, false)
  find(s, 'indicator-0').remove()
  assert.deepEqual(s.indicators.MNQ, [{ type: 'ema', period: 10, width: 3, hidden: true }])
  s.pine = {
    MNQ: [
      { id: 'a', name: 'Study' },
      { id: 'b', name: 'Study' },
    ],
  }
  const opened = []
  rows(s, 'MNQ', { api: { openPine: (...args) => opened.push(args) } })
    .find((row) => row.id === 'pine-b')
    .source()
  assert.deepEqual(opened, [['MNQ', 'b']])
  find(s, 'pine-a').toggle()
  assert.equal(find(s, 'pine-a').hidden, true)
  find(s, 'pine-a').remove()
  assert.deepEqual(s.pine.MNQ, [{ id: 'b', name: 'Study' }])
})

test('auction layout changes stay on the selected pane and never delete profiles or tape source data when hidden', () => {
  const s = state()
  chooseWorkspace(s, 'auction')
  const left = viewState(s, 0),
    right = viewState(s, 1)
  setResearch(left, 'MNQ', true)
  assert.equal(researchCount(right, 'MNQ'), 0)
  assert.equal(researchCount(left, 'MNQ'), 5)
  find(left, 'vp').toggle()
  assert.equal(find(left, 'vp').hidden, true)
  assert.equal(find(right, 'vp').hidden, false)
  find(left, 'tpo').remove()
  assert.equal(left.orderFlow.MNQ.tpo, false)
  right.tape.source = 'MNQ'
  find(right, 'flow').toggle()
  assert.equal(right.tape.study, 'cvd')
  find(right, 'flow').remove()
  assert.deepEqual(right.tape, { study: 'off', source: 'MNQ' })
  assert.equal(left.tape.study, 'off')
  left.chartStudies.MNQ.sessions = { ...sessionDefaults }
  find(left, 'sessions').toggle()
  assert.equal(find(left, 'sessions').hidden, true)
  assert.equal(find(right, 'sessions'), undefined)
  find(left, 'sessions').remove()
  assert.equal(left.chartStudies.MNQ.sessions, undefined)
})

test('visibility filters and the eye are independent across all supported timeframe groups', () => {
  const item = { visibility: { seconds: false, hours: false, weeks: false } }
  for (const tf of [1, 30, 3600, 14400, 604800]) assert.equal(visibleStudy(item, tf), false)
  for (const tf of [60, 300, 1800, 86400, 2592000]) assert.equal(visibleStudy(item, tf), true)
  const s = state()
  s.indicators = { MNQ: [{ type: 'ema', ...item }] }
  s.tf.MNQ = 3600
  assert.equal(find(s, 'indicator-0').filtered, true)
  assert.equal(indicatorCount(s, 'MNQ'), 0)
  s.tf.MNQ = 60
  assert.equal(indicatorCount(s, 'MNQ'), 1)
})

const bar = (t, i) => ({
  time: Date.parse(t + 'Z') / 1000,
  open: i,
  high: i + 2,
  low: i - 2,
  close: i + 1,
})
test('session defaults respect different London and NY DST dates and New York wall-clock futures', () => {
  for (const [date, et] of [
    ['2026-03-03', '03:30'],
    ['2026-03-17', '04:30'],
    ['2026-04-14', '03:30'],
  ]) {
    const rows = [bar(date + 'T' + et, 0), bar(date + 'T09:30', 1), bar(date + 'T16:00', 2)]
    const ranges = sessionRanges(rows, 'MNQ', sessionDefaults)
    assert.equal(ranges.find((r) => r.i === 1).start, 0)
    assert.equal(ranges.find((r) => r.i === 2).start, 1)
    assert.equal(ranges.find((r) => r.i === 2).end, 1)
  }
  const input = ['00:00', '06:00', '08:30', '13:30', '20:00'].map((t, i) =>
    bar('2026-03-17T' + t, i),
  )
  assert.deepEqual(
    sessionRanges(input, 'BTCUSDT', sessionDefaults).map((r) => [r.i, r.start, r.end]),
    [
      [0, 0, 0],
      [1, 2, 3],
      [2, 3, 3],
    ],
  )
})

test('overnight ranges respect the exclusive end and only aggregate bars revealed so far', () => {
  const data = ['17T22:59', '17T23:00', '18T00:15', '18T01:00', '18T23:05'].map((t, i) =>
    bar('2026-12-' + t, i),
  )
  const config = { start0: '23:00', end0: '01:00', zone0: 'UTC', show1: false, show2: false }
  const [developing] = sessionRanges(data.slice(0, 2), 'EURUSD', config)
  assert.equal(developing.close, 2)
  const ranges = sessionRanges(data, 'EURUSD', config)
  assert.equal(ranges.length, 2)
  const { start, end, open, high, low, close, average } = ranges[0]
  assert.deepEqual(
    { start, end, open, high, low, close, average },
    { start: 1, end: 2, open: 1, high: 4, low: -1, close: 3, average: 2.5 },
  )
})

test('profile and Pine visibility follow the bar interval without mutating saved options', () => {
  const s = state()
  const profile = { vp: true, tpo: true, width: 23 }
  s.orderFlow = { MNQ: profile }
  s.pine = { MNQ: [{ id: 'active' }, { id: 'hidden', hidden: true }] }
  s.chartStudies = {
    MNQ: {
      vp: { hidden: true },
      tpo: { visibility: { hours: false } },
      pine: { active: { visibility: { minutes: false } } },
    },
  }
  assert.equal(visibleProfiles(s, 'MNQ').vp, false)
  assert.equal(visibleProfiles(s, 'MNQ').tpo, true)
  assert.equal(pineCount(s, 'MNQ'), 0)
  s.tf.MNQ = 3600
  assert.equal(visibleProfiles(s, 'MNQ'), null)
  assert.equal(pineCount(s, 'MNQ'), 1)
  s.hideStudies = true
  assert.equal(pineCount(s, 'MNQ'), 0)
  assert.deepEqual(profile, { vp: true, tpo: true, width: 23 })
})

test('removing a Data Wick disables automatic fallback and keeps calendar pins and peer studies', () => {
  const s = {
    ...state(),
    dataWicks: true,
    newsMarkers: true,
    indicators: { MNQ: [{ type: 'newsWick' }, { type: 'volume' }], MES: [{ type: 'newsWick' }] },
  }
  find(s, 'indicator-0').toggle()
  assert.equal(s.indicators.MNQ[0].hidden, true)
  find(s, 'indicator-0').remove()
  const restored = JSON.parse(JSON.stringify(s))
  assert.equal(restored.dataWicks, false)
  assert.equal(restored.newsMarkers, true)
  assert.deepEqual(restored.indicators, { MNQ: [{ type: 'volume' }], MES: [{ type: 'newsWick' }] })
})

test('automatic Data Wick can be removed directly in the legend without disabling pins', () => {
  const s = { ...state(), dataWicks: true, newsMarkers: true }
  find(s, 'automatic-wick').remove()
  assert.equal(s.dataWicks, false)
  assert.equal(s.newsMarkers, true)
  assert.equal(find(s, 'automatic-wick'), undefined)
})
