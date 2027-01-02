import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/sessions.js'
import { runner } from '../src/studies/stream.js'

const date = (ymd) => Date.parse(ymd + 'T00:00:00Z') / 1000
const monday = date('2025-03-03')
const hour = 3600,
  day = 86400,
  bell = 9.5 * hour
const bar = (time, open, high = open, low = open, close = open, volume = 1) => ({
  time,
  open,
  high,
  low,
  close,
  volume,
})
const roll = (d, ...ohlc) => bar(monday + d * day - 6 * hour, ...ohlc)
const study = (id) => {
  const result = studies.find((v) => v.id === id)
  assert.ok(result, id)
  return result
}
function plot(id, rows, n, symbol) {
  const run = runner(study(id), n, symbol)
  return rows.map((b) => run(b))
}
const last = (...args) => plot(...args).at(-1)
function near(got, expected) {
  assert.equal(got.length, expected.length)
  expected.forEach((v, i) =>
    assert.ok(
      Number.isNaN(v) ? Number.isNaN(got[i]) : Math.abs(got[i] - v) < 1e-8,
      got + ' != ' + expected,
    ),
  )
}
function empty(result) {
  assert.ok(result.every(Number.isNaN), 'Expected no values, got ' + result)
}
function series(d, start, end, step, make) {
  return Array.from({ length: (end - start) / step }, (_, i) =>
    bar(d + start + i * step, ...make(i)),
  )
}
const rth = (d, p = 100, end = 16 * hour) =>
  series(d, bell, end, 1800, () => [p, p + 2, p - 2, p, 10])
const first = roll(0, 100, 116, 92, 110)
const second = roll(1, 112, 120, 100, 102)
const third = roll(2, 106, 108, 104, 105)

test('pivot systems use the preceding completed day, including all three DeMark branches', () => {
  for (const [id, expected] of Object.entries({
    floor: [106, 120, 96, 130, 82],
    fib: [106, 115.168, 96.832, 120.832, 91.168],
    woodie: [108, 124, 100, 132, 84],
    demark: [108.5, 125, 101],
    camarilla: [116.6, 103.4, 123.2, 96.8],
    cpr: [106, 108, 104],
    'r-breaker': [130.4, 81.8, 104.84, 103.16],
    'prior-range': [116, 92, 104],
  })) {
    const [before, after] = plot(id, [first, second])
    empty(before)
    near(after, expected)
  }
  near(last('demark', [{ ...first, open: 112 }, second]), [102.5, 113, 89])
  near(last('demark', [{ ...first, open: 110 }, second]), [107, 122, 98])
})

test('prior-day rolling windows count days, drop the oldest day and never consume the developing range', () => {
  const rows = [first, second, third]
  near(last('dual-thrust', rows, 2), [115, 97])
  near(last('stretch', rows, 2), [114, 98])
  near(last('adr', rows, 2), [4, 22])
  near(last('adr-limits', rows, 2), [126, 86])
  near(last('excursions', rows, 2), [118, 96, 121.2, 94.4])
  near(last('overlap', rows), [20])
  near(last('range-rank', rows, 2), [0])
  near(last('adr', [...rows, roll(3, 110, 115, 100, 102)], 2), [15, 12])
  near(last('week-anchor', rows), [116, 92])
  empty(last('week-anchor', [second, third]))
  near(last('cpr-migration', rows), [322 / 3 - 106, 2 * (110 - 322 / 3) - 4])
  const prior = roll(1, 120, 128, 112, 122)
  near(last('virgin-cpr', [first, prior, roll(2, 115, 118, 110, 112)]), [108, 104])
  empty(last('virgin-cpr', [first, prior, roll(2, 115, 118, 108, 112)]))
  empty(last('virgin-cpr', rows))
})

test('rollover uses the source clock, drops incomplete leading/trailing sessions and rejects week bars', () => {
  const fri = date('2025-03-07')
  const rows = series(fri, -6 * hour, 17 * hour, hour, (i) => [
    100,
    100 + i,
    100 - i,
    101 - (i === 0 ? 1 : 0),
  ])
  const sun = bar(fri + 3 * day - 6 * hour, 230, 999, 1, 112)
  const expected = [122, 78, 100]
  near(last('prior-range', [...rows, sun]), expected)
  empty(last('prior-range', [...rows.slice(1), sun]))
  empty(last('prior-range', [...rows.slice(0, -1), sun]))
  empty(last('prior-range', [...rows.filter((_, i) => i !== 10), sun]))
  empty(last('prior-range', [first, roll(7, 100)]))
  const utc = series(monday, 0, day, hour, (i) => [100, 100 + i, 100 - i, 100])
  for (const symbol of ['EURUSD', 'BTCUSDT']) {
    near(last('prior-range', [...utc, bar(monday + day, 99)], undefined, symbol), [123, 77, 100])
    empty(
      last('prior-range', [...utc.slice(0, 18), bar(monday + 18 * hour, 99)], undefined, symbol),
    )
    for (const id of [
      'ib',
      'cash-reference',
      'overnight',
      'checkpoints',
      'or-break',
      'gap-size',
      'event-windows',
    ]) {
      assert.ok(
        plot(id, [...rth(monday), ...rth(monday + day)], undefined, symbol)
          .flat()
          .every(Number.isNaN),
        id,
      )
    }
  }
})

test('session path, crossing ties, volatility split and drawdown use ordered closes', () => {
  const path = [104, 100, 98, 102].map((p, i) =>
    bar(first.time + i * 60, 100, Math.max(p, 100), Math.min(p, 100), p),
  )
  near(last('path', path), [(100 * 2) / 14])
  near(last('open-acceptance', path), [25])
  near(last('open-crossings', path), [2])
  near(last('adverse-swings', path), [4, -6])
  near(last('extreme-age', path), [3, 1])
  const up = Math.hypot(Math.log(104 / 100), Math.log(102 / 98))
  const down = Math.hypot(Math.log(100 / 104), Math.log(98 / 100))
  near(last('realized', path), [100 * Math.hypot(up, down), 100 * up, 100 * down])
  near(last('return-split', [first, second]), [200 / 110, -1000 / 110, -800 / 110])
  empty(last('path', path.slice(1)))
})

test('seasonality uses only completed matching weekdays and clock hours', () => {
  const dates = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 14]
  const rows = dates.map((d, i) => roll(d, 100, 120, 90, 100 + i))
  near(last('weekday', rows, 2), [2.5, 2.5])
  const hours = [0, 1, 2].flatMap((d) => [
    bar(monday + d * day, 100, 102 + d, 100, 101 + d, 10 + d * 10),
    bar(monday + d * day + 1800, 101 + d, 102 + d, 100, 102 + d, 10 + d * 10),
    bar(monday + d * day + hour, 500, 700, 400, 700, 9999),
  ])
  const samples = hours.slice(0, -2)
  near(last('hour-bias', samples, 2), [2.5, 2.25, 2.75])
  near(last('hour-volume', samples, 2), [100])
  near(last('hour-volatility', samples, 2), [3])
  empty(last('hour-bias', hours.slice(0, 4), 2))
})

test('cash reference excludes 16:00 prints and skips closures, weekend, observed and movable holidays', () => {
  for (const [prior, closed, after] of [
    ['2025-01-08', '2025-01-09', '2025-01-10'],
    ['2025-04-17', '2025-04-18', '2025-04-21'],
    ['2025-05-23', '2025-05-26', '2025-05-27'],
    ['2025-07-03', '2025-07-04', '2025-07-07'],
    ['2025-11-26', '2025-11-27', '2025-11-28'],
    ['2026-07-02', '2026-07-03', '2026-07-06'],
    ['2026-12-24', '2026-12-25', '2026-12-28'],
  ]) {
    const close = prior === '2025-07-03' || prior === '2026-12-24' ? 13 * hour : 16 * hour
    const bars = [
      ...rth(date(prior), 100, close),
      bar(date(prior) + close, 200),
      ...rth(date(closed), 300),
      bar(date(after) + bell, 105),
    ]
    const ref = plot('cash-reference', bars)
    empty(ref.at(-2))
    near(ref.at(-1), [102, 98, 100, 100])
    near(last('opening-gap', bars), [100, 102.5, 105])
  }
  const short = date('2025-11-28')
  const bars = [
    ...rth(short, 101, 13 * hour),
    bar(short + 13 * hour, 900),
    bar(short + 3 * day + bell, 104),
  ]
  near(last('opening-gap', bars), [101, 102.5, 104])
  empty(plot('ib', bars).at(-2))
  empty(last('opening-gap', [...rth(monday).slice(0, -1), bar(monday + day + bell, 105)]))
  empty(last('cash-reference', [...rth(monday), bar(monday + 8 * day + bell, 105)]))
})

test('opening gaps are signed, fill once, and do not invent an order for a two-sided bar', () => {
  const t = monday + day + bell
  const rows = [
    ...rth(monday),
    bar(t, 110, 114, 106, 112),
    bar(t + 1800, 112, 120, 98, 99),
    bar(t + 3600, 99, 125, 95, 115),
  ]
  near(last('opening-gap', rows), [100, 105, 110])
  near(last('gap-size', rows), [250])
  near(last('gap-class', rows), [2])
  near(plot('gap-progress', rows).at(-3), [40, -20])
  near(plot('gap-progress', rows).at(-2), [100, 110])
  near(last('gap-progress', rows), [100, -50])
  near(last('gap-time', rows), [30])
  near(last('gap-risk', rows), [4])
  near(plot('gap-targets', rows).at(-3), [NaN, 100])
  empty(last('gap-targets', rows))
  const down = [...rth(monday), bar(t, 99, 99.5, 98, 99.25)]
  near(last('gap-class', down), [-1])
  near(last('gap-progress', down), [50, 25])
  near(last('gap-targets', down), [100, NaN])
  empty(last('gap-progress', [...rth(monday), bar(t, 100)]))
  near(last('gap-time', [...rth(monday), bar(t, 105, 110, 100, 106), bar(t + 1800, 106)]), [0])
})

test('gap history counts completed nonzero gaps and excludes the current day', () => {
  const a = rth(monday),
    b = rth(monday + day, 110),
    c = rth(monday + 2 * day, 120)
  b.at(-1).high = 115
  b.at(-1).close = 115
  c.at(-1).low = 110
  c.at(-1).close = 111
  const rows = [...a, ...b, ...c, bar(monday + 3 * day + bell, 145, 151, 110, 150)]
  empty(last('fill-rate', rows.slice(0, -1), 2))
  near(last('fill-rate', rows, 2), [50])
  near(last('gap-follow', rows, 2), [50, 50])
  near(last('return-attribution', rows, 2), [
    100 * ((1.1 * 120) / 115 - 1),
    100 * (((115 / 110) * 111) / 120 - 1),
  ])
})

test('overnight inventory is volume weighted and freezes before the cash opening bar', () => {
  const t = monday + day
  const night = series(t, -6 * hour, bell, 1800, (i) =>
    i === 0 ? [98, 100, 96, 98, 2] : [102, 104, 101, 103, 1],
  )
  const rows = [...rth(monday), ...night, bar(t + bell, 103, 108, 99, 100, 10000)]
  empty(last('overnight', rows.slice(0, -1)))
  near(last('overnight', rows), [104, 100, 96])
  near(last('overnight-inventory', rows), [(100 * 28) / 32])
  near(last('overnight-share', rows), [200, 225])
  near(last('overnight-tests', rows), [1])
  near(last('night-retracement', rows), [60])
  near(last('overnight-tests', [...rows, bar(t + bell + 1800, 100, 107, 95, 104)]), [2])
  empty(last('overnight', rows.slice(14)))
  empty(
    last(
      'overnight',
      rows.filter((_, i) => i !== 27),
    ),
  )
})

test('10:00 and 10:30 are exclusive cutoffs, with no same-bar midpoint return', () => {
  const rows = [
    bar(monday + bell, 100, 104, 98, 103, 40),
    bar(monday + 10 * hour, 103, 110, 101, 108, 60),
    bar(monday + 10.5 * hour, 108, 116, 92, 100, 100),
    bar(monday + 11 * hour, 100, 107, 95, 96, 100),
  ]
  const projection = plot('or-projection', rows)
  empty(projection[0])
  near(projection[1], [107, 95, 110, 92])
  near(projection[3], projection[1])
  near(last('or-drive', rows), [50, 200 / 3])
  near(plot('or-break', rows).flat(), [NaN, 1, 0, -1])
  near(last('or-failure', rows), [1, 1])
  near(last('or-acceptance', rows), [100 / 3, 100 / 3, 100 / 3])
  const ib = plot('ib', rows)
  empty(ib[1])
  near(ib[2], [110, 98, 104])
  near(ib[3], ib[2])
  near(last('ib-extension', rows), [0.5, -0.5])
  near(last('ib-rotation', rows), [6, 3])
  near(plot('ib-share', rows)[2], [50, 50])
  near(plot('ib-mid-return', rows)[2], [0, 0])
  near(last('ib-mid-return', rows), [1, 1])
})

test('incomplete starts, holes and straddling chart intervals cannot fabricate a range', () => {
  const complete = series(monday, bell, 11 * hour, 300, () => [100, 101, 99, 100, 2])
  for (const id of ['ib', 'or-break', 'or-drive', 'ib-extension']) {
    empty(last(id, complete.slice(1)))
    empty(
      last(
        id,
        complete.filter((_, i) => i !== 2),
      ),
    )
    empty(
      last(id, [
        bar(monday + bell, 100),
        bar(monday + 10.25 * hour, 99),
        bar(monday + 11 * hour, 100),
      ]),
    )
    empty(
      last(id, [
        bar(monday + 9 * hour, 90),
        bar(monday + 10 * hour, 100),
        bar(monday + 11 * hour, 110),
      ]),
    )
    empty(last(id, [first, second, third]))
  }
})

test('opening statistics use finished cash sessions and keep breakout signs separate from wicks', () => {
  const a = rth(monday),
    b = rth(monday + day),
    c = rth(monday + 2 * day)
  a[1] = bar(a[1].time, 100, 105, 98, 104)
  a[2] = bar(a[2].time, 104, 109, 102, 108)
  a[12] = bar(a[12].time, 104, 106, 100, 104)
  b[2] = bar(b[2].time, 100, 105, 95, 96)
  c[0] = bar(c[0].time, 100, 104, 96, 102, 15)
  const rows = [...a, ...b, ...c.slice(0, 3)]
  near(last('or-participation', rows, 2), [150, 200])
  near(last('or-follow', rows, 2), [50])
  near(last('ib-distribution', rows, 2), [0, 50, 0, 50])
})

test('key ET clock checkpoints appear when observed, release reactions only after the quarter hour', () => {
  const rows = series(monday, -6 * hour, 16 * hour, 900, (i) => [
    100 + i,
    103 + i,
    99 + i,
    102 + i,
    10,
  ])
  const before = rows.filter((b) => b.time < monday + 8.75 * hour)
  empty(last('event-windows', before))
  near(last('event-windows', rows.slice(0, before.length + 1)), [2, NaN, NaN])
  near(last('event-windows', rows), [2, 2, 2])
  near(last('checkpoints', before), [124, 136, 158, NaN, NaN])
  near(last('checkpoints', rows), [124, 136, 158, 162, 184])
  near(last('bell-shock', rows), [1, 1])
  near(last('lunch', rows), [100, 100])
  near(last('intraday-legs', rows), [11, 13, 5])
  empty(last('closing-ramp', rows))
  const closing = series(monday, bell, 16 * hour, 300, (i) => [100, 102, 98, i < 76 ? 100 : 101, 5])
  near(last('closing-ramp', closing), [25, 200 / 78])
})

test('time-matched estimates use completed normal days and lag current half-hour extremes', () => {
  const a = rth(monday),
    b = rth(monday + day),
    c = rth(monday + 2 * day)
  a[4] = bar(a[4].time, 100, 114, 96, 100)
  b[10] = bar(b[10].time, 100, 110, 92, 100)
  b[0].volume = 30
  c[0] = bar(c[0].time, 200, 209, 196, 200, 50)
  c[1] = bar(c[1].time, 200, 399, 11, 101, 9999)
  const rows = [...a, ...b, c[0]]
  empty(last('remaining-range', rows, 2))
  near(last('extreme-clock', rows, 2), [210, 210, 0])
  near(last('volume-pace', [...rows, c[1]], 2), [250])
  near(last('remaining-range', [...rows, c[1]], 2), [219, 192])
})

test('first and last half-hour correlation needs N past pairs with nonzero variance', () => {
  const rows = rth(monday)
  for (const [i, d] of [-2, 1, 3].entries()) {
    const session = rth(monday + (i + 1) * day)
    session[0] = bar(session[0].time, 100, 105, 95, 100 + d)
    session[12] = bar(session[12].time, 100, 105, 95, 100 - d)
    // Set first-half return relative to the actual preceding close.
    session[0].close = rows.at(-1).close * (1 + d / 100)
    rows.push(...session)
  }
  empty(last('intraday-momentum', rows, 3))
  near(last('intraday-momentum', [...rows, bar(monday + 4 * day + bell, 100)], 3), [-1])
})

test('every study survives flat prices and zero volume without infinity or a zero-price overlay', () => {
  const rows = [0, 1, 2, 3, 4].flatMap((d) =>
    series(monday + d * day, -6 * hour, 17 * hour, 1800, () => [100, 100, 100, 100, 0]),
  )
  for (const meta of studies) {
    const run = runner(meta, meta.period ? (meta.min ?? 2) : undefined)
    for (const b of rows) {
      for (const v of run(b))
        assert.ok(
          Number.isNaN(v) || (meta.overlay ? v === 100 : Number.isFinite(v)),
          meta.id + ' ' + v,
        )
    }
  }
  for (const id of [
    'gap-size',
    'gap-time',
    'or-drive',
    'ib-extension',
    'hour-volatility',
    'intraday-momentum',
    'volume-pace',
  ]) {
    assert.ok(plot(id, rows, 3).flat().every(Number.isNaN), id)
  }
})

test('every calculator is stable across repeated previews, including rollovers and historical state', () => {
  const rows = [0, 1, 2, 3, 4, 7].flatMap((d) =>
    series(monday + d * day, -6 * hour, 17 * hour, 900, (i) => {
      const v = 100 + d * 3 + Math.sin(d + i / 4) * 4
      return [v, v + 2, v - 2, v + Math.sin(i), i + 2 + d]
    }),
  )
  const ids = new Set()
  for (const meta of studies) {
    assert.ok(!ids.has(meta.id), meta.id)
    ids.add(meta.id)
    const n = meta.period ? (meta.min ?? 2) : undefined
    const run = runner(meta, n),
      clean = runner(meta, n)
    for (const b of rows) {
      const expected = clean(b)
      run({ ...b, high: 99999, low: 1, close: 99999, volume: 2e6 }, false)
      assert.deepEqual(run(b, false), expected, meta.id + ' preview')
      assert.deepEqual(run(b), expected, meta.id + ' committed')
    }
  }
})

test('ordinary missing days do not masquerade as holidays or adjacent daily bars', () => {
  empty(last('cash-reference', [...rth(monday), bar(monday + 2 * day + bell, 105)]))
  empty(last('prior-range', [first, third]))
  empty(last('prior-range', [bar(monday, 110), bar(monday + 3 * day, 120)], undefined, 'BTCUSDT'))
  empty(last('prior-range', [first, bar(monday + 17 * hour - 60, 140), second]))
})

test('scheduled CME pauses and end-of-break prints preserve a complete trading day', () => {
  const rows = series(monday, -6 * hour, 17 * hour, 60, () => [100, 103, 97, 102]).filter(
    (b) => b.time < monday + 16.25 * hour || b.time >= monday + 16.5 * hour,
  )
  near(last('prior-range', [...rows, bar(monday + 18 * hour - 60, 104), second]), [104, 97, 100.5])
  empty(last('prior-range', [...rows.slice(0, -90), bar(monday + 18 * hour - 60, 104), second]))
})

test('a short Globex session is excluded from completed-day means without erasing earlier samples', () => {
  const d = date('2025-11-25')
  const rows = [0, 1, 2, 3].flatMap((k) =>
    series(d + k * day, -6 * hour, k === 2 ? 13 * hour : 17 * hour, hour, () => [
      100,
      103 + k,
      97 - k,
      100,
    ]),
  )
  near(last('adr', rows, 2), [12, 7])
  empty(last('prior-range', rows))
})
