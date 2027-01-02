import test from 'node:test'
import assert from 'node:assert/strict'
import studies from '../src/studies/liquidity.js'
import { runner } from '../src/studies/stream.js'

const byId = new Map(studies.map((s) => [s.id, s]))
const b = (open, high, low, close, volume = 100) => ({ open, high, low, close, volume })
const bar = (p) => b(p, p + 1, p - 1, p)
const warm = (n) => Array.from({ length: n }, () => bar(100))
const flip = ({ open, high, low, close, volume }) =>
  b(200 - open, 200 - low, 200 - high, 200 - close, volume)
function series(id, rows, n) {
  const step = runner(byId.get(id), n)
  return rows.map((row, i) => step({ ...row, time: 60 * i }))
}
const values = (...args) => series(...args).map(([v]) => v)
const last = (...args) => series(...args).at(-1)
const blank = [NaN, NaN, NaN]
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' != ' + y)

const turns = [100, 102, 105, 103, 101, 98, 100, 102].map(bar)
test('two full shoulders confirm each swing and never mark its source candle', () => {
  const points = series('targets', turns, 2)
  assert.deepEqual(points[2], [NaN, NaN])
  assert.deepEqual(points[3], [NaN, NaN])
  assert.deepEqual(points[4], [106, NaN])
  assert.deepEqual(points[6], [106, NaN])
  assert.deepEqual(points[7], [106, 97])
  const range = series('premium-discount', turns, 2)
  assert.deepEqual(range[6], blank)
  assert.deepEqual(range[7], [106, 101.5, 97])
  const plateau = [100, 102, 105, 105, 101, 100].map(bar)
  assert.deepEqual(last('targets', plateau, 2), [NaN, NaN])
})

test('wicks consume liquidity, one closing break seeds BOS, opposite break is CHoCH', () => {
  const rows = [
    ...turns,
    b(102, 108, 101, 106),
    b(106, 110, 105, 109),
    b(109, 110, 106, 108),
    b(108, 109, 101, 104, 200),
    b(104, 105, 95, 96),
  ]
  assert.deepEqual(series('targets', rows, 2)[8], [NaN, 97])
  assert.deepEqual(values('run', rows, 2).slice(8), [0, 0, 0, 0, -1])
  assert.deepEqual(values('bos', rows, 2).slice(8), [0, 1, 0, 0, 0])
  assert.deepEqual(values('choch', rows, 2).slice(8), [0, 0, 0, 0, -1])
  assert.deepEqual(values('protected', rows, 2).slice(8), [NaN, 97, 97, 97, NaN])
  assert.deepEqual(values('retest', rows, 2).slice(8), [0, 0, 0, 0, 0])
  assert.deepEqual(values('trap', rows, 2).slice(8), [0, 0, 0, -1, 0])
  assert.deepEqual(values('acceptance', rows, 2).slice(8), [NaN, 100, 100, 50, 100])
  assert.deepEqual(values('bos', rows.map(flip), 2).slice(8), [0, -1, 0, 0, 0])
  assert.deepEqual(values('choch', rows.map(flip), 2).slice(8), [0, 0, 0, 0, 1])
})

test('OTE extends with price but freezes when the prior 62% retracement trades', () => {
  const rows = [
    ...turns,
    b(102, 107, 101, 107),
    b(107, 117, 105, 115),
    b(115, 119, 104, 114),
    b(114, 122, 110, 120),
  ]
  const levels = series('ote', rows, 2)
  assert.deepEqual(levels[7], blank)
  assert.deepEqual(levels[8], [100.8, 99.95, 99.1])
  assert.deepEqual(levels[9], [104.6, 102.9, 101.2])
  assert.deepEqual(levels[10], levels[9])
  assert.deepEqual(levels[11], levels[9])
})

test('equal highs need a second confirmed turn and retire on the first penetration', () => {
  const rows = [...warm(14), ...[104, 100, 100, 104, 100, 100].map(bar), b(100, 106, 99, 100)]
  const pools = series('pools', rows, 2)
  assert.deepEqual(pools[18], [NaN, NaN])
  assert.deepEqual(pools[19], [105, NaN])
  assert.deepEqual(pools[20], [NaN, NaN])
  assert.deepEqual(series('pools', rows.map(flip), 2)[19], [NaN, 95])
})

test('displacement excludes its own true range, rejects long wicks and measures retention on schedule', () => {
  const rows = [...warm(14), b(100, 104, 99, 104), bar(103), bar(101)]
  assert.deepEqual(values('displacement', rows).slice(13), [NaN, 2, 0, 0])
  assert.deepEqual(values('retention', rows, 2).slice(14), [NaN, NaN, 25])
  assert.deepEqual(last('displacement', [...warm(14), b(100, 108, 99, 104)]), [0])
  assert.deepEqual(last('displacement', rows.slice(0, 15).map(flip)), [-2])
})

const impulse = [
  ...warm(14),
  b(100, 105, 99, 104),
  b(104, 104, 100, 101),
  b(101, 103, 100, 102),
  b(102, 103, 96, 100),
  b(100, 108, 99, 107),
]
test('MSS needs a preceding raid and displacement through a confirmed swing', () => {
  assert.deepEqual(values('mss', impulse, 2).slice(-2), [0, 1])
  assert.deepEqual(last('mss', impulse.map(flip), 2), [-1])
  const noRaid = impulse.with(-2, b(102, 103, 99, 100))
  assert.deepEqual(last('mss', noRaid, 2), [0])
  assert.deepEqual(last('bos', noRaid, 2), [1])
  const noDrive = impulse.with(-1, b(105, 108, 99, 107))
  assert.deepEqual(last('mss', noDrive, 2), [0])
  assert.deepEqual(last('order-block', noDrive, 2), blank)
  assert.deepEqual(last('power-three', impulse, 5), [1])
})

test('order block, first return, propulsion, wick mitigation, close inversion and unicorn intersection', () => {
  const rows = [
    ...impulse,
    b(107, 107.25, 99.5, 104),
    b(104, 112, 103, 111),
    b(111, 111, 95, 100),
    b(98, 101, 94, 95),
    b(95, 105, 94, 104),
  ]
  const ob = series('order-block', rows, 2)
  assert.deepEqual(ob[17], blank)
  assert.deepEqual(ob[18], [103, 99.5, 96])
  assert.deepEqual(ob[21], ob[18])
  assert.deepEqual(ob[22], blank)
  // A larger body can confirm a new bearish block while the old one flips.
  const reversal = rows.with(22, b(100, 101, 94, 95))
  assert.deepEqual(series('order-block', reversal, 2)[22], [112, 107.5, 103])
  assert.deepEqual(series('breaker', reversal, 2)[22], ob[18])
  assert.deepEqual(values('mitigation-depth', rows, 2).slice(18), [0, 50, 50, 100, NaN, NaN])
  assert.deepEqual(values('block-reaction', rows, 2).slice(18), [NaN, 100, 100, 100, 100, 100])
  assert.deepEqual(series('propulsion', rows, 2)[20], [107.25, 103.375, 99.5])
  assert.deepEqual(series('breaker', rows, 2).slice(-3), [blank, ob[18], blank])
  assert.deepEqual(series('unicorn', rows, 2).slice(-3), [blank, [103, 102, 101], blank])
  assert.deepEqual(series('breaker', rows.map(flip), 2)[22], [104, 100.5, 97])
})

test('failure swing, wick rejection and base require their distinct confirmations', () => {
  const failure = [100, 102, 105, 102, 99, 95, 98, 101, 103, 101, 99, 92].map(bar)
  assert.deepEqual(series('mitigation-block', failure, 2).slice(-2), [blank, [96, 95, 94]])
  const tail = [...warm(10), b(100, 101, 94, 99), b(99, 103, 98, 102)]
  assert.deepEqual(series('rejection-block', tail).slice(-2), [blank, [99, 96.5, 94]])
  const narrow = [
    ...warm(14),
    b(100, 100.5, 99.5, 100),
    b(100, 100.75, 99.75, 100),
    b(100, 105, 99, 105),
  ]
  assert.deepEqual(last('base', narrow), [100.75, 100.125, 99.5])
})

const gap = [b(100, 102, 99, 101), b(101, 108, 101, 107), b(107, 110, 106, 109)]
test('midpoint rejection fires once, wick fill removes inventory, only a later close can invert', () => {
  const rows = [
    ...gap,
    b(109, 109.5, 104, 107),
    b(107, 108, 103, 107),
    b(107, 108, 101, 106),
    b(106, 107, 99, 101),
    b(101, 107, 100, 107),
  ]
  assert.deepEqual(series('gap-inventory', rows).slice(2, 6), [
    [4, 0],
    [2, 0],
    [1, 0],
    [0, 0],
  ])
  assert.deepEqual(values('ce', rows).slice(2, 6), [0, 1, 0, 0])
  assert.deepEqual(values('fill-time', rows).slice(4, 6), [NaN, 3])
  assert.deepEqual(series('ifvg', rows).slice(5), [blank, [106, 104, 102], blank])
  assert.deepEqual(series('ifvg', rows, 3)[6], blank)
  assert.deepEqual(series('ifvg', rows.map(flip))[6], [98, 96, 94])
})

test('BPR is the intersection, body separation needs overlapping wicks, void needs two gaps', () => {
  const pair = [...gap, b(109, 109, 100, 101), b(101, 104, 100, 103)]
  assert.deepEqual(series('bpr', pair).slice(-2), [blank, [106, 105, 104]])
  assert.deepEqual(last('bpr', [...pair, b(103, 107, 102, 107)]), blank)
  const vi = [b(100, 104, 99, 101), b(103, 106, 102, 105), b(105, 105, 101, 102)]
  assert.deepEqual(series('volume-imbalance', vi), [blank, [103, 102, 101], blank])
  assert.deepEqual(last('volume-imbalance', vi.slice(0, 2).with(0, bar(100))), blank)
  const fast = [
    b(100, 101, 99, 100),
    b(101, 103, 100, 103),
    b(104, 106, 104, 106),
    b(107, 109, 107, 108),
  ]
  assert.deepEqual(series('void', fast).slice(-2), [blank, [107, 104, 101]])
})

test('automatic rally range starts only once the reaction is confirmed, secondary tests need lower effort', () => {
  const rows = [
    ...warm(5),
    b(100, 101, 94, 97, 200),
    b(97, 100, 96, 99),
    b(99, 105, 98, 104),
    b(104, 104, 99, 100),
    b(100, 102, 98, 99),
    b(99, 99, 96, 98.5, 50),
    b(99, 99, 96, 98.5, 50),
    bar(106),
  ]
  const range = series('automatic', rows, 5)
  assert.deepEqual(range[8], blank)
  assert.deepEqual(range[9], [105, 99.5, 94])
  assert.deepEqual(range[12], blank)
  assert.deepEqual(values('secondary', rows, 5).slice(9), [0, 1, 0, 0])
  assert.deepEqual(values('secondary', rows.map(flip), 5).slice(9), [0, -1, 0, 0])
  assert.deepEqual(
    values('secondary', rows.with(10, { ...rows[10], volume: 250 }), 5).slice(9),
    [0, 0, 1, 0],
  )
})

test('Wyckoff range break and retest, spring and one-bar delayed reversal', () => {
  const sos = [...warm(5), b(100, 104, 99, 103, 150), b(103, 103, 101, 102, 70), bar(102)]
  assert.deepEqual(values('strength', sos, 5).slice(-3), [1, 0, 0])
  assert.deepEqual(values('last-point', sos, 5).slice(-3), [0, 1, 0])
  assert.deepEqual(values('last-point', sos.map(flip), 5).slice(-3), [0, -1, 0])
  const probe = [...warm(5), b(100, 101, 96, 100, 150), b(100, 101, 98, 100, 80)]
  assert.deepEqual(values('spring', probe, 5).slice(-2), [0, 1])
  assert.deepEqual(last('spring', probe.with(-1, { ...probe.at(-1), volume: 155 }), 5), [0])
  const delayed = [bar(98), ...warm(3), bar(96), bar(99)]
  assert.deepEqual(values('turtle-plus-one', delayed, 4).slice(-2), [NaN, 1])
  assert.deepEqual(last('turtle-plus-one', delayed.with(2, bar(98)), 4), [0])
})

test('wave volume excludes the confirming bars, shrinking advances precede overbalance', () => {
  const rows = [
    100, 102, 104, 101, 98, 96, 99, 104, 108, 105, 102, 99, 103, 107, 110, 109, 108, 105, 100, 96,
    97, 99,
  ].map((p, i) => ({ ...bar(p), volume: i < 12 ? 100 : i < 15 ? 50 : 1000 }))
  assert.deepEqual(values('thrust', rows, 2).slice(15, 18), [NaN, -50, 0])
  assert.deepEqual(values('wave-divergence', rows, 2).slice(15, 18), [0, -50, 0])
  const [up, down] = series('wave-cost', rows, 2)[16]
  near(up, 150 / 13)
  near(down, 300 / 11)
  assert.deepEqual(last('behavior', rows, 2), [-1])
  assert.deepEqual(last('behavior', rows.map(flip), 2), [1])
  assert.deepEqual(series('dow', rows, 2)[16], [1, 1])
  near(values('retracement', rows, 2)[16], (100 * 13) / 11)
})

test('close-only count uses a single box size over the entire prior range', () => {
  const rows = [100, 102, 104, 102, 100, 102, 104, 102, 100, 102, 104, 102, 105].map((p) =>
    b(p, p, p, p),
  )
  // Prior TR total 22 over 12 bars, five columns with 3-box reversals.
  near(last('cause', rows, 12)[0], 100 + (5 * 3 * 11) / 12)
  near(last('cause', rows.map(flip), 12)[0], 100 - (5 * 3 * 11) / 12)
})

test('CRT uses the one candle range while projections use the opposite three-bar extreme', () => {
  const rows = [...warm(5), b(100, 104, 98, 100), b(100, 102, 96, 100)]
  assert.deepEqual(last('crt', rows, 5), [101, 104, 96])
  assert.deepEqual(last('manipulation', rows, 5), [112, 120, 124])
  assert.deepEqual(last('crt', [...rows, b(100, 104, 98, 104)], 5), blank)
})

test('inner trend reversal can coexist with unbroken external bias', () => {
  const rows = [
    100, 102, 104, 106, 108, 109, 110, 108, 106, 104, 102, 100, 98, 100, 103, 105, 108, 112, 110,
    108, 106, 108, 110, 103,
  ].map(bar)
  const score = values('alignment', rows, 2)
  assert.ok(Number.isNaN(score[16]))
  assert.equal(score[17], 3)
  assert.equal(score[23], 1)
  assert.deepEqual(last('alignment', rows.map(flip), 2), [-1])
})

test('inducement needs a reclaimed inner low above protection, then a later close through the raid high', () => {
  const rows = [
    ...[100, 101, 103, 105, 103, 101, 99, 97, 99, 101, 103, 107, 105, 103, 102, 104, 105].map(bar),
    b(105, 106, 100, 103),
    bar(107),
  ]
  assert.deepEqual(values('inducement', rows, 3).slice(-2), [0, 1])
  assert.deepEqual(last('inducement', rows.with(-2, b(105, 106, 96, 103)), 3), [0])
  assert.deepEqual(last('inducement', rows.map(flip), 3), [-1])
})

test('liquidity counts, ATR path overlap and range-edge volume have different units', () => {
  const rows = [...warm(14), ...[102, 100, 98, 100, 100].map(bar)]
  assert.deepEqual(last('density', rows, 2), [1, 1])
  assert.deepEqual(last('resistance', warm(15), 3), [1.5, 1.5])
  const tests = [
    b(95, 99, 90, 96, 200),
    b(105, 110, 102, 103, 100),
    bar(100),
    b(100, 109, 91, 99, 50),
    b(100, 101, 99, 100, 50),
  ]
  assert.deepEqual(last('range-effort', tests, 5), [40, 20])
})

test('creek needs a high-volume crossing, hinge needs two quieter contracting legs', () => {
  const rows = [
    ...warm(20),
    ...[110, 106, 102, 104, 106, 104, 102].map(bar),
    b(103, 106, 102, 105, 200),
  ]
  assert.deepEqual(last('creek', rows, 2), [1])
  assert.deepEqual(last('creek', rows.map(flip), 2), [-1])
  assert.deepEqual(last('creek', rows.with(-1, bar(105)), 2), [0])
  const box = [100, 103, 110, 104, 100, 90, 94, 99, 108, 102, 99, 94, 96, 98, 104, 102, 100].map(
    (x, i) => ({ ...bar(x), volume: i > 8 ? 50 : 100 }),
  )
  assert.deepEqual(last('hinge', box, 2), [105, 93])
  assert.deepEqual(last('hinge', [...box, bar(105)], 2), [NaN, NaN])
  assert.deepEqual(
    last(
      'hinge',
      box.map((r) => ({ ...r, volume: 100 })),
      2,
    ),
    [NaN, NaN],
  )
})

test('internal gap reclaim points to an external swing only until target touch', () => {
  const rows = [...turns, b(102, 104, 100, 103), b(103, 106, 100, 105)]
  assert.deepEqual(series('internal-external', rows, 2).slice(-3), [
    [NaN, NaN],
    [106, 99],
    [NaN, NaN],
  ])
  assert.deepEqual(series('internal-external', rows.map(flip), 2)[8], [94, 101])
})

test('flat, zero-volume history produces no price zones, false events or infinite ratios', () => {
  const rows = Array.from({ length: 270 }, (_, i) => ({
    ...b(100, 100, 100, 100, 0),
    time: 60 * i,
  }))
  for (const study of studies) {
    for (const n of [study.min ?? 2, study.max ?? 250]) {
      const read = runner(study, n)
      for (const row of rows) {
        const x = read(row)
        assert.ok(
          x.every((v) => Number.isNaN(v) || (!study.overlay && v === 0)),
          study.id,
        )
      }
    }
  }
})

test('all studies advance only on commit, even after tape wrap and extreme previews', () => {
  let seed = 12345,
    p = 20000
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const rows = Array.from({ length: 1600 }, (_, i) => {
    const open = p + (rand() - 0.5) * 1.5
    p = open + Math.round((rand() - 0.5) * 20) / 4
    return Object.freeze({
      ...b(
        open,
        Math.max(open, p) + rand(),
        Math.min(open, p) - rand(),
        p,
        Math.floor(10 + rand() * 200),
      ),
      time: i * 60,
    })
  })
  assert.equal(studies.length, byId.size)
  for (const study of studies) {
    const read = runner(study),
      baseline = runner(study)
    let active = false
    for (const row of rows) {
      const expected = baseline(row)
      if (row.time % 660 === 0) {
        read(
          { ...row, low: row.low - 100, high: row.high + 100, close: row.low - 50, volume: 10000 },
          false,
        )
        assert.deepEqual(read(row, false), expected, study.id)
      }
      const result = read(row)
      assert.deepEqual(result, expected, study.id)
      if (result.some((v) => Number.isFinite(v) && v !== 0)) active = true
    }
    assert.ok(active, study.id + ' never produced an active result')
  }
})

test('retest waits for a new close through the defended bar and cannot fire twice', () => {
  const rows = [
    ...turns,
    b(102, 110, 101, 109),
    b(109, 110, 106, 108),
    bar(110),
    bar(111),
    bar(112),
  ]
  assert.deepEqual(values('retest', rows, 2).slice(8), [0, 0, 0, 1, 0])
  assert.deepEqual(values('retest', rows.map(flip), 2).slice(8), [0, 0, 0, -1, 0])
})

test('liquidity reward uses intact outer targets and an actual protected price', () => {
  const rows = [100, 110, 115, 110, 100, 95, 100, 105, 107, 105, 100, 104, 109].map(bar)
  // 109 close, 116 resting high, 99 protected low.
  near(last('liquidity-risk', rows, 2)[0], 7 / 10)
  near(last('liquidity-risk', rows.map(flip), 2)[0], -7 / 10)
  assert.deepEqual(last('liquidity-risk', [...rows, bar(116)], 2), [NaN])
})

test('an intervening unconfirmed plateau cannot resurrect a pierced equal-high pool', () => {
  const rows = [...warm(14), ...[104, 100, 100, 108, 108, 100, 100, 104, 100, 100].map(bar)]
  assert.deepEqual(last('pools', rows, 2), [NaN, NaN])
})
