import test from 'node:test'
import assert from 'node:assert/strict'
import candles from '../src/studies/candles.js'
import { runner } from '../src/studies/stream.js'

const studies = new Map(candles.map((study) => [study.id, study]))
// Fixtures are chronological [open, close, low?, high?]. Omitted wicks are zero.
function bar([open, close, low = Math.min(open, close), high = Math.max(open, close)], i) {
  assert.ok(low <= Math.min(open, close) && high >= Math.max(open, close))
  return { open, close, low, high, time: 1700000000 + 60 * i, volume: 100 }
}
function mirror(row) {
  const { open, close, low, high } = bar(row, 0)
  return [200 - open, 200 - close, 200 - high, 200 - low]
}
function history(trend, rows) {
  const prefix = [3, 2, 1, 0].map((i) => {
    const close = 100 - 5 * i * trend
    return [close - 2 * trend, close, close - 5, close + 5]
  })
  return [...prefix, ...rows].map(bar)
}

const fixtures = []
function pair(id, rows, trend = -1) {
  fixtures.push([id, 1, trend, rows], [id, -1, -trend, rows.map(mirror)])
}
function bull(id, rows) {
  fixtures.push([id, 1, -1, rows])
}
function bear(id, rows) {
  fixtures.push([id, -1, 1, rows])
}

pair('doji', [[99, 99.5, 96, 103]])
pair('dragonfly-gravestone', [[99, 99, 90, 99]])
bull('takuri', [[100, 100, 80, 100]])
pair('long-legged-doji', [[99, 99, 88, 104]])
pair('rickshaw-man', [[99, 99, 93, 105]])
pair('four-price-doji', [
  [96, 102],
  [105, 105],
])
pair('spinning-top', [[97, 99, 94, 102]])
pair('high-wave', [[97, 99, 89, 107]])
pair('short-line', [[97, 100, 96, 101]])
pair('long-line', [[90, 102, 88, 104]])
pair('marubozu', [[90, 101]])
pair('closing-marubozu', [[92, 101, 90]])
pair('belt-hold', [[90, 100, 90, 102]])
bull('hammer-hanging-man', [[97, 99, 91, 99]])
bear('hammer-hanging-man', [[104, 102, 96, 104]])
bull('inverted-hammer', [[91, 93, 91, 99]])
bear('inverted-hammer', [[97, 95, 95, 103]])

pair('engulfing', [
  [100, 94, 92, 102],
  [93, 101],
])
pair('last-engulfing', [
  [95, 98],
  [99, 90],
])
pair('harami', [
  [101, 91],
  [94, 97],
])
pair('harami-cross', [
  [101, 91],
  [96, 96, 92, 99],
])
pair('homing-pigeon', [
  [101, 91],
  [96, 93],
])
pair('piercing', [
  [102, 92, 91],
  [90, 99],
])
pair('counterattack', [
  [102, 93, 92],
  [85, 93],
])
pair('matching-low', [
  [102, 92],
  [98, 92.5],
])
pair('tweezers', [
  [99, 94, 91],
  [93, 98, 91],
])
pair(
  'separating-lines',
  [
    [100, 96],
    [100, 109],
  ],
  1,
)
pair('kicking', [
  [100, 90],
  [103, 113],
])
pair('doji-star', [
  [101, 91],
  [89, 89, 88, 92],
])
pair('stomach', [
  [101, 91],
  [98, 104],
])
pair('one-soldier', [
  [101, 91, 90, 102],
  [94, 104],
])
fixtures.push(
  [
    'on-neck',
    -1,
    -1,
    [
      [102, 92, 90],
      [88, 90],
    ],
  ],
  [
    'in-neck',
    -1,
    -1,
    [
      [102, 92, 90],
      [88, 93],
    ],
  ],
  [
    'thrusting',
    -1,
    -1,
    [
      [102, 92, 90],
      [88, 96],
    ],
  ],
)

pair('morning-evening-star', [
  [102, 92],
  [88, 90],
  [91, 99],
])
pair('morning-evening-doji-star', [
  [102, 92],
  [89, 89, 87, 93],
  [91, 99],
])
pair('abandoned-baby', [
  [102, 92, 91],
  [87, 87, 86, 88],
  [90, 100, 89],
])
pair('tristar', [
  [97, 97, 96, 99],
  [94, 94, 93, 96],
  [96, 96, 94, 98],
])
pair(
  'doji-sandwich',
  [
    [100, 110],
    [110, 110, 108, 112],
    [110, 119],
  ],
  1,
)
pair('three-inside', [
  [101, 91],
  [94, 97],
  [98, 104],
])
pair('three-outside', [
  [100, 94],
  [93, 101],
  [101, 104],
])
pair('soldiers-crows', [
  [91, 100],
  [96, 104],
  [102, 111],
])
bear('identical-three-crows', [
  [110, 101],
  [101, 93],
  [93, 84],
])
bear('advance-block', [
  [100, 111],
  [108, 115, 108, 117],
  [114, 117, 114, 122],
])
bear('stalled-pattern', [
  [100, 110],
  [108, 118],
  [117, 120],
])
bull('three-stars-south', [
  [101, 91, 85],
  [96, 89, 87],
  [94, 91],
])
bull('unique-three-river', [
  [101, 91, 89],
  [99, 95, 87],
  [90, 93],
])
bull('stick-sandwich', [
  [101, 91],
  [93, 103],
  [104, 91],
])
bear('two-crows', [
  [100, 110],
  [116, 113],
  [115, 106],
])
bear('upside-gap-two-crows', [
  [100, 110],
  [116, 114],
  [117, 112],
])
pair(
  'tasuki-gap',
  [
    [100, 109],
    [114, 120],
    [118, 112],
  ],
  1,
)
pair(
  'gap-three-methods',
  [
    [100, 109],
    [114, 120],
    [118, 106],
  ],
  1,
)
// Both gap directions keep the last two candles white.
fixtures.push(
  [
    'side-by-side-white',
    1,
    1,
    [
      [100, 109],
      [112, 118],
      [113, 119],
    ],
  ],
  [
    'side-by-side-white',
    -1,
    -1,
    [
      [100, 90],
      [81, 87],
      [82, 87],
    ],
  ],
)
pair('squeeze-alert', [
  [102, 91],
  [94, 100, 93, 101],
  [99, 96, 95, 100],
])

pair(
  'three-line-strike',
  [
    [99, 105],
    [104, 109],
    [108, 115],
    [116, 98],
  ],
  1,
)
bull('concealing-baby-swallow', [
  [100, 92],
  [92, 84],
  [82, 79, 79, 86],
  [87, 77],
])
pair('breakaway', [
  [100, 90],
  [85, 80],
  [80, 78],
  [78, 72],
  [72, 88],
])
pair('ladder', [
  [103, 98],
  [99, 95],
  [96, 91],
  [91, 89, 88, 95],
  [93, 97],
])
pair(
  'three-methods',
  [
    [100, 114],
    [112, 110],
    [110, 108],
    [109, 106],
    [108, 116],
  ],
  1,
)
pair(
  'mat-hold',
  [
    [100, 114],
    [119, 116],
    [116, 113],
    [113, 110],
    [111, 121],
  ],
  1,
)
pair('tower', [
  [100, 88],
  [89, 87],
  [87, 89],
  [90, 89],
  [89, 99],
])
pair(
  'gapping-play',
  [
    [100, 114],
    [114, 111],
    [111, 113],
    [112, 110],
    [116, 124],
  ],
  1,
)
pair('three-gaps', [
  [101, 98],
  [96, 94],
  [91, 89],
  [86, 85],
])
pair('new-price-lines', [
  [99, 94.5],
  [95, 94],
  [95, 93],
  [93, 90],
  [92, 89],
  [90, 86],
  [86, 84],
  [84, 82],
])
pair('fry-pan', [
  [100, 94],
  [94, 92],
  [92, 90],
  [90, 88],
  [89, 92],
  [91, 94],
  [96, 103],
])

pair('key-reversal', [
  [100, 95, 94],
  [93, 97, 92],
])
pair('hook-reversal', [
  [100, 90],
  [92, 98, 91, 99],
])
pair('outside-reversal', [
  [100, 92],
  [95, 101, 91, 103],
])
pair('railroad-tracks', [
  [100, 92],
  [92.5, 100],
])
pair('inside-break', [
  [101, 90],
  [92, 98],
  [98, 104],
])
pair('popgun', [
  [102, 91],
  [94, 97],
  [93, 99],
])
pair('three-bar-reversal', [
  [101, 95],
  [95, 92, 88],
  [92, 103, 91],
])
pair('three-bar-play', [
  [100, 114],
  [114, 111],
  [111, 117],
])
pair('pinocchio', [
  [101, 93],
  [97, 99, 87],
  [98, 101],
])
pair('fakey', [
  [101, 91],
  [94, 97],
  [95, 99, 89],
])
pair('double-pin', [
  [98, 100, 91],
  [99, 97, 91],
])
pair('strat-322', [
  [96, 100],
  [95, 101],
  [100, 92],
  [94, 103],
])
pair('sushi-roll', [
  [100, 98],
  [99, 101],
  [98, 97],
  [97, 99],
  [99, 98],
  [98, 95],
  [95, 96],
  [97, 96],
  [96, 99],
  [99, 103],
])
pair('hikkake', [
  [100, 90],
  [93, 97],
  [96, 92],
  [92, 98],
])
pair('modified-hikkake', [
  [102, 88],
  [97, 91, 90, 100],
  [93, 97],
  [96, 92],
  [92, 98],
])

test('every formation has a working example and a unique response across the fixture set', () => {
  assert.equal(studies.size, candles.length)
  assert.deepEqual(new Set(fixtures.map(([id]) => id)), new Set(studies.keys()))
  const signatures = new Map()
  for (const study of candles) {
    assert.equal(study.histogram, true)
    assert.equal(study.lines, undefined)
    assert.match(study.id, /^[a-z0-9-]+$/)
    const signature = fixtures
      .map(([, , trend, rows]) => {
        const run = runner(study)
        let last
        for (const b of history(trend, rows)) [last] = run(b)
        return Number.isNaN(last) ? 0 : last
      })
      .join(',')
    assert.ok(!signatures.has(signature), study.id + ' duplicates ' + signatures.get(signature))
    signatures.set(signature, study.id)
  }
})

test('signals occur on the completing candle and survive discarded previews', () => {
  for (const [id, expected, trend, rows] of fixtures) {
    const run = runner(studies.get(id))
    const series = history(trend, rows)
    const final = series.pop()
    for (const b of series) run(b)
    const stamp = id + ' ' + expected
    assert.deepEqual(run(final, false), [expected], stamp + ' preview')
    run({ ...final, open: 100, high: 100, low: 100, close: 100 }, false)
    assert.deepEqual(run(final, false), [expected], stamp + ' repeated preview')
    assert.deepEqual(run(final), [expected], stamp)
  }
})

test('flat histories never emit a signal, incomplete and missing prices are blank', () => {
  for (const study of candles) {
    const run = runner(study)
    const flat = bar([99, 99], 0)
    assert.deepEqual(run(flat), study.id === 'spinning-top' ? [0] : [NaN], study.id)
    for (let i = 1; i < 20; i++) {
      const [x] = run({ ...flat, time: flat.time + 60 * i })
      assert.ok(x === 0 || (i < 13 && Number.isNaN(x)), study.id)
    }
    assert.deepEqual(run({ ...flat, high: NaN }), [NaN], study.id)
  }
})

function read(id, rows, trend = -1) {
  const run = runner(studies.get(id))
  return history(trend, rows)
    .map((b) => run(b)[0])
    .slice(-rows.length)
}

test('gap depth separates on-neck, in-neck, thrusting, piercing and engulfing', () => {
  const ids = ['on-neck', 'in-neck', 'thrusting', 'piercing', 'engulfing']
  for (const [close, signals] of [
    [90, [-1, 0, 0, 0, 0]],
    [93, [0, -1, 0, 0, 0]],
    [95, [0, 0, -1, 0, 0]],
    [97, [0, 0, 0, 0, 0]], // exact midpoint
    [99, [0, 0, 0, 1, 0]],
    [103, [0, 0, 0, 0, 1]],
  ]) {
    const rows = [
      [102, 92, 90, 104],
      [88, close],
    ]
    assert.deepEqual(
      ids.map((id) => read(id, rows).at(-1)),
      signals,
      'close ' + close,
    )
  }
})

test('shadows may meet in a doji star, but an abandoned baby needs two clean windows', () => {
  const first = [102, 92, 91]
  const middle = [87, 87, 86, 88]
  for (const rows of [
    [first, middle, [90, 100, 88]],
    [[102, 92, 88], middle, [90, 100, 89]],
  ]) {
    assert.equal(read('morning-evening-doji-star', rows).at(-1), 1)
    assert.equal(read('abandoned-baby', rows).at(-1), 0)
    assert.equal(read('abandoned-baby', rows.map(mirror), 1).at(-1), 0)
    assert.equal(read('morning-evening-star', rows).at(-1), 0)
  }
  assert.equal(read('abandoned-baby', [first, middle, [90, 97]]).at(-1), 0)
})

test('price reflection keeps the wick on the correct side for each single-bar reversal', () => {
  const wick = [[98, 100, 92]]
  for (const trend of [-1, 1]) {
    assert.equal(read('hammer-hanging-man', wick, trend)[0], -trend)
    assert.equal(read('hammer-hanging-man', wick.map(mirror), trend)[0], 0)
    assert.equal(read('inverted-hammer', wick.map(mirror), trend)[0], -trend)
    assert.equal(read('inverted-hammer', wick, trend)[0], 0)
  }
  assert.equal(read('hammer-hanging-man', wick, 0)[0], 0)
  assert.equal(read('takuri', [[100, 100, 86, 100]])[0], 0)
  assert.equal(read('takuri', [[100, 100, 85, 100]])[0], 1)
})

test('failed final candles do not confirm rare multi-bar setups', () => {
  for (const [id, trend, rows] of [
    [
      'concealing-baby-swallow',
      -1,
      [
        [100, 92],
        [92, 84],
        [82, 79, 79, 86],
        [85, 77],
      ],
    ],
    [
      'breakaway',
      -1,
      [
        [100, 90],
        [85, 80],
        [80, 78],
        [78, 72],
        [72, 91],
      ],
    ],
    [
      'three-methods',
      1,
      [
        [100, 114],
        [112, 110],
        [110, 108],
        [109, 106],
        [108, 114],
      ],
    ],
    [
      'mat-hold',
      1,
      [
        [100, 114],
        [119, 116],
        [116, 113],
        [113, 110],
        [111, 118],
      ],
    ],
    [
      'unique-three-river',
      -1,
      [
        [101, 91, 89],
        [99, 95, 87],
        [86, 89],
      ],
    ],
    [
      'three-stars-south',
      -1,
      [
        [101, 91, 85],
        [96, 89, 87],
        [94, 86],
      ],
    ],
    [
      'upside-gap-two-crows',
      1,
      [
        [100, 110],
        [116, 114],
        [117, 109],
      ],
    ],
    [
      'three-gaps',
      -1,
      [
        [101, 98],
        [96, 94],
        [91, 89],
        [89, 85],
      ],
    ],
    [
      'sushi-roll',
      -1,
      [
        [100, 98],
        [99, 101],
        [98, 97],
        [97, 99],
        [99, 98],
        [98, 95],
        [95, 96],
        [97, 96],
        [96, 99],
        [99, 101],
      ],
    ],
  ])
    assert.equal(read(id, rows, trend).at(-1), 0, id)
})

test('Hikkake prints once on confirmation, never on a wick or after expiry', () => {
  const setup = [
    [100, 90],
    [93, 97],
    [96, 92],
  ]
  const probe = [92, 96, 92, 98]
  const confirm = [96, 99]
  assert.deepEqual(
    read('hikkake', [...setup, probe, probe, confirm, confirm]),
    [0, 0, 0, 0, 0, 1, 0],
  )
  assert.deepEqual(read('hikkake', [...setup, probe, probe, probe, confirm]), [0, 0, 0, 0, 0, 0, 0])
  // A non-extreme close on the first nested inside bar only qualifies for the ordinary setup.
  const nested = [[102, 88], [97, 95, 90, 100], [93, 97], [96, 92], confirm]
  assert.equal(read('modified-hikkake', nested).at(-1), 0)
  assert.equal(read('hikkake', nested).at(-1), 1)
  const run = runner(studies.get('hikkake'))
  const sequence = history(-1, [...setup, confirm])
  for (const b of sequence.slice(0, -2)) run(b)
  run(sequence.at(-2), false)
  run(bar([97, 93], 6))
  assert.deepEqual(run(sequence.at(-1)), [0])
})

test('three methods accepts a continuous reopen while tower and play reject detached pauses', () => {
  assert.equal(
    read(
      'three-methods',
      [
        [100, 114],
        [112, 110],
        [110, 108],
        [109, 106],
        [106, 116],
      ],
      1,
    ).at(-1),
    1,
  )
  assert.equal(
    read('tower', [
      [100, 88],
      [66, 65],
      [68, 70],
      [57, 54],
      [89, 99],
    ]).at(-1),
    0,
  )
  assert.equal(
    read('three-bar-play', [
      [100, 114],
      [150, 147],
      [148, 154],
    ]).at(-1),
    0,
  )
})
