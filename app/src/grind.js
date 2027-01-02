import { createGrindClock } from './grind-clock.js'
import { escapeHtml as esc } from './markup.js'

const two = (n) => String(n).padStart(2, '0')
const minute = 60_000
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' })
const dateLabel = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'short', day: 'numeric' })

function elapsed(ms) {
  const s = Math.floor(ms / 1000)
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
  )
}

function duration(ms) {
  const m = Math.floor(ms / minute)
  if (m >= 60) return Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '')
  if (m) return m + 'm' + (ms % minute >= 1000 ? ' ' + Math.floor((ms % minute) / 1000) + 's' : '')
  return ms && ms < 1000 ? 'Under 1s' : Math.floor(ms / 1000) + 's'
}

const icon = (
  path,
) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
const adjust = icon(
  'M3 7h3m6 0h9M3 17h9m6 0h3M6 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0m6 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
)
const bell = icon('M5 10a7 7 0 0 1 14 0c0 3 2 5 2 7H3c0-2 2-4 2-7m5 10q2 3 4 0')
const check = icon('M4 13l5 5L20 6')
const close = icon('M6 6l12 12M6 18 18 6')

function summaryMarkup({ settings, days, todayMs, weekMs, totalMs, failed }) {
  const goal = settings.goalMinutes * minute
  const progress = Math.min(100, (100 * todayMs) / goal)
  const peak = Math.max(...days.map((d) => d.ms), goal)
  const bars = days
    .map(({ date, ms }, i) => {
      const title = dateLabel.format(date) + ' · ' + duration(ms)
      return `<span title="${title}" role="img" aria-label="${title}" ${i === 6 ? 'aria-current="date"' : ''}>
      <i><b style="height:${(100 * ms) / peak}%" ${ms ? 'class="grind-fill"' : ''}></b></i>${weekday.format(date)}
    </span>`
    })
    .join('')
  return `<div class="grind-summary">
    <div class="grind-today">
      <div class="grind-dial" style="--progress:${progress}%" aria-hidden="true">
        <strong>${progress === 100 ? check : Math.floor(progress) + '%'}</strong>
      </div>
      <div><small>Backtesting today</small>
        <strong>${duration(todayMs)}</strong>
        <span>${failed ? 'Save failed' : !settings.enabled ? 'Tracking off' : progress === 100 ? 'Goal reached' : 'Goal · ' + duration(goal)}</span>
      </div>
    </div>
    <div class="grind-history"><div><small>Last 7 days</small><strong>${duration(weekMs)}</strong></div>
      <div class="grind-bars" role="group" aria-label="Daily backtesting time">${bars}</div>
    </div>
    <div class="grind-lifetime"><small>All time</small><strong>${duration(totalMs)}</strong></div>
  </div>`
}

function switchField(name, label, on) {
  return `<input type="checkbox" role="switch" aria-label="${label}" name="${name}" ${on ? 'checked' : ''}>`
}
function numberField(name, label, n) {
  return `<span class="grind-minutes"><input type="number" aria-label="${label}" min="1" max="1440"
    step="1" required name="${name}" value="${n}"><span>min</span></span>`
}

function dialogMarkup(clock, db) {
  const { enabled, goalMinutes, reminder, reminderMinutes, alarm } = clock.settings
  const rows = db.items
    .map(({ id, name }) => ({ id, name, ms: clock.sessionMs(id) }))
    .sort((a, b) => Number(b.id === db.last) - Number(a.id === db.last) || b.ms - a.ms)
    .map(
      ({ id, name, ms }) => `<li><span title="${esc(name)}">${esc(name)}</span>
      ${id === db.last ? '<small>Current</small>' : ''}<b>${duration(ms)}</b></li>`,
    )
    .join('')
  return `<form>
    <div class="grind-heading"><h2 id="grindTitle">Grind meter</h2>
      <button type="button" aria-label="Close" data-cancel autofocus>${close}</button></div>
    <div class="grind-scroll">
      ${summaryMarkup(clock.summary())}
      <label class="grind-option"><span>Daily goal<small>Resets at local midnight.</small></span>
        ${numberField('goalMinutes', 'Daily goal in minutes', goalMinutes)}</label>
      <div class="grind-option">
        <label for="grindReminder">Break reminder<small>One in-app reminder after this much time today.</small></label>
        ${numberField('reminderMinutes', 'Remind after minutes', reminderMinutes)}
        <input id="grindReminder" type="checkbox" role="switch" name="reminder" ${reminder ? 'checked' : ''}>
      </div>
      <label class="grind-option"><span>Goal alarm<small>Show a message and play a short chime when you reach your goal.</small></span>
        ${switchField('alarm', 'Goal alarm', alarm)}</label>
      <label class="grind-option"><span>Track backtesting time<small>Counts focused chart time, even with replay paused. Stops after 2 minutes idle.</small></span>
        ${switchField('enabled', 'Track backtesting time', enabled)}</label>
      ${rows ? `<details open><summary>Time by session</summary><ul>${rows}</ul></details>` : ''}
    </div>
    <div class="grind-actions"><span role="status">Saved on this device</span>
      <button type="button" data-cancel>Cancel</button><button type="submit">Save changes</button>
    </div>
  </form>`
}

// Web Audio is unlocked only by a user gesture with the alarm enabled. A blocked
// or unavailable audio device never suppresses the in-app notice.
function goalSound() {
  let audio
  function prepare() {
    try {
      audio ??= new AudioContext()
      if (audio.state === 'suspended') audio.resume().catch(() => {})
    } catch {}
  }
  function ring() {
    if (audio?.state !== 'running') return
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    const t = audio.currentTime
    tone.frequency.value = 880
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.06, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8)
    tone.connect(gain).connect(audio.destination)
    tone.start(t)
    tone.stop(t + 0.8)
  }
  return {
    prepare,
    ring,
    close() {
      audio?.close().catch(() => {})
      audio = null
    },
  }
}

export function mountGrind({ db, save, session, pause, now = Date.now }) {
  const sound = goalSound()
  let other, dialog, notice, noticeTimer, panelDate
  const clock = createGrindClock({ db, save, now, notify })

  function notify({ type, minutes }) {
    const doc = other?.doc.hasFocus() ? other.doc : document
    notice?.remove()
    notice = doc.createElement('div')
    notice.className = 'grind-notice'
    notice.setAttribute('role', 'status')
    notice.innerHTML =
      (type === 'alarm' ? check + 'Daily goal reached' : bell + 'Time for a break') +
      ' · ' +
      duration(minutes * minute) +
      ' today'
    doc.body.append(notice)
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => notice.remove(), 8000)
    if (type === 'alarm') sound.ring()
  }

  function panel() {
    const snapshot = clock.summary()
    panelDate = snapshot.days[6].day
    const active =
      snapshot.settings.enabled && (snapshot.settings.alarm || snapshot.settings.reminder)
    return `<section class="grind-panel" aria-label="Grind meter">
      ${summaryMarkup(snapshot)}
      <button type="button" data-grind-open aria-label="Goal &amp; alerts"
        title="Goal &amp; alerts" aria-haspopup="dialog">
        ${active ? bell : adjust}<span>Goal &amp; alerts</span>
      </button>
    </section>`
  }

  function refreshPanel() {
    const area = document.querySelector('#dashboard .grind-panel')
    if (!area?.isConnected) return
    const button = area.querySelector('button')
    const focused = document.activeElement === button
    area.outerHTML = panel()
    if (focused) document.querySelector('[data-grind-open]')?.focus({ preventScroll: true })
  }

  function open(trigger) {
    if (dialog) return
    if (session()) pause?.()
    const doc = trigger.ownerDocument
    dialog = doc.createElement('dialog')
    dialog.id = 'grindDialog'
    dialog.setAttribute('aria-labelledby', 'grindTitle')
    doc.body.append(dialog)
    sync()
    dialog.innerHTML = dialogMarkup(clock, db)
    const form = dialog.querySelector('form')
    const { enabled, goalMinutes, reminder, reminderMinutes, alarm } = form.elements
    function update() {
      reminderMinutes.disabled = !reminder.checked
    }
    reminder.onchange = update
    update()
    dialog.onkeydown = (event) => event.stopPropagation()
    for (const button of form.querySelectorAll('[data-cancel]'))
      button.onclick = () => dialog.close()
    form.onsubmit = (event) => {
      event.preventDefault()
      const saved = clock.configure({
        enabled: enabled.checked,
        goalMinutes: goalMinutes.valueAsNumber,
        reminder: reminder.checked,
        reminderMinutes: reminderMinutes.valueAsNumber,
        alarm: alarm.checked,
      })
      if (!saved) {
        form.querySelector('[role=status]').textContent = 'Save failed · Try again'
        return
      }
      if (enabled.checked && alarm.checked) sound.prepare()
      else sound.close()
      dialog.close()
    }
    dialog.onclose = () => {
      dialog.remove()
      dialog = null
      trigger.focus({ preventScroll: true })
      sync()
      refreshPanel()
    }
    dialog.showModal()
  }

  function bind(doc) {
    const abort = new AbortController()
    const { signal } = abort
    const win = doc.defaultView
    const chip = doc.getElementById?.('grindTimer')
    if (chip) {
      chip.innerHTML = '<i aria-hidden="true"></i><span></span>'
      chip.setAttribute('aria-haspopup', 'dialog')
      chip.toggleAttribute('data-grind-peer', doc !== document)
      chip.title = ''
    }
    const onInput = (event) => {
      if (!event.isTrusted) return
      clock.activity()
      if (event.type === 'pointerdown' || event.type === 'keydown') {
        if (clock.settings.enabled && clock.settings.alarm) sound.prepare()
      }
    }
    for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel'])
      doc.addEventListener(name, onInput, { passive: true, capture: true, signal })
    doc.addEventListener(
      'click',
      (event) => {
        const trigger = event.target.closest?.('#grindTimer,[data-grind-open]')
        if (trigger) open(trigger)
      },
      { signal },
    )
    doc.addEventListener('visibilitychange', sync, { signal })
    for (const name of ['focus', 'blur', 'pagehide', 'pageshow'])
      win.addEventListener(name, sync, { signal })
    return { doc, chip, dispose: () => abort.abort() }
  }

  function draw(chip, id, today, status) {
    if (!chip) return
    const stamp = elapsed(today)
    const title =
      'Grind meter · ' +
      (clock.failed ? 'Save failed' : status) +
      ' · Today ' +
      stamp +
      ' / ' +
      clock.settings.goalMinutes +
      ' min' +
      ' · This session ' +
      elapsed(clock.sessionMs(id))
    if (chip.title === title) return
    chip.hidden = false
    chip.title = title
    chip.setAttribute('aria-label', title)
    chip.dataset.state = status
    chip.style.setProperty(
      '--progress',
      Math.min(100, (100 * today) / (clock.settings.goalMinutes * minute)) + '%',
    )
    chip.lastElementChild.textContent = status === 'Off' ? 'Off' : stamp
  }

  const main = bind(document)
  function available(doc, event) {
    if (!doc || doc.hidden) return false
    if (event?.currentTarget === doc.defaultView && event.type === 'blur') return false
    return doc.hasFocus?.()
  }
  function sync(event) {
    const id = session()
    const focused = available(document, event) || available(other?.doc, event)
    clock.tick({
      id,
      focused: !!focused,
      paused:
        !!dialog || event?.type === 'pagehide' || !!document.querySelector('dialog[open]')?.open,
    })
    if (id) {
      const today = clock.todayMs()
      const status = clock.status()
      draw(main.chip, id, today, status)
      draw(other?.chip, id, today, status)
    } else if (panelDate && panelDate !== clock.todayKey()) {
      panelDate = null
      refreshPanel()
    }
    if (event?.type === 'pagehide') clock.flush()
  }
  function attach(doc) {
    if (dialog && dialog.ownerDocument === other?.doc) {
      dialog.onclose = null
      dialog.remove()
      dialog = null
    }
    other?.dispose()
    other = doc ? bind(doc) : null
    sync()
  }
  function dispose() {
    window.clearInterval(timer)
    main.dispose()
    other?.dispose()
    dialog?.remove()
    notice?.remove()
    clearTimeout(noticeTimer)
    sound.close()
    clock.tick()
    clock.flush()
  }
  const timer = window.setInterval?.(sync, 1000)
  sync()
  return { sync, attach, panel, dispose, sessionLabel: (id) => duration(clock.sessionMs(id)) }
}
