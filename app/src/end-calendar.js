import { calendarLabel } from './chart-time.js'
import { clock, date, lower } from './engine.js'

// Day numbers in the history index encode exchange dates, independent of the Mac/PC time zone.
const day = 86400
const iso = (d) => date(d * day)
const asDate = (d) => new Date(d * day * 1000)
const monthStart = (year, month) => Date.UTC(year, month, 1) / 86400000
const weekday = (d) => (asDate(d).getUTCDay() + 6) % 7
const months =
  'January February March April May June July August September October November December'.split(' ')

export function cutoffDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const d = Date.parse(value) / 86400000
  return Number.isInteger(d) && iso(d) === value ? d : NaN
}

export function shiftMonth(d, offset) {
  const t = asDate(d)
  const year = t.getUTCFullYear(),
    month = t.getUTCMonth() + offset
  return Math.min(monthStart(year, month) + t.getUTCDate() - 1, monthStart(year, month + 1) - 1)
}

export const endField = (create = false) => `<div class="end-field">
  <label for="endDate">End date${create ? ' <span>Optional</span>' : ''}</label>
  <div class="end-entry">
    <input id="endDate" aria-describedby="endHint" placeholder="YYYY-MM-DD" autocomplete="off" spellcheck="false">
    <button type="button" id="clearEnd" aria-label="Clear end date" title="Clear end date" hidden><i data-lucide="x"></i></button>
    ${create ? '<button type="button" id="toggleEnd" aria-expanded="false" aria-controls="endCalendar" aria-label="Choose end date" title="Choose end date"><i data-lucide="calendar-days"></i></button>' : ''}
  </div></div>`

export const endCalendar = (create = false) => `<div id="endCalendar" ${create ? 'hidden' : ''}>
  <div class="end-nav">
    <span><select id="endMonth" aria-label="Month"></select><i data-lucide="chevron-down"></i></span>
    <span><select id="endYear" aria-label="Year"></select><i data-lucide="chevron-down"></i></span>
    <button type="button" id="endPrev" aria-label="Previous month"><i data-lucide="chevron-left"></i></button>
    <button type="button" id="endNext" aria-label="Next month"><i data-lucide="chevron-right"></i></button>
  </div>
  <div class="end-week" aria-hidden="true">${'Mo Tu We Th Fr Sa Su'
    .split(' ')
    .map((w) => '<span>' + w + '</span>')
    .join('')}</div>
  <div id="endDays" role="group" aria-label="Choose the last day"></div>
  <div class="end-shortcuts">
    <button type="button" id="endWeek">+1 week</button>
    <button type="button" id="endPlusMonth">+1 month</button>
    <button type="button" id="endLast">Last available</button>
  </div>
</div>`

export function setEndBounds(days, min, zone) {
  const $ = (q) => document.querySelector(q)
  const dates = [...days.keys()]
  const last = dates.at(-1)
  // The new-session start field can be empty or partially edited.
  const start = cutoffDay(min)
  const first = Number.isFinite(start) ? Math.min(last, Math.max(start, dates[0])) : dates[0]
  const end = $('#endDate'),
    toggle = $('#toggleEnd'),
    clear = $('#clearEnd')
  const calendar = $('#endCalendar'),
    grid = $('#endDays'),
    hint = $('#endHint')
  const month = $('#endMonth'),
    year = $('#endYear')
  const clamp = (d) => Math.min(last, Math.max(first, d))
  end.min = min
  end.max = iso(last)
  month.replaceChildren(...months.map((m, i) => new Option(m, i)))
  year.replaceChildren()
  for (let y = asDate(first).getUTCFullYear(); y <= asDate(last).getUTCFullYear(); y++)
    year.add(new Option(y, y))

  let cursor, selected, renderedValue
  function render(d, focus = false) {
    cursor = clamp(d)
    const t = asDate(cursor),
      y = t.getUTCFullYear(),
      m = t.getUTCMonth()
    const begin = monthStart(y, m),
      next = monthStart(y, m + 1)
    year.value = y
    month.value = m
    for (const opt of month.options)
      opt.disabled = monthStart(y, +opt.value + 1) <= first || monthStart(y, +opt.value) > last
    $('#endPrev').disabled = begin <= first
    $('#endNext').disabled = next > last
    const cells = []
    const start = begin - weekday(begin)
    for (let n = start; n < start + 42; n++) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.date = iso(n)
      button.textContent = asDate(n).getUTCDate()
      button.disabled = n < first || n > last
      button.tabIndex = n === cursor ? 0 : -1
      button.setAttribute('aria-pressed', n === selected)
      const label =
        calendarLabel(n * day, true) +
        (n === first ? (toggle ? ' · Start' : ' · Replay') : '') +
        (!button.disabled && !days.has(n) ? ' · Uses previous close' : '')
      button.title = label
      button.setAttribute('aria-label', label)
      if (n < begin || n >= next) button.classList.add('adjacent')
      if (!days.has(n)) button.classList.add('closed')
      if (n === first) button.classList.add('origin')
      if (n >= first && n <= selected) button.classList.add('in-range')
      cells.push(button)
    }
    grid.replaceChildren(...cells)
    if (focus) grid.querySelector('[tabindex="0"]').focus({ preventScroll: !!toggle })
  }

  const update = () => {
    renderedValue = end.value
    const d = cutoffDay(end.value)
    const invalid =
      end.value &&
      (!Number.isFinite(d)
        ? 'Enter a valid date as YYYY-MM-DD.'
        : d < first || d > last
          ? 'Choose a date from ' +
            calendarLabel(first * day) +
            ' to ' +
            calendarLabel(last * day) +
            '.'
          : '')
    end.setCustomValidity(invalid)
    end.setAttribute('aria-invalid', Boolean(invalid))
    clear.hidden = !end.value
    $('#error').textContent = ''
    hint.classList.toggle('fall', Boolean(invalid))
    selected = invalid ? NaN : d
    if (invalid) hint.textContent = invalid
    else if (!end.value)
      hint.textContent = 'All available history through ' + calendarLabel(last * day)
    else {
      const bar = days.get(dates[lower(dates, d + 1) - 1])[1]
      hint.textContent = 'Final bar · ' + calendarLabel(bar) + ' · ' + clock(bar) + ' ' + zone
      const note = document.createElement('span')
      note.textContent = 'Open positions close automatically.'
      hint.append(note)
    }
    if (!toggle) {
      const count =
        lower(dates, (Number.isFinite(selected) ? selected : last) + 1) - lower(dates, first)
      $('#endCount').textContent = invalid
        ? ''
        : count.toLocaleString() + (count === 1 ? ' day' : ' days') + ' with data'
    }
    if (!calendar.hidden) render(invalid ? (cursor ?? first) : end.value ? d : first)
  }
  function expand(open) {
    calendar.hidden = !open
    toggle.setAttribute('aria-expanded', open)
    if (open) {
      render(Number.isFinite(selected) ? selected : first, true)
      if (!calendar.classList.contains('sd-panel')) calendar.scrollIntoView({ block: 'nearest' })
    } else toggle.focus()
  }
  function choose(d) {
    end.value = iso(d)
    update()
    if (toggle) expand(false)
    else grid.querySelector('[tabindex="0"]').focus({ preventScroll: true })
  }
  end.oninput = update
  // A blur between pointerdown and click must not replace the target day.
  end.onchange = () => {
    if (renderedValue !== end.value) update()
  }
  clear.onclick = () => {
    end.value = ''
    update()
    end.focus()
  }
  if (toggle) {
    toggle.onclick = () => expand(calendar.hidden)
    calendar.onkeydown = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        expand(false)
      }
    }
  } else {
    $('#endReplay').onclick = () => render(first, true)
    end.placeholder = 'No end date'
    end.onfocus = () => {
      end.placeholder = 'YYYY-MM-DD'
    }
    end.onblur = () => {
      end.placeholder = 'No end date'
    }
  }
  $('#endPrev').onclick = () => render(shiftMonth(cursor, -1))
  $('#endNext').onclick = () => render(shiftMonth(cursor, 1))
  month.onchange = year.onchange = () => render(monthStart(+year.value, +month.value))
  for (const [id, d] of [
    ['#endWeek', first + 7],
    ['#endPlusMonth', shiftMonth(first, 1)],
    ['#endLast', last],
  ]) {
    const b = $(id)
    b.disabled = d > last
    b.title = calendarLabel(d * day, true)
    b.onclick = () => choose(d)
  }
  grid.onclick = (e) => {
    if (e.target.dataset.date && !e.target.disabled) choose(cutoffDay(e.target.dataset.date))
  }
  grid.onkeydown = (e) => {
    const moves = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekday(cursor),
      End: 6 - weekday(cursor),
    }
    const step = e.shiftKey ? 12 : 1
    if (e.key === 'PageUp' || e.key === 'PageDown')
      render(shiftMonth(cursor, e.key === 'PageUp' ? -step : step), true)
    else if (Object.hasOwn(moves, e.key)) render(cursor + moves[e.key], true)
    else return
    e.preventDefault()
  }
  update()
}
