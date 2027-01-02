import { afterBucket, bucket, lower } from './engine.js'
import { DAY } from './intervals.js'
import { tradeWidth } from './tape-csv.js'

export const hasReportedFlow = (symbol) => ['MNQ', 'NQ', 'BTCUSDT'].includes(symbol)

// Auto follows an explicitly selected matching CSV or the built-in Binance
// feed. Never substitute NQ for MNQ, infer sides from LSE, or use a price
// estimate to patch gaps inside a reported series.
export function reportedInput(history, symbol, spec, tf, now) {
  const { tape, base = 1 } = history
  if (spec.deltaSource === 2) return null
  const required = spec.deltaSource === 1
  if (symbol === 'BTCUSDT') {
    const source = { kind: 'binance', label: 'Binance · 1m UTC', step: 60 }
    if (tf > DAY || spec.resetPeriod > DAY)
      return { ...source, status: 'Use a chart and reset of 1D or less' }
    const result = tape?.series({
      s: { base },
      symbol,
      now: () => now,
      feed: () => history.feed,
      bar: 60,
    })
    if (!result || result.status || result.estimated !== false)
      return { ...source, status: result?.status || 'Binance flow unavailable' }
    return { ...source, id: result.start, rows: result.bars }
  }
  if (!required && (symbol !== history.tapeSource?.() || !hasReportedFlow(symbol))) return null
  if (!hasReportedFlow(symbol))
    return { kind: 'missing', label: symbol, status: 'No signed trade source' }
  const trades = tape?.signedTrades?.(symbol)
  return {
    kind: 'csv',
    label: symbol + ' CSV',
    id: trades,
    rows: trades,
    status: trades?.length ? '' : 'Import signed trades in Order Flow → Trades',
  }
}

// CSV prints are sorted by timestamp, nanoseconds and input order. For BTC
// the finest observation is one minute of reported net taker volume. Keep
// satoshis as integers through the entire accumulation.
export function reportedReader(symbol, tf, reset, first, base, input) {
  const csv = input.kind === 'csv'
  const scale = csv ? 1 : 1e8
  const start = reset ? bucket(first, reset, symbol) : first
  let i = csv ? lower(input.rows, start, tradeWidth) * tradeWidth : 0
  let candle,
    anchor,
    unknown = false
  function push(t, volume, hasSide) {
    const time = bucket(t, tf, symbol)
    const next = reset ? bucket(t, reset, symbol) : time
    if (candle?.time !== time || next !== anchor) {
      const carry = reset && anchor === next ? candle.close : 0
      if (next !== anchor) unknown = false
      anchor = next
      candle = { time, open: carry, high: carry, low: carry, close: carry, observed: false }
    }
    if (!hasSide) {
      unknown = true
      return
    }
    candle.observed = true
    candle.close += volume
    candle.high = Math.max(candle.high, candle.close)
    candle.low = Math.min(candle.low, candle.close)
  }
  return (time, now, { rows }) => {
    const end = Math.min(afterBucket(time, tf, symbol), Math.floor(now) + base)
    if (csv) {
      while (i < rows.length && rows[i] < end) {
        const side = rows[i + 4]
        push(rows[i], rows[i + 3] * side, side !== 0)
        i += tradeWidth
      }
    } else {
      while (i < rows.length && rows[i].time + 60 <= end) {
        const row = rows[i++]
        if (row.time >= start) push(row.time, Math.round(row.delta * scale), true)
      }
    }
    if (candle?.time !== time) return { time }
    if (!candle.observed) return { time, unknown: true }
    const { open, high, low, close } = candle
    const point = {
      time,
      open: open / scale,
      high: high / scale,
      low: low / scale,
      close: close / scale,
    }
    if (unknown) point.unknown = true
    return point
  }
}
