import { bar, lower, series, gapLimit } from './engine.js'
import { checkSecondCursor } from './history.js'
import { hasSeconds } from './markets.js'

// Never derive a provider from the desired timeframe. In particular, the
// two NQ archives are independent even when an entire minute happens to match.
export function secondSource(id) {
  if (id === 'pair-60') return 'pair-1'
  if (id === 'MNQ-60') return 'MNQ-1'
  if (id === 'MES-60') return 'MES-1'
  return null
}

export function useSeconds(session, tape, detail) {
  // While a trade can fill, use the same execution resolution at every
  // clock speed. Recheck a cached read if the user submitted an order.
  const order = session.account?.open ?? session.account?.pending
  if (order && detail) {
    const start = order.start ?? tape.times[session.i]
    const rows = detail.tape.data[order.symbol]
    if (!rows) return false
    const index = lower(rows, start + 1, 6) - 1
    const lag = session.source === 'pair-60' ? gapLimit(1) : 0
    if (index < 0 || start - rows[index * 6] > lag) return false
  }
  return (
    session.base === 60 &&
    session.realTime !== false &&
    (session.speed <= 10 || !!order) &&
    hasSeconds(session.active) &&
    (!session.source || !!secondSource(session.source)) &&
    !tape.ends.has(session.i)
  )
}

// Compare every leg of the last completed candle before switching to intrabar
// playback. No already-visible print may be lost, repeated, or used to fill.
export function secondCursor(minutes, seconds, index) {
  if (minutes.data.NQ || seconds.data.NQ) return null
  const start = minutes.times[index]
  const end = start + 59
  const i = lower(seconds.times, end + 1) - 1
  checkSecondCursor(seconds, i, end)
  if (seconds.ends.has(i) || i + 1 >= seconds.times.length) return null
  const next = seconds.times[i + 1]
  if (Math.floor(next / 60) * 60 !== minutes.times[index + 1]) return null
  for (const [symbol, feed] of Object.entries(minutes.data)) {
    const expected = bar(feed, lower(feed, end + 1, 6) - 1, symbol)
    const actual = series(seconds.data[symbol], end, 60, 1, symbol)[0]
    if (!expected || !actual || Object.keys(expected).some((k) => expected[k] !== actual[k]))
      return null
  }
  return { tape: seconds, i, end }
}

// An empty second on a thin tape consumes market time, but a session break
// should not make a trader wait overnight for the next open.
export function nextDelay(tape, index) {
  const next = tape.times[index + 1]
  return next == null || tape.ends.has(index) ? tape.base : next - tape.times[index]
}

export function elapsedStep(tape, index, seconds, cursor = tape.times[index]) {
  const next = tape.times[index + 1]
  if (next == null || tape.ends.has(index)) {
    if (seconds < tape.base) return null
    return { to: index + 1, remainder: 0 }
  }
  const until = cursor + Math.floor(seconds)
  if (next > until) return null
  const to = lower(tape.times, until + 1) - 1
  return { to, remainder: seconds - (tape.times[to] - cursor) }
}

// Each update is an archived one-second OHLCV record, including same-price volume.
// On paired tapes always visit the other leg if it can change an order, and
// never look across a session or gap while finding the next active symbol.
export function nextUpdateIndex(tape, index, active, traded) {
  const next = index + 1
  if (next >= tape.times.length) return index
  if (tape.ends.has(index) || (traded && traded !== active)) return next
  const stop = tape.breaks[lower(tape.breaks, next)] ?? tape.times.length - 1
  const feed = tape.data[active]
  const at = feed[lower(feed, tape.times[next], 6) * 6]
  if (at == null || at >= tape.times[stop]) return stop
  return lower(tape.times, at)
}

export function playbackMode(s) {
  if (s.realTime === false) return 'bars'
  if (s.base === 1 && hasSeconds(s.active, s.source) && s.byUpdate) return 'updates'
  return 'clock'
}

export function switchPace(s, mode) {
  const current = playbackMode(s)
  if (current === mode) return
  const speeds = { clock: 'clockSpeed', bars: 'barSpeed', updates: 'updateSpeed' }
  if (!Object.hasOwn(speeds, mode)) throw Error('Unknown replay mode.')
  if (mode === 'updates' && (s.base !== 1 || !hasSeconds(s.active, s.source)))
    throw Error('By update requires a one-second replay source.')
  s[speeds[current]] = s.speed
  s.realTime = mode !== 'bars'
  s.byUpdate = mode === 'updates'
  const initial = mode === 'clock' ? s.speed : Math.min(mode === 'bars' ? 2 : 1, s.speed)
  s.speed = s[speeds[mode]] ?? initial
}
