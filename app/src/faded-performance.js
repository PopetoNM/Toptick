import { defaults, round, tradeValue } from './engine.js'
import { market, marketSymbols, cashLabel, pointValue } from './markets.js'
import { positionSizing } from './position-view.js'

// Drawings allow fractional lots. Convert their risk budget to the same whole
// order units used by the simulator, independently for each skipped plan.
export function fadedSize(drawing, account, risk) {
  const { riskCash } = positionSizing(drawing, account)
  const units = Math.floor(riskCash / (risk * pointValue(drawing.symbol)) + 1e-9)
  const limit = account.r?.max ?? defaults.max
  return {
    qty: Math.max(1, Math.min(limit, units)),
    fee: account.r?.fee ?? 0,
  }
}

export function fadedEstimate(plan, outcome, item) {
  if (outcome?.state !== 'tp' && outcome?.state !== 'sl') return null
  const { symbol, entry, dir, estimate } = plan
  const { qty, fee } = estimate ?? { qty: 1, fee: item.account?.r?.fee ?? 0 }
  if (
    !marketSymbols.includes(symbol) ||
    !Number.isSafeInteger(qty) ||
    qty < 1 ||
    !Number.isFinite(fee) ||
    fee < 0
  )
    return null
  const exit = outcome.openExit ?? (outcome.state === 'tp' ? plan.target : plan.stop)
  const gross = tradeValue({ symbol, entry, dir, qty }, exit)
  const net = round(gross - 2 * round(qty * fee, symbol), symbol)
  return Number.isFinite(net) ? { symbol, qty, net, legacy: !estimate } : null
}

// Do not mix quote currencies or pass these rows into account analytics.
export function fadedStats(estimates) {
  const resolved = estimates.filter(Boolean)
  const wins = resolved.filter((row) => row.net > 0).length
  const losses = resolved.filter((row) => row.net < 0).length
  const totals = []
  for (const rows of Map.groupBy(resolved, (row) => market(row.symbol).quote).values()) {
    const { symbol } = rows[0]
    const gains = round(
      rows.reduce((sum, row) => sum + Math.max(0, row.net), 0),
      symbol,
    )
    const avoided = round(
      rows.reduce((sum, row) => sum + Math.max(0, -row.net), 0),
      symbol,
    )
    totals.push({ symbol, gains, avoided, net: round(gains - avoided, symbol) })
  }
  return {
    wins,
    losses,
    flat: resolved.length - wins - losses,
    rate: resolved.length ? (100 * wins) / resolved.length : null,
    excluded: estimates.length - resolved.length,
    legacy: resolved.filter((row) => row.legacy).length,
    totals,
  }
}

export function fadedSummary(estimates, hidden) {
  const { wins, losses, flat, rate, excluded, legacy, totals } = fadedStats(estimates)
  const amount = (key) =>
    totals
      .map(({ symbol, ...values }) => {
        if (hidden) return '••••'
        const value = values[key]
        const tone = key !== 'net' || !value ? '' : value > 0 ? 'gain' : 'loss'
        return `<span class="${tone}">${key === 'net' && value > 0 ? '+' : ''}${cashLabel(symbol, value)}</span>`
      })
      .join('<br>') || '—'
  const captions = [
    rate == null
      ? 'No confirmed TP or SL yet'
      : `${wins}W · ${losses}L` + (flat ? ` · ${flat} flat` : ''),
    excluded && `${excluded} excluded`,
    hidden ? 'P&L hidden' : 'Estimates after fees',
    legacy &&
      (legacy === 1 ? '1 older setup uses 1 unit' : `${legacy} older setups use 1 unit each`),
  ].filter(Boolean)
  return `<div class="jt-metrics">
    <div>Faded win rate<strong data-faded-rate>${rate == null ? '—' : rate.toFixed(1) + '%'}</strong></div>
    <div>Missed gains<strong>${amount('gains')}</strong></div>
    <div>Avoided losses<strong>${amount('avoided')}</strong></div>
    <div>Net P&L if taken<strong data-faded-net>${amount('net')}</strong></div>
  </div>
  <div class="jt-basis">${captions.join(' · ')}</div>`
}
