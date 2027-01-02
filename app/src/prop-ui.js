import { escapeHtml as esc } from './markup.js'
import { date, orderBlock, evaluationCheck } from './engine.js'
import { cashLabel } from './markets.js'
import {
  costs,
  eligibility,
  firms,
  firmRules,
  funded,
  payoutQuote,
  payoutTotal,
  payoutTerms,
  resetAvailable,
} from './prop.js'

const usd = (v) => (v == null ? 'Quote needed' : cashLabel('MNQ', v, Number.isInteger(v) ? 0 : 2))
const row = (k, v) => '<div class="pair"><span>' + k + '</span><b>' + v + '</b></div>'
const timeLabel = (minutes) =>
  Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ' ET'
const terms = (p) =>
  p.planName
    ? esc(p.planName)
    : p.firm === 'topstep'
      ? 'TopstepX · Original'
      : p.firm === 'lucid'
        ? 'LucidFlex · No DLL'
        : 'EOD Test'
const price = (p) =>
  usd(p.price) +
  (p.price == null
    ? ''
    : p.rebill === 'once'
      ? ' once'
      : p.rebill === 'monthly'
        ? ' / month'
        : ' / 30 days')
const qualification = (q) =>
  [
    q.days && q.days + ' ' + (q.win ? 'days at ' + usd(q.win) + '+' : 'trading days'),
    q.gate && usd(q.gate) + ' profit to unlock',
    q.buffer && 'retain ' + usd(q.buffer),
    q.cycle > 0.01 && usd(q.cycle) + ' new profit',
    q.consistency && (q.strict ? '&lt; ' : '≤ ') + q.consistency + '% best day',
    q.gap && q.gap + ' days between requests',
    q.cap && usd(q.cap) + ' cap',
  ]
    .filter(Boolean)
    .join(' · ') || 'No qualifying day minimum'

export const pickerHTML = `<section id="propPicker">
 <button id="browseChallenge" type="button">Choose a prop firm →</button>
 <label id="quoteField" hidden>Purchase price in USD (optional)<input type="number" min="0" max="100000" step="0.01" id="firmQuote" placeholder="Unverified"></label>
 <div id="firmPreview" hidden></div></section>`

export function mountFirmPicker(form, preset) {
  const $ = (key) => form.querySelector('#' + key)
  const choice = () => !$('propPicker').hidden && preset?.firm
  const read = (at) =>
    firmRules({
      ...preset,
      source: $('source').value,
      at,
      quote: $('firmQuote').value === '' ? null : $('firmQuote').valueAsNumber,
    })
  let generated
  function update(mode) {
    $('propPicker').hidden = mode !== 'prop'
    const active = !!choice()
    $('evaluation').hidden = mode !== 'prop' || active
    $('browseChallenge').hidden = active
    $('accountInputs').hidden = active
    for (const el of $('accountInputs').querySelectorAll('input')) el.disabled = active
    for (const el of $('evaluation').querySelectorAll('input,select'))
      el.disabled = active || mode !== 'prop' || (el.id === 'lock' && $('mode').value === 'Static')
    $('firmPreview').hidden = !active
    $('firmQuote').disabled = $('quoteField').hidden = !active || choice() !== 'lucid'
    if (!active) return
    const label =
      firms[preset.firm].name +
      ' ' +
      preset.size +
      'K · ' +
      (preset.stage === 'funded' ? 'Funded' : 'Evaluation')
    if (['', 'Classic', 'Custom 25K', generated].includes($('name').value)) $('name').value = label
    generated = label
    try {
      const r = read(0),
        p = r.prop,
        q = payoutTerms({ r })
      const limit = p.scaling?.[0]?.[1] ?? r.max
      $('firmPreview').innerHTML = `<div class="firm-grid">
        ${row('Start balance', usd(r.cash))}${row('Max loss', usd(r.loss))}
        ${row('Starting size', limit + (r.symbol ? ' minis' : ' micros'))}${row(p.estimatedFee ? 'Est. per side' : 'Per side', usd(r.fee))}
        ${row('Daily loss', r.daily ? usd(r.daily) : 'Off')}${row('Flat by', timeLabel(p.cutoff))}
        ${row(p.direct ? 'Trader share' : 'Profit target', p.direct ? q.split + '%' : usd(r.target))}${row('Simulated cost', usd(p.direct ? p.activation : p.price))}
      </div><p class="sub">${p.direct ? qualification(q) + '.' : 'Pass to activate ' + esc(p.fundedName) + '.'} Offline simulation only.</p>`
    } catch (error) {
      $('firmPreview').textContent = error.message
    }
  }
  return { choice, read, update }
}

export function firmPanel(a, t, hidden) {
  const p = a.r.prop,
    f = Object.hasOwn(firms, p.firm) && firms[p.firm]
  if (!f) return '<p>Unrecognized plan. Open this session in a compatible version.</p>'
  const amount = (n) => (hidden ? '••••' : usd(n))
  const button = (key, title, primary = false) =>
    '<button type="button" class="firm-button ' +
    (primary ? 'primary' : '') +
    '" data-do="firm-' +
    key +
    '">' +
    title +
    '</button>'
  const fees = costs(a, t)
  const blocked = a.status === 'In progress' ? orderBlock(a, t) : ''
  let body = ''
  if (funded(a)) {
    const q = eligibility(a, t)
    body = `<section class="account-goal">
     ${row('Available payout', amount(q.eligible ? q.maximum : 0))}
     ${q.needed ? row(q.terms.win ? 'Winning days' : 'Trading days', hidden ? '••••' : q.count + ' / ' + q.needed) : row('Required buffer', usd(q.buffer))}
     ${row('Settled cycle P&amp;L', amount(q.profit))}
     ${q.consistent ? row('Best day limit', hidden ? '••••' : (q.ratioNet > 0 ? ((100 * q.ratioBest) / q.ratioNet).toFixed(2) + '%' : '—') + ' / ' + q.terms.consistency + '%') : ''}
     ${row('Trader share', Number(payoutTerms(a).split) + '%')}
     ${row('Paid to you', amount(payoutTotal(a)))}
     ${!hidden && q.reason ? '<p class="account-note">' + esc(q.reason) + '</p>' : ''}
     ${button('payout', q.eligible ? 'Request payout' : 'Payout details', q.eligible)}
     </section>`
  } else if (a.nextAttempt) {
    body = button('resume', 'View next account', true)
  } else if (a.status === 'Passed')
    body = button('activate', 'Activate simulated funded account', true)
  else if (a.status === 'Failed' && resetAvailable(a, t))
    body = button('reset', 'Reset evaluation', true)
  return `<section class="firm-panel"><div class="firm-title"><strong>${f.name}</strong><span>${Number(p.size)}K</span></div>
   <p>${funded(a) ? esc(p.fundedName ?? f.funded) : terms(p)} · Simulated</p>${body}
   ${!hidden && !funded(a) && evaluationCheck(a) ? '<p class="account-note">' + esc(evaluationCheck(a)) + '</p>' : ''}
   ${blocked ? '<p class="account-note">' + esc(blocked) + '</p>' : ''}
   ${row('Plan costs', amount(fees.total))}
   ${button('ledger', 'Rules, fees &amp; payouts')}</section>`
}

export function firmDialog({
  action,
  a,
  t,
  hidden,
  dialog,
  change,
  pay,
  grossRequest,
  accountName,
}) {
  const p = a.r.prop,
    f = firms[p.firm],
    r = a.r
  const amount = (n) => (hidden ? '••••' : usd(n))
  const fees = costs(a, t)
  const title =
    action === 'activate'
      ? 'Activate simulated funding'
      : action === 'reset'
        ? 'Reset evaluation'
        : action === 'payout'
          ? grossRequest == null
            ? 'Simulated payout'
            : 'Review payout'
          : 'Rules, fees & payouts'
  const show = (body) =>
    dialog(
      title,
      `<div class="firm-dialog"><div class="firm-title"><strong>${f.name} · ${Number(p.size)}K</strong><span>${funded(a) ? esc(p.fundedName ?? f.funded) : terms(p)}</span></div>${body}
 <p class="sub">Offline simulation only. No account is purchased and no money changes hands.</p></div>`,
    )
  if (action === 'activate' || action === 'reset') {
    const activation = action === 'activate'
    show(`<p>${activation ? 'Start a new funded replay. Evaluation profits do not transfer.' : 'Start a fresh evaluation on the same replay date.'} The original journal and drawings stay in Sessions.</p>
   ${row('Starting balance', usd(activation && (p.firm === 'topstep' || p.contract?.live.zeroStart) ? 0 : r.cash))}
   ${row(activation ? 'Activation cost' : 'Reset cost', usd(activation ? p.activation : fees.credits ? 0 : p.resetPrice))}
   ${!activation && fees.credits ? '<p>Uses one renewal credit.</p>' : ''}
   ${activation && p.firm === 'topstep' ? `<label>Payout path<select id="payoutPath"><option value="standard">Standard · 5 winning days · ${usd(p.cap)} cap</option><option value="consistency">Consistency · 3 days · 40% · ${usd(p.alternateCap)} cap</option></select></label>` : ''}
   <button id="confirmAttempt" class="blue wide">${activation ? 'Activate' : 'Reset'} simulated account</button>`)
    document.querySelector('#confirmAttempt').onclick = () =>
      change(document.querySelector('#payoutPath')?.value ?? 'standard')
    return
  }
  if (action === 'ledger') {
    const details = funded(a)
      ? `
   ${row('Payout cycle', qualification(payoutTerms(a)))}
   ${p.scaling?.length ? `<h3>Contract limits by ${p.cumulativeScaling ? 'cumulative trading' : 'retained'} profit</h3>` + p.scaling.map(([profit, limit], i) => row(i ? 'From ' + usd(profit) : 'Base tier', Number(limit) + (['NQ', 'ES'].includes(r.symbol) ? ' minis' : ' micros'))).join('') + `<p class="sub">New tiers apply next session. ${p.cumulativeScaling ? 'Withdrawals keep your tier.' : 'Payouts may reduce size immediately.'}</p>` : ''}
   ${row('Minimum request', usd(payoutTerms(a).minimum))}
   ${row('Trader share', Number(payoutTerms(a).split) + '%')}
   ${row('Gross withdrawals', amount(a.withdrawn || 0))}
   ${row('Paid to you', amount(payoutTotal(a)))}
   ${row('After plan costs', amount(fees.net))}
   <h3>Simulated payouts</h3>
   ${a.payouts?.length ? a.payouts.map((x) => row(date(x.time), amount(x.gross) + ' → ' + amount(x.net))).join('') : '<p class="sub">No payouts yet.</p>'}`
      : row('Profit target', usd(r.target)) +
        row(
          p.qualifyingWin ? 'Days at ' + usd(p.qualifyingWin) + '+' : 'Minimum days',
          Number(r.days),
        ) +
        row(
          'Best day limit',
          p.firm === 'oneup'
            ? 'Next 3 days ≥ 80% of best day'
            : r.consistency
              ? (p.strictConsistency ? '&lt; ' : '≤ ') + Number(r.consistency) + '%'
              : 'None',
        ) +
        row('Evaluation resets', Number(p.resets))
    show(`${p.direct ? row('Practice start', 'Funded') : row('Evaluation', price(p))}${row(p.contract && !p.contract.eval ? 'Plan cost' : 'Activation', usd(p.activation))}
   ${!funded(a) ? row('Reset fee', resetAvailable(a, t) ? usd(p.resetPrice) : 'Unavailable') + row('Renewals', fees.renewals) + (fees.credits ? row('Reset credits', Number(fees.credits)) : '') : ''}
   ${funded(a) || p.resets ? row('Costs from previous attempts', amount(p.priorCost)) : ''}
   ${row('Total simulated costs', amount(fees.total))}
   ${row(esc(r.mode) + ' drawdown', usd(r.loss))}${row('Floor cap', p.uncappedTrail ? 'None' : usd(r.mode === 'Static' ? r.cash - r.loss : r.cash + r.lock))}
   ${row('Daily loss', r.daily ? usd(r.daily) : 'Off')}${row('Auto-flat', timeLabel(p.cutoff))}${p.expiresAt ? row('Expires', date(p.expiresAt) + ' · ' + timeLabel(Math.floor((p.expiresAt % 86400) / 60))) : ''}
   ${row(p.estimatedFee ? 'Est. fee per side' : 'Fee per side', usd(r.fee))}
   ${row('Current limit', Number(r.max) + (['NQ', 'ES'].includes(r.symbol) ? ' minis' : ' micros'))}
   ${p.profitStop ? row('Daily profit stop', usd(p.profitStop)) : ''}
   ${details}
   <p class="sub">Published terms checked ${esc(p.version)} · ${f.source}. Uses replay dates, bar prices and posted plan costs. Promotions, discretionary reviews, inactivity rules, special event restrictions and bank fees are excluded. ${esc(p.contract?.notes ?? (p.firm === 'lucid' ? 'Purchase and reset fees are unverified.' : ''))}</p>`)
    return
  }
  const q = eligibility(a, t)
  const allowed = q.eligible && !hidden
  const reviewing = grossRequest != null
  show(`${reviewing ? `<p class="pay-review-name">${esc(accountName)} · ${date(t)}</p>` : `<p>${qualification(payoutTerms(a))}. ${q.buffer ? 'Keep ' + usd(q.buffer) + ' above starting balance.' : 'Up to ' + q.terms.fraction + '% of settled profit, within the plan cap.'} Only completed trading days qualify. ${p.firm === 'topstep' ? 'Days settle at 17:00 ET and the request day is excluded from the next cycle.' : 'Days settle at ' + timeLabel(p.cutoff) + '.'}</p>`}
 ${row('Minimum', usd(q.terms.minimum))}${row('Available', amount(q.eligible ? q.maximum : 0))}
 ${
   !allowed
     ? `<p class="account-note">${hidden ? 'Show P&L to request a payout.' : esc(q.reason)}</p>`
     : `<form id="requestPayout"><label>Gross request ($)<input name="gross" type="number" step="${q.terms.increment ?? 0.01}" min="${Number(q.terms.minimum)}" max="${q.maximum}" value="${Number(grossRequest ?? q.maximum)}" ${reviewing ? 'readonly' : 'required'}></label>
 <div id="payoutPreview" aria-live="polite"></div><p class="sub">Confirmation deducts the gross amount immediately and starts a new payout cycle. Your split is recorded separately from trading P&amp;L.</p>
 <button class="blue wide" type="submit">Confirm simulated payout</button>${reviewing ? '<button type="button" class="wide muted" data-do="dismiss">Back to amount</button>' : ''}</form>`
 }`)
  if (!allowed) return
  const form = document.querySelector('#requestPayout'),
    input = form.elements.gross
  form.oninput = () => {
    const preview = form.querySelector('#payoutPreview')
    try {
      const entry = payoutQuote(a, t, input.valueAsNumber)
      preview.innerHTML =
        row(
          'You receive · ' +
            (q.terms.firstRemaining
              ? ((100 * entry.net) / entry.gross).toFixed(2)
              : q.terms.split) +
            '%',
          usd(entry.net),
        ) +
        row('Firm share', usd(Math.round((entry.gross - entry.net) * 100) / 100)) +
        row('Balance after payout', usd(entry.balance)) +
        row('Locked floor', usd(entry.floor))
      form.querySelector('button').disabled = false
    } catch (e) {
      preview.textContent = e.message
      form.querySelector('button').disabled = true
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!form.isConnected || (reviewing && input.valueAsNumber !== grossRequest)) return
    pay(input.valueAsNumber)
  }
  form.oninput()
}
