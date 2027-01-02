// One clock for the active replay, regardless of chart count, timeframe or playback speed.
// Only elapsed durations are stored. Never reconstruct time from the previous launch.
const minute = 60_000
const idle = 2 * minute
const maxGap = 10_000
const checkpoint = 30_000

const two = (n) => String(n).padStart(2, '0')
const dayKey = (d) => [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
const duration = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0)
const minutes = (n, fallback) => (Number.isInteger(n) && n >= 1 && n <= 1440 ? n : fallback)

function settings(value) {
  return {
    enabled: value?.enabled !== false,
    goalMinutes: minutes(value?.goalMinutes, 60),
    reminder: value?.reminder === true,
    reminderMinutes: minutes(value?.reminderMinutes, 30),
    alarm: value?.alarm === true,
  }
}

function restore(raw) {
  const days = Object.create(null)
  const sessions = Object.create(null)
  let totalMs = 0
  for (const [key, row] of Object.entries(raw?.days ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !duration(row?.ms)) continue
    days[key] = { ms: row.ms, reminder: row.reminder === true, alarm: row.alarm === true }
    totalMs += row.ms
  }
  for (const [id, ms] of Object.entries(raw?.sessions ?? {})) if (duration(ms)) sessions[id] = ms
  return { settings: settings(raw?.settings), days, sessions, totalMs }
}

export function createGrindClock({ db, save, now = Date.now, notify = () => {} }) {
  const data = restore(db.grind)
  let last = now()
  let session = null
  let idleAt = 0
  let unsaved = 0
  let dirty = false
  let failed = false

  // Keep the new metadata in ordinary app snapshots too, without rewriting sessions,
  // drawing history or dashboard preferences on a tick. No save on startup.
  function changed() {
    db.grind = data
    dirty = true
  }
  function flush() {
    if (!dirty) return !failed
    try {
      failed = save() === false
    } catch {
      failed = true
    }
    dirty = failed
    unsaved = 0
    return !failed
  }

  function credit(key, ms) {
    if (ms <= 0) return
    const row = (data.days[key] ??= { ms: 0 })
    const before = row.ms
    row.ms += ms
    data.totalMs += ms
    data.sessions[session] = (data.sessions[session] ?? 0) + ms
    unsaved += ms
    changed()

    // A settings change, reopening a session or moving the goal cannot re-arm a
    // notification already sent today. A coincident reminder and alarm share one cue.
    const { reminder, reminderMinutes, alarm, goalMinutes } = data.settings
    const crossed = (n) => before < n * minute && row.ms >= n * minute
    const remind = reminder && !row.reminder && crossed(reminderMinutes)
    const ring = alarm && !row.alarm && crossed(goalMinutes)
    if (remind) row.reminder = true
    if (ring) row.alarm = true
    if (ring) return { type: 'alarm', minutes: goalMinutes }
    if (remind) return { type: 'reminder', minutes: reminderMinutes }
  }

  function tick({ id, visible = true, focused = true, paused = false, input = false } = {}) {
    const at = now()
    const next = data.settings.enabled && visible && focused && !paused && id ? id : null
    const gap = at - last
    const interrupted = gap < 0 || gap > maxGap
    const running = session && last < idleAt
    let alert
    if (running && !interrupted && gap > 0) {
      const end = Math.min(at, idleAt)
      const date = new Date(end)
      const key = dayKey(date)
      // Use a local calendar boundary, including 23/25-hour DST days.
      const midnight = date.setHours(0, 0, 0, 0)
      if (last < midnight) alert = credit(dayKey(new Date(last)), midnight - last)
      alert = credit(key, end - Math.max(midnight, last)) ?? alert
    }
    if (!next || interrupted) idleAt = 0
    if (next && (next !== session || input)) idleAt = at + idle
    const stopped = running && (next !== session || at >= idleAt)
    last = at
    session = next
    if (stopped || unsaved >= checkpoint || alert) flush()
    if (alert) notify(alert)
  }

  // Pointer motion can arrive hundreds of times a second. Avoid a DOM read,
  // date allocation or database write here, even on a dense replay.
  function activity() {
    if (!session) return
    const at = now()
    if (at < last || at - last > maxGap || at >= idleAt) tick({ id: session, input: true })
    else idleAt = at + idle
  }

  function configure(patch) {
    tick({ id: session })
    const previous = data.settings
    data.settings = settings({ ...data.settings, ...patch })
    changed()
    // Keep an unsuccessful edit in the form only. Cancel must not silently
    // enable an alarm or turn off tracking when the store is unavailable.
    if (!flush()) {
      data.settings = previous
      return false
    }
    if (!data.settings.enabled) session = null
    return true
  }

  function status() {
    if (!data.settings.enabled) return 'Off'
    if (!session) return 'Paused'
    return last < idleAt ? 'Tracking' : 'Idle'
  }
  const todayKey = () => dayKey(new Date(now()))
  function summary() {
    const date = new Date(now())
    date.setHours(12, 0, 0, 0)
    const days = []
    for (let i = 0; i < 7; i++) {
      const day = dayKey(date)
      days.unshift({ day, date: new Date(date), ms: data.days[day]?.ms ?? 0 })
      date.setDate(date.getDate() - 1)
    }
    return {
      days,
      todayMs: days[6].ms,
      weekMs: days.reduce((sum, d) => sum + d.ms, 0),
      totalMs: data.totalMs,
      settings: { ...data.settings },
      status: status(),
      failed,
    }
  }

  return {
    tick,
    activity,
    configure,
    flush,
    summary,
    todayKey,
    todayMs: () => data.days[todayKey()]?.ms ?? 0,
    status,
    sessionMs: (id) => data.sessions[id] ?? 0,
    get settings() {
      return data.settings
    },
    get failed() {
      return failed
    },
  }
}
