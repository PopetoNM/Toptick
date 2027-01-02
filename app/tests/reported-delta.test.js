import test from 'node:test'
import assert from 'node:assert/strict'
import { createTape } from '../src/tape-engine.js'
import { reportedInput, reportedReader } from '../src/reported-delta.js'
import { deltaHelp } from '../src/delta-studies.js'
import { DAY, WEEK } from '../src/intervals.js'
import { indicatorTitle } from '../src/indicators.js'
const t = Date.parse('2026-03-16T09:30:00Z') / 1000
const tradeCSV = (rows, symbol = 'MNQ') => ({
  name: 'sample.csv',
  text: [
    'timestamp,price,quantity,side,symbol',
    ...rows.map(
      ([time, qty, side]) => '2026-03-16 ' + time + ',25000,' + qty + ',' + side + ',' + symbol,
    ),
  ].join('\n'),
})
const candles = (history, symbol, tf = 60, reset = DAY, first = t) => {
  const input = reportedInput(history, symbol, { deltaSource: 1, resetPeriod: reset }, tf, first)
  const read = reportedReader(symbol, tf, reset, first, history.base, input)
  return (time, now) => read(time, now, input)
}
test('Auto follows only a matching trade source and never signs LSE ticks, other contracts or estimates', async () => {
  const tape = createTape()
  const entry = tradeCSV([['09:30:00', 3, 'BUY']], 'NQ')
  await tape.restore('NQ', entry)
  const history = { tape, tapeSource: () => 'NQ' }
  assert.equal(reportedInput(history, 'MNQ', {}, 60, t), null)
  const missing = reportedInput(history, 'MNQ', { deltaSource: 1 }, 60, t)
  assert.match(missing.status, /Import signed/)
  assert.equal(missing.rows, undefined)
  assert.equal(reportedInput(history, 'NQ', {}, 60, t).rows, tape.signedTrades('NQ'))
  assert.equal(reportedInput(history, 'NQ', { deltaSource: 2 }, 60, t), null)
  history.tapeSource = () => 'lse'
  assert.equal(reportedInput(history, 'NQ', {}, 60, t), null)
  assert.equal(
    reportedInput(history, 'NQ', { deltaSource: 1 }, 60, t).rows,
    tape.signedTrades('NQ'),
  )
  assert.equal(reportedInput(history, 'MES', { deltaSource: 1 }, 60, t).kind, 'missing')
  assert.match(deltaHelp('cvd', 'MNQ'), /Order Flow/)
  assert.match(indicatorTitle({ type: 'cvd', deltaSource: 1 }, {}, 'MNQ'), /Reported/)
  assert.match(indicatorTitle({ type: 'delta', deltaSource: 2 }, {}, 'MNQ'), /Est/)
})

test('same-price trades preserve nanosecond order and true intrabar extremes with a strict replay cutoff', async () => {
  const tape = createTape()
  await tape.restore(
    'MNQ',
    tradeCSV([
      ['09:28:00', 13, 'BUY'],
      ['09:30:00.900000000', 6, 'SELL'],
      ['09:30:00.100000002', 7, 'BUY'],
      ['09:30:00.100000001', 4, 'SELL'],
      ['09:30:01', 5, 'BUY'],
      ['09:30:57', 4, 'SELL'],
      ['09:31:00', 999, 'SELL'],
    ]),
  )
  const cvd = candles({ base: 1, tape }, 'MNQ')
  const delta = candles({ base: 1, tape }, 'MNQ', 60, null)
  const first = { time: t, open: 13, high: 16, low: 9, close: 10 }
  assert.deepEqual(cvd(t, t), first)
  assert.deepEqual(cvd(t, t), first)
  assert.deepEqual(delta(t, t), { time: t, open: 0, high: 3, low: -4, close: -3 })
  assert.deepEqual(cvd(t, t + 1), { ...first, close: 15 })
  const final = { ...first, close: 11 }
  assert.deepEqual(cvd(t, t + 59), final)
  assert.deepEqual(candles({ base: 60, tape }, 'MNQ')(t, t), final)
  assert.deepEqual(cvd(t + 60, t + 60), {
    time: t + 60,
    open: 11,
    high: 11,
    low: -988,
    close: -988,
  })
})

test('Databento uses B for buy, A for sell and N for unknown. Only signed prints produce candles', async () => {
  const tape = createTape()
  const text = [
    'ts_event,action,price,size,side,symbol',
    '2026-03-16T13:30:00Z,T,25000,25,N,NQM6',
    '2026-03-16T13:30:01Z,T,25000,4,B,NQM6',
    '2026-03-16T13:30:02Z,T,25000,6,A,NQM6',
    '2026-03-16T22:00:00Z,T,25000,5,A,NQM6',
  ].join('\n')
  await tape.restore('NQ', { name: 't.csv', sides: 'databento', text })
  const cvd = candles({ tape, base: 1 }, 'NQ')
  assert.deepEqual(cvd(t, t), { time: t, unknown: true })
  assert.deepEqual(cvd(t, t + 2), { time: t, open: 0, high: 4, low: -2, close: -2, unknown: true })
  assert.deepEqual(cvd(t + 60, t + 90), { time: t + 60 })
  const evening = t + 30600
  assert.deepEqual(cvd(evening, evening), { time: evening, open: 0, high: 0, low: -5, close: -5 })
})

test('intraday chart gaps do not invent bars or discard signed trades from a running total', async () => {
  const tape = createTape()
  await tape.restore(
    'MNQ',
    tradeCSV([
      ['09:30:01', 2, 'BUY'],
      ['09:32:00', 7, 'SELL'],
      ['09:37:10', 9, 'BUY'],
    ]),
  )
  const cvd = candles({ tape, base: 1 }, 'MNQ')
  assert.deepEqual(cvd(t, t), { time: t })
  assert.equal(cvd(t, t + 1).close, 2)
  assert.deepEqual(cvd(t + 60, t + 60), { time: t + 60 })
  assert.deepEqual(cvd(t + 420, t + 430), { time: t + 420, open: -5, low: -5, high: 4, close: 4 })
})

test('BTC taker data stays separate from estimated prices, uses minute boundaries and satoshi precision', () => {
  const rows = [
    { time: t, delta: 0.1 },
    { time: t + 60, delta: 0.2 },
    { time: t + 120, delta: -0.3 },
    { time: t + 180, delta: 20 },
  ]
  const input = { kind: 'binance', rows }
  const history = { base: 60, tape: { series: () => ({ estimated: false, start: t, bars: rows }) } }
  const read = reportedReader('BTCUSDT', 300, DAY, t, 60, input)
  assert.deepEqual(read(t, t, input), { time: t, open: 0, low: 0, high: 0.1, close: 0.1 })
  assert.deepEqual(read(t, t + 120, input), { time: t, open: 0, low: 0, high: 0.3, close: 0 })
  assert.equal(reportedInput(history, 'BTCUSDT', {}, 60, t).rows, rows)
  assert.equal(reportedInput(history, 'BTCUSDT', { deltaSource: 2 }, 60, t), null)
  assert.match(reportedInput(history, 'BTCUSDT', { resetPeriod: WEEK }, 60, t).status, /1D/)
  history.tape.series = () => ({ status: 'No matched volume', estimated: false })
  assert.equal(reportedInput(history, 'BTCUSDT', {}, 60, t).status, 'No matched volume')
})
