import test from 'node:test'
import assert from 'node:assert/strict'
import { account, executeMarket, place, processBar, submitEntry } from '../src/engine.js'
import { mountOrder } from '../src/order.js'
import { pricePlan, startPlan } from '../src/geometry.js'
import { positionSizing } from '../src/position-view.js'

// Exercise the actual ticket event handlers with lightweight inputs and a
// frozen replay clock. No browser, saves or network feed are required.
function ticket(t, a = account(), active = 'MNQ') {
  const previous = globalThis.document
  globalThis.document = {
    createElementNS: () => ({ setAttribute() {}, appendChild() {}, outerHTML: '<svg/>' }),
  }
  t.after(() => {
    if (previous) globalThis.document = previous
    else delete globalThis.document
  })
  const nodes = {}
  const form = {}
  const root = {
    classList: { contains: () => false },
    querySelector: (key) => (key === 'form' ? form : {}),
    querySelectorAll(selector) {
      assert.equal(selector, '[id]')
      for (const [, id, tail] of this.innerHTML.matchAll(/\bid="([^"]+)"([^>]*)>/g))
        nodes[id] = {
          id,
          dataset: {},
          validity: { valid: true },
          focus() {},
          select() {},
          value: tail.match(/value="([^"]+)"/)?.[1] || '',
          get valueAsNumber() {
            return this.value === '' ? NaN : Number(this.value)
          },
          setAttribute(key, value) {
            this[key] = String(value)
          },
        }
      return Object.values(nodes)
    },
  }
  let edits = 0
  const submit = (o) => {
    submitEntry(a, o, 20100, a.lastBarTime ?? 60)
    return true
  }
  const session = { account: a, active }
  const ui = mountOrder({
    root,
    session,
    mark: () => 20100,
    submit,
    flatten: () => {
      if (a.pending) a.pending = null
      else submit({ symbol: a.open.symbol, dir: -a.open.dir, qty: a.open.qty })
    },
    bracket: () => edits++,
  })
  const $ = (id) => nodes['order' + id]
  return {
    $,
    a,
    ui,
    session,
    nodes,
    edits: () => edits,
    change: (id, value) => {
      $(id).value = String(value)
      form.oninput({ target: $(id) })
    },
    click: (id) => $(id).onclick(),
    send: () => form.onsubmit({ preventDefault() {} }),
    qty: (value) => {
      $('Qty').value = value
      form.oninput()
    },
  }
}

test('open ticket P&L uses the chart sign and hides both amount and direction in private mode', (t) => {
  const a = account()
  executeMarket(a, { symbol: 'MNQ', qty: 2, dir: 1 }, 20098, 60)
  const { $, ui, session } = ticket(t, a)
  assert.equal($('PnL').textContent, '+$8.00')
  assert.equal($('PnL').className, 'rise')
  session.hidePL = true
  ui.update()
  assert.equal($('PnL').textContent, '•••')
  assert.equal($('PnL').className, '')
  session.hidePL = false
  ui.update()
  assert.equal($('PnL').textContent, '+$8.00')
})

test('NQ drawing previews use full contracts, quarter ticks and round-trip fees before submission', (t) => {
  const { $, a, ui, send, qty } = ticket(t, account({ symbol: 'NQ', fee: 1 }), 'NQ')
  const plan = startPlan({ type: 'long', symbol: 'NQ', a: { v: 20090, t: 60 } }, 120, 0.25)
  assert.equal(positionSizing(plan, a).qty, 50)
  ui.preview(pricePlan({ ...plan, reward: 1 }))
  qty('2')
  assert.equal(a.pending, null)
  assert.equal(a.open, null)
  assert.equal($('Tick').textContent, '$5.00 per contract')
  assert.equal($('Submit').textContent, 'Buy 2 NQ Limit @ 20,090.00')
  assert.equal($('SLPrice').textContent, '@ 20,089.75')
  assert.equal($('TPPrice').textContent, '@ 20,091.00')
  assert.equal($('Loss').textContent, '$14.00')
  assert.equal($('Profit').textContent, '$36.00')
  send()
  assert.equal(a.pending.symbol, 'NQ')
  processBar(a, { symbol: 'NQ', time: 120, open: 20090, low: 20090, high: 20091, close: 20091 })
  assert.equal(a.trades[0].gross, 40)
  assert.equal(a.trades[0].net, 36)
})

test('the restored long enables Sell 1 MNQ @ Market immediately and keeps an independent close button', (t) => {
  const a = account({ max: 1 })
  place(a, { symbol: 'MNQ', qty: 1, dir: 1, sl: 0, tp: 0 })
  processBar(a, { symbol: 'MNQ', time: 60, open: 20100, high: 20100, low: 20100, close: 20100 })
  const { $, click, send, nodes, qty } = ticket(t, a)
  assert.equal(nodes.position.hidden, false)
  assert.equal($('Position').textContent, 'Long 1 MNQ')
  assert.equal($('Flatten').textContent, 'Close position')
  assert.equal($('Submit').disabled, true)
  click('Sell')
  assert.equal($('Submit').disabled, false)
  assert.equal($('Submit').textContent, 'Sell 1 MNQ @ Market')
  assert.match($('Effect').textContent, /Closes/)
  send()
  assert.equal(a.open, null)
  assert.equal(a.pending, null)
  assert.equal(nodes.position.hidden, true)
  send()
  assert.equal(a.open.dir, -1)
  qty('0.2')
  assert.equal($('Submit').disabled, true)
  click('Flatten')
  assert.equal(a.open, null)
  assert.equal(a.trades.length, 2)
  assert.equal(a.balance, 24997.6)
})

test('ticket previews the resulting exposure, caps size and never coerces invalid input', (t) => {
  const { $, a, click, send, qty } = ticket(t, account({ max: 2 }))
  for (const invalid of ['', '0', '-1', '1.2', '1e0', 'abc', '3']) {
    qty(invalid)
    assert.equal($('Submit').disabled, true)
    send()
    assert.equal(a.open, null)
  }
  qty('1')
  send()
  assert.match($('Effect').textContent, /Adds to 2 MNQ/)
  send()
  assert.equal(a.open.qty, 2)
  click('Sell')
  assert.match($('Effect').textContent, /Reduces position to 1 MNQ/)
  assert.equal($('Qty').max, '4')
  qty('5')
  assert.equal($('Submit').disabled, true)
  qty('4')
  assert.equal($('Submit').disabled, false)
  assert.match($('Effect').textContent, /Reverses to short 2 MNQ/)
  click('TP')
  click('SL')
  assert.equal($('TPPrice').textContent, '@ 20,080.00')
  assert.equal($('SLPrice').textContent, '@ 20,110.00')
  assert.equal($('Loss').textContent, '$42.40')
  send()
  assert.equal(a.open.qty, 2)
  assert.equal(a.open.dir, -1)
  assert.equal(a.open.target, 20080)
  assert.equal(a.open.stop, 20110)
})

test('planned limit and stop entries preview both exits and expose edit/cancel before fill', (t) => {
  const { $, a, ui, send, click, edits } = ticket(t)
  for (const at of [20090, 20110]) {
    ui.preview({ side: 1, at, stop: at - 5, target: at + 10 })
    assert.equal(a.pending, null)
    send()
    assert.equal(a.pending.limit ?? a.pending.stopEntry, at)
    assert.equal(a.pending.sl, 5)
    assert.equal(a.pending.tp, 10)
    assert.equal($('PnL').textContent, 'Working')
    assert.match($('Position').textContent, /^Buy /)
    assert.equal($('Flatten').textContent, 'Cancel order')
    assert.equal($('Bracket').hidden, false)
    assert.equal($('Submit').disabled, true)
    click('Bracket')
    if (at === 20090) {
      click('Flatten')
      assert.equal(a.pending, null)
    }
  }
  assert.equal(edits(), 2)
  processBar(a, { symbol: 'MNQ', time: 120, open: 20110, low: 20110, high: 20110, close: 20110 })
  ui.update()
  assert.equal($('Market')['aria-pressed'], 'true')
  assert.equal($('Flatten').textContent, 'Close position')
  click('Sell')
  assert.equal($('Submit').disabled, false)
  send()
  assert.equal(a.open, null)
  assert.equal(a.pending, null)
})

test('a ticket focused on another chart blocks new entries and can still flatten the actual symbol', (t) => {
  const a = account()
  executeMarket(a, { symbol: 'MNQ', dir: 1, qty: 1 }, 20100, 60)
  const { $, click } = ticket(t, a, 'MES')
  click('Sell')
  assert.equal($('Submit').disabled, true)
  assert.match($('Error').textContent, /Close MNQ/)
  click('Flatten')
  assert.equal(a.trades[0].symbol, 'MNQ')
  assert.equal(a.open, null)
})

for (const side of [-1, 1]) {
  const name = side > 0 ? 'buy' : 'sell'
  const at = 20100 - 3 * side
  const stop = at - 5 * side
  const target = at + 10 * side
  const drawing = { side, at, stop, target }
  test(name + ' market previews and submits the two exact prices from a drawing', (t) => {
    const { $, a, click, ui, send } = ticket(t)
    ui.preview({ ...drawing, kind: 'Market' })
    assert.deepEqual(ui.levels(), { symbol: 'MNQ', dir: side, entry: 20100, stop, target })
    assert.equal($('Auto')['aria-pressed'], 'true')
    assert.equal($('SLPoints').valueAsNumber, 8)
    assert.equal($('TPPoints').valueAsNumber, 7)
    assert.equal($('Loss').textContent, '$17.20')
    assert.equal($('Profit').textContent, '$12.80')
    click('Limit')
    assert.equal($('Price').valueAsNumber, at)
    assert.equal($('SLPoints').valueAsNumber, 5)
    assert.equal(a.pending, null)
    click('Market')
    send()
    assert.equal(a.open.entry, 20100)
    assert.equal(a.open.stop, stop)
    assert.equal(a.open.target, target)
    assert.equal(ui.levels(), null)
    click('Flatten')
    assert.equal($('Auto')['aria-pressed'], 'false')
    assert.equal(ui.levels(), null)
  })
  test(
    name + ' resting limit skips the visible wick and keeps exact exits through a better fill',
    (t) => {
      const { a, ui, send } = ticket(t)
      ui.preview({ ...drawing, kind: 'Limit' })
      send()
      assert.equal(a.pending.limit, at)
      const fill = at - side
      const bar = { symbol: 'MNQ', open: fill, low: fill, high: fill, close: fill }
      processBar(a, { ...bar, time: 60 })
      assert.equal(a.open, null)
      const restored = JSON.parse(JSON.stringify(a))
      processBar(restored, { ...bar, time: 120 })
      assert.equal(restored.open.entry, fill)
      assert.equal(restored.open.stop, stop)
      assert.equal(restored.open.target, target)
      processBar(restored, {
        ...bar,
        time: 180,
        low: Math.min(fill, target),
        high: Math.max(fill, target),
        close: target,
      })
      assert.equal(restored.open, null)
      assert.equal(restored.trades[0].gross, 22)
    },
  )
  test(name + ' limit that gaps through a pinned stop exits at the open with only fees', (t) => {
    const { a, ui, send } = ticket(t)
    ui.preview({ ...drawing, kind: 'Limit' })
    send()
    const fill = stop - side
    processBar(a, { symbol: 'MNQ', time: 120, open: fill, high: fill, low: fill, close: fill })
    assert.equal(a.open, null)
    assert.equal(a.trades[0].entry, fill)
    assert.equal(a.trades[0].exit, fill)
    assert.equal(a.trades[0].net, -1.2)
  })
  test(name + ' at-market and crossed limits fill immediately at the visible quote', (t) => {
    const { $, a, ui, send, click } = ticket(t)
    for (const limit of [20100, 20100 + side * 2]) {
      ui.preview({ ...drawing, at: limit, kind: 'Limit' })
      assert.match($('Effect').textContent, /fills now/)
      assert.equal(ui.levels().entry, 20100)
      send()
      assert.equal(a.pending, null)
      assert.equal(a.open.entry, 20100)
      assert.equal(a.open.start, 60)
      assert.equal(a.open.stop, stop)
      assert.equal(a.open.target, target)
      assert.equal($('Market')['aria-pressed'], 'true')
      click('Flatten')
    }
  })
  test(name + ' crossed stop blocks market submission until distance mode is chosen', (t) => {
    const { $, a, ui, click, send } = ticket(t)
    ui.preview({
      side,
      kind: 'Market',
      at: 20100 + 10 * side,
      stop: 20100 + side,
      target: 20100 + 20 * side,
    })
    assert.equal($('Submit').disabled, true)
    assert.match($('Error').textContent, /SL must be/)
    send()
    assert.equal(a.open, null)
    click('Basis')
    assert.equal($('SLMode').textContent, 'From fill')
    assert.equal($('Submit').disabled, false)
    send()
    assert.equal(a.open.stop, 20100 - 9 * side)
    assert.equal(a.open.target, 20100 + 10 * side)
  })
}

test('chart picking, cancellation, typed prices and distances are independent', (t) => {
  const { $, a, ui, change, click, send } = ticket(t)
  click('Limit')
  change('Price', 20090)
  click('Auto')
  assert.equal($('Auto')['aria-pressed'], 'true')
  click('TPPick')
  assert.deepEqual(ui.picking(), { symbol: 'MNQ', id: 'TP' })
  send()
  assert.equal(a.pending, null)
  ui.cancelPick()
  assert.equal(ui.levels().target, 20110)
  click('SLPick')
  ui.pick(20081.25)
  assert.equal($('SLAt').valueAsNumber, 20081.25)
  assert.equal($('SLPoints').valueAsNumber, 8.75)
  change('TPAt', 20108.25)
  change('Price', 20089)
  assert.equal(ui.levels().target, 20108.25)
  assert.equal(ui.levels().stop, 20081.25)
  change('TPPoints', 10)
  assert.equal(ui.levels().target, 20099)
  send()
  processBar(a, { symbol: 'MNQ', time: 120, open: 20085, low: 20085, high: 20085, close: 20085 })
  assert.equal(a.open.stop, 20081.25)
  assert.equal(a.open.target, 20095)
})

test('an unrelated quick ticket cannot inherit a stale drawing', (t) => {
  const { $, ui } = ticket(t)
  ui.preview({ side: 1, at: 20120, stop: 20118, target: 20130, kind: 'Market' })
  assert.equal($('Submit').disabled, true)
  ui.preview({ side: -1 })
  assert.equal($('Submit').disabled, false)
  assert.equal($('Plan').hidden, true)
  assert.equal($('Auto')['aria-pressed'], 'false')
  assert.equal(ui.levels(), null)
})

test('locked budget resizes wider drawings and blocks unaffordable stops before submit', (t) => {
  const { $, a, ui, click, change, send } = ticket(t, account({ classic: true, max: 50, fee: 0.6 }))
  const preview = (stop) => ui.preview({ side: 1, at: 20090, stop, target: 20110 })
  preview(20088)
  click('Risk')
  change('Budget', 100)
  assert.equal(+$('Qty').value, 19)
  preview(20070)
  assert.equal($('Risk')['aria-pressed'], 'true')
  assert.equal(+$('Budget').value, 100)
  assert.equal(+$('Qty').value, 2)
  assert.equal($('Loss').textContent, '$82.40')
  preview(20010)
  assert.equal($('Submit').disabled, true)
  send()
  assert.equal(a.pending, null)
  preview(20070)
  send()
  assert.equal(a.pending.qty, 2)
})
