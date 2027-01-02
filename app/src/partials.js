import { setExitTargets, tradeValue, round } from './engine.js'
import { cashLabel, formatPrice, market, snapPrice } from './markets.js'
import { escapeHtml } from './markup.js'
import { projectedExits } from './order-levels.js'
import { size } from './order.js'

// Use the same price and risk checks for previews, saves and chart drags.
// A preview must not change the live account clock, quote or orders.
export function exitPreview(a, mark, rows) {
  const draft = { ...a, open: { ...a.open } }
  setExitTargets(draft, mark, rows)
  const targets = draft.open.exitTargets ?? []
  const allocated = targets.reduce((n, row) => n + row.qty, 0)
  return { targets, allocated, remaining: draft.open.qty - allocated }
}

export function changeExit(a, mark, index, price) {
  const targets = a.open?.exitTargets
  if (!Number.isInteger(index) || !targets?.[index]) throw Error('This target is no longer active.')
  const rows = targets.slice()
  if (price === undefined) rows.splice(index, 1)
  else rows[index] = { ...rows[index], price }
  setExitTargets(a, mark, rows)
}

// Suggest a tradable level beyond the current mark. Prefer open space
// before the final target, including gaps between existing limits.
export function nextLimit(p, mark, targets) {
  const tick = market(p.symbol).tick
  const distance = (price) => Math.round(((price - mark) * p.dir) / tick)
  const at = (n) => snapPrice(p.symbol, mark + p.dir * n * tick)
  const end = p.target ? distance(p.target) : p.dir < 0 ? Math.round(mark / tick) : Infinity
  const used = [0, ...targets.map((t) => distance(t.price)).filter((n) => n > 0 && n < end)].sort(
    (a, b) => a - b,
  )
  for (let i = used.length - 1; i >= 0; i--) {
    const gap = (used[i + 1] ?? end) - used[i]
    if (gap > 1) return at(used[i] + (p.target ? Math.floor(gap / 2) : Math.min(4, gap - 1)))
  }
  return null
}

export function mountPartialExits(root, { account, mark, hidden, saveLimits, reduce }) {
  const p = account.open
  const { symbol, qty, dir } = p
  const spec = market(symbol)
  const side = dir > 0 ? 'Sell' : 'Buy'
  const format = (price) => formatPrice(symbol, price)
  const amount = (n) => size(symbol, n)
  const gross = (price, n) => cashLabel(symbol, round((tradeValue(p, price) * n) / qty, symbol))
  const capacity = qty - (p.target ? 1 : 0)
  const initial = p.exitTargets ?? []
  const label = spec.kind === 'future' ? 'Qty' : 'Lots'
  const number = (name, value, step, attrs = '') =>
    `<input type="number" aria-label="${name}" step="${step}" min="${step}" value="${value}" ${attrs} required>`
  root.innerHTML = `
    <div class="px-summary"><div><small>${dir > 0 ? 'Long' : 'Short'}</small><strong>${escapeHtml(amount(qty))}</strong></div>
      <div><small>Entry</small><strong>${format(p.entry)}</strong></div><div><small>Market</small><strong>${format(mark)}</strong></div></div>
    <div class="px-modes" role="group" aria-label="Exit method"><button type="button" data-mode="limits">${side} limits</button><button type="button" data-mode="market">Close at market</button></div>
    <div class="px-limits">
      <div class="px-grid px-head"><span>Target</span><span>${side} price</span><span>${label}</span><span>${hidden ? '' : 'Gross'}</span></div>
      <div class="px-rows"></div>
      <button type="button" data-add>＋ Add target</button>
      <div class="px-meter"><i></i></div><div class="px-count"></div>
      <p class="px-note"></p>
    </div>
    <div class="px-market" hidden>
      <label>${label} to close ${number('Quantity to close', 1, 1, 'max="' + qty + '"')}</label>
      <p class="px-note"></p>
    </div>
    <div class="px-foot"><span>SL · ${p.stop ? format(p.stop) : 'None'}</span><span>Final TP · ${p.target ? format(p.target) : 'None'}</span></div>
    <div class="px-error" role="alert"></div>
    <button class="blue wide" type="button" data-apply></button>`
  const $ = (sel) => root.querySelector(sel)
  const list = $('.px-rows')
  const add = $('[data-add]')
  const error = $('.px-error')
  const apply = $('[data-apply]')
  const closeQty = $('.px-market input')
  const inputs = () =>
    [...list.children].map((el) => ({
      price: el.querySelector('[data-price]').valueAsNumber,
      qty: el.querySelector('[data-qty]').valueAsNumber,
    }))
  let marketMode = false
  function row({ price, qty: n }) {
    const block = root.ownerDocument.createElement('div')
    block.className = 'px-grid'
    block.innerHTML = `<b></b>${number('Limit price', price, spec.tick, 'data-price')}${number('Quantity', n, 1, 'data-qty max="' + capacity + '"')}<span></span><button type="button" data-remove>×</button>`
    block.querySelector('button').onclick = () => {
      block.remove()
      refresh()
    }
    list.append(block)
    return block
  }
  function refresh() {
    error.textContent = ''
    apply.disabled = true
    if (marketMode) {
      const n = closeQty.valueAsNumber
      const valid = Number.isSafeInteger(n) && n > 0 && n <= qty
      apply.textContent = valid
        ? (n === qty ? 'Close all · ' : 'Close ') + amount(n) + ' at ' + format(mark)
        : 'Close at market'
      const note = $('.px-market .px-note')
      note.textContent = valid
        ? (n === qty
            ? 'Closes this position and cancels all exits.'
            : amount(qty - n) + ' will remain open. The farthest limits shrink first if needed.') +
          (hidden ? '' : ' Estimated gross ' + gross(mark, n) + ' before fees.')
        : ''
      if (!valid) error.textContent = 'Enter a whole quantity from 1 to ' + qty + '.'
      apply.disabled = !valid
      return
    }
    const rows = inputs()
    const used = rows.reduce((count, r) => count + r.qty, 0)
    const validCount = Number.isSafeInteger(used) && used >= 0
    const suggested = nextLimit(p, mark, rows)
    add.disabled = !validCount || used >= capacity || suggested == null
    $('.px-meter i').style.width = (validCount ? Math.min(100, (used * 100) / qty) : 0) + '%'
    $('.px-count').textContent = validCount
      ? used +
        ' of ' +
        qty +
        ' allocated · ' +
        (used > qty ? 'Over size' : qty - used + (p.target ? ' at final TP' : ' unallocated'))
      : 'Check quantities'
    $('.px-limits .px-note').textContent = !capacity
      ? 'The last unit is reserved for the final TP. Edit that price under Stop & target.'
      : suggested == null && !used
        ? 'There is no tick between the market and your final TP.'
        : 'Nearest price fills first. ' +
          (p.target
            ? 'Leave at least one unit for the final TP.'
            : 'Unallocated units stay open.') +
          (spec.kind === 'future' ? '' : ' One lot = ' + amount(1) + '.')
    const projected = projectedExits(p, rows).rows.sort((a, b) => a.index - b.index)
    rows.forEach((entry, i) => {
      const el = list.children[i]
      const tag = 'TP' + projected[i].rank
      el.querySelector('b').textContent = tag
      el.querySelector('[data-price]').setAttribute('aria-label', tag + ' limit price')
      el.querySelector('[data-qty]').setAttribute('aria-label', tag + ' quantity')
      el.querySelector('button').setAttribute('aria-label', 'Remove ' + tag)
      el.querySelector('span').textContent = hidden
        ? ''
        : entry.price > 0 && entry.qty > 0 && Number.isFinite(projected[i].value)
          ? cashLabel(symbol, projected[i].value)
          : '—'
    })
    apply.textContent = rows.length
      ? 'Save ' + rows.length + ' ' + side.toLowerCase() + ' limit' + (rows.length === 1 ? '' : 's')
      : initial.length
        ? 'Cancel all limits'
        : 'Save limits'
    if (!rows.length && !initial.length) return
    try {
      exitPreview(account, mark, rows)
      apply.disabled = false
    } catch (e) {
      error.textContent = e.message
    }
  }
  function mode(now) {
    marketMode = now
    $('.px-limits').hidden = now
    $('.px-market').hidden = !now
    for (const btn of root.querySelectorAll('[data-mode]'))
      btn.setAttribute('aria-pressed', String((btn.dataset.mode === 'market') === now))
    refresh()
  }
  for (const btn of root.querySelectorAll('[data-mode]'))
    btn.onclick = () => mode(btn.dataset.mode === 'market')
  root.oninput = refresh
  add.onclick = () => {
    const price = nextLimit(p, mark, inputs())
    if (price == null) return
    row({ price, qty: 1 }).querySelector('input').focus()
    refresh()
  }
  apply.onclick = () => {
    refresh()
    if (apply.disabled) return
    try {
      if (marketMode) reduce(closeQty.valueAsNumber)
      else saveLimits(inputs())
    } catch (e) {
      error.textContent = e.message
    }
  }
  initial.forEach(row)
  if (!initial.length && capacity > 0) {
    const price = nextLimit(p, mark, [])
    if (price != null) row({ price, qty: 1 })
  }
  mode(false)
}
