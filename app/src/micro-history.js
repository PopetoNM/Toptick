// Download only personal LSE exports. The app database stores a small pending
// request, never credentials, CSV, or a copy of the native price archive.
export const firstDay = 18021,
  lastDay = 20808
export const weekOf = (d) => d - ((d - firstDay) % 7)
const validDay = (d) => Number.isSafeInteger(d) && d >= firstDay && d <= lastDay
const markets = ['MNQ', 'MES']
const iso = (d) => new Date(d * 86400000).toISOString().slice(0, 10)
const title = (d) =>
  new Date(d * 86400000).toLocaleDateString('en-GB', { timeZone: 'UTC', dateStyle: 'medium' })
const validWeek = (w) => validDay(w) && weekOf(w) === w
const entryID = (s) => s + '-lse-1'
function validate({ symbol, week, days }) {
  if (
    !markets.includes(symbol) ||
    !validWeek(week) ||
    !Array.isArray(days) ||
    !days.length ||
    days.length > 7
  )
    throw Error('Invalid LSE block')
  let previous = week - 1
  for (const row of days) {
    const [day, first, last, count, minutes] = row
    if (
      row.length !== 5 ||
      !row.every(Number.isSafeInteger) ||
      !validDay(day) ||
      weekOf(day) !== week ||
      day <= previous ||
      first < day * 86400 ||
      last >= (day + 1) * 86400 ||
      count < 1 ||
      count > last - first + 1 ||
      minutes < 1 ||
      minutes > Math.min(count, 1440) ||
      (day === lastDay && last >= day * 86400 + 43200)
    )
      throw Error('Invalid LSE coverage')
    previous = day
  }
}
export function addMicroPages(index, pages) {
  const changed = {}
  for (const page of pages) {
    validate(page)
    const { symbol, week, days } = page
    const id = entryID(symbol)
    if (!changed[id]) {
      const current = index[id]
      changed[id] = {
        weeks: new Set(current?.weeks),
        days: { ...current?.days },
        rows: current?.rows ?? 0,
        first: current?.first ?? Infinity,
        cursor: current?.cursor ?? 0,
      }
    }
    const next = changed[id]
    if (next.weeks.has(week)) continue
    for (const [d, first, last, n, m] of days) {
      next.days[d] = [first, last, n, m]
      next.first = Math.min(next.first, first)
      next.cursor = Math.max(next.cursor, last)
      next.rows += n
    }
    next.weeks.add(week)
  }
  Object.assign(index, changed)
}
export function microJobs(day, all) {
  if (!validDay(day)) throw Error('Choose a date in the replay range.')
  const start = weekOf(day),
    weeks = [start]
  if (all) {
    for (let w = start + 7; w <= lastDay; w += 7) weeks.push(w)
    for (let w = start - 7; w >= firstDay; w -= 7) weeks.push(w)
  }
  return weeks.flatMap((week) => markets.map((symbol) => ({ symbol, week })))
}

const issues = {
  capacity: 'Keep at least 1.6 GB of disk space free, then resume.',
  key: 'LSE did not recognize this key. For a new key, wait a moment and resume, or choose Change key.',
  locked: 'Could not unlock the saved key. Unlock your account or choose Change key.',
  access: 'London Strategic Edge denied access to this date or market. Check your plan.',
  invalid: 'The export could not be verified or saved. The previous weeks are unchanged.',
  unavailable: 'No export received. The provider may be offline or missing this week.',
}
export function microHistory({
  bridge,
  index,
  ticks,
  notify,
  otherDownload = () => false,
  persist,
  clock = () => Date.now() / 1000,
  delay = setTimeout,
  cancel = clearTimeout,
}) {
  let plan,
    jobs = [],
    busy = false,
    timer,
    notice = '',
    supported = false,
    current
  const listeners = new Set()
  const missing = new Set()
  const key = ({ symbol, week }) => symbol + '-' + week
  const next = () => jobs.find((j) => !has(j) && !missing.has(key(j)))
  const changed = () => {
    for (const cb of listeners) cb()
  }
  const read = async (q) => JSON.parse(await bridge.postMessage(q))
  const has = ({ symbol, week }) => index[entryID(symbol)]?.weeks.has(week)
  const schedule = (seconds) => {
    cancel(timer)
    timer = delay(run, Math.max(0, Math.ceil(seconds * 1000)))
  }
  function update(p) {
    plan = p
    persist(p)
    changed()
  }
  function start(day, all = false, restore) {
    if (busy) return
    jobs = microJobs(day, all)
    missing.clear()
    if (Array.isArray(restore?.missing)) {
      const previous = new Set(restore.missing)
      for (const j of jobs) if (!has(j) && previous.has(key(j))) missing.add(key(j))
    }
    notice = ''
    const p = { day, all, paused: !!restore?.paused, retry: restore?.retry || 0 }
    if (missing.size) p.missing = [...missing]
    if (restore) plan = p
    else {
      p.retry = plan?.retry > clock() ? plan.retry : 0
      update(p)
    }
    if (!p.paused) schedule(0)
    changed()
  }
  function pause(paused) {
    if (!plan) return
    cancel(timer)
    if (!paused && !next()) missing.clear()
    update({ ...plan, paused, missing: [...missing] })
    if (!paused) {
      notice = ''
      schedule(0)
    }
  }
  function finish() {
    if (missing.size) {
      notice =
        'LSE returned no data for ' +
        missing.size +
        (missing.size === 1 ? ' download.' : ' downloads.') +
        ' Resume to retry.'
      pause(true)
    } else {
      notice = 'Download complete. Replay any saved trading day offline.'
      update(null)
    }
  }
  async function run() {
    if (!plan || plan.paused || busy) return
    const job = next()
    if (!job) return finish()
    const state = ticks.state()
    if (!state.connected) {
      notice = 'Connect your key to resume.'
      pause(true)
      return
    }
    if (state.busy || otherDownload()) {
      schedule(4)
      return
    }
    const retry = Math.max(plan.retry, state.limitedUntil || 0) - clock()
    if (retry > 0) {
      schedule(retry)
      changed()
      return
    }
    busy = true
    current = job
    changed()
    try {
      const data = await read({ action: 'microFetch', ...job })
      if (data?.issue === 'limited') {
        const wait = Math.min(604800, Math.max(60, Number(data.seconds) || 60))
        update({ ...plan, retry: Math.ceil(clock() + wait) })
      } else if (data?.issue === 'missing') {
        missing.add(key(job))
        if (next()) update({ ...plan, missing: [...missing] })
        else finish()
      } else if (!data?.page || data.page.symbol !== job.symbol || data.page.week !== job.week) {
        notice = issues[data?.issue] || issues.invalid
        pause(true)
      } else {
        addMicroPages(index, [data.page])
        notify(job.symbol)
        if (!next()) finish()
      }
    } catch {
      notice = issues.invalid
      pause(true)
    } finally {
      busy = false
      current = null
      changed()
      if (plan && !plan.paused) schedule(Math.max(1.2, plan.retry - clock()))
    }
  }
  return {
    async init(saved) {
      try {
        const pages = await read({ action: 'microList' })
        if (!Array.isArray(pages)) return
        addMicroPages(index, pages)
        supported = true
        if (
          validDay(saved?.day) &&
          typeof saved.all === 'boolean' &&
          typeof saved.paused === 'boolean' &&
          Number.isSafeInteger(saved.retry)
        )
          start(saved.day, saved.all, saved)
      } catch {
        notice = 'Could not read the LSE candle library.'
      }
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    start,
    pause,
    state() {
      const retry = Math.max(plan?.retry || 0, ticks.state().limitedUntil || 0)
      const pending = next()
      return {
        plan,
        busy,
        current: current || pending,
        notice,
        supported,
        total: jobs.length,
        done: jobs.filter(has).length,
        missing: missing.size,
        retry: retry > clock() ? retry : 0,
      }
    },
    coverage(day) {
      const ids = markets.map((symbol) => index[entryID(symbol)])
      const ready = ids.map((data) => !!data?.weeks.has(weekOf(day)))
      const options = []
      const [a, b] = ids.map((data) => data?.days[day])
      if (a && b && Math.max(a[0], b[0]) <= Math.min(a[1], b[1])) options.push('pair-lse-1')
      if (a) options.push('MNQ-lse-1')
      if (b) options.push('MES-lse-1')
      return {
        options,
        missing: markets.filter((symbol) => missing.has(key({ symbol, week: weekOf(day) }))),
        complete: ready.every(Boolean),
        count: ids.map((data) => Object.keys(data?.days || {}).length),
      }
    },
  }
}

export function showMicroHistory(service, updates, day, use, visible = () => true, demo) {
  const dialog = document.createElement('dialog')
  dialog.className = 'micro-history'
  dialog.setAttribute('aria-labelledby', 'micro-title')
  dialog.innerHTML = `<header><div><h2 id="micro-title">MNQ + MES history</h2>
  <span>One-second candles · Data: London Strategic Edge</span></div>
  <button type="button" aria-label="Close history" data-close>×</button></header>
  <section class="micro-connect"><strong>Connect a free Global Markets account</strong>
    <p>Enter your own key once. It stays in Mac Keychain. Prices and contract volume download directly to this device for personal replay.</p>
    <div><button data-signup>Get free key ↗</button><button data-connect>Enter key</button></div>
    <span role="status"></span>
  </section>
  ${demo ? '<section><button type="button" data-demo>Practice offline</button> <small>5 days of generated prices · No account</small></section>' : ''}
  <section class="micro-choose">
    <label>Replay date · New York<input type="date" min="${iso(firstDay)}" max="${iso(lastDay)}" required></label>
    <div><strong></strong><span></span></div>
  </section>
  <section class="micro-save">
    <label><input type="checkbox"> Save all weeks from May 2019 to December 2026</label>
    <p>Your selected week downloads first. Getting all available weeks can take several weeks on the free plan. Toptick resumes when open.</p>
    <progress aria-label="Downloaded market weeks" hidden></progress>
    <output role="status"></output><small></small>
  </section>
  <footer><button data-pause></button><button data-fetch>Download week</button><button data-use>Use for replay</button></footer>`
  document.body.append(dialog)
  const q = (s) => dialog.querySelector(s)
  const date = q('input[type=date]'),
    all = q('input[type=checkbox]')
  const initial = service.state().plan
  date.value = iso(initial?.day ?? (validDay(day) ? day : lastDay))
  all.checked = !!initial?.all
  const picked = () => date.valueAsNumber / 86400000
  const ticks = updates.ticks
  let wake
  function redraw() {
    const { plan, busy, current, notice, total, done, retry, missing } = service.state()
    clearTimeout(wake)
    if (retry)
      wake = setTimeout(
        redraw,
        Math.max(1000, Math.min(604800000, retry * 1000 - Date.now() + 100)),
      )
    const { connected, busy: connecting, status } = ticks.state()
    const d = picked(),
      valid = validDay(d)
    const { options, complete, count, missing: gaps } = service.coverage(d)
    const id = options.find(visible)
    const same = plan && plan.day === d && all.checked === plan.all
    q('.micro-connect strong').textContent = connected
      ? 'Personal key saved'
      : 'Connect a free Global Markets account'
    q('.micro-connect p').hidden = q('[data-signup]').hidden = connected
    q('[data-connect]').textContent = connected ? 'Change key' : 'Enter key'
    q('[data-signup]').disabled = q('[data-connect]').disabled = connecting || busy
    q('.micro-connect span').textContent = connecting ? 'Connecting…' : status || ''
    q('.micro-choose strong').textContent = valid
      ? complete
        ? options.length
          ? 'Saved on this device'
          : 'No bars on this date'
        : 'Week of ' + title(weekOf(d))
      : 'Choose 5 May 2019 – 21 Dec 2026'
    q('.micro-choose div span').textContent = !valid
      ? ''
      : complete
        ? options.length === 3
          ? 'Both markets available'
          : options.length
            ? options[0].split('-')[0] + ' only'
            : 'Choose another date'
        : gaps.length
          ? 'No data from LSE for ' + gaps.join(' or ')
          : 'MNQ and MES · New York time'
    const progress = q('progress')
    progress.hidden = !plan
    progress.max = total || 1
    progress.value = done
    const label = current ? current.symbol + ' · ' + title(current.week) : ''
    q('output').textContent =
      notice ||
      (plan?.paused
        ? 'Paused · ' + label
        : retry
          ? 'Provider limit · retries ' + new Date(retry * 1000).toLocaleString()
          : plan
            ? 'Downloading ' + label
            : 'Saved weeks work offline. Prices may differ from the exchange.')
    q('.micro-save small').textContent =
      (plan ? done + ' of ' + total + ' saved · ' : '') +
      (missing ? missing + ' unavailable · ' : '') +
      'LSE · Days saved   MNQ ' +
      count[0] +
      '   /   MES ' +
      count[1]
    q('[data-pause]').hidden = !plan
    q('[data-pause]').textContent = plan?.paused ? 'Resume' : 'Pause'
    q('[data-pause]').disabled = !!plan?.paused && (!connected || connecting)
    q('[data-fetch]').hidden = !connected || !!same || (!all.checked && complete)
    q('[data-fetch]').disabled = !valid || busy || connecting || !!retry
    q('[data-fetch]').textContent = all.checked
      ? 'Download all'
      : plan
        ? 'Switch to this week'
        : 'Download week'
    q('[data-use]').hidden = !use || !id
    q('[data-use]').textContent =
      'Use ' + (id?.startsWith('pair') ? 'MNQ + MES' : id?.split('-')[0]) + ' · 1s'
    q('[data-use]').onclick = () => {
      dialog.close()
      use(id, d)
    }
  }
  const stop = service.subscribe(redraw),
    unsub = updates.subscribe(redraw)
  dialog.onclose = () => {
    clearTimeout(wake)
    stop()
    unsub()
    dialog.remove()
  }
  q('[data-close]').onclick = () => dialog.close()
  q('[data-signup]').onclick = () => ticks.check('signup')
  if (demo)
    q('[data-demo]').onclick = () => {
      dialog.close()
      demo()
    }
  q('[data-connect]').onclick = async () => {
    const saved = await ticks.check('microConnect')
    if (!saved) return
    if (
      service.state().plan?.paused &&
      [issues.locked, issues.key].includes(service.state().notice)
    )
      service.pause(false)
    else if (updates.state().enabled) await updates.check('connected')
  }
  date.oninput = all.onchange = redraw
  q('[data-fetch]').onclick = () => service.start(picked(), all.checked)
  q('[data-pause]').onclick = () => service.pause(!service.state().plan.paused)
  redraw()
  dialog.showModal()
}
