import { minuteProvider } from './markets.js'
import { bindAppUpdates } from './app-update-controls.js'
import {
  Activity,
  CalendarDays,
  ChartCandlestick,
  ChevronDown,
  RefreshCw,
  createElement,
} from 'lucide'

// Market timestamps encode the New York wall clock. Only scheduler timestamps
// represent instants, so only check times should follow the device time zone.
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
const local = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const localTime = (seconds) => (seconds ? local.format(seconds * 1000) : 'When online')
function range(from, to) {
  const format = (day) => (typeof day === 'number' ? day * 1000 : Date.parse(day + 'T00:00:00Z'))
  return date.formatRange(format(from), format(to)).replace(/\s*–\s*/g, '–')
}
const count = (n) => n.toLocaleString('en-US')
const result = (tone, label, note = '') => ({ tone, label, note })
const warning = (label, note) => result('warning', label, note)
const checking = () => result('checking', 'Checking…')

function weeklyResult(status, available, calendar) {
  if (status.includes('NQ removed'))
    return result(
      'quiet',
      'Removed',
      'To restore these candles, open Settings → Markets and choose Download.',
    )
  if (status.includes('connect London Strategic Edge'))
    return result(
      'quiet',
      available ? 'Offline only' : 'Key needed',
      'Connect your personal London Strategic Edge key in Updates.',
    )
  if (status.includes('access denied'))
    return warning('Access denied', 'Check your Global Markets account.')
  if (status.includes('rate limited'))
    return warning('On hold', 'The provider has temporarily limited downloads.')
  if (status.includes('limited history'))
    return warning('Partial', 'The provider sent only part of the requested history.')
  if (status.includes('local history full'))
    return warning('Storage full', 'The local history limit was reached. Earlier data was kept.')
  if (status.includes('invalid data'))
    return warning(
      'Update failed',
      calendar
        ? 'The new events didn’t pass our checks.'
        : 'The new prices didn’t pass our checks.',
    )
  if (status.includes('unavailable') || status.includes('update failed'))
    return warning('Update failed', 'Couldn’t download the latest data from the provider.')
  if (status.includes('stale'))
    return warning(
      'Out of date',
      calendar
        ? 'The provider sent an outdated calendar.'
        : 'The latest available prices are older than expected.',
    )
  if (available) return result('ready', 'Saved')
  return result('quiet', 'Not downloaded')
}

function tradeResult(ticks) {
  if (ticks.busy) {
    const action = { connect: 'Connecting…', disconnect: 'Disconnecting…', signup: 'Opening…' }
    return result('checking', action[ticks.action] || 'Checking…')
  }
  const status = typeof ticks.status === 'string' ? ticks.status : ''
  if (status.startsWith('Check the key format')) return warning('Check key format', status)
  if (status.startsWith('LSE rejected'))
    return warning('Key rejected', 'Check your personal key and try connecting again.')
  if (status.startsWith('Access denied'))
    return warning('Access denied', 'Enable Global Markets on your London Strategic Edge account.')
  if (status.startsWith('LSE limit'))
    return warning('On hold', 'The provider has temporarily limited downloads.')
  if (status.startsWith('LSE has no'))
    return warning('Out of date', 'The provider has no recent full days of trades.')
  if (status.startsWith('More days') || status.includes('interrupted'))
    return warning('Incomplete', 'The download stopped early. Completed days are saved.')
  if (status.startsWith('Could not check'))
    return warning('Check failed', 'Couldn’t check your connection to London Strategic Edge.')
  if (status.startsWith('Tick data failed'))
    return warning('Update failed', 'One day of trades failed our checks and was skipped.')
  if (ticks.tickIssue)
    return warning(
      'Local trades unavailable',
      'Could not read the Nasdaq-100 tick index. Saved files were kept.',
    )
  if (
    status &&
    !ticks.keySaved &&
    !status.startsWith('Updated.') &&
    !status.startsWith('No new complete days')
  )
    return warning(
      'Needs attention',
      status.replaceAll('LSE', 'London Strategic Edge').replace('NQ format', 'Nasdaq-100 format'),
    )
  if (!ticks.connected)
    return result(
      'quiet',
      ticks.entry ? 'Offline only' : 'Optional',
      ticks.entry
        ? 'Connect again to download more trades.'
        : 'Use a free London Strategic Edge key to download individual trades.',
    )
  if (!ticks.entry)
    return result('quiet', 'Connected', 'No complete trading days are available yet.')
  const missing = Array.isArray(ticks.empty)
    ? ticks.empty.filter((day) => Number.isSafeInteger(day) && day > 0 && day < 100000)
    : []
  const gap = missing.length
    ? 'No trades recorded on ' +
      date.format(missing.at(-1) * 86400000) +
      (missing.length > 1
        ? ' and ' + (missing.length - 1) + (missing.length === 2 ? ' other day' : ' other days')
        : '') +
      '.'
    : ''
  const current = status.startsWith('No new complete days')
    ? 'No newer full days are available yet.'
    : ''
  return result('ready', 'Ready to replay', [current, gap].filter(Boolean).join(' '))
}

export function marketSummary(s, ticks) {
  const checkingPrices = s.busy && !s.saving
  const prices = checkingPrices ? checking() : weeklyResult(s.priceStatus, s.coverage, false)
  const calendar = checkingPrices ? checking() : weeklyResult(s.calendarStatus, s.news, true)
  const trades = ticks && tradeResult(ticks)
  const rows = [prices, calendar, trades].filter(Boolean)
  const warnings = rows.filter((row) => row.tone === 'warning').length
  const busy = rows.some((row) => row.tone === 'checking')
  const saved = !!(s.coverage || s.news || ticks?.entry)
  const last = Math.max(s.checked || 0, ticks?.checked || 0)
  const retrying = !!(
    warnings &&
    s.enabled &&
    s.next &&
    trades?.tone !== 'warning' &&
    ![s.priceStatus, s.calendarStatus].some((v) => v.includes('local history full'))
  )
  let title = saved ? 'Saved data is available offline' : 'Check for new market data'
  if (s.saving) title = 'Saving your preference…'
  else if (busy) title = 'Checking market data…'
  else if (s.problem) title = 'Update needs attention'
  else if (retrying) title = warnings === 1 ? '1 update delayed' : warnings + ' updates delayed'
  else if (warnings)
    title = warnings === 1 ? '1 update needs attention' : warnings + ' updates need attention'
  else if (s.pending) title = 'Your current replay is unchanged'
  const hint =
    retrying && !busy && !s.saving && !s.problem
      ? (saved ? 'You can still use saved data. ' : '') + 'Toptick will retry automatically.'
      : ''
  return {
    prices,
    calendar,
    trades,
    title,
    hint,
    busy,
    last,
    warning: !busy && !s.saving && !!(warnings || s.problem),
  }
}

const icon = (shape, size = 17) =>
  createElement(shape, {
    width: size,
    height: size,
    'stroke-width': 1.8,
    'aria-hidden': 'true',
  }).outerHTML

function source(name, title, shape, coverage, details) {
  return `<details class="data-source ${name}">
    <summary>
      <span class="data-icon">${icon(shape, 19)}</span>
      <strong>${title}</strong><span class="data-badge"></span>${icon(ChevronDown, 16)}
      <span class="data-dates" ${coverage}></span>
      <span class="data-note"></span>
    </summary>
    <div class="data-explainer">${details}</div>
  </details>`
}

export function updatePanel(root, updates, check, history) {
  root.innerHTML = `<div class="app-auto"></div>
  <div class="data-overview">
    <div><output role="status" aria-atomic="true"></output><span class="data-hint"></span></div>
    <button type="button" id="weeklyCheck">${icon(RefreshCw, 15)}<span>Check market data</span></button>
  </div>
  <div class="data-message" role="status"></div>
  ${source(
    'minutes',
    'Nasdaq-100 · 1-minute candles',
    ChartCandlestick,
    'id="weeklyBars"',
    '<span class="data-count"></span> <span class="data-origin"></span> NQ candles are delayed at least 24 hours. Continuous futures can gap at rolls.',
  )}
  ${source(
    'weekly-events',
    'U.S. economic calendar',
    CalendarDays,
    'id="weeklyCalendar"',
    'The U.S. calendar downloads directly from London Strategic Edge. Toptick estimates impact. Results appear as the replay reaches each release.',
  )}
  ${
    updates.ticks
      ? source(
          'lse',
          'Nasdaq-100 · 1-second replay',
          Activity,
          'id="tradeCoverage"',
          `In New session, choose “NQ · 1s replay from ticks”. Order Flow shows individual trades. Simulated orders use one-second candles. Bid and ask quotes and market depth aren’t included.
    <span class="lse-next"></span>`,
        )
      : ''
  }
  ${
    updates.ticks
      ? `<div class="lse-actions">
    <span class="data-provider">London Strategic Edge</span>
    <button type="button" id="lseSignup">Get free key ↗</button>
    <button type="button" id="lseDisconnect">Disconnect</button>
    <button type="button" id="lseConnect"></button></div>`
      : ''
  }
  ${history ? '<button type="button" class="micro-open">MNQ + MES history · 1s candles</button>' : ''}
  <div class="data-schedule">
    <label><span>Weekly market data updates</span><span class="data-switch"><span></span>
    <input id="weeklyEnabled" type="checkbox" role="switch" aria-label="Weekly market data updates"></span></label>
    <div id="weeklyLast"></div><div id="weeklyNext"></div><div class="trade-next"></div>
  </div>`

  const field = (sel) => root.querySelector(sel)
  if (history) field('.micro-open').onclick = history
  const input = field('#weeklyEnabled'),
    button = field('#weeklyCheck')
  let blocked = false
  async function run(action) {
    blocked = false
    blocked = (await check(action)) === false
    redraw()
  }
  input.onchange = async () => {
    const enable = input.checked
    const saved = await updates.setEnabled(enable)
    if (enable && saved) run('auto')
  }
  button.onclick = () => run('check')
  if (updates.ticks) {
    for (const action of ['Signup', 'Disconnect', 'Connect']) {
      field('#lse' + action).onclick = async () => {
        const wasConnected = updates.ticks.state().connected
        await updates.ticks.check(action.toLowerCase())
        if (
          action === 'Connect' &&
          !wasConnected &&
          updates.ticks.state().connected &&
          updates.state().enabled
        )
          await run('connected')
      }
    }
  }

  function paint(selector, row, coverage) {
    const el = field(selector)
    el.dataset.tone = row.tone
    el.querySelector('.data-badge').textContent = row.label
    el.querySelector('.data-dates').textContent = coverage
    el.querySelector('.data-note').textContent = row.note
  }
  function redraw() {
    const s = updates.state(),
      ticks = updates.ticks?.state()
    const info = marketSummary(s, ticks)
    const busy = info.busy || s.saving
    root.dataset.warning = info.warning
    field('output').textContent = info.title
    field('.data-hint').textContent = info.hint
    field('#weeklyLast').textContent = info.last
      ? 'Last checked ' + localTime(info.last) + ' · local time'
      : 'No checks yet'
    button.disabled = input.disabled = busy
    button.setAttribute('aria-busy', String(info.busy))
    field('#weeklyCheck span').textContent = info.busy ? 'Checking…' : 'Check market data'
    field('.data-message').textContent = [
      blocked ? 'A market download is in progress. Try again when it finishes.' : s.problem,
      s.pending ? 'Reopen your Nasdaq-100 minute session to use the latest saved data.' : '',
    ]
      .filter(Boolean)
      .join(' ')
    const bars = s.coverage
    const through = bars && new Date(bars.last * 1000)
    paint(
      '.minutes',
      info.prices,
      bars
        ? 'Saved through ' +
            date.format(through) +
            ' at ' +
            through.toISOString().slice(11, 16) +
            ' New York time'
        : 'No minute candles saved',
    )
    field('.data-origin').textContent = minuteProvider('NQ') + '.'
    field('.data-count').textContent = bars
      ? count(bars.count) + (bars.count === 1 ? ' candle saved.' : ' candles saved.')
      : ''
    paint(
      '.weekly-events',
      info.calendar,
      s.news ? 'Events saved for ' + range(s.news.first, s.news.last) : 'No calendar downloaded',
    )
    if (ticks) {
      const entry = ticks.entry
      const amount = Number.isFinite(ticks.ticks)
        ? count(ticks.ticks) + (ticks.ticks === 1 ? ' trade' : ' trades')
        : 'Saved trades'
      paint(
        '.lse',
        info.trades,
        entry ? amount + ' · ' + range(entry.first, entry.cursor) : 'No trades downloaded',
      )
      field('.lse-next').textContent = ticks.connected
        ? 'Disconnecting keeps your saved trades and sessions.'
        : 'Use your own key. It stays in secure storage on this device.'
      field('.data-provider').hidden = !ticks.connected
      field('#lseSignup').hidden = ticks.connected
      field('#lseDisconnect').hidden = !ticks.connected
      field('#lseConnect').textContent = ticks.connected ? 'Change key' : 'Enter key'
      for (const b of root.querySelectorAll('.lse-actions button')) b.disabled = busy
    }
    input.checked = s.enabled
    field('.data-switch span').textContent = s.enabled ? 'On' : 'Off'
    field('#weeklyNext').textContent = !s.enabled
      ? 'Automatic checks are off. Use Check market data to update manually.'
      : (s.priceStatus.includes('NQ removed')
          ? 'Next calendar check · '
          : 'Next check for candles and news · ') + localTime(s.next)
    field('.trade-next').textContent =
      s.enabled && ticks?.connected
        ? 'Next check for individual trades · ' + localTime(ticks.next)
        : ''
  }
  const cleanup = bindAppUpdates(field('.app-auto'))
  const unsubscribe = updates.subscribe(redraw)
  redraw()
  root.closest('dialog')?.addEventListener(
    'close',
    () => {
      cleanup()
      unsubscribe()
    },
    { once: true },
  )
}
