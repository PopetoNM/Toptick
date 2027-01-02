import {
  createElement,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  LockKeyholeOpen,
  Pencil,
  Search,
  Star,
  X,
} from 'lucide'
import {
  intervalChoices,
  intervalName,
  intervalParts,
  label,
  parseInterval,
  presets,
} from './intervals.js'

const icon = (shape, size = 15) =>
  createElement(shape, { width: size, height: size, 'aria-hidden': true, 'stroke-width': 1.8 })
    .outerHTML
const star = icon(Star, 13)
const cross = icon(X, 13)
const sections = [
  ['Seconds', ['second']],
  ['Minutes', ['minute']],
  ['Hours', ['hour']],
  ['Days, weeks & months', ['day', 'week', 'month']],
]

// Measure the actual toolbar after the surrounding controls have laid out.
// No preset gets a special breakpoint. Each window owns one current strip.
const observers = new WeakMap()
function showShortcuts(bar, reveal) {
  const doc = bar.ownerDocument
  observers.get(doc)?.disconnect()
  const strip = bar.querySelector('.interval-strip')
  const slots = strip.querySelector('.interval-slots')
  const back = strip.querySelector('.interval-back')
  const next = strip.querySelector('.interval-next')
  const active = reveal || slots.querySelector('.active')
  const limits = () => {
    back.disabled = slots.scrollLeft < 1
    next.disabled = slots.scrollLeft + slots.clientWidth >= slots.scrollWidth - 1
  }
  slots.onscroll = limits
  for (const [button, sign] of [
    [back, -1],
    [next, 1],
  ]) {
    button.onclick = () => {
      slots.scrollLeft += sign * Math.max(32, slots.clientWidth - 46)
      limits()
    }
  }
  const fit = () => {
    if (!strip.clientWidth) return
    const overflow = slots.scrollWidth > strip.clientWidth + 1
    back.hidden = next.hidden = !overflow || strip.clientWidth < 90
    if (overflow && active) {
      slots.scrollLeft = active.offsetLeft - (slots.clientWidth - active.offsetWidth) / 2
    }
    limits()
  }
  const observer = new doc.defaultView.ResizeObserver(fit)
  observers.set(doc, observer)
  observer.observe(strip)
  fit()
}

// Both windows keep their own selected value and share the saved list.
export function renderIntervalBar(select, current, minimum, api, secondary = false) {
  const { all, shortcuts } = intervalChoices(api.intervals(), minimum, current)
  const bar = select.parentElement
  select.innerHTML = all.map((n) => `<option value="${n}">${label(n)}</option>`).join('')
  select.value = String(current)
  bar.querySelector('.interval-slots').innerHTML = shortcuts
    .map((n) => {
      const attr = secondary ? 'data-period="' + n + '"' : 'data-do="tf-' + n + '"'
      const state = n === current ? ' active' : ''
      return `<button ${attr} aria-pressed="${n === current}" title="${intervalName(n)}" class="period${state}">${label(n)}</button>`
    })
    .join('')
  const toggle = bar.querySelector('.interval-toggle')
  toggle.innerHTML = `<span>${label(current)}</span>${icon(ChevronDown)}`
  toggle.setAttribute('aria-label', 'Chart interval · ' + intervalName(current))
  toggle.onclick = () => openPicker(toggle, select, minimum, api)
  const hold = bar.querySelector('.interval-hold')
  const locked = api.keepIntervalRange()
  hold.innerHTML = icon(locked ? LockKeyhole : LockKeyholeOpen)
  hold.setAttribute('aria-pressed', String(locked))
  const axes = api.state()?.zoomBothAxes === true ? 'Time and price' : 'Time range'
  hold.title = locked
    ? axes + ' locked across intervals · Click to unlock'
    : 'Keep ' + axes.toLowerCase() + ' when changing intervals'
  hold.setAttribute('aria-label', hold.title)
  hold.onclick = api.toggleIntervalRange
  showShortcuts(bar)
  return all
}

export const intervalBar = (secondary) => `<div class="interval-bar">
  <div class="interval-strip">
    <button type="button" class="interval-back" hidden aria-label="Previous favorite intervals">${icon(ChevronLeft, 14)}</button>
    <div class="interval-slots"></div>
    <button type="button" class="interval-next" hidden aria-label="Next favorite intervals">${icon(ChevronRight, 14)}</button>
  </div>
  <select ${secondary ? 'data-picker="interval"' : 'id="frames"'} hidden aria-label="Chart interval"></select>
  <button class="interval-toggle" title="Chart interval · Search or add" aria-haspopup="dialog" aria-expanded="false"></button>
  <button type="button" class="interval-hold" aria-label="Keep time range when changing intervals"></button>
</div>`

function openPicker(toggle, select, minimum, api) {
  const doc = toggle.ownerDocument,
    w = doc.defaultView
  if (doc.querySelector('dialog[open]')) return
  const panel = doc.createElement('dialog')
  panel.className = 'interval-picker'
  panel.setAttribute('aria-label', 'Chart interval')
  panel.innerHTML = `<form>
    <div class="interval-title"><strong>Chart interval</strong><button type="button" data-edit aria-label="Manage custom intervals" title="Manage custom intervals" aria-pressed="false">${icon(Pencil)}</button></div>
    <div class="interval-search">${icon(Search, 16)}<input type="text" aria-label="Search or add interval" placeholder="Search or add · 7m, 2h, 3M" spellcheck="false" maxlength="16" autocomplete="off" autofocus><button type="button" data-clear aria-label="Clear" hidden>${cross}</button></div>
    <button class="interval-add" type="submit" hidden></button>
    <output role="status" hidden></output>
  </form><div class="interval-grid"></div>`
  const $ = (q) => panel.querySelector(q)
  const field = $('input'),
    grid = $('.interval-grid'),
    submit = $('[type=submit]'),
    edit = $('[data-edit]'),
    clear = $('[data-clear]'),
    status = $('output')
  const current = Number(select.value)
  let editing = false
  function accepted() {
    const step = parseInterval(field.value)
    return step && step >= minimum && step % minimum === 0 ? step : null
  }
  function update() {
    const query = field.value.trim(),
      term = query.toLowerCase(),
      step = accepted()
    const { custom, favorites } = intervalChoices(api.intervals(), minimum, current)
    const choices = Array.from(select.options, (o) => Number(o.value))
    const customOnly = (n) => !presets.includes(n)
    const adding = step && customOnly(step) && !custom.includes(step)
    clear.hidden = !query
    submit.hidden = !step
    submit.textContent = step ? (adding ? '+  Add and use ' : 'Use ') + intervalName(step) : ''
    edit.setAttribute('aria-pressed', String(editing))
    edit.innerHTML = editing ? 'Done' : icon(Pencil)
    const cells = (n) => {
      const isFavorite = favorites.includes(n)
      const remove = editing && customOnly(n) && custom.includes(n)
      const title = remove
        ? 'Remove ' + label(n)
        : isFavorite
          ? 'Unstar ' + label(n)
          : 'Star ' + label(n)
      return `<div class="interval-cell">
        <button type="button" data-interval="${n}" aria-pressed="${n === current}" title="${intervalName(n)}">${label(n)}</button>
        <button type="button" data-${remove ? 'remove' : 'star'}="${n}" title="${title}" aria-label="${title}" ${remove ? '' : 'aria-pressed="' + isFavorite + '"'}>${remove ? cross : star}</button>
      </div>`
    }
    grid.innerHTML = sections
      .map(([title, units]) => {
        const list = choices.filter((n) => {
          const unit = intervalParts(n)[2]
          return (
            units.includes(unit) &&
            (!query ||
              step === n ||
              label(n).startsWith(query) ||
              intervalName(n).startsWith(term) ||
              (unit + 's').startsWith(term))
          )
        })
        if (!list.length) return ''
        return `<section><h3>${title}</h3><div>${list.map(cells).join('')}</div></section>`
      })
      .join('')
    status.hidden = true
    if (query && !step && (!grid.childElementCount || parseInterval(query))) {
      status.hidden = false
      status.textContent = parseInterval(query)
        ? 'Minimum available here is ' + intervalName(minimum) + '.'
        : 'Use 1–59s, 1–1440m, 1–24h, 1–6D, 1–4W or 1–12M.'
    } else if (editing && !query) {
      status.hidden = false
      status.textContent = custom.some((n) => choices.includes(n))
        ? 'Use × to remove a saved interval.'
        : 'Type an interval above to save it.'
    }
  }
  function choose(step) {
    if (!step || !select.isConnected) return
    panel.close()
    // The change path also handles an interval that was just entered.
    if (!Array.from(select.options).some((o) => +o.value === step))
      select.add(new w.Option(label(step), String(step)))
    select.value = String(step)
    select.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  field.oninput = () => {
    grid.scrollTop = 0
    update()
  }
  clear.onclick = () => {
    field.value = ''
    update()
    field.focus()
  }
  edit.onclick = () => {
    editing = !editing
    update()
  }
  $('form').onsubmit = (e) => {
    e.preventDefault()
    choose(accepted())
  }
  panel.onclick = (e) => {
    if (e.target === panel) {
      const r = panel.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        panel.close()
      return
    }
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.interval) return choose(+b.dataset.interval)
    const op = b.dataset.star ? 'star' : b.dataset.remove ? 'remove' : null
    if (!op) return
    const n = +b.dataset[op]
    const adding = op === 'star' && b.getAttribute('aria-pressed') === 'false'
    api.editIntervals(op, n)
    if (adding) {
      const slots = select.parentElement.querySelector('.interval-slots')
      const added = slots.querySelector('[data-do="tf-' + n + '"],[data-period="' + n + '"]')
      if (added) showShortcuts(select.parentElement, added)
    }
    update()
    if (e.detail === 0) (grid.querySelector('[data-' + op + '="' + n + '"]') || field).focus()
  }
  panel.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      panel.close()
    }
  }
  function place() {
    const a = toggle.getBoundingClientRect()
    const top = Math.max(8, Math.min(a.bottom + 7, w.innerHeight - 236))
    panel.style.top = top + 'px'
    panel.style.maxHeight = w.innerHeight - top - 8 + 'px'
    panel.style.left = Math.max(8, Math.min(a.left, w.innerWidth - panel.offsetWidth - 8)) + 'px'
  }
  panel.onclose = () => {
    toggle.setAttribute('aria-expanded', 'false')
    w.removeEventListener('resize', place)
    panel.remove()
  }
  toggle.setAttribute('aria-expanded', 'true')
  doc.body.append(panel)
  update()
  panel.showModal()
  place()
  w.addEventListener('resize', place)
  field.focus()
}
