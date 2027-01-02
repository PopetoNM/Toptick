// Fixed ET windows on US index futures. Times are the feed's wall clock,
// independent of the chart display zone. All output starts at observation time.
import { isExtra } from '../markets.js'
import { cash, clock, windowOf } from './sessions.js'
import { gap, raid, bounds } from './liquidity.js'

const hour = 3600
const minutes = 60
const mid = (a) => (a.high + a.low) / 2
const overlays = (id, name, alias, help, lines) => ({
  id,
  name,
  alias: 'ICT ' + alias,
  help,
  overlay: true,
  lines,
})

// A roll must actually be observed. Exclude ordinary outages and incomplete
// 17:00 closes, including shortened sessions. Sunday evening belongs to Monday.
function openingGaps(t) {
  if (isExtra(t.symbol)) return NaN
  const s = clock(t)
  const week = s.date - ((s.weekday + 6) % 7)
  const old = t.prev('opening', null)
  let weekly = week === old?.week ? old.weekly : NaN
  let daily = s.fresh ? null : old.daily
  if (s.fresh && s.x === -6 * hour && s.weekday >= 1 && s.weekday <= 5 && s.step <= hour) {
    const monday = s.weekday === 1
    const pause = (monday ? 49 : 1) * hour
    const b = t.b()
    const prior = t.b(1)
    if (b.time - prior.time === pause + s.step && b.open !== prior.close) {
      daily = [b.open, prior.close, (b.open + prior.close) / 2]
      if (monday) weekly = daily[2]
    }
  }
  t.put('opening', { week, weekly, daily })
  return [daily?.[0], daily?.[1], daily?.[2], weekly]
}

function london({ t, s }) {
  const asia = windowOf(t, s, 'asia', -4 * hour, 0).done
  const hunt = windowOf(t, s, 'hunt', 2 * hour, 5 * hour).live
  if (
    !asia ||
    !hunt ||
    s.x >= 5 * hour ||
    hunt.first !== 2 * hour ||
    hour % s.step !== 0 ||
    hunt.gap > Math.max(s.step, 60)
  )
    return NaN
  let setup = t.prev('judas', null)
  const b = t.b()
  if (setup?.date !== s.date) setup = null
  if (!setup && (b.low < asia.low || b.high > asia.high)) {
    const d = raid(b, asia)
    setup = { date: s.date, d, tip: d > 0 ? b.low : b.high }
  }
  const d = setup?.d
  if (
    d &&
    (d > 0 ? b.high >= asia.high || b.close < setup.tip : b.low <= asia.low || b.close > setup.tip)
  )
    setup = { date: s.date, d: 0 }
  t.put('judas', setup)
  return [asia.high, asia.low, setup?.d ? mid(asia) : NaN, setup?.d ? setup.tip : NaN]
}

function silverBullet({ t, s, end }) {
  const start = Math.floor(s.x / hour) * hour
  if (![3, 10, 14].includes(start / hour) || start >= end) return NaN
  const window = windowOf(t, s, 'shot' + start, start, start + hour).live
  if (window.first !== start || window.gap > Math.max(s.step, 60) || hour % s.step !== 0) return NaN
  const old = t.prev('bullet', null)
  let shot = old?.date === s.date && old.start === start ? old : null
  const b = t.b()
  if (
    !shot &&
    s.x >= start + 2 * s.step &&
    b.time - t.b(1).time === s.step &&
    b.time - t.b(2).time === 2 * s.step
  ) {
    const z = gap(t)
    if (z) shot = { date: s.date, start, z }
  }
  const z = shot?.z
  if (z && (z.d > 0 ? b.low <= z.low : b.high >= z.high)) shot = { ...shot, z: null }
  return bounds(t.put('bullet', shot)?.z)
}

function venom({ t, s, active }) {
  const range = windowOf(t, s, 'box', 8 * hour, 9.5 * hour).done
  if (!range || !active || s.x >= 11 * hour) return NaN
  const b = t.b()
  let state = t.prev('venom', null)
  if (state?.date !== s.date) state = null
  if (!state && (b.high > range.high || b.low < range.low)) {
    // A two-sided sweep has ambiguous intrabar order.
    state = { date: s.date, d: Number(b.low < range.low) - Number(b.high > range.high) }
  }
  if (state?.d) {
    const d = state.d
    if (d > 0 ? b.high >= range.high : b.low <= range.low) state = { date: s.date, d: 0 }
    else if (!state.reclaimed && b.close > range.low && b.close < range.high)
      state = { ...state, reclaimed: true, trigger: d > 0 ? b.high : b.low }
  }
  t.put('venom', state)
  return [range.high, mid(range), range.low, state?.trigger]
}

// Split the dealing range around the 17:00–18:00 maintenance break. An
// absent afternoon or a weekend must never bridge to the next evening.
function dealingRange({ t, s }) {
  const previous = t.prev('lastDate', null)
  if (previous !== s.date) {
    t.put('lastDate', s.date)
    t.put('consecutive', previous === s.date - 1)
  }
  const afternoon = windowOf(t, s, 'pm', 14 * hour, 17 * hour).prior
  const evening = windowOf(t, s, 'evening', -6 * hour, -4 * hour).done
  if (!afternoon || !evening || !t.prev('consecutive', false) || s.weekday === 1 || s.x >= 8 * hour)
    return NaN
  const high = Math.max(afternoon.high, evening.high)
  const low = Math.min(afternoon.low, evening.low)
  return [high, low, high + high - low, low - (high - low)]
}

const macros = [
  [590, 610],
  [650, 670],
  [710, 730],
  [790, 820],
  [915, 945],
]
function macroMove({ t, s, end }) {
  const slot = macros.find(([a, b]) => a * minutes <= s.x && s.x < b * minutes)
  if (!slot || slot[1] * minutes > end) return NaN
  const start = slot[0] * minutes
  const stop = slot[1] * minutes
  const live = windowOf(t, s, 'macro' + start, start, stop).live
  if (live.first !== start || (stop - start) % s.step !== 0 || live.gap > Math.max(s.step, 60))
    return NaN
  return [live.close - live.open, live.high - live.open, live.low - live.open]
}

export default [
  {
    ...overlays(
      'opening-gaps',
      'New Day & New Week Opening Gaps',
      'NDOG NWOG new day opening gap new week opening gap consequent encroachment',
      'US futures only. At 18:00 ET compare the open with the prior 17:00 close. Show both edges and midpoint for nonzero gaps. The Sunday gap midpoint stays through Friday. Requires aligned bars of an hour or less.',
      ['Open', 'Prior close', 'Day midpoint', 'Week midpoint'],
    ),
    cashOnly: true,
    warmupDays: 8,
    calc: openingGaps,
  },
  cash(
    overlays(
      'judas',
      'London Judas Swing',
      'Asia range Asian session London killzone liquidity sweep',
      'Watch the 20:00–00:00 range from 02:00 to 05:00. If the first breach raids one side and closes inside, show the midpoint and raid tip until the opposite edge trades or a close passes the tip.',
      ['Asia high', 'Asia low', 'Midpoint', 'Raid tip'],
    ),
    london,
  ),
  cash(
    overlays(
      'silver-bullet',
      'Silver Bullet Fair Value Gap',
      'SB FVG London New York killzone imbalance',
      'First three-bar gap wholly inside each 03:00–04:00, 10:00–11:00 or 14:00–15:00 window. Requires consecutive bars. Ends on full wick fill or at the hour. No later gap replaces it in that window.',
      ['Upper', 'Midpoint', 'Lower'],
    ),
    silverBullet,
  ),
  cash(
    overlays(
      'venom',
      'Venom Opening Range',
      'New York open liquidity sweep Venom model',
      'From 09:30 to 11:00 show the completed 08:00–09:30 range. After a one-sided breach mark the first close back inside by its high after a low sweep or low after a high sweep. Hitting the opposite side cancels the mark.',
      ['High', 'Midpoint', 'Low', 'Reclaim trigger'],
    ),
    venom,
  ),
  cash(
    overlays(
      'cbdr',
      'Central Bank Dealers Range',
      'CBDR projections dealing range',
      'Combine the previous 14:00–17:00 and 18:00–20:00 ranges, skipping the maintenance break and weekends. From 20:00 until 08:00 project one full range beyond each extreme.',
      ['High', 'Low', 'Upper extension', 'Lower extension'],
    ),
    dealingRange,
  ),
  cash(
    {
      id: 'macros',
      name: 'New York Macro Windows',
      alias: 'ICT macro times AM PM killzones',
      lines: ['Net points', 'High excursion', 'Low excursion'],
      levels: [0],
      help: 'Points from each window open at 09:50–10:10, 10:50–11:10, 11:50–12:10, 13:10–13:40 and 15:15–15:45. Tracks net movement and both extremes only inside each window.',
    },
    macroMove,
  ),
]
