import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  account,
  place,
  processBar,
  executeMarket,
  submitEntry,
  tradeValue,
} from '../src/engine.js'
import {
  isBreakEven,
  levelsFor,
  mountOrderLevels,
  previewLevel,
  reviseLevels,
  spreadLabels,
} from '../src/order-levels.js'
import { marketSymbols, market, snapPrice } from '../src/markets.js'
import { levelColors, mountPriceGuide } from '../src/price-guide.js'

// Exercise the real label and guide handlers on a fixed MNQ price scale.
function chartLevels(t, account) {
  const previous = globalThis.document
  globalThis.document = {
    createElement: () => ({
      children: [{}, {}, {}],
      dataset: {},
      style: {
        setProperty(key, value) {
          this[key] = value
        },
      },
      classList: { toggle() {} },
      setAttribute() {},
      focus() {},
      blur() {},
      getBoundingClientRect: () => ({ top: 0, left: 0, height: 300 }),
    }),
  }
  t.after(() => {
    if (previous) globalThis.document = previous
    else delete globalThis.document
  })
  const state = { account }
  const layers = []
  const root = {
    ownerDocument: document,
    clientWidth: 680,
    clientHeight: 328,
    append: (node) => layers.push(node),
  }
  const yAt = (v) => 150 + (16416 - v) * 8
  const priceAt = (y) => 16416 + (150 - y) / 8
  const guide = mountPriceGuide(root, 'MNQ')
  let mark
  const api = {
    state: () => state,
    pause() {},
    orderAction(name, p, values) {
      assert.equal(name, 'move')
      assert.equal(p, account.open || account.pending)
      reviseLevels(account, mark, values)
    },
  }
  const paint = mountOrderLevels(root, 'MNQ', api, yAt, priceAt, (next) => {
    if (!next) return guide()
    const price = next.values[next.key]
    guide(next.be ? 'be' : next.key, price, next.x, yAt(price), 600, 300)
  })
  const [marker, layer] = layers
  const render = (last, hidePL = false) => {
    mark = last
    state.hidePL = hidePL
    paint(600, 300, last, 0, 550)
  }
  const drag = (action, key, price) =>
    layer['onpointer' + action]({
      target: { closest: () => ({ dataset: { move: key } }) },
      pointerId: 1,
      clientX: 400,
      clientY: yAt(price),
      preventDefault() {},
    })
  return { layer, marker, render, drag }
}

test('working labels keep kind and price alongside hypothetical P&L through a drag', (t) => {
  const a = account()
  place(a, { symbol: 'MNQ', qty: 1, dir: -1, limit: 16416, sl: 2, tp: 4 })
  const { layer, marker, render, drag } = chartLevels(t, a)
  const before = structuredClone(a)
  render(16414)
  assert.match(layer.innerHTML, /<b>Sell 1<\/b><em>Limit 16,416\.00<\/em>/)
  assert.match(layer.innerHTML, /data-pnl="projected"[^>]*>If filled \+\$4\.00</)
  assert.match(layer.innerHTML, /Hypothetical gross P&amp;L at the current mark/)
  drag('down', 'entry', 16416)
  drag('move', 'entry', 16417)
  assert.equal(marker.children[0].hidden, true)
  assert.equal(marker.children[1].textContent, '16,417.00')
  assert.equal(marker.style['--axis-width'], '80px')
  assert.match(layer.innerHTML, /Limit 16,417\.00.*If filled \+\$6\.00/)
  layer.onpointercancel()
  assert.deepEqual(a, before)
  render(16415, true)
  assert.doesNotMatch(layer.innerHTML, /\$|positive|negative/)
  assert.match(layer.innerHTML, /Limit 16,416\.00.*If filled •••/)
  a.pending = null
  place(a, { symbol: 'MNQ', qty: 2, dir: 1, stopEntry: 16416, sl: 0, tp: 0 })
  render(16415)
  assert.match(layer.innerHTML, /Buy 2.*Stop 16,416\.00.*If filled −\$4\.00/)
})

test('BE follows stop preview, clears on cancel and persists after release with fees explicit', (t) => {
  const a = account()
  executeMarket(a, { symbol: 'MNQ', qty: 1, dir: -1, sl: 5 }, 16416, 100)
  const { layer, marker, render, drag } = chartLevels(t, a)
  render(16414)
  assert.match(layer.innerHTML, /data-pnl="unrealized" class="positive">\+\$4\.00</)
  drag('down', 'stop', 16421)
  drag('move', 'stop', 16416.25)
  assert.equal(a.open.stop, 16421)
  assert.equal(marker.children[1].textContent, 'BE  16,416.00')
  assert.equal(marker.style['--guide-color'], levelColors.be)
  assert.equal(marker.dataset.level, 'stop')
  assert.equal(marker.dataset.be, 'true')
  assert.match(layer.innerHTML, /stop adjusting.*data-be="true".*<b>BE<\/b>.*\$0\.00 gross/)
  assert.match(layer.innerHTML, /Net if filled here −\$1\.20 after \$1\.20 round-trip fees/)
  drag('move', 'stop', 16416.5)
  assert.equal(marker.children[1].textContent, 'SL  16,416.50')
  assert.equal(marker.style['--guide-color'], levelColors.stop)
  assert.doesNotMatch(layer.innerHTML, /data-be="true"/)
  drag('move', 'stop', 16416)
  layer.onpointercancel()
  assert.equal(marker.hidden, true)
  assert.equal(a.open.stop, 16421)
  assert.doesNotMatch(layer.innerHTML, /data-be="true"/)
  drag('down', 'stop', 16421)
  drag('up', 'stop', 16415.75)
  assert.equal(a.open.stop, 16416)
  assert.equal(marker.hidden, true)
  assert.match(layer.innerHTML, /data-price="16416" data-level="stop" data-be="true"/)
  render(16413, true)
  assert.match(layer.innerHTML, /<b>BE<\/b>.*•••/)
  assert.doesNotMatch(layer.innerHTML, /\$|positive|negative|round-trip fees/)
  render(16413)
  assert.match(layer.innerHTML, /data-pnl="unrealized" class="positive">\+\$6\.00</)
  processBar(a, { symbol: 'MNQ', time: 101, open: 16413, low: 16413, high: 16416, close: 16416 })
  assert.equal(a.trades[0].gross, 0)
  assert.equal(a.trades[0].net, -1.2)
})

test('only an open stop dragged within one tick snaps to gross BE on every market and side', () => {
  for (const symbol of marketSymbols)
    for (const dir of [-1, 1]) {
      const a = account({ symbol, classic: true })
      const { tick } = market(symbol)
      const px = (n) => snapPrice(symbol, 150 + dir * n * tick)
      executeMarket(a, { symbol, dir, qty: 1 }, 150, 100)
      const p = a.open
      for (const n of [-2, -1, 0, 1, 2]) {
        const { stop } = previewLevel(p, 'stop', px(n), px(3))
        assert.equal(stop, Math.abs(n) <= 1 ? p.entry : px(n))
        assert.equal(isBreakEven(p, stop, px(3)), Math.abs(n) <= 1)
        assert.equal(p.stop, null)
      }
      assert.equal(previewLevel(p, 'target', px(1), px(3)).target, px(1))
      assert.equal(previewLevel(p, 'stop', px(1)).stop, px(1), 'explicit edits stay precise')
      assert.equal(previewLevel(p, 'stop', px(-1), px(0)).stop, px(-1))
      assert.equal(previewLevel(p, 'stop', px(1), px(1)).stop, px(1))
      assert.equal(isBreakEven(p, p.entry, px(0)), false)
      assert.equal(isBreakEven(p, p.entry, px(-1)), false)
      assert.equal(isBreakEven(p, p.entry, NaN), false)
      for (const invalid of [NaN, Infinity, -Infinity, 0, 150 + tick / 2])
        assert.equal(previewLevel(p, 'stop', invalid, px(3)).stop, invalid)
      assert.throws(() => reviseLevels(a, px(1), previewLevel(p, 'stop', px(1), px(1))))
      assert.equal(p.stop, null)
      p.exitNext = true
      assert.equal(previewLevel(p, 'stop', px(-1), px(3)).stop, px(-1))
      assert.equal(isBreakEven(p, p.entry, px(3)), false)
    }
})

test('a weighted entry snaps to the first non-losing tradable tick after a partial close', () => {
  for (const dir of [-1, 1]) {
    const a = account()
    const o = { symbol: 'MNQ', dir, qty: 1 }
    const px = (n) => 100 + dir * n * 0.25
    executeMarket(a, { ...o, qty: 2 }, px(0), 100)
    executeMarket(a, o, px(1), 101)
    executeMarket(a, { ...o, dir: -dir }, px(2), 102)
    const p = a.open
    const before = structuredClone(p)
    const levels = previewLevel(p, 'stop', px(0), px(3))
    assert.deepEqual(p, before)
    assert.equal(levels.stop, px(1))
    assert.equal(tradeValue(p, px(0)), -0.33)
    assert.equal(tradeValue(p, levels.stop), 0.67)
    assert.equal(previewLevel(p, 'stop', px(0), px(1)).stop, px(0), 'BE at mark is illegal')
    assert.equal(previewLevel(p, 'stop', px(2), px(3)).stop, px(2))
    reviseLevels(a, px(3), levels)
    assert.equal(isBreakEven(p, p.stop, px(3)), true)
    assert.equal(isBreakEven(p, px(0), px(3)), false)
    assert.equal(p.entry, before.entry)
  }
})

test('pending stops are never BE and still reject zero risk or a crossed exit', () => {
  for (const dir of [-1, 1])
    for (const kind of ['limit', 'stopEntry']) {
      const a = account()
      const mark = 100 + (kind === 'limit' ? dir : -dir)
      place(a, { symbol: 'MNQ', qty: 1, dir, [kind]: 100, sl: 2, tp: 3 })
      const original = structuredClone(a.pending)
      for (const price of [100, 100 + dir * 0.25]) {
        const levels = previewLevel(a.pending, 'stop', price, mark)
        assert.equal(levels.stop, price)
        assert.equal(isBreakEven(a.pending, price, mark), false)
        assert.throws(() => reviseLevels(a, mark, levels))
        assert.deepEqual(a.pending, original)
      }
      const levels = previewLevel(a.pending, 'stop', 100 - dir * 0.25, mark)
      reviseLevels(a, mark, levels)
      assert.equal(a.pending.sl, 0.25)
    }
})

test('dragging a working entry keeps both distances on every market and side', () => {
  for (const symbol of marketSymbols)
    for (const dir of [-1, 1])
      for (const kind of ['limit', 'stopEntry']) {
        const a = account({ symbol, classic: true }),
          { tick } = market(symbol)
        const price = (n) => snapPrice(symbol, 150 + n * dir * tick)
        const d = kind === 'limit' ? -1 : 1
        place(a, { symbol, dir, qty: 1, [kind]: price(d * 8), sl: tick * 4, tp: tick * 8 })
        const levels = previewLevel(a.pending, 'entry', price(d * 16))
        assert.equal(a.pending[kind], price(d * 8))
        reviseLevels(a, 150, levels)
        assert.deepEqual(levelsFor(a.pending), {
          entry: price(d * 16),
          stop: price(d * 16 - 4),
          target: price(d * 16 + 8),
        })
        reviseLevels(a, 150, previewLevel(a.pending, 'target', price(d * 16 + 12)))
        assert.equal(a.pending.tp, snapPrice(symbol, tick * 12))
      }
})

test('crossed exits, invalid stop entries and off-tick moves leave the order intact', () => {
  const a = account()
  place(a, { symbol: 'MNQ', qty: 1, dir: -1, stopEntry: 19840, sl: 5, tp: 8 })
  const original = structuredClone(a.pending)
  for (const [key, value] of [
    ['entry', 19851],
    ['entry', 19839.99],
    ['stop', 19839],
    ['target', 19842],
    ['target', NaN],
  ]) {
    assert.throws(() => reviseLevels(a, 19850, previewLevel(a.pending, key, value)))
    assert.deepEqual(a.pending, original)
  }
  reviseLevels(a, 19850, previewLevel(a.pending, 'target', 0))
  processBar(a, { symbol: 'MNQ', time: 1, open: 19839, high: 19840, low: 19838, close: 19838 })
  assert.deepEqual(levelsFor(a.open), { entry: 19839, stop: 19844, target: null })
})

test('open position entry cannot be dragged, exits can lock in profit and can be removed', () => {
  const a = account()
  executeMarket(a, { symbol: 'MES', qty: 3, dir: 1, sl: 4, tp: 8 }, 5500, 100)
  assert.throws(() => previewLevel(a.open, 'entry', 5501))
  assert.throws(() => reviseLevels(a, 5502, previewLevel(a.open, 'stop', NaN)))
  reviseLevels(a, 5502, previewLevel(a.open, 'stop', 5501))
  reviseLevels(a, 5502, previewLevel(a.open, 'target', 0))
  assert.deepEqual(levelsFor(a.open), { entry: 5500, stop: 5501, target: null })
  processBar(a, { symbol: 'MES', time: 101, open: 5502, high: 5505, low: 5499, close: 5500 })
  assert.equal(a.trades[0].exit, 5501)
  assert.equal(a.open, null)
})

test('nearby and offscreen order badges leave enough room for separate click targets', () => {
  for (const y of [-999, -1, 0, 15, 125, 240, 850]) {
    const rows = spreadLabels(
      [y + 1, y, y - 1].map((y) => ({ y })),
      250,
    )
    assert.ok(rows[0].center >= 12 && rows[2].center <= 238)
    assert.ok(rows[1].center - rows[0].center >= 24 && rows[2].center - rows[1].center >= 24)
  }
})

test('picking prices on a pending order pins only the edited exit', () => {
  for (const dir of [-1, 1]) {
    const a = account()
    const limit = 20000 - dir * 10
    const stop = limit - 4 * dir
    submitEntry(a, { symbol: 'MNQ', dir, qty: 1, limit, sl: 0, tp: 12 }, 20000, 100)
    reviseLevels(a, 20000, previewLevel(a.pending, 'stop', stop), 100)
    const shifted = previewLevel(a.pending, 'entry', limit + dir)
    assert.equal(shifted.stop, stop)
    assert.equal(shifted.target, limit + 13 * dir)
    reviseLevels(a, 20000, shifted, 100)
    const fill = limit - dir
    processBar(a, { symbol: 'MNQ', time: 101, open: fill, low: fill, high: fill, close: fill })
    assert.deepEqual(levelsFor(a.open), { entry: fill, stop, target: fill + 12 * dir })
  }
})

test('dragging a working limit through the quote fills immediately with the chosen protection', () => {
  for (const dir of [-1, 1]) {
    const a = account()
    submitEntry(
      a,
      { symbol: 'MNQ', dir, qty: 2, limit: 20000 - dir * 2, sl: 6, tp: 10, fixedSL: true },
      20000,
      100,
    )
    const shifted = previewLevel(a.pending, 'entry', 20000 + dir)
    const before = structuredClone(a)
    assert.throws(() => reviseLevels(a, 20000, shifted, 99), /stale/)
    assert.deepEqual(a, before)
    reviseLevels(a, 20000, shifted, 102)
    assert.equal(a.pending, null)
    assert.equal(a.open.start, 102)
    assert.equal(a.balance, 24998.8)
    assert.deepEqual(levelsFor(a.open), {
      entry: 20000,
      stop: 20000 - dir * 8,
      target: 20000 + dir * 10,
    })
  }
})

test('marketable and resting limits preserve price or fill offsets down to one tick on every market', () => {
  for (const symbol of marketSymbols)
    for (const dir of [-1, 1])
      for (const ticks of [-8, 0, 8])
        for (const fixedSL of [false, true])
          for (const fixedTP of [false, true]) {
            const a = account({ symbol, classic: true })
            const tick = market(symbol).tick
            const px = (i) => snapPrice(symbol, 150 + dir * tick * i)
            const limit = px(ticks)
            const o = {
              symbol,
              dir,
              qty: 1,
              limit,
              sl: snapPrice(symbol, tick * 10),
              tp: snapPrice(symbol, tick * 19),
              fixedTP,
              fixedSL,
            }
            const result = submitEntry(a, o, 150, 60)
            const at = ticks < 0 ? ticks - 1 : 0
            if (ticks < 0) {
              assert.equal(result, null)
              assert.equal(a.open, null)
              processBar(a, {
                symbol,
                time: 120,
                open: px(at),
                low: px(at),
                high: px(at),
                close: px(at),
              })
            } else assert.equal(result.price, 150)
            assert.deepEqual(levelsFor(a.open), {
              entry: px(at),
              stop: px((fixedSL ? ticks : at) - 10),
              target: px((fixedTP ? ticks : at) + 19),
            })
          }
})

test('bad quotes, stops, times and already crossed fixed exits are rejected before booking', () => {
  const a = account()
  a.lastBarTime = 100
  const o = { symbol: 'MNQ', dir: 1, qty: 1, sl: 5, tp: 10, fixedSL: true, fixedTP: true }
  const before = structuredClone(a)
  for (const [entry, mark, time] of [
    [{ limit: 99 }, 100, 99],
    [{ limit: 99 }, NaN, 100],
    [{ limit: 105 }, 100, 100],
    [{ stopEntry: 99 }, 100, 100],
    [{ limit: 97.22 }, 100, 100],
  ]) {
    assert.throws(() => submitEntry(a, { ...o, ...entry }, mark, time))
    assert.deepEqual(a, before)
  }
})
