import test from 'node:test'
import assert from 'node:assert/strict'
import { mountGrind } from '../src/grind.js'

function chartWindow() {
  const view = new EventTarget()
  const chip = {
    hidden: true,
    lastElementChild: {},
    dataset: {},
    setAttribute() {},
    toggleAttribute() {},
    style: { setProperty() {} },
  }
  let interval
  view.setInterval = (fn) => {
    interval = fn
    return 42
  }
  view.clearInterval = (id) => {
    assert.equal(id, 42)
    interval = null
  }
  const doc = Object.assign(new EventTarget(), {
    defaultView: view,
    focused: true,
    hidden: false,
    hasFocus: () => doc.focused,
    getElementById: (id) => (id === 'grindTimer' ? chip : null),
    querySelector: (q) => (q === 'dialog[open]' ? doc.modal : null),
  })
  return { doc, view, chip, tick: () => interval?.() }
}

function setup(t) {
  const main = chartWindow()
  globalThis.window = main.view
  globalThis.document = main.doc
  let time = +new Date(2026, 11, 31, 23, 59, 55)
  let id = null
  const db = { last: 'one', items: [{ id: 'one', name: 'London' }], dashboard: { compact: true } }
  const saves = []
  const grind = mountGrind({
    db,
    session: () => id,
    save: () => saves.push(JSON.parse(JSON.stringify(db))),
    now: () => time,
  })
  t.after(() => {
    grind.dispose()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    ...main,
    grind,
    db,
    saves,
    advance(ms) {
      time += ms
      main.tick()
    },
    replay(next) {
      id = next
      grind.sync()
    },
  }
}

test('mount is passive in Sessions and chart events flush metadata without editing the replay', (t) => {
  const { db, doc, view, chip, saves, grind, replay, advance } = setup(t)
  const before = structuredClone(db)
  const html = grind.panel()
  assert.match(html, /Backtesting today/)
  assert.match(html, /Last 7 days/)
  assert.match(html, /All time/)
  assert.equal((html.match(/role="img"/g) ?? []).length, 7)
  assert.match(html, /aria-haspopup="dialog"/)
  advance(1000)
  assert.equal(chip.hidden, true)
  assert.deepEqual(db, before)
  assert.equal(saves.length, 0)
  replay('one')
  advance(2500)
  assert.equal(chip.lastElementChild.textContent, '00:02')
  assert.equal(chip.dataset.state, 'Tracking')
  doc.focused = false
  view.dispatchEvent(new Event('blur'))
  assert.equal(chip.dataset.state, 'Paused')
  assert.equal(saves.at(-1).grind.sessions.one, 2500)
  advance(3000)
  doc.focused = true
  view.dispatchEvent(new Event('focus'))
  advance(1500)
  assert.equal(chip.lastElementChild.textContent, '00:01')
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  advance(7500)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  advance(2000)
  doc.modal = { open: true }
  grind.sync()
  advance(3000)
  doc.modal.open = false
  grind.sync()
  advance(1000)
  replay(null)
  advance(7000)
  assert.equal(grind.sessionLabel('one'), '7s')
  assert.equal(saves.at(-1).grind.sessions.one, 7000)
  assert.deepEqual(saves.at(-1).items, before.items)
  assert.deepEqual(saves.at(-1).dashboard, before.dashboard)
})

test('synced windows share one heartbeat through focus handoff and detachment', (t) => {
  const { grind, doc, view, saves, replay, advance, chip } = setup(t)
  const peer = chartWindow()
  replay('one')
  grind.attach(peer.doc)
  advance(3000)
  assert.equal(peer.chip.title, chip.title)
  assert.equal(grind.sessionLabel('one'), '3s')
  doc.focused = false
  view.dispatchEvent(new Event('blur'))
  advance(2000)
  peer.doc.hidden = true
  peer.doc.dispatchEvent(new Event('visibilitychange'))
  advance(3000)
  assert.equal(chip.dataset.state, 'Paused')
  assert.equal(grind.sessionLabel('one'), '5s')
  peer.doc.hidden = false
  peer.doc.dispatchEvent(new Event('visibilitychange'))
  advance(1000)
  grind.attach(null)
  advance(2000)
  assert.equal(grind.sessionLabel('one'), '6s')
  doc.focused = true
  view.dispatchEvent(new Event('focus'))
  advance(1500)
  peer.view.dispatchEvent(new Event('pagehide'))
  assert.equal(chip.dataset.state, 'Tracking')
  view.dispatchEvent(new Event('pagehide'))
  assert.equal(saves.at(-1).grind.sessions.one, 7500)
})
