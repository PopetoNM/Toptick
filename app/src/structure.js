import { afterBucket } from './engine.js'
import { market } from './markets.js'

export const comparison = (symbol) => (symbol === 'MNQ' ? 'MES' : symbol === 'MES' ? 'MNQ' : null)

const tones = { up: 'gain', down: 'loss' }
export const structureLibrary = {
  smt: {
    name: 'SMT Divergence',
    help: 'Compare shared MNQ and MES swings. Choose a sweep and reclaim while the other contract holds, or two opposing swings confirmed by the next close. The label names the contract that broke the level.',
    settings: { confirmation: 'sweep', lookback: 24, marks: 8, ...tones },
  },
  sweep: {
    name: 'Liquidity Sweeps',
    help: 'A wick takes an untouched swing by at least one tick and closes back inside. Uses confirmed candles only.',
    settings: { lookback: 24, marks: 6, ...tones },
  },
  fvg: {
    name: 'Fair Value Gaps',
    help: 'Non-overlapping wicks on the first and third candles form a gap. The dashed line marks 50%. Zones end on a full fill or a break in the data.',
    settings: { minTicks: 1, marks: 6, ...tones },
  },
  cisd: {
    name: 'Change in State of Delivery (CISD)',
    help: 'Marks a close through the opening price of the preceding run of opposite candles. A doji or a gap in the data resets the run.',
    settings: { run: 2, marks: 6, ...tones },
  },
}
export const isStructure = (type) => Object.hasOwn(structureLibrary, type)

// Journal and chart use identical one-bar shoulders, first breach and reclaim rules.
// dir +1 tests the lows for a bullish signal, -1 tests the highs for a bearish one.
function pivot(rows, j, dir) {
  const key = dir > 0 ? 'low' : 'high'
  const value = rows[j][key]
  return (rows[j - 1][key] - value) * dir > 0 && (rows[j + 1][key] - value) * dir > 0
}

export function swing(rows, j, i, dir, tick) {
  const key = dir > 0 ? 'low' : 'high'
  const level = rows[j][key]
  const beyond = (bar) => (level - bar[key]) * dir
  if (!pivot(rows, j, dir)) return
  for (let k = j + 2; k < i; k++) if (beyond(rows[k]) > 0) return
  const distance = beyond(rows[i])
  return {
    level,
    broke: distance >= tick - 1e-8,
    held: distance <= 0,
    swept: distance >= tick - 1e-8 && (rows[i].close - level) * dir > 0,
  }
}

export function diverged(main, other) {
  return (main.swept && other.held) || (other.swept && main.held)
}

function findSwing(rows, peer, i, first, spec, symbol, dir) {
  const smt = spec.type === 'smt'
  const confirmed = smt && spec.confirmation === 'pivots'
  if (confirmed) {
    // At close i we can finally know whether i - 1 was a second shared pivot.
    i--
    if (i - first < 3 || !pivot(rows, i, dir) || !pivot(peer, i, dir)) return
  }
  const partner = comparison(symbol)
  const tick = market(symbol).tick
  for (let j = i - 2; j >= Math.max(first + 1, i - spec.lookback); j--) {
    const here = swing(rows, j, i, dir, tick)
    if (!here) continue
    if (smt) {
      const there = swing(peer, j, i, dir, market(partner).tick)
      if (!there) continue
      if (confirmed) {
        if (here.broke === there.broke) continue
        const held = here.broke ? peer : rows
        const key = dir > 0 ? 'low' : 'high'
        if ((held[i][key] - held[j][key]) * dir <= 0) continue
      } else if (!diverged(here, there)) continue
    } else if (!here.swept) continue
    return {
      start: j,
      end: i,
      dir,
      price: here.level,
      tip: rows[i][dir > 0 ? 'low' : 'high'],
      leader: here.broke ? symbol : partner,
    }
  }
}

// Compute once per newly revealed close. A rewind, re-aggregation or trimmed
// slice invalidates indices. Neither the developing candle nor a later reclaim
// may move an existing signal. Gaps alone have a live right edge.
export function structureTracker(spec, symbol) {
  let index = 0,
    head,
    last,
    step,
    first = 0,
    run = 0,
    direction = 0,
    origin = -1,
    peerIndex = 0,
    peerHead
  let events = [],
    open = [],
    aligned = []
  const { type } = spec
  const smt = type === 'smt'
  return (rows, tf, through, peer = []) => {
    if (!Number.isFinite(through) || (smt && !comparison(symbol))) return []
    let count = rows.length
    while (count && afterBucket(rows[count - 1].time, tf, symbol) > through) count--
    if (
      tf !== step ||
      rows[0] !== head ||
      count < index ||
      rows[index - 1] !== last ||
      (smt && peer[0] !== peerHead)
    ) {
      origin = -1
      index = first = run = direction = peerIndex = 0
      events = []
      open = []
      aligned = []
      step = tf
      head = rows[0]
      peerHead = peer[0]
    }
    for (; index < count; index++) {
      const i = index,
        b = rows[i]
      if (i && afterBucket(rows[i - 1].time, tf, symbol) !== b.time) {
        first = i
        run = i
        direction = 0
        origin = -1
        open = []
      }
      if (smt) {
        while (peerIndex < peer.length && peer[peerIndex].time < b.time) peerIndex++
        if (peer[peerIndex]?.time !== b.time) {
          first = i + 1
          continue
        }
        aligned[i] = peer[peerIndex]
      }
      if (type === 'fvg') {
        for (const zone of open) {
          zone.end = i
          if (zone.dir > 0 ? b.low <= zone.price : b.high >= zone.price) zone.filled = true
        }
        open = open.filter((zone) => !zone.filled)
        if (i - first < 2) continue
        const a = rows[i - 2]
        const minimum = market(symbol).tick * spec.minTicks - 1e-8
        const up = b.low - a.high >= minimum
        if (!up && a.low - b.high < minimum) continue
        const zone = {
          start: i - 2,
          end: i,
          dir: up ? 1 : -1,
          price: up ? a.high : a.low,
          tip: up ? b.low : b.high,
        }
        events.push(zone)
        open.push(zone)
      } else if (type === 'cisd') {
        const side = Math.sign(b.close - b.open)
        if (side !== direction) {
          origin = side && direction && i - run >= spec.run ? run : -1
          run = i
          direction = side
        }
        // A reversal can take several candles to clear the prior run's open.
        if (origin >= 0 && (b.close - rows[origin].open) * side > 0) {
          events.push({ start: origin, end: i, dir: side, price: rows[origin].open })
          origin = -1
        }
      } else if (i - first >= 3) {
        for (const dir of [1, -1]) {
          const event = findSwing(rows, aligned, i, first, spec, symbol, dir)
          if (event) events.push(event)
        }
      }
    }
    last = rows[index - 1]
    return events
  }
}
