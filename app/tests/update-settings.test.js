import test from 'node:test'
import assert from 'node:assert/strict'
import { updateSchedule } from '../src/update-settings.js'
import { weeklyUpdates } from '../src/weekly.js'

function schedule(state = {}, ticks) {
  return updateSchedule({ ...weeklyUpdates({}).state(), ...state }, ticks)
}

test('Settings shows an independent clock for prices and optional trades', () => {
  const last = 1798761600
  const info = schedule(
    { checked: last, next: last + 3600 },
    { connected: true, checked: last + 60, next: last + 7 * 86400 },
  )
  const when = (seconds) =>
    new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
      seconds * 1000,
    )
  assert.equal(info.last, 'Last check · ' + when(last + 60))
  assert.equal(info.next, 'Next data check · ' + when(last + 3600))
  assert.equal(info.provider, 'Next tick check · ' + when(last + 7 * 86400))
})

test('paused, missing, and removed data do not promise a scheduled download', () => {
  const empty = schedule()
  assert.equal(empty.last, 'No checks yet')
  assert.match(empty.next, /When online/)
  assert.match(schedule({ priceStatus: 'NQ removed' }).next, /Next calendar check/)
  const paused = schedule({ enabled: false }, { connected: true, next: 1798761600 })
  assert.match(paused.next, /off/)
  assert.match(paused.provider, /manually/)
  assert.match(schedule({}, { connected: false }).provider, /personal Global Markets/)
})

test('Settings surfaces deferred replay data, native errors and busy states', () => {
  assert.match(schedule({ pending: true }).status, /Reopen/)
  const failed = schedule({ problem: 'Could not save setting', pending: true })
  assert.equal(failed.status, 'Could not save setting')
  assert.equal(failed.warning, true)
  const rejected = schedule({}, { connected: false, status: 'LSE rejected key' })
  assert.equal(rejected.providerWarning, true)
  assert.match(rejected.provider, /personal key/)
  assert.equal(schedule({ busy: true }).busy, true)
  const connecting = schedule({}, { connected: false, busy: true, action: 'connect' })
  assert.equal(connecting.busy, true)
  assert.match(connecting.provider, /Connecting/)
})
