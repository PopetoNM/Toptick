import { afterBucket, bucket } from './engine.js'
import { isExtra } from './markets.js'
import {
  priceGrid,
  profileGrid,
  profileLevels,
  profileResolution,
  profileSlices,
  sessionRange,
  sierraMethod,
  singlePrints,
  touchBlock,
  valueArea,
} from './orderflow.js'

export const flowDefaults = {
  vp: true,
  tpo: true,
  scope: 'eth',
  mergeDays: 3,
  mode: 'split',
  method: 'legacy',
  tpoLayout: 'merged',
  placement: 'right',
  theme: 'aqua',
  width: 22,
  opacity: 78,
  layout: 'rows',
  rows: 56,
  area: 70,
  block: 30,
  balance: 2,
  showVAH: true,
  showPOC: true,
  showVAL: true,
  priorRth: false,
  developing: true,
  labels: true,
  ib: true,
  singles: false,
  letters: true,
  values: false,
  shade: false,
  hideManual: true,
}
export function liveOptions(symbol, saved) {
  const opts = { ...flowDefaults, ...saved }
  if (!Number.isInteger(opts.mergeDays) || opts.mergeDays < 2 || opts.mergeDays > 15)
    opts.mergeDays = flowDefaults.mergeDays
  if (isExtra(symbol)) {
    if (['eth', 'rth', 'overnight', 'composite', 'year'].includes(opts.scope)) opts.scope = 'utc'
    opts.method = 'legacy'
    opts.priorRth = false
    if (opts.mode === 'delta') opts.mode = 'total'
  } else if (opts.scope === 'utc') opts.scope = 'eth'
  return opts
}
// Apply only the study inputs. Preserve placement, colors,
// and drawing visibility. Existing saves opt in explicitly via the preset.
export function sessionPreset(symbol, scope = 'rth') {
  if (isExtra(symbol)) return {}
  return {
    vp: true,
    tpo: true,
    mode: 'total',
    method: 'sierra',
    scope,
    ...(scope === 'composite' ? { mergeDays: flowDefaults.mergeDays } : {}),
    priorRth: true,
    layout: 'ticks',
    rows: symbol === 'MES' ? 4 : 8,
    block: 30,
    balance: 2,
    area: 70,
    tpoLayout: 'merged',
    letters: true,
    ib: true,
    singles: true,
    developing: true,
    showPOC: true,
    showVAH: true,
    showVAL: true,
  }
}
export const liveSettings = (s, symbol) => liveOptions(symbol, s.orderFlow?.[symbol])
export const liveEnabled = (s, symbol) =>
  !!(s.orderFlow?.[symbol]?.vp || s.orderFlow?.[symbol]?.tpo)
export function liveRange(scope, now, base, tf, visible, symbol) {
  const end = Math.floor(now) + base
  if (scope === 'visible') {
    if (!visible) return null
    return { start: visible.start, end: Math.min(end, afterBucket(visible.last, tf, symbol)) }
  }
  if (scope === 'candle') return { start: bucket(now, tf, symbol), end }
  if (scope === 'hour' || scope === 'four')
    return { start: end - (scope === 'hour' ? 3600 : 14400), end }
  return sessionRange(now, scope, end, symbol)
}

function distribution(rows, field, opts, time, grid) {
  const area = valueArea(
    rows.map((r) => r[field]),
    opts.area,
    time,
    opts.method,
  )
  if (!area) return null
  const peak = rows[area.poc]
  return {
    ...area,
    ...profileLevels(rows, area, grid, opts.method),
    max: peak[field],
  }
}
// One pass produces both distributions on a common tick grid. Append new
// prints only. A changed origin, bin size, time block, rewind or source
// replacement must rebuild the bins instead of retaining stale contributions.
export function createLiveProfile(symbol = 'MNQ') {
  const grid = priceGrid(symbol)
  const extra = isExtra(symbol)
  let prior
  return (sources, range, opts) => {
    const clear = () => {
      prior = null
      return null
    }
    if (!range || range.start >= range.end) return clear()
    const { start } = range
    const parts = profileSlices(sources, range)
    if (!parts.length) return clear()
    const key = [
      start,
      opts.layout,
      opts.rows,
      opts.block,
      opts.balance,
      sierraMethod(opts.method),
    ].join('/')
    const compatible =
      prior &&
      prior.key === key &&
      prior.parts.length <= parts.length &&
      prior.parts.every((last, i) => {
        const p = parts[i]
        return (
          last.data === p.data &&
          last.step === p.step &&
          last.from === p.from &&
          (i === prior.parts.length - 1 ? p.to >= last.to : p.to === last.to)
        )
      })
    const skip = parts.map((p, i) => (compatible ? (prior.parts[i]?.to ?? p.from) : p.from))
    if (
      compatible &&
      parts.every((p, i) => skip[i] === p.to) &&
      prior.area === opts.area &&
      prior.method === opts.method
    )
      return prior.result
    let lo = compatible ? prior.lo : Infinity,
      hi = compatible ? prior.hi : -Infinity
    for (const [k, p] of parts.entries())
      for (let i = skip[k]; i < p.to; i += 6) {
        lo = Math.min(lo, grid.fromRaw(p.data[i + 3]))
        hi = Math.max(hi, grid.fromRaw(p.data[i + 2]))
      }
    const { base, stride, aligned, adjusted, length } = profileGrid(lo, hi, opts)
    const single = !extra && parts.length === 1 && parts[0].to - parts[0].from === 6
    const append =
      compatible &&
      prior.stride === stride &&
      (aligned || prior.lo === lo) &&
      prior.single === single
    const rolling = append
      ? { ...prior.rolling }
      : { volume: 0, up: 0, ibHigh: -Infinity, ibLow: Infinity, weighted: 0 }
    // Prepend whole rows on aligned new lows. Copy touched rows only so
    // previous results stay valid for the ladder while the chart advances.
    const shift = append ? (prior.base - base) / stride : 0
    const old = append ? prior.result.rows : []
    const rows = Array.from({ length }, (_, i) => {
      const tick = base + i * stride
      const high = grid.price(Math.min(aligned ? Infinity : hi, tick + stride - 1))
      const last = old[i - shift]
      if (last) return last.high === high ? last : { ...last, high }
      return {
        low: grid.price(tick),
        high,
        volume: 0,
        up: 0,
        blocks: 0,
        lastBlock: -1,
        letters: '',
        periods: [],
      }
    })
    const duration = opts.block * 60
    for (const [k, { data, from, to }] of parts.entries()) {
      for (let i = append ? skip[k] : from; i < to; i += 6) {
        const l = grid.fromRaw(data[i + 3]),
          h = grid.fromRaw(data[i + 2]),
          v = data[i + 5]
        const positive = single ? data[i + 4] > data[i + 1] : data[i + 4] >= data[i + 1]
        const block = Math.floor((data[i] - start) / duration)
        const a = l - base,
          z = h - base
        const perTick = v / (z - a + 1)
        rolling.volume += v
        if (positive) rolling.up += v
        rolling.weighted += (data[i + 2] + data[i + 3] + data[i + 4]) * v
        if (block < opts.balance) {
          rolling.ibHigh = Math.max(rolling.ibHigh, h)
          rolling.ibLow = Math.min(rolling.ibLow, l)
        }
        for (let j = Math.floor(a / stride); j <= Math.floor(z / stride); j++) {
          const previous = old[j - shift]
          if (previous === rows[j]) rows[j] = { ...previous }
          const row = rows[j]
          const share = perTick * (Math.min(z + 1, (j + 1) * stride) - Math.max(a, j * stride))
          row.volume += share
          if (positive) row.up += share
          if (row.lastBlock !== block && previous?.periods === row.periods)
            row.periods = row.periods.slice()
          if (touchBlock(row, block)) row.blocks++
        }
      }
    }
    const { volume, up, weighted, ibLow, ibHigh } = rolling
    const first = parts[0],
      last = parts.at(-1)
    const result = {
      symbol,
      rows,
      volume,
      up,
      delta: extra ? null : 2 * up - volume,
      vwap: volume ? weighted / 300 / volume : null,
      ib: ibLow <= ibHigh ? [grid.price(ibLow), grid.price(ibHigh)] : null,
      singles: singlePrints(rows, opts.method),
      stride,
      adjusted,
      start,
      lo: grid.price(lo),
      hi: grid.price(hi),
      first: first.data[first.from],
      last: last.data[last.to - 6],
      latestBlock: Math.floor((last.data[last.to - 6] - start) / duration),
      close: grid.price(grid.fromRaw(last.data[last.to - 2])),
      resolution: profileResolution(parts),
      vp: distribution(rows, 'volume', opts, false, grid),
      tpo: distribution(rows, 'blocks', opts, true, grid),
    }
    prior = {
      key,
      parts,
      hi,
      lo,
      base,
      rolling,
      single,
      result,
      area: opts.area,
      method: opts.method,
      stride,
    }
    return result
  }
}
