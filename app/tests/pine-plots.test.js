import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinePlots } from '../src/pine-plots.js'

const bar = (i) => ({
  time: 1700000000 + 60 * i + (i > 1 ? 3600 : 0),
  open: 100 + i,
  close: 101 + i,
  low: 99 + i,
  high: 102 + i,
  volume: 10,
})
const rows = [0, 1, 2, 3, 4].map(bar)
const blue = '#2244cc',
  red = '#ee4455',
  tint = '#11224444'
const plot = (style, values, extra = {}) => ({
  title: style,
  style,
  values,
  color: blue,
  linewidth: 2,
  ...extra,
})
const study = (...plots) => ({ title: 'Test', overlay: false, plots })

// v5 removes an empty pane, filters whitespace before rendering and exposes
// logical indices (not Unix timestamps) to custom series.
function setup() {
  const panes = []
  function append() {
    const pane = {
      series: [],
      weight: 1,
      paneIndex: () => panes.indexOf(pane),
      getStretchFactor: () => pane.weight,
      setStretchFactor: (n) => (pane.weight = n),
    }
    panes.push(pane)
    return pane
  }
  const main = append()
  const chart = {
    panes: () => panes,
    addCustomSeries(view, options, index) {
      const pane = panes[index] || append()
      assert.equal(pane.paneIndex(), index)
      const series = {
        view,
        options,
        data: [],
        resets: 0,
        updates: [],
        getPane: () => pane,
        priceScale: () => ({ applyOptions: (o) => (pane.scale = o) }),
        applyOptions: (o) => Object.assign(options, o),
        setData(points) {
          this.data = points.slice()
          this.resets++
        },
        update(point, historical) {
          const last = this.data.at(-1)?.time
          if (historical) {
            assert.ok(point.time < last)
            assert.ok(!view.isWhitespace(this.data[point.index]))
            assert.ok(!view.isWhitespace(point))
          } else assert.ok(last == null || point.time >= last)
          this.updates.push([point.index, historical])
          this.data[point.index] = point
        },
      }
      pane.series.push(series)
      return series
    },
    removeSeries(series) {
      const pane = series.getPane()
      const i = pane.series.indexOf(series)
      assert.notEqual(i, -1)
      pane.series.splice(i, 1)
      if (!pane.series.length && pane !== main) panes.splice(pane.paneIndex(), 1)
    },
  }
  const api = createPinePlots(chart)
  return { api, main, panes, append, chart }
}

// Capture the geometry sent to canvas, including the two unprojected neighbours.
function paint({ view, data }, from = 0, to = data.length) {
  const events = []
  const context = new Proxy(
    {},
    {
      get(target, key) {
        return (...args) => {
          if (key === 'measureText') return { width: args[0].length * 6 }
          assert.ok(
            args.every((a) => typeof a !== 'number' || Number.isFinite(a)),
            key + ' received invalid coordinates',
          )
          events.push([key, ...args])
        }
      },
      set(target, key, value) {
        events.push([key, value])
        return true
      },
    },
  )
  const bars = data
    .filter((d) => !view.isWhitespace(d))
    .map(({ index, time, color, ...other }, i) => ({
      time: index,
      x: i >= from && i < to ? 5 + index * 10 : NaN,
      originalData: { index, ...other },
      barColor: color,
    }))
  view.update({ bars, barSpacing: 10, visibleRange: { from, to: Math.min(bars.length, to) } })
  view.renderer().draw(
    {
      useMediaCoordinateSpace: (draw) => draw({ context, mediaSize: { width: 80, height: 200 } }),
    },
    (v) => 150 - v,
  )
  return (...keys) => events.filter(([key]) => keys.includes(key))
}

test('two instances keep their panes and user-resized heights through reorders, edits and removal', () => {
  const { chart, main, append, panes, api } = setup()
  const builtin = append()
  const other = createPinePlots(chart)
  const result = study(plot('line', [1, 2, 3, 4, 5]), plot('plotchar', [1], { forceOverlay: true }))
  api.update(result, rows)
  other.update(result, rows)
  assert.equal(panes.length, 4)
  assert.equal(main.series.length, 2)
  const [a, b] = panes.slice(2)
  const [original] = a.series
  a.setStretchFactor(0.17)
  panes.splice(1, 1)
  panes.reverse()
  result.plots[0].linewidth = 4
  result.plots.push(plot('hline', [5, 5, 5, 5, 5]))
  api.update(result, rows)
  assert.equal(original, a.series[0])
  assert.equal(a.weight, 0.17)
  assert.equal(builtin.weight, 1)
  assert.equal(b.series.length, 1)
  api.destroy()
  api.destroy()
  api.update(result, rows)
  assert.deepEqual(panes, [b, main])
  assert.equal(main.series.length, 1)
  other.update({ ...result, overlay: true }, rows)
  assert.deepEqual(panes, [main])
  assert.equal(main.series.length, 1)
  other.destroy()
  assert.equal(main.series.length, 0)
})

test('offsets move values and colors by revealed bars across session gaps and clip both ends', () => {
  const { api, panes } = setup()
  api.update(
    study(
      plot('line', [10, 20, 30, 40, 50], { offset: 1, colors: [red, null, blue, tint, red] }),
      plot('cross', [0, 1, 2, 3, 4], { offset: -2 }),
      plot('line', [null, NaN, Infinity, -Infinity, Number.MAX_VALUE]),
    ),
    rows,
  )
  const [series] = panes[1].series
  assert.deepEqual(
    series.data.map((d) => d.time),
    rows.map((r) => r.time),
  )
  assert.deepEqual(
    series.data.map((d) => d.values),
    [
      [null, 2, null],
      [10, 3, null],
      [20, 4, null],
      [30, null, null],
      [40, null, null],
    ],
  )
  assert.deepEqual(
    series.data.map((d) => d.colors[0]),
    [blue, red, blue, blue, tint],
  )
  assert.deepEqual(series.view.priceValueBuilder(series.data[1]), [3, 10, 10])
  assert.deepEqual(series.view.priceValueBuilder(series.data[4]), [40, 40, 40])
})

test('streaming skips identical frames, replays a changed tail, and clears historical whitespace safely', () => {
  const { api, panes } = setup()
  const values = [1, 2, 3, 4],
    prices = rows.slice(0, 4)
  const result = study(plot('line', values, { offset: -1 }))
  api.update(result, prices)
  const [s] = panes[1].series
  api.update(result, prices)
  assert.deepEqual(s.updates, [])
  values[3] = 11
  api.update(result, prices)
  assert.deepEqual(s.updates, [[2, true]])
  assert.equal(s.data[2].values[0], 11)
  prices.push(rows[4])
  values.push(6)
  api.update(result, prices)
  assert.deepEqual(s.updates.slice(1), [
    [3, false],
    [4, false],
  ])
  assert.equal(s.resets, 1)
  values[2] = null
  api.update(result, prices)
  assert.equal(s.resets, 2)
  assert.equal(s.view.isWhitespace(s.data[1]), true)
  values[2] = 8
  api.update(result, prices)
  assert.equal(s.resets, 3)
  api.update(result, prices.slice(1))
  assert.deepEqual(
    s.data.map((d) => d.time),
    prices.slice(1).map((d) => d.time),
  )
  api.update(result, prices.slice(0, 2))
  assert.deepEqual(
    s.data.map((d) => d.values[0]),
    [2, null],
  )
  api.update(result, [])
  assert.deepEqual(s.data, [])
})

test('linebr breaks where line bridges, stepline stays horizontal and edge segments are projected', () => {
  const { api, panes } = setup()
  const values = [1, 2, null, 4, 5]
  api.update(study(plot('linebr', values)), rows)
  const [s] = panes[1].series
  assert.deepEqual(paint(s)('moveTo', 'lineTo'), [
    ['moveTo', 5, 149],
    ['lineTo', 15, 148],
    ['moveTo', 35, 146],
    ['lineTo', 45, 145],
  ])
  api.update(study(plot('line', values, { colors: [blue, red, blue, blue, blue] })), rows)
  const paths = paint(s, 1, 3)
  assert.deepEqual(paths('strokeStyle'), [
    ['strokeStyle', red],
    ['strokeStyle', blue],
  ])
  assert.deepEqual(paths('moveTo', 'lineTo'), [
    ['moveTo', 5, 149],
    ['lineTo', 15, 148],
    ['moveTo', 15, 148],
    ['lineTo', 35, 146],
    ['lineTo', 45, 145],
  ])
  api.update(study(plot('stepline', [2, 4])), rows.slice(0, 2))
  assert.deepEqual(paint(s)('moveTo', 'lineTo'), [
    ['moveTo', 5, 148],
    ['lineTo', 15, 148],
    ['lineTo', 15, 146],
  ])
})

test('histograms and columns straddle histbase, area fills to its scaled baseline', () => {
  const { api, panes } = setup()
  api.update(
    study(
      plot('histogram', [2, 6], { histbase: 4 }),
      plot('columns', [2, null], { histbase: 5 }),
      plot('area', [1, 2], { histbase: -3, color: tint }),
    ),
    rows.slice(0, 2),
  )
  const [s] = panes[1].series
  const events = paint(s)
  assert.deepEqual(s.view.priceValueBuilder(s.data[0]), [-3, 5, 2])
  assert.deepEqual(events('fillRect'), [
    ['fillRect', 4, 146, 2, 2],
    ['fillRect', 14, 146, 2, -2],
    ['fillRect', 0.5, 145, 9, 3],
  ])
  assert.deepEqual(events('lineTo').slice(0, 3), [
    ['lineTo', 15, 148],
    ['lineTo', 15, 153],
    ['lineTo', 5, 153],
  ])
  assert.deepEqual(events('fillStyle')[0], ['fillStyle', tint])
})

test('fills resolve titles, honor source offsets and stay below lines in the correct pane', () => {
  const { api, main, panes } = setup()
  const forceOverlay = true
  api.update(
    study(
      plot('fill', [], { plot1: 'upper', plot2: 'lower', color: tint }),
      plot('line', [9, 8, 7], { title: 'upper', offset: 1, forceOverlay }),
      plot('line', [1, 2, 3], { title: 'lower', forceOverlay }),
      plot('hline', [30, 30, 30], { title: 'low', linestyle: 'dotted' }),
      plot('hline', [70, 70, 70], { title: 'high', linestyle: 'dashed' }),
      plot('fill', [], { title: 'band', plot1: 'low', plot2: 'high', color: tint }),
      plot('fill', [], { title: 'invalid', plot1: 'low', plot2: 'upper' }),
    ),
    rows.slice(0, 3),
  )
  const overlay = paint(main.series[0])
  assert.deepEqual(overlay('moveTo', 'lineTo').slice(0, 4), [
    ['moveTo', 15, 141],
    ['lineTo', 25, 142],
    ['lineTo', 25, 147],
    ['lineTo', 15, 148],
  ])
  assert.deepEqual(overlay('fill', 'stroke'), [['fill', 'evenodd'], ['stroke'], ['stroke']])
  const pane = paint(panes[1].series[0])
  assert.deepEqual(pane('fillRect'), [['fillRect', 0, 120, 80, -40]])
  assert.deepEqual(pane('setLineDash').slice(0, 2), [
    ['setLineDash', [1, 3]],
    ['setLineDash', [5, 4]],
  ])
})

test('shapes anchor to the shifted candle, absolute zero is a price, and pinned glyphs ignore price', () => {
  const { api, main } = setup()
  const result = study(
    plot('plotshape', [1, 0, null], {
      location: 'BelowBar',
      shape: 'shape_triangle_up',
      offset: 1,
      text: 'BUY',
      textcolor: red,
    }),
    plot('plotchar', [null, null, 1], { location: 'Top', text: '★' }),
    plot('plotchar', [0, null, null], { location: 'Absolute', text: 'Z' }),
  )
  result.overlay = true
  api.update(result, rows.slice(0, 3))
  const [s] = main.series
  assert.deepEqual(
    s.data.map((d) => d.values),
    [
      [null, null, 0],
      [100, null, null],
      [null, true, null],
    ],
  )
  const events = paint(s)
  assert.deepEqual(events('translate'), [
    ['translate', 15, 60.2],
    ['translate', 25, 11],
    ['translate', 5, 150],
  ])
  assert.deepEqual(
    events('fillText').map((e) => e[1]),
    ['BUY', '★', 'Z'],
  )
  assert.ok(events('fillStyle').some(([, color]) => color === red))
  api.update(null, [])
  assert.equal(main.series.length, 0)
})

test('pinned-only bars stay drawable without adding zero to the visible oscillator range', () => {
  const { chart, api, panes } = setup()
  chart.timeScale = () => ({ getVisibleRange: () => ({ from: rows[1].time, to: rows[3].time }) })
  const result = study(
    plot('line', [1100, 580, null, 600, null]),
    plot('plotchar', [null, null, 1, null, 1], { location: 'Bottom', text: '•' }),
  )
  api.update(result, rows)
  const [s] = panes[1].series
  assert.deepEqual(
    s.options.autoscaleInfoProvider(() => assert.fail()),
    { priceRange: { minValue: 580, maxValue: 600 } },
  )
  assert.equal(s.options.lastValueVisible, false)
  assert.deepEqual(paint(s)('translate'), [
    ['translate', 25, 189],
    ['translate', 45, 189],
  ])
  result.plots[0].values[4] = 610
  api.update(result, rows)
  assert.equal(s.options.lastValueVisible, true)
  assert.deepEqual(s.updates, [[4, false]])
})

test('all shape paths and both scatter styles paint without joining nonconsecutive signals', () => {
  const { api, main } = setup()
  const shapes = [
    'arrow_down',
    'arrow_up',
    'circle',
    'cross',
    'diamond',
    'flag',
    'label_down',
    'label_up',
    'square',
    'triangle_down',
    'triangle_up',
    'xcross',
  ]
  const result = study(
    ...shapes.map((shape) =>
      plot('plotshape', [null, 1, null], { shape: 'shape_' + shape, text: shape }),
    ),
    plot('circles', [4, null, 6]),
    plot('cross', [1, null, 2]),
  )
  result.overlay = true
  api.update(result, rows.slice(0, 3))
  const events = paint(main.series[0])
  assert.deepEqual(
    events('fillText').map((e) => e[1]),
    shapes,
  )
  assert.equal(events('roundRect').length, 2)
  assert.equal(events('arc').length, 3)
  assert.equal(events('stroke').length, 4)
  assert.equal(events('translate').length, shapes.length + 4)
})

test('fast replay appends in batches, updates only changed colors, and resets once for a large seek', () => {
  const { api, panes } = setup()
  const data = Array.from({ length: 2400 }, (_, i) => bar(i))
  const values = data.map((d) => d.close)
  const colors = data.map(() => blue)
  const result = study(plot('line', values, { colors }))
  api.update(result, data.slice(0, 2100))
  const [s] = panes[1].series
  api.update(result, data.slice(0, 2110))
  assert.equal(s.updates.length, 10)
  colors[2109] = red
  api.update(result, data.slice(0, 2110))
  assert.equal(s.updates.length, 11)
  assert.equal(s.data[2109].color, red)
  assert.equal(s.resets, 1)
  api.update(result, data)
  assert.equal(s.resets, 2)
  assert.equal(s.data.at(-1).time, data.at(-1).time)
})
