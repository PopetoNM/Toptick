import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import storage from '../windows/storage.cjs'
import {
  catalogue,
  available,
  windowAt,
  journalFeed,
  profileHistory,
  coversReplayTime,
} from '../src/history.js'
import {
  importPersonalMarket,
  mountPersonalMarkets,
  personalMarketError,
} from '../src/personal-markets.js'
import { readBTC } from '../src/trade-data.js'
import { createBTCFlow } from '../src/btc-flow.js'
import { bar, series } from '../src/engine.js'

const day = 86400
const start = Date.UTC(2024, 0, 1) / 1000
const file = (text) => new Blob([text])
const fx = (t, v = '0.125') => [t, '1.11111', '1.11113', '1.11109', '1.11110', v].join(',')
const kline = (t, unit) =>
  [
    t * unit,
    '100.00000000',
    '102.00000000',
    '98.00000000',
    '99.00000000',
    '0.00000005',
    (t + 60) * unit - 1,
    '0.00000500',
    2,
    '0.00000003',
    '0.00000300',
    0,
  ].join(',')
async function setup(t) {
  const root = mkdtempSync(join(process.cwd(), '.personal-tests-'))
  const prev = globalThis.window
  t.after(() => {
    globalThis.window = prev
    rmSync(root, { recursive: true, force: true })
  })
  const { tape } = storage.store(root)
  const host = { postMessage: tape }
  globalThis.window = {
    webkit: {
      messageHandlers: {
        tradeFiles: host,
        history: {
          postMessage({ feed }) {
            assert.equal(feed, 'index')
            return '{"personalHistory":true}'
          },
        },
      },
    },
  }
  return { root, host, index: await catalogue(), path: (s) => join(root, 'Trades', 'Markets', s) }
}
test('UTC FX imports restore on a fresh catalogue and drive chart, profiles and journal', async (t) => {
  const { index, root, host } = await setup(t)
  const rows = [
    '\ufeff"GMT time",Open,High,Low,Close,Volume',
    fx('01.01.2024 00:01:00.000'),
    fx('01.01.2024 00:00:00.000', '1.5'),
  ]
  const late = start + 220 * day
  const files = [file(rows.join('\r\n')), file(fx(late)), file(fx(start + 60))]
  const changes = []
  assert.deepEqual(await importPersonalMarket(index, 'EURUSD', files, (p) => changes.push(p)), {
    rows: 3,
    first: start,
    last: late,
    added: 3,
  })
  assert.equal(changes.at(-1), 1)
  assert.equal(existsSync(join(root, 'sessions.json')), false)
  const calls = []
  host.postMessage = (req) => {
    calls.push(req.action)
    return storage.store(root).tape(req)
  }
  const fresh = await catalogue()
  assert.deepEqual([...new Set(calls)], ['marketIndex'])
  assert.deepEqual(
    [...available(fresh, 'EURUSD-60')],
    [
      [start / day, [start, start + 60]],
      [late / day, [late, late]],
    ],
  )
  const tape = await windowAt(fresh, 'EURUSD-60', late)
  assert.deepEqual([...tape.times], [late])
  assert.deepEqual(bar(tape.longContext.EURUSD, 0, 'EURUSD'), {
    time: start,
    open: 1.11111,
    high: 1.11113,
    low: 1.11109,
    close: 1.1111,
    volume: 1.625,
  })
  const journal = await journalFeed(fresh, 'EURUSD', 60, start, start + 60, 'EURUSD-60')
  assert.equal(series(journal, start + 60, 300, 1, 'EURUSD')[0].volume, 1.625)
  const loaded = Promise.withResolvers()
  const profile = profileHistory(fresh, 'EURUSD', tape.a, loaded.resolve)
  assert.equal(profile(start, start + 120).loading, true)
  await loaded.promise
  assert.deepEqual(profile(start, start + 120).data[0].data, journal)
  assert.equal(coversReplayTime(tape, fresh, 'EURUSD-60', late), true)
  await importPersonalMarket(fresh, 'EURUSD', [file(fx(late + 60))])
  assert.equal(coversReplayTime(tape, fresh, 'EURUSD-60', late), false)
  assert.equal((await importPersonalMarket(fresh, 'EURUSD', files)).added, 0)
})
test('all seven FX pairs, MT4 split columns, MT5 tick volume, ISO offset and UTC epoch formats', async (t) => {
  const { index } = await setup(t)
  for (const s of ['GBPJPY', 'USDJPY', 'EURGBP', 'GBPUSD', 'EURUSD', 'AUDUSD', 'NZDUSD']) {
    const data = [
      '<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>',
      '2024.01.01\t00:00:00\t1.123\t1.124\t1.120\t1.121\t42\t0\t5',
    ].join('\n')
    await importPersonalMarket(index, s, [
      file(data),
      file('2024.01.01,00:01,1,1,1,1,1'),
      file('2024-01-01T02:02:00+02:00;1;1;1;1;0.25'),
    ])
    const tape = await windowAt(index, s + '-60', start)
    assert.deepEqual([...tape.times], [start, start + 60, start + 120])
    assert.equal(bar(tape.data[s], 0, s).volume, 42)
    assert.equal(bar(tape.data[s], 2, s).volume, 0.25)
  }
})
test('raw Binance ms and µs keep exact takers through reload, rewind and same-day backfill', async (t) => {
  const { index } = await setup(t)
  await importPersonalMarket(index, 'BTCUSDT', [
    file(kline(start, 1000) + '\n' + kline(start + 120, 1e6)),
  ])
  const fresh = await catalogue()
  const symbol = 'BTCUSDT'
  let prices = (await windowAt(fresh, 'BTCUSDT-60', start)).data.BTCUSDT
  let loaded = Promise.withResolvers()
  const flow = createBTCFlow({ read: readBTC, refresh: () => loaded.resolve() })
  const show = (at) => flow.series({ symbol, s: { base: 60 }, now: () => at, feed: () => prices })
  assert.match(show(start).status, /Loading/)
  await loaded.promise
  assert.equal(show(start + 120).totals.delta, 2e-8)
  assert.deepEqual(show(start).totals, {
    buy: 3e-8,
    sell: 2e-8,
    neutral: 0,
    volume: 5e-8,
    delta: 1e-8,
    trades: 2,
  })
  assert.equal(show(start).bars[0].cvd, 1e-8)
  const header = 'time,open,high,low,close,volume,taker_buy_base_volume,trades'
  await importPersonalMarket(fresh, symbol, [
    file(header + '\n' + (start + 60) + ',99,99,99,99,0.2,0.01,10'),
  ])
  const previous = prices
  assert.equal((await readBTC(start / day, previous)).byteLength, 48)
  assert.equal(show(start + 120).totals.delta, 2e-8)
  prices = (await windowAt(fresh, 'BTCUSDT-60', start)).data.BTCUSDT
  loaded = Promise.withResolvers()
  assert.match(show(start + 120).status, /Loading/)
  await loaded.promise
  assert.equal(show(start + 120).totals.delta, -0.17999998)
  assert.equal(show(start + 120).totals.trades, 14)
  assert.equal(show(start + 60).observations, 2)
})
test('failed imports keep all previous bytes, including when a later file or commit fails', async (t) => {
  const { index, path, host } = await setup(t)
  const added = (files) => importPersonalMarket(index, 'EURUSD', files)
  await added([file(fx(start))])
  const dir = path('EURUSD')
  const snapshot = () => readdirSync(dir).map((name) => [name, readFileSync(join(dir, name))])
  const before = snapshot()
  await assert.rejects(added([file(fx(start + 64 * day) + '\n' + fx(start, 567))]), /Conflicting/)
  assert.deepEqual(snapshot(), before)
  await assert.rejects(
    added([file(fx(start + 64 * day) + '\n' + fx(start + 60)), file('not a minute')]),
    /File 2/,
  )
  assert.deepEqual(snapshot(), before)
  const save = host.postMessage
  host.postMessage = (req) => {
    if (req.action === 'marketCommit') throw Error('Storage full')
    return save(req)
  }
  await assert.rejects(added([file(fx(start + 120))]), /Storage full/)
  assert.deepEqual(snapshot(), before)
  assert.equal((await catalogue())['EURUSD-60'].rows, 1)
  assert.equal(index['EURUSD-60'].rows, 1)
})
test('corrupt optional files do not mask other markets or allow silent replacement', async (t) => {
  const { index, path } = await setup(t)
  for (const s of ['EURUSD', 'GBPUSD']) await importPersonalMarket(index, s, [file(fx(start))])
  const old = join(path('EURUSD'), 'index.json')
  const page = Object.values(JSON.parse(readFileSync(old, 'utf8')).pages)[0]
  writeFileSync(join(path('EURUSD'), page.id + '.bin'), Buffer.alloc(page.size))
  await assert.rejects(windowAt(await catalogue(), 'EURUSD-60', start), /Damaged/)
  writeFileSync(old, '{}')
  const fresh = await catalogue()
  assert.equal(fresh['EURUSD-60'], undefined)
  assert.match(personalMarketError('EURUSD'), /Could not open/)
  assert.equal(fresh['GBPUSD-60'].rows, 1)
  await assert.rejects(importPersonalMarket(fresh, 'EURUSD', [file(fx(start))]), /Could not open/)
  assert.equal(readFileSync(old, 'utf8'), '{}')
})
test('malformed dates, prices, symbols, off-minute candles and unsigned BTC feed are rejected', async (t) => {
  const { index, host } = await setup(t)
  for (const line of [
    fx('2024-02-31 00:00'),
    fx(start + 1),
    fx(start, -1),
    fx(start, ''),
    fx(start).replace('1.11111', '1.111111'),
    fx(start).replace('1.11113', '1.11'),
    'symbol,time,open,high,low,close,volume\nGBPUSD,' + fx(start),
  ]) {
    await assert.rejects(importPersonalMarket(index, 'EURUSD', [file(line)]))
  }
  for (const line of [
    'time,open,high,low,close,volume\n' + fx(start),
    kline(start, 1000).replace('0.00000003', '0.00000006'),
    kline(start, 1000).replace('59999', '59900'),
  ])
    await assert.rejects(importPersonalMarket(index, 'BTCUSDT', [file(line)]))
  assert.throws(() => host.postMessage({ action: 'marketIndex', symbol: '../NQ' }))
  assert.throws(() => host.postMessage({ action: 'marketRead', symbol: 'EURUSD', id: '../file' }))
  assert.deepEqual(index, {})
})

test('settings binding resets file selection, keeps feedback on redraw and recovers from bad input', async (t) => {
  const { index } = await setup(t)
  const fields = {}
  const root = {
    isConnected: true,
    querySelector(s) {
      return (fields[s] ??= { style: {} })
    },
  }
  let refreshes = 0
  const mount = () => mountPersonalMarkets(root, index, () => refreshes++)
  mount()
  fields.select.value = 'BTCUSDT'
  fields.select.onchange()
  assert.match(fields['[data-format]'].textContent, /taker_buy_base_volume/)
  fields.input.files = [file('invalid')]
  await fields.input.onchange()
  assert.match(fields['[role=status]'].textContent, /File 1/)
  assert.equal(refreshes, 0)
  assert.equal(fields.button.disabled, false)
  fields.input.files = [file(kline(start, 1000)), file(kline(start + 60, 1000))]
  await fields.input.onchange()
  assert.equal(fields.input.value, '')
  assert.equal(refreshes, 1)
  mount()
  assert.match(fields['[role=status]'].textContent, /2 minutes added/)
  assert.equal(fields.select.value, 'BTCUSDT')
})

test('stale catalogues cannot displace a newer import and bundled builds never access local pages', async (t) => {
  const { index, host } = await setup(t)
  const stale = await catalogue()
  await importPersonalMarket(index, 'EURUSD', [file(fx(start))])
  await assert.rejects(importPersonalMarket(stale, 'EURUSD', [file(fx(start + 60))]), /changed/)
  assert.equal((await catalogue())['EURUSD-60'].first, start)
  globalThis.window.webkit.messageHandlers.history.postMessage = () => '{"EURUSD-60":{"rows":5}}'
  let calls = 0
  host.postMessage = () => calls++
  const legacy = await catalogue()
  await assert.rejects(importPersonalMarket(legacy, 'EURUSD', [file(fx(start))]))
  assert.equal(legacy['EURUSD-60'].rows, 5)
  assert.equal(calls, 0)
})

test('Restored and personal markets coexist without silently changing a saved source', async (t) => {
  await setup(t)
  const feed = {
    first: start,
    cursor: start,
    rows: 1,
    days: { [start / day]: [start, start, 1] },
    finished: true,
  }
  const replayArchive = {
    'MNQ-1': feed,
    'MES-1': feed,
    'EURGBP-60': { ...feed, recoveryOnly: true },
  }
  window.webkit.messageHandlers.history.postMessage = () =>
    JSON.stringify({ personalHistory: true, replayArchive })
  let personal = false
  const index = await catalogue(() => {
    personal = true
  })
  assert.equal(personal, true)
  assert.equal(index['EURGBP-60'].recoveryOnly, true)
  assert.equal(available(index, 'pair-1').size, 1)
  assert.equal(available(index, 'pair-lse-1').size, 0)
  await assert.rejects(importPersonalMarket(index, 'EURGBP', [file(fx(start))]), /restored/)
  await importPersonalMarket(index, 'EURUSD', [file(fx(start))])
  assert.equal((await catalogue())['EURUSD-60'].rows, 1)
  replayArchive['NQ-1'] = feed
  await assert.rejects(catalogue(), /ReplayArchive/)
  delete replayArchive['NQ-1']
  replayArchive['EURUSD-60'] = feed
  await assert.rejects(catalogue(), /ReplayArchive/)
})

test('a damaged CSV index reserves its symbol even with matching dates in ReplayArchive', async (t) => {
  const { index, path } = await setup(t)
  await importPersonalMarket(index, 'EURUSD', [file(fx(start))])
  const fileName = join(path('EURUSD'), 'index.json')
  const feed = { first: start, cursor: start, rows: 1, days: { [start / day]: [start, start, 1] } }
  const replayArchive = { 'EURUSD-60': feed, 'MNQ-1': feed, 'MES-1': feed }
  window.webkit.messageHandlers.history.postMessage = () =>
    JSON.stringify({ personalHistory: true, replayArchive })
  for (const damaged of ['', '{', '{}']) {
    writeFileSync(fileName, damaged)
    const result = await catalogue()
    assert.equal(result['EURUSD-60'], undefined)
    assert.equal(available(result, 'EURUSD-60').size, 0)
    assert.match(personalMarketError('EURUSD'), /Could not open/)
    assert.equal(available(result, 'pair-1').size, 1)
    assert.equal(readFileSync(fileName, 'utf8'), damaged)
  }
})
