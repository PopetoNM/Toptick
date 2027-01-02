import test from 'node:test'
import assert from 'node:assert/strict'
import { createTape, mountTape } from '../src/tape-flow.js'

function panelFixture() {
  const elements = new Map()
  const body = { dataset: {}, style: {} }
  const page = { firstElementChild: body, style: {} }
  const scroll = { firstElementChild: page, scrollTop: 0, clientHeight: 230 }
  elements.set('.tf-scroll', scroll)
  elements.set('.tf-ratio', { children: [{ style: {} }, { style: {} }] })
  const stats = [{}, {}, {}, {}]
  const tabs = ['Footprint', 'Bars', 'Prints', 'Settings'].map((tfTab) => ({
    dataset: { tfTab },
    setAttribute() {},
  }))
  const field = (k) => find('[data-tape="' + k + '"]')
  function find(sel) {
    if (!elements.has(sel))
      elements.set(sel, {
        dataset: { tape: sel.match(/data-tape="(\w+)"/)?.[1] },
        setAttribute() {},
        checkValidity: () => true,
        parentNode: { firstChild: {} },
        classList: { toggle() {} },
        querySelector: find,
      })
    return elements.get(sel)
  }
  field('target').value = 'NQ'
  field('sides').value = 'standard'
  field('zone').value = 'ET'
  const el = {
    querySelector: find,
    querySelectorAll: (sel) => (sel === '[data-tf-tab]' ? tabs : stats),
  }
  const root = { firstElementChild: el }
  const click = (dataset) => el.onclick({ target: { closest: () => ({ dataset }) } })
  const change = (k, v) => {
    const target = field(k)
    target.value = v
    el.onchange({ target })
  }
  return { root, el, find, field, stats, tabs, body, click, change }
}

test('mount, source switching, file input, save, chart options, pinned bars, rewind and teardown', async (t) => {
  const original = globalThis.ResizeObserver
  let disconnected = false
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {
      disconnected = true
    }
  }
  t.after(() => {
    if (original) globalThis.ResizeObserver = original
    else delete globalThis.ResizeObserver
  })
  const at = Date.UTC(2025, 2, 10, 9, 30) / 1000
  let current = at
  const mock = panelFixture()
  const { root, el, find, stats, tabs, body, click, change } = mock
  const s = { base: 1, hideStudies: true }
  const writes = []
  const tape = createTape({ save: async (...args) => writes.push(args) })
  const data = Int32Array.of(at, 10000, 10025, 10000, 10025, 14)
  const update = mountTape(root, { s, symbol: 'MNQ', tape, now: () => current, feed: () => data })
  assert.match(root.innerHTML, /type="file"/)
  assert.match(find('.tf-origin').textContent, /Alltra synthetic/)
  assert.match(body.innerHTML, /100\.25/)
  assert.deepEqual(
    stats.map((v) => v.textContent),
    ['+14', '+14', '14', '—'],
  )
  assert.equal(tabs[2].hidden, true)
  change('ladder', 'clusters')
  assert.match(body.innerHTML, /cluster-cell peak/)
  assert.match(body.innerHTML, /100\.25/)
  assert.match(body.innerHTML, /Up 14/)
  change('ladder', 'bar')
  change('source', 'NQ')
  assert.match(find('.tf-status').textContent, /Import/)
  assert.equal(find('.tf-import').hidden, false)
  assert.equal(body.innerHTML, '')
  change('sides', 'databento')
  assert.equal(mock.field('zone').value, 'UTC')
  const text =
    'ts_event,price,size,side,symbol\n' +
    '2025-03-10T13:30:00.999999999Z,20340,2,B,NQH5\n' +
    '2025-03-10T13:31:00Z,20339.75,9,A,NQH5'
  const file = find('input[type=file]')
  file.files = [{ text: async () => text, name: '<img src=untrusted>.csv' }]
  el.onchange({ target: file })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(file.value, '')
  assert.deepEqual(writes, [
    ['NQ', { name: file.files[0].name, text, zone: 'UTC', sides: 'databento' }],
  ])
  assert.match(find('.tf-filename').textContent, /img src=untrusted/)
  assert.equal(find('.tf-filename').innerHTML, undefined)
  assert.match(find('.tf-origin').textContent, /NQH5/)
  assert.equal(find('.tf-import').hidden, true)
  assert.deepEqual(
    stats.map((v) => v.textContent),
    ['+2', '+2', '2', '1'],
  )
  assert.equal(tabs[2].hidden, false)
  click({ tfTab: 'Prints' })
  assert.match(body.innerHTML, /09:30:00\.999999999/)
  assert.doesNotMatch(body.innerHTML, /20,339\.75/)
  current += 60
  update()
  assert.match(body.innerHTML, /20,339\.75/)
  change('study', 'trades')
  assert.equal(s.tape.study, 'trades')
  assert.equal(s.hideStudies, false)
  click({ tfTab: 'Bars' })
  assert.match(body.innerHTML, /data-tf-time/)
  click({ tfTime: String(at) })
  assert.match(body.innerHTML, /20,340\.00/)
  assert.doesNotMatch(body.innerHTML, /20,339\.75/)
  click({ tf: 'last' })
  assert.match(body.innerHTML, /20,339\.75/)
  current = at
  update()
  assert.doesNotMatch(body.innerHTML, /20,339\.75/)
  click({ tf: 'import' })
  file.files = [{ text: async () => text.replaceAll('NQH5', 'MNQH5'), name: 'wrong.csv' }]
  el.onchange({ target: file })
  await new Promise((resolve) => setImmediate(resolve))
  assert.match(find('.tf-report').textContent, /Expected only NQ/)
  assert.equal(writes.length, 1)
  assert.match(body.innerHTML, /20,340\.00/)
  click({ tf: 'remove' })
  assert.equal(writes.length, 1)
  click({ tf: 'remove' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(writes.at(-1), ['NQ', null])
  assert.equal(body.innerHTML, '')
  change('source', 'estimate')
  assert.equal(s.tape.study, 'off')
  assert.match(body.innerHTML, /100\.25/)
  update.destroy()
  assert.ok(disconnected)
  assert.equal(el.onchange, null)
  assert.equal(el.onclick, null)
})

test('NQ-1 panel offers prints, subminute bars and CSV switching with explicit tick-rule labels', async (t) => {
  const { window, ResizeObserver } = globalThis
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  const at = Date.UTC(2025, 2, 10, 9, 30) / 1000
  const raw = Int32Array.of(at, 10, 10000, 3, at, 999999999, 10025, 4, at + 1, 0, 10500, 60)
  const lseTicks = { postMessage: async () => Buffer.from(raw.buffer).toString('base64') }
  globalThis.window = { webkit: { messageHandlers: { lseTicks } } }
  t.after(() => {
    if (ResizeObserver) globalThis.ResizeObserver = ResizeObserver
    else delete globalThis.ResizeObserver
    if (window) globalThis.window = window
    else delete globalThis.window
  })
  const { root, find, field, stats, tabs, body, click, change } = panelFixture()
  const s = { source: 'NQ-1', base: 1, tape: { scope: 'rth' } }
  const tape = createTape()
  await tape.restore('NQ', { text: 'timestamp,price,qty,side\n2025-03-10 09:30:00,120,8,SELL' })
  const update = mountTape(root, { s, symbol: 'NQ', now: () => at, tape })
  assert.match(root.innerHTML, /value="lse"/)
  assert.doesNotMatch(root.innerHTML, /1m estimate/)
  assert.match(find('.tf-status').textContent, /Loading/)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(field('source').value, 'lse')
  assert.match(
    find('.tf-origin').textContent,
    /London Strategic Edge.*09:30:00 ET.*tick-rule estimates/,
  )
  assert.doesNotMatch(find('.tf-origin').textContent, /signed|CME|Yahoo/i)
  assert.match(find('.tf-coverage').textContent, /2 trades/)
  assert.match(find('.tf-explain').textContent, /no aggressor side/)
  assert.match(find('.tf-columns').innerHTML, /Sell\*.*Buy\*.*Δ\*/)
  assert.match(find('.tf-guide').textContent, /\* Tick-rule estimate/)
  assert.match(find('[value=buyVwap]').textContent, /Tick-rule estimate/)
  assert.equal(find('[value=trades]').disabled, false)
  assert.equal(find('[value="1"]').disabled, false)
  assert.deepEqual(
    stats.map((v) => v.textContent),
    ['+4', '+4', '7', '2'],
  )
  change('bar', '1')
  change('study', 'tradeVwap')
  assert.equal(s.tape.bar, 1)
  assert.equal(s.tape.study, 'tradeVwap')
  assert.equal(tabs[2].hidden, false)
  click({ tfTab: 'Prints' })
  assert.match(find('.tf-columns').innerHTML, /Side\*/)
  assert.match(body.innerHTML, /09:30:00\.999999999.*tick-rule estimate/)
  assert.doesNotMatch(body.innerHTML, /105\.00/)
  change('source', 'NQ')
  assert.doesNotMatch(find('.tf-guide').textContent, /Tick-rule/)
  assert.match(find('.tf-origin').textContent, /Signed CSV/)
  assert.doesNotMatch(find('[value=buyVwap]').textContent, /estimate/)
  assert.match(body.innerHTML, /120\.00/)
  assert.equal(stats[0].textContent, '-8')
  change('source', 'lse')
  assert.equal(find('.tf-import').hidden, true)
  assert.equal(field('target').value, 'NQ')
  assert.match(body.innerHTML, /100\.25/)
  assert.doesNotMatch(body.innerHTML, /120\.00/)
  update.destroy()
})

test('oversized input is rejected before reading, and closing a pending picker leaves the old file alone', async (t) => {
  const prior = globalThis.ResizeObserver
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  t.after(() => (prior ? (globalThis.ResizeObserver = prior) : delete globalThis.ResizeObserver))
  const { root, el, find } = panelFixture()
  const tape = createTape({ save: async () => assert.fail('Unexpected write') })
  const at = Date.UTC(2025, 2, 10, 9, 30) / 1000
  const update = mountTape(root, {
    s: { base: 1 },
    symbol: 'MNQ',
    tape,
    now: () => at,
    feed: () => Int32Array.of(at, 10000, 10025, 10000, 10025, 14),
  })
  const file = find('input[type=file]')
  let reads = 0
  file.files = [
    {
      size: 128 * 1024 * 1024 + 1,
      text() {
        reads++
      },
    },
  ]
  el.onchange({ target: file })
  assert.equal(reads, 0)
  assert.match(find('.tf-report').textContent, /128 MiB/)
  assert.equal(find('fieldset').disabled, false)
  let finish
  const pending = new Promise((resolve) => {
    finish = resolve
  })
  let replaced = false
  tape.replace = async () => {
    replaced = true
  }
  file.files = [{ size: 10, text: () => pending }]
  el.onchange({ target: file })
  update.destroy()
  finish('ignored')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(replaced, false)
})
