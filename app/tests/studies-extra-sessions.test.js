import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../src/studies/catalog.js'
import { runner } from '../src/studies/stream.js'
import { warmSessions } from '../src/studies/history.js'
import sessions from '../src/studies/ict-sessions.js'

const monday = Date.UTC(2025, 2, 3) / 1000
const bar = (minute, open = 100, high = open, low = open, close = open) => ({
  time: monday + 60 * minute,
  open,
  high,
  low,
  close,
  volume: 10,
})
const frame = (start, count, step = 5, high = 110, low = 90) =>
  Array.from({ length: count }, (_, i) => bar(start + i * step, 100, high, low, 100))
const empty = (line) => assert.ok(line.every(Number.isNaN), line.join(' '))
const read = (id) => runner(catalog['lib-sessions-' + id].study)
const run = (id, rows) => {
  const step = read(id)
  return rows.map((b) => step(b))
}
const last = (id, rows) => run(id, rows).at(-1)

test('NDOG uses actual maintenance breaks and NWOG keeps the Sunday midpoint through subsequent rolls', () => {
  const friday = -3 * 1440
  const rows = [
    bar(friday + 1010),
    bar(friday + 1015),
    bar(-360, 106),
    bar(1015, 110),
    bar(1080, 108),
    bar(1085, 99),
  ]
  const lines = run('opening-gaps', rows)
  empty(lines[1])
  assert.deepEqual(lines[2], [106, 100, 103, 103])
  assert.deepEqual(lines[4], [108, 110, 109, 103])
  assert.deepEqual(lines[5], lines[4])
  empty(last('opening-gaps', [bar(1005), bar(1010), bar(1080, 150)]))
  empty(last('opening-gaps', [bar(1010), bar(1015), bar(1080)]))
  empty(last('opening-gaps', [...rows, bar(7 * 1440 - 360, 200)]))
})

test('opening gaps are warmed from pre-chart buckets and exclude the visible bar', () => {
  const first = monday + 4 * 86400 + 12 * 3600
  const values = []
  for (let m = -3 * 1440 + 960; m <= 4 * 1440 + 720; m++) {
    if (m >= -3 * 1440 + 1020 && m < -360) continue
    const price = m === -360 ? 10600 : m < -360 ? 10000 : 99900
    values.push(monday + m * 60, price, price, price, price, 1)
  }
  const study = catalog['lib-sessions-opening-gaps'].study
  const step = runner(study)
  warmSessions(
    (b) => {
      assert.ok(b.time < first)
      step(b)
    },
    { feed: Float64Array.from(values) },
    60,
    first,
    'MNQ',
    study,
  )
  assert.equal(step(bar(4 * 1440 + 720))[3], 103)
})

test('London requires a complete Asian range, then consumes only the first breach', () => {
  const asia = frame(-240, 8, 30)
  const rows = [
    ...asia,
    bar(120, 100, 104, 89, 95),
    bar(150, 95, 108, 91, 105),
    bar(180, 105, 110, 98, 109),
    bar(210, 99, 102, 88, 98),
  ]
  const lines = run('judas', rows)
  empty(lines[7])
  assert.deepEqual(lines[8], [110, 90, 100, 89])
  assert.deepEqual(lines[9], lines[8])
  assert.deepEqual(lines[10], [110, 90, NaN, NaN])
  assert.deepEqual(lines[11], lines[10])
  empty(last('judas', rows.slice(1)))
  assert.deepEqual(last('judas', [...asia, bar(120, 100, 115, 85, 105)]), [110, 90, NaN, NaN])
  assert.deepEqual(last('judas', [...asia, bar(120, 100, 115, 98, 105)]), [110, 90, 100, 115])
})

test('Silver Bullet honors all three ET starts, first gap per hour, fills and invalid previews', () => {
  const step = read('silver-bullet')
  for (const m of [180, 600, 840]) {
    empty(step(bar(m, 100, 101, 99)))
    empty(step(bar(m + 5, 100, 109, 100, 108)))
    assert.deepEqual(step(bar(m + 10, 107, 110, 106, 108), false), [106, 103.5, 101])
    empty(step(bar(m + 10, 107, 110, 99, 108), false))
    assert.deepEqual(step(bar(m + 10, 107, 110, 106, 108)), [106, 103.5, 101])
    assert.deepEqual(step(bar(m + 15, 105, 107, 102)), [106, 103.5, 101])
    empty(step(bar(m + 20, 104, 105, 101)))
    empty(step(bar(m + 25, 115)))
    empty(step(bar(m + 60, 115)))
  }
  for (const rows of [
    [bar(605), bar(610, 103), bar(615, 110)],
    [bar(595), bar(600, 103), bar(605, 110)],
    [bar(600), bar(605, 103), bar(615, 110)],
    [bar(660), bar(665, 103), bar(670, 110)],
  ])
    empty(last('silver-bullet', rows))
  assert.deepEqual(
    last('silver-bullet', [bar(600, 110), bar(605, 105), bar(610, 100)]),
    [110, 105, 100],
  )
})

test('Venom locks the pre-bell range and uses the first reclaim after a single sweep', () => {
  const box = frame(480, 6, 15)
  const rows = [
    ...box,
    bar(570, 100, 104, 85, 88),
    bar(585, 88, 97, 86, 94),
    bar(600, 94, 105, 91, 100),
    bar(615, 100, 110, 100, 105),
  ]
  const lines = run('venom', rows)
  empty(lines[5])
  assert.deepEqual(lines[6], [110, 100, 90, NaN])
  assert.deepEqual(lines[7], [110, 100, 90, 97])
  assert.deepEqual(lines[8], lines[7])
  assert.deepEqual(lines[9], lines[6])
  empty(last('venom', rows.toSpliced(1, 1)))
  assert.deepEqual(last('venom', [...box, bar(570, 100, 112, 89, 100)]), lines[6])
  assert.deepEqual(last('venom', [...box, bar(570, 100, 112, 99, 101)]), [110, 100, 90, 99])
})

test('CBDR combines two complete windows around maintenance and never bridges a missing afternoon', () => {
  const pm = frame(840, 6, 30)
  const evening = frame(1080, 4, 30, 112, 96)
  const rows = [...pm, ...evening, bar(1200, 155)]
  empty(last('cbdr', rows.slice(0, -1)))
  assert.deepEqual(last('cbdr', rows), [112, 90, 134, 68])
  empty(last('cbdr', rows.toSpliced(2, 1)))
  empty(last('cbdr', rows.toSpliced(7, 1)))
  empty(last('cbdr', [...pm, ...rows.slice(6).map((b) => ({ ...b, time: b.time + 86400 }))]))
  empty(last('cbdr', [...rows, bar(1440 + 480)]))
})

test('macro readings start at the observed open, expire and restart independently', () => {
  const rows = [
    bar(585),
    bar(590, 100, 105, 90, 101),
    bar(595, 101, 108, 99, 107),
    bar(610),
    bar(650, 120, 125, 114, 117),
  ]
  const lines = run('macros', rows)
  empty(lines[0])
  assert.deepEqual(lines[1], [1, 5, -10])
  assert.deepEqual(lines[2], [7, 8, -10])
  empty(lines[3])
  assert.deepEqual(lines[4], [-3, 5, -6])
  empty(last('macros', [bar(595), bar(600)]))
  empty(last('macros', [bar(575), bar(590)]))
})

test('all ICT windows stay blank on non-US instruments and cash studies skip US holidays', () => {
  const holiday = Date.UTC(2025, 11, 25) / 1000 - monday
  for (const study of sessions) {
    assert.equal(study.cashOnly, true)
    const crypto = runner(study, undefined, 'BTCUSDT')
    const cash = runner(study)
    for (let i = -240; i <= 1090; i += 5) {
      const row = bar(i, 100 + i / 10)
      empty(crypto(row))
      if (study.id !== 'opening-gaps') empty(cash({ ...row, time: row.time + holiday }))
    }
  }
})
