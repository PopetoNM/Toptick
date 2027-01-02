import {
  amend,
  executableLimit,
  orderExits,
  place,
  round,
  submitEntry,
  tradeValue,
} from './engine.js'
import { cashLabel, formatPrice, market, snapPrice } from './markets.js'

export function levelsFor(p) {
  const entry = p.entry ?? p.limit ?? p.stopEntry
  if (p.entry != null) return { entry, stop: p.stop, target: p.target }
  return { entry, ...orderExits(p) }
}

// A moved entry carries relative distances. Explicit price edits stay pinned.
// Bracket prices on an open position are absolute and can lock in profits.
export function reviseLevels(account, mark, values, time = account.lastBarTime) {
  const { entry, stop, target } = values
  if (account.open) return amend(account, mark, stop ?? 0, target ?? 0)
  const p = account.pending
  if (!p || (p.limit == null && p.stopEntry == null)) throw Error('There is no working entry.')
  const snap = (v) => snapPrice(p.symbol, v)
  if (
    ![entry, stop ?? 0, target ?? 0].every((v) => Number.isFinite(v) && v >= 0 && snap(v) === v) ||
    !entry
  )
    throw Error('Use valid price increments.')
  if (p.stopEntry != null && (entry - mark) * p.dir <= 0)
    throw Error('A buy stop must be above market and a sell stop below it.')
  const sl = stop ? snap((entry - stop) * p.dir) : 0
  const tp = target ? snap((target - entry) * p.dir) : 0
  if (sl < 0 || tp < 0 || (stop && !sl) || (target && !tp))
    throw Error('Set stop and target on the correct sides of the entry.')
  const next = { ...p, [p.limit != null ? 'limit' : 'stopEntry']: entry, sl, tp }
  // An unchanged distance is still relative, even when the entry itself moves.
  if (sl !== p.sl) next.fixedSL = !!sl
  if (tp !== p.tp) next.fixedTP = !!tp
  const draft = { ...account, pending: null }
  if (entry !== p.limit && executableLimit(next, mark)) {
    submitEntry(draft, next, mark, time)
    Object.assign(account, draft)
  } else {
    place(draft, next)
    account.pending = draft.pending
  }
}

// A weighted fill may fall between ticks. Use the first tradable price that
// covers the remaining cost basis, including rounding from partial closes.
function breakEvenPrice(p, mark) {
  if (
    !Number.isFinite(p?.entry) ||
    p.entry <= 0 ||
    p.exitNext ||
    !Number.isFinite(mark) ||
    mark <= 0
  )
    return null
  const { symbol, dir, entry } = p
  let price = snapPrice(symbol, entry)
  if (tradeValue(p, price) < 0) price = snapPrice(symbol, price + dir * market(symbol).tick)
  return price > 0 && (mark - price) * dir > 0 ? price : null
}

export function isBreakEven(p, stop, mark) {
  return stop != null && stop === breakEvenPrice(p, mark)
}

export function previewLevel(p, key, price, mark) {
  if (key === 'entry') {
    if (p.entry != null) throw Error('Filled entries cannot move.')
    return { entry: price, ...orderExits(p, price) }
  }
  if (
    key === 'stop' &&
    p.entry != null &&
    Number.isFinite(price) &&
    price > 0 &&
    snapPrice(p.symbol, price) === price &&
    (mark - price) * p.dir > 0 &&
    Math.abs(price - p.entry) <= market(p.symbol).tick + 4 * Number.EPSILON * price
  )
    price = breakEvenPrice(p, mark) ?? price
  return { ...levelsFor(p), [key]: price }
}

export function spreadLabels(rows, height) {
  const gap = Math.min(26, Math.max(0, (height - 24) / Math.max(1, rows.length - 1)))
  let top = 12
  return rows
    .sort((a, b) => a.y - b.y)
    .map((r, i) => {
      const center = Math.max(top, Math.min(height - 12 - (rows.length - 1 - i) * gap, r.y))
      top = center + gap
      return { ...r, center }
    })
}

const button = (action, label, content, drag = '') =>
  `<button type="button" data-trade="${action}" title="${label}" aria-label="${label}" ${drag ? 'data-move="' + drag + '"' : ''}>${content}</button>`
const reverse =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h12l-3-3M14 11H2l3 3"/></svg>'

const pnlTitles = {
  projected: 'Hypothetical gross P&amp;L at the current mark if filled at this price',
  unrealized: 'Unrealized P&amp;L before fees',
  exit: 'P&amp;L before fees',
}

function netAtStop({ symbol, qty }, gross, fee) {
  const fees = 2 * round(qty * fee, symbol)
  const net = round(gross - fees, symbol)
  return ` · Net if filled here ${cashLabel(symbol, net)} after ${cashLabel(symbol, fees)} round-trip fees`
}

export function mountOrderLevels(el, symbol, api, yAt, priceAt, preview) {
  const layer = document.createElement('div')
  layer.className = 'trade-levels'
  if (api.readOnly) layer.inert = true
  layer.hidden = true
  el.append(layer)
  const spec = market(symbol)
  const current = () => api.state().account.open || api.state().account.pending
  const titles = { entry: 'Entry', stop: 'Stop loss', target: 'Take profit' }
  let drag, rendered, previous, paint, mark
  function render(width, height, last, reserve, latestX) {
    const p = current()
    mark = last
    if (drag && (drag.p !== p || !width || !height || !Number.isFinite(last))) {
      drag = null
      preview?.(null)
    }
    if (!p || p.symbol !== symbol || !width || !height || !Number.isFinite(last)) {
      layer.hidden = true
      rendered = null
      return
    }
    const open = p.entry != null
    const levels = drag?.values || levelsFor(p)
    if (levels.entry == null) {
      layer.hidden = true
      return
    }
    const rows = spreadLabels(
      Object.entries(levels)
        .filter(([, v]) => v != null)
        .map(([key, v]) => ({ key, v, y: yAt(v) }))
        .filter((r) => Number.isFinite(r.y)),
      height,
    )
    if (!rows.length) return (layer.hidden = true)
    layer.hidden = false
    rendered = p
    paint = () => render(width, height, last, reserve, latestX)
    const room = open ? 255 : 340
    const inset = Math.min(Math.max(0, width - room), Math.round((width * reserve) / 100))
    // Leave the developing candle clear when the right margin is too
    // narrow for a bracket. Keep the handle under the cursor during edits.
    const available = width - inset
    const right =
      latestX > room && latestX < available && available - latestX < room - 20
        ? Math.round(latestX)
        : available
    layer.style.width = right + 'px'
    layer.style.height = height + 'px'
    layer.classList.toggle('tight', right < (open ? 285 : 340))
    layer.classList.toggle('micro', right < (open ? 196 : 240))
    layer.classList.toggle('mini', right < 130)
    const side = p.dir > 0 ? 'Long' : 'Short'
    const qty = spec.kind === 'future' ? p.qty : Number((p.qty * spec.size).toFixed(2))
    const entry = open ? side : p.dir > 0 ? 'Buy' : 'Sell'
    const kind = p.limit != null ? 'Limit' : 'Stop'
    const position = open ? p : { symbol, qty: p.qty, dir: p.dir, entry: levels.entry }
    const { hidePL: hidden, account } = api.state()
    const missing = (key, text) =>
      !levels[key] && !p.exitNext
        ? button('edit', 'Click to edit or drag to add ' + titles[key].toLowerCase(), text, key)
        : ''
    const html = rows
      .map(({ key, v, center, y }) => {
        const isEntry = key === 'entry'
        const price = formatPrice(symbol, v)
        const working = isEntry && !open
        const be = key === 'stop' && isBreakEven(p, v, last)
        const type = working ? 'projected' : isEntry ? 'unrealized' : 'exit'
        const value = tradeValue(position, isEntry ? last : v)
        const pnl = hidden ? '•••' : (value > 0 ? '+' : '') + cashLabel(symbol, value)
        const cls = isEntry ? (p.dir > 0 ? 'long' : 'short') : key
        const edge = y < 0 ? '↑ ' : y > height ? '↓ ' : ''
        const tag = isEntry ? entry + ' ' + qty : key === 'target' ? 'TP' : be ? 'BE' : 'SL'
        const name = working ? tag + ' ' + kind : be ? 'Break-even stop' : titles[key]
        const title =
          `${name} · ${price} · ${pnlTitles[type]} · ${pnl}` +
          (be && !hidden ? netAtStop(p, value, account.r.fee) : '')
        const tone = working || be || hidden || !value ? '' : value < 0 ? 'negative' : 'positive'
        const label =
          `<b>${edge}${tag}</b>` +
          (working ? `<em>${kind} ${price}</em>` : '') +
          `<span data-pnl="${type}" class="${tone}">${working ? 'If filled ' : ''}${pnl}${be ? ' gross' : ''}</span>` +
          (edge && !working ? '<em>' + price + '</em>' : '')
        const grip = !isEntry || !open ? key : ''
        const controls = isEntry
          ? missing('target', 'TP') +
            missing('stop', 'SL') +
            (open ? button('reverse', 'Reverse position at market', reverse) : '') +
            button('close', open ? 'Close position at market' : 'Cancel order', '×')
          : button('remove-' + key, 'Remove ' + titles[key].toLowerCase(), '×')
        // Only displaced rows need a leader, ending exactly on their price line.
        const dy = Math.round(y - center)
        const leader =
          !edge && Math.abs(dy) > 1
            ? `<svg class="trade-leader" aria-hidden="true"><path d="M0 0 L10 ${dy}h5"/></svg>`
            : ''
        return `<div class="trade-row ${cls}${drag?.values && drag.key === key ? ' adjusting' : ''}" data-price="${v}" data-level="${key}"${be ? ' data-be="true"' : ''} style="top:${center}px">${button('edit', title + (grip ? ' · Drag to adjust' : ''), label, grip)}${controls}${leader}</div>`
      })
      .join('')
    if (html !== previous) {
      previous = html
      layer.innerHTML = html
    }
  }
  // Keep the layer focused while dragging even when the preview redraws a label.
  layer.tabIndex = -1
  layer.onkeydown = (e) => {
    if (drag) {
      e.stopPropagation()
      if (e.key === 'Escape') cancel()
    } else if (e.target.closest('button') && [' ', 'Enter'].includes(e.key)) {
      e.stopPropagation()
    }
  }
  layer.ondblclick = (e) => e.stopPropagation()
  layer.oncontextmenu = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  let suppressClick = false
  layer.onclick = (e) => {
    const name = e.target.closest('button')?.dataset.trade
    if (suppressClick && e.detail) return
    if (name && rendered && rendered === current()) api.orderAction(name, rendered)
  }
  layer.onpointerdown = (e) => {
    suppressClick = false
    if (e.button || drag || !rendered || rendered !== current()) return
    const key = e.target.closest('button')?.dataset.move
    api.pause()
    if (!key) return
    e.preventDefault()
    layer.focus({ preventScroll: true })
    const price = levelsFor(rendered)[key]
    const rect = layer.getBoundingClientRect()
    const anchor = price == null ? null : yAt(price)
    const offset =
      Number.isFinite(anchor) && anchor >= 0 && anchor <= rect.height
        ? anchor - (e.clientY - rect.top)
        : 0
    drag = { id: e.pointerId, key, p: rendered, start: e.clientY, offset }
    if (e.isTrusted) layer.setPointerCapture(e.pointerId)
  }
  function move(e) {
    if (!drag || drag.id !== e.pointerId || (!drag.values && Math.abs(e.clientY - drag.start) < 3))
      return
    const rect = layer.getBoundingClientRect()
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top + drag.offset))
    const value = priceAt(y)
    if (!Number.isFinite(value)) return
    suppressClick = true
    drag.values = previewLevel(drag.p, drag.key, snapPrice(symbol, value), mark)
    const be = drag.key === 'stop' && isBreakEven(drag.p, drag.values.stop, mark)
    preview?.({ key: drag.key, values: drag.values, x: e.clientX - rect.left, be })
    paint()
  }
  layer.onpointermove = move
  function cancel() {
    if (!drag) return
    suppressClick = true
    drag = null
    layer.blur()
    preview?.(null)
    paint()
  }
  layer.onpointercancel = layer.onlostpointercapture = layer.onblur = cancel
  layer.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return
    move(e)
    if (!drag) return
    const { p, values } = drag
    drag = null
    layer.blur()
    preview?.(null)
    if (current() === p) {
      suppressClick = true
      api.orderAction(values ? 'move' : 'edit', p, values)
    }
    paint()
  }
  return render
}
