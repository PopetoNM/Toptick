import test from 'node:test'
import assert from 'node:assert/strict'
import { series } from '../src/engine.js'
import { appearance } from '../src/drawing-style.js'
import { dragEntry, reversePlan } from '../src/geometry.js'
import { positionOutcome, positionSizing, positionView } from '../src/position-view.js'

const long = {
  type: 'long',
  symbol: 'MNQ',
  a: { t: 60, v: 100 },
  b: { t: 120, v: 98 },
  reward: 3,
}
const short = reversePlan(long)
function tape(rows) {
  return Int32Array.from(
    rows.flatMap(([t, o, h, l, c]) => [t, o * 100, h * 100, l * 100, c * 100, 1]),
  )
}
const replay = (feed, now, options) => ({ feed, now, tf: 60, base: 1, ...options })

for (const d of [long, short]) {
  const mirror = (rows) =>
    tape(d === long ? rows : rows.map(([t, o, h, l, c]) => [t, 200 - o, 200 - l, 200 - h, 200 - c]))
  test(d.type + ' moving entry time replays only the edited window across chart intervals', () => {
    const feed = mirror([
      [60, 100, 103, 99, 102],
      [90, 101, 102, 101, 102],
      [95, 100, 101, 99, 100],
      [120, 100, 102, 99, 101],
      [121, 101, 102, 97, 98],
    ])
    const plan = { ...d, planFrame: 1 }
    const moved = dragEntry(
      plan,
      { t: 90, v: 101 },
      {
        dx: 30,
        dy: 0,
        indexOf: (t) => t,
        timeAt: (i) => i,
      },
    )
    for (const tf of [1, 60, 300]) {
      const view = replay(feed, 150, { tf, list: series(feed, 150, tf) })
      assert.equal(positionOutcome(plan, view).status, 'target')
      assert.deepEqual(positionOutcome(moved, view), {
        status: 'open',
        enteredAt: 95,
        time: 120,
        price: d === long ? 101 : 99,
        pnl: 1,
      })
    }
  })
  test(d.type + ' waits for a touch, then develops only through the revealed second', () => {
    const feed = mirror([
      [59, 100, 104, 97, 99],
      [60, 103, 104, 101, 102],
      [70, 102, 105, 99, 101],
      [81, 101, 102.5, 99.5, 102],
      [90, 102, 104, 99, 102],
      [93, 100, 101, 96, 98],
    ])
    // Even an aggregate with both future extremes must not leak its outcome.
    const list = series(feed, 999, 60)
    const read = (now) => positionOutcome(d, replay(feed, now, { list }))
    assert.equal(read(59).status, 'waiting')
    assert.equal(read(69.99).enteredAt, null)
    assert.deepEqual(read(70), {
      status: 'open',
      enteredAt: 70,
      time: 70,
      price: d === long ? 101 : 99,
      pnl: 1,
    })
    assert.equal(read(89.999).pnl, 2)
    assert.deepEqual(read(90), {
      status: 'target',
      enteredAt: 70,
      time: 90,
      price: d === long ? 103 : 97,
      pnl: 3,
    })
    assert.deepEqual(read(179), read(90))
    assert.equal(read(65).status, 'waiting')
  })

  test(
    d.type + ' ignores a possible pre-entry stop and freezes at the first subsequent stop',
    () => {
      const feed = mirror([
        [60, 97, 101, 96, 99.75],
        [61, 100, 101, 98, 100],
        [62, 100, 105, 100, 103],
      ])
      assert.equal(positionOutcome(d, replay(feed, 60)).pnl, -0.25)
      const result = positionOutcome(d, replay(feed, 179, { list: series(feed, 179, 60) }))
      assert.deepEqual(result, {
        status: 'stop',
        enteredAt: 60,
        time: 61,
        price: d === long ? 98 : 102,
        pnl: -2,
      })
    },
  )

  test(d.type + ' uses stop first for ambiguity, except when the open establishes order', () => {
    const read = (open) =>
      positionOutcome(
        d,
        replay(
          mirror([
            [60, 100, 101, 99, 100],
            [61, open, 105, 97, 102],
          ]),
          61,
        ),
      )
    assert.equal(read(100).status, 'stop')
    assert.equal(read(104).status, 'target')
    assert.equal(read(97).status, 'stop')
  })
}

test('right anchor includes its last candle, excludes the next and never forces a close', () => {
  const feed = tape([
    [60, 100, 101, 99, 100],
    [179, 101, 102, 99, 101.75],
    [180, 102, 103, 101, 103],
  ])
  const expected = { status: 'open', enteredAt: 60, time: 179, price: 101.75, pnl: 1.75 }
  const swapped = { ...long, a: { ...long.a, t: 120 }, b: { ...long.b, t: 60 } }
  for (const d of [long, swapped]) {
    assert.deepEqual(positionOutcome(d, replay(feed, 300)), expected)
    assert.deepEqual(
      positionOutcome(d, replay(feed, 300, { list: series(feed, 300, 60) })),
      expected,
    )
    assert.deepEqual(
      positionOutcome(
        { ...d, planFrame: 60 },
        replay(feed, 300, {
          tf: 300,
          list: series(feed, 300, 300),
        }),
      ),
      expected,
    )
  }
})

test('replay on a minute tape excludes later minutes inside a developing chart candle', () => {
  const feed = tape([
    [0, 100, 104, 96, 100],
    [60, 100, 101, 99, 100.25],
    [120, 100, 104, 99, 104],
  ])
  const read = (now) =>
    positionOutcome(
      long,
      replay(feed, now, {
        base: 60,
        tf: 300,
        list: series(feed, 300, 300),
      }),
    )
  assert.equal(read(60).pnl, 0.25)
  assert.equal(read(120).status, 'target')
})

test('minute history contributes only complete bars before the second feed', () => {
  const minutes = tape([
    [60, 100, 101, 99, 100.5],
    [120, 100, 104, 97, 100.5],
  ])
  const feed = tape([[146, 101, 102, 99, 101.25]])
  const read = (now) => positionOutcome(long, replay(feed, now, { minutes }))
  assert.equal(read(118).status, 'waiting')
  assert.equal(read(119).pnl, 0.5)
  assert.deepEqual(read(179), {
    status: 'open',
    enteredAt: 60,
    time: 146,
    price: 101.25,
    pnl: 1.25,
  })
})

test('older complete candles outside the detail window still contribute to a plan', () => {
  const list = [
    { time: 60, open: 100, high: 101, low: 99, close: 101 },
    { time: 120, open: 101, high: 103, low: 100, close: 102 },
  ]
  const feed = tape([[180, 98, 100, 98, 99]])
  assert.equal(positionOutcome(long, replay(feed, 180, { list })).status, 'target')
})

test('sizing uses starting cash, point value and lot size without changing the simulation', () => {
  const account = {
    r: { cash: 25000, max: 1, fee: 0.6 },
    balance: 24000,
    open: null,
    pending: null,
  }
  const before = structuredClone(account)
  assert.deepEqual(positionSizing(long, account), {
    riskCash: 250,
    qty: 62.5,
    ratio: 1.5,
    targetAmount: 25375,
    stopAmount: 24750,
  })
  assert.equal(positionSizing({ ...short, symbol: 'MES' }, account).qty, 25)
  const custom = { ...short, planCash: 1000, planRisk: 0.5, planLot: 2 }
  assert.deepEqual(positionSizing(custom, account, 'MES'), {
    riskCash: 5,
    qty: 0.25,
    ratio: 1.5,
    targetAmount: 1007.5,
    stopAmount: 995,
  })
  assert.deepEqual(account, before)
})

test('projected amount uses exact fractional quantity before formatting', () => {
  const stats = positionSizing({
    ...short,
    a: { t: 60, v: 26900 },
    b: { t: 120, v: 27376.5 },
    reward: 185.75,
    planCash: 1000,
    planRisk: 25,
  })
  assert.equal(stats.qty.toFixed(3), '0.262')
  assert.equal(stats.ratio.toFixed(2), '0.39')
  assert.equal(stats.targetAmount.toFixed(2), '1097.46')
  assert.equal(stats.stopAmount, 750)
})

function render(d, now, options = {}) {
  const feed = tape([
    [60, 103, 104, 101, 102],
    [75, 100, 101, 99, 100],
    [80, 100, 101, 99, 99],
    [85, 100, 103, 99, 102],
  ])
  const badges = {},
    boxes = [],
    strokes = [],
    knots = []
  const paint = appearance(d, { gain: '#089981', loss: '#f23645', drawing: '#787b86' })
  const result = positionView(d, {
    ...replay(feed, now, { tf: 1 }),
    x: 50,
    u: 350,
    y: 200,
    width: 510,
    height: 400,
    paint,
    xAt: (i) => 50 + i * 5,
    indexOf: (t) => t - 60,
    yAt: (v) => 200 + (100 - v) * 30,
    price: (n) => n.toFixed(2),
    svg: (_, attrs, content) => JSON.stringify(attrs) + content,
    line: () => '',
    box: (...args) => (boxes.push(args), ''),
    stroke: (...args) => (strokes.push(args), ''),
    handle: (...args) => (knots.push(args), ''),
    badgeAt: (x, y, lines, color, kind, style) => {
      badges[kind] = { x, y, lines, color, style }
      return ''
    },
    ...options,
  })
  return { ...result, boxes, strokes, knots, badges }
}

test('progress runs from entry touch to the last observed price, then freezes at exit', () => {
  const waiting = render(long, 65)
  assert.equal(waiting.boxes.length, 2)
  assert.equal(waiting.strokes.length, 0)
  assert.match(waiting.badges.entry.lines[0], /Awaiting entry/)
  const open = render(long, 80)
  assert.deepEqual(open.boxes[2], [125, 200, 150, 230, '#f2364533'])
  assert.deepEqual(open.strokes[0], [125, 200, 150, 230, '#787b86', 1, '4 5'])
  assert.equal(open.badges.entry.color, '#f23645')
  assert.deepEqual(open.badges.entry.lines, [
    'Open PnL: -1.00, Qty: 62.5',
    'Risk/reward ratio: 1.5',
  ])
  assert.match(open.out, /"data-side":"long"/)
  const closed = render(long, 110)
  assert.deepEqual(closed.boxes[2], [125, 200, 175, 110, '#08998133'])
  assert.equal(closed.badges.entry.color, '#089981')
  assert.match(closed.badges.entry.lines[0], /Closed PnL: 3.00/)
  assert.match(closed.badges.target.lines[0], /3.00 \(3.000%\) 12, Amount: 25375$/)
  assert.match(closed.badges.stop.lines[0], /2.00 \(2.000%\) 8, Amount: 24750$/)
})

test('short layout retains SVG hooks, colors, compact stats, style and four handles', () => {
  const { out, boxes, badges, knots } = render(
    {
      ...short,
      compact: true,
      alwaysShow: true,
      profitOpacity: 40,
      riskOpacity: 60,
      textColor: '#fffabe',
      size: 14,
    },
    80,
  )
  assert.match(out, /"data-zone":"target"/)
  assert.match(out, /"data-edge":"stop","x1":50,"x2":350,"y1":140,"y2":140/)
  assert.match(out, /"data-edge":"target","x1":50,"x2":350,"y1":290,"y2":290/)
  assert.doesNotMatch(render({ ...short, fixed: true }, 80).out, /"data-edge"/)
  assert.match(out, /"data-zone":"stop"/)
  assert.match(out, /"class":"plan-stats always"/)
  assert.deepEqual(boxes[0], [50, 200, 350, 290, '#08998166'])
  assert.deepEqual(boxes[1], [50, 200, 350, 140, '#f2364599'])
  assert.equal(badges.target.style.textColor, '#fffabe')
  assert.equal(badges.entry.style.size, 14)
  assert.deepEqual(badges.target.lines, ['Target  97.00'])
  assert.deepEqual(badges.entry.lines, ['Short  100.00   1.5R'])
  assert.ok(badges.stop.y < badges.entry.y && badges.entry.y < badges.target.y)
  assert.deepEqual(
    knots.map((knot) => knot.slice(0, 4)),
    [
      [50, 200, 'entry', 'circle'],
      [350, 200, 'bx', 'square'],
      [50, 140, 'stop', 'square'],
      [50, 290, 'target', 'square'],
    ],
  )
  assert.match(knots[0][4], /entry time.*price/)
})

test('coincident anchors describe the two halves of the shared handle', () => {
  const { knots } = render(long, 80, { u: 50 })
  assert.match(knots[1][4], /left half.*entry.*right half.*end time/)
})

test('full stats wrap in a narrow pane and keep the entry controls clear', () => {
  const { badges } = render(short, 80, { width: 224 })
  assert.equal(badges.target.lines.length, 2)
  assert.equal(badges.stop.lines.length, 2)
  assert.ok(badges.entry.y > 200 + 20)
  assert.ok(badges.stop.y <= badges.entry.y - 44)
  assert.ok(badges.target.y >= badges.entry.y + 44)
})

test('a close stop moves the entry badge clear of both controls', () => {
  const { badges } = render({ ...long, b: { ...long.b, v: 99 } }, 80)
  assert.ok(badges.entry.y + 20 < 200)
  assert.ok(badges.entry.y - 20 > 110)
  assert.ok(badges.stop.y > 230)
})
