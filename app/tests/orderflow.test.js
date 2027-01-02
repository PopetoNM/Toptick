import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildProfile,
  flowSettings,
  letter,
  profileRange,
  rowStride,
  valueArea,
} from '../src/orderflow.js'
import { profileHistory } from '../src/history.js'
import { styleOf, styled } from '../src/drawing-style.js'
const tape = (rows, step = 1) => ({
  step,
  data: Int32Array.from(
    rows.flatMap(([t, l, h, v, down]) => [
      t,
      (down ? h : l) * 25,
      h * 25,
      l * 25,
      (down ? l : h) * 25,
      v,
    ]),
  ),
})
const calculate = (sources, type = 'profile', settings = {}, start = 0, end = 86400) =>
  buildProfile(sources, { start, end }, type, {
    ...flowSettings({ type }),
    layout: 'ticks',
    rows: 1,
    ...settings,
  })
test('VP stops before exceeding target, TPO includes crossing row, ties favor nearest then higher', () => {
  const counts = [4, 12, 25, 12, 4]
  assert.deepEqual(valueArea(counts, 70), { poc: 2, low: 2, high: 3, total: 57, inside: 37 })
  assert.deepEqual(valueArea(counts, 70, true), { poc: 2, low: 1, high: 3, total: 57, inside: 49 })
  assert.deepEqual(valueArea([1, 1, 2, 1, 1], 90), { poc: 2, low: 1, high: 4, total: 6, inside: 5 })
  assert.equal(valueArea([0, 0], 70), null)
  assert.equal(valueArea([1, 1, 1], 70).poc, 1)
  assert.equal(valueArea([2, 10, 3], 25).inside, 10)
  assert.equal(valueArea([0, 1, 0, 0, 5], 100).inside, 6)
})
test('TradingView 100-tick row rounding example and sub-tick prevention', () => {
  assert.equal(rowStride(100, 30), 3)
  assert.equal(rowStride(100, 25), 4)
  assert.equal(rowStride(2, 80), 1)
})
test('volume by tick overlap, partial final row, directional split and single flat source', () => {
  const sources = [
    tape([
      [0, 40, 44, 50],
      [1, 41, 43, 9, true],
      [2, 44, 44, 3],
    ]),
  ]
  const p = calculate(sources, 'profile', { rows: 2 })
  assert.deepEqual(
    p.rows.map((r) => [r.up, r.down]),
    [
      [20, 3],
      [20, 6],
      [13, 0],
    ],
  )
  assert.equal(p.volume, 62)
  assert.equal(p.area.total, p.volume)
  assert.deepEqual([p.val, p.poc, p.vah], [10.5, 10.75, 10.75])
  const flat = calculate([tape([[1, 60, 60, 4]])])
  assert.deepEqual([flat.rows[0].down, flat.val, flat.vah, flat.poc], [4, 15, 15, 15])
})
test('TPO records distinct time at price, preserves missing periods, balances first two blocks only', () => {
  const p = calculate(
    [
      tape([
        [0, 100, 101, 500],
        [2, 100, 100, 1],
        [1799, 103, 103, 9],
        [1800, 101, 102, 5],
        [5400, 102, 104, 3000],
      ]),
    ],
    'tpo',
  )
  assert.deepEqual(
    p.rows.map((r) => r.letters),
    ['A', 'AB', 'BD', 'AD', 'D'],
  )
  assert.deepEqual(p.ib, [25, 25.75])
  assert.equal(p.area.total, 8)
  assert.equal(p.poc, 25.5)
  assert.equal(p.vah, 25.75)
  assert.equal(p.val, 25.25)
  assert.equal([0, 25, 26, 51, 52].map(letter).join(''), 'AZazA')
})
test('session spans New York midnight, RTH excludes 16:00, no future bars', () => {
  const d = { type: 'sessiontpo', a: { t: 64800 }, b: { t: 64800 } }
  assert.deepEqual(profileRange(d, 60, 86401, 1), { start: 64800, end: 86402 })
  d.a.t = 86400 + 60
  assert.deepEqual(profileRange(d, 60, 170000, 60), { start: 64800, end: 147600 })
  d.flow = { session: 'rth' }
  assert.deepEqual(profileRange(d, 60, 170000, 60), { start: 120600, end: 144000 })
  assert.equal(
    calculate(
      [
        tape([
          [120599, 40, 40, 1],
          [120600, 40, 41, 2],
          [143999, 40, 40, 4],
          [144000, 45, 45, 8],
        ]),
      ],
      'sessionvp',
      {},
      120600,
      144000,
    ).volume,
    6,
  )
})
test('reverse range keeps original interval on frame change, follows replay and rewinds without leakage', () => {
  const d = { type: 'profile', a: { t: 180 }, b: { t: 60 }, profileFrame: 60 }
  assert.deepEqual(profileRange(d, 3600, 500, 1), { start: 60, end: 240 })
  d.flow = { follow: true }
  assert.deepEqual(profileRange(d, 3600, 500, 1), { start: 60, end: 501 })
  const src = [
    tape(
      [
        [0, 40, 40, 8],
        [60, 40, 40, 24],
      ],
      60,
    ),
    tape([
      [120, 41, 41, 3],
      [121, 42, 42, 10],
      [122, 99, 99, 999],
    ]),
  ]
  const at = (t) => buildProfile(src, profileRange(d, 60, t, 1), 'profile', flowSettings(d))?.volume
  assert.deepEqual([at(121), at(120), at(119), at(58)], [37, 27, 24, undefined])
})
test('800-row budget is explicit, never discards volume', () => {
  const p = calculate([tape([[0, 4, 1604, 1601]])])
  assert.ok(p.adjusted && p.rows.length <= 800)
  assert.equal(p.area.total, 1601)
})
test('profile templates save inputs and styling independently of dates and lock state', () => {
  const d = {
    type: 'profile',
    fixed: true,
    a: { t: 1 },
    flow: { rows: 48, width: 70, mode: 'delta' },
  }
  const other = styled({ a: { t: 42 }, type: 'profile' }, styleOf(d))
  assert.equal(other.a.t, 42)
  assert.deepEqual(other.flow, d.flow)
  other.flow.rows = 90
  assert.equal(d.flow.rows, 48)
  assert.equal(other.fixed, undefined)
})
test('older history pages never overlap the active minute window, even across a multi-year range', async () => {
  const previous = globalThis.window,
    queries = []
  const index = {
    'MES-60': {
      first: 0,
      days: Object.fromEntries(
        Array.from({ length: 500 }, (_, i) => [i, [i * 86400, i * 86400, 1]]),
      ),
    },
  }
  globalThis.window = {
    webkit: {
      messageHandlers: {
        history: {
          postMessage({ days }) {
            queries.push(days)
            return Buffer.from(
              Int32Array.from(days.flatMap((d) => [d * 86400, 100, 100, 100, 100, 7])).buffer,
            ).toString('base64')
          },
        },
      },
    },
  }
  try {
    const load = profileHistory(index, 'MES', 301, () => {})
    assert.ok(load(0, 400 * 86400).loading)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(
      calculate(load(0, 400 * 86400).data, 'profile', {}, 0, 400 * 86400).volume,
      301 * 7,
    )
    assert.equal(queries.length, 3)
    assert.equal(queries.flat().at(-1), 300)
  } finally {
    globalThis.window = previous
  }
})
test('futures sampling combines only revealed source bars at the next lower interval', () => {
  const seconds = tape([
    [0, 40, 40, 6],
    [1, 42, 42, 6],
    [300, 50, 50, 3],
    [601, 99, 99, 200],
  ])
  const s = { ...flowSettings({ type: 'profile' }), sampling: 'futures', layout: 'ticks', rows: 1 }
  const sample = (frame, end) => buildProfile([seconds], { start: 0, end }, 'profile', s, frame)
  assert.equal(sample(900, 600).resolution, '5m')
  assert.equal(sample(900, 600).volume, 15)
  assert.equal(sample(900, 600).rows[1].up, 4)
  assert.equal(sample(900, 300).resolution, '1s')
  assert.equal(sample(900, 300).rows[1].count, 0)
  assert.equal(sample(3600, 600).resolution, '30m')
  assert.equal(sample(180, 600).resolution, '1m')
})
