import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fadedOutcome, showFadedOutcome } from '../src/faded-outcome.js'

const start = Date.UTC(2026, 11, 7, 9, 30) / 1000
const plan = {
  symbol: 'MNQ',
  start,
  entry: 100,
  target: 102,
  stop: 99,
  dir: 1,
  candles: [{ close: 101 }],
  journal: { base: 1, source: 'pair-1', tf: 300 },
}
const session = {
  source: 'pair-1',
  base: 1,
  at: start + 4,
  account: { status: 'In progress', trades: [], balance: 25000 },
}
const pack = (...rows) =>
  Float64Array.from(
    rows.flatMap(([n, o, h = o, l = o, c = o]) => [
      start + n,
      o * 100,
      h * 100,
      l * 100,
      c * 100,
      1,
    ]),
  )
const data = pack(
  [0, 101, 104, 96],
  [1, 101, 103],
  [2, 101, 101, 100, 100],
  [3, 100, 102],
  [4, 100, 101, 98],
)
const read = async () => data
const resolve = (rows, change = {}, item = {}) =>
  fadedOutcome({ ...plan, ...change }, { ...session, ...item }, async () => rows)

test('waits for entry, ignores pre-entry TP, freezes the first touch without changing any saved data', async () => {
  const copy = structuredClone([plan, session])
  for (const [i, state] of ['waiting', 'waiting', 'active', 'tp', 'tp'].entries()) {
    const result = await resolve(data, {}, { at: start + i })
    assert.equal(result.state, state)
    assert.equal(result.entered, i >= 2 ? start + 2 : null)
    if (state === 'tp') assert.equal(result.at, start + 3)
  }
  assert.deepEqual([plan, session], copy)
  const changed = pack([0, 101], [1, 101], [2, 100], [3, 90])
  assert.deepEqual(
    await resolve(changed, {}, { at: start + 2 }),
    await resolve(data, {}, { at: start + 2 }),
  )
})
test('both directions, decision close, clean intrabar entries and open gaps', async () => {
  const active = { candles: [{ close: 100 }] }
  const short = { dir: -1, stop: 101, target: 98 }
  assert.equal((await resolve(data, short)).state, 'unclear')
  assert.equal((await resolve(pack([0, 101], [1, 100], [2, 101]), short)).state, 'sl')
  assert.equal((await resolve(pack([0, 101], [1, 101, 101, 98, 99]), short)).state, 'unclear')
  assert.equal((await resolve(pack([0, 101], [1, 100, 100, 98, 99]), short)).state, 'tp')
  assert.equal((await resolve(pack([0, 101], [1, 100.5, 100.75, 99, 100]))).state, 'sl')
  for (const [open, state] of [
    [98, 'sl'],
    [103, 'tp'],
    [100, 'unclear'],
  ])
    assert.deepEqual(await resolve(pack([0, 100, 110, 80], [1, open, 104, 98, 101]), active), {
      state,
      ...(state === 'unclear' ? {} : { openExit: open }),
      entered: start,
      at: start + 1,
    })
})
test('overlapping entry candle requires evidence after entry', async () => {
  for (const [open, close, expected] of [
    [101, 100, 'unclear'],
    [101, 102, 'tp'],
    [100, 100, 'tp'],
  ])
    assert.equal((await resolve(pack([0, 101], [1, open, 102, 100, close]))).state, expected)
  assert.equal((await resolve(pack([0, 101], [1, 100, 103, 98, 102]))).state, 'unclear')
})
test('backtest and session limits stop both pending and active setups, gaps and missing files give no result', async () => {
  assert.equal((await resolve(data, {}, { endAt: start + 1 })).state, 'untouched')
  assert.equal((await resolve(data, {}, { endAt: start + 2 })).state, 'neither')
  assert.equal((await resolve(data, {}, { at: start + 2, endReached: true })).state, 'neither')
  const eve = 8.5 * 3600
  assert.equal(
    (
      await resolve(
        pack([eve - 1, 100], [eve, 102]),
        { start: start + eve - 1, candles: [{ close: 100 }] },
        { at: start + eve },
      )
    ).state,
    'neither',
  )
  assert.equal(
    (await resolve(pack([0, 101], [1, 100], [302, 103]), {}, { at: start + 302 })).state,
    'gap',
  )
  assert.equal((await resolve([])).state, 'missing')
  assert.equal(
    (
      await fadedOutcome(plan, session, async () => {
        throw Error('offline')
      })
    ).state,
    'missing',
  )
  assert.equal((await resolve(data, {}, { at: start - 1 })).state, 'missing')
})
test('minute to second switch skips the already completed minute and ignores later seconds', async () => {
  const minute = { ...plan, journal: { base: 60, source: 'pair-60' } }
  const rows = pack([0, 100], [50, 103], [59, 101], [60, 100], [61, 99])
  for (const [i, state] of [
    [59, 'waiting'],
    [60, 'active'],
    [61, 'sl'],
  ]) {
    const result = await fadedOutcome(
      minute,
      { ...session, at: start + i },
      async (sym, base, from, to, source) => {
        assert.deepEqual([sym, base, source], ['MNQ', 1, 'pair-1'])
        return rows
      },
    )
    assert.equal(result.state, state)
  }
})
test('FX can cross midnight, using normalized fractional prices', async () => {
  const midnight = 14.5 * 3600
  const p = {
    symbol: 'EURUSD',
    start: start + midnight - 60,
    entry: 1.12345,
    target: 1.12347,
    stop: 1.12343,
    candles: [{ close: 1.12345 }],
    journal: { base: 60, source: 'EURUSD-60' },
  }
  const rows = pack([midnight - 60, 1.12345], [midnight, 1.12345, 1.12347, 1.12344, 1.12346])
  assert.equal((await resolve(rows, p, { at: start + midnight, base: 60 })).state, 'tp')
})
test('journal renders the hit and both timestamps, leaving stale cards alone', async () => {
  const detail = {}
  const node = {
    isConnected: true,
    dataset: {},
    parentElement: { querySelector: () => detail },
    closest: () => null,
  }
  await showFadedOutcome(node, plan, session, read)
  assert.equal(node.textContent, 'TP hit')
  assert.match(detail.textContent, /Entry 09:30:02 ET · TP 09:30:03 ET/)
  node.isConnected = false
  await showFadedOutcome(node, plan, { ...session, at: start }, read)
  assert.equal(node.textContent, 'TP hit')
  assert.equal(await fadedOutcome(plan, session, read, () => true), undefined)
})
