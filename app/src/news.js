import { clock, date } from './engine.js'
import { escapeHtml as escapeText } from './markup.js'

const DAY = 86400
const impacts = ['high', 'medium', 'low', 'holiday']
const labels = { high: 'High', medium: 'Medium', low: 'Low', holiday: 'Holidays' }
const sources = {
  calendar: 'Data: London Strategic Edge',
  quark: 'Forex Factory · QuarkFX',
  screenshot: 'Alltra · user screenshot',
  alltra: 'Alltra · observed',
  local: 'Local import',
}
const maxBytes = 5 * 1024 * 1024
const maxRows = 25000
const validTime = /^([01]\d|2[0-3]):[0-5]\d$/
const dayStart = (day) => Date.parse(day + 'T00:00:00Z') / 1000
const enabled = (s) => (Array.isArray(s.newsImpacts) ? s.newsImpacts : impacts)
const timeOf = (start, time) =>
  validTime.test(time) ? start + Number(time.slice(0, 2)) * 3600 + Number(time.slice(3)) * 60 : null
// The compact wire format is [ET time, impact, title, actual, forecast, previous, source].
// Match by date, time and title. Different indicators often run at exactly the same minute.
const identity = ([time, , title]) => (time || '') + '|' + title.toLowerCase().replace(/\s+/g, ' ')
const order = (row) => (validTime.test(row[0]) ? row[0] : '')
function merged(base = [], extra) {
  if (!extra?.length) return base
  const rows = new Map()
  for (const row of [...base, ...extra]) rows.set(identity(row), row)
  return [...rows.values()].sort(
    (a, b) =>
      order(a).localeCompare(order(b)) ||
      impacts.indexOf(a[1]) - impacts.indexOf(b[1]) ||
      a[2].localeCompare(b[2]),
  )
}

let weekly = {}
export let newsRevision = 0
export function registerWeeklyNews(releases) {
  weekly = releases
  newsRevision++
}

function rowsOn(s, day) {
  return merged(weekly[day], s.newsImports?.[day])
}

// Chart markers carry schedules only. dayNumber counts ET midnights, never 18:00 session rolls.
export function newsForDay(s, dayNumber) {
  const start = dayNumber * DAY
  const events = []
  for (const [hhmm, impact, title] of rowsOn(s, date(start))) {
    const time = timeOf(start, hhmm)
    if (time !== null && enabled(s).includes(impact)) events.push({ time, impact, title })
  }
  return events
}

export function visibleNews(s, day, through) {
  const start = dayStart(day)
  return rowsOn(s, day)
    .filter((row) => enabled(s).includes(row[1]))
    .map(([hhmm, impact, title, actual, forecast, previous, source]) => {
      const time = timeOf(start, hhmm)
      // Previous may incorporate revisions announced with this release. Do not
      // expose those (or a future day's forecast) when browsing ahead.
      const released = through >= (time ?? start + DAY)
      return {
        time,
        hhmm: hhmm || 'TBD',
        impact,
        title,
        source,
        released,
        actual: released ? actual : '',
        forecast: through >= start ? forecast : '',
        previous: released ? previous : '',
      }
    })
}

const columns = ['date', 'time', 'currency', 'impact', 'event', 'actual', 'forecast', 'previous']
function csvRows(text) {
  // Export fields are single-line. Quoted commas and doubled quotation marks are valid.
  const lines = text.split(/\r\n?|\n/).filter((line) => line.trim())
  if (lines.length > maxRows + 1) throw Error('Too many calendar entries.')
  const cell = /(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/y
  const parse = (line) => {
    const fields = []
    cell.lastIndex = 0
    while (fields.length <= columns.length) {
      const match = cell.exec(line)
      if (!match) throw Error('Invalid CSV quoting.')
      fields.push(match[2] ?? match[1].replace(/""/g, '"'))
      if (!match[3]) return fields
    }
    throw Error('Too many CSV fields.')
  }
  const header = parse(lines.shift() || '').map((v) => v.trim().toLowerCase())
  if (new Set(header).size !== header.length) throw Error('Duplicate CSV columns.')
  return lines.map((line, i) => {
    const fields = parse(line)
    if (fields.length !== header.length) throw Error(`Check CSV row ${i + 2}.`)
    return Object.fromEntries(header.map((k, j) => [k, fields[j]]))
  })
}

function readRow(row, index) {
  const invalid = (message) => {
    throw Error(`Entry ${index + 1} · ${message}`)
  }
  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    !columns.slice(0, 5).every((key) => Object.hasOwn(row, key)) ||
    Object.keys(row).some((key) => !columns.includes(key))
  ) {
    invalid('Use date, time, currency, impact, event and optional actual, forecast, previous.')
  }
  function field(key, max = 40) {
    const value = row[key] ?? ''
    if (typeof value !== 'string' && !Number.isFinite(value)) invalid('Invalid ' + key)
    const text = String(value).trim()
    if (text.length > max || /[\u0000-\u001f\u007f]/.test(text)) invalid('Invalid ' + key)
    return text
  }
  const day = field('date')
  if (
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    day < '0001-01-01' ||
    !Number.isFinite(dayStart(day)) ||
    date(dayStart(day)) !== day
  )
    invalid('Use a valid YYYY-MM-DD date.')
  if (field('currency').toUpperCase() !== 'USD') invalid('USD only.')
  const impact = field('impact').toLowerCase()
  if (!impacts.includes(impact)) invalid('Use high, medium, low or holiday.')
  const title = field('event', 160)
  if (!title || typeof row.event !== 'string') invalid('Missing event title.')
  let time = field('time').toLowerCase()
  if (['', 'tentative', 'tbd'].includes(time)) time = null
  else if (time === 'all day') time = 'All day'
  else if (!validTime.test(time) || impact === 'holiday')
    invalid('Use HH:mm ET or blank. Holidays are all day.')
  if (impact === 'holiday') time = 'All day'
  return [
    day,
    [time, impact, title, field('actual'), field('forecast'), field('previous'), 'local'],
  ]
}

function count(imports = {}) {
  return Object.values(imports).reduce((n, rows) => n + rows.length, 0)
}

// Parse and merge atomically. Each matching import replaces the full row,
// including intentionally blank fields. Never copy the provider cache into a session.
export function importNews(input, current = {}) {
  if (
    typeof input !== 'string' ||
    input.length > maxBytes ||
    new TextEncoder().encode(input).length > maxBytes
  )
    throw Error('Choose a CSV or JSON file up to 5 MB.')
  const text = input.trim()
  const rows = /^[\[{]/.test(text) ? JSON.parse(text) : csvRows(text)
  if (!Array.isArray(rows) || !rows.length || rows.length > maxRows)
    throw Error('Expected 1–25,000 calendar entries.')
  const days = new Map()
  rows.forEach((row, i) => {
    const [day, event] = readRow(row, i)
    if (!days.has(day)) days.set(day, [])
    days.get(day).push(event)
  })
  const result = { ...current }
  for (const [day, extra] of days) {
    result[day] = merged(current[day], extra)
    if (result[day].length > 250) throw Error('Over 250 events on ' + day)
  }
  if (count(result) > maxRows || new TextEncoder().encode(JSON.stringify(result)).length > maxBytes)
    throw Error('Session calendar exceeds 25,000 events or 5 MB.')
  return result
}

const displayDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const flag = (impact) => `<i class="news-flag news-${impact}" aria-hidden="true"></i>`

function releaseRow(event) {
  const { impact, title, time, hhmm, actual, forecast, previous, released, source } = event
  const tag = time === null ? 'div' : 'button'
  const seek = time === null ? '' : `data-jump="${time}" title="Jump to ${hhmm} ET"`
  const pending = released ? '—' : '···'
  const metric = (name, value, placeholder) =>
    `<span><small>${name}</small><b>${value ? escapeText(value) : placeholder}</b></span>`
  const values =
    impact === 'holiday'
      ? ''
      : `<span class="news-values">
    ${metric('Actual', actual, pending)}${metric('Forecast', forecast, '—')}${metric('Previous', previous, pending)}
  </span>`
  const note = ['local', 'alltra', 'screenshot'].includes(source)
    ? `<small class="news-origin">${sources[source]}</small>`
    : ''
  return `<${tag} class="news-release" ${seek}>
    <span class="news-when">${escapeText(hhmm)}
      <span aria-label="${labels[impact]} · USD" title="${labels[impact]}">${flag(impact)}USD</span>
    </span>
    <span class="news-info"><strong>${escapeText(title)}</strong>${values}${note}</span>
  </${tag}>`
}

export function mountNews(root, { s, symbol, now, show, save, jump }) {
  root.className = 'news-desk'
  root.innerHTML = `
    <div class="news-controls">
      <div class="news-nav">
        <button data-step="-1" aria-label="Previous day"></button>
        <label><span></span><input type="date" aria-label="News date, Eastern time" min="0001-01-01" max="9999-12-31"></label>
        <button data-step="1" aria-label="Next day"></button>
        <button class="news-today" title="Follow the replay calendar day">Replay day</button>
      </div>
      <div class="news-caption">USD news that moves <span></span><small title="New York time">ET</small></div>
      <div class="news-filters">
        ${impacts.map((key) => `<button data-impact="${key}">${flag(key)}${labels[key]}</button>`).join('')}
      </div>
    </div>
    <div class="news-list"></div>
    <div class="news-foot">
      <div class="news-source"></div>
      <details>
        <summary>Calendar sources &amp; import</summary>
        <p>Data: London Strategic Edge. Connect your personal key in Settings → Updates and check market data to save US releases for offline replay. Impact levels are Toptick estimates. Forecast uses consensus when available, otherwise the provider forecast.</p>
        <p>Times are New York local. Actual and revised previous values appear at release, or the next day for untimed events. Forecasts appear on the release date. Availability varies by release.</p>
        <p>Import a USD calendar you have permission to use. CSV header or JSON array of objects</p>
        <code>date,time,currency,impact,event,actual,forecast,previous</code>
        <p>Use YYYY-MM-DD, HH:mm ET or blank, USD, and high, medium, low or holiday. Matching date, time and event replace the whole row in this session.</p>
        <input hidden type="file" accept=".csv,.json,text/csv,application/json" aria-label="Calendar file">
        <button data-news="file">Choose CSV or JSON</button>
        <textarea aria-label="Calendar text" placeholder="Or paste CSV or JSON here" spellcheck="false"></textarea>
        <div class="news-actions">
          <button data-news="paste">Import text</button>
          <button data-news="clear">Clear imports</button>
          <button data-news="undo">Undo</button>
        </div>
        <p role="status"></p>
      </details>
    </div>`
  const find = (selector) => root.querySelector(selector)
  const list = find('.news-list')
  const calendar = find('[type=date]')
  const file = find('[type=file]')
  const paste = find('textarea')
  const today = find('.news-today')
  const filters = [...root.querySelectorAll('[data-impact]')]
  find('.news-caption span').textContent = symbol
  let pinned = null
  let lastDay, lastMinute, lastCount, lastRelative, lastImports, lastImpacts
  let prior
  let closed = false
  let loading = false

  function update(force = false) {
    if (closed) return
    const through = now() + s.base - 1
    const minute = Math.floor(through / 60)
    if (s.newsImports !== lastImports || s.newsImpacts !== lastImpacts) force = true
    if (!force && minute === lastMinute) return
    lastImports = s.newsImports
    lastImpacts = s.newsImpacts
    lastMinute = minute
    const currentDay = date(through)
    const day = pinned ?? currentDay
    const relative = day.localeCompare(currentDay)
    const releases = visibleNews(s, day, through)
    const past = releases.filter((event) => event.time !== null && event.released).length
    // The marker moves only across releases. Do not lose focus or disturb
    // the import controls while replay advances through the remaining minutes.
    if (force || day !== lastDay || past !== lastCount || relative !== lastRelative) {
      lastDay = day
      lastCount = past
      lastRelative = relative
      calendar.value = day
      find('.news-nav label span').textContent = displayDay
        .format(dayStart(day) * 1000)
        .replaceAll(',', '')
      today.setAttribute('aria-pressed', String(pinned === null))
      for (const button of filters)
        button.setAttribute('aria-pressed', String(enabled(s).includes(button.dataset.impact)))
      const rows = releases.map(releaseRow)
      if (!rows.length) {
        const message = rowsOn(s, day).length
          ? 'No entries match the selected impacts.'
          : Object.keys(weekly).length
            ? 'No saved USD events for this date.'
            : 'Connect in Settings → Updates to download US events, or import a calendar below.'
        rows.push(`<p class="news-empty">${message}</p>`)
      }
      if (!relative) {
        const next = releases.findIndex((e) => e.time !== null && !e.released)
        rows.splice(
          next === -1 ? rows.length : next,
          0,
          '<div class="news-marker"><span></span></div>',
        )
      }
      list.innerHTML = rows.join('')
      const archiveLabel = [...new Set(releases.map((e) => sources[e.source]))].filter(
        (source) => source && source !== sources.local,
      )
      find('.news-source').textContent = archiveLabel.join(' · ')
    }
    const marker = find('.news-marker span')
    if (marker) marker.textContent = 'Replay · ' + clock(through).slice(0, 5)
  }

  function importStatus(message) {
    const n = count(s.newsImports)
    find('[role=status]').textContent =
      message || (n ? `${n.toLocaleString('en-US')} local entries in this session` : '')
    find('[data-news=clear]').hidden = !n
    find('[data-news=undo]').hidden = prior === undefined
    for (const button of root.querySelectorAll('[data-news]')) button.disabled = loading
  }

  function apply(next, undo = false) {
    prior = undo ? undefined : (s.newsImports ?? {})
    s.newsImports = next
    importStatus()
    update(true)
    save()
    show(
      undo ? 'Calendar change undone' : count(next) ? 'Calendar imported' : 'Local imports cleared',
    )
  }

  async function read(selected) {
    if (loading) return
    loading = true
    importStatus('Reading calendar…')
    let next
    try {
      if (selected?.size > maxBytes) throw Error('Choose a file up to 5 MB.')
      const input = selected ? await selected.text() : paste.value
      if (closed) return
      next = importNews(input, s.newsImports)
    } catch (error) {
      if (!closed) {
        const message = error instanceof SyntaxError ? 'Invalid calendar JSON.' : error.message
        loading = false
        importStatus(message)
        show(message)
      }
      return
    }
    loading = false
    if (!selected) paste.value = ''
    apply(next)
  }

  async function onClick(event) {
    const button = event.target.closest('button')
    if (!button) return
    const { step, impact, news } = button.dataset
    if (step) {
      const day = date(dayStart(lastDay) + Number(step) * DAY)
      if (day >= '0001-01-01' && day <= '9999-12-31') pinned = day
    } else if (button === today) pinned = null
    else if (impact) {
      s.newsImpacts = impacts.filter((key) => enabled(s).includes(key) !== (key === impact))
      save()
    } else if (button.hasAttribute('data-jump')) {
      try {
        await jump(Number(button.dataset.jump))
      } catch (error) {
        if (!closed) show(error.message)
      }
      return
    } else if (news === 'file') file.click()
    else if (news === 'paste') read()
    else if (news === 'clear') apply({})
    else if (news === 'undo' && prior) apply(prior, true)
    if (!news) update(true)
  }
  function onKey(event) {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
  }
  file.onchange = () => {
    const selected = file.files?.[0]
    file.value = ''
    if (selected) read(selected)
  }
  calendar.onchange = () => {
    pinned = calendar.validity.valid && calendar.value ? calendar.value : null
    update(true)
  }
  root.addEventListener('click', onClick)
  root.addEventListener('keydown', onKey)
  update.destroy = () => {
    closed = true
    root.removeEventListener('click', onClick)
    root.removeEventListener('keydown', onKey)
    file.onchange = calendar.onchange = null
  }
  importStatus()
  update()
  return update
}
