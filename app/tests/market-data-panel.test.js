import test from 'node:test'
import assert from 'node:assert/strict'
import { weeklyUpdates } from '../src/weekly.js'
import { marketSummary } from '../src/market-data-panel.js'

const now = Date.UTC(2027, 0, 1, 7, 40) / 1000
const snapshot = {
  checked: now,
  next: now + 3600,
  enabled: true,
  status: 'NQ through 2026-12-22 (invalid data, stale) · USD through 2026-12-25 (stale feed)',
  bars: [[Date.UTC(2026, 11, 22, 7, 43) / 1000, 12300, 12350, 12275, 12325, 3]],
  news: { '2026-12-25': [], '2026-12-14': [] },
}
const trades = {
  entry: {
    first: 1760000000,
    cursor: 1760000001,
    days: { 20370: [1760000000, 1760000001, 2] },
    rows: 2,
  },
  next: now + 7 * 86400,
  connected: true,
  ticks: 26,
  status: 'Updated. Choose NQ · LSE in New session.',
  empty: [Date.UTC(2026, 11, 25) / 86400000],
}
function mock(packet = snapshot) {
  return weeklyUpdates({
    bridge: {
      postMessage: async (action) =>
        action === 'disable' ? false : action === 'enable' ? true : JSON.stringify(packet),
    },
    clock: () => now,
    apply() {},
    tickBridge: { postMessage: async () => JSON.stringify(trades) },
    applyTicks() {},
  })
}
test('a failed price check and outdated calendar leave trade history usable', async () => {
  const updates = mock()
  await updates.check('load')
  const s = updates.state()
  assert.deepEqual(s.news, { first: '2026-12-14', last: '2026-12-25' })
  assert.deepEqual(s.coverage, { count: 1, last: snapshot.bars[0][0] })
  const ticks = updates.ticks.state()
  const info = marketSummary(s, ticks)
  assert.equal(info.title, '2 updates delayed')
  assert.match(info.hint, /retry automatically/)
  assert.equal(info.prices.label, 'Update failed')
  assert.equal(info.calendar.label, 'Out of date')
  assert.equal(info.trades.label, 'Ready to replay')
  assert.match(info.trades.note, /25 Dec 2026/)
  assert.doesNotMatch(JSON.stringify(info), /NQ|USD|LSE|stale|prints/)
  await updates.setEnabled(false)
  const manual = marketSummary(updates.state(), ticks)
  assert.equal(manual.hint, '')
  assert.match(manual.title, /attention/)
})
test('the weekly menu and Settings observe the same state and unsubscribe independently', async () => {
  const updates = mock()
  const modal = [],
    settings = []
  const close = updates.subscribe(() => modal.push(updates.state().busy))
  const dispose = updates.subscribe(() => settings.push(updates.state().busy))
  await updates.check('load')
  assert.deepEqual(modal, settings)
  assert.ok(settings.includes(true))
  assert.equal(settings.at(-1), false)
  const before = modal.length
  close()
  close()
  await updates.setEnabled(false)
  await updates.ticks.check('connect')
  assert.equal(modal.length, before)
  assert.equal(settings.length, before + 4)
  dispose()
  await updates.setEnabled(true)
  assert.equal(settings.length, before + 4)
})
test('candle download and removal leave the calendar result alone', async () => {
  const updates = mock()
  await updates.check('load')
  updates.setCoverage([], { status: 'NQ removed' })
  let s = updates.state()
  assert.equal(s.coverage, null)
  assert.equal(marketSummary(s).prices.label, 'Removed')
  updates.setCoverage(snapshot.bars, { status: 'NQ through 2026-12-22' })
  s = updates.state()
  assert.equal(marketSummary(s).prices.label, 'Saved')
  assert.equal(marketSummary(s).calendar.label, 'Out of date')
})
test('partial downloads, provider limits and failed checks remain distinct on both platforms', async () => {
  for (const [status, prices, calendar] of [
    ['NQ no data (rate limited) · USD no data (update failed)', 'On hold', 'Update failed'],
    ['NQ through 2026-12-22 (limited history) · USD no data', 'Partial', 'Not downloaded'],
    ['NQ no data (unavailable) · USD no data (rate limited)', 'Update failed', 'On hold'],
    [
      'NQ through 2026-12-22 (local history full, earlier replays kept) · USD no data',
      'Storage full',
      'Not downloaded',
    ],
  ]) {
    const updates = mock({ status })
    await updates.check('load')
    const info = marketSummary(updates.state())
    assert.equal(info.prices.label, prices)
    assert.equal(info.calendar.label, calendar)
  }
})
test('a connected account alone never reports a ready replay', async () => {
  const s = mock().state()
  for (const [ticks, label] of [
    [{ connected: false }, 'Optional'],
    [{ connected: true }, 'Connected'],
    [
      { connected: true, keySaved: true, status: 'Connected to London Strategic Edge.' },
      'Connected',
    ],
    [{ connected: true, keySaved: true, tickIssue: true }, 'Local trades unavailable'],
    [{ connected: true, tickIssue: true, status: 'LSE rejected the key.' }, 'Key rejected'],
    [{ ...trades, connected: false, status: '' }, 'Offline only'],
    [{ ...trades, status: 'LSE rejected the key.' }, 'Key rejected'],
    [{ ...trades, status: 'LSE limit reached.' }, 'On hold'],
    [{ ...trades, status: 'Tick update interrupted.' }, 'Incomplete'],
    [{ ...trades, busy: true, action: 'connect' }, 'Connecting…'],
  ])
    assert.equal(marketSummary(s, ticks).trades.label, label)
})
test('a failed preference save leaves the switch unchanged and a retry clears the notice', async () => {
  let failed = true
  const updates = weeklyUpdates({ bridge: { postMessage: async () => (failed ? null : false) } })
  assert.equal(await updates.setEnabled(false), false)
  assert.equal(updates.state().enabled, true)
  assert.match(updates.state().problem, /setting/)
  failed = false
  assert.equal(await updates.setEnabled(false), true)
  assert.equal(updates.state().enabled, false)
  assert.equal(updates.state().problem, '')
})
test('a failed bridge read keeps the last snapshot and avoids inventing a successful update', async () => {
  let fail = false
  const updates = weeklyUpdates({
    bridge: { postMessage: async () => (fail ? 'bad-json' : JSON.stringify(snapshot)) },
    clock: () => now,
    apply() {},
  })
  await updates.check('load')
  const saved = updates.state()
  fail = true
  await updates.check('check')
  assert.equal(updates.state().checked, saved.checked)
  assert.deepEqual(updates.state().coverage, saved.coverage)
  assert.deepEqual(updates.state().news, saved.news)
  assert.match(updates.state().problem, /Could not check/)
  assert.equal(marketSummary(updates.state()).hint, '')
})
