import test from 'node:test'
import assert from 'node:assert/strict'
import { createGrindClock } from '../src/grind-clock.js'

const minute = 60_000
const noon = new Date(2026, 11, 31, 12).getTime()

function fixture(start = noon, db = { items: [], last: 'one' }) {
  let time = start
  let writable = true
  const alerts = []
  const saves = []
  const clock = createGrindClock({
    db,
    now: () => time,
    notify: (alarm) => alerts.push(alarm),
    save: () => {
      if (!writable) return false
      saves.push(JSON.parse(JSON.stringify(db)))
      return true
    },
  })
  const tick = (opts) => clock.tick({ id: 'one', ...opts })
  const jump = (ms, opts) => {
    time += ms
    tick(opts)
  }
  function advance(ms, opts) {
    for (; ms > 0; ms -= 1000) jump(Math.min(ms, 1000), opts)
  }
  return {
    clock,
    db,
    saves,
    alerts,
    tick,
    jump,
    advance,
    writable(value) {
      writable = value
    },
    restart: () => fixture(time, saves.at(-1)),
  }
}

test('wall time counts once across linked panes, replay jumps and session changes', () => {
  const item = { id: 'one', at: 123, drawings: [{ type: 'line' }], account: { trades: [] } }
  const db = { items: [item], last: 'one', deleted: [], dashboard: { compact: true } }
  const before = structuredClone(db)
  const { clock, tick, jump, advance, saves } = fixture(noon, db)
  tick()
  assert.deepEqual(db, before)
  assert.equal(saves.length, 0)
  for (let i = 0; i < 10; i++) {
    jump(700, { pane: i % 4, speed: i * 100, at: i * 80000 })
    tick({ pane: 3 })
    clock.activity()
  }
  jump(500, { id: 'two' })
  advance(5000, { id: 'two' })
  tick({ id: null })
  assert.equal(clock.sessionMs('one'), 7500)
  assert.equal(clock.sessionMs('two'), 5000)
  assert.equal(clock.summary().totalMs, 12500)
  assert.equal(saves.length, 2)
  assert.deepEqual(
    Object.keys(db).filter((k) => !(k in before)),
    ['grind'],
  )
  for (const key of Object.keys(before)) assert.deepEqual(db[key], before[key])
})

test('dashboard, hidden window, focus loss and explicit pauses exclude time', () => {
  for (const reason of [{ id: null }, { visible: false }, { focused: false }, { paused: true }]) {
    const { clock, tick, advance } = fixture()
    tick()
    advance(3550)
    tick(reason)
    assert.equal(clock.status(), 'Paused')
    clock.activity()
    advance(10 * minute, reason)
    tick()
    advance(450)
    assert.equal(clock.todayMs(), 4000)
  }
})

test('idle truncates at the last input deadline, resumes without filling the idle period', () => {
  const { clock, tick, advance } = fixture()
  tick()
  advance(12_765)
  clock.activity()
  advance(3 * minute)
  assert.equal(clock.status(), 'Idle')
  assert.equal(clock.todayMs(), 132_765)
  clock.activity()
  advance(510)
  assert.equal(clock.status(), 'Tracking')
  assert.equal(clock.todayMs(), 133_275)
})

test('sleep and clock resets drop the entire gap and require fresh activity', () => {
  const { clock, tick, jump, advance } = fixture()
  tick()
  advance(2500)
  for (const gap of [10_001, 12 * 60 * minute, -500]) {
    jump(gap)
    advance(1000)
    assert.equal(clock.status(), 'Idle')
    clock.activity()
    advance(500)
  }
  assert.equal(clock.summary().totalMs, 4000)
})

test('local midnight splits one interval across year boundaries and resets today', () => {
  const { clock, tick, jump } = fixture(new Date(2026, 11, 31, 23, 59, 59, 250).getTime())
  tick()
  jump(2000)
  const { days, todayMs, weekMs, totalMs } = clock.summary()
  assert.deepEqual(
    days.slice(-2).map(({ day, ms }) => [day, ms]),
    [
      ['2026-12-31', 750],
      ['2027-01-01', 1250],
    ],
  )
  assert.equal(todayMs, 1250)
  assert.equal(weekMs, 2000)
  assert.equal(totalMs, 2000)
  assert.equal(clock.sessionMs('one'), 2000)
})

test('past seven local calendar dates include today and empty days without losing older activity', () => {
  const { clock, tick, advance, jump } = fixture(new Date(2026, 2, 6, 12).getTime())
  for (let day = 0; day < 9; day++) {
    if (day > 0) jump(24 * 60 * minute, { id: null })
    if (day === 5) continue
    tick()
    advance((day + 1) * 1000)
    tick({ id: null })
  }
  const { days, weekMs, totalMs } = clock.summary()
  assert.deepEqual(
    days.map(({ ms }) => ms),
    [3000, 4000, 5000, 0, 7000, 8000, 9000],
  )
  assert.equal(weekMs, 36_000)
  assert.equal(totalMs, 39_000)
})

test('settings persist separately, tracking can be disabled, and alerts are opt-in', () => {
  const f = fixture()
  f.tick()
  assert.equal(f.clock.settings.alarm, false)
  assert.equal(f.clock.settings.reminder, false)
  f.clock.configure({ goalMinutes: 1, reminderMinutes: 1 })
  f.advance(minute)
  assert.deepEqual(f.alerts, [])
  f.clock.configure({ enabled: false })
  f.advance(minute)
  const reopened = f.restart()
  reopened.tick()
  reopened.advance(minute)
  assert.equal(reopened.clock.status(), 'Off')
  assert.equal(reopened.clock.todayMs(), minute)
  reopened.clock.configure({ enabled: true })
  reopened.tick()
  reopened.advance(2000)
  assert.equal(reopened.clock.todayMs(), minute + 2000)
})

test('reminder and goal each fire once per local day across settings changes and restart', () => {
  const f = fixture()
  f.clock.configure({ goalMinutes: 2, reminder: true, reminderMinutes: 1, alarm: true })
  f.tick()
  f.advance(minute)
  f.clock.activity()
  f.advance(minute)
  const expected = [
    { type: 'reminder', minutes: 1 },
    { type: 'alarm', minutes: 2 },
  ]
  assert.deepEqual(f.alerts, expected)
  const g = f.restart()
  g.clock.configure({ goalMinutes: 3, reminderMinutes: 3 })
  g.tick()
  g.advance(minute)
  assert.equal(g.clock.todayMs(), 3 * minute)
  assert.deepEqual(g.alerts, [])
  g.jump(24 * 60 * minute, { id: null })
  g.clock.configure({ goalMinutes: 2, reminderMinutes: 1 })
  g.tick()
  g.advance(2 * minute)
  assert.deepEqual(g.alerts, expected)
})

test('simultaneous events give one cue, enabling past a threshold never rings retroactively', () => {
  const f = fixture()
  f.tick()
  f.advance(minute)
  f.clock.configure({ alarm: true, reminder: true, goalMinutes: 1, reminderMinutes: 1 })
  f.advance(1000)
  assert.deepEqual(f.alerts, [])
  f.clock.configure({ goalMinutes: 2, reminderMinutes: 2 })
  f.advance(minute)
  assert.deepEqual(f.alerts, [{ type: 'alarm', minutes: 2 }])
})

test('checkpoint writes are bounded, failures are retried and startup does not backfill', () => {
  const f = fixture()
  f.tick()
  f.advance(29_999)
  assert.equal(f.saves.length, 0)
  f.advance(1)
  assert.equal(f.saves.length, 1)
  f.writable(false)
  f.advance(3350)
  f.tick({ id: null })
  assert.equal(f.clock.failed, true)
  f.writable(true)
  assert.ok(f.clock.flush())
  assert.equal(f.clock.failed, false)
  const g = f.restart()
  g.jump(5 * minute)
  assert.equal(g.clock.sessionMs('one'), 33_350)
  assert.equal(g.saves.length, 0)
})

test('a failed settings save cannot arm sounds or drop accrued time', () => {
  const f = fixture()
  f.tick()
  f.advance(1234)
  f.writable(false)
  assert.equal(f.clock.configure({ alarm: true, enabled: false }), false)
  assert.equal(f.db.grind.settings.alarm, false)
  assert.equal(f.clock.status(), 'Tracking')
  f.writable(true)
  f.advance(1200)
  assert.equal(f.clock.configure({ alarm: true }), true)
  const restored = f.restart()
  assert.equal(restored.clock.settings.alarm, true)
  assert.equal(restored.clock.todayMs(), 2434)
})

test('corrupt timing fields are isolated and session ids are treated as opaque keys', () => {
  const db = {
    grind: {
      settings: { goalMinutes: -3, reminder: 'false', alarm: 'true', reminderMinutes: null },
      days: { bad: { ms: 500 }, '2026-12-31': { ms: -300 } },
      sessions: { bad: -1 },
    },
  }
  const { clock, tick, advance } = fixture(noon, db)
  assert.deepEqual(clock.settings, {
    enabled: true,
    goalMinutes: 60,
    reminder: false,
    reminderMinutes: 30,
    alarm: false,
  })
  assert.equal(clock.sessionMs('bad'), 0)
  tick({ id: '__proto__' })
  advance(1000, { id: '__proto__' })
  assert.equal(clock.sessionMs('__proto__'), 1000)
  assert.equal(clock.summary().totalMs, 1000)
})
