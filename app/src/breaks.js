import { displayTime } from './chart-time.js'
import { date, gapLimit } from './engine.js'
import { isMini, market } from './markets.js'

const minute = 60
const hour = 3600
const day = 86400

// Special closes in the 2019–2026 archives. Match BOTH edges of each window.
// Treat unknown dates as ordinary trading days, even near a known holiday.
function schedule(windows) {
  const result = new Map()
  for (const [close, daysUntilReopen, dates] of windows) {
    for (const d of dates.trim().split(/\s+/)) result.set(d, { close, daysUntilReopen })
  }
  return result
}

// Close in ET hours, calendar days to the next 18:00 ET open, close dates.
const futures = schedule([
  [
    13,
    0,
    `
    2019-05-27 2019-07-04 2019-09-02 2019-11-28
    2020-01-20 2020-02-17 2020-05-25 2020-09-07 2020-11-26
    2021-01-18 2021-02-15 2021-05-31 2021-07-05 2021-09-06 2021-11-25
    2022-01-17 2022-02-21 2022-05-30 2022-06-20 2022-07-04 2022-09-05 2022-11-24
    2023-01-16 2023-02-20 2023-05-29 2023-06-19 2023-07-04 2023-09-04 2023-11-23
    2024-01-15 2024-02-19 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28
    2025-01-20 2025-02-17 2025-05-26 2025-06-19 2025-09-01 2025-11-27
    2026-01-19 2026-02-16 2026-05-25 2026-09-07 2026-11-26`,
  ],
  [13, 2, '2020-07-03 2025-07-04 2026-06-19 2026-07-03'],
  [13.25, 0, '2019-07-03 2023-07-03 2024-07-03 2025-07-03'],
  [13.25, 1, '2019-12-24 2024-12-24 2025-12-24'],
  [
    13.25,
    2,
    '2019-11-29 2020-11-27 2021-11-26 2022-11-25 2023-11-24 2024-11-29 2025-11-28 2026-11-27',
  ],
  [13.25, 3, '2020-12-24'],
  [17, 1, '2019-12-31 2024-12-31 2025-12-31'],
  [
    17,
    3,
    `2020-04-09 2020-12-31 2021-12-23 2022-04-14 2022-12-23
           2022-12-30 2023-12-22 2023-12-29 2024-03-28 2025-04-17`,
  ],
  [9.25, 2, '2021-04-02 2023-04-07 2026-04-03'],
  [9.5, 0, '2025-01-09'],
])

// Dukascopy's Christmas and New Year breaks resume near 17:00 New York.
const fx = schedule([
  [3, 0, '2019-12-25 2023-12-25 2024-12-25 2025-12-25'],
  [3, 2, '2020-12-25'],
  [17, 1, '2019-12-31 2024-12-31 2025-12-31'],
  [17, 3, '2020-12-31 2023-12-29'],
])

// Inputs are adjacent bar OPEN times in source seconds. Only call this at a
// replay boundary. chartBreak also filters adjacent bars and sparse prints.
export function classifyBreak(symbol, last, next, base = minute) {
  if (next == null) return { kind: 'end', label: 'End of local data', emptySeconds: 0 }
  const emptySeconds = Math.max(0, next - last - base)
  const gap = { kind: 'gap', label: 'Data gap', emptySeconds }
  const instrument = market(symbol)
  if (instrument.symbol !== symbol || instrument.kind === 'crypto') return gap

  // Futures already encode ET wall time. Convert the two FX endpoints
  // independently so that a DST weekend can last 47, 48 or 49 UTC hours.
  const forex = instrument.kind === 'fx'
  const before = forex ? displayTime(last, 'ET', base, symbol) : last
  const after = forex ? displayTime(next, 'ET', base, symbol) : next
  const midnight = Math.floor(before / day) * day
  const weekday = new Date(before * 1000).getUTCDay()
  const reopen = (forex ? 17 : 18) * hour

  // A bucket may straddle a schedule edge. Count only uncovered time on
  // either side. A missing evening or morning must remain a data gap.
  function matches(close, open) {
    const start = midnight + close
    const end = midnight + open
    // Yahoo occasionally stamps the final E-mini print exactly at the close.
    const closingPrint = isMini(symbol) && base === minute && before === start
    if ((!closingPrint && before >= start) || after + base <= end) return false
    const extra = Math.max(0, start - before - base) + Math.max(0, after - end)
    return extra < gapLimit(forex ? minute : 1)
  }

  const d = date(before)
  const special = (forex ? fx : futures).get(d)
  if (special && matches(special.close * hour, special.daysUntilReopen * day + reopen))
    return { kind: 'holiday', label: 'Holiday', emptySeconds }
  if (weekday === 5 && matches(17 * hour, 2 * day + reopen))
    return { kind: 'weekend', label: 'Weekend', emptySeconds }
  if (forex || weekday === 0 || weekday === 6) return gap

  if (d <= '2021-06-25' && matches(16.25 * hour, 16.5 * hour))
    return { kind: 'maintenance', label: 'Trading pause', emptySeconds }
  // A few 2020 sessions contain a 17:59 print just before the 18:00 roll.
  if (
    weekday < 5 &&
    (matches(17 * hour, reopen) ||
      matches(17 * hour, reopen - minute) ||
      (before >= midnight + reopen - minute && matches(reopen, reopen)))
  )
    return { kind: 'maintenance', label: 'Maintenance', emptySeconds }
  return gap
}

// Only label once the next candle is revealed. A daily or longer bucket
// cannot establish the close and reopen times required for classification.
export function chartBreak(symbol, last, next, base = minute) {
  if (last == null || next == null || base >= day || next - last <= base) return null
  const delta = next - last
  const limit = gapLimit(base < minute ? 1 : minute)
  if (delta <= limit && delta < 15 * minute) return null
  const result = classifyBreak(symbol, last, next, base)
  return result.kind === 'gap' && delta <= limit ? null : result
}
