import test from 'node:test'
import assert from 'node:assert/strict'
import { executeMarket } from '../src/engine.js'
import { makeSession } from '../src/session-store.js'
import { entryView } from '../src/journal-context.js'
import { recordTrades } from '../src/journal.js'
import { markFaded, recordPlan } from '../src/journal-position.js'
import { setupChart, setupRows } from '../src/journal-setup.js'
import { previewCandles, previewSvg, reviewFrame, setupSvg } from '../src/journal-charts.js'
import { reviewState } from '../src/review.js'
import { light, night, paletteFor } from '../src/preferences.js'
import { appearance, changePreference, stylesPanel } from '../src/workspace-settings.js'

function recordedSession() {
  const item = makeSession('NQ-60', 120, { classic: true, cash: 10000 })
  item.tf.NQ = 60
  item.dark = true
  item.nightColors = { bg: '#191c27', up: '#eeffff' }
  item.gridV = true
  item.showWicks = item.borders = false
  const feed = Int32Array.from([
    0, 10000, 10200, 9800, 10100, 1, 60, 10100, 10300, 9900, 10000, 2, 120, 10000, 10300, 9900,
    10200, 3,
  ])
  const order = { symbol: 'NQ', dir: 1, qty: 1, sl: 5, tp: 10, entryView: entryView(item, 'NQ') }
  executeMarket(item.account, order, 100, 60)
  recordTrades(item, item, { NQ: feed })
  executeMarket(item.account, { ...order, dir: -1 }, 102, 120)
  recordTrades(item, item, { NQ: feed })
  const drawing = {
    type: 'long',
    symbol: 'NQ',
    a: { t: 60, v: 100 },
    b: { t: 180, v: 95 },
    reward: 10,
  }
  recordPlan(item, { ...drawing, planId: 'plan' }, 120, item, feed)
  markFaded(item, { ...drawing, planId: 'fade' }, 120, item, feed)
  item.tf.NQ = 900
  return JSON.parse(JSON.stringify(item))
}

function review(item, trade, look) {
  const { base, source } = trade.journal
  const frame = reviewFrame(trade, base, item.tf[trade.symbol])
  return reviewState(item, trade.symbol, source, base, frame, look, trade)
}

test('Follow chart is selected for unset, reset and unknown preferences', () => {
  for (const prefs of [undefined, null, {}, { previewTheme: null }, { previewTheme: 'invalid' }]) {
    assert.equal(appearance(prefs).previewTheme, 'chart')
    assert.match(
      stylesPanel(prefs),
      /aria-pressed="true" data-pref="previewTheme" data-option="chart"/,
    )
  }
  const prefs = { previewTheme: 'light' }
  changePreference(prefs, 'reset')
  assert.equal(prefs.previewTheme, 'chart')
})

test('taken, planned and faded charts follow current session colors while preserving the original trade', () => {
  const item = recordedSession()
  item.dark = item.gridV = false
  item.borders = item.showWicks = item.gridH = true
  item.dayColors = {
    bg: '#fcf6ef',
    up: '#2d856b',
    down: '#844316',
    wickUp: '#145463',
    wickDown: '#891238',
    borderUp: '#126732',
    borderDown: '#562017',
    axis: '#453a31',
    grid: '#f1ded6',
  }
  const original = structuredClone(item)
  const [trade] = item.account.trades
  const candles = previewCandles(trade, item.base, trade.journal.bars)
  const { plans, faded } = setupRows(item)
  for (const row of [trade, plans[0], faded[0]]) {
    assert.equal(row.journal.chart.nightColors.bg, '#191c27')
    const taken = row === trade
    const svg = taken ? previewSvg(trade, candles, item) : setupSvg(row, item, appearance())
    assert.match(svg, /data-frame="60"/)
    assert.match(svg, /width="498" height="200" fill="#fcf6ef"/)
    assert.match(svg, /d="M0 36H305M0 76H305M0 116H305M0 156H305" stroke="#f1ded6"/)
    assert.match(svg, /fill="#2d856b" stroke="#126732"/)
    assert.match(svg, /fill="#844316" stroke="#562017"/)
    assert.match(svg, /stroke="#145463" stroke-width="1.45"/)
    assert.match(svg, /stroke="#891238" stroke-width="1.45"/)
    assert.match(svg, /fill="#453a31">[^<]*1m/)
    assert.doesNotMatch(svg, /#191c27|#eeffff/)
    assert.match(svg, /data-level="TP" data-price="110"/)
    assert.match(svg, /data-level="SL" data-price="95"/)
    if (taken) {
      assert.match(svg, /data-fill="Entry"/)
      assert.match(svg, /data-fill="Exit"/)
      assert.doesNotMatch(svg, /data-planned=/)
    } else {
      assert.match(svg, /data-zone="risk"[^>]+stroke-dasharray=/)
      assert.match(svg, /data-planned="Plan"/)
      assert.doesNotMatch(svg, /data-fill=/)
    }
    const state = review(item, taken ? row : setupChart(row))
    assert.deepEqual(paletteFor(state), paletteFor(item))
    assert.equal(state.tf.NQ, 60)
    for (const key of ['gridH', 'gridV', 'showWicks', 'borders'])
      assert.equal(state[key], item[key])
  }
  assert.deepEqual(item, original)
})

test('a same-mode edit and a full reset both replace the snapshot, including hollow candles and grid visibility', () => {
  const item = recordedSession()
  const [trade] = item.account.trades
  const candles = previewCandles(trade, item.base, trade.journal.bars)
  item.candleStyle = 'hollow'
  item.nightColors = { bg: '#10151c', borderUp: '#86c1fb' }
  const svg = previewSvg(trade, candles, item, { previewTheme: 'chart' })
  assert.match(svg, /fill="#10151c" stroke="#86c1fb"/)
  assert.match(svg, /M61 0V200/)
  assert.doesNotMatch(svg, /stroke-width="1.45"|M0 36H|#191c27/)
  const reset = makeSession('NQ-60', 120)
  assert.match(previewSvg(trade, candles, reset), /fill="#ffffff"/)
  assert.deepEqual(paletteFor(review(reset, trade)), light)
})

test('manual light and dark journal themes survive saving and override chart styles everywhere', () => {
  const item = recordedSession()
  const [trade] = item.account.trades
  const candles = previewCandles(trade, item.base, trade.journal.bars)
  const [plan] = setupRows(item).plans
  const prefs = { levels: false }
  for (const [theme, bg, up] of [
    ['light', '#fafbfc', '#068269'],
    ['dark', '#151719', '#69dfbc'],
  ]) {
    assert.ok(changePreference(prefs, 'previewTheme', theme))
    const look = appearance(JSON.parse(JSON.stringify(prefs)))
    for (const svg of [previewSvg(trade, candles, item, look), setupSvg(plan, item, look)]) {
      assert.ok(svg.includes(`height="200" fill="${bg}"`))
      assert.ok(svg.includes(`fill="${up}" stroke="none"`))
      assert.match(svg, /stroke-width="1.45"/)
      assert.doesNotMatch(svg, /data-level=|data-zone=/)
    }
    const state = review(item, trade, look)
    assert.equal(paletteFor(state).bg, bg)
    assert.equal(paletteFor(state).up, up)
    assert.equal(state.showWicks, true)
    assert.equal(state.borders, false)
  }
})

test('unreadable labels use contrasting chart colors without altering saved preferences', () => {
  const item = recordedSession()
  const [trade] = item.account.trades
  for (const [bg, fallback] of [
    ['#ffffff', light],
    ['#000000', night],
  ]) {
    const keys = ['axis', 'ink', 'gain', 'loss', 'amber']
    item.nightColors = Object.freeze({ bg, ...Object.fromEntries(keys.map((key) => [key, bg])) })
    const state = review(item, trade)
    const p = paletteFor(state)
    const svg = previewSvg(trade, null, item)
    for (const key of keys) {
      assert.equal(p[key], fallback[key])
      assert.ok(svg.includes(`fill="${fallback[key]}"`))
    }
    assert.equal(p.bg, bg)
    assert.equal(p.up, night.up)
    assert.equal(item.nightColors.axis, bg)
  }
})
