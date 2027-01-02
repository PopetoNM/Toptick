import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../src/studies/catalog.js'
import { normalize, matchStudy } from '../src/studies/search.js'
import { runner } from '../src/studies/stream.js'

const ids = {
  sessions: 'opening-gaps judas silver-bullet venom cbdr macros',
  liquidity: 'sfp quasimodo reclaimed-ob breakaway-fvg',
  bars: 'strat-212 mother-bar',
  averages: 'volume-hull hann',
  trend: 'ssl alpha-trend pivot-supertrend chop-zone',
  channels: 'fib-bands auto-envelope',
  participation: 'swing-vwap volume-stoch',
  paired: 'mansfield',
  momentum: 'andean rsioma woodies bxtrender ao-twins macd-divergence anti',
}
const studies = new Map()
for (const [family, list] of Object.entries(ids))
  for (const id of list.split(' ')) {
    const { study } = catalog['lib-' + family + '-' + id]
    studies.set(id, study)
  }

const b = (open, high, low, close = open, volume = 1) => ({ open, high, low, close, volume })
const bar = (x) => b(x, x + 1, x - 1)
const flat = (x) => b(x, x, x)
const flip = (row) => b(200 - row.open, 200 - row.low, 200 - row.high, 200 - row.close, row.volume)
const plot = (id, rows, n) => {
  const read = runner(studies.get(id), n)
  return rows.map((row, i) => read({ ...row, time: i * 60 }))
}
const last = (...args) => plot(...args).at(-1)
const blank = (line) => assert.ok(line.every(Number.isNaN), line.join(' '))
function near(values, expected) {
  assert.equal(values.length, expected.length)
  values.forEach((value, i) =>
    assert.ok(
      Number.isNaN(expected[i]) ? Number.isNaN(value) : Math.abs(value - expected[i]) < 1e-8,
      values + ' != ' + expected,
    ),
  )
}

test('30 distinct studies appear under their existing families and match aliases in search', () => {
  assert.equal(studies.size, 30)
  const aliases = {
    'opening-gaps': 'ICT NDOG NWOG',
    'silver-bullet': 'ICT FVG New York',
    judas: 'London Asian sweep',
    cbdr: 'CBDR',
    quasimodo: 'QML',
    sfp: 'SFP',
    'swing-vwap': 'AVWAP',
    'pivot-supertrend': 'PPST',
    'volume-hull': 'VWHMA',
    'fib-bands': 'FBB',
    bxtrender: 'B X Trender',
    woodies: 'TCCI',
    rsioma: 'RSIOMA',
  }
  for (const [id, study] of studies) {
    const row = { ...study, terms: study.help, categories: [] }
    assert.ok(study.alias, id)
    assert.ok(matchStudy(normalize(aliases[id] || study.alias))(row) > 0, id)
    if (study.lines) assert.ok(study.lines.length <= 5 && !study.histogram, id)
  }
})

test('all outputs survive changing previews, rolling buffers and rewinds on dense bars', () => {
  const start = Date.UTC(2025, 2, 2, 18) / 1000
  const rows = Array.from({ length: 1390 }, (_, i) => {
    const x = 100 + Math.cos(i / 25) * 10 + Math.sin(i / 2) * 3
    return { ...b(x, x + 2, x - 2, x + Math.sin(i), i % 13), time: start + i * 60 }
  })
  for (const [id, study] of studies) {
    const clean = runner(study),
      live = runner(study)
    let snapshot
    for (const [i, row] of rows.entries()) {
      const peer = { ...row, close: row.close * 0.4 + i / 100 }
      const expected = clean(row, true, peer)
      if (i % 11 === 0 || i >= 1375) {
        live({ ...row, low: 1, high: 999, close: 777, volume: 0 }, false)
        live({ ...row, open: 4, high: 888, low: 4, close: 5 }, false, peer)
        assert.deepEqual(live(row, false, peer), expected, id)
      }
      assert.deepEqual(live(row, true, peer), expected, id)
      if (i === 1080) snapshot = expected
    }
    const rewound = runner(study)
    let result
    for (let i = 0; i <= 1080; i++) {
      const row = rows[i]
      result = rewound(row, i < 1080, { ...row, close: row.close * 0.4 + i / 100 })
    }
    assert.deepEqual(result, snapshot, id)
  }
})

test('SFP waits for a later reaction close, cancels past the raid and fires once', () => {
  const rows = [100, 102, 105, 103, 101].map(bar)
  rows.push(b(101, 108, 100, 103), bar(100), bar(99), bar(98))
  assert.deepEqual(plot('sfp', rows, 2).slice(-3), [[0], [-1], [0]])
  assert.deepEqual(plot('sfp', rows.map(flip), 2).slice(-3), [[0], [1], [0]])
  assert.deepEqual(last('sfp', rows.with(6, bar(109)).slice(0, 8), 2), [0])
  assert.deepEqual(last('sfp', [...rows.slice(0, 6), ...Array(20).fill(bar(103)), bar(99)], 2), [0])
})

test('Quasimodo confirms through the neckline and invalidates past the head', () => {
  const rows = [100, 103, 105, 103, 100, 97, 100, 105, 109, 104, 101, 95, 94, 111].map(bar)
  const result = plot('quasimodo', rows, 2)
  blank(result[10])
  blank(last('quasimodo', rows.slice(0, 12).with(11, bar(96)), 2))
  assert.deepEqual(result[11], [106, 110, 96])
  assert.deepEqual(result[12], result[11])
  blank(result[13])
  assert.deepEqual(plot('quasimodo', rows.map(flip), 2)[11], [94, 90, 104])
})

test('reclaim requires an original displacement break, a failure and a second crossing', () => {
  const rows = [
    ...Array(14).fill(bar(100)),
    b(100, 105, 99, 104),
    bar(102),
    bar(101),
    b(102, 103, 96, 100),
    b(100, 108, 99, 107),
    b(98, 101, 94, 95),
    bar(103),
    bar(104),
    bar(95),
  ]
  const lines = plot('reclaimed-ob', rows, 2)
  blank(lines[18])
  blank(lines[19])
  blank(lines[20])
  assert.deepEqual(lines[21], [103, 99.5, 96])
  blank(lines[22])
  assert.deepEqual(plot('reclaimed-ob', rows.map(flip), 2)[21], [104, 100.5, 97])
})

test('breakaway gap needs a body crossing and clears on first wick touch', () => {
  const rows = [bar(102), bar(100), b(100, 109, 99, 108), bar(107), bar(108), bar(107)]
  const lines = plot('breakaway-fvg', rows, 2)
  assert.deepEqual(lines[3], [106, 103.5, 101])
  assert.deepEqual(lines[4], lines[3])
  blank(lines[5])
  blank(last('breakaway-fvg', rows.slice(0, 4).with(2, b(104, 109, 100, 108)), 2))
  assert.deepEqual(last('breakaway-fvg', rows.slice(0, 4).map(flip), 2), [99, 96.5, 94])
})

test('The Strat distinguishes continuation from reversal and excludes outside bars', () => {
  const rows = [bar(100), b(100, 104, 100), b(102, 103, 101)]
  assert.deepEqual(last('strat-212', [...rows, bar(103)]), [1])
  assert.deepEqual(last('strat-212', [...rows, bar(101)]), [-2])
  assert.deepEqual(last('strat-212', [...rows, b(102, 104, 100)]), [0])
  assert.deepEqual(last('strat-212', [...rows, bar(101)].map(flip)), [2])
})

test('mother bar counts nested and overlapping children against a fixed box', () => {
  const rows = [b(100, 105, 95), bar(101), bar(97), bar(104), bar(105)]
  const lines = plot('mother-bar', rows)
  blank(lines[2])
  assert.deepEqual(lines[3], [105, 95, 115, 85])
  blank(lines[4])
})

test('swing VWAP seeds from the pivot, includes its shoulder, and has independent anchors', () => {
  const rows = [100, 102, 105, 103, 101, 98, 100, 102].map(bar)
  rows[2].volume = 2
  rows[4].volume = 0
  const lines = plot('swing-vwap', rows, 2)
  blank(lines[3])
  near(lines[4], [313 / 3, NaN])
  near(lines[7], [613 / 6, 100])
  blank(
    last(
      'swing-vwap',
      rows.map((r) => ({ ...r, volume: 0 })),
      2,
    ),
  )
})

test('SSL waits for an outside close and keeps direction inside its channel', () => {
  assert.deepEqual(plot('ssl', [10, 10, 14, 14, 10].map(bar), 2), [
    [NaN, NaN],
    [NaN, NaN],
    [13, 11],
    [15, 13],
    [11, 13],
  ])
})

test('AlphaTrend uses mean true range, ratchets, and lags by two revealed bars', () => {
  const rows = [10, 11, 12, 13, 14, 8, 7].map(bar)
  assert.deepEqual(plot('alpha-trend', rows, 2).slice(2), [
    [9, NaN],
    [10, NaN],
    [11, 9],
    [11, 10],
    [11, 11],
  ])
  blank(
    last(
      'alpha-trend',
      rows.map((r) => ({ ...r, volume: 0 })),
      2,
    ),
  )
})

test('AlphaTrend clears both lines when the last directional volume rolls out', () => {
  blank(last('alpha-trend', [10, 11, 12, 12, 12].map(bar), 2))
})

test('pivot Supertrend averages confirmed pivots and switches on a close through the old stop', () => {
  const rows = [100, 101, 102, 101, 100, 99, 100, 101, 102, 103, 90].map(bar)
  const lines = plot('pivot-supertrend', rows)
  blank(lines[8])
  const center = 103 + (98 - 103) / 3
  near(lines[9], [center, center - 6, NaN])
  near(lines[10], [center, NaN, center + 6])
})

test('Fibonacci bands separate volume weighting from price dispersion and omit empty windows', () => {
  const rows = [bar(10), { ...bar(12), volume: 3 }]
  near(last('fib-bands', rows, 2), [11.5, 13.354, 9.646, 14.5, 8.5])
  blank(
    last(
      'fib-bands',
      rows.map((r) => ({ ...r, volume: 0 })),
      2,
    ),
  )
})

test('AutoEnvelope uses concurrent EMA residuals for both high and low', () => {
  const r = 2 * Math.sqrt(1.5)
  near(last('auto-envelope', [10, 13].map(bar), 2), [12, 12 + r, 12 - r])
})

test('volume Hull applies weighted means before its final WMA and Hann uses symmetric weights', () => {
  const rows = [1, 2, 3, 4, 5].map(bar)
  rows[4].volume = 3
  const x1 = 2 * 3.5 - 2.5
  const x2 = 2 * 4.75 - 24 / 6
  blank(last('volume-hull', rows.slice(0, 4), 4))
  near(last('volume-hull', rows, 4), [(x1 + 2 * x2) / 3])
  blank(
    last(
      'volume-hull',
      rows.map((r) => ({ ...r, volume: 0 })),
      4,
    ),
  )
  near(last('hann', [3, 10, 1].map(bar), 3), [6])
})

test('Andean envelopes separate both directions and smooth their maximum', () => {
  near(last('andean', [10, 12].map(flat), 3), [1, 0, 0.2])
  near(last('andean', [12, 10].map(flat), 3), [0, 1, 0.2])
  near(last('andean', [flat(10), b(10, 12, 10, 12)], 3), [0, 0, 0])
})

test('RSIOMA uses changes of the EMA and Wilder seeding, including flat markets', () => {
  const rows = [10, 13, 9].map(bar)
  // EMA(2) is 10, 12, 10. Its first RSI is 50 even though price ends below 10.
  blank(last('rsioma', rows.slice(0, 2), 2))
  near(last('rsioma', rows, 2), [50, 50])
  near(last('rsioma', [11, 11, 11].map(bar), 2), [50, 50])
})

test('Woodies CCI trend needs six same-side readings and resets immediately', () => {
  const rows = Array.from({ length: 12 }, (_, i) => bar(100 + i))
  const lines = plot('woodies', rows, 7)
  assert.equal(lines.at(-2)[2], 0)
  near(lines.at(-1), [3 / ((0.015 * 12) / 7), 2.5 / (0.015 * 1.5), 100])
  assert.equal(last('woodies', [...rows, bar(75)], 7)[2], 0)
  assert.equal(last('woodies', rows.map(flip), 7)[2], -100)
})

test('unchanged decimal FX quotes do not create a CCI trend', () => {
  for (const price of [1.02, 1.1345, 1.19999]) {
    assert.deepEqual(last('woodies', Array(30).fill(flat(price))), [0, 0, 0])
  }
})

test('B-Xtrender centers both momentum horizons with independent warmups', () => {
  const rows = Array.from({ length: 16 }, (_, i) => bar(100 + i))
  const lines = plot('bxtrender', rows)
  blank(lines[4])
  assert.deepEqual(lines[5], [50, NaN])
  assert.deepEqual(lines.at(-1), [50, 50])
  assert.deepEqual(last('bxtrender', rows.map(flip)), [-50, -50])
  assert.deepEqual(last('bxtrender', Array(16).fill(bar(100))), [0, 0])
})

test('AO Twin Peaks waits for the turning bar and invalidates on a zero crossing', () => {
  const rows = [...Array(34).fill(100), 105, 105, 98, 101, 98].map(bar)
  // Last five AO readings are proportional to 5, 10, 8, 9, 7.
  assert.deepEqual(plot('ao-twins', rows).slice(-3), [[0], [0], [-1]])
  assert.deepEqual(last('ao-twins', rows.map(flip)), [1])
  assert.deepEqual(last('ao-twins', rows.with(-3, bar(90)).with(-2, bar(109))), [0])
})

test('MACD divergence uses completed lobes and excludes the crossing bar high', () => {
  const rows = [100, 120, ...Array(5).fill(100), 121, ...Array(10).fill(100)].map(bar)
  const lines = plot('macd-divergence', rows)
  assert.deepEqual(
    lines.flatMap(([x], i) => (x ? [[i, x]] : [])),
    [[10, -1]],
  )
  assert.deepEqual(plot('macd-divergence', rows.map(flip))[10], [1])
  const noHigh = rows.with(7, b(121, 121, 120)).with(10, b(100, 999, 99))
  assert.deepEqual(plot('macd-divergence', noHigh)[10], [0])
})

test('Raschke Anti detects a pullback turning with the slow stochastic', () => {
  const rows = [...Array(9).fill(10), 90, 90, 90, 12, 12, 12, 60].map((x) => b(x, 100, 0))
  assert.deepEqual(plot('anti', rows, 2).slice(-2), [[0], [1]])
  assert.deepEqual(last('anti', rows.map(flip), 2), [-1])
  assert.deepEqual(last('anti', rows.with(-1, b(12, 100, 0)), 2), [0])
})

test('Chop Zone measures the normalized EMA angle in degrees', () => {
  const angle = (Math.atan((25 * 9 * ((2 * 2) / 35)) / (4 * 12)) * 180) / Math.PI
  near(last('chop-zone', [bar(10), bar(12)], 2), [angle])
  assert.deepEqual(last('chop-zone', [flat(10), flat(10)], 2), [0])
})

test('volume stochastic weights each K before smoothing and restarts after empty windows', () => {
  const rows = [50, 0, 100, 25, 50, 75].map((x, i) => b(x, 100, 0, x, i === 2 ? 2 : 1))
  const lines = plot('volume-stoch', rows, 2)
  near(lines[3], [225 / 4, NaN])
  near(lines[5], [50, (225 / 4 + 275 / 4 + 50) / 3])
  blank(
    last(
      'volume-stoch',
      rows.map((row) => ({ ...row, volume: 0 })),
      2,
    ),
  )
  assert.deepEqual(last('volume-stoch', Array(6).fill(flat(10)), 2), [50, 50])
})

test('Mansfield relative strength requires exact peer times and recovers after a complete window', () => {
  const step = runner(studies.get('mansfield'), 2)
  const read = (time, price, peerTime = time) =>
    step({ ...bar(price), time }, true, { ...bar(10), time: peerTime })
  blank(read(1, 20))
  near(read(2, 30), [20])
  blank(read(3, 10, 4))
  blank(read(4, 30))
  near(read(5, 20), [-20])
})
