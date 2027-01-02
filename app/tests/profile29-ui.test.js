import test from 'node:test'
import assert from 'node:assert/strict'
import { createLiveProfile, liveOptions, sessionPreset } from '../src/live-flow.js'
import { liveMarkup, tpoColumns, tpoRow } from '../src/flow-chart.js'
import { flowSettings, buildProfile, maxColumns } from '../src/orderflow.js'
import { profileMarkup, profileControls, readFlow } from '../src/profile-ui.js'
import { mountFlow } from '../src/flow-panel.js'

const sources = [
  {
    step: 1,
    data: Int32Array.from([
      0, 10000, 10025, 10000, 10025, 10, 60, 10025, 10100, 10025, 10100, 20, 180, 10100, 10125,
      10100, 10125, 10,
    ]),
  },
]
const range = { start: 0, end: 181 }
const opts = liveOptions('MNQ', { ...sessionPreset('MNQ'), block: 1, rows: 1, tpoLayout: 'split' })
const profile = createLiveProfile()(sources, range, opts)

function context(width = 900) {
  const svg = (tag, attrs, children = '') =>
    '<' +
    tag +
    ' ' +
    Object.entries(attrs)
      .map(([k, v]) => k + '="' + v + '"')
      .join(' ') +
    '>' +
    children +
    '</' +
    tag +
    '>'
  return {
    palette: { ink: '#1a233f', amber: '#9a5911', axis: '#545b6e', bg: '#ffffff' },
    width,
    height: 500,
    spacing: () => 25,
    indexOf: (t) => t,
    xAt: (n) => 200 + n * 2,
    yAt: (p) => 260 - (p - 100) * 80,
    svg,
    stroke: () => '',
    line: () => '',
    handle: () => '',
    box: () => '',
    text: (_x, _y, value) => String(value),
  }
}

test('split letters preserve skipped columns, both anchor directions read left to right, narrow rows use blocks', () => {
  const row = profile.rows[4]
  assert.deepEqual(row.periods, [1, 3])
  assert.equal(row.letters, 'BD')
  for (const right of [false, true]) {
    const draw = (tpoLayout, height = 14) => {
      const columns = tpoColumns(profile, { tpoLayout }, profile.tpo.max, 240)
      return tpoRow(row, columns, {
        ...context(),
        right,
        x: 100,
        a: 0,
        b: height,
        fade: 0.8,
        color: '#112233',
        letters: true,
        latest: true,
      })
    }
    const coords = (s) =>
      s
        .match(/class="flow-letters" x="([^"]+)"/)[1]
        .split(' ')
        .map(Number)
    const split = draw('split')
    assert.match(split, />BD<\/text>/)
    assert.match(split, /data-latest="3"/)
    const [b, d] = coords(split)
    assert.equal(d - b, 28)
    const [m, n] = coords(draw('merged'))
    assert.equal(n - m, 14)
    assert.doesNotMatch(draw('split', 3), /flow-letters/)
    assert.match(draw('split', 3), /<path /)
  }
  assert.equal(tpoColumns({ latestBlock: maxColumns }, opts, 2, 900).split, false)
})

test('chart/anchored TPO expose IB, single prints and levels, with prior RTH markers in the open price lane', () => {
  const p = { ...profile, priorRth: profile }
  for (const width of [180, 380, 900]) {
    const chart = liveMarkup(p, opts, context(width))
    assert.doesNotMatch(chart, /NaN|Infinity|undefined/)
    assert.match(chart, /data-ib-high="101"/)
    assert.match(chart, /data-single="true"/)
    assert.match(chart, /data-level="tPOC"/)
    assert.match(chart, /data-prior-rth="POC"/)
    assert.match(chart, /data-tpo-layout="split"/)
    assert.match(chart, /pointer-events="none"/)
  }
  assert.doesNotMatch(liveMarkup(p, { ...opts, priorRth: false }, context()), /data-prior-rth="/)
  const d = {
    type: 'tpo',
    symbol: 'MNQ',
    a: { t: 0 },
    b: { t: 180 },
    flow: { ...opts, mode: 'letters' },
  }
  const settings = flowSettings(d)
  const fixed = buildProfile(sources, range, d.type, settings, 60)
  const markup = profileMarkup(fixed, d, settings, context())
  assert.match(markup, /data-level="POC"/)
  assert.match(markup, /data-ib="true"/)
  assert.match(markup, /data-single="true"/)
  assert.match(markup, />BD<\/text>/)
  assert.doesNotMatch(markup, /NaN|Infinity|undefined/)
})

test('drawing controls round trip the calculation method, overnight and time layout', () => {
  const controls = {
    select: (k, _name, items) => k + items.map((x) => x[0]).join(' '),
    check: () => '',
    color: () => '',
    field: () => '',
  }
  const html = profileControls('sessiontpo', controls, 'MNQ').inputs
  assert.match(html, /flow-methodlegacy sierra sierra2/)
  assert.match(html, /flow-sessions?.*overnight/)
  assert.match(html, /flow-tpoLayoutmerged split/)
  const fields = {
    'flow-session': 'overnight',
    'flow-method': 'sierra2',
    'flow-tpoLayout': 'split',
  }
  const form = { elements: { namedItem: (k) => (fields[k] ? { value: fields[k] } : null) } }
  const settings = readFlow(form, { type: 'sessiontpo', symbol: 'MNQ' })
  assert.deepEqual(
    [settings.method, settings.session, settings.tpoLayout],
    ['sierra2', 'overnight', 'split'],
  )
})

// A lightweight, browser-free panel fixture. Drives the same events used by
// app.js. The tape owns its own container and can have unrelated controls.
function desk(symbol, tape, saved = {}, changed = () => {}) {
  const values = {},
    elements = {}
  const s = { base: 1, orderFlow: { [symbol]: saved } }
  const root = {
    querySelector(key) {
      return (elements[key] ??= {
        firstChild: {},
        style: {},
        textContent: '',
        innerHTML: '',
        scrollTop: 0,
        scrollLeft: 0,
        clientHeight: 100,
        children: Array.from({ length: 50 }, (_, i) => ({
          offsetTop: 23 * i,
          clientHeight: 23,
          classList: { add() {}, remove() {} },
        })),
        contains: (target) => target.insideTape,
        replaceChildren() {
          this.innerHTML = ''
        },
      })
    },
    querySelectorAll(key) {
      if (key !== '[data-value]') return []
      return Array.from(
        this.innerHTML.matchAll(/data-value="(\w+)"/g),
        ([, value]) => (values[value] = { dataset: { value } }),
      )
    },
  }
  const update = mountFlow(root, { symbol, s, now: () => 180, tape, changed })
  const tab = (tab) => root.onclick({ target: { closest: () => ({ dataset: { tab } }) } })
  const change = (flow, value) =>
    root.onchange({ target: { dataset: { flow }, value, checkValidity: () => true } })
  return { root, values, elements, tab, change, update, s }
}

test('Trades is injection-only on futures and BTC, refreshes independently and disposes once per mount', () => {
  for (const symbol of ['MNQ', 'MES', 'BTCUSDT']) {
    let calls = 0,
      mounts = 0,
      destroys = 0
    const { root, tab, update, elements } = desk(
      symbol,
      (el) => {
        assert.equal(el.innerHTML, '')
        el.innerHTML = 'tape'
        mounts++
        const frame = () => calls++
        frame.destroy = () => destroys++
        return frame
      },
      { vp: false, tpo: false },
    )
    assert.match(root.innerHTML, /data-tab="Trades"/)
    assert.equal(mounts, 0)
    tab('Trades')
    tab('Trades')
    assert.deepEqual([mounts, calls], [1, 0])
    update(null, 'Studies hidden')
    update(null, 'Studies hidden')
    assert.equal(elements['.flow-status'].hidden, true)
    update(profile)
    update(profile)
    assert.equal(calls, 4)
    root.onclick({ target: { insideTape: true, closest: () => ({ dataset: { tab: 'Profile' } }) } })
    assert.equal(destroys, 0)
    tab('Profile')
    assert.equal(destroys, 1)
    assert.equal(elements['[data-tape]'].innerHTML, '')
    update(profile)
    assert.equal(calls, 4)
    tab('Trades')
    update.destroy()
    update.destroy()
    update(null)
    assert.deepEqual([mounts, calls, destroys], [2, 4, 2])
    assert.equal(root.onclick, null)
  }
  assert.doesNotMatch(
    desk('EURUSD', () => {}).root.innerHTML,
    /data-tab="Trades"|composite|priorRth/,
  )
  assert.doesNotMatch(desk('MNQ').root.innerHTML, /data-tab="Trades"/)
})

test('preset and composite controls stay local to the panel, ladder exposes split letters, prior levels and IB', () => {
  const { root, values, elements, tab, update, change, s } = desk('MNQ', null, opts)
  update({ ...profile, priorRth: profile })
  assert.equal(values.priorvpprice.textContent, values.vpprice.textContent)
  assert.match(values.tpocoverage.textContent, /%$/)
  assert.equal(values.ib.textContent, '101.00 / 100.00')
  tab('Ladder')
  const book = elements['.flow-book']
  assert.match(book.innerHTML, / B <mark>D<\/mark>/)
  assert.match(book.innerHTML, /single/)
  assert.match(book.innerHTML, /in-ib/)
  assert.match(root.innerHTML, /value="year"/)
  assert.match(root.innerHTML, /id="live-mergeDays".*min="2" max="15"/)
  change('preset', 'composite')
  assert.equal(s.orderFlow.MNQ.mergeDays, 3)
  assert.equal(elements['[for=live-mergeDays]'].hidden, false)
  change('mergeDays', '15')
  assert.equal(s.orderFlow.MNQ.mergeDays, 15)
  change('preset', 'overnight')
  assert.equal(s.orderFlow.MNQ.scope, 'overnight')
  assert.equal(elements['[for=live-mergeDays]'].hidden, true)
  assert.equal(s.orderFlow.MNQ.priorRth, true)
})
