import test from 'node:test'
import assert from 'node:assert/strict'
import { HistogramSeries, LineSeries } from 'lightweight-charts'
import { registerWeeklyHistory, weeklyData } from '../src/weekly-history.js'
import { attachFlowStudy, flowChoices, flowTitles, studyPoints } from '../src/flow-study.js'
import { createTape, tapeSettings } from '../src/tape-engine.js'
import { mountTape } from '../src/tape-flow.js'
import { mountFlow } from '../src/flow-panel.js'

const midnight = Date.UTC(2025, 2, 10) / 1000
const cash = midnight + 34200
const nextSession = midnight + 64800
const minute = (time, close, volume) => [
  time,
  10000,
  Math.max(10000, close),
  Math.min(10000, close),
  close,
  volume,
]
const minutes = weeklyData(
  registerWeeklyHistory({}, [
    minute(cash - 60, 9900, 40),
    minute(cash, 10025, 9),
    minute(cash + 60, 10000, 3),
    minute(cash + 180, 9975, 6),
    minute(cash + 240, 10025, 0),
    minute(cash + 300, 15000, 999),
    minute(nextSession, 11000, 12),
  ]),
).minutes
const input = (at, tape = {}, data = minutes) => ({
  s: { active: 'NQ', source: 'NQ-60', base: 60, tape: { scope: 'rth', ...tape } },
  symbol: 'NQ',
  now: () => at,
  feed(name) {
    assert.equal(name, 'NQ')
    return data
  },
  prints: true,
})
const palette = { gain: 'green', loss: 'red', accent: 'blue', axis: '#999999' }

test('NQ estimates consume the frozen minute feed only, including gaps, rewind and session changes', () => {
  const tape = createTape({ detail: () => assert.fail('NQ must never request MNQ seconds') })
  const read = (...args) => tape.footprint(input(...args))
  assert.match(read(cash - 60).status, /09:30/)
  const first = read(cash, { bar: 5 })
  assert.match(first.label, /NQ .*1m estimate/)
  assert.equal(first.frame, 60)
  assert.equal(first.recent, undefined)
  assert.equal(first.last, cash)
  assert.equal(first.ladder.price, 100.25)
  assert.equal(first.ladder.trades, null)
  assert.deepEqual(first.totals, { buy: 9, sell: 0, neutral: 0, volume: 9, delta: 9, trades: null })
  assert.match(tape.series({ ...input(cash), bar: 15 }).status, /whole-minute/)
  assert.match(read(cash, {}, null).status, /unavailable/)
  const gap = read(cash + 120)
  assert.equal(gap.observations, 2)
  assert.equal(gap.ladder.rows.length, 0)
  const grouped = read(cash + 180, { ladder: 'clusters' })
  assert.deepEqual(
    grouped.ladder.columns.map((c) => c.delta),
    [0, 0, -6],
  )
  const latest = read(cash + 240)
  assert.equal(latest.ladder.rows.length, 0)
  assert.deepEqual(
    latest.bars.map(({ time, cvd, cumVolume }) => [time, cvd, cumVolume]),
    [
      [cash, 9, 9],
      [cash + 60, 9, 12],
      [cash + 180, 3, 18],
    ],
  )
  assert.equal(latest.totals.neutral, 3)
  assert.equal(latest.totals.trades, null)
  assert.equal(latest.last, cash + 240)
  assert.equal(read(cash + 240, { minSize: 5 }).totals.volume, 15)
  assert.equal(read(cash + 240, { bar: 300 }).bars[0].delta, 3)
  assert.equal(read(nextSession, { scope: 'eth' }).bars[0].cumVolume, 12)
  assert.deepEqual(read(cash), first)
  const replacement = minutes.slice()
  replacement[11] = 77
  assert.equal(read(cash, {}, replacement).totals.volume, 77)
  assert.deepEqual(read(cash), first)
})

const trades = {
  sides: 'databento',
  text: [
    'ts_event,price,size,side,symbol',
    '2025-03-10T13:29:59.999999999Z,99,100,B,NQH5',
    '2025-03-10T13:30:00Z,100,6,B,NQH5',
    '2025-03-10T13:30:35Z,99.75,2,A,NQH5',
    '2025-03-10T13:30:59.999999999Z,100.25,2,N,NQH5',
    '2025-03-10T13:31:00Z,100.50,5,B,NQH5',
    '2025-03-10T13:32:00Z,99.50,8,A,NQH5',
    '2025-03-10T14:00:00Z,101,4,B,NQH5',
    '2025-03-10T20:00:00Z,115,300,A,NQH5',
    '2025-03-10T22:00:00Z,102,7,A,NQH5',
  ].join('\n'),
}
const signed = (at, options) => ({
  ...input(at, { source: 'NQ', ...options }),
  feed: () => assert.fail('CSV must not fall back to OHLCV'),
})

test('NQ CSV respects side, nanosecond cutoff, reset, filters and contract separation', async () => {
  const tape = createTape()
  const read = (...args) => tape.footprint(signed(...args))
  assert.match(read(cash).status, /Import/)
  await tape.restore('NQ', trades)
  await tape.restore('MNQ', { ...trades, text: trades.text.replaceAll('NQH5', 'MNQH5') })
  assert.match(read(cash, { source: 'MNQ' }).status, /Micro/)
  assert.deepEqual(read(cash, { source: 'MNQ' }).bars, [])
  const first = read(cash)
  assert.equal(first.estimated, false)
  assert.equal(first.label, 'NQ · Trade CSV')
  assert.equal(first.end, cash + 60)
  assert.equal(first.last, cash + 59)
  assert.equal(first.recent[0].nanos, 999999999)
  assert.equal(first.ladder.volume, 10)
  assert.equal(first.bars[0].tradeVwap, 100)
  assert.equal(first.bars[0].sellVwap, 99.75)
  assert.equal(first.bars[0].buyVwap, 100)
  assert.equal(read(cash, { bar: 1 }).bars.at(-1).time, cash + 59)
  assert.equal(read(cash + 60).bars.at(-1).buyVwap, (600 + 502.5) / 11)
  assert.equal(read(cash + 120, { minSize: 6 }).bars.at(-1).sellVwap, 99.5)
  const hour = read(cash + 1800, { scope: 'hour' }).bars[0]
  assert.deepEqual([hour.cvd, hour.cumVolume, hour.tradeVwap, hour.sellVwap], [4, 4, 101, null])
  assert.equal(read(midnight + 57600).totals.volume, 27)
  const next = read(nextSession, { scope: 'eth' }).bars[0]
  assert.deepEqual([next.cvd, next.cumVolume, next.tradeVwap, next.buyVwap], [-7, 7, 102, null])
  assert.deepEqual(read(cash), first)
  const reference = tape.series({ ...signed(cash), symbol: 'MNQ' })
  assert.match(reference.label, /separate/)
  assert.equal(reference.totals.volume, 10)
})

test('study values include neutral volume in percentages and skip missing chart timestamps', async () => {
  const tape = createTape()
  await tape.restore('NQ', trades)
  const { bars } = tape.series(signed(cash + 120))
  const rows = [{ time: cash }, { time: cash + 120 }]
  const points = (field, prices = rows) => studyPoints(prices, bars, field, palette, 'NQ')
  const expected = {
    delta: 4,
    cvd: 4,
    deltaPct: 40,
    buy: 6,
    sell: 2,
    buyPct: 60,
    sellPct: 20,
    volume: 10,
    cumVolume: 10,
    trades: 3,
    avgTrade: 10 / 3,
    tradeVwap: 100,
    buyVwap: 100,
    sellVwap: 99.75,
  }
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(points(key)[0].value, value, key)
    assert.deepEqual(
      points(key).map((p) => p.time),
      [cash, cash + 120],
    )
  }
  assert.equal(points('deltaPct')[1].color, palette.loss)
  assert.equal(points('buy')[0].color, palette.gain)
  assert.equal(points('sell')[0].color, palette.loss)
  assert.deepEqual(points('cumVolume', rows.slice(1)), [{ time: cash + 120, value: 23 }])
  assert.equal(points('cvd')[1].value, 1)
  assert.deepEqual(points('toString'), [])
  const empty = [{ time: cash, volume: 0, buy: 0, sell: 0, delta: 0, trades: 0 }]
  for (const field of ['avgTrade', 'buyPct', 'sellPct', 'deltaPct'])
    assert.deepEqual(studyPoints(rows, empty, field, palette), [])
  const btc = [
    { time: cash, volume: 0.1 },
    { time: cash + 120, volume: 0.2 },
  ]
  assert.equal(studyPoints(rows.slice(1), btc, 'cumVolume', palette, 'BTCUSDT')[0].value, 0.3)
})

test('CSV-only studies cannot survive a switch to an incompatible feed', () => {
  for (const symbol of ['NQ', 'MNQ']) {
    for (const study of Object.keys(flowTitles)) {
      const state = { active: symbol, tape: { source: symbol, study } }
      assert.equal(tapeSettings(state).study, study)
      state.tape.source = 'estimate'
      const unavailable = ['trades', 'avgTrade', 'tradeVwap', 'buyVwap', 'sellVwap'].includes(study)
      assert.equal(tapeSettings(state).study, unavailable ? 'off' : study)
    }
  }
  const csv = { tape: { source: 'NQ', study: 'buyVwap' } }
  assert.equal(tapeSettings(csv, 'MNQ').study, 'off')
  assert.equal(flowChoices(csv, 'MNQ').trades, 'Trade count')
  assert.equal(flowChoices(csv, 'BTCUSDT').avgTrade, 'Average trade size')
  assert.equal(flowChoices(csv, 'BTCUSDT').tradeVwap, undefined)
  assert.deepEqual(flowChoices(csv, 'MES'), {})
})

test('switching studies replaces one pane, charts VWAP on price and clears unavailable data', async (t) => {
  const tag = { dataset: {}, style: {}, remove() {} }
  const original = globalThis.document
  globalThis.document = { createElement: () => tag }
  t.after(() => {
    if (original) globalThis.document = original
    else delete globalThis.document
  })
  const el = { dataset: {}, append() {}, getBoundingClientRect: () => ({ top: 10 }) }
  const tape = createTape()
  await tape.restore('NQ', trades)
  let plot
  const chart = {
    panes: () => [{ getStretchFactor: () => 1, setStretchFactor: (n) => assert.equal(n, 1) }],
    removeSeries(old) {
      assert.equal(old, plot)
      plot = null
    },
    addSeries(type, options, pane) {
      assert.ok(!plot)
      plot = {
        type,
        options,
        pane,
        setData(points) {
          this.points = points
        },
        applyOptions(data) {
          Object.assign(this.options, data)
        },
        createPriceLine(line) {
          this.zero = line.price
        },
        getPane: () => ({
          setStretchFactor: () => assert.notEqual(pane, 0),
          getHTMLElement: () => ({
            getBoundingClientRect: () => ({ top: 110, bottom: 380 }),
          }),
        }),
      }
      return plot
    },
  }
  let cursor = cash
  const { s, symbol, feed } = input(cash, { study: 'deltaPct' })
  const view = attachFlowStudy(chart, el, { tape, now: () => cursor, feed }, s, symbol)
  const draw = () => view.update([{ time: cash }], 60, palette)
  draw()
  assert.equal(plot.type, HistogramSeries)
  assert.equal(plot.zero, 0)
  assert.equal(plot.pane, 1)
  assert.equal(tag.dataset.source, 'estimate')
  assert.match(tag.textContent, /NQ · 1m estimate.*100%/)
  assert.equal(plot.options.priceFormat.formatter(1 / 3), '0.33%')
  s.tape.source = 'NQ'
  draw()
  assert.equal(tag.dataset.source, 'NQ')
  assert.equal(tag.dataset.value, '40')
  assert.equal(+tag.dataset.last, cash)
  assert.match(tag.textContent, /NQ · Trade CSV.*40%/)
  cursor = cash + 180
  view.update([{ time: cash }, { time: cursor }], 60, palette)
  assert.match(tag.textContent, /Last 40% · 09:30 ET/)
  cursor = cash
  s.tape.study = 'cumVolume'
  draw()
  assert.equal(plot.type, LineSeries)
  assert.equal(plot.pane, 1)
  assert.equal(tag.dataset.value, '10')
  s.tape.study = 'sellVwap'
  draw()
  assert.equal(el.dataset.tapeStudy, 'sellVwap')
  assert.equal(plot.type, LineSeries)
  assert.equal(plot.pane, 0)
  assert.equal(plot.options.color, palette.loss)
  assert.deepEqual(plot.points, [{ time: cash, value: 99.75 }])
  await tape.replace('NQ', null)
  draw()
  assert.deepEqual(plot.points, [])
  assert.equal(tag.dataset.value, '')
  assert.match(tag.textContent, /Import/)
  s.tape.source = 'estimate'
  draw()
  assert.equal(tag.hidden, true)
  assert.equal(tag.dataset.last, undefined)
  assert.equal(plot, null)
  assert.equal(el.dataset.tapeStudy, undefined)
  view.destroy()
})

test('the Profile shortcut focuses the NQ selector and enforces the active source capabilities', async (t) => {
  const original = globalThis.ResizeObserver
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  t.after(() => {
    if (original) globalThis.ResizeObserver = original
    else delete globalThis.ResizeObserver
  })
  const nodes = new Map()
  const find = (key) => {
    if (!nodes.has(key))
      nodes.set(key, {
        firstChild: {},
        style: {},
        dataset: {},
        classList: { toggle() {} },
        setAttribute() {},
        checkValidity: () => true,
        parentNode: { firstChild: {} },
        querySelector: find,
        replaceChildren() {},
      })
    return nodes.get(key)
  }
  find('.tf-scroll').firstElementChild = { style: {}, firstElementChild: { style: {} } }
  find('.tf-ratio').children = [{ style: {} }, { style: {} }]
  const root = { querySelector: find, querySelectorAll: () => [] }
  const host = find('[data-tape]')
  const el = (host.firstElementChild = { ...root })
  const study = find('[data-tape="study"]')
  let focused = false
  study.focus = () => {
    focused = true
  }
  const args = input(cash, { study: 'deltaPct' })
  args.s.chartStudies = { NQ: { flow: { hidden: true, width: 3 } } }
  const tape = createTape()
  await tape.restore('NQ', trades)
  const update = mountFlow(root, {
    ...args,
    tape: (container) => mountTape(container, { ...args, tape }),
  })
  assert.match(root.innerHTML, /data-studies/)
  root.onclick({ target: { closest: () => ({ dataset: { studies: '' } }) } })
  assert.equal(focused, true)
  assert.equal(study.value, 'deltaPct')
  assert.ok(host.innerHTML.indexOf('data-tape="study"') < host.innerHTML.indexOf('tf-grid'))
  assert.doesNotMatch(host.innerHTML, /value="MNQ"/)
  assert.match(find('.tf-origin').textContent, /NQ · 1m estimate · London Strategic Edge/)
  assert.match(find('.tf-coverage').textContent, /1 of 1 minutes/)
  assert.equal(find('[value="5"]').disabled, true)
  assert.equal(find('[value=avgTrade]').disabled, true)
  assert.equal(find('[value=tradeVwap]').disabled, true)
  const change = (key, value) =>
    el.onchange({
      target: { dataset: { tape: key }, value, checkValidity: () => true },
    })
  change('source', 'NQ')
  assert.match(find('.tf-origin').textContent, /NQH5 · Signed CSV/)
  assert.doesNotMatch(find('.tf-origin').textContent, /Separate/)
  assert.equal(find('[value="5"]').disabled, false)
  assert.equal(find('[value=avgTrade]').disabled, false)
  assert.equal(find('[value=tradeVwap]').disabled, false)
  change('bar', '5')
  change('study', 'tradeVwap')
  assert.deepEqual(args.s.chartStudies.NQ.flow, { hidden: false, width: 3 })
  assert.equal(args.s.tape.study, 'tradeVwap')
  change('source', 'estimate')
  assert.equal(args.s.tape.bar, 60)
  assert.equal(args.s.tape.study, 'off')
  update.destroy()
  assert.equal(el.onchange, null)
})
