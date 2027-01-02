import assert from 'node:assert/strict'
import { test } from 'node:test'
import { account, executeMarket, place, processBar, setExitTargets } from '../src/engine.js'
import { cashLabel, market, snapPrice } from '../src/markets.js'
import { mountOrderLevels, projectedExits } from '../src/order-levels.js'

function open(qty = 5, dir = 1, tp = 6, symbol = 'MNQ') {
  const a = account({ symbol, classic: true })
  executeMarket(a, { symbol, qty, dir, sl: 2, tp }, 100, 1)
  return a
}

// Use a nonzero plot origin and a fixed tick scale to exercise the real pointer
// handlers, including the offset of a label displaced from its price line.
function chart(a, { height = 300, scale = 4, readOnly = false } = {}) {
  const state = { account: a }
  const { symbol } = a.r
  const step = market(symbol).tick / scale
  const yAt = (v) => height / 2 + (100 - v) / step
  const calls = []
  const guides = []
  const captured = new Set()
  const layer = {
    classList: { toggle() {} },
    style: {},
    focus() {},
    blur() {},
    getBoundingClientRect: () => ({ top: 50, left: 40, height }),
    setPointerCapture: (id) => captured.add(id),
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture: (id) => captured.delete(id),
  }
  const root = { ownerDocument: { createElement: () => layer }, append() {} }
  const api = {
    readOnly,
    state: () => state,
    pause() {},
    orderAction: (...args) => calls.push(args),
  }
  const paint = mountOrderLevels(
    root,
    symbol,
    api,
    yAt,
    (y) => 100 + (height / 2 - y) * step,
    (guide) => guides.push(guide),
  )
  const render = (mark = 100, hidePL = false) => {
    state.hidePL = hidePL
    paint(620, height, mark, 0, 590)
  }
  const row = (key, index = 0) => {
    const id = `data-level="${key}"` + (key === 'partial' ? ` data-index="${index}"` : '')
    const html = layer.innerHTML.split('</div>').find((s) => s.includes(id))
    assert.ok(html, id)
    return html
  }
  const pointer = (event, key, index, delta = 0, pointerId = 7) => {
    const center = Number(row(key, index).match(/top:([.\d]+)px/)[1])
    const button = {
      dataset: { move: key },
      closest: () => ({ dataset: { index: String(index) } }),
    }
    layer['onpointer' + event]({
      target: { closest: () => button },
      pointerId,
      isTrusted: true,
      clientX: 120,
      clientY: 50 + center + delta,
      preventDefault() {},
    })
    return center
  }
  const click = (trade, index, detail = 0) => {
    const button = { dataset: { trade }, closest: () => ({ dataset: { index: String(index) } }) }
    layer.onclick({ target: { closest: () => button }, detail })
  }
  render()
  return { render, row, pointer, click, calls, layer, guides, captured }
}

for (const dir of [1, -1]) {
  test(`${dir > 0 ? 'long' : 'short'} exits show nearest first, with residual TP and full stop`, () => {
    const a = open(6, dir)
    const price = (n) => 100 + dir * n
    setExitTargets(a, 100, [
      { price: price(3), qty: 2 },
      { price: price(1), qty: 1 },
    ])
    const before = structuredClone(a)
    const { row, render, layer } = chart(a)
    assert.match(row('entry'), /data-trade="partials".*aria-haspopup="dialog"/)
    assert.match(row('partial'), /<b>TP1 ×1<\/b>.*>\+\$2\.00</)
    assert.match(row('partial', 1), /<b>TP2 ×2<\/b>.*>\+\$12\.00</)
    assert.ok(row('partial', 1).includes(`Cancel TP2 · ${dir > 0 ? 'Sell' : 'Buy'} 2 MNQ`))
    assert.match(row('target'), /Final take profit.*Reduce only.*<b>TP ×3<\/b>.*>\+\$36\.00</)
    assert.match(row('stop'), /<b>SL<\/b>.*>−\$24\.00</)
    render(price(0.25), true)
    assert.doesNotMatch(layer.innerHTML, /\$|positive|negative|round-trip fees/)
    assert.match(row('partial', 1), /TP2 ×2.*•••/)
    assert.deepEqual(a, before)
    processBar(a, { symbol: 'MNQ', time: 2, open: 100, high: 101, low: 99, close: price(1) })
    render(price(1))
    assert.match(row('partial'), /<b>TP1 ×2<\/b>/)
    assert.doesNotMatch(layer.innerHTML, /TP2/)
    assert.match(row('target'), /TP ×3/)
  })
}

test('weighted basis and fractional cents agree with the actual series of fills', () => {
  const a = open(2)
  executeMarket(a, { symbol: 'MNQ', qty: 1, dir: 1 }, 100.25, 2)
  setExitTargets(a, 100.25, [
    { price: 101, qty: 1 },
    { price: 103, qty: 1 },
  ])
  const { row } = chart(a)
  const labels = [row('partial'), row('partial', 1), row('target')]
  const unsorted = a.open.exitTargets.slice().reverse()
  const { rows, remaining } = projectedExits(a.open, unsorted)
  assert.deepEqual(
    rows.map(({ rank, index }) => [rank, index]),
    [
      [1, 1],
      [2, 0],
    ],
  )
  assert.equal(remaining.qty, 1)
  assert.equal(unsorted[0].price, 103)
  processBar(a, { symbol: 'MNQ', time: 3, open: 100.25, high: 106, low: 100, close: 106 })
  assert.equal(a.trades.length, 3)
  assert.deepEqual(
    rows.map((r) => r.value),
    a.trades.slice(0, 2).map((t) => t.gross),
  )
  a.trades.forEach(({ gross }, i) =>
    assert.ok(labels[i].includes('>+' + cashLabel('MNQ', gross) + '<')),
  )
})

test('FX and crypto labels use base units, direction, quote precision and edge prices', () => {
  for (const [symbol, size, profit] of [
    ['EURUSD', '2,000 EUR', '+$0.02'],
    ['GBPJPY', '2,000 GBP', '+¥2.00'],
    ['EURGBP', '2,000 EUR', '+£0.02'],
    ['BTCUSDT', '0.02 BTC', '+0.0002 USDT'],
  ]) {
    const a = open(4, -1, 0.1, symbol)
    const price = snapPrice(symbol, 100 - market(symbol).tick)
    setExitTargets(a, 100, [{ price, qty: 2 }])
    const { row, render, layer } = chart(a, { scale: 155 })
    assert.ok(row('partial').includes('↓ TP1 ×' + size))
    assert.ok(row('partial').includes('Buy ' + size))
    assert.ok(row('partial').includes('>' + profit + '</span><em>'))
    assert.ok(row('target').includes('↓ TP ×' + size))
    render(100, true)
    assert.doesNotMatch(layer.innerHTML, /[$¥£]|USDT|positive|negative/)
  }
})

test('incomplete editor rows never allocate a negative position or contaminate other previews', () => {
  const a = open(4)
  const { rows, remaining } = projectedExits(a.open, [
    { price: 101, qty: NaN },
    { price: 102, qty: 5 },
    { price: 103, qty: 2 },
  ])
  assert.deepEqual(
    rows.map((r) => r.value),
    [NaN, NaN, 12],
  )
  assert.equal(remaining.qty, 2)
})

test('entry control requires an editable position and two units or an existing limit', () => {
  const a = open(1, 1, 0)
  const { layer, row, render } = chart(a)
  assert.doesNotMatch(layer.innerHTML, /data-trade="partials"/)
  setExitTargets(a, 99, [{ price: 99.5, qty: 1 }])
  render(99)
  assert.match(row('entry'), /data-trade="partials"/)
  assert.doesNotMatch(row('entry'), /data-move="target"/)
  assert.match(row('partial'), /negative">−\$1\.00/)
  const review = chart(a, { readOnly: true })
  assert.ok(review.layer.inert)
  assert.match(review.row('partial'), /TP1 ×1/)
  assert.doesNotMatch(review.layer.innerHTML, /data-trade="(?:partials|remove-partial)"/)
  a.open.exitNext = true
  render()
  assert.match(row('partial'), /<button type="button" disabled/)
  assert.doesNotMatch(layer.innerHTML, /data-(?:move|trade)="(?:partials?|remove-partial)"/)
  a.open = null
  place(a, { symbol: 'MNQ', qty: 4, dir: 1, limit: 99, sl: 2, tp: 4 })
  render()
  assert.doesNotMatch(layer.innerHTML, /partial/)
})

test('crowded edge levels leave separate click targets and report overflow on the entry', () => {
  const a = open(10)
  setExitTargets(
    a,
    100,
    Array.from({ length: 8 }, (_, i) => ({ price: 101 + i / 4, qty: 1 })),
  )
  const { layer, row } = chart(a, { scale: 40, height: 122 })
  const centers = [...layer.innerHTML.matchAll(/top:([.\d]+)px/g)].map((m) => Number(m[1]))
  assert.equal(centers.length, 5)
  assert.ok(centers[0] >= 12 && centers.at(-1) <= 110)
  assert.ok(centers.slice(1).every((v, i) => v - centers[i] >= 24))
  assert.match(row('partial'), /↑ TP1 ×1.*<em>101\.00<\/em>/)
  assert.match(row('entry'), /Edit partial exits \(8\).*\+6/)
  assert.match(row('target'), /↑ TP ×2/)
})

test('a pointer click, keyboard activation and cancel-one route distinct actions once', () => {
  const a = open()
  setExitTargets(a, 100, [
    { price: 101, qty: 2 },
    { price: 104, qty: 1 },
  ])
  const { pointer, click, calls, row } = chart(a)
  assert.match(
    row('partial'),
    /data-trade="partials".*data-move="partial".*data-trade="remove-partial"/,
  )
  pointer('down', 'partial', 1)
  pointer('up', 'partial', 1, 2)
  click('partials', 1, 1)
  click('partials', 0)
  click('remove-partial', 1)
  assert.deepEqual(calls, [
    ['partials', a.open],
    ['partials', a.open],
    ['remove-partial', a.open, { index: 1 }],
  ])
  setExitTargets(a, 100, [{ price: 102, qty: 1 }])
  click('remove-partial', 0)
  assert.equal(calls.length, 3)
})

test('dragging a displaced partial across another keeps the saved index and final TP', () => {
  const a = open()
  setExitTargets(a, 100, [
    { price: 101, qty: 1 },
    { price: 101.25, qty: 2 },
  ])
  const before = structuredClone(a)
  const { pointer, calls, guides, captured, layer, row, click } = chart(a)
  const start = pointer('down', 'partial', 0)
  assert.ok(captured.has(7))
  pointer('move', 'partial', 0, -17, 8)
  assert.equal(guides.length, 0)
  pointer('move', 'partial', 0, -17)
  assert.deepEqual(guides.at(-1), {
    key: 'target',
    values: { entry: 100, stop: 98, target: 102 },
    x: 80,
    be: false,
    partialIndex: 0,
  })
  assert.match(row('partial'), /partial adjusting.*data-price="102".*TP2 ×1/)
  assert.match(row('target'), /data-price="106".*TP ×2/)
  assert.deepEqual(a, before)
  layer.onpointerup({ pointerId: 7, clientY: 50 + start - 17, clientX: 120 })
  click('partials', 0, 1)
  assert.deepEqual(calls, [['move-partial', a.open, { index: 0, price: 102 }]])
  assert.equal(guides.at(-1), null)
  assert.deepEqual(a, before)
})

test('keyboard focus follows the button across quotes but not across replaced limits', () => {
  const a = open()
  setExitTargets(a, 100, [{ price: 101, qty: 1 }])
  const { layer, render } = chart(a)
  const focused = []
  layer.ownerDocument = {
    activeElement: {
      dataset: { trade: 'remove-partial' },
      parentElement: { dataset: { level: 'partial', index: '0' }, parentElement: layer },
    },
  }
  layer.querySelector = (selector) => ({ focus: () => focused.push(selector) })
  render(100.25)
  assert.equal(focused.length, 1)
  assert.match(focused[0], /data-index="0".*data-trade="remove-partial"/)
  setExitTargets(a, 100.25, [{ price: 103, qty: 1 }])
  render(100.5)
  assert.equal(focused.length, 1)
})

test('Escape, lost capture and replaced limits discard the preview without a stale move', () => {
  const a = open()
  setExitTargets(a, 100, [{ price: 101, qty: 1 }])
  const { pointer, layer, captured, calls, guides, render } = chart(a)
  for (const abort of [
    () => layer.onkeydown({ key: 'Escape', stopPropagation() {} }),
    () => layer.onlostpointercapture({ pointerId: 7 }),
    () => {
      setExitTargets(a, 100, [{ price: 103, qty: 2 }])
      render()
    },
  ]) {
    pointer('down', 'partial', 0)
    pointer('move', 'partial', 0, -20)
    abort()
    assert.equal(captured.size, 0)
    assert.equal(guides.at(-1), null)
    pointer('up', 'partial', 0)
    assert.deepEqual(calls, [])
  }
})

test('normal bracket drags stay tick-precise without adding limits to the payload', () => {
  const a = open(4, -1)
  setExitTargets(a, 100, [{ price: 99.75, qty: 1 }])
  const { pointer, calls, row } = chart(a)
  pointer('down', 'stop')
  pointer('up', 'stop', undefined, 7)
  pointer('down', 'target')
  pointer('up', 'target', undefined, -5)
  assert.deepEqual(calls, [
    ['move', a.open, { entry: 100, stop: 101.5, target: 94 }],
    ['move', a.open, { entry: 100, stop: 102, target: 94.25 }],
  ])
  assert.match(row('partial'), /TP1 ×1/)
})
