import test from 'node:test'
import assert from 'node:assert/strict'
import { calculator, compileFormula } from '../src/formula.js'
import { anchorText, anchorTime, volumeHelp, volumeLibrary } from '../src/volume-studies.js'
import { createIndicators, indicatorTitle } from '../src/indicators.js'
import { createTape } from '../src/tape-engine.js'
import { studyRows } from '../src/study-legend.js'

const time = (text) => Date.parse(text + 'Z') / 1000
const bar = (time, close, volume = 1) => ({
  time,
  open: close,
  high: close,
  low: close,
  close,
  volume,
})
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
function plot(type, rows, options = {}, symbol = 'MNQ') {
  const step = calculator({ type, ...options }, symbol)
  return rows.map((b) => step(b, true)[0])
}

test('VWAP cash hours and overnight are disjoint, end-exclusive and futures only', () => {
  const rows = [
    bar(time('2026-03-08T17:59'), 1000),
    bar(time('2026-03-08T18:00'), 100),
    bar(time('2026-03-09T00:00'), 104, 3),
    bar(time('2026-03-09T09:29:59'), 108),
    bar(time('2026-03-09T09:30'), 202),
    bar(time('2026-03-09T15:59:59'), 210, 3),
    bar(time('2026-03-09T16:00'), 400),
    bar(time('2026-03-09T18:00'), 420),
    bar(time('2026-03-10T09:30'), 517),
  ]
  for (const symbol of ['MNQ', 'NQ', 'MES']) {
    assert.deepEqual(plot('rthvwap', rows, {}, symbol), [
      NaN,
      NaN,
      NaN,
      NaN,
      202,
      208,
      NaN,
      NaN,
      517,
    ])
    assert.deepEqual(plot('overnightvwap', rows, {}, symbol), [
      NaN,
      100,
      103,
      104,
      NaN,
      NaN,
      NaN,
      420,
      NaN,
    ])
  }
  for (const symbol of ['EURUSD', 'BTCUSDT']) {
    for (const type of ['rthvwap', 'overnightvwap'])
      assert.ok(plot(type, rows, {}, symbol).every(Number.isNaN))
  }
})

test('week, month, quarter and year follow trading dates including Sunday evening', () => {
  for (const [type, start] of [
    ['weekvwap', '2026-03-09'],
    ['monthvwap', '2024-03-01'],
    ['quartervwap', '2026-04-01'],
    ['yearvwap', '2027-01-01'],
    ['vwap', '2026-05-14'],
  ]) {
    const utc = time(start + 'T00:00')
    const rows = [
      bar(utc - 21601, 10),
      bar(utc - 21600, 20, 0),
      bar(utc - 60, 30, 0.25),
      bar(utc, 40, 0.75),
    ]
    assert.deepEqual(plot(type, rows), [10, NaN, 30, 37.5], type)
    for (const symbol of ['BTCUSDT', 'GBPJPY'])
      assert.deepEqual(plot(type, rows, {}, symbol), [10, 10, 14, 40], type)
  }
  const quarter = [bar(time('2026-04-30T16:00'), 300), bar(time('2026-05-01T10:00'), 310)]
  assert.deepEqual(plot('quartervwap', quarter), [300, 305])
  assert.deepEqual(plot('yearvwap', quarter), [300, 305])
})

test('anchor is a source clock timestamp, survives reload and never backfills earlier prices', () => {
  const anchor = time('2026-11-02T09:30:18')
  assert.equal(anchorTime('2026-11-02T09:30'), anchor - 18)
  assert.equal(anchorTime('2026-11-02T09:30:18.000'), anchor)
  assert.equal(anchorText(anchor), '2026-11-02T09:30:18')
  for (const invalid of [
    '',
    null,
    '2026-11-31T12:00',
    '2026-11-02T09:30:18.100',
    '2026-11-02T09:30Z',
  ])
    assert.ok(Number.isNaN(anchorTime(invalid)))
  const rows = [
    bar(anchor - 1, 500),
    bar(anchor, 20, 0),
    bar(anchor + 2, 30, 3),
    bar(anchor + 86400, 50, 1),
  ]
  assert.deepEqual(plot('avwap', rows, { anchor }), [NaN, NaN, 30, 35])
  assert.ok(plot('avwap', rows).every(Number.isNaN))
  const item = JSON.parse(JSON.stringify({ type: 'avwap', anchor }))
  assert.match(indicatorTitle(item, {}, 'NQ'), /09:30:18 ET/)
  assert.match(indicatorTitle(item, {}, 'EURUSD'), /09:30:18 UTC/)
  assert.match(volumeHelp('avwap', 'EURUSD'), /bid volume/)
  assert.match(volumeHelp('avwap', 'MNQ'), /synthetic/)
  assert.match(volumeHelp('avwap', 'BTCUSDT'), /Binance/)
})

test('VWAP bands use weighted population variance, stay centered and preserve precision', () => {
  const step = calculator({ type: 'vwapbands', deviations: 1.5, bands: 3 })
  const price = 99999
  assert.ok(step(bar(0, price, 0), true).every(Number.isNaN))
  assert.deepEqual(step(bar(1, price, 0.25), true), Array(7).fill(price))
  const result = step(bar(2, price + 0.25, 0.75), true)
  const mean = price + 0.1875,
    sigma = Math.sqrt(3) / 16
  assert.equal(result.length, 7)
  for (const [i, n] of [0, 1, -1, 2, -2, 3, -3].entries()) near(result[i], mean + 1.5 * n * sigma)
  assert.deepEqual(step(bar(3, price + 10000, 0), false), result)
  assert.ok(step(bar(64800, price, 0), false).every(Number.isNaN))
  const rows = [bar(1, 10), bar(2, 14, 3)]
  near(plot('vwapz', rows)[1], 1 / Math.sqrt(3))
  assert.deepEqual(plot('sessionvol', [...rows, bar(64800, 50, 0)]), [1, 4, 0])
})

test('rolling VWAP, VWMA, nested formulas and their bands evict only closed bars', () => {
  const rows = Array.from({ length: 97 }, (_, i) =>
    bar(i * 60, 50 + (i % 13), i % 17 < 5 ? 0 : ((i * 3) % 11) / 7),
  )
  for (const period of [1, 2, 4, 11, 45]) {
    const spec = { type: 'rollingvwap', period, bands: 1 }
    const step = calculator(spec)
    const formula = compileFormula('plot(ta.vwma(close, ' + period + '))')
    const moving = calculator({ type: 'vwma', period })
    rows.forEach((b, i) => {
      const window = rows.slice(Math.max(0, i - period + 1), i + 1)
      const volume = window.reduce((acc, x) => acc + x.volume, 0)
      step(bar(b.time, 5e6, 1e9), false)
      const values = step(b, true)
      const other = [formula(b, true), moving(b, true)[0]]
      if (i + 1 < period || !volume) return assert.ok([...values, ...other].every(Number.isNaN))
      const mean = window.reduce((acc, x) => acc + x.close * x.volume, 0) / volume
      const sd = Math.sqrt(
        window.reduce((acc, x) => acc + x.volume * (x.close - mean) ** 2, 0) / volume,
      )
      for (const x of [values[0], ...other]) near(x, mean)
      near(values[1], mean + sd)
      near(values[2], mean - sd)
    })
  }
  const formula = compileFormula('plot(ta.vwma(ta.ema(close, 3), 2))')
  assert.ok(Number.isNaN(formula(bar(0, 10))))
  assert.equal(formula(bar(1, 18, 3)), 13)
  assert.throws(() => compileFormula('plot(ta.vwma(close, 0))'))
})

test('relative volume excludes the live candle and returns blank for zero average', () => {
  const rows = [0, 0, 10, 20, 60, 0].map((v, i) => bar(i, 100, v))
  assert.deepEqual(plot('rvol', rows, { period: 2 }), [NaN, NaN, NaN, 4, 4, 0])
  const step = calculator({ type: 'volume', average: 2 })
  assert.deepEqual(
    rows.map((b) => step(b, true)[1]),
    [NaN, 0, 5, 15, 40, 30],
  )
})

test('OBV, MFI, Chaikin money flow, A/D and PVT use the appropriate sign and denominator', () => {
  const rows = [
    bar(0, 10, 20),
    bar(1, 20, 3),
    bar(2, 10, 2),
    bar(3, 10, 5),
    bar(4, 20, 1),
    bar(5, 20, 0),
    bar(6, 20, 5),
  ]
  assert.deepEqual(plot('obv', rows), [0, 3, 1, 1, 2, 2, 2])
  assert.deepEqual(plot('pvt', rows), [0, 3, 2, 2, 3, 3, 3])
  assert.deepEqual(plot('mfi', rows, { period: 2 }), [NaN, NaN, 75, 0, 100, 100, NaN])
  const ranges = [
    { ...bar(0, 4, 2), low: 1 },
    { ...bar(1, 1, 3), high: 5 },
    bar(2, 5, 2),
    { ...bar(3, 2, 1), high: 5, low: 1 },
  ]
  assert.deepEqual(plot('adl', ranges), [2, -1, -1, -1.5])
  assert.deepEqual(plot('cmf', ranges, { period: 2 }), [NaN, -1 / 5, -3 / 5, -0.5 / 3])
})

test('volume indices compound returns on the selected volume direction only', () => {
  const rows = [bar(0, 10, 10), bar(1, 20, 30), bar(2, 10, 20), bar(3, 12, 20)]
  assert.deepEqual(plot('pvi', rows), [1000, 2000, 2000, 2000])
  assert.deepEqual(plot('nvi', rows), [1000, 1000, 500, 500])
  assert.deepEqual(plot('efi', rows, { period: 3 }), [NaN, 300, 50, 45])
  assert.deepEqual(plot('vroc', rows, { period: 2 }), [NaN, NaN, 100, -100 / 3])
  assert.deepEqual(plot('vroc', [bar(0, 10, 0), bar(1, 10, 1)], { period: 1 }), [NaN, NaN])
})

test('percentage volume oscillator normalizes by the slow EMA and seeds its signal on valid data', () => {
  const options = { type: 'pvo', fast: 1, slow: 3, signal: 3 }
  const read = calculator(options)
  assert.deepEqual(
    [10, 30, 20].map((v, i) => read(bar(i, 10, v), true)),
    [
      [0, 0, 0],
      [25, 50, 25],
      [-12.5, 0, 12.5],
    ],
  )
  const start = calculator(options)
  assert.ok(start(bar(0, 10, 0), true).every(Number.isNaN))
  assert.deepEqual(start(bar(1, 10, 10), true), [0, 100, 100])
  const chart = studyChart([options])
  chart.update([bar(0, 10, 10), bar(60, 12, 30)], 60)
  const { series } = chart.panes[1]
  assert.deepEqual(
    series.map((s) => s.type),
    ['Histogram', 'Line', 'Line'],
  )
  assert.deepEqual(
    series.map((s) => s.data.at(-1).value),
    [25, 50, 25],
  )
  assert.equal(series[1].options.priceFormat.formatter(50), '50.00%')
})

test('all volume studies ignore uncommitted ticks, including a provisional reset', () => {
  for (const type of Object.keys(volumeLibrary)) {
    const spec = { type, period: 3, average: 3, anchor: 2, bands: 2 }
    const live = calculator(spec),
      reference = calculator(spec)
    for (let i = 0; i < 60; i++) {
      const b = bar(33000 + i * 1200, 100 + (i % 7), i % 6)
      const expected = reference(b, true)
      live(bar(64800 + 86400 * i, 5000, 1000), false)
      live(bar(b.time, 1, 0), false)
      assert.deepEqual(live(b, false), expected, type)
      assert.deepEqual(live(b, true), expected, type)
    }
  }
})

const packed = (...rows) =>
  Float64Array.from(rows.flatMap(([t, p, v = 1]) => [t, p * 100, p * 100, p * 100, p * 100, v]))

function studyChart(items, history, symbol = 'MNQ') {
  const panes = []
  function pane() {
    return {
      series: [],
      preserveEmptyPane() {
        return false
      },
      setPreserveEmptyPane() {},
      getStretchFactor() {
        return 1
      },
      setStretchFactor() {},
    }
  }
  panes.push(pane())
  const chart = {
    panes: () => panes,
    addSeries({ type }, options, i) {
      const area = (panes[i] ??= pane())
      const series = {
        type,
        options,
        levels: [],
        data: [],
        priceScale: () => ({ applyOptions() {} }),
        createPriceLine({ price }) {
          this.levels.push(price)
        },
        setData(rows) {
          this.data = rows.slice()
        },
        update(point) {
          if (this.data.at(-1)?.time === point.time) this.data.pop()
          assert.ok(!this.data.length || this.data.at(-1).time < point.time)
          this.data.push(point)
        },
      }
      area.series.push(series)
      return series
    },
    removeSeries() {},
  }
  const api = createIndicators(chart, symbol, { indicators: { [symbol]: items } }, history)
  return { panes, update: api.update }
}

test('hourly VWAP respects the 09:30 cash open, intrabar anchor, rewind, trim and end of session', () => {
  const t = time('2026-03-16T09:00')
  const history = packed(
    [t - 3600, 100, 2],
    [t, 500, 100],
    [t + 1740, 501, 100],
    [t + 1800, 102, 3],
    [t + 2400, 106, 1],
    [t + 3600, 110, 4],
    [t + 6 * 3600 + 3540, 114, 2],
    [t + 7 * 3600, 500, 200],
    [t + 86400 + 1800, 120, 1],
  )
  const items = [
    { type: 'rthvwap' },
    { type: 'overnightvwap' },
    { type: 'avwap', anchor: t + 1801 },
  ]
  let cursor = t + 1740
  const chart = studyChart(items, { feed: history, now: () => cursor })
  const rows = [bar(t - 3600, 100), bar(t, 501)]
  const update = (now) => {
    cursor = now
    chart.update(rows, 3600)
  }
  update(cursor)
  const [cash, night, anchor] = chart.panes[0].series
  const last = (s) => s.data.at(-1).value
  assert.equal(last(cash), undefined)
  near(last(night), (200 + 50000 + 50100) / 202)
  assert.equal(last(anchor), undefined)
  update(t + 1800)
  assert.equal(last(cash), 102)
  assert.equal(last(anchor), undefined)
  update(t + 2400)
  assert.equal(last(cash), 103)
  assert.equal(last(anchor), 106)
  update(t + 1800)
  assert.equal(last(cash), 102)
  assert.equal(last(anchor), undefined)
  rows.push(bar(t + 3600, 110))
  update(t + 3600)
  assert.equal(last(cash), 106.5)
  near(last(anchor), 109.2)
  assert.equal(last(night), undefined)
  assert.equal(night.data.at(-2).color, 'transparent')
  rows.shift()
  rows.push(bar(t + 6 * 3600, 114), bar(t + 7 * 3600, 500))
  update(t + 7 * 3600)
  assert.equal(cash.data.at(-2).value, 108)
  assert.equal(cash.data.at(-2).color, 'transparent')
  assert.equal(last(cash), undefined)
  rows.push(bar(t + 86400, 120))
  update(t + 86400 + 1800)
  assert.equal(last(cash), 120)
})

test('warmup includes earlier loaded data exactly once and never uses a minute that overlaps seconds', () => {
  const t = time('2026-07-14T11:00')
  const history = {
    hours: packed([t - 7200, 10], [t - 3600, 999, 1e4], [t, 999, 1e5]),
    minutes: packed([t - 3600, 20], [t - 120, 30], [t - 60, 999, 1e4], [t, 999, 1e4]),
    feed: packed([t - 25, 40], [t, 50], [t + 1, 60], [t + 2, 999, 1e7]),
    now: () => t + 1,
  }
  const chart = studyChart(
    [{ type: 'vwap' }, { type: 'avwap', anchor: t - 120 }, { type: 'sessionvol' }],
    history,
  )
  const rows = [bar(t, 50), bar(t + 1, 60)]
  chart.update(rows, 1)
  const [vwap, anchor] = chart.panes[0].series
  assert.deepEqual(
    vwap.data.map((r) => r.value),
    [30, 35],
  )
  assert.deepEqual(
    anchor.data.map((r) => r.value),
    [40, 45],
  )
  assert.deepEqual(
    chart.panes[1].series[0].data.map((r) => r.value),
    [5, 6],
  )
  chart.update([bar(t, 1000)], 60)
  assert.deepEqual(vwap.data, [{ time: t, value: 35 }])
  chart.update([], 60)
  assert.deepEqual(vwap.data, [])
})

test('VWAP rendering separates resets, shares one volume scale and formats pane values independently', () => {
  const items = [
    { type: 'vwap', bands: 3 },
    { type: 'volume', average: 2 },
    { type: 'mfi' },
    { type: 'rvol' },
    { type: 'obv' },
  ]
  const chart = studyChart(items, undefined, 'BTCUSDT')
  const rows = [bar(86280, 100, 1e-8), bar(86340, 110, 3e-8), bar(86400, 180, 4e-8)]
  chart.update(rows, 60)
  const { series } = chart.panes[0]
  assert.equal(series.length, 9)
  for (const study of series.slice(0, 7)) {
    assert.equal(study.data[1].color, 'transparent')
    assert.equal(study.data[2].value, 180)
  }
  assert.equal(series[7].type, 'Histogram')
  assert.equal(series[7].options.priceScaleId, series[8].options.priceScaleId)
  assert.equal(series[8].data[0].value, undefined)
  assert.deepEqual(chart.panes[1].series[0].levels, [20, 80])
  assert.deepEqual(chart.panes[2].series[0].levels, [1])
  assert.equal(chart.panes[2].series[0].options.priceFormat.formatter(1.5), '1.50×')
  assert.equal(chart.panes[3].series[0].options.priceFormat.formatter(1e-8), '0.00000001')
})

test('tape legend reflects the source on NQ, MNQ and BTC charts', () => {
  for (const symbol of ['NQ', 'MNQ', 'BTCUSDT']) {
    const s = {
      active: symbol,
      tf: { [symbol]: 60 },
      tape: { study: 'deltaPct', source: 'estimate' },
    }
    const row = () =>
      studyRows({ s, symbol, api: { tape: {} }, changed() {} }).find((x) => x.id === 'flow')
    assert.equal(row().name, 'Delta %')
    s.tape.study = 'avgTrade'
    if (symbol !== 'BTCUSDT') assert.equal(row(), undefined)
    s.tape.source = 'NQ'
    assert.equal(row().name, 'Average trade size')
    row().remove()
    assert.equal(s.tape.study, 'off')
    assert.equal(s.tape.source, 'NQ')
  }
})

test('two delta panes keep separate candles on live updates, trim, rewind and timeframe changes', () => {
  const t = time('2026-03-16T10:00')
  const feed = packed(
    [t - 1, 100],
    [t, 101, 6],
    [t + 1, 99, 8],
    [t + 2, 100, 5],
    [t + 3, 101, 10],
    [t + 4, 100, 20],
    [t + 5, 100, 20],
    [t + 6, 115, 8],
  )
  let cursor = t + 2
  const chart = studyChart([{ type: 'delta' }, { type: 'cvd' }], {
    feed,
    base: 1,
    now: () => cursor,
  })
  const rows = [bar(t, 100), bar(t + 2, 100)]
  chart.update(rows, 2)
  const [delta, cvd] = chart.panes.slice(1).map((p) => p.series[0])
  for (const s of [delta, cvd]) {
    assert.equal(s.type, 'Candlestick')
    assert.deepEqual(s.levels, [0])
    assert.equal(s.options.upColor, s.options.wickUpColor)
  }
  const last = (s) => s.data.at(-1)
  assert.deepEqual(last(delta), { time: t + 2, open: 0, high: 5, low: 0, close: 5 })
  assert.deepEqual(last(cvd), { time: t + 2, open: -2, high: 3, low: -2, close: 3 })
  cursor = t + 3
  chart.update(rows, 2)
  chart.update(rows, 2)
  assert.equal(last(cvd).close, 13)
  cursor = t + 4
  rows.push(bar(t + 4, 100))
  chart.update(rows, 2)
  assert.equal(last(cvd).close, -7)
  rows.shift()
  rows.push(bar(t + 6, 115))
  cursor = t + 6
  chart.update(rows, 2)
  assert.equal(cvd.data.length, 3)
  assert.equal(last(cvd).close, -19)
  assert.equal(last(delta).close, 8)
  rows.pop()
  cursor = t + 4
  chart.update(rows, 2)
  assert.equal(last(cvd).close, -7)
  chart.update([bar(t, 101)], 5)
  assert.deepEqual(last(cvd), { time: t, open: 0, high: 13, low: -7, close: -7 })
})

test('signed candle refresh handles replacement, removal, source switches and rewind with unchanged price bars', async () => {
  const tape = createTape()
  const t = time('2026-03-16T10:00')
  const text =
    'timestamp,price,quantity,side,symbol\n2026-03-16 10:00:00,25000,6,BUY,MNQ\n2026-03-16 10:00:03,25000,8,SELL,MNQ'
  const feed = packed([t - 1, 10], [t, 11, 45], [t + 3, 12, 54])
  let source = 'MNQ'
  let cursor = t
  const display = studyChart([{ type: 'delta' }, { type: 'cvd', deltaSource: 1 }], {
    feed,
    base: 1,
    tape,
    tapeSource: () => source,
    now: () => cursor,
  })
  const rows = [bar(t - 60, 10), bar(t, 11)]
  const check = (delta, cvd) => {
    display.update(rows, 60)
    assert.deepEqual(
      display.panes.slice(1).map((p) => p.series[0].data.at(-1).close),
      [delta, cvd],
    )
  }
  check(undefined, undefined)
  await tape.restore('MNQ', { name: 'test.csv', text })
  check(6, 6)
  cursor = t + 3
  check(-2, -2)
  cursor = t
  check(6, 6)
  await tape.replace('MNQ', { name: 'test.csv', text: text.replace('6,BUY', '3,SELL') })
  check(-3, -3)
  source = 'estimate'
  check(45, -3)
  await tape.replace('MNQ', null)
  check(45, undefined)
  source = 'MNQ'
  check(undefined, undefined)
})
