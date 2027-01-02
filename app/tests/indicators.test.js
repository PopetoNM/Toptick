import { catalog } from '../src/studies/catalog.js'
import { runner } from '../src/studies/stream.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { calculator, compileFormula } from '../src/formula.js'
import { createIndicators, getIndicators, indicatorCount } from '../src/indicators.js'

const bar = (close, i) => ({
  time: i * 60,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: i + 1,
})
function plot(code, closes) {
  const step = compileFormula('plot(' + code + ')')
  return closes.map(bar).map((b) => step(b))
}
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' != ' + y)

test('moving averages, population bands and channels use only the last revealed window', () => {
  const closes = [2, 4, 6, 8, 10]
  assert.deepEqual(plot('ta.ema(close, 3)', closes), [2, 3, 4.5, 6.25, 8.125])
  assert.deepEqual(plot('ta.sma(close, 3)', closes), [NaN, NaN, 4, 6, 8])
  assert.deepEqual(plot('ta.sma(low, 1)', closes), [1, 3, 5, 7, 9])
  const bb = calculator({ type: 'bb', source: 'close', period: 2, deviations: 2 })
  const channel = calculator({ type: 'donchian', period: 2 })
  assert.deepEqual(
    closes.map(bar).map((b) => bb(b, true)),
    [
      [NaN, NaN, NaN],
      [3, 5, 1],
      [5, 7, 3],
      [7, 9, 5],
      [9, 11, 7],
    ],
  )
  assert.deepEqual(
    closes
      .map(bar)
      .map((b) => channel(b, true))
      .at(-1),
    [9, 11, 7],
  )
  near(plot('ta.stdev(close, 2)', [21000, 21000.25])[1], 0.125)
})

test('RSI and ATR use Wilder seeding, handle flat prices and include overnight gaps', () => {
  const rsi = plot('ta.rsi(close, 3)', [10, 12, 11, 14, 12])
  assert.ok(rsi.slice(0, 3).every(Number.isNaN))
  near(rsi[3], (100 * 5) / 6)
  near(rsi[4], (100 * 5) / 9)
  assert.deepEqual(plot('ta.rsi(close, 2)', [3, 3, 3, 2]), [NaN, NaN, 50, 0])
  assert.deepEqual(plot('ta.atr(2)', [10, 15, 14]), [NaN, 4, 3])
})

test('MACD returns histogram, fast-minus-slow line and signal EMA', () => {
  const step = calculator({ type: 'macd', source: 'close', fast: 1, slow: 3, signal: 3 })
  assert.deepEqual(
    [10, 14, 12].map(bar).map((b) => step(b, true)),
    [
      [0, 0, 0],
      [1, 2, 1],
      [-0.5, 0, 0.5],
    ],
  )
})

test('session VWAP uses actual volume and resets at 18:00 ET even on a zero-volume bar', () => {
  const read = compileFormula('plot(ta.vwap(hlc3))')
  const rows = [
    { ...bar(100, 0), time: 64700 },
    { ...bar(104, 2), time: 64730 },
    { ...bar(200, 1), time: 64750, volume: 0 },
    { ...bar(201, 1), time: 64800, volume: 0 },
    { ...bar(205, 2), time: 64860 },
    { ...bar(209, 2), time: 86400 },
  ]
  assert.deepEqual(
    rows.map((b) => read(b)),
    [100, 103, 103, NaN, 205, 207],
  )
})

test('the offline grammar handles nested calls, precedence, warm-up and undefined results', () => {
  assert.deepEqual(plot('ta.sma(ta.ema(close, 3), 2)', [2, 4, 5]), [NaN, 2.5, 3.5])
  assert.deepEqual(plot('-math.abs(low - high) + 2 * (close + .5)', [3, 4]), [5, 7])
  assert.deepEqual(plot('close / 2 / 3 - 1 - 1', [12]), [0])
  assert.deepEqual(plot('ta.sma(1 / close, 2)', [1, 0, 2, 4]), [NaN, NaN, NaN, 0.375])
  assert.deepEqual(plot('ta.highest(high, 2) - ta.lowest(low, 2)', [5, 3, 2]), [NaN, 4, 3])
})

test('formulas cannot access the tape, JavaScript, or unbounded lengths', () => {
  for (const bad of [
    '',
    'close',
    'plot(close[-1])',
    'plot(ta.sma(close, -1))',
    'plot(ta.sma(close, 2.5))',
    'plot(ta.ema(close, 0))',
    'plot(ta.atr(1001))',
    'plot(ta.rsi(close, volume))',
    'plot(ta.sma(close, 3, high))',
    'plot(close) plot(high)',
    'plot(close);fetch("/")',
    'plot(globalThis)',
    'plot(close.constructor)',
    'plot(ta.__proto__)',
    'plot(toString)',
    'plot(ta.constructor(close, 5))',
    'plot(alert(1))',
    'plot(1 ** 2)',
    'plot(ta.sma(close, 4)',
    'plot(' + '-'.repeat(100) + '1)',
    'plot(' + ' '.repeat(320) + '1)',
  ])
    assert.throws(() => compileFormula(bad), Error, bad)
})

// Model the v5 API contract, including replacement of the most recent point
// and automatic removal of an emptied indicator pane.
function chartStub() {
  function pane() {
    return {
      series: [],
      weight: 1,
      preserve: false,
      preserveEmptyPane() {
        return this.preserve
      },
      setPreserveEmptyPane(value) {
        this.preserve = value
      },
      setStretchFactor(value) {
        this.weight = value
      },
      getStretchFactor() {
        return this.weight
      },
    }
  }
  const panes = [pane()]
  return {
    panes: () => panes,
    addSeries(definition, options, index) {
      const area = (panes[index] ??= pane())
      const series = {
        type: definition.type,
        options,
        area,
        data: [],
        levels: [],
        resets: 0,
        createPriceLine({ price }) {
          this.levels.push(price)
        },
        priceScale() {
          return { applyOptions() {} }
        },
        setData(rows) {
          this.resets++
          this.data = rows.slice()
        },
        update(point) {
          const time = this.data.at(-1)?.time
          if (time === point.time) this.data.pop()
          else assert.ok(time == null || time < point.time, 'attempted to write to the past')
          this.data.push(point)
        },
      }
      area.series.push(series)
      return series
    },
    removeSeries(series) {
      const p = series.area,
        index = p.series.indexOf(series)
      assert.notEqual(index, -1)
      p.series.splice(index, 1)
      if (!p.series.length && !p.preserve) panes.splice(panes.indexOf(p), 1)
    },
  }
}
const palette = {
  amber: '#884400',
  up: '#009900',
  down: '#ee2200',
  accent: '#2244cc',
  axis: '#333333',
  gain: '#11cc88',
  loss: '#cc2233',
}

test('legacy flags survive edits on one symbol and duplicate mounts are idempotent', () => {
  const chart = chartStub()
  const s = { ema: true, volume: true }
  const api = createIndicators(chart, 'MNQ', s)
  assert.equal(api, createIndicators(chart, 'MNQ', s))
  const rows = [10, 31].map(bar)
  api.update(rows, 60, palette)
  api.update(rows, 60, palette)
  const { series } = chart.panes()[0]
  assert.equal(series.length, 2)
  assert.equal(series[0].data[1].value, 12)
  assert.equal(series[0].options.color, palette.amber)
  assert.equal(series[1].type, 'Histogram')
  assert.equal(series[1].data[1].value, 2)
  s.indicators = { MNQ: [] }
  api.update(rows, 60, palette)
  assert.equal(series.length, 0)
  assert.equal(indicatorCount(s, 'MNQ'), 0)
  assert.deepEqual(getIndicators(s, 'MES'), [{ type: 'ema' }, { type: 'volume' }])
  api.destroy()
  api.destroy()
  assert.equal(chart.panes()[0].preserveEmptyPane(), false)
})

test('oscillators use independent scales, histograms and guides without obscuring price', () => {
  const chart = chartStub()
  const s = {
    indicators: {
      MNQ: [
        { type: 'sma', source: 'high', width: 3, color: '#789abc', period: 2 },
        { type: 'rsi' },
        { type: 'macd' },
        { type: 'atr' },
        { type: 'custom', formula: 'plot(bad)' },
      ],
    },
  }
  const api = createIndicators(chart, 'MNQ', s)
  const rows = [10, 11, 12].map(bar)
  api.update(rows, 60, palette)
  const panes = chart.panes()
  assert.equal(panes.length, 4)
  assert.ok(panes[0].weight / panes.reduce((sum, p) => sum + p.weight, 0) > 0.6)
  const [sma] = panes[0].series
  assert.equal(sma.options.color, '#789abc')
  assert.equal(sma.options.lineWidth, 3)
  assert.deepEqual(sma.data, [{ time: 0 }, { time: 60, value: 11.5 }, { time: 120, value: 12.5 }])
  assert.deepEqual(panes[1].series[0].levels, [30, 70])
  assert.deepEqual(
    panes[2].series.map((t) => t.type),
    ['Histogram', 'Line', 'Line'],
  )
  assert.deepEqual(panes[2].series[1].levels, [0])
  s.indicators.MNQ.splice(1, 2)
  api.update(rows, 60, palette)
  assert.equal(panes.length, 2)
  assert.equal(panes[1].series[0].options.title, 'ATR 14')
  api.destroy()
  assert.equal(panes.length, 1)
})

test('partial candle updates, compaction, rewind, timeframe and data reset keep replay causal', () => {
  const chart = chartStub()
  const s = {
    indicators: {
      MNQ: [
        { type: 'vwap' },
        { type: 'ema', period: 3 },
        { type: 'custom', pane: true, formula: 'plot(ta.sma(close, 2))' },
      ],
    },
  }
  const api = createIndicators(chart, 'MNQ', s)
  const rows = [4, 6, 999].map(bar)
  api.update(rows, 60, palette)
  const [vwap, ema] = chart.panes()[0].series
  const sma = chart.panes()[1].series[0]
  rows[2] = bar(8, 2)
  api.update(rows, 60, palette)
  assert.equal(ema.data[2].value, 6.5)
  assert.equal(sma.data[2].value, 7)
  assert.equal(ema.resets, 1)
  rows.push(bar(10, 3))
  api.update(rows, 60, palette)
  assert.equal(vwap.data.at(-1).value, 8)
  assert.equal(ema.data.at(-1).value, 8.25)
  assert.equal(sma.data.at(-1).value, 9)
  api.update(rows.slice(1).concat(bar(12, 4)), 60, palette)
  near(vwap.data.at(-1).value, 140 / 15)
  assert.equal(ema.data[0].time, 60)
  assert.equal(ema.data.at(-1).value, 10.125)
  api.update(rows.slice(0, 2), 60, palette)
  assert.deepEqual(
    ema.data.map((d) => d.value),
    [4, 5],
  )
  near(vwap.data.at(-1).value, 16 / 3)
  api.update(rows, 300, palette)
  assert.equal(ema.resets, 4)
  api.update([], 300, palette)
  for (const series of [vwap, ema, sma]) assert.deepEqual(series.data, [])
})

test('hiding studies returns all pane space to price, then restores the saved settings', () => {
  const chart = chartStub()
  const s = {
    dayColors: { accent: '#2255aa' },
    indicators: { MNQ: [{ type: 'sma', period: 2 }, { type: 'rsi' }] },
  }
  const api = createIndicators(chart, 'MNQ', s)
  const rows = [1, 2, 3].map(bar)
  api.update(rows, 60)
  assert.equal(chart.panes()[0].series[0].options.color, '#2255aa')
  s.hideStudies = true
  api.update([], 60)
  assert.equal(chart.panes().length, 1)
  assert.equal(chart.panes()[0].series.length, 0)
  assert.equal(indicatorCount(s, 'MNQ'), 2)
  s.hideStudies = false
  api.update(rows, 60)
  assert.equal(chart.panes().length, 2)
  assert.equal(chart.panes()[0].series[0].data.at(-1).value, 2.5)
  api.destroy()
})

test('SMT reads the paired feed on demand and respects filters, configured colors and global hide', () => {
  const chart = chartStub()
  const item = { type: 'smt', marks: 100000, up: '#ab1234', visibility: { minutes: false } }
  const state = { base: 1, indicators: { MNQ: [item] } }
  const frames = []
  const api = createIndicators(chart, 'MNQ', state, {
    now: () => 180,
    paired: (tf) => {
      frames.push(tf)
      return []
    },
  })
  api.update([1, 2].map(bar), 60, palette)
  assert.deepEqual(frames, [])
  api.update([1, 2].map(bar), 10, palette)
  assert.deepEqual(frames, [10])
  const [{ spec, events }] = api.overlays
  assert.deepEqual(events, [])
  assert.equal(spec.marks, 8)
  assert.equal(spec.up, '#ab1234')
  assert.equal(spec.down, palette.loss)
  state.hideStudies = true
  api.update([], 10, palette)
  assert.deepEqual(api.overlays, [])
  assert.deepEqual(frames, [10])
  api.destroy()
})

test('Supertrend breaks at flips and Stoch RSI uses a single bounded lower pane', () => {
  const chart = chartStub()
  const s = {
    indicators: { MNQ: [{ type: 'supertrend', period: 2, factor: 1 }, { type: 'stochrsi' }] },
  }
  const api = createIndicators(chart, 'MNQ', s)
  const rows = [10, 10, 12, 11, 15, 14, 10].map(bar)
  for (let i = 2; i <= rows.length; i++) api.update(rows.slice(0, i), 60, palette)
  const [up, down] = chart.panes()[0].series
  assert.equal(down.data[3].color, 'transparent')
  assert.equal(up.data[5].color, 'transparent')
  assert.equal(up.data[4].value, 11.375)
  assert.equal(down.data[6].value, 13.90625)
  api.update([...rows.slice(0, 6), bar(15, 6)], 60, palette)
  assert.equal(up.data[5].color, undefined)
  assert.equal(chart.panes().length, 2)
  const [k, d] = chart.panes()[1].series
  assert.deepEqual(k.levels, [20, 80])
  assert.deepEqual(k.options.autoscaleInfoProvider().priceRange, { minValue: 0, maxValue: 100 })
  assert.equal(d.options.color, palette.amber)
  api.destroy()
})

test('all catalog plots mount with correct styles, replay, replace, rewind and detach cleanly', () => {
  const rows = Array.from({ length: 130 }, (_, i) =>
    bar(12345 + Math.sin(0.21 * i) * 10 + Math.cos(0.8 * i) * 3 + (i % 3), i),
  )
  const snapshot = rows.slice(0, 125)
  const preview = [...snapshot, bar(700, 125)]
  for (const [type, def] of Object.entries(catalog)) {
    const chart = chartStub()
    const state = { indicators: { MNQ: [{ type }] } }
    const api = createIndicators(chart, 'MNQ', state)
    api.update(preview, 60, palette)
    const area = chart.panes()[def.pane ? 1 : 0]
    assert.equal(area.series.length, def.study.lines?.length ?? 1, type)
    for (const plot of area.series) {
      assert.equal(plot.type, def.study.histogram ? 'Histogram' : 'Line', type)
      assert.match(plot.options.color, /^#[a-f0-9]{6}$/i, type)
      if (!def.study.histogram) assert.equal(plot.options.lineWidth, 1, type)
    }
    const step = runner(def.study)
    const outputs = rows.map((b) => step(b))
    const verify = (pos) => {
      for (const [j, plot] of area.series.entries()) {
        const value = outputs[pos][j]
        assert.equal(plot.data.length, pos + 1, type)
        assert.equal(plot.data.at(-1).value, Number.isFinite(value) ? value : undefined, type)
      }
    }
    api.update(rows, 60, palette)
    verify(129)
    api.update(snapshot, 60, palette)
    verify(124)
    api.destroy()
    assert.equal(chart.panes().length, 1, type)
    assert.equal(chart.panes()[0].series.length, 0, type)
  }
})

test('comparisons align unequal history, update live, clear missing readings and rewind', () => {
  const chart = chartStub()
  const item = { type: 'lib-paired-relative' }
  const state = { indicators: { MNQ: [item] } }
  const rows = [10, 20, 30, 40].map(bar)
  let peer = [bar(5, -1), bar(3, 2), bar(100, 4)]
  const api = createIndicators(chart, 'MNQ', state, {
    paired: (tf) => {
      assert.equal(tf, 60)
      return peer
    },
  })
  api.update(rows.slice(0, 3), 60, palette)
  const series = chart.panes()[1].series[0]
  const read = () => series.data.map((v) => v.value)
  assert.deepEqual(read(), [undefined, undefined, 10])
  assert.equal(api.status(item), '')
  peer = [bar(100, 4)]
  api.update(rows.slice(0, 3), 60, palette)
  assert.deepEqual(read(), [undefined, undefined, undefined])
  assert.equal(api.status(item), 'Needs paired bars')
  peer = [bar(2, 2), bar(2, 3)]
  api.update(rows, 60, palette)
  assert.deepEqual(read(), [undefined, undefined, 15, 20])
  api.update(rows.slice(0, 2), 60, palette)
  assert.deepEqual(read(), [undefined, undefined])
  api.destroy()
})
