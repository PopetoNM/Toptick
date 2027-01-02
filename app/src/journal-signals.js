import { bucket, clock, lower, series } from './engine.js'
import { market, formatPrice, sourceZone } from './markets.js'
import { comparison, diverged, swing } from './structure.js'
import { detectDrawingContext } from './journal-context.js'

// A sweep needs a break and a close back inside. Look only at finished
// candles before entry. A resting order may fill on the entry bar's open.
function history(feed, symbol, start, frame) {
  if (!feed?.length) return []
  const until = bucket(start, frame, symbol)
  // Limit work on a long second tape, including sessions with sparse data.
  const from = lower(feed, until - 128 * frame, 6) * 6
  const rows = series(
    feed.subarray ? feed.subarray(from) : feed.slice(from),
    until - 1,
    frame,
    128,
    symbol,
  )
  if (rows.at(-1)?.time !== until - frame) return []
  // A break in the data cannot be treated as a divergence or a reclaim.
  for (let i = rows.length - 1; i > 0; i--)
    if (rows[i].time - rows[i - 1].time !== frame) return rows.slice(i)
  return rows
}

const edge = (dir) => (dir > 0 ? 'high' : 'low')
function pivot(rows, i, dir) {
  const key = edge(dir)
  return (rows[i][key] - rows[i - 1][key]) * dir > 0 && (rows[i][key] - rows[i + 1][key]) * dir > 0
}

function liquidity(t, rows, tick) {
  const { dir, entry } = t
  const target = t.journal?.initialTarget ?? t.target
  const planned = target > 0 && (target - entry) * dir > 0
  if (
    !planned &&
    (!['Target', 'Flatten', 'Reduce', 'Reverse'].includes(t.why) || (t.exit - entry) * dir <= 0)
  )
    return
  const price = planned ? target : t.exit
  const key = edge(dir)
  const tolerance = planned ? 2 * tick : tick
  let extreme = -Infinity
  const hits = []
  for (let i = rows.length - 1; i >= 1; i--) {
    const value = rows[i][key]
    if (
      i < rows.length - 1 &&
      (value - entry) * dir > 0 &&
      Math.abs(value - price) <= tolerance + 1e-8 &&
      extreme <= value * dir + tick + 1e-8 &&
      pivot(rows, i, dir)
    )
      hits.push(value)
    extreme = Math.max(extreme, value * dir)
  }
  if (!hits.length) return
  hits.sort((a, b) => Math.abs(a - price) - Math.abs(b - price))
  const equal = hits.find((v, i) =>
    hits.slice(i + 1).some((other) => Math.abs(other - v) <= tick + 1e-8),
  )
  return {
    name: equal != null ? (dir > 0 ? 'EQH' : 'EQL') : dir > 0 ? 'BSL' : 'SSL',
    price: equal ?? hits[0],
    evidence:
      (equal != null ? 'Equal ' + key + 's' : 'Swing ' + key) +
      (planned ? ' near TP' : ' near exit'),
  }
}

// Compare the same two time windows on MNQ and MES. Both contracts must
// have a confirmed swing at the reference time and complete coverage since.
function signals(t, rows, other, peer, tick) {
  const { dir, symbol, entry } = t
  const key = edge(-dir)
  const price = (v) => formatPrice(symbol, v)
  const stop = t.journal?.initialStop ?? t.stop
  const risk = (entry - stop) * dir
  const near = (v) =>
    stop > 0 &&
    risk > 0 &&
    (entry - v) * dir > 0 &&
    Math.abs(v - stop) <= Math.max(tick * 4, risk * 0.2) + 1e-8
  const aligned = new Map(other.map((b, i) => [b.time, i]))
  const found = {}
  for (let i = rows.length - 1; i >= Math.max(3, rows.length - 5); i--) {
    const bar = rows[i]
    const time = clock(bar.time) + ' ' + sourceZone(symbol)
    for (let j = i - 2; j >= Math.max(1, i - 24); j--) {
      const here = swing(rows, j, i, dir, tick)
      if (!here) continue
      const { level } = here
      if (here.swept && near(bar[key]) && !found['Liq sweep']) {
        found['Liq sweep'] =
          time +
          ' · ' +
          price(bar[key]) +
          ' swept ' +
          price(level) +
          ' and closed back ' +
          (dir > 0 ? 'above' : 'below') +
          ' it. SL ' +
          price(stop) +
          '.'
      }
      if (!peer || found.SMT) continue
      const a = aligned.get(rows[j].time),
        b = aligned.get(bar.time)
      if (!(a > 0 && b - a === i - j)) continue
      const there = swing(other, a, b, dir, market(peer).tick)
      if (!there || !diverged(here, there)) continue
      const broke = here.swept
      const leader = broke ? symbol : peer
      const held = broke ? peer : symbol
      const swept = broke ? level : there.level
      const protectedLevel = broke ? there.level : level
      // Ignore divergences invalidated before the entry.
      if ((broke ? other.slice(b) : rows.slice(i)).some((c) => (protectedLevel - c[key]) * dir > 0))
        continue
      found.SMT =
        time +
        ' · ' +
        leader +
        ' swept ' +
        formatPrice(leader, swept) +
        ' while ' +
        held +
        ' held its ' +
        key +
        ' at ' +
        formatPrice(held, protectedLevel) +
        '.'
    }
  }
  return found
}

export function detectTradeContext(t, journal, feeds) {
  const feed = feeds[t.symbol]
  const drawn = detectDrawingContext(t, journal, feed)
  const frame = journal.tf || journal.base
  if (!feed?.length || !(frame >= journal.base && frame <= 3600)) return drawn
  const rows = history(feed, t.symbol, t.start, frame)
  if (rows.length < 3) return drawn
  const peer = comparison(t.symbol)
  const paired = peer ? history(feeds[peer], peer, t.start, frame) : []
  const tick = market(t.symbol).tick
  const trade = { ...t, journal }
  const evidence = signals(trade, rows, paired, peer, tick)
  return {
    target: drawn.target || liquidity(trade, rows, tick),
    confluences: [...new Set([...drawn.confluences, ...Object.keys(evidence)])],
    evidence,
  }
}
