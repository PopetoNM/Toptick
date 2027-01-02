import test from 'node:test'
import assert from 'node:assert/strict'
import {
  tradePath,
  reelData,
  previewTime,
  progressAt,
  musicSamples,
  musicWav,
} from '../src/trade-reel.js'
const t = {
  symbol: 'MNQ',
  start: 120,
  end: 360,
  entry: 155.25,
  exit: 153,
  qty: 3,
  net: 10.75,
  dir: -1,
}
const row = (price, i) => [i * 60, price * 100, price * 100, price * 100, price * 100, 10]
const bars = [150, 151, 154, 158, 159, 153, 149].flatMap(row)
test('chart uses journal OHLC buckets, exact recorded fills and no future candles', () => {
  const d = reelData(t, bars)
  assert.equal(d.mode, 'Replay')
  assert.equal(d.duration, '4m')
  assert.equal(d.entryIndex, 2)
  assert.equal(d.inPrice, 155.25)
  assert.equal(d.outPrice, 153)
  assert.deepEqual(
    d.candles.map((c) => c.close),
    [150, 151, 154, 158, 159, 153, 149],
  )
  assert.deepEqual(d, reelData(t, [...bars, ...row(-900, 7)]))
  assert.throws(() => tradePath({ ...t, entry: NaN }, bars))
  const slow = reelData(t, [...bars, ...row(1000, 7)], 60, 300)
  assert.deepEqual(
    slow.candles.map((c) => [c.open, c.high, c.low, c.close]),
    [
      [150, 159, 150, 159],
      [153, 153, 149, 149],
    ],
  )
})
test('same bar keeps the candle and stale or missing records use only fills', () => {
  const data = tradePath({ ...t, end: t.start, exit: t.entry }, bars)
  assert.equal(data.mode, 'Same bar')
  assert.equal(data.candles.length, 3)
  assert.equal(data.entryIndex, 2)
  for (const bad of [null, bars.slice(0, -6), [NaN], bars.map((v, i) => (i === 22 ? NaN : v))])
    assert.equal(tradePath(t, bad).mode, 'Fills only')
  assert.throws(() => reelData({ ...t, end: 0 }, bars))
})
test('paired replay can use the last visible mark without reaching ahead', () => {
  const d = tradePath({ ...t, start: 121, end: 361, journal: { source: 'pair-1' } }, bars, 1)
  assert.equal(d.mode, 'Replay')
  assert.equal(d.candles.at(-1).time, 360)
  assert.equal(
    tradePath({ ...t, end: 900, journal: { source: 'pair-1' } }, bars, 1).mode,
    'Fills only',
  )
})
test('long chart paths preserve highs and lows at bounded cost', () => {
  const input = Array.from({ length: 5010 }, (_, i) =>
    i === 202 ? 400 : i === 203 ? 10 : 99,
  ).flatMap(row)
  const { candles } = tradePath({ ...t, start: 0, end: 5000 * 60 }, input)
  assert.ok(candles.length <= 110)
  assert.ok(candles.every((v, i) => !i || v.time > candles[i - 1].time))
  assert.equal(Math.max(...candles.map((c) => c.high)), 400)
  assert.equal(Math.min(...candles.map((c) => c.low)), 10)
})
test('video labels distinguish contracts, FX, crypto and signed P&L', () => {
  const data = reelData(t, bars)
  assert.equal(data.direction, 'SHORT')
  assert.equal(data.quantity, '3 contracts')
  assert.equal(data.cash, '+$10.75')
  assert.match(data.time, / ET$/)
  const fx = reelData({ ...t, symbol: 'EURUSD', entry: 1.02125, net: -90.16 })
  assert.equal(fx.entry, '1.02125')
  assert.equal(fx.cash, '−$90.16')
  assert.equal(fx.quantity, '3,000 EUR')
  const btc = reelData({ ...t, symbol: 'BTCUSDT' })
  assert.equal(btc.quantity, '0.03 BTC')
  assert.match(btc.time, / UTC$/)
})
test('the animation introduces entry before exit, then reveals net', () => {
  assert.equal(progressAt(0.1, 0.21).entry, 0)
  assert.deepEqual(progressAt(0.72, 0.21), { entry: 1, exit: 0, result: 0, line: 1 })
  assert.deepEqual(progressAt(1, 0.21), { entry: 1, exit: 1, result: 1, line: 1 })
})
test('trimming an audio track adjusts the rendered waveform and exports stereo PCM', () => {
  const track = {
    sampleRate: 100,
    numberOfChannels: 2,
    getChannelData: (i) => Float32Array.from({ length: 1000 }, (_, k) => ((i ? 1 : -1) * k) / 1000),
  }
  const a = musicSamples(track, 6, 0.6),
    b = musicSamples(track, 6, 0.6, 44100, 1.5)
  assert.equal(a.left.length, 6 * 44100)
  assert.ok(a.left.some((n) => Math.abs(n) > 0.1))
  assert.notEqual(a.left[30000], b.left[30000])
  assert.ok(a.right.some((n, i) => n !== a.left[i]))
  assert.ok(Math.abs(a.left.at(-1)) < 0.001)
  const wav = Buffer.from(musicWav(a))
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(40), wav.length - 44)
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt32LE(24), 44100)
  assert.equal(wav.readInt16LE(44), 0)
})
test('short mono imports loop to the chosen duration and respect volume', () => {
  const track = {
    sampleRate: 100,
    numberOfChannels: 1,
    getChannelData: () => Float32Array.of(0.5, -0.5),
  }
  const { left, right } = musicSamples(track, 2, 0.5, 100)
  assert.deepEqual(left, right)
  assert.equal(left[0], 0)
  assert.equal(left[100], 0.25)
  assert.equal(left[101], -0.25)
  assert.ok(musicSamples(track, 2, 0, 100).left.every((n) => n === 0))
})

import { editShot } from '../src/reel-paint.js'
test('car cut points stay on music beats with all four models visible', () => {
  for (const duration of [6, 9, 12])
    for (const bpm of [0, 79, 115, 128, 160, 197]) {
      const seen = new Set()
      for (let i = 0; i < duration * 24; i++) {
        const p = i / (duration * 24 - 1)
        const { index, local } = editShot(p, duration, bpm, 4)
        if (bpm && !seen.has(index)) {
          const beat = (p * duration * bpm) / 60
          assert.ok(beat - Math.floor(beat) < bpm / 60 / 23)
        }
        assert.ok(local >= 0 && local <= 1)
        seen.add(index)
      }
      assert.deepEqual([...seen], [0, 1, 2, 3])
    }
})
test('trimmed music keeps the nearest edit transition in sync', () => {
  const offset = 0.17,
    bpm = 120,
    duration = 6
  const t = 1.5 - offset
  assert.equal(editShot((t - 0.01) / duration, duration, bpm, 4, offset).index, 0)
  assert.equal(editShot((t + 0.01) / duration, duration, bpm, 4, offset).index, 1)
})
test('a saved seven-minute interval wins even for a trade closed on its opening bar', () => {
  const trade = { ...t, end: t.start, journal: { tf: 420 } }
  const data = reelData(trade, bars, 60)
  assert.equal(data.step, 420)
  assert.equal(data.interval, '7m')
  assert.equal(data.entryIndex, data.candles.length - 1)
  assert.equal(data.candles.at(-1).close, 154)
  assert.equal(reelData(trade, bars, 60, 60).step, 60)
})
test('entry timeframe survives a full 23-hour seconds replay while rasterization stays bounded', () => {
  const n = 23 * 3600
  const bars = new Int32Array(n * 6)
  for (let i = 0; i < n; i++)
    bars.set([i, 15000, i === 3025 ? 17100 : 15050, i === 2048 ? 13500 : 14950, 15025, 5], 6 * i)
  const data = reelData({ ...t, start: 200, end: n - 1, journal: { tf: 1 } }, bars, 1)
  assert.equal(data.step, 1)
  assert.equal(data.candles.length, n - 200 + 45)
  assert.equal(data.candles[data.entryIndex].time, 200)
  assert.equal(data.candles.at(-1).time, n - 1)
  assert.equal(data.display.length, 700)
  assert.equal(
    data.display.reduce((sum, c) => sum + c.volume, 0),
    data.candles.length * 5,
  )
  assert.equal(data.maxPrice, 171)
  assert.equal(data.minPrice, 135)
  assert.ok(data.display.some((c) => c.high === 171))
  assert.ok(data.display.some((c) => c.low === 135))
})

test('video scrubbing and PNG preview stop on the last exported frame, even when trimmed', () => {
  for (const seconds of [6, 9, 12]) {
    assert.equal(previewTime(0, seconds, 0.5), 0.5)
    assert.equal(previewTime(0.5, seconds, 0.5), 0.5 + seconds / 2)
    assert.equal(previewTime(1, seconds), (seconds * 24 - 1) / 24)
    assert.equal(previewTime(1, seconds, 2), 2 + (seconds * 24 - 1) / 24)
  }
})
test('a trade inside a single candle keeps both prices and the actual duration', () => {
  const d = reelData({ ...t, start: 130, end: 147, journal: { tf: 60 } }, bars, 60)
  assert.equal(d.mode, 'Same bar')
  assert.equal(d.duration, '17s')
  assert.equal(d.interval, '1m')
  assert.equal(d.entryIndex, d.candles.length - 1)
  assert.equal(d.inPrice, t.entry)
  assert.equal(d.outPrice, t.exit)
})
