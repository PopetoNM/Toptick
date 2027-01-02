import { day, round } from './engine.js'
import { displayTime } from './chart-time.js'
import { isExtra, market } from './markets.js'

// Leave enough room for the exchange date rollover inside the JS Date range.
export const validTime = (time) => Number.isSafeInteger(time) && time >= 0 && time < 8.64e12 - 86400
export const hasEntryTime = (trade) => validTime(trade.start) && trade.start <= trade.end

// Keep the source indices even when views merge sessions, sort or filter rows.
// Equal timestamps are common for partial closes on a paused replay.
export function orderedTrades(items, selected, incomplete) {
  const rows = []
  items.forEach((item, index) => {
    if (selected !== -1 && index !== selected) return
    item.account.trades.forEach((trade, tradeIndex) => {
      // Preserve source indices and never ask the exchange clock to format a missing timestamp.
      if (!validTime(trade?.end)) {
        incomplete?.push({ ...trade, hidePL: !!item.hidePL, index, tradeIndex })
        return
      }
      rows.push({
        ...trade,
        session: item.name,
        hidePL: !!item.hidePL,
        index,
        tradeIndex,
        instant: displayTime(trade.end, 'UTC', 1, trade.symbol),
        tradingDay: day(trade.end, trade.symbol),
      })
    })
  })
  return rows.sort((a, b) => a.instant - b.instant)
}

export function quantity({ symbol, qty }) {
  if (!isExtra(symbol)) return String(qty)
  const size = qty * market(symbol).size
  return size.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + symbol.slice(0, 3)
}

export function duration(trade) {
  if (!hasEntryTime(trade)) return 'Duration unavailable'
  const start = displayTime(trade.start, 'UTC', 1, trade.symbol)
  const seconds = trade.instant - start
  if (seconds === 0) return 'Same bar'
  if (seconds < 60) return seconds + 's'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
  return Math.floor(seconds / 3600) + 'h ' + (Math.floor(seconds / 60) % 60) + 'm'
}

export const byQuote = (trades) => Map.groupBy(trades, (t) => market(t.symbol).quote)
export const fees = (trade) => round(trade.gross - trade.net, trade.symbol)
export const sum = (trades) =>
  round(
    trades.reduce((total, t) => total + t.net, 0),
    trades[0]?.symbol,
  )

// One quote currency, in exit order. Include the starting zero when measuring
// peak-to-trough drawdown, independently of any prop evaluation's risk floor.
export function performanceStats(trades) {
  const { symbol } = trades[0]
  const values = [0]
  const wins = trades.filter((t) => t.net > 0)
  const losses = trades.filter((t) => t.net < 0)
  const won = sum(wins)
  const lost = -sum(losses)
  let high = 0,
    low = 0,
    drawdown = 0,
    paid = 0
  for (const trade of trades) {
    const total = round(values.at(-1) + trade.net, symbol)
    values.push(total)
    high = Math.max(high, total)
    low = Math.min(low, total)
    drawdown = Math.max(drawdown, high - total)
    paid += fees(trade)
  }
  return {
    symbol,
    values,
    high,
    low,
    net: values.at(-1),
    drawdown: round(drawdown, symbol),
    paid: round(paid, symbol),
    days: new Set(trades.map((t) => t.tradingDay)).size,
    wins: wins.length,
    losses: losses.length,
    flat: trades.length - wins.length - losses.length,
    averageWin: wins.length ? won / wins.length : null,
    averageLoss: losses.length ? -lost / losses.length : null,
    factor: lost ? (won / lost).toFixed(2) : won ? '∞' : '—',
  }
}
