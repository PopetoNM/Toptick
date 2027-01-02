import {
  createElement,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Search,
  SlidersHorizontal,
  ShieldCheck,
  Star,
  CalendarDays,
  Layers,
} from 'lucide'
import { firms, firmRules, tptPaths, payoutTerms, planNames, planSizes, planFor } from './prop.js'
import { firmMark } from './firm-mark.js'
import { cashLabel } from './markets.js'
import { escapeHtml as esc } from './markup.js'

const usd = (v) => (v == null ? 'Unverified' : cashLabel('MNQ', v, Number.isInteger(v) ? 0 : 2))
const icon = (shape) =>
  createElement(shape, { width: 16, height: 16, 'stroke-width': 1.7, 'aria-hidden': true })
    .outerHTML
const labelTime = (t) => Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') + ' ET'
const lossName = (mode) =>
  mode === 'EOD' ? 'End of day' : mode === 'Intraday' ? 'Intraday' : 'Fixed'
const row = (label, value) => `<div class="fc-row"><span>${label}</span><b>${value}</b></div>`
const toggle = (field, key, label, active) =>
  `<button type="button" data-${field}="${esc(key)}" aria-pressed="${active}">${label}</button>`
const text = (value) => (Array.isArray(value) ? value.join(' ') : value)
const stageName = (stage) => (stage === 'funded' ? 'Funded' : 'Evaluation')
const sizeLabel = (n) => Number(n) + 'K'
function optionsFor(id, plans, current) {
  const group = (name) =>
    id === 'lucid' ? name.split(' · ')[0].replace(/^Lucid/, '') : name.split(' · ')[0]
  const groups = [...new Set(plans.map(group))]
  const family = group(current)
  const inside = plans.filter((n) => group(n) === family)
  if (plans.length < 2) return ''
  const main = groups
    .map((label) => {
      const name = family === label ? current : plans.find((n) => group(n) === label)
      return toggle('plan', name, esc(label), family === label)
    })
    .join('')
  const sub =
    inside.length > 1
      ? inside
          .map((name) => {
            const label =
              name.split(' · ').slice(1).join(' · ') ||
              (id === 'lucid' ? '40% · No DLL' : 'Standard')
            return toggle('variant', name, esc(label), name === current)
          })
          .join('')
      : ''
  return `<div class="fc-switch" aria-label="Plan" role="group">${main}</div>
 ${sub ? '<div class="fc-switch fc-variant" role="group" aria-label="Rules">' + sub + '</div>' : ''}`
}
const period = (p) =>
  p.rebill === 'once' ? 'One time' : p.rebill === 'monthly' ? 'Monthly' : 'Every 30 days'

export function accountSummary(preset) {
  const f = firms[preset.firm]
  return `<div class="fc-selection" style="--brand:${f.accent}">${firmMark(preset.firm, 38)}<div><strong>${esc(f.name)} · ${sizeLabel(preset.size)}</strong><small>${esc(preset.plan)} · ${stageName(preset.stage)} · Simulation</small></div><button type="button" id="editChallenge">${icon(ArrowLeft)} Change plan</button></div>`
}

function selectionCard(id, f, starred) {
  const low = f.sizes[0],
    high = f.sizes.at(-1),
    variants = planNames(id, f)
  const prices = (
    f.plans?.map((p) => p.price) ??
    (id === 'tpt' ? tptPaths['Intraday Test'].price : (f.prices ?? []))
  ).filter((n) => n > 0)
  const from = prices.length ? 'From ' + usd(Math.min(...prices)) : 'Price unverified'
  const range = low === high ? sizeLabel(low) : sizeLabel(low) + ' – ' + sizeLabel(high)
  return `<article class="fc-company" style="--brand:${f.accent}">
  <button type="button" data-firm="${esc(id)}">
   ${firmMark(id, 40)}
   <strong>${esc(f.name)}</strong>
   <span>${esc(variants.length > 1 ? variants.length + ' plans' : variants[0])} · ${range}</span>
   <small>${from}${icon(ChevronRight)}</small>
  </button>
  <button class="fc-star" type="button" aria-label="Favorite ${esc(f.name)}" aria-pressed="${starred}" data-star="${esc(id)}">${icon(Star)}</button>
 </article>`
}

function comparisonCard(choice, size) {
  const f = firms[choice.firm],
    plan = planFor(f, choice.plan, size),
    isFunded = choice.stage === 'funded'
  const config = { ...choice, size, source: plan?.live.minis === 0 ? 'pair-60' : 'NQ-60', at: 0 }
  const r = firmRules(config),
    p = r.prop,
    live = firmRules({ ...config, stage: 'funded' }),
    q = payoutTerms({ r: live })
  const x = plan?.[isFunded ? 'live' : 'eval']
  const micro = x?.micros ?? r.max * 10,
    limits = x?.minis ?? r.max
  const start = live.prop.scaling?.[0]?.[1]
  const best = isFunded ? q.consistency : r.consistency
  const days = isFunded ? q.days : r.days
  const direct = plan && !plan.eval
  const payGoal = q.days
    ? q.days + (q.win ? ' days at ' + usd(q.win) + '+' : ' trading days')
    : q.buffer
      ? 'Above ' + usd(q.buffer)
      : 'No day minimum'
  const requirement = isFunded
    ? row('Trader share', `<em>${q.split}%</em>`) + row('To qualify', payGoal)
    : row('Profit target', `<em>${usd(r.target)}</em>`) +
      row(
        'Minimum days',
        x?.qualifyingWin ? days + ' at ' + usd(x.qualifyingWin) + '+' : days || 'None',
      )
  const cost = isFunded && !direct ? p.activation : p.price
  const feeLabel = isFunded && !direct ? 'Activation' : period(p)
  const bestLabel =
    !isFunded && choice.firm === 'oneup'
      ? 'Next 3 ≥ 80%'
      : best
        ? ((isFunded ? q.strict : p.strictConsistency) ? '&lt; ' : '≤ ') + best + '%'
        : 'None'
  const focus = size === choice.size
  return `<article class="fc-price ${focus ? 'is-picked' : ''}">
   <div class="fc-amount"><h3>${sizeLabel(size)}</h3><span>${stageName(choice.stage)}</span></div>
   <div class="fc-stats">${requirement}
    ${row('Max loss', usd(r.loss))}${row('Drawdown', lossName(r.mode))}${row('Daily loss', r.daily ? usd(r.daily) : 'Off')}
    ${row('Best day', bestLabel)}
    ${row('Max size', (limits ? limits + ' mini / ' : '') + micro + ' micro')}
    ${row('Flat by', labelTime(p.cutoff))}
   </div>
   <div class="fc-bill">${row(feeLabel, usd(cost))}${isFunded ? row('Min. request', usd(q.minimum)) : row('Reset', p.noReset ? 'Unavailable' : usd(p.resetPrice))}</div>
   <details class="fc-rules"><summary>${isFunded ? 'Payout rules' : 'Funded rules'}</summary>
    <div>${row('Trader share', q.split + '%')}${row('Qualify', payGoal)}
    ${row('Withdrawal', q.fraction + '% of profit')}${row('Min. request', usd(q.minimum))}
    ${row('First cap', q.cap == null ? 'No cap' : usd(q.cap))}${row('Keep in account', usd(q.buffer))}
    ${q.gate ? row('Profit required', usd(q.gate)) : ''}${q.cycle ? row('New profit', usd(q.cycle)) : ''}
    ${q.consistency ? row('Best day', (q.strict ? '&lt; ' : '≤ ') + q.consistency + '%') : ''}
    ${q.firstGap ? row('First withdrawal', q.firstGap + ' days') : ''}${q.gap ? row('Wait between', q.gap + ' days') : ''}
    ${q.limit ? row('Payout limit', q.limit) : ''}
    ${q.capWindow ? row('Rolling cap', q.capWindow + ' days') : ''}
    ${q.caps ? row('Caps by payout', q.caps.map((n) => (n == null ? 'None' : usd(n))).join(' / ')) : ''}
    ${q.cycles ? row('Cycle goals', q.cycles.map(usd).join(' / ')) : ''}
    ${q.consistencies ? row('Best day limits', q.consistencies.map((n) => n + '%').join(' / ')) : ''}
    ${q.cycleMultiple ? row('Cycle cap', q.cycleMultiple + '× new profit') : ''}
    ${q.firstFull ? row('100% share', 'First ' + usd(q.firstFull)) : ''}
    ${row(lossName(live.mode) + ' loss', usd(live.loss))}${row('Daily loss', live.daily ? usd(live.daily) : 'Off')}${direct ? '' : row('Activation', usd(live.prop.activation))}
    ${start ? row('Initial size', start + (live.symbol ? ' mini' : ' micro')) : ''}
    ${p.expiresAt ? row('Time limit', p.expiresAt / 86400 + ' days') : ''}
    ${plan?.notes ? '<p>' + esc(text(plan.notes)) + '</p>' : ''}</div>
   </details>
   <button type="button" data-size="${size}" class="fc-go">Select ${sizeLabel(size)} ${icon(ArrowRight)}</button>
 </article>`
}

export function browseFirms({ dialog, choose, initial = {}, favorites = [], favorite }) {
  let choice = { stage: 'evaluation', path: 'standard', ...initial },
    query = '',
    starOnly = false
  dialog('New challenge', '<section id="firmBrowser"></section>')
  const root = document.querySelector('#firmBrowser')
  const set = (markup, focus) => {
    root.innerHTML = markup
    root.scrollTop = 0
    root.querySelector(focus)?.focus({ preventScroll: true })
  }
  function catalog(focus = '#firmSearch') {
    set(
      `<div class="fc-heading"><div><h2>Choose a prop firm</h2><p>Compare futures accounts, then choose your replay date.</p></div>
    <button type="button" class="fc-muted" data-custom>${icon(SlidersHorizontal)} Custom rules</button></div>
    <div class="fc-tools"><label>${icon(Search)}<input id="firmSearch" aria-label="Search firms and plans" placeholder="Search firms and plans" value="${esc(query)}" autocomplete="off"></label>
    ${toggle('filter', 'all', 'All firms · ' + Object.keys(firms).length, !starOnly)}${toggle('filter', 'favorites', icon(Star) + ' Favorites', starOnly)}</div>
    <div class="fc-list"></div>
    <div class="fc-legal">${icon(ShieldCheck)}Independent practice simulator. No purchase, real funding or affiliation.</div>`,
      focus,
    )
    const field = root.querySelector('#firmSearch')
    field.oninput = () => {
      query = field.value
      list()
    }
    field.onkeydown = (e) => {
      if (e.key === 'Enter') root.querySelector('[data-firm]')?.click()
    }
    list()
    root.querySelector(focus)?.focus()
  }
  function list() {
    const results = Object.entries(firms).filter(
      ([id, f]) =>
        (!starOnly || favorites.includes(id)) &&
        [id, f.name, f.funded, ...planNames(id, f), ...f.sizes.map(sizeLabel)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    root.querySelector('.fc-list').innerHTML =
      results.map(([id, f]) => selectionCard(id, f, favorites.includes(id))).join('') ||
      '<p class="fc-empty">' +
        (starOnly
          ? 'Star a firm in All firms to save it here.'
          : 'No matching firms. Try a firm name or account size.') +
        '</p>'
  }
  function compare(focus) {
    const f = firms[choice.firm],
      plans = planNames(choice.firm, f),
      top = choice.firm === 'topstep'
    if (!plans.includes(choice.plan)) choice.plan = plans[0]
    const available = planSizes(f, choice.plan)
    if (!available.includes(choice.size)) choice.size = available.includes(50) ? 50 : available[0]
    const direct =
      (f.plans || (f.extraPlans && choice.plan !== f.program)) &&
      available.every((size) => !planFor(f, choice.plan, size).eval)
    if (direct) choice.stage = 'funded'
    const active = available.filter(
      (size) => choice.stage === 'funded' || !f.plans || planFor(f, choice.plan, size).eval,
    )
    const stage = choice.stage
    const picker = optionsFor(choice.firm, plans, choice.plan)
    const topOptions = top
      ? `<div class="fc-modifiers">
    <label><input type="checkbox" data-option="noActivation" ${choice.noActivation ? 'checked' : ''}> No activation fee</label>
    <label><input type="checkbox" data-option="dll" ${choice.dll ? 'checked' : ''}> Daily loss limit</label>
    ${stage === 'funded' ? `<div class="fc-switch" aria-label="Payout path" role="group">${toggle('path', 'standard', 'Standard', choice.path !== 'consistency')}${toggle('path', 'consistency', 'Consistency', choice.path === 'consistency')}</div>` : ''}</div>`
      : ''
    set(
      `<div style="--brand:${f.accent}" class="fc-compare">
    <div class="fc-brand"><button type="button" data-back class="fc-muted">${icon(ArrowLeft)} Firms</button>
    <div>${firmMark(choice.firm, 34)}<h2>${esc(f.name)}</h2></div><span>${plans.length === 1 ? esc(choice.plan) : ''}</span></div>
    ${picker}
    <div class="fc-stage"><span>Start from</span>
      <div class="fc-switch" role="group" aria-label="Starting stage">${direct ? '' : toggle('stage', 'evaluation', icon(Layers) + 'Evaluation', stage === 'evaluation')}${toggle('stage', 'funded', icon(Check) + 'Funded', stage === 'funded')}</div>
    </div>
    <p class="fc-explain">${stage === 'evaluation' ? 'Pass the evaluation, then activate a separate funded account.' : 'Practice funded rules immediately. Earn the first payout from zero profit.'}</p>
    ${topOptions}
    <div class="fc-prices" style="--cols:${Math.min(4, active.length)}">${active.map((n) => comparisonCard(choice, n)).join('')}</div>
    <details class="fc-notes"><summary>Simulation details · ${esc(f.source)} · ${esc(f.checked ?? '2026-12-28')}</summary>
    <p>Independent rule snapshot. Promotions, discretionary reviews, live transfers, identity checks and restricted trading practices are outside this replay. Intraday trailing uses the available bar prices. All amounts are simulated USD.</p>
    ${(f.notes ?? []).map((n) => '<p>' + esc(n) + '</p>').join('')}
    ${f.sources?.length ? '<div>' + f.sources.map((u) => '<small>' + esc(u) + '</small>').join('') + '</div>' : ''}</details>
    <div class="fc-legal">${icon(CalendarDays)}Next, choose market, date and time. No purchase required.</div></div>`,
      focus || '[data-stage][aria-pressed=true]',
    )
  }
  root.onclick = (e) => {
    const button = e.target.closest('button')
    if (!button) return
    const d = button.dataset
    if ('custom' in d) return choose({ custom: true })
    if (d.firm) {
      choice = { firm: d.firm, stage: 'evaluation', path: 'standard' }
      return compare()
    }
    if ('back' in d) return catalog('[data-firm="' + choice.firm + '"]')
    if (d.filter) {
      starOnly = d.filter === 'favorites'
      return catalog('[data-filter="' + d.filter + '"]')
    }
    if (d.star) {
      favorites = favorites.includes(d.star)
        ? favorites.filter((id) => id !== d.star)
        : [...favorites, d.star]
      favorite(favorites)
      list()
      root.querySelector('[data-star="' + d.star + '"]')?.focus({ preventScroll: true })
      return
    }
    if (d.size)
      return choose({
        ...choice,
        size: +d.size,
        confirmed: true,
        microOnly: planFor(firms[choice.firm], choice.plan, +d.size)?.live.minis === 0,
      })
    if (d.variant) {
      choice.plan = d.variant
      return compare('[data-variant][aria-pressed=true]')
    }
    for (const key of ['stage', 'plan', 'path'])
      if (d[key]) {
        if (
          key === 'plan' &&
          choice.plan !== d.plan &&
          root.querySelectorAll('[data-stage]').length === 1
        )
          choice.stage = 'evaluation'
        choice[key] = d[key]
        return compare('[data-' + key + '][aria-pressed=true]')
      }
  }
  root.onchange = (e) => {
    const key = e.target.dataset.option
    if (key) {
      choice[key] = e.target.checked
      compare('[data-option="' + key + '"]')
    }
  }
  if (Object.hasOwn(firms, choice.firm)) compare()
  else catalog()
}
