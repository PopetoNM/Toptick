import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { buildSync } from 'esbuild'
import { stream } from '../src/chart.js'
import { assignFrame, cursorLabel, displayTime, matchTime, tickLabel } from '../src/chart-time.js'
import { calculator, compileFormula } from '../src/formula.js'
import { duplicateDrawing, pricePlan, resizePlan, reversePlan, startPlan } from '../src/geometry.js'
import { measureLines, measureSpan } from '../src/measure.js'
import { positionOutcome, positionSizing } from '../src/position-view.js'

const day = 86400
const month = 2592000
const midnight = Date.UTC(2026, 0, 1) / 1000
const fx = ['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'EURGBP', 'GBPJPY', 'USDJPY']
const markets = [...fx, 'BTCUSDT']

test('minute-only markets cannot be switched to a sub-minute interval', () => {
  for (const active of [...markets, 'NQ']) {
    const s = { active, source: active + '-60', tf: { [active]: 300 } }
    assignFrame(s, 15)
    assert.equal(s.tf[active], 60)
    assignFrame(s, 3600)
    assert.equal(s.tf[active], 3600)
  }
})

test('UTC cursors and calendar labels keep the source date, including the futures rollover', () => {
  const evening = midnight - 6 * 3600
  for (const symbol of markets) {
    assert.equal(displayTime(evening, undefined, 60, symbol), evening)
    assert.equal(displayTime(evening, 'UTC', 60, symbol), evening)
    assert.equal(displayTime(evening, 'ET', 60, symbol), evening - 5 * 3600)
    assert.equal(displayTime(evening, 'Sofia', 60, symbol), evening + 2 * 3600)
    assert.equal(displayTime(midnight, 'ET', day, symbol), midnight)
    assert.equal(tickLabel(evening, 2, day, symbol), '31 Dec')
    assert.equal(cursorLabel(evening, month, symbol), 'Dec 2025')
    assert.equal(cursorLabel(midnight, day, symbol), 'Thu 1 Jan ’26')
    assert.equal(matchTime([midnight - day, midnight], evening, day, symbol), 0)
  }
  assert.equal(cursorLabel(evening, month, 'MNQ'), 'Jan 2026')
  assert.equal(displayTime(evening, 'UTC'), evening + 5 * 3600)
})

test('BTC crosses the Sunday DST gap at the actual UTC instant', () => {
  const t = Date.UTC(2026, 2, 8, 7) / 1000
  const label = (time) => cursorLabel(displayTime(time, 'ET', 60, 'BTCUSDT'), 60, 'BTCUSDT')
  assert.match(label(t - 60), /01:59$/)
  assert.match(label(t), /03:00$/)
})

test('chart stream merges FX context and partial bars without crossing UTC midnight or looking ahead', () => {
  const row = (dt, price, volume) => [midnight + dt, price, price, price, price, volume]
  const context = Float64Array.from(row(-120, 107.001, 0.125))
  const feed = Float64Array.from([
    ...row(-60, 107.014, 0.25),
    ...row(0, 107.025, 0.375),
    ...row(60, 107.002, 0.5),
  ])
  const read = stream(feed, context, 10, null, 'EURUSD')
  for (const frame of [day, month]) {
    const start = frame === day ? midnight - day : Date.UTC(2025, 11, 1) / 1000
    assert.deepEqual(read(midnight - 60, frame).rows, [
      { time: start, open: 1.07001, high: 1.07014, low: 1.07001, close: 1.07014, volume: 0.375 },
    ])
    const next = read(midnight + 59.9, frame)
    assert.equal(next.from, 1)
    assert.equal(next.rows[1].time, midnight)
    assert.equal(next.rows[1].close, 1.07025)
    assert.equal(read(midnight + 60, frame).rows[1].volume, 0.875)
    assert.equal(read(midnight, frame).rows[1].volume, 0.375)
  }
})

test('built-in VWAP and formula VWAP roll at midnight UTC with fractional volume', () => {
  const bars = [
    { time: midnight - 7 * 3600, close: 1, volume: 0.25 },
    { time: midnight - 6 * 3600, close: 2, volume: 0.75 },
    { time: midnight, close: 3, volume: 0.125 },
  ]
  for (const symbol of markets) {
    const formula = compileFormula('plot(ta.vwap(close))', symbol)
    const vwap = calculator({ type: 'vwap', source: 'close' }, symbol)
    const custom = calculator({ type: 'custom', formula: 'plot(ta.vwap(close))' }, symbol)
    const expected = [1, 1.75, 3]
    assert.deepEqual(
      bars.map((bar) => formula(bar)),
      expected,
    )
    for (const step of [vwap, custom])
      assert.deepEqual(
        bars.map((bar) => step(bar, true)[0]),
        expected,
      )
  }
})

test('ruler reports fractional CSV volume and BTC in the source units', () => {
  for (const [symbol, from, to, change, count, text] of [
    ['EURUSD', 1.10001, 1.10002, '0.00001', '1 tick', 'Volume 0.00012345'],
    ['GBPJPY', 190.012, 190.001, '-0.011', '-11 ticks', 'Volume 0.00012345'],
    ['BTCUSDT', 95000.01, 95000.03, '0.02', '2 ticks', 'Vol 0.00012345 BTC'],
  ]) {
    const stats = measureSpan(
      { t: 0, v: from },
      { t: 60, v: to },
      0,
      1,
      [{ volume: 0.00012345 }],
      symbol,
    )
    const lines = measureLines(stats, 'range', symbol)
    assert.ok(lines[0].startsWith(change + ' '))
    assert.ok(lines[0].endsWith('  ' + count))
    assert.equal(lines[2], text)
  }
})

test('position handles retain one tick and use quote currency per order unit', () => {
  for (const [symbol, price, tick, risk, qty] of [
    ['EURUSD', 1.10001, 0.00001, 0.001, 250],
    ['USDJPY', 151.034, 0.001, 0.125, 2],
    ['BTCUSDT', 95000.01, 0.01, 125, 200],
  ]) {
    for (const type of ['long', 'short']) {
      const plan = startPlan({ symbol, type, a: { t: 0, v: price } }, 60, risk)
      assert.equal(positionSizing(plan, { r: { cash: 25000 } }).qty, qty)
      assert.deepEqual(reversePlan(reversePlan(plan)), plan)
      const copy = duplicateDrawing(plan)
      assert.notEqual(copy.a.v, price)
      assert.equal(pricePlan(copy).risk, risk)
      assert.equal(pricePlan(startPlan(plan, 60, 0)).risk, tick)
      const at = { v: price, t: 0 }
      assert.equal(pricePlan(resizePlan(plan, 'stop', at, 60)).risk, tick)
      assert.equal(pricePlan(resizePlan(plan, 'target', at, 60)).reward, tick)
      const moved = resizePlan(plan, 'entry', { v: pricePlan(plan).target }, 60)
      assert.equal(pricePlan(moved).reward, tick)
      assert.equal(pricePlan(moved).stop, pricePlan(plan).stop)
    }
  }
})

test('FX plan counts an exact decimal touch late in the UTC day and excludes the next day', () => {
  const plan = startPlan(
    { symbol: 'EURUSD', type: 'long', a: { t: midnight - day, v: 1.07001 } },
    midnight - day,
    0.00013,
  )
  const feed = Float64Array.from([
    midnight - 120,
    107.001,
    107.001,
    107.001,
    107.001,
    0.1,
    midnight - 60,
    107.001,
    107.014,
    107.001,
    107.014,
    0.1,
    midnight,
    107.001,
    107.001,
    107.001,
    107.001,
    0.1,
  ])
  const view = { feed, now: midnight, base: 60, tf: day }
  assert.equal(positionOutcome(plan, { ...view, now: midnight - 120 }).status, 'open')
  assert.deepEqual(positionOutcome(plan, view), {
    status: 'target',
    enteredAt: midnight - 120,
    time: midnight - 60,
    price: 1.07014,
    pnl: 0.00013,
  })
  assert.equal(positionOutcome({ ...plan, reward: 0.00014 }, view).time, midnight - 60)
})

// Exercise the same offline bundle the app sends to the native Pine helper.
const runtime = new vm.Script(
  buildSync({
    entryPoints: ['src/pine-runtime.js'],
    bundle: true,
    format: 'iife',
    target: 'safari17',
    write: false,
  }).outputFiles[0].text,
)
async function run(symbol, tf, times, expressions) {
  const env = vm.createContext({})
  runtime.runInContext(env)
  const source =
    '//@version=6\nindicator("UTC")\n' + expressions.map((expr) => 'plot(' + expr + ')').join('\n')
  const rows = times.map((t, i) => [t, 1, 4, 1, i + 1, i === 1 ? 0.75 : 0.25])
  await env.runStudy(JSON.stringify({ symbol, tf, rows, source, now: times.at(-1) + 1 }))
  const result = JSON.parse(env.studyReply)
  assert.ifError(result.error)
  return result.plots.map((plot) => plot.values)
}

test('NQ Pine studies use the E-mini multiplier, New York clock and evening VWAP reset', async () => {
  const times = [midnight - 7 * 3600, midnight - 6 * 3600, midnight]
  const [hours, vwap, tick, point, identity] = await run('NQ', 3600, times, [
    'hour',
    'ta.vwap(close)',
    'syminfo.mintick',
    'syminfo.pointvalue',
    'syminfo.ticker == "NQ" and syminfo.type == "futures" ? 1 : 0',
  ])
  assert.deepEqual(hours, [17, 18, 0])
  assert.deepEqual(vwap, [1, 2, 2.25])
  assert.equal(tick[0], 0.25)
  assert.equal(point[0], 20)
  assert.equal(identity[0], 1)
})

test('Pine syminfo, clocks and VWAP match the FX and BTC replay feed', async () => {
  const times = [midnight - 7 * 3600, midnight - 6 * 3600, midnight]
  for (const symbol of markets) {
    const btc = symbol === 'BTCUSDT'
    const prefix = btc ? 'BINANCE' : 'CSV'
    const tick = btc ? 0.01 : symbol.endsWith('JPY') ? 0.001 : 0.00001
    const [time, close, today, now, hour, vwap, vol, mintick, scale, point, identity] = await run(
      symbol,
      3600,
      times,
      [
        'time',
        'time_close',
        'time_tradingday',
        'timenow',
        'hour',
        'ta.vwap(close)',
        'volume',
        'syminfo.mintick',
        'syminfo.pricescale',
        'syminfo.pointvalue',
        [
          ['timezone', 'UTC'],
          ['ticker', symbol],
          ['tickerid', prefix + ':' + symbol],
          ['type', btc ? 'crypto' : 'forex'],
          ['currency', symbol.slice(3)],
          ['basecurrency', symbol.slice(0, 3)],
        ]
          .map(([field, value]) => 'syminfo.' + field + ' == "' + value + '"')
          .join(' and ') + ' ? 1 : 0',
      ],
    )
    assert.deepEqual(
      time,
      times.map((t) => t * 1000),
    )
    assert.deepEqual(
      close,
      times.map((t) => (t + 3600) * 1000),
    )
    assert.deepEqual(
      today,
      [midnight - day, midnight - day, midnight].map((t) => t * 1000),
    )
    assert.equal(now[0], (midnight + 1) * 1000)
    assert.deepEqual(hour, [17, 18, 0])
    assert.deepEqual(vwap, [1, 1.75, 3])
    assert.deepEqual(vol, [0.25, 0.75, 0.25])
    assert.equal(mintick[0], tick)
    assert.equal(scale[0], Math.round(1 / tick))
    assert.equal(point[0], btc ? 0.01 : 1000)
    assert.equal(identity[0], 1, symbol)
  }
})

test('Pine UTC closes include the weekend and end at midnight of the following period', async () => {
  for (const [tf, start, end] of [
    [day, midnight, midnight + day],
    [7 * day, Date.UTC(2026, 0, 5) / 1000, Date.UTC(2026, 0, 12) / 1000],
    [month, Date.UTC(2024, 1, 1) / 1000, Date.UTC(2024, 2, 1) / 1000],
  ]) {
    const [close, session, confirmed] = await run(
      'BTCUSDT',
      tf,
      [start],
      ['time_close', 'time_tradingday', 'barstate.isconfirmed ? 1 : 0'],
    )
    assert.equal(close[0], end * 1000)
    assert.equal(session[0], (end - day) * 1000)
    assert.equal(confirmed[0], 0)
  }
})
