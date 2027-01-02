import { bucket, clock, date, series } from './engine.js'
import { cashLabel, formatPrice, isExtra, providerCredit, market, sourceZone } from './markets.js'
import { label } from './chart.js'
import { reviewBounds, reviewFrame } from './journal-charts.js'
import { quantity } from './session-insights.js'

export const formats = { square: [1080, 1080], story: [1080, 1920], wide: [1920, 1080] }
export const fps = 24

// At the end of a looped video, seeking to its duration jumps to frame zero.
export function previewTime(fraction, seconds, offset = 0) {
  return offset + Math.min(fraction * seconds, seconds - 1 / fps)
}

// Use the very same trading-day buckets, price scales and cutoff as the journal.
// No interpolation between the entry and exit when candle data is missing.
export function tradePath(t, bars, base = 60, frame) {
  if (![t.entry, t.exit].every(Number.isFinite)) throw Error('Missing fill price.')
  const bounds = bars?.length && bars.length % 6 === 0 ? reviewBounds(t, base, bars) : null
  const fallback = {
    mode: t.start === t.end ? 'Same bar' : 'Fills only',
    candles: [],
    entryIndex: 0,
  }
  if (!bounds) return fallback
  const saved = t.journal?.tf
  const step = Math.max(
    base,
    frame || (Number.isSafeInteger(saved) && saved >= base ? saved : reviewFrame(t, base)),
  )
  // There can never be more candles than underlying source records. Include
  // enough earlier rows for context without sacrificing long 1-second trades.
  const sourceCount = bounds.last - bounds.first + 1
  const rows = series(bars, t.end, step, sourceCount + 45, t.symbol)
  const first = rows.findIndex((c) => c.time === bucket(bounds.entryBar, step, t.symbol))
  if (first < 0 || !rows.every((c) => [c.open, c.high, c.low, c.close].every(Number.isFinite)))
    return fallback
  const pre = Math.min(first, Math.max(14, Math.min(45, Math.round((rows.length - first) * 1.25))))
  const candles = rows.slice(first - pre)
  return {
    mode: bounds.first === bounds.last ? 'Same bar' : 'Replay',
    candles,
    entryIndex: pre,
    step,
    interval: label(step),
  }
}
// Reduce only at rasterization time. Where several candles share a pixel
// preserve the full wick range. Fill markers use original candle positions.
export function displayCandles(rows, columns = 700) {
  if (rows.length <= columns) return rows
  const output = []
  for (let i = 0; i < rows.length; i++) {
    const c = rows[i]
    const x = Math.round((i * (columns - 1)) / (rows.length - 1))
    const previous = output[x]
    if (!previous) output[x] = { ...c }
    else {
      previous.high = Math.max(previous.high, c.high)
      previous.low = Math.min(previous.low, c.low)
      previous.close = c.close
      previous.volume += c.volume
    }
  }
  return output
}

export function elapsed(seconds) {
  const s = Math.floor(seconds % 60),
    m = Math.floor(seconds / 60) % 60,
    h = Math.floor(seconds / 3600)
  return [h && h + 'h', m && m + 'm', !h && s && s + 's'].filter(Boolean).join(' ') || '0s'
}

export function reelData(t, bars, base, frame) {
  if (
    !t ||
    ![t.start, t.end, t.entry, t.exit, t.qty, t.net].every(Number.isFinite) ||
    t.end < t.start ||
    ![1, -1].includes(t.dir)
  )
    throw Error('This trade has no complete execution record.')
  const symbol = t.symbol
  const path = tradePath(t, bars, base, frame)
  const display = displayCandles(path.candles)
  let minPrice = Math.min(t.entry, t.exit),
    maxPrice = Math.max(t.entry, t.exit)
  for (const c of path.candles) {
    minPrice = Math.min(minPrice, c.low)
    maxPrice = Math.max(maxPrice, c.high)
  }
  return {
    ...path,
    credit: providerCredit(t.journal?.source),
    display,
    minPrice,
    maxPrice,
    inPrice: t.entry,
    outPrice: t.exit,
    duration: elapsed(t.end - t.start),
    stamp: new Date(t.end * 1000).toLocaleDateString('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    symbol: market(symbol).label,
    direction: t.dir > 0 ? 'LONG' : 'SHORT',
    date: date(t.end),
    quantity: isExtra(symbol)
      ? quantity(t)
      : quantity(t) + (t.qty === 1 ? ' contract' : ' contracts'),
    entry: formatPrice(symbol, t.entry),
    exit: formatPrice(symbol, t.exit),
    cash: (t.net > 0 ? '+' : '') + cashLabel(symbol, t.net),
    net: t.net,
    time: clock(t.start) + ' – ' + clock(t.end) + ' ' + sourceZone(symbol),
  }
}

export function progressAt(fraction, entry) {
  const clamp = (x) => Math.max(0, Math.min(x, 1))
  const line = fraction >= 0.72 ? 1 : clamp((fraction - 0.05) / 0.67)
  return {
    line,
    entry: clamp((line - entry) * 14),
    exit: clamp((fraction - 0.72) / 0.06),
    result: clamp((fraction - 0.75) / 0.1),
  }
}

// Preview and export share the exact same trim, stereo conversion, gain and fades.
export function musicSamples(sound, duration, volume, rate = 44100, offset = 0) {
  const count = rate * duration,
    left = new Float32Array(count),
    right = new Float32Array(count)
  const a = sound.getChannelData(0),
    b = sound.getChannelData(Math.min(1, sound.numberOfChannels - 1))
  for (let i = 0; i < count; i++) {
    const t = i / rate,
      k = Math.floor((offset + t) * sound.sampleRate) % a.length
    const gain = Math.min(1, t / 0.045, (duration - t) / 0.35) * volume
    left[i] = a[k] * gain
    right[i] = b[k] * gain
  }
  return { left, right, rate }
}

export function musicWav({ left, right, rate }) {
  const n = left.length * 4,
    view = new DataView(new ArrayBuffer(n + 44))
  const word = (i, s) => [...s].forEach((ch, j) => view.setUint8(i + j, ch.charCodeAt(0)))
  const u32 = (i, v) => view.setUint32(i, v, true),
    u16 = (i, v) => view.setUint16(i, v, true)
  word(0, 'RIFF')
  u32(4, n + 36)
  word(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 2)
  u32(24, rate)
  u32(28, rate * 4)
  u16(32, 4)
  u16(34, 16)
  word(36, 'data')
  u32(40, n)
  const sample = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, sample(left[i]), true)
    view.setInt16(46 + i * 4, sample(right[i]), true)
  }
  return view.buffer
}
