import { createElement, ScanLine, Plus, Check, X } from 'lucide'
import { escapeHtml as esc } from './markup.js'
import { formatPrice } from './markets.js'
import { tradeSession } from './journal-context.js'

const groups = {
  confluences: [
    'Confluences',
    'CISD',
    'Liq sweep',
    'Protected SL',
    'HRL at SL',
    'LRL',
    'SMT',
    '10 AM reversal',
    'IFVG',
  ],
  against: [
    'Against the trade',
    'Against bias',
    'Opposing liquidity',
    'News risk',
    'Late entry',
    'Weak displacement',
    'Poor R:R',
  ],
  targets: [
    'Liquidity target',
    'ATH',
    'EQH',
    'EQL',
    'PDH',
    'PDL',
    'PWH',
    'PWL',
    'BSL',
    'SSL',
    'Session high',
    'Session low',
  ],
  playbook: ['Playbook', 'Reversal', 'Continuation', 'Retracement', 'Breakout'],
  execution: ['Execution notes', 'On time', 'Early', 'Late', 'Chased', 'Cut early', 'Held to plan'],
  confirmations: [
    'Confirmations',
    'MSS',
    'Retest',
    'Rejection',
    'Displacement',
    'Delta shift',
    'Absorption',
  ],
  bonus: ['Additional factors', 'SMT', 'CISD', 'Higher timeframe bias', 'News'],
  emotions: [
    'Mindset',
    'Patient',
    'Focused',
    'Confident',
    'Disciplined',
    'Hesitant',
    'FOMO',
    'Revenge',
    'Frustrated',
  ],
}
const singles = {
  grade: ['Setup grade', 'A+', 'A', 'B', 'C', 'D', 'F'],
  bias: ['Session bias', 'Bullish', 'Bearish', 'Neutral'],
  tier: ['Target tier', 'Tier 1', 'Tier 2', 'Tier 3'],
  score: ['Execution', ...Array.from({ length: 10 }, (_, i) => String(i + 1))],
  plan: ['Followed my plan', 'Yes', 'Partly', 'No'],
  session: ['Session', 'Asia', 'London', 'NY AM', 'NY lunch', 'NY PM', 'Evening', 'Other'],
}

export function setTag(r, key, value, adding = false) {
  const name = value.trim().slice(0, 60)
  if (!name) return
  if (Object.hasOwn(singles, key)) {
    if (singles[key].slice(1).includes(name)) r[key] = r[key] === name ? '' : name
  } else if (Object.hasOwn(groups, key)) {
    const list = r[key] || []
    const match = list.find((x) => x.toLowerCase() === name.toLowerCase())
    if (!match) r[key] = [...list, name]
    else if (!adding) r[key] = list.filter((x) => x !== match)
  }
}

function writing(key, title, placeholder, value) {
  return `<label class="jr-field"><b>${title}</b><textarea rows="2" data-write="${key}" placeholder="${placeholder}">
${esc(value)}</textarea></label>`
}

const pick = (name, selected) =>
  `<button type="button" data-tag="${esc(name)}" aria-pressed="${selected}">${esc(name)}</button>`
const suggested = ['FVG', 'Order block', 'Breaker', 'Equilibrium', 'Imbalance', 'POC', 'VWAP']
export function mountReviewForm(root, item, trade, save, faded = false, context = trade) {
  const r = trade.review || {}
  const session = tradeSession(context)
  let detected = trade.journal?.detected
  const icon = (node, size = 14) =>
    createElement(node, { width: size, height: size, 'aria-hidden': true, 'stroke-width': 1.8 })
      .outerHTML
  function group(key) {
    const [title, ...choices] = groups[key] || singles[key]
    const multi = Object.hasOwn(groups, key)
    const value = r[key] || (key === 'session' ? session.name : '')
    const selected = multi ? value || [] : [value]
    const recent = new Set()
    if (multi)
      for (let i = item.account.trades.length - 1; i >= 0 && recent.size < 4; i--) {
        for (const tag of item.account.trades[i].review?.[key] || []) {
          if (!choices.includes(tag) && recent.size < 4) recent.add(tag)
        }
      }
    const items = [...new Set(multi ? [...choices, ...selected, ...recent] : choices)]
    const checks = items.map((str) => pick(str, selected.includes(str))).join('')
    const add = multi
      ? `<button type="button" data-add aria-label="Add to ${title}">+ Add</button>
    <form hidden><input aria-label="Custom ${title}" placeholder="Add your own…" maxlength="60" autocomplete="off"><button type="submit">Add</button><button type="button" data-cancel>Cancel</button></form>`
      : ''
    const options = `<div class="jr-options">${checks}</div>`
    const header = `<div class="jr-field" data-field="${key}" role="group" aria-label="${title}">`
    if (key === 'grade') {
      const grades = ['A+', 'A', 'B', 'C', 'F']
      if (value === 'D') grades.push('D')
      return (
        header +
        `<b>Setup grade <small>Press 1–5</small></b><div class="jr-grades">${grades.map((grade, i) => `<button data-tag="${grade}" type="button" aria-pressed="${grade === value}" ${i < 5 ? `aria-keyshortcuts="${i + 1}"` : ''}>${grade}${grade === value ? icon(Check, 13) : ''}</button>`).join('')}</div></div>`
      )
    }
    if (key === 'score')
      return (
        header +
        `<b>Execution <small>${value ? esc(value) + ' / 10' : 'Rate 1–10'}</small></b>${options}</div>`
      )
    if (key === 'confluences')
      return (
        header +
        `<b>${title} <small>${selected.length} checked</small></b>
        ${options}
        <div class="jr-subrow"><details><summary>More signals</summary><div class="jr-options">${suggested
          .filter((v) => !items.includes(v))
          .map((v) => pick(v, false))
          .join('')}</div></details>${add}</div></div>`
      )
    const preview = selected.filter(Boolean).join(' · ')
    const text = preview || (key === 'against' ? 'None marked' : 'Choose')
    return (
      header +
      `<details class="jr-choice ${multi ? 'jr-multi' : ''}">
      <summary><b>${title}</b><span class="${preview ? 'has-value' : ''}" title="${esc(text)}">${esc(text)}</span></summary>
      <div class="jr-choices">${options}${add}</div>
    </details></div>`
    )
  }
  root.innerHTML = `<section class="jr-quick">
    <h2>Quick log</h2>
    ${group('grade')}
    ${faded ? writing('note', 'Setup notes <small>N to write</small>', trade.status ? 'What did you see? What kept you out?' : 'What made you pass on this setup?', trade.note) : writing('note', 'Trade notes <small>N to write</small>', 'What did you see? What would you change?', trade.note)}
    </section>
    <section class="jr-auto" hidden aria-label="Automatic detections"></section>
    <section class="jr-block">
      <div class="jr-pair">${group('targets')}${group('bias')}</div>
      ${group('confluences')}
    </section>
    <details class="jr-more jr-block"><summary>More details</summary>
      ${faded ? '' : group('score')}
      <div class="jr-pair">${group('tier')}${group('against')}</div>
      ${writing('narrative', 'Higher timeframe narrative', 'What was the market drawing toward?', r.narrative)}
      <div class="jr-pair">${group('session')}${group('plan')}</div>
      ${group('playbook')}${faded ? '' : group('execution')}
      ${writing('conviction', 'Trade thesis', 'What gave you conviction?', r.conviction)}
      ${faded ? '' : writing('management', 'Trade management', 'How did you manage risk and exits?', r.management)}
      ${group('confirmations')}${group('bonus')}${group('emotions')}</details>`
  const dialog = root.closest('dialog')
  const signals = root.querySelector('.jr-auto')
  function sync() {
    dialog.querySelector('[data-session-label]').textContent = r.session || session.name
    if (!detected) return
    const hint = detected.target
    const matches = []
    if (hint)
      matches.push([
        'targets',
        hint.name,
        hint.evidence + ' · ' + formatPrice(trade.symbol, hint.price),
      ])
    for (const name of detected.confluences || [])
      matches.push([
        'confluences',
        name,
        detected.evidence?.[name] || 'Matched an entry or stop drawing',
      ])
    signals.hidden = !matches.length
    if (!matches.length) return
    signals.innerHTML =
      `<h3>${icon(ScanLine, 16)} Detected on chart</h3>` +
      matches
        .map(([field, name, evidence]) => {
          const active = r[field]?.includes(name)
          const action = active ? 'Remove' : 'Add'
          return `<div class="jr-signal" data-detected data-enabled="${!!active}">
        <div><b>${esc(name === 'Liq sweep' && detected.evidence?.[name] ? 'Sweep near SL' : name)}</b><span>${esc(evidence)}</span></div>
        <button data-signal="${esc(name)}" data-group="${field}" aria-label="${action} ${esc(name)}" title="${action} ${esc(name)}">${icon(active ? X : Plus, 16)}</button></div>`
        })
        .join('')
  }
  sync()
  function commit() {
    trade.review = r
    sync()
    save()
  }
  root.oninput = ({ target }) => {
    const key = target.dataset.write
    if (key === 'note') {
      trade.note = target.value
      save()
    } else if (['narrative', 'management', 'conviction'].includes(key)) {
      r[key] = target.value
      commit()
    }
  }
  function showForm(field, visible) {
    const form = field.querySelector('form')
    form.hidden = !visible
    field.querySelector('[data-add]').hidden = visible
    field.querySelector(visible ? 'input' : '[data-add]').focus()
  }
  function replace(field, focus, keepOpen = false) {
    const key = field.dataset.field
    const y = root.scrollTop
    field.outerHTML = group(key)
    const updated = root.querySelector('[data-field="' + key + '"]')
    const menu = updated.querySelector('.jr-choice')
    if (menu) menu.open = keepOpen
    const btn = [...updated.querySelectorAll('[data-tag]')].find((el) => el.dataset.tag === focus)
    const target =
      menu && !keepOpen ? menu.querySelector('summary') : btn || updated.querySelector('[data-add]')
    target?.focus({ preventScroll: true })
    root.scrollTop = y
    commit()
  }
  root.onclick = (e) => {
    const button = e.target.closest('button')
    if (!button) return
    if (button.dataset.signal) {
      const { signal, group: key } = button.dataset
      setTag(r, key, signal)
      replace(root.querySelector('[data-field=' + key + ']'))
      Array.from(signals.querySelectorAll('button'))
        .find((b) => b.dataset.signal === signal)
        ?.focus({ preventScroll: true })
      return
    }
    const field = button.closest('[data-field]')
    if (!field) return
    const key = field.dataset.field
    if (button.hasAttribute('data-add')) return showForm(field, true)
    if (button.hasAttribute('data-cancel')) return showForm(field, false)
    const value = button.dataset.tag
    if (!value) return
    setTag(r, key, value)
    replace(field, value, Object.hasOwn(groups, key))
  }
  root.onkeydown = (e) => {
    if (e.key !== 'Escape') return
    const form = e.target.closest('form')
    const menu = e.target.closest('details[open]')
    if (!form && !menu) return
    e.preventDefault()
    if (form) showForm(form.closest('[data-field]'), false)
    else {
      menu.open = false
      menu.querySelector('summary').focus()
    }
  }
  root.onsubmit = (e) => {
    e.preventDefault()
    const field = e.target.closest('[data-field]')
    const key = field.dataset.field
    const value = field.querySelector('input').value.trim()
    if (!value) return
    const preset = [...field.querySelectorAll('[data-tag]')].find(
      (el) => el.dataset.tag.toLowerCase() === value.toLowerCase(),
    )
    setTag(r, key, preset?.dataset.tag || value, true)
    replace(field, value)
  }
  // Existing sessions get suggestions without silently changing old notes,
  // grades, or a checklist the trader has already edited.
  return (context) => {
    detected = context
    sync()
  }
}
