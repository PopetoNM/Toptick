import { practice } from './practice-feed.js'
import { calendarLabel } from './chart-time.js'
import { cutoffDay, endCalendar, shiftMonth } from './end-calendar.js'
import { clock, date, lower } from './engine.js'
import { market, microLSE } from './markets.js'
import { escapeHtml as esc } from './markup.js'

const day = 86400
const iso = (d) => date(d * day)
const dayLabel = (d) => calendarLabel(d * day)
const monthStart = (year, month) => Date.UTC(year, month, 1) / 86400000
const months =
  'January February March April May June July August September October November December'.split(' ')
const icon = (name) => `<i aria-hidden="true" data-lucide="${name}"></i>`
const change = (el, value) => {
  el.value = value
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

// One entry per instrument. Keep the chosen resolution when switching instruments,
// but never synthesize an unavailable or hidden symbol/resolution combination.
export function sessionMarkets(ids, selected, visible) {
  const groups = new Map()
  const resolution = selected.split('-').at(-1)
  for (const id of ids) {
    if (!visible(id)) continue
    const symbol = id.split('-')[0],
      base = id.split('-').at(-1),
      group = practice(id) ? symbol + '-demo' : microLSE(id) ? symbol + '-lse' : symbol
    const info = market(symbol)
    if (!groups.has(group))
      groups.set(group, {
        label:
          (symbol === 'pair' ? 'MNQ + MES' : info.label) +
          (practice(id) ? ' · Practice' : microLSE(id) ? ' · LSE' : ''),
        detail: practice(id)
          ? 'Generated prices · 1s'
          : microLSE(id)
            ? 'London Strategic Edge · 1s candles'
            : symbol === 'pair'
              ? 'Paired micro futures'
              : info.description,
        group: { fx: 'Forex', crypto: 'Crypto', future: 'Futures' }[info.kind],
        intervals: [],
        value: id,
      })
    const entry = groups.get(group)
    entry.intervals.push(base)
    if (base === resolution) entry.value = id
  }
  // Weekly archives can arrive after the initial catalogue.
  const order = ['Futures', 'Forex', 'Crypto']
  return [...groups.values()].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
}

// Arrow navigation skips closed days. Page jumps can land on a weekend at
// either edge of a short archive, in which case stay inside the archive.
export function moveStartDay(dates, cursor, key, shift = false) {
  const weekday = (cursor + 3) % 7
  const offsets = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -weekday,
    End: 6 - weekday,
  }
  const month = key === 'PageDown' ? 1 : key === 'PageUp' ? -1 : 0
  if (!month && !Object.hasOwn(offsets, key)) return null
  const target = month ? shiftMonth(cursor, month * (shift ? 12 : 1)) : cursor + offsets[key]
  if (month) {
    // Keep an end-of-month jump inside February even if the 28th is closed.
    const t = new Date(target * 86400000)
    const y = t.getUTCFullYear()
    const m = t.getUTCMonth()
    const begin = lower(dates, monthStart(y, m))
    const end = lower(dates, monthStart(y, m + 1))
    if (begin < end) return dates[Math.min(end - 1, lower(dates, target))]
  }
  const backward = key === 'End' || (key !== 'Home' && target < cursor)
  const index = lower(dates, target + Number(backward)) - Number(backward)
  const next = dates[Math.max(0, Math.min(dates.length - 1, index))]
  if ((key === 'Home' && next > cursor) || (key === 'End' && next < cursor)) return cursor
  return next
}

const stepButton = (id, label, direction) =>
  `<button type="button" id="${id}" title="${label}" aria-label="${label}">${icon('chevron-' + direction)}</button>`

const dateControl = (kind, label) =>
  `<button type="button" id="toggle${kind}" class="sd-control" aria-haspopup="dialog"
    aria-expanded="false" aria-controls="${kind.toLowerCase()}Calendar" aria-label="${label}">
    ${icon('calendar-days')}<span></span></button>`

const units = ['Hour', 'Minute', 'Second']
const timePanel = `<div id="timePanel" class="sd-panel" role="dialog" aria-label="Bar open time" hidden>
  <div class="sd-clock">${units
    .map(
      (unit, i) => `<div>
    <small>${unit}</small>
    <button type="button" tabindex="-1" data-adjust="1" aria-label="Increase ${unit.toLowerCase()}">${icon('chevron-down')}</button>
    <button type="button" role="spinbutton" aria-label="${unit}" aria-valuemin="0" aria-valuemax="${i ? 59 : 23}"></button>
    <button type="button" tabindex="-1" data-adjust="-1" aria-label="Decrease ${unit.toLowerCase()}">${icon('chevron-down')}</button>
  </div>`,
    )
    .join('')}</div>
  <span id="timeRange" role="status"></span>
  <div class="sd-shortcuts"><button type="button" id="timeFirst">First bar</button>
    <button type="button" id="timeOpen">09:30</button><button type="button" id="timeLast">Last bar</button></div>
  <button type="button" id="timeDone">Done</button>
</div>`

export const sessionFields = (sourceOptions) => `<section class="setup-replay">
  <div class="setup-heading"><h3>Replay</h3>
    <button type="button" id="sessionMarkets">${icon('settings')} Settings → Markets</button>
  </div>
  <div class="row sd-source">
    <label>Session name<input id="name" maxlength="48" autocomplete="off" required></label>
    <label>Market<select id="source" hidden>${sourceOptions}</select></label>
    <div>Interval<div id="sessionInterval" role="group" aria-label="History interval">
      <button type="button" data-base="1">1 sec</button><button type="button" data-base="60">1 min</button>
    </div></div>
  </div>
  <div class="row sd-dates">
    <div>Start date
      <input id="date" type="date" required hidden>
      <div class="sd-group">${dateControl('Start', 'Start date')}
        ${stepButton('prevDate', 'Previous available date', 'left')}
        ${stepButton('nextDate', 'Next available date', 'right')}
      </div>
      <div id="startCalendar" role="dialog" aria-label="Start date" class="sd-panel" hidden>
        <div class="end-nav">
          <span><select id="startMonth" aria-label="Month"></select></span>
          <span><select id="startYear" aria-label="Year"></select></span>
          ${stepButton('startPrev', 'Previous month', 'left')}
          ${stepButton('startNext', 'Next month', 'right')}
        </div>
        <div class="end-week" aria-hidden="true">${'Mo Tu We Th Fr Sa Su'
          .split(' ')
          .map((w) => '<span>' + w + '</span>')
          .join('')}</div>
        <div id="startDays" role="group" aria-label="Available start dates"></div>
        <div class="sd-day-info" id="startInfo" role="status"></div>
        <div class="sd-shortcuts">
          <button type="button" id="startFirst">First available<strong></strong></button>
          <button type="button" id="startLast">Last available<strong></strong></button>
        </div>
      </div>
    </div>
    <div>Bar open <span class="sd-unit" id="pickerZone"></span>
      <input id="time" type="time" step="1" required hidden>
      <button type="button" id="toggleTime" class="sd-control" aria-haspopup="dialog" aria-controls="timePanel" aria-expanded="false">
        ${icon('clock-3')}<span></span>${icon('chevron-down')}
      </button>
      ${timePanel}
    </div>
    <div>End date <span class="sd-unit">Optional</span>
      <input id="endDate" aria-describedby="endHint" hidden>
      <div class="sd-group">${dateControl('End', 'End date')}
        <button type="button" id="clearEnd" aria-label="Clear end date" title="Clear end date" hidden>${icon('x')}</button>
      </div>
      ${endCalendar(true)}
    </div>
  </div>
  <div class="pair sub sd-range"><span id="range"></span><span class="history-ends">
    <button type="button" id="firstBar" aria-label="First available bar"></button> – <button type="button" id="lastBar" aria-label="Last available bar"></button>
  </span></div>
  <div id="endHint" class="sub" role="status"></div>
</section>`

export function dateAvailability(n, coverage, first, last, zone) {
  const range = coverage.get(n)
  if (range) return clock(range[0]) + ' – ' + clock(range[1]) + ' ' + zone
  if (n < first) return 'History starts ' + dayLabel(first)
  if (n > last) return 'History ends ' + dayLabel(last)
  return 'No bars for this market'
}

function startCalendar($, days, close) {
  const grid = $('startDays')
  const month = $('startMonth')
  const year = $('startYear')
  let cursor, dates, coverage
  const info = $('startInfo')
  function describe(button) {
    info.textContent = button.title
    info.classList.toggle('sd-unavailable', button.disabled)
  }
  grid.onpointerover = (e) => {
    if (e.target.dataset.date) describe(e.target)
  }
  grid.onpointerleave = () => describe(grid.querySelector('[tabindex="0"]'))
  function render(d, focus = false) {
    cursor = d
    const t = new Date(d * 86400000)
    const y = t.getUTCFullYear()
    const m = t.getUTCMonth()
    const begin = monthStart(y, m)
    const next = monthStart(y, m + 1)
    year.value = y
    month.value = m
    for (const opt of month.options) {
      const first = dates[lower(dates, monthStart(y, +opt.value))]
      opt.disabled = first == null || first >= monthStart(y, +opt.value + 1)
    }
    $('startPrev').disabled = begin <= dates[0]
    $('startNext').disabled = next > dates.at(-1)
    const cells = []
    const first = begin - ((begin + 3) % 7)
    const zone = $('pickerZone').textContent === 'UTC' ? 'UTC' : 'ET'
    const end = first + (next - first > 35 ? 42 : 35)
    for (let n = first; n < end; n++) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.date = iso(n)
      button.textContent = +button.dataset.date.slice(-2)
      button.disabled = !coverage.has(n)
      button.tabIndex = n === d ? 0 : -1
      button.setAttribute('aria-pressed', button.dataset.date === $('date').value)
      button.title =
        calendarLabel(n * day, true) +
        ' · ' +
        dateAvailability(n, coverage, dates[0], dates.at(-1), zone)
      button.setAttribute('aria-label', button.title)
      if (n < begin || n >= next) button.className = 'adjacent'
      cells.push(button)
    }
    grid.replaceChildren(...cells)
    const current = grid.querySelector('[tabindex="0"]')
    describe(current)
    if (focus) current.focus({ preventScroll: true })
  }
  const choose = (value) => {
    close()
    change($('date'), value)
  }
  month.onchange = year.onchange = () => {
    const n = lower(dates, monthStart(+year.value, +month.value))
    render(dates[n] < monthStart(+year.value + 1, 0) ? dates[n] : dates[n - 1])
  }
  $('startPrev').onclick = () => render(moveStartDay(dates, cursor, 'PageUp'))
  $('startNext').onclick = () => render(moveStartDay(dates, cursor, 'PageDown'))
  $('startFirst').onclick = () => choose(iso(dates[0]))
  $('startLast').onclick = () => choose(iso(dates.at(-1)))
  grid.onclick = (e) => {
    if (e.target.dataset.date && !e.target.disabled) choose(e.target.dataset.date)
  }
  grid.onkeydown = (e) => {
    const next = moveStartDay(dates, cursor, e.key, e.shiftKey)
    if (next == null) return
    e.preventDefault()
    render(next, true)
  }
  return (refresh = false) => {
    coverage = days()
    dates = [...coverage.keys()]
    $('startFirst').querySelector('strong').textContent = dayLabel(dates[0])
    $('startLast').querySelector('strong').textContent = dayLabel(dates.at(-1))
    month.replaceChildren(...months.map((m, i) => new Option(m, i)))
    const years = new Set(dates.map((n) => new Date(n * 86400000).getUTCFullYear()))
    year.replaceChildren(...[...years].map((y) => new Option(y, y)))
    const current = refresh && coverage.has(cursor) ? cursor : cutoffDay($('date').value)
    render(
      coverage.has(current) ? current : dates[0],
      !refresh || grid.contains(document.activeElement),
    )
  }
}

export function adjustTime(value, unit, step) {
  const parts = value.split(':').map(Number)
  const max = unit === 0 ? 24 : 60
  parts[unit] = (parts[unit] + step + max) % max
  return parts.map((n) => String(n).padStart(2, '0')).join(':')
}

function timePicker($, close) {
  const panel = $('timePanel')
  const fields = [...panel.querySelectorAll('[role=spinbutton]')]
  const time = $('time')
  let pending = ''
  let lastKey = 0
  function display() {
    const value = clock(time.valueAsNumber / 1000).split(':')
    fields.forEach((field, i) => {
      field.textContent = value[i]
      field.setAttribute('aria-valuenow', +value[i])
    })
    $('timeDone').disabled = !time.validity.valid
    $('timeRange').classList.toggle('fall', !time.validity.valid)
    $('timeRange').textContent = time.min + ' – ' + time.max
  }
  function set(value) {
    change(time, value)
    display()
  }
  function step(index, by) {
    pending = ''
    fields[index].focus({ preventScroll: true })
    set(adjustTime(clock(time.valueAsNumber / 1000), index, by))
  }
  fields.forEach((field, i) => {
    field.onblur = () => {
      pending = ''
    }
    for (const arrow of field.parentElement.querySelectorAll('[data-adjust]'))
      arrow.onclick = () => step(i, +arrow.dataset.adjust)
    field.onkeydown = (e) => {
      const key = e.key
      if (e.altKey || e.ctrlKey || e.metaKey) return
      if (key === 'ArrowUp' || key === 'ArrowDown') step(i, key === 'ArrowUp' ? 1 : -1)
      else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === ':')
        fields[(i + (key === 'ArrowLeft' ? 2 : 1)) % 3].focus()
      else if (key === 'Home' || key === 'End')
        step(i, (key === 'Home' ? 0 : i === 0 ? 23 : 59) - +field.textContent)
      else if (/^\d$/.test(key)) {
        const digits = (e.timeStamp - lastKey < 1400 ? pending : '') + key
        const max = i === 0 ? 23 : 59
        const n = +digits > max ? +key : +digits
        lastKey = e.timeStamp
        step(i, n - +field.textContent)
        if (digits.length === 2 || n * 10 > max) fields[i + 1]?.focus()
        else pending = key
      } else if (key === 'Enter' || key === ' ') {
        if (time.validity.valid) close()
      } else return
      e.preventDefault()
    }
  })
  $('timeDone').onclick = () => close()
  return () => {
    if (!time.value) set(time.min)
    for (const [id, value] of [
      ['timeFirst', time.min],
      ['timeOpen', '09:30:00'],
      ['timeLast', time.max],
    ]) {
      const button = $(id)
      button.disabled = value < time.min || value > time.max
      button.title = value
      button.onclick = () => {
        set(value)
        close()
      }
    }
    display()
    fields[0].focus({ preventScroll: true })
  }
}

// Fixed popups escape the scrolling setup body, including in the compact layout.
function position(popup, trigger) {
  const nav = trigger.closest('.end-nav')
  if (popup.id === 'sdOptions' && nav) {
    const box = nav.getBoundingClientRect()
    const panel = nav.closest('.sd-panel').getBoundingClientRect()
    popup.style.left = Math.round(box.left) + 'px'
    popup.style.top = Math.round(box.bottom + 5) + 'px'
    popup.style.width = box.width + 'px'
    popup.style.maxHeight = Math.max(1, panel.bottom - box.bottom - 12) + 'px'
    return
  }
  const r = (trigger.closest('.sd-group') || trigger).getBoundingClientRect()
  const above = r.top - 14
  const below = innerHeight - r.bottom - 14
  if (popup.id === 'sdOptions') {
    const max = popup.classList.contains('sd-markets') ? 400 : 284
    popup.style.maxHeight = Math.min(max, Math.max(above, below)) + 'px'
  }
  const height = popup.offsetHeight
  const width = popup.offsetWidth
  const beside =
    height > Math.max(above, below) && (r.right + width + 14 <= innerWidth || r.left >= width + 14)
  const top = beside
    ? (r.top + r.bottom - height) / 2
    : height <= below || below >= above
      ? r.bottom + 6
      : r.top - 6 - height
  const anchor = beside
    ? r.right + width + 14 <= innerWidth
      ? r.right + 6
      : r.left - width - 6
    : popup.id === 'endCalendar'
      ? r.right - width
      : r.left
  const left = Math.max(8, Math.min(anchor, innerWidth - popup.offsetWidth - 8))
  popup.style.left = Math.round(left) + 'px'
  popup.style.top = Math.round(Math.max(8, Math.min(top, innerHeight - height - 8))) + 'px'
}

// Keep the original selects as the account and history models. The listbox
// reads their latest options on open, including dynamically loaded archives,
// disabled calendar months, and the account sizes generated by each firm.
function selectors(form, visibleMarket) {
  const source = form.querySelector('#source')
  const list = document.createElement('div')
  list.id = 'sdOptions'
  list.hidden = true
  list.setAttribute('role', 'listbox')
  form.append(list)
  let active, items, index, prefix, lastKey
  const close = () => {
    if (!active) return
    active.setAttribute('aria-expanded', 'false')
    active.removeAttribute('aria-activedescendant')
    active = null
    list.hidden = true
  }
  function highlight(i) {
    index = i
    const option = list.querySelector('[data-index="' + i + '"]')
    list.querySelector('.sd-highlight')?.classList.remove('sd-highlight')
    option.classList.add('sd-highlight')
    active.setAttribute('aria-activedescendant', option.id)
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop - 5
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight + 5
  }
  function choose(i) {
    const input = $(active.dataset.target)
    close()
    change(input, items[i].value)
  }
  const $ = (id) => form.querySelector('#' + id)
  const markets = () =>
    sessionMarkets(
      [...source.options].map((o) => o.value),
      source.value,
      visibleMarket,
    )
  function open(button, select, title) {
    close()
    items =
      select === source
        ? markets()
        : [...select.options]
            .filter((o) => !o.disabled)
            .map((o) => ({ label: o.text, value: o.value }))
    if (!items.length) return
    active = button
    prefix = ''
    active.focus({ preventScroll: true })
    active.setAttribute('aria-expanded', 'true')
    list.setAttribute('aria-label', title)
    list.classList.toggle('sd-markets', select === source)
    list.classList.toggle('sd-months', !!button.closest('.end-nav'))
    list.style.width = ''
    list.style.minWidth = Math.min(innerWidth - 16, button.offsetWidth) + 'px'
    list.innerHTML = items
      .map(({ label, detail, group, value, intervals }, i) => {
        const heading =
          group && group !== items[i - 1]?.group
            ? `<div class="sd-category" role="presentation">${esc(group)}</div>`
            : ''
        const suffix = intervals
          ? `<small>${intervals
              .sort()
              .map((v) => (v === '1' ? '1s' : '1m'))
              .join(' · ')}</small>`
          : ''
        return `${heading}<div role="option" data-index="${i}" id="sdOption${i}" aria-selected="${value === select.value}">
        <span>${esc(label)}${detail ? '<small>' + esc(detail) + '</small>' : ''}</span>${suffix}
      </div>`
      })
      .join('')
    list.hidden = false
    position(list, button)
    highlight(
      Math.max(
        0,
        items.findIndex((o) => o.value === select.value),
      ),
    )
  }
  list.onmousedown = (e) => e.preventDefault()
  list.onclick = (e) => {
    const option = e.target.closest('[role=option]')
    if (option) choose(+option.dataset.index)
  }
  const controls = [...form.querySelectorAll('select')].map((select) => {
    const title =
      select.getAttribute('aria-label') || select.parentElement.firstChild.textContent.trim()
    const button = document.createElement('button')
    button.type = 'button'
    button.id = select.id + 'Button'
    button.className = 'sd-control sd-select'
    button.dataset.target = select.id
    button.setAttribute('role', 'combobox')
    button.setAttribute('aria-controls', list.id)
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute('aria-haspopup', 'listbox')
    select.hidden = true
    if (select.parentElement.tagName === 'LABEL') select.parentElement.htmlFor = button.id
    select.after(button)
    button.onclick = () => (active === button ? close() : open(button, select, title))
    button.onkeydown = (e) => {
      const key = e.key
      if (e.ctrlKey || e.metaKey || e.isComposing) return
      if (key === 'Tab') return close()
      const type = key.length === 1 && key !== ' '
      const calendar = !!button.closest('.end-nav')
      const horizontal = calendar && (key === 'ArrowLeft' || key === 'ArrowRight')
      if (
        !type &&
        !horizontal &&
        !['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' '].includes(key)
      )
        return
      e.preventDefault()
      const wasOpen = active === button
      if (!wasOpen) open(button, select, title)
      if (!active) return
      if (type) {
        prefix = (e.timeStamp - lastKey < 800 ? prefix : '') + key.toLowerCase()
        lastKey = e.timeStamp
        const names = items.map((o) => o.label.toLowerCase().replace('/', ''))
        const match = names.includes(prefix)
          ? names.indexOf(prefix)
          : names.findIndex((name) => name.startsWith(prefix))
        if (match >= 0) highlight(match)
      } else if (key === 'Home' || key === 'End') highlight(key === 'Home' ? 0 : items.length - 1)
      else if (wasOpen && (key === 'Enter' || key === ' ')) choose(index)
      else if (wasOpen) {
        const step = calendar && !horizontal && items.length > 3 ? 3 : 1
        const delta = key === 'ArrowDown' || key === 'ArrowRight' ? step : -step
        highlight((index + delta + items.length) % items.length)
      }
    }
    return { select, button, title }
  })
  function sync() {
    for (const { select, button, title } of controls) {
      const label =
        select === source
          ? markets().find((o) => o.value === source.value)?.label
          : select.selectedOptions[0]?.text
      if (button.textContent !== (label ?? '')) button.textContent = label ?? ''
      button.setAttribute('aria-label', title + ', ' + (label ?? ''))
      button.disabled = select.disabled || !select.options.length
    }
    const symbol = source.value.slice(0, source.value.lastIndexOf('-')),
      base = source.value.split('-').at(-1)
    for (const button of form.querySelectorAll('#sessionInterval button')) {
      const id = symbol + '-' + button.dataset.base
      const option = [...source.options].find((o) => o.value === id && visibleMarket(id))
      button.setAttribute('aria-pressed', base === button.dataset.base)
      button.disabled = !option
      button.title = option?.text || 'No visible history at this interval'
      button.onclick = () => change(source, id)
    }
  }
  return {
    sync,
    close,
    get open() {
      return !!active
    },
    outside(target) {
      if (active && !active.contains(target) && !list.contains(target)) close()
    },
  }
}

export function mountSessionDesign(form, { days, visibleMarket, openMarketSettings }) {
  const $ = (id) => form.querySelector('#' + id)
  const modal = form.closest('dialog')
  const controls = selectors(form, visibleMarket)
  const panels = [
    [$('toggleStart'), $('startCalendar')],
    [$('toggleTime'), $('timePanel')],
    [$('toggleEnd'), $('endCalendar')],
  ]
  const closePanel = (button, panel, focus = true) => {
    controls.close()
    button.setAttribute('aria-expanded', 'false')
    panel.hidden = true
    if (focus) button.focus({ preventScroll: true })
  }
  const openStart = startCalendar($, days, () => closePanel(...panels[0]))
  const openTime = timePicker($, () => closePanel(...panels[1]))
  for (const [i, [button, panel]] of panels.entries()) {
    panel.classList.add('sd-panel')
    panel.setAttribute('role', 'dialog')
    if (i === 2) {
      // setEndBounds owns this trigger, the weekend cutoff, and its keyboard grid.
      panel.setAttribute('aria-label', 'End date')
      continue
    }
    button.onclick = () => {
      if (!panel.hidden) return closePanel(button, panel)
      panel.hidden = false
      button.setAttribute('aria-expanded', 'true')
      position(panel, button)
      if (i === 0) openStart()
      else openTime()
    }
  }
  $('sessionMarkets').onclick = () => openMarketSettings()

  const start = $('date')
  const end = $('endDate')
  const time = $('time')
  let coverage = days()
  let preferredTime
  function restoreTime() {
    if (!preferredTime) return
    const range = coverage.get(cutoffDay(start.value))
    if (range && preferredTime >= clock(range[0]) && preferredTime <= clock(range[1]))
      time.value = preferredTime
  }
  function sync() {
    controls.sync()
    const d = cutoffDay(start.value)
    const range = coverage.get(d)
    const finish = cutoffDay(end.value)
    const texts = [
      Number.isFinite(d) ? dayLabel(d) : 'Choose date',
      time.value ? clock(time.valueAsNumber / 1000) : 'Choose time',
      Number.isFinite(finish) ? dayLabel(finish) : end.value || 'No end date',
    ]
    start.setCustomValidity(range ? '' : 'Choose an available start date.')
    time.min = range ? clock(range[0]) : ''
    time.max = range ? clock(range[1]) : ''
    $('toggleTime').disabled = !range
    $('prevDate').disabled = start.value <= start.min
    $('nextDate').disabled = start.value >= start.max
    $('toggleEnd').classList.toggle('sd-placeholder', !end.value)
    $('endHint').hidden = !end.value
    panels.forEach(([button, panel], i) => {
      button.querySelector('span').textContent = texts[i]
      const title = ['Start date', 'Bar open, ' + $('pickerZone').textContent, 'End date'][i]
      button.setAttribute('aria-label', title + ', ' + texts[i])
      button.setAttribute('aria-invalid', ![start, time, end][i].validity.valid)
      if (!panel.hidden) position(panel, button)
    })
  }
  form.addEventListener('change', (e) => {
    if (e.target === $('source')) {
      coverage = days()
      preferredTime = null
    }
    if (e.target === time && time.validity.valid) preferredTime = clock(time.valueAsNumber / 1000)
    if (e.target === start) restoreTime()
    sync()
  })
  form.addEventListener('click', (e) => {
    if (e.target.closest('#prevDate,#nextDate')) restoreTime()
    if (e.target.closest('#firstBar,#lastBar')) preferredTime = null
    if (e.target.closest('#clearEnd')) $('toggleEnd').focus()
    if (
      e.target.closest(
        '#endCalendar,#startCalendar,#toggleEnd,#toggleStart,#toggleTime,#firstBar,#lastBar,#nextDate,#prevDate,#clearEnd,#preset,#classic,#prop',
      )
    )
      sync()
  })
  form.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        if (controls.open) controls.close()
        else {
          const panel = panels.find(([, p]) => !p.hidden)
          if (!panel) return
          closePanel(...panel)
        }
        e.preventDefault()
        e.stopPropagation()
      } else if (
        e.key === 'ArrowDown' &&
        panels.some(([button, p]) => button === e.target && p.hidden)
      ) {
        e.preventDefault()
        e.target.click()
      }
    },
    true,
  )
  form.addEventListener(
    'invalid',
    (e) => {
      const trigger = new Map([
        [start, $('toggleStart')],
        [end, $('toggleEnd')],
        [time, $('toggleTime')],
      ]).get(e.target)
      if (!trigger) return
      e.preventDefault()
      if (e.target !== form.querySelector(':invalid')) return
      $('error').textContent =
        e.target === time
          ? 'Choose a time within the available bar range.'
          : e.target.validationMessage
      trigger.focus()
    },
    true,
  )

  // A weekly update can refresh the original picker without a DOM input event.
  const observer = new MutationObserver((records) => {
    if (!form.isConnected) return dispose()
    if (records.some((r) => r.target === $('range'))) {
      coverage = days()
      if (!$('startCalendar').hidden) {
        controls.close()
        openStart(true)
      }
    }
    sync()
  })
  // Keyboard navigation can move a calendar to another month without a change event.
  for (const el of [modal, $('source'), $('range'), $('startDays'), $('endDays')])
    observer.observe(el, { childList: true })
  const controller = new AbortController()
  const options = { signal: controller.signal }
  function dispose() {
    controller.abort()
    observer.disconnect()
  }
  function outside(e) {
    // macOS WebKit can focus the dialog itself on mousedown on a button.
    // The pointerdown already identified inside/outside. Hiding on this
    // transient focus would remove the button before its click arrives.
    if (e.type === 'focusin' && e.target === modal) return
    controls.outside(e.target)
    if (e.target.closest('#sdOptions')) return
    for (const [button, panel] of panels) {
      if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target))
        closePanel(button, panel, false)
    }
  }
  modal.addEventListener('pointerdown', outside, options)
  modal.addEventListener('focusin', outside, options)
  modal.addEventListener(
    'close',
    () => {
      if (!modal.open) dispose()
    },
    options,
  )
  function dismiss() {
    controls.close()
    for (const [button, panel] of panels) if (!panel.hidden) closePanel(button, panel, false)
  }
  form.querySelector('.setup-body').addEventListener('scroll', dismiss)
  window.addEventListener('resize', dismiss, options)
  sync()
}
