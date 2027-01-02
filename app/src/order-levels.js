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
import { size } from './order.js'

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

// Keep the original index across a drag or an unsorted edit. Each hypothetical
// fill leaves its rounding remainder with the next exit, just like engine.close.
export function projectedExits(p, targets = p.exitTargets ?? []) {
  const { symbol, dir, qty, entry, basis } = p
  const remaining = { symbol, dir, qty, entry, basis }
  const point = market(symbol).size
  const rows = targets
    .map(({ price, qty }, index) => ({ index, qty, v: price }))
    .sort((a, b) => (a.v - b.v) * dir)
  for (const [rank, row] of rows.entries()) {
    row.rank = rank + 1
    // The editor can contain an empty field or an over-allocation mid-edit.
    if (
      !Number.isFinite(row.v) ||
      !Number.isSafeInteger(row.qty) ||
      row.qty < 1 ||
      row.qty > remaining.qty
    ) {
      row.value = NaN
      continue
    }
    const total = tradeValue(remaining, row.v)
    row.value = row.qty === remaining.qty ? total : round((total * row.qty) / remaining.qty, symbol)
    remaining.qty -= row.qty
    remaining.basis = round(row.v * point * remaining.qty - dir * (total - row.value), symbol)
  }
  return { rows, remaining }
}

const button = (action, label, content, drag = '') => {
  const command = action ? `data-trade="${action}"` : 'disabled'
  const grip = drag ? ` data-move="${drag}"` : ''
  const popup = action === 'partials' ? ' aria-haspopup="dialog"' : ''
  return `<button type="button" ${command} title="${label}" aria-label="${label}"${grip}${popup}>${content}</button>`
}
const reverse =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h12l-3-3M14 11H2l3 3"/></svg>'
const partialIcon =
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 12h4m-1-4h5m-1-4h5"/></svg>'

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

// Quote changes rebuild the labels. Restore keyboard focus only on the same
// control of the same order, never on a new limit that reused its index.
function replaceLabels(layer, html, keepFocus) {
  const active = layer.ownerDocument?.activeElement
  let selector
  if (keepFocus && active?.parentElement?.parentElement === layer) {
    const { level, index } = active.parentElement.dataset
    const { trade, move } = active.dataset
    const row = index == null ? `[data-level="${level}"]` : `[data-index="${index}"]`
    selector =
      row + ` [data-trade="${trade}"]` + (move ? `[data-move="${move}"]` : ':not([data-move])')
  }
  layer.innerHTML = html
  if (selector) layer.querySelector(selector)?.focus({ preventScroll: true })
}

export function mountOrderLevels(el, symbol, api, yAt, priceAt, preview) {
  const layer = (el.ownerDocument || document).createElement('div')
  layer.className = 'trade-levels'
  if (api.readOnly) layer.inert = true
  layer.hidden = true
  el.append(layer)
  const extra = market(symbol).kind !== 'future'
  const quantity = (qty) => (extra ? size(symbol, qty) : String(qty))
  const current = () => api.state().account.open || api.state().account.pending
  const titles = { entry: 'Entry', stop: 'Stop loss', target: 'Take profit' }
  let drag, rendered, renderedTargets, previous, paint, mark
  function render(width, height, last, reserve, latestX) {
    const p = current()
    mark = last
    if (
      drag &&
      (drag.p !== p ||
        (drag.key === 'partial' && (drag.targets !== p.exitTargets || p.exitNext)) ||
        !width ||
        !height ||
        !Number.isFinite(last))
    )
      cancel(null, false)
    if (!p || p.symbol !== symbol || !width || !height || !Number.isFinite(last)) {
      layer.hidden = true
      rendered = null
      return
    }
    const open = p.entry != null
    const levels = drag?.key !== 'partial' && drag?.values ? drag.values : levelsFor(p)
    if (levels.entry == null) {
      layer.hidden = true
      return
    }
    let targets = open ? p.exitTargets : null
    if (drag?.key === 'partial' && drag.values) {
      targets = targets.slice()
      targets[drag.index] = { ...targets[drag.index], price: drag.values.target }
    }
    const count = targets?.length || 0
    const editable = open && !p.exitNext && !api.readOnly
    const canSplit = editable && (p.qty > 1 || count > 0)
    const ladder = count ? projectedExits(p, targets) : null
    const remaining = ladder?.remaining ?? p
    const base = Object.entries(levels)
      .filter(([key, v]) => v != null && (key !== 'target' || remaining.qty))
      .map(([key, v]) => ({ key, v, y: yAt(v) }))
      .filter((r) => Number.isFinite(r.y))
    // Keep the bracket operable in short panes. The entry button opens all
    // limits, including any that don't fit as separate 23px hit targets.
    const capacity = Math.max(0, Math.floor(height / 24) - base.length)
    const overflow = Math.max(0, count - capacity)
    if (ladder) {
      for (const row of ladder.rows) {
        if (row.index >= capacity) continue
        const y = yAt(row.v)
        if (Number.isFinite(y)) base.push({ ...row, key: 'partial', y })
      }
    }
    const rows = spreadLabels(base, height)
    if (!rows.length) return (layer.hidden = true)
    layer.hidden = false
    const sameOrder = rendered === p && renderedTargets === p.exitTargets
    rendered = p
    renderedTargets = p.exitTargets
    paint = () => render(width, height, last, reserve, latestX)
    const room = open ? (canSplit ? 295 : 255) : 340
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
    const unitSpace = extra && open ? 55 : 0
    layer.classList.toggle('tight', right < (canSplit ? 350 : open ? 285 : 340) + unitSpace)
    layer.classList.toggle('micro', right < (canSplit ? 265 : open ? 196 : 240) + unitSpace)
    layer.classList.toggle('mini', right < (canSplit ? 155 : 130) + unitSpace)
    const side = p.dir > 0 ? 'Long' : 'Short'
    const qty = quantity(p.qty)
    const entry = open ? side : p.dir > 0 ? 'Buy' : 'Sell'
    const kind = p.limit != null ? 'Limit' : 'Stop'
    const position = open ? p : { symbol, qty: p.qty, dir: p.dir, entry: levels.entry }
    const { hidePL: hidden, account } = api.state()
    const partials = canSplit
      ? button(
          'partials',
          count ? `Edit partial exits (${count})` : 'Add partial exits',
          partialIcon + (overflow ? '+' + overflow : '<span class="partial-label">Partials</span>'),
        )
      : ''
    const missing = (key, text) =>
      !levels[key] && !p.exitNext && (key !== 'target' || remaining.qty)
        ? button('edit', 'Click to edit or drag to add ' + titles[key].toLowerCase(), text, key)
        : ''
    const html = rows
      .map(({ key, v, center, y, index, rank, qty: amount, value: gross }) => {
        const isEntry = key === 'entry'
        const partial = key === 'partial'
        const final = key === 'target' && count > 0
        const price = formatPrice(symbol, v)
        const working = isEntry && !open
        const be = key === 'stop' && isBreakEven(p, v, last)
        const type = working ? 'projected' : isEntry ? 'unrealized' : 'exit'
        const value = gross ?? tradeValue(final ? remaining : position, isEntry ? last : v)
        const pnl = hidden ? '•••' : (value > 0 ? '+' : '') + cashLabel(symbol, value)
        const cls = isEntry ? (p.dir > 0 ? 'long' : 'short') : key
        const edge = y < 0 ? '↑ ' : y > height ? '↓ ' : ''
        let tag = key === 'target' ? 'TP' : be ? 'BE' : 'SL'
        let name = be ? 'Break-even stop' : titles[key]
        let grip = key
        let controls = ''
        if (isEntry) {
          tag = entry + ' ' + qty
          if (working) name = tag + ' ' + kind
          else grip = ''
          controls =
            missing('target', 'TP') +
            missing('stop', 'SL') +
            partials +
            (open ? button('reverse', 'Reverse position at market', reverse) : '') +
            button('close', open ? 'Close position at market' : 'Cancel order', '×')
        } else if (partial || final) {
          const units = amount ?? remaining.qty
          const exit = partial ? 'TP' + rank : 'TP'
          const reduction = `${p.dir > 0 ? 'Sell' : 'Buy'} ${size(symbol, units)}`
          tag = `${exit} ×${quantity(units)}`
          name = (partial ? exit : 'Final take profit') + ' · ' + reduction + ' · Reduce only'
          if (partial && editable) {
            name = 'Edit partial exits · ' + name
            controls = button('remove-partial', `Cancel ${exit} · ${reduction} at ${price}`, '×')
          } else if (partial) grip = ''
        }
        if (!isEntry && !partial)
          controls = button('remove-' + key, 'Remove ' + titles[key].toLowerCase(), '×')
        const title =
          `${name} · ${price} · ${pnlTitles[type]} · ${pnl}` +
          (be && !hidden ? netAtStop(p, value, account.r.fee) : '')
        const tone = working || be || hidden || !value ? '' : value < 0 ? 'negative' : 'positive'
        const label =
          `<b>${edge}${tag}</b>` +
          (working ? `<em>${kind} ${price}</em>` : '') +
          `<span data-pnl="${type}" class="${tone}">${working ? 'If filled ' : ''}${pnl}${be ? ' gross' : ''}</span>` +
          (edge && !working ? '<em>' + price + '</em>' : '')
        // Only displaced rows need a leader, ending exactly on their price line.
        const dy = Math.round(y - center)
        const leader =
          !edge && Math.abs(dy) > 1
            ? `<svg class="trade-leader" aria-hidden="true"><path d="M0 0 L10 ${dy}h5"/></svg>`
            : ''
        const adjusting = drag?.values && drag.key === key && drag.index === index
        const action = partial ? (editable ? 'partials' : null) : 'edit'
        const attrs = partial ? ` data-index="${index}"` : be ? ' data-be="true"' : ''
        return `<div class="trade-row ${cls}${adjusting ? ' adjusting' : ''}" data-price="${v}" data-level="${key}"${attrs} style="top:${center}px">${button(action, title + (grip ? ' · Drag to adjust' : ''), label, grip)}${controls}${leader}</div>`
      })
      .join('')
    if (html !== previous) {
      previous = html
      replaceLabels(layer, html, sameOrder)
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
  const indexOf = (button) => Number(button.closest('[data-index]')?.dataset.index)
  const canEdit = () => !api.readOnly && rendered && rendered === current()
  const validPartial = (index) =>
    !rendered.exitNext && renderedTargets === rendered.exitTargets && !!renderedTargets?.[index]
  layer.onclick = (e) => {
    if ((suppressClick && e.detail) || !canEdit()) return
    const control = e.target.closest('button')
    const name = control?.dataset.trade
    if (name === 'remove-partial') {
      const index = indexOf(control)
      if (validPartial(index)) api.orderAction(name, rendered, { index })
    } else if (name) api.orderAction(name, rendered)
  }
  layer.onpointerdown = (e) => {
    suppressClick = false
    if (e.button || drag || !canEdit()) return
    const control = e.target.closest('button')
    const key = control?.dataset.move
    const index = key === 'partial' ? indexOf(control) : undefined
    api.pause()
    if (!key || (key === 'partial' && !validPartial(index))) return
    e.preventDefault()
    layer.focus({ preventScroll: true })
    const price = key === 'partial' ? renderedTargets[index].price : levelsFor(rendered)[key]
    const rect = layer.getBoundingClientRect()
    const anchor = price == null ? null : yAt(price)
    const offset =
      Number.isFinite(anchor) && anchor >= 0 && anchor <= rect.height
        ? anchor - (e.clientY - rect.top)
        : 0
    drag = {
      id: e.pointerId,
      key,
      index,
      targets: renderedTargets,
      p: rendered,
      start: e.clientY,
      offset,
    }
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
    // Reuse the TP price guide. The index distinguishes this preview from a
    // bracket edit so the final target and all other limits stay pinned.
    const key = drag.key === 'partial' ? 'target' : drag.key
    drag.values = previewLevel(drag.p, key, snapPrice(symbol, value), mark)
    const be = key === 'stop' && isBreakEven(drag.p, drag.values.stop, mark)
    preview?.({
      key,
      values: drag.values,
      x: e.clientX - rect.left,
      be,
      ...(drag.key === 'partial' && { partialIndex: drag.index }),
    })
    paint()
  }
  layer.onpointermove = move
  function cancel(e, repaint = true) {
    if (!drag || (e?.pointerId != null && drag.id !== e.pointerId)) return
    suppressClick = true
    const { id } = drag
    drag = null
    if (layer.hasPointerCapture?.(id)) layer.releasePointerCapture(id)
    layer.blur()
    preview?.(null)
    if (repaint) paint()
  }
  layer.onpointercancel = layer.onlostpointercapture = layer.onblur = cancel
  layer.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return
    move(e)
    if (!drag) return
    const { p, values, key, index, targets } = drag
    drag = null
    layer.blur()
    preview?.(null)
    if (current() === p) {
      suppressClick = true
      if (key !== 'partial') api.orderAction(values ? 'move' : 'edit', p, values)
      else if (targets === p.exitTargets && validPartial(index)) {
        if (values) api.orderAction('move-partial', p, { index, price: values.target })
        else api.orderAction('partials', p)
      }
    }
    paint()
  }
  return render
}
