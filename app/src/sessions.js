import { practice } from './practice-feed.js'
import { mountPersonalMarkets } from './personal-markets.js'
import {
  createElement,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartCandlestick,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Ellipsis,
  FilePenLine,
  HardDrive,
  Layers,
  List,
  NotebookPen,
  Palette,
  Search,
  PanelLeft,
  Play,
  Plus,
  Settings,
  TimerReset,
  Trash2,
  RotateCcw,
  Trophy,
  Wallet,
  X,
} from 'lucide'
import {
  applyAppearance,
  appearance,
  stylesPanel,
  settingsPage,
  setVisibility,
  marketVisible,
  changePreference,
} from './workspace-settings.js'
import { funded, tradingNet, payoutTotal, firms } from './prop.js'
import { payoutWorkspace } from './payouts.js'
import { clock, date, day, profitGoal, round } from './engine.js'
import { escapeHtml as esc } from './markup.js'
import { label } from './chart.js'
import { microLSE, market, isExtra, formatPrice, cashLabel, sourceZone } from './markets.js'
import { planLabels, syncPlans } from './journal-position.js'
import { setupRows } from './journal-setup.js'
import { tradeSession } from './journal-context.js'
import { setupThumbnail, watchPreviews } from './journal-charts.js'
import { analyticsCards, completeExit } from './analytics.js'
import {
  byQuote,
  duration,
  fees,
  hasEntryTime,
  orderedTrades,
  performanceStats,
  quantity,
  sum,
} from './session-insights.js'

const pages = {
  Backtest: TimerReset,
  Analytics: ChartNoAxesCombined,
  Journal: NotebookPen,
  Trades: List,
  Calendar: CalendarDays,
  Payouts: Wallet,
}
const icons = new Map()
// Inline SVGs stay independent of the chart's document-wide Lucide refresh.
function icon(node) {
  if (!icons.has(node)) {
    icons.set(
      node,
      createElement(node, {
        width: 16,
        height: 16,
        'stroke-width': 1.7,
        'aria-hidden': 'true',
      }).outerHTML,
    )
  }
  return icons.get(node)
}
const amount = (x, symbol) => cashLabel(symbol, x, Number.isInteger(x) ? 0 : undefined)
const sign = (x) => (x > 0 ? 'is-gain' : x < 0 ? 'is-loss' : '')
const netLabel = (x, symbol) => `<span class="${sign(x)}">${cashLabel(symbol, x)}</span>`
const masked = '••••'
const privateResults = (trades) => trades.some((t) => t.hidePL)
const balance = (trades) => {
  if (privateResults(trades)) return masked
  const groups = byQuote(trades)
  return [...groups.values()].map((rows) => netLabel(sum(rows), rows[0].symbol)).join(' · ') || '—'
}
const dayLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
const stamp = (t) => (t == null ? 'No saved date' : dayLabel.format(t * 1000))
const feed = (item) =>
  item.source === 'NQ-1'
    ? 'NQ · 1s from ticks · London Strategic Edge'
    : `${item.source.startsWith('pair-') ? 'MNQ + MES' : market(item.active).label} · ${label(item.base)}${practice(item.source) ? ' · Practice' : microLSE(item.source) ? ' · LSE' : ''}`
const mode = (item) => (item.classic ? 'Classic' : 'Prop')
const rate = (trades) =>
  trades.length
    ? ((100 * trades.filter((t) => t.net > 0).length) / trades.length).toFixed(1) + '%'
    : '—'
const count = (n, name) => `${n} ${name}${n === 1 ? '' : 's'}`
const timestamp = (t, symbol) => `${stamp(t)} · ${clock(t)} ${sourceZone(symbol)}`
const hint = (title) => (title ? `title="${esc(title)}" aria-label="${esc(title)}"` : '')
const button = (action, text, cls = '', title = '', attrs = '') =>
  `<button type="button" class="${cls}" data-session="${action}" ${hint(title)} ${attrs}>${text}</button>`
const menu = (trigger, title, contents, cls = '') => `
  <details class="ses-menu ${cls}">
    <summary ${hint(title)}>${trigger}</summary>
    <div class="ses-popup">${contents}</div>
  </details>`
const option = (action, text, checked) =>
  button(action, `${text}${checked ? icon(Check) : ''}`, '', '', `aria-pressed="${!!checked}"`)
const logo = '<img src="mark.svg" width="27" height="27" alt="Toptick">'
const mark = '<img src="mark.svg" class="ses-mark" alt="">'

function hero(classic, items) {
  const title = classic ? 'Classic' : 'Prop'
  const switchMode = menu(
    icon(classic ? Layers : Trophy) + title + ' mode' + icon(ChevronDown),
    'Choose session mode',
    option('Classic', 'Classic mode', classic) + option('Prop', 'Prop mode', !classic),
    'ses-mode',
  )
  if (!classic) {
    const challenges = items.filter((item) => !item.classic)
    const total = (state) => challenges.filter((item) => sessionStatus(item) === state).length
    const stats = ['In progress', 'Passed', 'Failed', 'Completed', 'Ended'].filter(
      (state) => !['Ended', 'Completed'].includes(state) || total(state),
    )
    return `<section class="prop-overview">
      <div class="ses-row">${switchMode}<span class="ses-flex"></span>
      ${button('new', icon(Plus) + 'New challenge', 'ses-primary')}</div>
      <h1>Prop challenges</h1>
      <div class="prop-counts">${stats.map((state) => `<span><b>${total(state)}</b>${state}</span>`).join('')}</div>
    </section>`
  }
  return `<div class="ses-hero">
    <div class="ses-art" aria-hidden="true">
      <svg viewBox="0 0 560 320" fill="none">
        <defs>
          <linearGradient id="ses-rim" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#98fbff"/><stop offset=".5" stop-color="#48f5c4"/><stop offset="1" stop-color="#9fdfff"/>
          </linearGradient>
          <path id="ses-ring" d="M0-102 88-51V51L0 102-88 51V-51Z"/>
        </defs>
        <g transform="translate(280 160)" stroke="url(#ses-rim)" stroke-width=".8">
          <use href="#ses-ring" opacity=".34"/><use href="#ses-ring" transform="scale(1.37)" opacity=".18"/>
          <use href="#ses-ring" transform="scale(1.84)" opacity=".1"/><use href="#ses-ring" transform="scale(2.42)" opacity=".05"/>
          <g fill="#e1faff" stroke-width="2">
            <circle cx="-88" cy="-51" r="2.5"/><circle cx="88" cy="51" r="2.5"/>
            <circle cx="121" cy="-70" r="1.5"/><circle cx="-162" cy="94" r="1.5"/>
          </g>
        </g>
      </svg>${mark}
    </div>
    <div class="ses-intro">
      ${switchMode}
      <h1>Replay any instrument.</h1>
      <p>Choose futures, forex or Bitcoin and replay the market one bar at a time.</p>
      <div class="ses-row">
        ${button('new', icon(Plus) + 'New session', 'ses-primary')}
        ${button('sessions', 'View sessions' + icon(ArrowDown), 'ses-secondary')}
      </div>
    </div>
  </div>`
}

const sessionStatus = (item) =>
  item.endReached && item.account.status === 'In progress' ? 'Ended' : item.account.status
function card(item, index, current) {
  const { account: a, classic, at } = item
  const { r, trades } = a
  const status = sessionStatus(item)
  const net = tradingNet(a)
  const attrs = `data-index="${index}"`
  const options = Object.keys(pages)
    .slice(1)
    .filter((name) => name !== 'Payouts' || (r.prop && !a.nextAttempt))
    .map((page) => button(page, icon(pages[page]) + page, '', '', attrs))
    .join('')
  const statusClass = status === 'Failed' ? 'is-loss' : status === 'Passed' ? 'is-gain' : ''
  const pct = r.cash > 0 ? (net > 0 ? '+' : '') + ((100 * net) / r.cash).toFixed(2) + '%' : '—'
  const goal = classic ? null : profitGoal(r, Math.max(0, ...Object.values(a.pnl)))
  const metrics = funded(a)
    ? [
        ['Paid to you', item.hidePL ? masked : amount(payoutTotal(a))],
        ['Max drawdown', amount(r.loss)],
      ]
    : classic
      ? [
          ['Closed trades', trades.length],
          ['Winning trades', trades.filter((t) => t.net > 0).length],
        ]
      : [
          ['Profit target', amount(goal)],
          ['Max drawdown', amount(r.loss)],
        ]
  metrics.push(['Start balance', amount(r.cash, item.active)], ['Win rate', rate(trades)])
  // The history window changes as replay advances, so item.i is not absolute.
  // Futures use exchange days. FX and crypto use UTC calendar days.
  const progress =
    funded(a) || (item.hidePL && !classic)
      ? null
      : !classic
        ? Math.min(100, Math.max(0, (net / goal) * 100))
        : at == null
          ? null
          : (100 * (at - day(at, item.active) * 86400 + (isExtra(item.active) ? 0 : 21600))) / 86400
  const caption =
    (item.startAt == null ? '' : `Started ${stamp(item.startAt)} · `) +
    (!classic
      ? 'Profit target including the best-day rule'
      : isExtra(item.active)
        ? 'UTC calendar day'
        : 'Trading day clock, 18:00 to 18:00 ET')
  return `<article class="session-card ${current ? 'is-current' : ''}">
    <div class="ses-row ses-card-title">
      <div class="ses-type ${classic ? '' : 'ses-prop'}">${icon(classic ? Layers : Trophy)}</div>
      <div class="ses-flex">
        <h3 title="${esc(item.name)}">${esc(item.name)}</h3>
        <div class="ses-caption">${current ? '<b>Current</b> · ' : ''}${r.prop ? esc(firms[r.prop.firm]?.name ?? 'Prop') + ' · ' + (funded(a) ? 'Funded' : 'Evaluation') : mode(item)} · ${esc(feed(item))}</div>
      </div>
      ${menu(icon(Ellipsis), 'Options for ' + item.name, options, 'ses-dots')}
    </div>
    <div class="ses-row ses-pnl-label">
      <span title="Includes fees already paid on open positions">Booked P&amp;L</span>
      <span class="ses-status ${statusClass}" title="${esc(a.reason || status)}">${esc(status)}</span>
    </div>
    <div class="ses-row ses-pnl ${item.hidePL ? '' : sign(net)}">
      <strong>${item.hidePL ? masked : cashLabel(item.active, net)}</strong><span>${item.hidePL ? '' : pct}</span>
    </div>
    <div class="ses-row ses-time" title="${esc(caption)}">
      ${icon(Clock3)} ${stamp(at)}${at == null ? '' : ' · ' + clock(at).slice(0, 5) + ' ' + sourceZone(item.active)}
      <span class="ses-flex"></span>
      ${progress == null ? '' : (classic ? 'Day ' : 'Target ') + Math.floor(progress) + '%'}
    </div>
    <div class="ses-progress" title="${esc(caption)}">${progress == null ? '' : `<span style="width:${progress}%"></span>`}</div>
    ${item.endAt != null ? `<div class="ses-end">End date · ${stamp(item.endAt)} ${sourceZone(item.active)}</div>` : ''}
    <dl>${metrics.map(([k, v]) => `<div><dt>${k}</dt><dd>${item.hidePL && !['Closed trades', 'Winning trades', 'Win rate'].includes(k) ? masked : v}</dd></div>`).join('')}</dl>
    <div class="ses-row ses-buttons">
      ${button('open', (item.endReached ? 'Open' : 'Continue') + icon(ArrowRight), 'ses-secondary ses-continue', '', attrs)}
      ${button('Journal', icon(NotebookPen) + 'Journal', 'ses-secondary', 'Journal for ' + item.name, attrs)}
      ${button('delete', icon(Trash2), 'ses-square ses-delete', 'Delete ' + item.name, attrs)}
    </div>
  </article>`
}

function empty(symbol, title, message, action = '') {
  return `<div class="ses-empty">${icon(symbol)}<h3>${title}</h3><p>${message}</p>${action}</div>`
}

function review(trade) {
  return button(
    'reflect',
    icon(ChartCandlestick) + 'Review trade',
    'ses-review',
    'Review trade #' + (trade.tradeIndex + 1) + ' · ' + trade.session,
    `data-index="${trade.index}" data-trade="${trade.tradeIndex}"`,
  )
}

function side(trade) {
  return `<span class="ses-side ${trade.dir > 0 ? 'is-long' : 'is-short'}">${trade.dir > 0 ? 'Long' : 'Short'}</span>`
}

function reason(trade) {
  const why = esc(trade.why)
  if (trade.hidePL) return why
  const be = trade.net === 0 ? 'BE' : trade.gross === 0 ? 'BE before fees' : ''
  return be && why !== 'BE' ? `${why} · <span class="ses-be">${be}</span>` : why
}

const journalDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' })
function tradeCard(t, showEstimate, item, look) {
  const r = t.review || {}
  const session = tradeSession(t)
  const tags = [
    ...new Set(
      [
        ...(r.playbook || []),
        ...(r.confluences || []),
        ...(r.targets || []),
        ...(r.execution || []),
        ...(r.against || []),
        r.plan === 'Yes' ? 'Plan followed' : '',
      ].filter(Boolean),
    ),
  ]
  const note = t.note?.trim() || r.conviction?.trim()
  const price = (value) => formatPrice(t.symbol, value)
  const faded = t.fadedIndex != null
  const planned = faded || t.planIndex != null
  const status = faded ? 'faded' : planned ? t.status : 'taken'
  const category = planned ? planLabels[status] : 'Taken'
  const info = planned
    ? `${category} ${t.symbol} · ${clock(t.start)} · Planned entry ${price(t.entry)}`
    : `#${t.tradeIndex + 1} · ${t.symbol} · ${clock(t.start)} · ${price(t.entry)} → ${price(t.exit)}`
  const annotated = hasReflection(t)
  return button(
    planned ? 'review-plan' : 'reflect',
    `${planned ? setupThumbnail(t, item, look) : `<span class="jt-preview" data-preview="${t.tradeIndex}">Loading chart…</span>`}
    <span class="jt-body">
      <span class="ses-row jt-title">
        <strong>${esc(t.symbol)}</strong>${side(t)}
        <span class="jt-status" data-status="${esc(status)}">${category}</span>
        ${planned ? '' : `<span class="jt-number">#${t.tradeIndex + 1}</span>`}
        ${r.grade ? `<span data-grade="${esc(r.grade)}" class="jt-grade">${esc(r.grade)}</span>` : ''}
      </span>
      <span class="jt-time"><span>${clock(t.start)} ${sourceZone(t.symbol)}</span><span>${planned ? label(t.journal.tf) : duration(t)}</span><span>${esc(r.session || session.name)}</span><span>${planned ? 'Plan ' + price(t.entry) : reason(t)}</span></span>
      ${note ? `<span class="jt-note">${esc(note)}</span>` : ''}
      ${
        tags.length
          ? `<span class="jt-tags">${tags
              .slice(0, 4)
              .map((tag) => '<span>' + esc(tag) + '</span>')
              .join(
                '',
              )}${tags.length > 4 ? '<small>+' + (tags.length - 4) + '</small>' : ''}</span>`
          : ''
      }
    </span>
    <span class="jt-result">
      ${
        faded
          ? `<strong data-check-faded="${t.fadedIndex}" data-outcome="loading">Checking…</strong>${showEstimate ? '<span data-faded-amount></span>' : ''}<span class="jt-prices">SL ${price(t.stop)} · TP ${price(t.target)}</span>`
          : planned
            ? `<b>${t.recovered ? 'Drawing time' : t.status === 'missed' && t.touchedAt != null ? 'Touched ' + (date(t.touchedAt) === date(t.start) ? '' : date(t.touchedAt).slice(5) + ' ') + clock(t.touchedAt) : 'Entry ' + price(t.entry)}</b><span class="jt-prices">SL ${price(t.stop)} · TP ${price(t.target)}</span>`
            : `<strong class="${t.hidePL ? '' : sign(t.net)}">${t.hidePL ? masked : (t.net > 0 ? '+' : '') + cashLabel(t.symbol, t.net)}</strong>
      <span class="jt-prices">${price(t.entry)} → ${price(t.exit)}</span>`
      }
      ${planned || t.hidePL || !Number.isFinite(t.journal?.initialStop) || !(t.journal.initialStop > 0) || t.journal.initialStop === t.entry ? '' : '<span class="jt-r" title="Price move divided by initial stop distance">' + (((t.exit - t.entry) * t.dir) / Math.abs(t.entry - t.journal.initialStop)).toFixed(2) + 'R</span>'}
      <span class="jt-log">${annotated ? 'Review' : 'Quick log'} ${icon(annotated ? ArrowUpRight : FilePenLine)}</span>
    </span>`,
    'jt-card',
    '',
    faded
      ? `aria-label="Journal ${esc(info)}" data-faded="${t.fadedIndex}"`
      : planned
        ? `aria-label="Journal ${esc(info)}" data-plan="${t.planIndex}"`
        : `aria-label="Journal Taken ${esc(info)} · ${annotated ? 'Review' : 'Quick log'}" data-index="${t.index}" data-trade="${t.tradeIndex}"`,
  )
}

function hasReflection(t) {
  if (t.note?.trim()) return true
  return Object.entries(t.review || {}).some(([key, value]) => {
    if (!Array.isArray(value)) return !!String(value || '').trim()
    const auto = t.journal?.detected
    if (key === 'targets') return value.some((name) => name !== auto?.target?.name)
    if (key === 'confluences') return value.some((name) => !auto?.confluences?.includes(name))
    return !!value.length
  })
}

function journalDay(day, rows, showEstimate, item, look) {
  const executed = rows.filter((t) => t.tradeIndex != null)
  const skipped = rows.length - executed.length
  const counts = [
    executed.length && count(executed.length, 'trade'),
    skipped && count(skipped, 'setup'),
  ]
    .filter(Boolean)
    .join(' · ')
  return `<section class="jt-day">
    <div class="ses-row"><h3>${journalDate.format(day * 86400000)}</h3><span class="ses-caption">${counts}</span><span class="ses-flex"></span>${executed.length ? balance(executed) : ''}</div>
    <div class="jt-grid">${rows.map((row) => tradeCard(row, showEstimate, item, look)).join('')}</div>
  </section>`
}

function journal(item, all, auto, mode, look, query) {
  const { faded, plans } = setupRows(item)
  const p = item.account.open
  const categories = {
    all: [...all, ...plans, ...faded],
    taken: all,
    pending: plans.filter((p) => p.status === 'pending'),
    tried: plans.filter((p) => p.status === 'tried'),
    missed: plans.filter((p) => p.status === 'missed'),
    faded,
  }
  const queryWords = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const trades = !queryWords.length
    ? categories[mode]
    : categories[mode].filter((t) => {
        const r = t.review || {}
        const terms = [
          t.symbol,
          t.note,
          t.why,
          t.dir === 1 ? 'long' : 'short',
          r.grade,
          r.session || tradeSession(t).name,
          r.conviction,
          r.playbook,
          r.confluences,
          r.targets,
          r.execution,
          r.against,
          t.status,
          t.fadedIndex != null ? 'faded' : t.tradeIndex != null ? 'taken' : '',
          date(t.start),
          stamp(t.start),
          journalDate.format(t.start * 1000),
        ]
          .flat()
          .join(' ')
          .toLowerCase()
        return queryWords.every((w) => terms.includes(w))
      })
  const showOpen = !queryWords.length && p && (mode === 'all' || mode === 'taken')
  const labels = { all: 'All', taken: 'Taken', ...planLabels }
  // Stable sort preserves account order for scale-outs on one print.
  const days = Map.groupBy(
    trades.sort((a, b) => a.start - b.start),
    (t) => Math.floor(t.start / 86400),
  )
  const emptyStates = {
    all: [
      'No journal entries yet',
      'Draw a long or short setup, or place a trade. Both are saved automatically.',
    ],
    taken: ['No trades taken yet', 'Filled Buy and Sell orders appear here.'],
    pending: [
      'Nothing to review',
      'New long and short drawings appear here until entry is touched or you classify them.',
    ],
    tried: ['No tried setups yet', 'Choose Tried in a setup’s journal to keep track of attempts.'],
    missed: [
      'No missed entries',
      'When price touches a planned entry without a fill, the setup moves here.',
    ],
    faded: [
      'No faded setups yet',
      'Choose Faded in a setup’s journal to track a trade you passed on.',
    ],
  }
  return `<div class="ses-journal">
    <div class="ses-row jt-tools">
      <div class="jt-filters" role="group" aria-label="Filter journal">
      ${Object.entries(categories)
        .map(([key, rows]) =>
          button(
            'journal-' + key,
            labels[key] +
              ' <b>' +
              (rows.length + (p && (key === 'all' || key === 'taken') ? 1 : 0)) +
              '</b>',
            '',
            '',
            `aria-pressed="${mode === key}"`,
          ),
        )
        .join('')}
      </div>
      <span class="ses-flex"></span>
      <div class="ses-row jt-actions">${button('auto-journal', icon(Check) + 'Open after exit', 'jt-auto', 'Pause replay and open the journal when flat', `aria-pressed="${auto}"`)}
      ${button('session-notes', icon(FilePenLine) + 'Session notes', 'ses-secondary', 'Session plan and notes', 'aria-controls="jt-notes" aria-expanded="false"')}</div>
    </div>
    <div id="jt-notes" hidden><textarea id="ses-session-notes" aria-label="Session notes" placeholder="Session plan, rules and review…">
${esc(item.notes)}</textarea></div>
    ${mode === 'faded' && faded.length ? '<section class="jt-performance" data-faded-summary role="status" aria-label="Hypothetical session results">Checking all faded setups…</section>' : ''}
    ${
      showOpen
        ? `<details class="jt-open"><summary>${icon(ChevronDown)}${esc(p.symbol)} ${side(p)} Taken · Open · ${esc(quantity(p))} @ ${formatPrice(p.symbol, p.entry)} · Add position notes</summary>
      ${button('jump-open', 'Jump to trade', 'ses-secondary')}
      <textarea data-trade="open" aria-label="Position notes" placeholder="What are you watching? These notes follow the trade at exit.">
${esc(p.note)}</textarea></details>`
        : ''
    }
    ${
      days.size
        ? [...days]
            .map(([day, rows]) => journalDay(day, rows, mode === 'faded', item, look))
            .join('')
        : showOpen
          ? ''
          : queryWords.length
            ? empty(
                Search,
                'No matching entries',
                'Search a symbol, date, tag or phrase from your notes.',
                button('clear-search', 'Clear search', 'ses-secondary'),
              )
            : empty(mode === 'pending' ? Check : ChartCandlestick, ...emptyStates[mode])
    }
  </div>`
}

function curve(trades, stats) {
  const { values, high, low, net, symbol } = stats
  const money = (value) => cashLabel(symbol, value)
  const span = high - low
  const y = (v) => (span ? (10 + (160 * (high - v)) / span).toFixed(2) : '90')
  const path = values
    .map((value, i) => `${i ? 'L' : 'M'}${((800 * i) / trades.length).toFixed(2)},${y(value)}`)
    .join('')
  const fill = 'ses-fill-' + market(symbol).quote
  const tick = (i) => `<span>#${i + 1} · ${stamp(trades[i].end)}</span>`
  return `<div class="ses-curve ${sign(net)}">
    <div>${span ? `<span>${money(high)}</span><span>${money(low)}</span>` : `<span>${money(0)}</span>`}</div>
    <svg viewBox="0 0 800 180" preserveAspectRatio="none" role="img" aria-label="Cumulative profit from ${trades.length} trades, ending at ${money(net)}">
      <defs><linearGradient id="${fill}" x2="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".26"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/>
      </linearGradient></defs>
      <path d="M0 10H800M0 50H800M0 90H800M0 130H800M0 170H800" stroke="var(--edge)"/>
      <path d="M0 ${y(0)}H800" stroke="#71879b" stroke-dasharray="4 4"/>
      <path d="${path}V180H0Z" fill="url(#${fill})"/>
      <path d="${path}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>
  </div>
  <div class="ses-row ses-caption ses-axis"><span>Start</span>${trades.length > 3 ? tick(Math.floor(trades.length / 2) - 1) : ''}${tick(trades.length - 1)}</div>`
}

function analytics(trades) {
  if (!trades.length)
    return empty(
      pages.Analytics,
      'No closed trades yet',
      'Your results will appear here after you close a position.',
    )
  if (!trades.every(completeExit)) {
    const exits = trades.filter(completeExit)
    const excluded = count(trades.length - exits.length, 'incomplete trade')
    const message = `Excluded ${excluded} without a valid instrument, exit time or net result.`
    if (!exits.length) return empty(pages.Analytics, 'No complete trades', message)
    return `<p class="ses-caption">${message}</p>${analytics(exits)}`
  }
  // Adding raw JPY, GBP, USD and USDT would manufacture portfolio returns.
  const groupsByQuote = byQuote(trades)
  if (groupsByQuote.size > 1)
    return [...groupsByQuote]
      .map(([quote, rows]) => `<h3 class="ses-group">${quote} accounts</h3>${analytics(rows)}`)
      .join('')
  const stats = performanceStats(trades)
  const { symbol, net, days, paid, wins, losses, flat, factor, drawdown, averageWin, averageLoss } =
    stats
  const money = (value) => (Number.isFinite(value) ? cashLabel(symbol, value) : '—')
  const hasFees = (rows) => rows.every((t) => Number.isFinite(t.gross))
  const cards = [
    [
      'Net P&L',
      netLabel(net, symbol),
      hasFees(trades) ? money(paid) + ' in fees' : 'Fees unavailable',
    ],
    ['Closed trades', trades.length, count(days, 'trading day')],
    ['Win rate', rate(trades), `${wins} won · ${losses} lost · ${flat} flat`],
    ['Profit factor', factor, 'Net wins ÷ net losses'],
  ]
  const metrics = [
    ['Average trade', money(net / trades.length)],
    ['Average win', money(averageWin)],
    ['Average loss', money(averageLoss)],
    ['Max drawdown', money(drawdown)],
  ]
  const columns = ['Instrument', 'Closed trades', 'Win rate', 'Average trade', 'Fees', 'Net P&L']
  const instruments = [...Map.groupBy(trades, (t) => t.symbol)].map(([symbol, rows]) => {
    const net = sum(rows)
    const paid = round(
      rows.reduce((total, t) => total + fees(t), 0),
      symbol,
    )
    const cells = [
      esc(symbol),
      rows.length,
      rate(rows),
      money(net / rows.length),
      hasFees(rows) ? money(paid) : '—',
      netLabel(net, symbol),
    ]
    return `<tr>${cells.map((v, i) => `<td data-label="${esc(columns[i])}">${v}</td>`).join('')}</tr>`
  })
  return `
    <div class="ses-stats">${cards.map(([k, v, caption]) => `<div class="ses-box">${k}<strong>${v}</strong><small>${caption}</small></div>`).join('')}</div>
    <div class="ses-performance">
      <div class="ses-box">
        <div class="ses-row"><h3>Cumulative P&amp;L</h3><span class="ses-flex"></span>${button('Trades', 'View trades' + icon(ArrowUpRight), 'ses-secondary')}</div>
        ${curve(trades, stats)}
      </div>
      <div class="ses-box ses-breakdown">
        <h3>Trade outcomes</h3>
        <div class="ses-caption">By exit time · Net of fees</div>
        <div class="ses-outcomes" aria-label="${wins} wins, ${flat} flat, ${losses} losses">
          <span style="flex:${wins}"></span><span style="flex:${flat}"></span><span style="flex:${losses}"></span>
        </div>
        <dl>${metrics.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      </div>
    </div>
    ${analyticsCards(trades, stamp)}
    <div class="ses-table ses-instruments"><table>
      <thead><tr>${columns.map((name) => `<th>${esc(name)}</th>`).join('')}</tr></thead>
      <tbody>${instruments.join('')}</tbody>
    </table></div>`
}

function ledger(trades, page, selectedDay) {
  const rows = selectedDay == null ? trades : trades.filter((t) => t.tradingDay === selectedDay)
  if (!rows.length)
    return empty(
      List,
      'No closed trades yet',
      'Completed replay trades and their fees will appear here.',
    )
  const size = 50
  const start = page * size
  const shown = rows.slice(Math.max(0, rows.length - start - size), rows.length - start).reverse()
  return `
    <div class="ses-row ses-summary">
      ${selectedDay == null ? '' : button('month', icon(ChevronLeft) + 'Calendar', 'ses-secondary') + button('clear-day', stamp(selectedDay * 86400) + icon(X), 'ses-secondary', 'Clear trading day filter')}
      ${rows.length} closed · ${balance(rows)}<span class="ses-flex"></span>
      ${
        rows.length > size
          ? `${start + 1}–${start + shown.length} of ${rows.length}
        ${button('prev', icon(ChevronLeft), 'ses-square', 'Newer trades', page ? '' : 'disabled')}
        ${button('next', icon(ChevronRight), 'ses-square', 'Older trades', start + size < rows.length ? '' : 'disabled')}`
          : ''
      }
    </div>
    <div class="ses-table ses-ledger"><table>
      <thead><tr><th>Instrument / Session</th><th>Exit time</th><th>Entry → Exit</th><th>Fees</th><th>Net P&amp;L</th><th>Review</th></tr></thead>
      <tbody>${shown
        .map(
          (t) => `<tr>
        <td><b>${esc(t.symbol)}</b> ${side(t)} ${esc(quantity(t))}
          <small title="${esc(t.session)}">${esc(t.session)}</small></td>
        <td title="${hasEntryTime(t) ? 'Entry · ' + timestamp(t.start, t.symbol) : 'Entry time unavailable'}">${stamp(t.end)}<small>${clock(t.end)} ${sourceZone(t.symbol)} · ${duration(t)}</small></td>
        <td>${Number.isFinite(t.entry) ? formatPrice(t.symbol, t.entry) : '—'} → ${Number.isFinite(t.exit) ? formatPrice(t.symbol, t.exit) : '—'}<small>${reason(t)}</small></td>
        <td data-label="Fees">${t.hidePL ? masked : Number.isFinite(t.gross) ? cashLabel(t.symbol, fees(t)) : '—'}</td>
        <td data-label="Net P&amp;L"><b>${t.hidePL ? masked : netLabel(t.net, t.symbol)}</b></td>
        <td>${hasEntryTime(t) ? button('Journal', icon(FilePenLine), 'ses-square', 'Trade notes for #' + (t.tradeIndex + 1) + ' · ' + t.session, `data-index="${t.index}" data-trade="${t.tradeIndex}"`) + review(t) : '<small>Entry time unavailable</small>'}</td>
      </tr>`,
        )
        .join('')}</tbody>
    </table></div>`
}

function calendar(trades, anchor, offset, monday) {
  const month = new Date(anchor * 86400000)
  month.setUTCDate(1)
  month.setUTCMonth(month.getUTCMonth() + offset)
  const start = +month / 86400000
  const n = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate()
  const lead = (month.getUTCDay() + (monday ? 6 : 0)) % 7
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  if (monday) days.push(days.shift())
  const rows = trades.filter((t) => t.tradingDay >= start && t.tradingDay < start + n)
  const grouped = Array.from({ length: n }, () => [])
  for (const trade of rows) grouped[trade.tradingDay - start].push(trade)
  const active = grouped.filter((entries) => entries.length)
  return `
    <div class="ses-row ses-summary ses-month">
      <h3>${month.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h3>
      <span class="ses-flex"></span>
      ${button('prev', icon(ChevronLeft), 'ses-square', 'Previous month')}
      ${button('latest', 'Latest', 'ses-secondary', 'Go to last trading month')}
      ${button('next', icon(ChevronRight), 'ses-square', 'Next month')}
    </div>
    <div class="ses-monthly">
      <strong>${balance(rows)}</strong>
      <span>${count(active.length, 'trading day')}</span>
      <span>${rows.length} closed</span>
      ${rows.length ? `<span>${rate(rows)} win rate</span>` : ''}
    </div>
    <div class="ses-calendar">
      ${days.map((d) => `<div class="ses-weekday">${d}</div>`).join('')}
      ${'<div class="ses-outside"></div>'.repeat(lead)}
      ${grouped
        .map((entries, i) => {
          if (!entries.length) return `<div>${i + 1}</div>`
          if (privateResults(entries))
            return button(
              'day',
              `<span><span class="ses-weekday-name">${days[(lead + i) % 7]} </span>${i + 1}</span><b>${masked}</b><small>${count(entries.length, 'trade')}</small>`,
              '',
              'View trades for ' + stamp((start + i) * 86400),
              `data-day="${start + i}"`,
            )
          const totals = [...byQuote(entries).values()].map((rows) => ({
            value: sum(rows),
            symbol: rows[0].symbol,
          }))
          const value = totals.length === 1 ? totals[0].value : 0
          return button(
            'day',
            `<span><span class="ses-weekday-name">${days[(lead + i) % 7]} </span>${i + 1}</span><b>${totals.map(({ value, symbol }) => netLabel(value, symbol)).join('')}</b><small>${count(entries.length, 'trade')}</small>`,
            sign(value),
            'View trades for ' +
              stamp((start + i) * 86400) +
              ' · ' +
              totals.map(({ value, symbol }) => cashLabel(symbol, value)).join(' · '),
            `data-day="${start + i}"`,
          )
        })
        .join('')}
      ${'<div class="ses-outside"></div>'.repeat((7 - ((lead + n) % 7)) % 7)}
    </div>
    <p class="ses-caption">Futures days start at 18:00 ET on the prior date. FX and Bitcoin use UTC calendar days. Select a trading day to see its closed trades.</p>`
}

export function showSessions({
  grind,
  root,
  db,
  open,
  create,
  about,
  save,
  close,
  remove,
  restore,
  reflect,
  reviewPlan,
  jumpOpen,
  catalog,
  initial = 'Backtest',
  marketState = {},
  cloudMarket,
  showUpdates,
  mountUpdates,
  firmAction,
}) {
  const items = db.items
  const current = items.findIndex((item) => item.id === db.last)
  const prefs = { ...db.dashboard }
  let tab = 'Markets',
    query = '',
    look = appearance(prefs)
  marketState.confirm = ''
  let page =
      initial === 'Settings'
        ? 'Settings'
        : initial === 'Notebook'
          ? 'Journal'
          : Object.hasOwn(pages, initial)
            ? initial
            : 'Backtest',
    journalMode = 'all',
    filter = 'All',
    classic = prefs.classic ?? items[current]?.classic ?? true,
    collapsed = false
  let selected = page === 'Journal' ? Math.max(0, current) : -1,
    selectedDay = null,
    offset = 0,
    pageNumber = 0
  let listOnly = false,
    stopPreviews,
    releaseUpdates
  let payouts

  function backtest() {
    if (filter === 'Deleted')
      return `
       <div class="ses-row ses-list-head">
         ${button('active', icon(ChevronLeft) + 'Sessions', 'ses-secondary')}<h2>Deleted</h2>
       </div>
       <div class="ses-bin">${(db.deleted || [])
         .map(
           ({ item }, i) =>
             `<div class="ses-row ses-box"><div class="ses-flex">
           <h3>${esc(item.name)}</h3>
           <small class="ses-caption">${esc(feed(item))} · ${stamp(item.at)} · ${item.account.trades.length} trades · ${item.drawings.length} drawings</small>
           </div>${button('restore', icon(RotateCcw) + 'Restore', 'ses-secondary', 'Restore ' + item.name, `data-index="${i}"`)}</div>`,
         )
         .join('')}</div>`
    const visible = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => filter === 'All' || mode(item) === filter)
    const hideIntro = listOnly || prefs.hideIntro
    const newSession = button('new', icon(Plus) + 'New session', 'ses-primary')
    return `
      ${hideIntro ? '' : hero(classic, items)}
      ${grind?.panel() ?? ''}
      <div class="ses-row ses-list-head">
        <h2>Sessions</h2><span class="ses-count">${visible.length}</span>
        <span class="ses-flex"></span>
        ${db.deleted?.length ? button('bin', icon(Trash2) + 'Deleted (' + db.deleted.length + ')', 'ses-secondary') : ''}
        <div class="ses-row ses-segment" role="group" aria-label="Filter sessions">
          ${['All', 'Classic', 'Prop'].map((k) => button('filter', k, '', '', `data-filter="${k}" aria-pressed="${filter === k}"`)).join('')}
        </div>
        ${hideIntro ? newSession : ''}
      </div>
      ${
        visible.length
          ? `<div class="ses-grid">${visible.map(({ item, index }) => card(item, index, current === index)).join('')}</div>`
          : empty(
              Layers,
              filter === 'All' ? 'No sessions yet' : `No ${filter.toLowerCase()} sessions yet`,
              'Start a session to replay futures, forex or Bitcoin.',
              newSession,
            )
      }
    `
  }

  function detail() {
    if (!items.length)
      return empty(
        pages[page],
        'No sessions yet',
        'Start a session to use the ' + page.toLowerCase() + ' view.',
        button('new', icon(Plus) + 'New session', 'ses-primary'),
      )
    const item = items[selected]
    const incomplete = []
    const trades = orderedTrades(items, selected, incomplete)
    if (page === 'Analytics') trades.push(...incomplete)
    if (page === 'Analytics' && privateResults(trades))
      return empty(
        pages.Analytics,
        'P&L hidden',
        'Select a session with visible results or turn on Show P&L in the replay.',
      )
    if (page === 'Analytics') return analytics(trades)
    const exits = trades.filter(completeExit)
    if (page === 'Journal') {
      syncPlans(item)
      const entries = exits.filter(hasEntryTime)
      const skipped = exits.length - entries.length
      const notice = skipped
        ? `<p class="ses-caption">View ${count(skipped, 'trade')} without a valid entry time in Trades.</p>`
        : ''
      return (
        notice +
        journal(item, entries, db.dashboard?.autoJournal === true, journalMode, look, query)
      )
    }
    if (page === 'Trades') return ledger(exits, pageNumber, selectedDay)
    const fallback = item ?? items[current] ?? items[0]
    // At 18:00 ET the latest futures trading day may be ahead of a later FX exit.
    const last = exits.reduce((last, t) => Math.max(last, t.tradingDay), -Infinity)
    return exits.length || fallback.at != null
      ? calendar(
          exits,
          exits.length ? last : day(fallback.at, fallback.active),
          offset,
          prefs.monday,
        )
      : empty(
          CalendarDays,
          'No replay date yet',
          'Your calendar will appear once you advance the replay.',
        )
  }

  function content() {
    if (page === 'Payouts') {
      payouts ??= payoutWorkspace({ items, current, root, icon, create, firmAction, render })
      return payouts.content()
    }
    if (page === 'Settings') return settingsPage(tab, prefs, db, catalog, marketState)
    if (page === 'Backtest') return backtest()
    const choice = (i) => {
      const session = items[i]
      const name = session ? session.name : 'All sessions'
      const caption = session
        ? (i === current ? 'Active · ' : '') +
          stamp(session.at) +
          ' · ' +
          (session.source.startsWith('pair-') ? 'MNQ + MES' : market(session.active).label)
        : 'Across your library'
      return button(
        'choose-session',
        `<span><b>${esc(name)}</b><small>${esc(caption)}</small></span>${session ? '<small>' + count(session.account.trades.length, 'trade') + '</small>' : ''}${selected === i ? icon(Check) : ''}`,
        '',
        '',
        `data-index="${i}" aria-pressed="${selected === i}"`,
      )
    }
    const picker = `<details class="ses-picker">
      <summary aria-label="Select session">${icon(Layers)}<b>${esc(items[selected]?.name ?? 'All sessions')}</b>${items[selected] ? '<span>' + stamp(items[selected].at) + '</span>' : ''}${icon(ChevronDown)}</summary>
      <div class="ses-choices">${page === 'Journal' ? '' : choice(-1)}${items.map((_, i) => choice(i)).join('')}</div>
    </details>`

    return `
      <div class="ses-row ses-list-head">
        <h2>${page}</h2><span class="ses-flex"></span>
        ${page === 'Journal' && items.length ? `<label class="tt-find">${icon(Search)}<input id="tt-search" type="search" aria-label="Search journal" autocomplete="off" placeholder="Search notes, tags, dates…" value="${esc(query)}"></label>` : ''}
        ${items.length ? picker : ''}
      </div>
      ${detail()}`
  }

  function render(keepScroll = false) {
    look = applyAppearance(prefs)
    const scroll = keepScroll ? root.querySelector('.ses-scroll')?.scrollTop : 0
    const toggle = button(
      'collapse',
      icon(PanelLeft),
      'ses-square',
      collapsed ? 'Show sidebar' : 'Hide sidebar',
    )
    const style = menu(
      icon(Palette) + 'Styles' + icon(ChevronDown),
      'Workspace styles',
      stylesPanel(prefs, true),
      'ses-style',
    )
    const settings = button('Settings', icon(Settings), 'ses-square', 'Settings')
    const settingsNav = button(
      'Settings',
      icon(Settings) + '<span>Settings</span>',
      'ses-nav tt-nav-settings',
      'Settings',
      page === 'Settings' ? 'aria-current="page"' : '',
    )
    const navigation = Object.entries(pages)
      .map(([name, node]) =>
        button(
          name,
          icon(node) + `<span>${name}</span>`,
          'ses-nav',
          name,
          name === page ? 'aria-current="page"' : '',
        ),
      )
      .join('')
    const rail = `
      <div class="ses-rail" role="navigation" aria-label="Workspace">
        ${button('Backtest', logo, 'ses-brand', 'Toptick')}
        ${button('close', icon(ChartCandlestick), '', 'Return to replay', current < 0 ? 'disabled' : '')}
        ${button('new', icon(Plus), '', 'New ' + (classic ? 'classic' : 'prop') + ' session')}
        ${collapsed ? navigation + settingsNav : ''}
        <span class="ses-flex"></span>
        ${button('about', icon(HardDrive), '', 'Market data updates & shortcuts')}
      </div>`
    const sidebar = `
      <div class="ses-sidebar" role="navigation" aria-label="Toptick">
        <div class="ses-row ses-side-title"><span class="ses-flex">Toptick</span>${toggle}</div>
        ${navigation}
        ${settingsNav}
        <span class="ses-flex"></span>
        ${current < 0 ? '' : button('close', icon(Play) + `<span>Back to replay<small>${esc(items[current].name)}</small></span>`, 'ses-resume', 'Return to ' + items[current].name)}
        ${button('about', '<span class="ses-led"></span>Market data & shortcuts', 'ses-data', 'Market data updates & shortcuts')}
      </div>`
    root.innerHTML = `
      <div data-tt-layout="${look.layout}" data-tt-text="${look.textSize}" data-tt-notes="${look.notes}" data-tt-tags="${look.tags}" data-tt-prices="${look.prices}" class="ses-shell ${collapsed ? 'is-collapsed' : ''} ${prefs.compact ? 'is-compact' : ''}">
        ${rail}${collapsed ? '' : sidebar}
        <div class="ses-row ses-header">
          ${collapsed ? toggle : ''}
          <div class="ses-row ses-crumb">
            ${button('Backtest', 'Toptick')}${icon(ChevronRight)}<b>${page}</b><span>Offline</span>
          </div>
          <span class="ses-flex"></span>
          ${style}
          ${button('sessions', icon(Layers) + 'Sessions', 'ses-primary')}
          <span class="ses-divider"></span>
          ${button('about', icon(CircleHelp), 'ses-square', 'Market data updates & shortcuts')}
          ${settings}
        </div>
        <div class="ses-scroll" role="main" aria-label="${page}">
          <div class="ses-content">${content()}</div>
        </div>
      </div>`
    stopPreviews?.()
    releaseUpdates?.()
    releaseUpdates =
      page === 'Settings' && tab === 'Updates'
        ? mountUpdates?.(root.querySelector('.tt-update-page'))
        : undefined
    if (page === 'Settings' && tab === 'Markets' && marketState.personal)
      mountPersonalMarkets(root.querySelector('[data-personal-markets]'), catalog, render)
    if (page === 'Journal' && catalog && items[selected])
      stopPreviews = watchPreviews(root, items[selected], catalog, look)
    if (scroll) root.querySelector('.ses-scroll').scrollTop = scroll
    root.focus({ preventScroll: true })
  }

  function resetRange() {
    selectedDay = null
    offset = pageNumber = 0
  }

  function closeMenus(except) {
    for (const menu of root.querySelectorAll('details[open]')) {
      if (menu !== except) menu.open = false
    }
  }

  root.tabIndex = -1
  root.disposeJournal = () => {
    stopPreviews?.()
    releaseUpdates?.()
  }
  root.onkeydown = (event) => {
    // Keep keyboard focus in the dashboard while the underlying chart stays mounted.
    if (event.key === 'Tab') {
      const focusable = [
        ...root.querySelectorAll(':is(button:enabled, summary, select, textarea,input:enabled)'),
      ].filter((el) => el.getClientRects().length)
      const first = focusable[0],
        last = focusable.at(-1)
      if (event.target === root || event.target === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target?.focus()
      }
      return
    }
    const picker = event.target.closest?.('.ses-picker')
    if (picker && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      const rows = [...picker.querySelectorAll('button')]
      picker.open = true
      const i = rows.indexOf(event.target)
      const j =
        i < 0
          ? rows.indexOf(picker.querySelector('[aria-pressed=true]'))
          : i + (event.key === 'ArrowDown' ? 1 : -1)
      rows[(j + rows.length) % rows.length]?.focus()
      return
    }
    if (event.key !== 'Escape') return
    if (event.target.id === 'tt-search' && query) {
      event.preventDefault()
      event.stopPropagation()
      event.target.value = ''
      event.target.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    const menu =
      root.querySelector('.ses-picker[open],.ses-menu[open]') || root.querySelector('details[open]')
    if (menu) {
      event.preventDefault()
      event.stopPropagation()
      closeMenus()
      menu.querySelector('summary').focus()
    }
  }
  root.oninput = (event) => {
    if (page === 'Payouts' && ['pay-gross', 'pay-slider'].includes(event.target.id))
      return payouts.update(event.target)
    if (event.target.id === 'tt-search') {
      if (event.isComposing) return
      const { value, selectionStart } = event.target
      query = value
      render()
      const search = root.querySelector('#tt-search')
      search?.focus({ preventScroll: true })
      search?.setSelectionRange(selectionStart, selectionStart)
      return
    }
    if (event.target.tagName !== 'TEXTAREA') return
    const { dataset, value } = event.target
    const item = items[selected]
    if (dataset.trade === 'open' && item.account.open) item.account.open.note = value
    else item.notes = value
    save()
  }
  async function handleMarket(el) {
    const { market: symbol, op } = el.dataset
    const state = marketState
    if (state.busy) return
    state.symbol = symbol
    state.note = ''
    const confirmed = state.confirm === symbol
    state.confirm = ''
    if (op === 'toggle') {
      if (setVisibility(prefs, symbol, !marketVisible(prefs, symbol + '-60'))) {
        db.dashboard = prefs
        save()
      } else state.note = 'Keep at least one built-in futures contract available.'
    } else if (op === 'remove') state.confirm = symbol
    else if (op === 'download' || (op === 'delete' && confirmed)) {
      state.busy = symbol
      render(true)
      try {
        state.note = await cloudMarket(symbol, op)
        if (op === 'download') {
          const latest = db.dashboard ?? prefs
          setVisibility(latest, symbol, true)
          db.dashboard = latest
          prefs.hiddenMarkets = latest.hiddenMarkets
          save()
        }
      } catch (e) {
        state.note = e.message || String(e)
      } finally {
        state.busy = ''
      }
    }
    if (root.onclick !== onClick) {
      root.refreshMarkets?.()
      return
    }
    render(true)
    const focusOp = state.confirm
      ? 'cancel'
      : op === 'delete'
        ? 'download'
        : op === 'cancel'
          ? 'remove'
          : op
    root
      .querySelector('[data-market="' + symbol + '"][data-op="' + focusOp + '"]')
      ?.focus({ preventScroll: true })
  }
  root.refreshMarkets = () => {
    if (root.onclick !== onClick || page !== 'Settings' || tab !== 'Markets') return
    prefs.hiddenMarkets = db.dashboard?.hiddenMarkets
    render(true)
  }
  root.onclick = onClick
  function onClick(event) {
    closeMenus(event.target.closest('details'))
    if (page === 'Payouts') {
      const target = event.target.closest('button[data-pay]')
      if (target?.dataset?.pay) return payouts.click(target)
    }
    const pref = event.target.closest('button[data-pref]')
    if (pref?.dataset?.pref) {
      const { pref: key, option: value } = pref.dataset
      const popup = pref.closest('.ses-popup')
      const y = popup?.scrollTop || 0
      if (!changePreference(prefs, key, value)) return
      if (key === 'hideIntro') listOnly = false
      db.dashboard = prefs
      save()
      render(true)
      const menu = root.querySelector('.ses-style')
      if (popup) {
        menu.open = true
        menu.querySelector('.ses-popup').scrollTop = y
      }
      const group = popup ? menu : root.querySelector('.tt-page')
      group
        ?.querySelector(
          '[data-pref="' + key + '"]' + (value ? '[data-option="' + value + '"]' : ''),
        )
        ?.focus({ preventScroll: true })
      return
    }
    const marketAction = event.target.closest('button[data-market]')
    if (marketAction?.dataset?.market) return handleMarket(marketAction)
    const el = event.target.closest('button[data-session]')
    if (!el) return
    const { session: action, index, trade } = el.dataset
    if (['Settings', 'Appearance', 'General', 'Markets', 'Updates'].includes(action)) {
      tab = action === 'Settings' ? 'Markets' : action
      page = 'Settings'
      marketState.confirm = ''
      render()
      root.querySelector('.tt-tabs [aria-pressed=true]')?.focus({ preventScroll: true })
      return
    }
    if (action === 'update-data') return showUpdates()
    if (action === 'clear-search') {
      query = ''
      render()
      root.querySelector('#tt-search')?.focus()
      return
    }
    if (action === 'jump-open') return jumpOpen(items[selected])
    if (action === 'review-plan') {
      const item = items[selected]
      const setup =
        el.dataset.faded != null
          ? item.fadedSetups?.[Number(el.dataset.faded)]
          : item.positionPlans?.[Number(el.dataset.plan)]
      if (setup) {
        const preview = el.querySelector?.('.jt-preview svg[data-kind]')
        const done = (updated = setup) => {
          render(true)
          const attr = updated.status ? 'plan' : 'faded'
          const i = (updated.status ? item.positionPlans : item.fadedSetups)?.indexOf(updated)
          const card = root.querySelector('.jt-card[data-' + attr + '="' + i + '"]')
          ;(card || root.querySelector('.jt-filters [aria-pressed=true]'))?.focus({
            preventScroll: true,
          })
        }
        reviewPlan(item, setup, done, preview)
      }
      return
    }
    if (action.startsWith('journal-')) {
      journalMode = action.slice(8)
      render()
      root.querySelector('.jt-filters [aria-pressed=true]')?.focus({ preventScroll: true })
      return
    }
    if (action === 'choose-session') {
      journalMode = 'all'
      query = ''
      selected = Number(index)
      resetRange()
      render()
      root.querySelector('.ses-picker summary')?.focus({ preventScroll: true })
      return
    }
    if (action === 'session-notes') {
      const field = root.querySelector('#jt-notes')
      field.hidden = !field.hidden
      el.setAttribute('aria-expanded', String(!field.hidden))
      if (!field.hidden) field.querySelector('textarea').focus()
      return
    }
    if (action === 'auto-journal') {
      db.dashboard = Object.assign(prefs, { autoJournal: !prefs.autoJournal })
      el.setAttribute('aria-pressed', String(prefs.autoJournal))
      save()
      return
    }
    if ((action === 'Journal' || action === 'reflect') && trade != null) {
      return reflect(items[Number(index)], Number(trade), (lastIndex) => {
        if (page !== 'Journal') return
        render(true)
        const currentCard = root.querySelector('.jt-card[data-trade="' + lastIndex + '"]')
        const focus =
          currentCard ||
          root.querySelector('.jt-card') ||
          root.querySelector('.jt-filters [aria-pressed=true]')
        focus?.focus({ preventScroll: !!currentCard })
      })
    }
    let keepScroll = false
    if (Object.hasOwn(pages, action)) {
      if (filter === 'Deleted') filter = 'All'
      if (index != null) selected = Number(index)
      else if (page === 'Backtest' || action === 'Backtest') selected = -1
      if (action === 'Journal' && selected < 0) selected = Math.max(0, current)
      if (action === 'Payouts') {
        payouts ??= payoutWorkspace({ items, current, root, icon, create, firmAction, render })
        payouts.select(selected)
      }
      page = action
      listOnly = false
      resetRange()
    } else
      switch (action) {
        case 'delete':
          return remove(items[Number(index)])
        case 'restore':
          return restore(db.deleted[Number(index)].item)
        case 'active':
        case 'bin':
          filter = action === 'active' ? 'All' : 'Deleted'
          listOnly = true
          resetRange()
          break
        case 'about':
          return about()
        case 'close':
          return close()
        case 'open':
          return open(items[Number(index)])
        case 'new':
          return create(classic ? 'classic' : 'prop')
        case 'sessions':
          filter = 'All'
          page = 'Backtest'
          listOnly = true
          resetRange()
          break
        case 'Classic':
        case 'Prop':
          classic = action === 'Classic'
          db.dashboard = Object.assign(prefs, { classic })
          save()
          if (filter !== 'All') filter = action
          break
        case 'filter':
          filter = el.dataset.filter
          if (filter !== 'All') classic = filter === 'Classic'
          keepScroll = true
          break
        case 'collapse':
          collapsed = !collapsed
          keepScroll = true
          break
        case 'compact':
        case 'comfortable':
        case 'intro':
        case 'monday':
          if (action === 'intro') {
            prefs.hideIntro = !prefs.hideIntro
            listOnly = false
          } else if (action === 'monday') prefs.monday = !prefs.monday
          else prefs.compact = action === 'compact'
          db.dashboard = prefs
          save()
          keepScroll = true
          break
        case 'day':
          selectedDay = Number(el.dataset.day)
          page = 'Trades'
          pageNumber = 0
          break
        case 'month':
          page = 'Calendar'
          selectedDay = null
          pageNumber = 0
          break
        case 'clear-day':
          selectedDay = null
          pageNumber = 0
          break
        case 'prev':
        case 'next':
          if (page === 'Calendar') offset += action === 'prev' ? -1 : 1
          else pageNumber += action === 'prev' ? -1 : 1
          break
        case 'latest':
          offset = 0
          break
        default:
          return
      }
    render(keepScroll)
    if (event.detail === 0) {
      const selector =
        action === 'filter' ? '[data-filter][aria-pressed="true"]' : `[data-session="${action}"]`
      const target = root.querySelector(selector) || root.querySelector('.ses-nav[aria-current]')
      target?.focus({ preventScroll: true })
    }
  }
  render()
}
