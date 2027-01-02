import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Calculator,
  ChevronDown,
  Plus,
  CircleCheck,
  CircleHelp,
  Clock3,
  EyeOff,
  Landmark,
  ListChecks,
  Play,
  ReceiptText,
  Wallet,
  Trophy,
  SlidersHorizontal,
} from 'lucide'
import { evaluationCheck, clock, profitGoal, round } from './engine.js'
import { escapeHtml as esc } from './markup.js'
import { cashLabel } from './markets.js'
import {
  costs,
  eligibility,
  firms,
  firmRules,
  funded,
  payoutQuote,
  payoutSplit,
  payoutTerms,
  payoutTotal,
  planNames,
  planSizes,
  resetAvailable,
  tradingNet,
} from './prop.js'
import { firmMark } from './firm-mark.js'

const usd = (n) => cashLabel('MNQ', n, Number.isInteger(n) ? 0 : 2)
const cash = (n) => cashLabel('MNQ', n)
const row = (name, value) => `<div class="pay-pair"><span>${name}</span><b>${value}</b></div>`
const action = (key, title, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-pay="${key}" ${attrs}>${title}</button>`
const choice = (key, choices, value, label) =>
  `<div class="pay-options" role="group" aria-label="${label}">${choices.map(([id, text]) => action(key, text, '', `data-value="${esc(id)}" aria-pressed="${id === value}"`)).join('')}</div>`
const firmOf = (item) => {
  const p = item?.account?.r?.prop
  return p && Object.hasOwn(firms, p.firm) && firms[p.firm]
}
const dateLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
const stamp = (t) => dateLabel.format(t * 1000)
const examples = Object.keys(firms)
const masked = '••••'
const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's')
const price = (n) => (n == null ? 'Unknown' : usd(n))
const qualification = (p) =>
  [
    p.days && p.days + (p.win ? ' days at ' + usd(p.win) + '+' : ' trading days'),
    p.bestDayPercent && 'Each ≥ ' + p.bestDayPercent + '% of best day',
    p.consistency && (p.strict ? 'Best day &lt; ' : 'Best day ≤ ') + p.consistency + '%',
    p.firstGap && 'Wait ' + count(p.firstGap, 'day'),
    p.excludeRequestDay && 'Request day excluded',
    p.increment && usd(p.increment) + ' increments',
  ]
    .filter(Boolean)
    .join(' · ') || 'No qualifying day minimum'
const marketLabel = (item) => (item.source.startsWith('pair-') ? 'MNQ + MES' : esc(item.active))

// A reset or activation already carries previous fees. Ignore superseded
// attempts even if the successor is in Deleted. A receipt belongs to exactly
// one session, even when two accounts pay the same amount on the same day.
export function payoutAccounts(items) {
  const accounts = new Map()
  const previous = new Set(items.map((s) => s.previousAttempt).filter(Boolean))
  for (const item of items) {
    if (
      !firmOf(item) ||
      !Number.isSafeInteger(item.at) ||
      item.account.nextAttempt ||
      previous.has(item.id)
    )
      continue
    const key = item.id ?? item
    if (!accounts.has(key) || item.hidePL) accounts.set(key, item)
  }
  return [...accounts.values()]
}

export function payoutHistory(accounts) {
  return payoutAccounts(accounts)
    .filter((item) => funded(item.account))
    .flatMap((item) =>
      (item.account.payouts || []).map((entry, i) => ({ item, entry, number: i + 1 })),
    )
    .sort((a, b) => b.entry.time - a.entry.time)
}

export function calculatorPlan(firm, size, alternate, plan) {
  const path = firm === 'topstep' && alternate ? 'consistency' : 'standard'
  const r = firmRules({ firm, size, source: 'pair-1', at: 0, stage: 'funded', plan, path })
  const p = r.prop
  const terms = payoutTerms({ r })
  return {
    ...terms,
    firm,
    path,
    planName: p.planName,
    fundedName: p.fundedName,
    activation: p.activation,
    instant: p.contract?.eval === null,
    locked: p.contract ? terms.floorLock : r.lock,
  }
}

// The calculator previews the first withdrawal. A real request also checks
// the account's settled days, daily results and current trailing floor.
export function firstPayoutProfit(gross, p) {
  const n = Math.round(gross * 100)
  return (
    Math.max(
      Math.ceil((n * 100) / p.fraction),
      n + Math.round(p.buffer * 100),
      Math.round(p.gate * 100),
      Math.round(p.cycle * 100),
      p.locked == null ? 0 : n + Math.round(p.locked * 100) + 1,
      p.cycleMultiple ? Math.ceil(n / p.cycleMultiple) : 0,
    ) / 100
  )
}

function examplePicker(key, label, entries, value, icon) {
  const selected = entries.find(([id]) => id === value)[1]
  return `<div><p class="pay-label">${label}</p>
   <details class="pay-pick" name="payout-choice" data-pick="${key}">
   <summary aria-label="${label} · ${esc(key === 'firm' ? firms[value].name : value)}"><span>${selected}</span>${icon(ChevronDown)}</summary>
   ${choice(key, entries, value, label)}
   </details></div>`
}

// A decorative engraved wave. No price series or sample earnings.
const wave = `<svg class="pay-wave" viewBox="0 0 480 126" preserveAspectRatio="none" fill="none" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<path d="M-20 ${74 + i * 3}C140 ${156 - i * 5} 222 ${-100 + i * 9} 379 ${56 + i * 2} S515 ${-10 + i * 2} 520 18"/>`).join('')}</svg>`

function splitPreview(gross, p, balance) {
  const example = balance == null
  const { net, firm } = payoutSplit(gross, p.split, p.firstRemaining)
  const effective = gross > 0 && p.firstRemaining ? round((100 * net) / gross) : p.split
  return `<div class="pay-voucher">${wave}<div><span>${example ? 'Estimated take-home' : 'You receive'}</span><strong>${cash(net)}</strong></div>
 <div class="pay-ring" style="--share:${effective}%"><b>${effective}%</b><small>Your split</small></div></div>
 <div class="pay-split">${example ? row('Gross request', cash(gross)) : row('Balance after payout', cash(round(balance - gross)))}${row('Firm share · ' + round(100 - effective) + '%', cash(firm))}
 ${example ? row('Minimum profit before request', usd(firstPayoutProfit(gross, p))) : ''}</div>`
}

function amountControl(p, max, gross, example) {
  const upper = max ?? Math.max(5000, Math.ceil(gross / 1000) * 1000)
  return `<div class="pay-amount">
 <div class="pay-label"><label for="pay-gross">Gross request</label><span>USD</span></div>
 <div class="pay-money"><span>$</span><input id="pay-gross" type="number" step="${p.increment ?? 0.01}" min="${Number(p.minimum)}" ${max == null ? '' : `max="${max}"`} value="${gross}" required inputmode="decimal" aria-describedby="pay-error">
 ${max != null ? action('max', 'Max', 'pay-max') : ''}</div>
 <input id="pay-slider" type="range" min="${Number(p.minimum)}" max="${upper}" step="${p.increment ?? 0.01}" value="${gross}" aria-label="Gross request in dollars" ${upper === p.minimum ? 'disabled' : ''}>
 <div class="pay-limits"><span>${usd(p.minimum)} min</span><span>${max == null ? 'No plan cap' : usd(max) + (example ? ' cap' : ' available')}</span></div>
 <p id="pay-error" role="alert" hidden></p></div>`
}

function metric(label, current, goal, format = String) {
  if (!(goal > 0)) return ''
  const pct = Math.min(100, Math.max(0, (100 * current) / goal))
  return `<div>${row(label, format(current) + ' / ' + format(goal))}
    <div class="pay-track" aria-hidden="true"><i style="width:${pct}%"></i></div></div>`
}

function progress(a, q) {
  if (!q) {
    const best = Math.max(0, ...Object.values(a.pnl))
    const goal = profitGoal(a.r, best)
    return (
      metric('Booked profit', tradingNet(a), goal, usd) +
      metric(
        a.r.prop.qualifyingWin ? 'Days at ' + usd(a.r.prop.qualifyingWin) + '+' : 'Trading days',
        a.r.prop.qualifyingWin
          ? Object.values(a.pnl).filter((n) => n >= a.r.prop.qualifyingWin).length
          : Object.keys(a.pnl).length,
        a.r.days,
      ) +
      (a.r.consistency
        ? row(
            'Best day limit',
            (a.r.prop.strictConsistency ? '&lt; ' : '≤ ') + Number(a.r.consistency) + '%',
          )
        : '')
    )
  }
  const terms = q.terms
  const days =
    terms.win > 0.01
      ? 'Days at ' + usd(terms.win) + '+'
      : terms.win
        ? 'Profitable days'
        : 'Trading days'
  const ratio = q.ratioNet > 0 ? ((100 * q.ratioBest) / q.ratioNet).toFixed(2) + '%' : '—'
  return (
    metric(days, q.count, q.needed) +
    metric('Retained profit', q.retained, q.balanceGoal, usd) +
    (terms.cycle > 0.01
      ? metric('Cycle profit', q.qualifyingProfit, terms.cycle, usd)
      : row('Settled cycle P&amp;L', cash(q.profit))) +
    (terms.consistency
      ? row(
          'Best day share',
          ratio + ' / ' + (terms.strict ? '&lt; ' : '') + Number(terms.consistency) + '% max',
        )
      : '')
  )
}

function evaluationStep(item) {
  const a = item.account
  if (a.status === 'Passed')
    return 'Activate funding to start a new replay. Evaluation profits stay here.'
  if (a.status === 'Failed')
    return !resetAvailable(a, item.at)
      ? 'Choose a new account. A reset is unavailable.'
      : 'Reset this evaluation for a fresh attempt. Your journal stays in Sessions.'
  if (item.endReached) return 'This replay ended before qualification.'
  const remaining = round(profitGoal(a.r, Math.max(0, ...Object.values(a.pnl))) - tradingNet(a))
  const days =
    a.r.days -
    (a.r.prop.qualifyingWin
      ? Object.values(a.pnl).filter((n) => n >= a.r.prop.qualifyingWin).length
      : Object.keys(a.pnl).length)
  if (remaining > 0) return 'Earn ' + usd(remaining) + ' more to reach the evaluation target.'
  if (days > 0) return 'Complete ' + count(days, 'more trading day') + ' to qualify.'
  return evaluationCheck(a) || 'Close open positions and finish the evaluation in replay.'
}

function nextStep(item, q, icon) {
  const p = item.account.r.prop
  const terms = q?.terms ?? payoutTerms(item.account)
  const detail = q
    ? q.eligible
      ? 'You keep ' +
        cash(payoutSplit(q.maximum, terms.split, terms.firstRemaining).net) +
        ' at the maximum request.'
      : q.reason
    : evaluationStep(item)
  const summary = q
    ? q.eligible
      ? usd(q.maximum) + ' available'
      : item.account.status === 'In progress'
        ? 'Next requirement'
        : 'Account status'
    : 'Evaluation progress'
  const active = item.account.status === 'In progress' && !item.endReached
  const note = q
    ? `${usd(terms.minimum)} min · ${terms.cap == null ? 'No cap' : usd(terms.cap) + ' cap'} · ${terms.firstRemaining ? '100% on next ' + usd(terms.firstRemaining) + ' then ' : ''}${Number(terms.split)}% to you`
    : `${price(p.activation)} activation · ${Number(terms.split)}% to you when funded`
  return `<div class="pay-next"><b>${icon(q?.eligible ? CircleCheck : Clock3)}${summary}</b>
    <p>${esc(detail)}</p>${active || q?.eligible ? '<small>' + note + '</small>' : ''}</div>`
}

function accountCard(item, index, q, editing, amount, icon, items) {
  const a = item.account,
    p = a.r.prop,
    f = firmOf(item),
    isFunded = funded(a),
    hidden = item.hidePL
  const plan = isFunded ? p.fundedName || f.funded : p.planName || f.program
  const planLabel =
    item.name === plan || item.name === plan + ' ' + p.size + 'K' ? '' : ' · ' + esc(plan)
  const path =
    isFunded && p.firm === 'topstep'
      ? p.path === 'consistency'
        ? ' · Consistency'
        : ' · Standard'
      : ''
  const status = hidden
    ? 'P&amp;L hidden'
    : q?.eligible
      ? 'Ready to request'
      : a.status !== 'In progress'
        ? esc(a.status)
        : item.endReached
          ? 'Ended'
          : isFunded
            ? 'Funded'
            : 'Evaluation'
  const attrs = `data-value="${index}"`
  const open = `<button type="button" class="ses-secondary" data-session="open" data-index="${items.indexOf(item)}">${icon(Play)}Open replay</button>`
  let primary = ''
  if (q?.eligible)
    primary = action(
      'request',
      editing ? 'Cancel request' : 'Request payout' + icon(ArrowRight),
      editing ? 'ses-secondary' : 'ses-primary',
      attrs + ` aria-expanded="${editing}"`,
    )
  else if (!hidden && !isFunded && a.status === 'Passed')
    primary = action('activate', 'Activate funding' + icon(ArrowRight), 'ses-primary', attrs)
  else if (!hidden && !isFunded && a.status === 'Failed')
    primary = !resetAvailable(a, item.at)
      ? action('choose', 'Choose a firm', 'ses-secondary')
      : action('reset', 'Reset evaluation', 'ses-secondary', attrs)
  const header = `<div class="pay-flex pay-account-head">
    <div class="pay-identity">${firmMark(p.firm, 32)}<div>
      <div class="pay-name"><h4 id="pay-name-${index}">${esc(item.name)}</h4><span class="pay-status">${status}</span></div>
      <small>${esc(f.name)} · ${Number(p.size)}K${planLabel}${path} · ${marketLabel(item)} · ${stamp(item.at)}</small>
    </div></div>
    <div class="pay-actions">${hidden ? '' : action('rules', 'Rules &amp; fees', 'pay-rules', attrs)}${open}${primary}</div>
  </div>`
  if (hidden)
    return `<article aria-labelledby="pay-name-${index}" class="pay-box pay-account">${header}<p class="pay-note">${icon(EyeOff)} Show P&amp;L in the replay to see progress and request payouts.</p></article>`
  const fees = costs(a, item.at)
  const received = cash(payoutTotal(a))
  const stats =
    row('Balance', cash(a.balance)) +
    (isFunded
      ? row(
          'Received',
          a.payouts?.length
            ? action(
                'account',
                received + icon(ArrowDown),
                'pay-jump',
                attrs + ` aria-label="${received} received · View history for ${esc(item.name)}"`,
              )
            : received,
        )
      : '') +
    row('Plan costs', price(fees.total)) +
    (isFunded && fees.total != null ? row('After costs', cash(fees.net)) : '') +
    (q?.terms.limit
      ? row('Payouts used', (a.payouts?.length || 0) + ' / ' + Number(q.terms.limit))
      : '')
  let editor = ''
  if (editing && q?.eligible) {
    const gross = amount ?? q.maximum
    editor = `<section class="pay-editor" aria-label="Request payout for ${esc(item.name)}">
      ${amountControl(q.terms, q.maximum, gross, false)}
      <div><div id="pay-preview" aria-live="polite">${splitPreview(gross, q.terms, a.balance)}</div>
      ${action('review', 'Review payout' + icon(ArrowRight), 'ses-primary pay-cta', attrs)}</div></section>`
  }
  return `<article aria-labelledby="pay-name-${index}" class="pay-box pay-account${q?.eligible ? ' pay-ready' : ''}">${header}
    <div class="pay-details"><div class="pay-stats">${stats}</div>
    <div class="pay-progress">${progress(a, q)}</div>${nextStep(item, q, icon)}</div>${editor}</article>`
}

function emptyPage(icon, custom) {
  return `<section class="pay-hero pay-welcome">${wave}
    <div><h3>Track your first payout</h3>
    <p>Choose a firm to see how close you are to a payout and what you’ll keep after the split.</p>
    ${action('choose', 'Choose a firm' + icon(ArrowRight), 'ses-primary')}</div>
    <svg class="pay-art" viewBox="0 0 220 170" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <g transform="rotate(-12 110 86)" opacity=".6"><rect x="22" y="26" width="146" height="93" rx="13" fill="var(--field)"/><path stroke-width="9" d="M23 51h144"/></g>
      <g transform="rotate(6 118 92)"><rect x="44" y="49" width="155" height="95" rx="13" fill="var(--surface)"/>
        <rect x="49" y="54" width="145" height="85" rx="9" fill="var(--tint)" stroke-opacity=".25"/>
        <path stroke-width="3" d="M66 110h86M66 121h44" opacity=".5"/><rect x="66" y="71" width="24" height="17" rx="4" fill="var(--tint)"/>
        <circle cx="163" cy="82" r="13" fill="var(--tint)"/><path d="m157 82 4 4 8-8" stroke-width="2"/></g>
    </svg>
  </section>
  <section class="pay-box pay-road"><h3>How payouts work</h3>
    <div class="pay-steps">
      <div>${icon(Landmark)}<div><b>Pick a plan</b><p>Compare the rules and choose an account size.</p></div></div>
      <div>${icon(ListChecks)}<div><b>Qualify in replay</b><p>Pass any required evaluation, then meet the funded payout rules.</p></div></div>
      <div>${icon(ReceiptText)}<div><b>Request a payout</b><p>Review your split and balance before confirming. Each payout is saved here.</p></div></div>
    </div>
    ${custom ? '<p class="pay-context">Custom challenges have no payout rules. Your existing sessions stay unchanged.</p>' : ''}
  </section>`
}

function overview(total, rows, ready, icon) {
  const hidden = total === masked
  const history = rows.length
    ? action(
        'scope',
        count(rows.length, 'payout') + icon(ArrowDown),
        'pay-jump',
        `data-value="all" aria-label="View all ${count(rows.length, 'payout')}"`,
      )
    : 'No payouts yet'
  const gross = hidden ? masked : cash(round(ready.reduce((sum, q) => sum + q.maximum, 0)))
  return `<section class="pay-hero">${wave}
    <div class="pay-total"><span>${icon(Wallet)}Total received</span><strong>${total}</strong>
    <p>${hidden ? 'Show P&amp;L on all funded accounts to see totals.' : history + ' · After firm splits, before plan costs'}</p></div>
    <div class="pay-available"><span>Available to request</span><strong>${gross}</strong>
    <p>${hidden ? 'P&amp;L hidden' : ready.length ? 'Gross from ' + count(ready.length, 'eligible account') : 'No eligible accounts yet'}</p></div>
  </section>`
}

function ledger(rows, icon, limit, filter, total) {
  const scope = filter
    ? action('scope', icon(ArrowLeft) + 'All accounts', 'ses-secondary', 'data-value="all"')
    : '<span class="pay-summary">All accounts</span>'
  const heading = `<div class="pay-flex"><h3>${icon(ReceiptText)}Payout history${filter ? ' · ' + esc(filter.name) : ''}</h3>${scope}</div>`
  if (!rows.length)
    return (
      heading +
      `<p class="pay-empty">No payouts yet. Confirmed requests will appear here with their replay date and split.</p>`
    )
  const lines = rows
    .slice(0, limit)
    .map(({ item, entry, number }) => {
      const hidden = item.hidePL
      const show = (n) => (hidden ? masked : cash(n))
      return `<tr><td><strong>${stamp(entry.time)}</strong><small>${clock(entry.time).slice(0, 5)} ET</small></td>
 <td><strong>${esc(item.name)}</strong><small>${esc(firmOf(item).name)} · #${number}</small></td>
 <td data-label="Gross">${show(entry.gross)}</td><td data-label="Firm share">${show(round(entry.gross - entry.net))}</td>
 <td data-label="You received" class="pay-net">${show(entry.net)}</td><td data-label="Balance after">${show(entry.balance)}</td></tr>`
    })
    .join('')
  return (
    heading +
    `<div class="pay-table" tabindex="0" role="region" aria-label="Payout history"><table>
 <thead><tr><th>Replay date</th><th>Account</th><th>Gross</th><th>Firm share</th><th>You received</th><th>Balance after</th></tr></thead><tbody>${lines}</tbody></table></div>
 <div class="pay-flex pay-summary"><span>${Math.min(limit, rows.length)} of ${count(rows.length, 'payout')} · ${total} received</span>${rows.length > limit ? action('more', 'Show more', 'ses-secondary') : ''}</div>`
  )
}

export function payoutWorkspace({ items, current, root, icon, create, firmAction, render }) {
  const el = (sel) => root.querySelector(sel)
  let accounts = [],
    selected,
    historyAccount,
    editor,
    receipt,
    calculator,
    limit,
    firm = 'topstep',
    plan = firms.topstep.program,
    size = 50,
    alternate = false,
    example = 1000
  select(current)

  function select(index) {
    selected = items[index]
    historyAccount = null
    calculator = false
    editor = null
    receipt = null
    limit = 8
    const preset = selected?.account?.r?.prop
    if (examples.includes(preset?.firm) && firms[preset.firm].sizes.includes(preset.size)) {
      firm = preset.firm
      plan = planNames(firm).includes(preset.planName) ? preset.planName : firms[firm].program
      if (!planSizes(firms[firm], plan).includes(preset.size))
        plan = planNames(firm).find((name) => planSizes(firms[firm], name).includes(preset.size))
      size = preset.size
      alternate = preset.path === 'consistency'
      example = 1000
      clampExample()
    }
  }

  function accountPage() {
    accounts = payoutAccounts(items)
    if (!accounts.length)
      return emptyPage(
        icon,
        items.some((s) => !s.classic && !s.account?.r?.prop),
      )
    const rows = payoutHistory(accounts)
    const hidden = accounts.some((item) => item.hidePL && funded(item.account))
    const total = hidden ? masked : cash(round(rows.reduce((sum, x) => sum + x.entry.net, 0)))
    const filter =
      accounts.includes(historyAccount) && !historyAccount.hidePL ? historyAccount : null
    const historyRows = filter ? rows.filter((x) => x.item === filter) : rows
    const subtotal = filter ? cash(payoutTotal(filter.account)) : total
    const cards = accounts.map((item, index) => {
      const q = !item.hidePL && funded(item.account) ? eligibility(item.account, item.at) : null
      const priority = item === selected ? 0 : q?.eligible ? 1 : 2
      return { item, index, q, priority }
    })
    cards.sort((a, b) => a.priority - b.priority)
    const ready = cards.map((c) => c.q).filter((q) => q?.eligible)
    const notice =
      receipt && accounts.includes(receipt.item) && !receipt.item.hidePL
        ? `<div class="pay-success" role="status">${icon(CircleCheck)}<span>Simulated payout approved for ${esc(receipt.item.name)}. You received <b>${cash(receipt.entry.net)}</b>. New balance ${cash(receipt.entry.balance)}.</span></div>`
        : ''
    return `${overview(total, rows, ready, icon)}${notice}
      <section class="pay-accounts"><div class="pay-flex"><h3>Firm accounts <span>${accounts.length}</span></h3>
      ${action('choose', icon(Plus) + 'Add account', 'ses-secondary')}</div>
      ${cards.map(({ item, index, q }) => accountCard(item, index, q, editor?.item === item, editor?.amount, icon, items)).join('')}</section>
      <section class="pay-box pay-ledger">${ledger(historyRows, icon, limit, filter, subtotal)}</section>`
  }

  function clampExample() {
    const p = calculatorPlan(firm, size, alternate, plan)
    if (p.increment) example = Math.round(example / p.increment) * p.increment
    example = Math.max(p.minimum, Math.min(example, p.cap ?? Infinity))
  }
  function planner() {
    const p = calculatorPlan(firm, size, alternate, plan)
    const term = qualification(p)
    const names = planNames(firm)
    const labels = names.map((n) => [n, esc(n === 'LucidFlex' ? 'LucidFlex · 40% · No DLL' : n)])
    const options = examples.map((id) => [id, firmMark(id, 23) + esc(firms[id].name)])
    return `<div class="pay-grid">
   <section class="pay-box pay-plan"><h3>${icon(SlidersHorizontal)}First payout estimate</h3>
   ${examplePicker('firm', 'Prop firm', options, firm, icon)}
   ${names.length > 1 ? examplePicker('plan', 'Plan', labels, plan, icon) : ''}
   <div><p class="pay-label">Account size</p>${choice(
     'size',
     planSizes(firms[firm], plan).map((n) => [n, n + 'K']),
     size,
     'Account size',
   )}</div>
   ${
     firm === 'topstep'
       ? `<div><p class="pay-label">Funded path <span>Chosen at activation</span></p>${choice(
           'path',
           [
             ['standard', 'Standard'],
             ['consistency', 'Consistency'],
           ],
           p.path,
           'Funded payout path',
         )}</div>`
       : ''
   }
   ${amountControl(p, p.cap, example, true)}
   </section>
   <section class="pay-box pay-result"><div id="pay-preview" aria-live="polite">${splitPreview(example, p)}</div>
   <p class="pay-note">${icon(CircleHelp)}<span>${p.fraction < 100 ? 'Up to ' + p.fraction + '% of settled profit. ' : ''}${p.buffer ? 'Keep ' + usd(p.buffer) + ' above the starting balance. ' : ''}${p.firstRemaining ? 'You keep the first ' + usd(p.firstRemaining) + ', then ' + p.split + '%. ' : ''}These estimates exclude costs. Your account checks the actual floor and qualifying days.</span></p>
   ${action('start', 'Choose ' + esc(firms[firm].name) + ' plan' + icon(ArrowRight), 'ses-primary pay-cta')}</section></div>
   <section class="pay-box pay-road"><h3>${icon(Trophy)}How to qualify</h3>
   <div class="pay-steps">
   <div><i>1</i><div><b>${p.instant ? 'Start funded' : 'Pass the evaluation'}</b><p>${esc(p.planName)} · ${size}K account</p></div></div>
   <div><i>2</i><div><b>${p.instant ? 'Build settled profit' : 'Activate funding'}</b><p>${esc(p.fundedName)} · ${price(p.activation)} ${p.instant ? 'plan cost' : 'activation'}${firm === 'topstep' ? ' on Standard' : ''}</p></div></div>
   <div><i>3</i><div><b>Request your split</b><p>${term}</p></div></div>
   </div>
   <p class="pay-context">The estimate uses the first payout cycle. Review the selected plan before starting a replay.</p></section>`
  }

  function content() {
    return `<div class="pay-page"><div class="pay-flex pay-top">
      <div class="ses-row"><h2>${calculator ? 'Payout calculator' : 'Payouts'}</h2><span class="pay-tag">Simulation</span></div>
      ${calculator ? action('back', icon(ArrowLeft) + 'Back to payouts', 'ses-secondary') : action('calculator', icon(Calculator) + 'Payout calculator', 'ses-secondary')}</div>
      ${calculator ? planner() : accountPage()}
      <p class="pay-footer">Offline simulation · No real funds are transferred.</p></div>`
  }

  function update(target) {
    const field = el('#pay-gross'),
      slider = el('#pay-slider'),
      item = editor?.item
    if (!field || !slider) return false
    if (!calculator && (!item || item.hidePL || !payoutAccounts(items).includes(item))) {
      editor = null
      render(true)
      return false
    }
    if (target === slider) field.value = slider.value
    const gross = field.valueAsNumber,
      warning = el('#pay-error'),
      review = el('[data-pay=review]'),
      terms = calculator ? calculatorPlan(firm, size, alternate, plan) : payoutTerms(item.account)
    let error = ''
    try {
      if (calculator) {
        if (
          !Number.isFinite(gross) ||
          round(gross) !== gross ||
          gross < terms.minimum ||
          (terms.cap != null && gross > terms.cap) ||
          !Number.isSafeInteger(Math.round(gross * 100) * terms.split)
        )
          throw Error('Enter a dollar amount within the range, with up to two decimals.')
        if (terms.increment && Math.round(gross * 100) % Math.round(terms.increment * 100))
          throw Error('Use ' + usd(terms.increment) + ' increments.')
        example = gross
        if (terms.cap == null) slider.max = Math.max(5000, Math.ceil(gross / 1000) * 1000)
      } else {
        payoutQuote(item.account, item.at, gross)
        editor.amount = gross
      }
      slider.value = String(gross)
    } catch (e) {
      error = e.message
    }
    warning.hidden = !error
    warning.textContent = error
    field.setAttribute('aria-invalid', String(!!error))
    if (review) review.disabled = !!error
    el('#pay-preview').innerHTML = error
      ? '<div class="pay-voucher"><div><span>Enter a valid request</span><strong>—</strong></div></div>'
      : splitPreview(gross, terms, calculator ? undefined : item.account.balance)
    return !error
  }

  function click(button) {
    const { pay: key, value } = button.dataset
    const item = accounts[Number(value)]
    if (
      ['rules', 'activate', 'reset', 'request', 'review', 'account'].includes(key) &&
      (calculator || !item || item.hidePL || !payoutAccounts(items).includes(item))
    )
      return
    let focus = `[data-pay="${key}"]${value ? `[data-value="${value}"]` : ''}`
    switch (key) {
      case 'choose':
        return create('prop')
      case 'calculator':
      case 'back':
        calculator = key === 'calculator'
        editor = null
        receipt = null
        focus = calculator ? '[data-pay=back]' : '[data-pay=calculator]'
        break
      case 'scope':
      case 'account':
        historyAccount = key === 'account' ? item : null
        limit = 8
        focus = '.pay-table'
        break
      case 'more':
        limit += 8
        focus = '.pay-table'
        break
      case 'firm':
        if (!calculator || !examples.includes(value)) return
        firm = value
        plan = firms[firm].program
        break
      case 'plan':
        if (!calculator || !planNames(firm).includes(value)) return
        plan = value
        break
      case 'size':
        if (!calculator || !planSizes(firms[firm], plan).includes(Number(value))) return
        size = Number(value)
        break
      case 'path':
        alternate = value === 'consistency'
        break
      case 'start':
        return create('prop', {
          firm,
          size,
          ...(plan !== firms[firm].program ? { plan } : {}),
          ...(firm === 'topstep' && alternate ? { path: 'consistency' } : {}),
        })
      case 'rules':
        return firmAction('ledger', item)
      case 'activate':
      case 'reset':
        return firmAction(key, item)
      case 'max': {
        const field = el('#pay-gross')
        field.value = field.max
        return update(field)
      }
      case 'request':
        if (!funded(item.account) || !eligibility(item.account, item.at).eligible) return
        editor = editor?.item === item ? null : { item }
        receipt = null
        if (editor) focus = '#pay-gross'
        break
      case 'review': {
        const field = el('#pay-gross')
        if (editor?.item !== item || !update(field)) return
        const currentEditor = editor
        return firmAction('payout', item, editor.amount, (entry) => {
          if (editor !== currentEditor) return
          editor = null
          historyAccount = null
          receipt = { item, entry }
          render()
        })
      }
      default:
        return
    }
    if (calculator) {
      const available = planSizes(firms[firm], plan)
      if (!available.includes(size)) size = available.includes(50) ? 50 : available[0]
      clampExample()
      if (key === 'firm' || key === 'plan') focus = '[data-pick=' + key + '] summary'
    }
    render(key !== 'back' && key !== 'calculator')
    el(focus)?.focus({ preventScroll: key !== 'request' })
    if (key === 'account' || key === 'scope') el('.pay-ledger')?.scrollIntoView({ block: 'start' })
    if (key === 'request' && editor) el('.pay-editor')?.scrollIntoView({ block: 'nearest' })
  }
  return { select, content, click, update }
}
