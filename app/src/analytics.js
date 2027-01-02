import { round } from './engine.js'
import { tradeSession } from './journal-context.js'
import { cashLabel, market, marketSymbols, pointValue } from './markets.js'
import { escapeHtml as esc } from './markup.js'

// Allow room for the exchange date rollover inside the JS Date range.
const validTime = (time) => Number.isSafeInteger(time) && time >= 0 && time < 8.64e12 - 86400
export const completeExit = (t) =>
  marketSymbols.includes(t.symbol) && Number.isFinite(t.net) && validTime(t.end)

// Only the entry snapshot proves which stop was in place at the fill.
// A trailing stop, a later bracket or an average after scaling in can't do that.
function netR(t) {
  const { symbol, qty, dir, entry, journal, entryView } = t
  const stop = journal?.initialStop ?? entryView?.initialStop
  const original = journal?.entryPrice ?? entryView?.price ?? entry
  const size = journal?.entryQty ?? entryView?.qty ?? qty
  if (
    !Number.isFinite(stop) ||
    stop <= 0 ||
    !Number.isFinite(entry) ||
    entry <= 0 ||
    original !== entry ||
    ![1, -1].includes(dir) ||
    !Number.isSafeInteger(qty) ||
    qty < 1 ||
    !Number.isSafeInteger(size) ||
    size < qty
  )
    return null
  // Allocate risk to the quantity actually closed. Net already includes both fees.
  const risk = round((entry - stop) * dir * pointValue(symbol) * qty, symbol)
  if (!(risk > 0) || !Number.isFinite(risk)) return null
  const value = t.net / risk
  return Number.isFinite(value) ? value : null
}

const windows = {
  Asia: '20–02',
  London: '02–08',
  'NY AM': '08–12',
  'NY lunch': '12–13',
  'NY PM': '13–17',
  Evening: '17–20',
}
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const bucket = (key) => ({ key, count: 0, wins: 0, net: 0 })
const empty = (keys = []) => new Map(keys.map((key) => [key, bucket(key)]))

function record(groups, key, trade) {
  if (!groups.has(key)) groups.set(key, bucket(key))
  const row = groups.get(key)
  row.count++
  if (trade.net > 0) row.wins++
  row.net = round(row.net + trade.net, trade.symbol)
}

// Input is the dashboard's single-quote, exit-ordered execution ledger.
// Entry comparisons share the journal's New York clock. Daily records use
// the calendar's exit trading date, including the 18:00 futures rollover.
export function executionStats(trades) {
  const session = empty(Object.keys(windows))
  const weekday = empty(weekdays)
  const hour = empty()
  const side = empty(['Long', 'Short'])
  const days = empty()
  const bins = [0, 0, 0, 0, 0]
  let wins = 0,
    losses = 0,
    winStreak = 0,
    lossStreak = 0,
    count = 0,
    total = 0

  for (const t of trades) {
    const start = validTime(t.start) && t.start <= t.end ? tradeSession(t) : null
    const date = start && new Date(start.local * 1000)
    record(session, start?.name ?? 'Unknown', t)
    record(hour, start ? start.time.slice(0, 2) + ':00' : 'Unknown', t)
    record(weekday, date ? weekdays[(date.getUTCDay() + 6) % 7] : 'Unknown', t)
    record(side, t.dir === 1 ? 'Long' : t.dir === -1 ? 'Short' : 'Unknown', t)
    record(days, t.tradingDay, t)

    wins = t.net > 0 ? wins + 1 : 0
    losses = t.net < 0 ? losses + 1 : 0
    winStreak = Math.max(winStreak, wins)
    lossStreak = Math.max(lossStreak, losses)

    const r = netR(t)
    if (r == null) continue
    bins[r <= -1 ? 0 : r < 0 ? 1 : r === 0 ? 2 : r < 1 ? 3 : 4]++
    total += r
    count++
  }
  let best, worst
  for (const day of days.values()) {
    if (!best || day.net > best.net) best = day
    if (!worst || day.net < worst.net) worst = day
  }
  return {
    session: [...session.values()],
    hour: [...hour.values()].sort((a, b) => a.key.localeCompare(b.key)),
    weekday: [...weekday.values()],
    side: [...side.values()],
    best,
    worst,
    days: days.size,
    winStreak,
    lossStreak,
    risk: { count, bins, mean: count ? total / count : null },
  }
}

const tone = (value) => (value > 0 ? 'is-gain' : value < 0 ? 'is-loss' : '')
const groups = ['Session', 'Hour', 'Weekday']

function breakdown(stats, symbol) {
  const quote = market(symbol).quote
  const name = 'entry-' + quote
  const options = groups.map(
    (group, i) => `<label>
    <input type="radio" name="${name}" value="${group}" aria-controls="${name}-${group}" ${i ? '' : 'checked'}>
    <span>${group}</span>
  </label>`,
  )

  const panels = groups.map((group) => {
    const rows = stats[group.toLowerCase()]
    const scroll = rows.length + stats.side.length > 9
    const peak = Math.max(...rows.concat(stats.side).map((row) => Math.abs(row.net)))
    const row = ({ key, count, wins, net }) => {
      const width = peak ? (50 * Math.abs(net)) / peak : 0
      return `<tr${count ? '' : ' class="an-unused"'}>
        <th scope="row"><span class="an-key">${esc(key)}${windows[key] ? ` <small>${windows[key]}</small>` : ''}</span></th>
        <td>${count}</td>
        <td>${count ? ((100 * wins) / count).toFixed(1) + '%' : '—'}</td>
        <td aria-hidden="true"><div class="an-track"><i class="${tone(net)}" style="width:${width}%"></i></div></td>
        <td class="${tone(net)}">${count ? cashLabel(symbol, net) : '—'}</td>
      </tr>`
    }
    return `<div class="an-panel" data-by="${group}" id="${name}-${group}" ${scroll ? 'tabindex="0" role="region" aria-label="Scroll for more rows"' : ''}>
      <table aria-label="${quote} results by entry ${group.toLowerCase()} in New York time and by direction">
        <thead><tr><th scope="col">${group}${scroll ? ` <span>· ${rows.length} ↕</span>` : ''}</th><th scope="col">Trades</th><th scope="col">Win rate</th>
          <th aria-hidden="true"></th><th scope="col">Net P&amp;L</th></tr></thead>
        <tbody>${rows.map(row).join('')}</tbody>
        <tfoot>${stats.side.map(row).join('')}</tfoot>
      </table>
    </div>`
  })
  return `<section class="ses-box an-breakdown">
    <div class="an-head">
      <h3>Trade breakdown</h3>
      <div class="an-switch" role="radiogroup" aria-label="Group ${quote} trades by entry">${options.join('')}</div>
    </div>
    <p class="ses-caption">Entry time in New York (ET) · After fees</p>
    ${panels.join('')}
  </section>`
}

const bands = [
  ['≤ −1R', 'Loss of 1R or more'],
  ['−1 to 0', 'Loss under 1R'],
  ['Flat', 'Break-even after fees'],
  ['0 to 1', 'Gain under 1R'],
  ['≥ 1R', 'Gain of 1R or more'],
]
function distribution({ bins, count }) {
  if (!count)
    return `<p class="an-empty">No qualifying stops recorded. Set a stop at entry to track results in R.</p>`
  const peak = Math.max(...bins)
  return `<dl class="an-bins" aria-label="Closed trades by net R">
    ${bands
      .map(
        ([label, description], i) => `<div class="${tone(i - 2)}" title="${description}">
      <dt aria-label="${description}">${label}</dt>
      <dd style="--height:${(100 * bins[i]) / peak}%">${bins[i]}</dd>
    </div>`,
      )
      .join('')}
  </dl>`
}

function consistency(stats, trades, stamp) {
  const { risk, best, worst, days, winStreak, lossStreak } = stats
  const { symbol } = trades[0]
  const mean = risk.mean == null ? null : round(risk.mean)
  const value = mean == null ? '—' : (mean > 0 ? '+' : '') + mean.toFixed(2).replace('-', '−') + 'R'
  const day = (label, { key, net }) => {
    const date = stamp(key * 86400)
    return `<div><dt>${label}</dt><dd>
      <b class="${tone(net)}">${cashLabel(symbol, net)}</b>
      <button type="button" data-session="day" data-day="${key}" aria-label="View all trades for ${date}">${date} ↗</button>
    </dd></div>`
  }
  const records =
    days === 1
      ? day('Trading day', best)
      : best === worst
        ? `<div><dt>All ${days} days tied</dt><dd>${cashLabel(symbol, best.net)} per day</dd></div>`
        : day('Best day', best) + day('Worst day', worst)
  return `<section class="ses-box an-risk">
    <div class="an-head">
      <h3>Expectancy</h3>
      <strong class="${tone(mean)}">${value}</strong>
    </div>
    <p class="ses-caption" title="Average of net P&amp;L divided by initial stop risk for the quantity closed. Excludes missing stops and changes to the average entry.">Average net R · ${risk.count} of ${trades.length} ${trades.length === 1 ? 'exit' : 'exits'} with initial risk</p>
    ${distribution(risk)}
    <dl class="an-records">
      ${records}
      <div><dt>Longest win streak</dt><dd>${winStreak}</dd></div>
      <div><dt>Longest loss streak</dt><dd>${lossStreak}</dd></div>
    </dl>
  </section>`
}

export function analyticsCards(trades, stamp) {
  const stats = executionStats(trades)
  return `<div class="an-cards">
    ${breakdown(stats, trades[0].symbol)}
    ${consistency(stats, trades, stamp)}
  </div>`
}
