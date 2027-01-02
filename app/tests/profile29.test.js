import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildProfile,
  flowSettings,
  maxColumns,
  previousRTH,
  profileGrid,
  profileRange,
  valueArea,
} from '../src/orderflow.js'
import { createLiveProfile, liveOptions, liveRange, sessionPreset } from '../src/live-flow.js'

const source = (samples, step = 1) => ({
  step,
  data: Int32Array.from(
    samples.flatMap(([t, l = 400, h = l, v = 1]) => [t, l * 25, h * 25, l * 25, h * 25, v]),
  ),
})
const options = (overrides = {}) =>
  liveOptions('MNQ', { ...sessionPreset('MNQ'), rows: 1, block: 1, ...overrides })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)
const day = 86400

test('centered VA includes both equal neighbors and the final winning row for volume and time', () => {
  for (const tpo of [false, true]) {
    const va = (v, pct = 70, method = 'sierra') => valueArea(v, pct, tpo, method)
    assert.deepEqual(va([1, 4, 10, 4, 1], 60), { low: 1, poc: 2, high: 3, total: 20, inside: 18 })
    assert.deepEqual(va([3, 5, 10, 4, 2]), { low: 1, poc: 2, high: 3, total: 24, inside: 19 })
    assert.deepEqual(va([5, 12, 8], 80), { low: 1, poc: 1, high: 2, total: 25, inside: 20 })
    assert.equal(va([5, 10, 10, 5]).poc, 1)
    assert.equal(va([8, 1, 8, 1, 8]).poc, 2)
    assert.deepEqual(va([5, 0, 0, 6], 100), { poc: 3, low: 0, high: 3, total: 11, inside: 11 })
    assert.deepEqual(va([2, 7, 10, 4, 6], 58, 'sierra2'), {
      poc: 2,
      low: 2,
      high: 4,
      total: 29,
      inside: 20,
    })
    assert.deepEqual(va([8, 10, 5, 3], 65, 'sierra2'), {
      poc: 1,
      low: 0,
      high: 3,
      total: 26,
      inside: 26,
    })
    assert.equal(va([0.1 + 0.2, 1, 0.3], 70).low, 0)
    assert.equal(va([0.1 + 0.2, 1, 0.3], 70).high, 2)
  }
  assert.equal(valueArea([1, 4, 10, 4, 1], 60).inside, 10)
})

test('centered four-tick groups match 1110.50–1111.25 at 1111, without inventing edge volume', () => {
  const parts = [source([[0, 4442, 4456, 15]])]
  const opts = options({ rows: 4 })
  const range = { start: 0, end: 1 }
  const p = createLiveProfile()(parts, range, opts)
  assert.deepEqual(
    p.rows.map((r) => [r.low, r.high, r.volume]),
    [
      [1110.5, 1111.25, 4],
      [1111.5, 1112.25, 4],
      [1112.5, 1113.25, 4],
      [1113.5, 1114.25, 3],
    ],
  )
  assert.deepEqual(
    [p.lo, p.hi, p.volume, p.vp.val, p.vp.price, p.vp.vah],
    [1110.5, 1114, 15, 1111, 1112, 1113],
  )
  assert.deepEqual([p.tpo.val, p.tpo.price, p.tpo.vah], [1111, 1112, 1113])
  for (const rows of [1, 2, 3, 7, 15, 2500]) {
    const low = rows * 10 + Math.floor(rows / 2) - 1,
      high = low + 800 * rows - 1
    const grid = profileGrid(low, high, options({ rows }))
    assert.ok(grid.length <= 800)
    assert.equal((grid.base + Math.floor(grid.stride / 2)) % grid.stride, 0)
    assert.ok(grid.base <= low && grid.base + grid.length * grid.stride > high)
  }
})

test('overnight ends at 09:30 sharp, RTH ends at 16, prior RTH skips empty dates and rolls at 18', () => {
  const open = day * 5 + 34200
  const eve = open - 55800
  const range = { start: eve, end: open }
  assert.deepEqual(liveRange('overnight', open + 100, 1, 60), range)
  assert.deepEqual(liveRange('overnight', eve, 60, 60), { start: eve, end: eve + 60 })
  assert.deepEqual(
    profileRange(
      { type: 'sessiontpo', a: { t: open }, flow: { session: 'overnight' } },
      60,
      open,
      1,
    ),
    range,
  )
  const friday = { start: 2 * day + 34200, end: 2 * day + 57600 }
  const mins = source(
    [
      [day + 35000],
      [friday.start],
      [friday.end - 60],
      [friday.end],
      [friday.end + 60],
      [eve],
      [open],
    ],
    60,
  )
  const seconds = source([[friday.end], [eve + 1], [open - 1], [open], [open + 23400]])
  assert.deepEqual(previousRTH([mins, seconds], eve, 'MNQ'), friday)
  assert.deepEqual(previousRTH([seconds, mins], open + 23400, 'MNQ'), friday)
  assert.deepEqual(previousRTH([mins], 5 * day + 64800, 'MNQ'), { start: open, end: open + 23400 })
  assert.equal(previousRTH([seconds], open + 1, 'MNQ'), null)
  assert.equal(previousRTH([mins], eve, 'BTCUSDT'), null)
  assert.equal(previousRTH([], eve, 'MES'), null)
  const calc = createLiveProfile()
  assert.equal(calc([seconds], range, options()).volume, 2)
  assert.equal(calc([seconds], liveRange('rth', open + 23400, 1, 60), options()).volume, 1)
})

test('single zones require a preceding and a following period and shrink on retracements in either direction', () => {
  for (const direction of [1, -1]) {
    const parts = [
      source(
        [
          [0, 0, 2],
          [60, 1, 6],
          [120, 6, 8],
          [121, 5, 7],
          [180, 0, 0],
        ].map(([t, l, h]) => (direction === 1 ? [t, 400 + l, 400 + h] : [t, 400 - h, 400 - l])),
      ),
    ]
    const calc = createLiveProfile()
    const at = (end) => calc(parts, { start: 0, end }, options())
    const prices = (p) =>
      Array.from(p.singles, (i) => Math.round(direction * (p.rows[i].low - 100) * 4)).sort()
    assert.deepEqual(prices(at(61)), [])
    const before = at(121)
    assert.deepEqual(prices(before), [3, 4, 5])
    assert.deepEqual(prices(at(122)), [3, 4])
    assert.deepEqual(prices(at(181)), [])
    assert.deepEqual(prices(before), [3, 4, 5])
    assert.deepEqual(prices(at(121)), [3, 4, 5])
    const manual = buildProfile(parts, { start: 0, end: 121 }, 'tpo', options(), 60)
    assert.deepEqual(prices(manual), [3, 4, 5])
    assert.deepEqual(before.ib, direction === 1 ? [100, 101.5] : [98.5, 100])
  }
})

test('append, prepend, multiple sources, area edits, gaps, replacement and rewind match fixed and per-tick attribution', () => {
  const samples = Array.from({ length: 120 }, (_, i) => {
    const l = 85000 + ((i * 19) % 37) - Math.floor(i / 4)
    return [i * 37 + (i >= 20 ? 180 : 0), l, l + ((i * 7) % 13), 1 + (i % 31)]
  })
  const parts = [source(samples.slice(0, 40)), source(samples.slice(40))]
  const calc = createLiveProfile()
  const check = (end, opts) => {
    const range = { start: 0, end }
    const p = calc(parts, range, opts)
    const vp = buildProfile(parts, range, 'profile', opts, 60)
    const tpo = buildProfile(parts, range, 'tpo', opts, 60)
    assert.equal(calc(parts, range, opts), p)
    assert.deepEqual([p.vp.val, p.vp.price, p.vp.vah], [vp.val, vp.poc, vp.vah])
    assert.deepEqual([p.tpo.val, p.tpo.price, p.tpo.vah], [tpo.val, tpo.poc, tpo.vah])
    assert.deepEqual(p.ib, tpo.ib)
    assert.equal(p.volume, vp.volume)
    const levels = new Map()
    for (const { data } of parts) {
      for (let j = 0; j < data.length && data[j] < end; j += 6) {
        const low = data[j + 3] / 25,
          high = data[j + 2] / 25
        for (let x = low; x <= high; x++) {
          const level = (Math.round(x / p.stride) * p.stride) / 4
          if (!levels.has(level)) levels.set(level, { volume: 0, blocks: new Set() })
          const count = levels.get(level)
          count.volume += data[j + 5] / (high - low + 1)
          count.blocks.add(Math.floor(data[j] / (60 * opts.block)))
        }
      }
    }
    for (const [i, r] of p.rows.entries()) {
      const ref = levels.get(r.low + Math.floor(p.stride / 2) / 4)
      near(r.volume, ref?.volume ?? 0)
      near(r.volume, vp.rows[i].count)
      assert.deepEqual(r.periods, [...(ref?.blocks ?? [])])
      assert.deepEqual(r.periods, tpo.rows[i].periods)
      assert.equal(r.blocks, r.periods.length)
    }
    return p
  }
  for (const rows of [2, 3, 8]) {
    const opts = options({ rows })
    const first = check(190, opts),
      snapshot = structuredClone(first)
    for (const end of [195, 650, 1260, 1360, 1599, 1690, 3500, 4999]) check(end, opts)
    assert.deepEqual(first, snapshot)
    check(4999, { ...opts, method: 'sierra2' })
    check(4999, { ...opts, area: 90 })
    check(1720, { ...opts, block: 2 })
    check(120, opts)
    parts[0] = { ...parts[0], data: parts[0].data.slice() }
    parts[0].data[5] += 7
    check(120, opts)
  }
})

test('long composites retain every TPO, including repeated letters, with bounded display data', () => {
  const bars = maxColumns * 3
  const parts = [
    source(
      Array.from({ length: bars }, (_, i) => [i * 60]),
      60,
    ),
  ]
  const opts = options({ scope: 'year' })
  const result = createLiveProfile()(parts, { start: 0, end: bars * 60 }, opts)
  assert.equal(result.tpo.total, bars)
  assert.equal(result.rows[0].blocks, bars)
  assert.equal(result.rows[0].letters[52], 'A')
  assert.equal(result.rows[0].periods[52], 52)
  assert.equal(result.rows[0].lastBlock, bars - 1)
  assert.ok(result.rows[0].periods.length <= maxColumns)
  assert.equal(result.volume, bars)
  assert.deepEqual(result.ib, [100, 100])
})

test('futures presets opt in, retain custom styles, and never leak futures scopes to FX or BTC', () => {
  assert.equal(liveOptions('MNQ').scope, 'eth')
  assert.equal(liveOptions('MNQ').method, 'legacy')
  assert.equal(liveOptions('MNQ', { mergeDays: 42 }).mergeDays, 3)
  assert.equal(sessionPreset('MNQ', 'composite').mergeDays, 3)
  assert.equal(sessionPreset('MNQ').rows, 8)
  assert.equal(sessionPreset('MES').rows, 4)
  for (const symbol of ['EURUSD', 'BTCUSDT']) {
    for (const scope of ['rth', 'overnight', 'composite', 'year']) {
      const opts = liveOptions(symbol, sessionPreset('MNQ', scope))
      assert.deepEqual([opts.scope, opts.method, opts.priorRth], ['utc', 'legacy', false])
      assert.equal(
        flowSettings({ symbol, flow: { session: scope, method: 'sierra' } }).session,
        'utc',
      )
    }
    assert.deepEqual(sessionPreset(symbol), {})
  }
})

test('full minute history pages stop at the live seconds day, even across gaps and rewinds', () => {
  const minutes = source(
    [
      [-60, 400, 400, 10],
      [0, 400, 400, 11],
      [60, 500, 500, 999],
    ],
    60,
  )
  const seconds = {
    ...source([
      [0, 400, 400, 5],
      [30, 400, 400, 6],
      [61, 400, 400, 4],
    ]),
    midnight: 0,
  }
  const opts = options({ scope: 'composite' })
  const calc = createLiveProfile()
  for (const end of [0, 1, 60, 62, 120, 31, 62]) {
    const range = { start: -60, end }
    const expected = 10 + (end >= 1 ? 5 : 0) + (end >= 31 ? 6 : 0) + (end >= 62 ? 4 : 0)
    const p = calc([minutes, seconds], range, opts)
    assert.equal(p.volume, expected)
    assert.equal(p.rows.length, 1)
    assert.equal(buildProfile([minutes, seconds], range, 'profile', opts, 60).volume, expected)
  }
  const sparse = { ...source([[61, 400, 400, 4]]), midnight: 0 }
  assert.equal(calc([minutes, sparse], { start: -60, end: 62 }, opts).volume, 14)
})
