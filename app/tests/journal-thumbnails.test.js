import test from 'node:test'
import assert from 'node:assert/strict'
import { previewCandles, previewSvg, watchPreviews } from '../src/journal-charts.js'
import { account, amend, executeMarket } from '../src/engine.js'
import { recordTrades } from '../src/journal.js'
import { lseCredit } from '../src/markets.js'

const trade = { symbol: 'MNQ', entry: 100, exit: 102, start: 60, end: 120, dir: 1 }
const preview = {
  step: 60,
  entry: 1,
  candles: [
    { time: 0, open: 99, high: 101, low: 98, close: 100 },
    { time: 60, open: 100, high: 101, low: 99, close: 100.5 },
    { time: 120, open: 100.5, high: 103, low: 99.5, close: 102 },
  ],
}

function zone(svg, name) {
  const match = svg.match(new RegExp(`<rect data-zone="${name}"[^>]+>`))
  assert.ok(match, name)
  const [x, y, width, height] = [...match[0].matchAll(/(?:x|y|width|height)="([\d.]+)"/g)].map(
    (m) => Number(m[1]),
  )
  assert.ok(x > 0 && width > 0 && x + width < 498)
  assert.ok(y > 0 && height > 0 && y + height < 200)
  return { x, y, width, height }
}

for (const dir of [1, -1]) {
  test(`${dir > 0 ? 'Long' : 'Short'} keeps the original bracket, entry fill and actual exit independent`, () => {
    const initialStop = 100 - 5 * dir
    const initialTarget = 100 + 10 * dir
    const t = {
      ...trade,
      dir,
      entry: 100.5,
      stop: 100,
      target: 105,
      sl: 1,
      tp: 3,
      journal: { entryPrice: 100, initialStop, initialTarget },
    }
    const svg = previewSvg(t, preview)
    assert.match(svg, /data-kind="Taken"/)
    assert.match(svg, /data-fill="Entry" data-price="100"/)
    assert.match(svg, /data-fill="Exit" data-price="102"/)
    assert.ok(svg.includes(`data-level="TP" data-price="${initialTarget}"`))
    assert.ok(svg.includes(`data-level="SL" data-price="${initialStop}"`))
    const risk = zone(svg, 'risk')
    const reward = zone(svg, 'reward')
    assert.equal(risk.x, reward.x)
    assert.equal(risk.width, reward.width)
    assert.ok(Math.abs(reward.height / risk.height - 2) < 0.001)
    assert.equal(risk.y > reward.y, dir > 0)
    assert.equal(risk.y < reward.y, dir < 0)
    assert.doesNotMatch(svg, /data-planned|NaN|undefined|Infinity/)
  })
}

test('a saved trade still shows the original levels after a scale-in, amendment and partial exit', () => {
  const symbol = 'MNQ'
  const a = account({ symbol, classic: true })
  const item = { account: a, base: 60, source: 'MNQ-60', drawings: [] }
  const order = { symbol, dir: 1, qty: 1, entryView: { tf: 60 } }
  executeMarket(a, { ...order, sl: 5, tp: 10 }, 100, 60)
  recordTrades(item, item, {})
  executeMarket(a, { ...order, sl: 3, tp: 5 }, 101, 90)
  amend(a, 102, 101, 0)
  executeMarket(a, { ...order, dir: -1 }, 102, 120)
  recordTrades(item, item, {})
  const saved = JSON.parse(JSON.stringify(a.trades[0]))
  assert.equal(saved.stop, 101)
  assert.equal(saved.target, null)
  assert.equal(saved.entry, 100.5)
  const svg = previewSvg(saved, preview)
  assert.match(svg, /data-level="SL" data-price="95"/)
  assert.match(svg, /data-level="TP" data-price="110"/)
  assert.match(svg, /data-fill="Entry" data-price="100"/)
  assert.match(svg, /data-fill="Exit" data-price="102"/)
})

test('older records use saved absolute prices or original distances including pinned order prices', () => {
  const plain = previewSvg({ ...trade, stop: 95, target: 110 }, preview)
  const distances = previewSvg({ ...trade, sl: 5, tp: 10, stop: 100, target: null }, preview)
  assert.equal(plain, distances)
  const pinned = previewSvg({ ...trade, limit: 101, fixedSL: true, sl: 5, tp: 10 }, preview)
  assert.match(pinned, /data-level="SL" data-price="96"/)
  assert.match(pinned, /data-level="TP" data-price="110"/)
  const scaled = previewSvg({ ...trade, entry: 100.125, sl: 5, stop: 94 }, preview)
  assert.match(scaled, /data-level="SL" data-price="94"/)
})

test('there is no synthetic opposite side, stop from a loss, or risk from a profitable trailing stop', () => {
  const noStop = previewSvg(
    { ...trade, target: 110, exit: 94, why: 'Stop', stop: null, sl: 0 },
    preview,
  )
  assert.match(noStop, /data-zone="reward"/)
  assert.match(noStop, /No saved SL/)
  assert.doesNotMatch(noStop, /data-zone="risk"|data-level="SL"/)
  const noTarget = previewSvg({ ...trade, stop: 95, tp: 0, target: NaN }, preview)
  assert.match(noTarget, /data-zone="risk"/)
  assert.match(noTarget, /No saved TP/)
  assert.doesNotMatch(noTarget, /data-zone="reward"|data-level="TP"/)
  const trailed = previewSvg({ ...trade, stop: 101, target: 0 }, preview)
  assert.match(trailed, /data-level="SL" data-price="101"/)
  assert.doesNotMatch(trailed, /data-zone=/)
  const empty = previewSvg({ symbol: 'MNQ', start: 0, end: 0 }, null)
  assert.match(empty, /No candles/)
  assert.doesNotMatch(empty, /data-fill|data-level|data-zone|NaN|Infinity|undefined/)
})

test('Faded previews stop at the decision, stay visibly planned and never show fills', () => {
  const t = { ...trade, stop: 95, target: 110 }
  const p = { ...preview, planned: true }
  const svg = previewSvg(t, p)
  assert.equal(svg, previewSvg(t, { ...p, candles: p.candles.slice(0, 2) }))
  assert.match(svg, /data-kind="Faded"/)
  for (const name of ['TP', 'Plan', 'SL']) assert.ok(svg.includes(`data-planned="${name}"`))
  assert.match(svg, /data-zone="risk"[^>]+stroke-dasharray=/)
  assert.doesNotMatch(svg, /data-fill|Exit|Taken/)
  const pending = previewSvg({ ...t, status: 'pending' }, p)
  assert.match(pending, /data-kind="Plan"/)
  assert.doesNotMatch(pending, /Faded/)
})

test('same-print, break-even and overlapping exit levels get separate bounded labels', () => {
  const p = { candles: preview.candles.slice(0, 1), step: 60, entry: 0 }
  for (const exit of [100, 100.25, 99.75, 110]) {
    const svg = previewSvg({ ...trade, start: 0, end: 0, stop: 99.75, target: 100.25, exit }, p)
    zone(svg, 'risk')
    zone(svg, 'reward')
    const tops = [...svg.matchAll(/<rect x="332" y="([\d.]+)"/g)].map((m) => Number(m[1]))
    assert.equal(tops.length, 4)
    assert.ok(tops[0] > 0 && tops.at(-1) + 24 < 181)
    for (let i = 1; i < tops.length; i++) assert.ok(tops[i] - tops[i - 1] >= 24)
    assert.match(svg, /data-fill="Entry"/)
    assert.match(svg, /data-fill="Exit"/)
  }
})

test('dense tapes retain wick extremes, exclude every print after exit and do not mutate saved bars', () => {
  const t = { ...trade, start: 15, end: 130, journal: { tf: 1 } }
  const feed = Array.from({ length: 131 }, (_, i) => [
    i,
    10000,
    i === 55 ? 12500 : 10200,
    i === 56 ? 8000 : 9900,
    10100,
    1,
  ]).flat()
  const data = previewCandles(t, 1, feed)
  const snapshot = structuredClone(data)
  const svg = previewSvg(t, data)
  assert.deepEqual(data, snapshot)
  assert.match(svg, /1s · grouped/)
  assert.match(svg, / 20V168"/)
  assert.doesNotMatch(svg, / x="-|NaN|Infinity/)
  feed.push(131, 90000, 90000, 90000, 90000, 1)
  assert.equal(previewSvg(t, previewCandles(t, 1, feed)), svg)
  assert.equal(previewCandles(t, 1, null), null)
})

test('chart follows current colors by default, dark is explicit, simplified mode retains only fills', () => {
  const chart = { dark: true, nightColors: { bg: '#141318', up: '#33ffff' }, showWicks: false }
  const t = { ...trade, stop: 95, target: 110, journal: { chart, source: 'NQ-1' } }
  const dark = previewSvg(t, preview, chart, { previewTheme: 'dark' })
  assert.match(dark, /fill="#151719"/)
  assert.match(dark, /stroke="#282c30"/)
  assert.ok(dark.includes(lseCredit))
  assert.equal(dark, previewSvg(t, preview, {}, { previewTheme: 'dark', levels: true }))
  const custom = previewSvg(t, preview, chart, { previewTheme: 'chart' })
  assert.equal(previewSvg(t, preview, chart), custom)
  assert.match(custom, /fill="#141318"/)
  assert.match(custom, /fill="#33ffff"/)
  assert.doesNotMatch(custom, /stroke-width="1.45"/)
  const light = previewSvg(t, preview, {}, { previewTheme: 'light', levels: false })
  assert.match(light, /fill="#fafbfc"/)
  assert.match(light, /data-fill="Exit"/)
  assert.doesNotMatch(light, /data-level=|data-zone=/)
  assert.equal(
    light,
    previewSvg(
      { ...t, stop: 10, target: 200 },
      preview,
      {},
      { previewTheme: 'light', levels: false },
    ),
  )
})

test('lazy previews apply appearance even when the local candles no longer cover the trade', (ctx) => {
  const nodes = [0, 1].map((i) => ({ dataset: { preview: String(i) }, isConnected: true }))
  const root = { querySelector() {}, querySelectorAll: () => nodes }
  const trades = [60, 420].map((time) => ({
    ...trade,
    start: time,
    end: time,
    stop: 95,
    journal: { bars: [60, 10000, 10200, 9900, 10100, 1] },
  }))
  const item = { base: 60, account: { trades } }
  const original = globalThis.IntersectionObserver
  ctx.after(() => {
    if (original) globalThis.IntersectionObserver = original
    else delete globalThis.IntersectionObserver
  })
  let notify
  globalThis.IntersectionObserver = class {
    constructor(fn) {
      notify = fn
    }
    observe() {}
    disconnect() {}
  }
  const dispose = watchPreviews(root, item, {}, { previewTheme: 'light', levels: false })
  notify(nodes.map((target) => ({ target, isIntersecting: true })))
  dispose()
  assert.doesNotMatch(nodes[0].innerHTML, /No candles/)
  assert.match(nodes[1].innerHTML, /No candles/)
  for (const node of nodes) {
    assert.match(node.innerHTML, /fill="#fafbfc"/)
    assert.match(node.innerHTML, /data-fill="Entry"/)
    assert.doesNotMatch(node.innerHTML, /data-level=|data-zone=/)
  }
})
