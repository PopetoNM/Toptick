import {
  createElement,
  ChevronDown,
  Crosshair,
  ExternalLink,
  Lock,
  LockOpen,
  Minus,
  PanelRight,
  Plus,
  X,
} from 'lucide'
import {
  executableLimit,
  metrics,
  orderCapacity,
  orderBlock,
  point,
  quotePrecision,
  round,
  tick,
} from './engine.js'
import { cashLabel, formatPrice, isExtra, market } from './markets.js'

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const units = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
export function size(symbol, qty) {
  if (!isExtra(symbol)) return qty + ' ' + symbol
  return units.format(qty * point[symbol]) + ' ' + symbol.slice(0, 3)
}

// Divide integer quote amounts so a budget of exactly N units never
// rounds down to N - 1, including sub-cent risks on BTC.
export function riskQuantity(symbol, budget, risk, max) {
  const scale = 10 ** quotePrecision(symbol)
  const qty = Math.floor(Math.round(budget * scale) / Math.round(risk * scale))
  return Number.isFinite(qty) ? Math.min(max, Math.max(0, qty)) : 0
}
const icon = (node, size = 16) =>
  createElement(node, { width: size, height: size, 'stroke-width': 1.7, 'aria-hidden': true })
    .outerHTML
const iconButton = (id, title, node) =>
  `<button type="button" id="order${id}" title="${title}" aria-label="${title}">${icon(node)}</button>`

function bracketRow(id, label, points, spec) {
  const step = spec.tick.toFixed(spec.precision)
  const unit = spec.kind === 'future' ? 'Points' : 'Δ Price'
  return `<div id="order${id}Row" class="order-bracket">
    <button type="button" role="switch" aria-checked="false" aria-controls="order${id}Fields"
      id="order${id}">${label}<small id="order${id}Price"></small><span aria-hidden="true"></span></button>
    <div id="order${id}Fields" class="order-level" hidden>
      <div class="order-field">
        <input id="order${id}At" aria-label="${label} price" type="number" step="${step}" min="${step}" required>
        ${iconButton(id + 'Pick', 'Pick ' + label.toLowerCase() + ' on chart', Crosshair)}
      </div>
      <div class="order-field">
        <input id="order${id}Points" aria-label="${label} price distance" type="number" step="${step}"
          min="${step}" value="${points.toFixed(spec.precision)}" required><span>${unit}</span>
      </div>
      <small id="order${id}Mode"></small>
      <output id="order${id}Value" for="order${id}Points orderQty"></output>
    </div>
  </div>`
}

function template(symbol, source) {
  const spec = market(symbol, source)
  const extra = isExtra(symbol)
  const budgetStep = (1 / 10 ** quotePrecision(symbol)).toFixed(quotePrecision(symbol))
  const distance = spec.kind === 'fx' ? 100 * spec.tick : spec.kind === 'crypto' ? 100 : 10
  return `<div class="order-head">
    <strong id="orderSymbol"></strong><span>${spec.venue}</span>
    ${iconButton('Pop', 'Pop out order panel', ExternalLink)}
    ${iconButton('Close', 'Close order panel', X)}
  </div>
  <div id="position" hidden>
    <div class="order-between"><strong id="orderPosition"></strong><span id="orderPnL"></span></div>
    <div id="orderLevels"></div>
    <div class="order-actions">
      <button id="orderBracket" type="button"></button>
      <button id="orderPartials" type="button" aria-haspopup="dialog">Partials</button>
      <button id="orderFlatten" type="button"></button>
    </div>
  </div>
  <div class="order-scroll">
    <form novalidate>
      <div class="order-entry">
        <div class="order-sides" role="group" aria-label="Order side">
          <button type="button" id="orderSell">Sell<strong id="orderSellPrice"></strong></button>
          <button type="button" id="orderBuy">Buy<strong id="orderBuyPrice"></strong></button>
        </div>
        <div class="order-types" role="group" aria-label="Order type">
          <button type="button" id="orderMarket">Market</button>
          <button type="button" id="orderLimit">Limit</button>
          <button type="button" id="orderStop">Stop</button>
        </div>
        <div>
          <div class="order-between">
            <label for="orderPrice" id="orderPriceLabel">Price</label>
            <button type="button" id="orderAuto" title="Attach both take profit and stop loss">TP + SL</button>
          </div>
          <div class="order-field">
            <input id="orderPrice" type="text" value="Market Price" readonly required>
            ${iconButton('PricePick', 'Pick entry on chart', Crosshair)}
          </div>
        </div>
        <div class="order-size">
          <div>
            <label for="orderQty">${extra ? 'Qty × ' + spec.unit : 'Quantity'}</label>
            <div class="order-field order-stepper">
              ${iconButton('Minus', 'Decrease quantity', Minus)}
              <input id="orderQty" type="number" inputmode="numeric" min="1" step="1" value="1" required>
              ${iconButton('Plus', 'Increase quantity', Plus)}
            </div>
          </div>
          <div>
            <button type="button" id="orderRisk" aria-pressed="false">
              Risk ${icon(LockOpen, 13)}${icon(Lock, 13)}
            </button>
            <div class="order-field">
              <span>${extra ? spec.quote : '$'}</span>
              <input id="orderBudget" type="number" min="${budgetStep}" step="${budgetStep}"
                aria-label="Risk in ${spec.quote}" placeholder="—" readonly required>
            </div>
          </div>
        </div>
      </div>
      <div id="orderPlan" hidden>Position drawing<button type="button" id="orderBasis"></button></div>
      ${bracketRow('TP', 'Take Profit', 2 * distance, spec)}
      ${bracketRow('SL', 'Stop Loss', distance, spec)}
      <details id="orderDetails">
        <summary>Order details ${icon(ChevronDown)}</summary>
        ${extra ? '<div class="order-between">Tick size<span>' + spec.tick.toFixed(spec.precision) + '</span></div>' : ''}
        <div class="order-between">Tick value<span id="orderTick"></span></div>
        <div class="order-between">Maximum position<span id="orderMax"></span></div>
        <div class="order-between"><div id="orderFeeLabel"></div><span id="orderFees"></span></div>
        <div class="order-between">Estimated risk<span id="orderLoss"></span></div>
        <div class="order-between">Estimated profit<span id="orderProfit"></span></div>
        <div class="order-between">Reward / risk<span id="orderRatio"></span></div>
        <p id="orderFill"></p>
      </details>
      <div class="order-confirm">
        <div id="orderEffect" role="status"></div>
        <div id="orderError" role="status"></div>
        <button type="button" id="orderExtend" data-do="editEnd" hidden>Change end date</button>
        <button type="submit" id="orderSubmit"></button>
      </div>
    </form>
  </div>`
}

function floatingPanel(root, button) {
  const grip = root.querySelector('.order-head')
  const floating = () => root.classList.contains('order-floating')
  function refresh() {
    button.title = floating() ? 'Dock order panel' : 'Pop out order panel'
    button.setAttribute('aria-label', button.title)
    button.innerHTML = icon(floating() ? PanelRight : ExternalLink)
  }
  function move(x, y) {
    root.style.setProperty('--order-left', x + 'px')
    root.style.setProperty('--order-top', y + 'px')
  }
  button.onclick = () => {
    const rect = root.getBoundingClientRect()
    if (root.classList.toggle('order-floating')) move(rect.left - 24, rect.top + 16)
    refresh()
  }
  let drag
  grip.onpointerdown = (event) => {
    if (!floating() || event.button !== 0 || event.target.closest('button')) return
    const rect = root.getBoundingClientRect()
    drag = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    grip.setPointerCapture(event.pointerId)
  }
  grip.onpointermove = (event) => {
    if (drag && grip.hasPointerCapture(event.pointerId))
      move(event.clientX - drag.x, event.clientY - drag.y)
  }
  grip.onlostpointercapture = () => {
    drag = null
  }
  refresh()
}

export const entryType = (side, at, last) =>
  at == null ? 'Market' : (at - last) * side > 0 ? 'Stop' : 'Limit'

export function mountOrder({
  root,
  session,
  mark,
  submit,
  origin,
  close,
  bracket,
  partials,
  flatten,
  refresh,
  beginPick,
  now = () => session.at,
  finishedBacktest = () => false,
}) {
  const { active: symbol, account: a } = session
  const { fee } = a.r
  const spec = market(symbol)
  const extra = isExtra(symbol)
  const step = spec.tick.toFixed(spec.precision)
  const decimals = quotePrecision(symbol)
  const number = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: decimals,
  })
  const price = (value) => formatPrice(symbol, value)
  const money = (value) => {
    if (!Number.isFinite(value)) return '—'
    return extra ? number.format(value) + ' ' + spec.quote : dollars.format(value)
  }
  const distanceRisk = (distance) => round(distance * point[symbol] + 2 * fee, symbol)
  const inputPrice = (value) =>
    Number.isFinite(value) ? tick(value, symbol).toFixed(spec.precision) : ''
  root.innerHTML = template(symbol, session.source)
  const controls = new Map([...root.querySelectorAll('[id]')].map((node) => [node.id, node]))
  const $ = (id) => controls.get('order' + id)
  const qty = $('Qty'),
    budget = $('Budget'),
    entry = $('Price'),
    form = root.querySelector('form')
  const position = controls.get('position')
  const levels = { SL: false, TP: false }
  // The field edited last is authoritative. Never round-trip the price through
  // a recomputed distance as the quote changes during replay.
  const fixed = { SL: false, TP: false }
  const ids = ['TP', 'SL']
  let plan, picking, overlay
  let dir = 1,
    kind = 'Market',
    locked = false
  $('Symbol').textContent = symbol
  $('Tick').textContent =
    money(point[symbol] * spec.tick) + (extra ? ' per ' + spec.unit : ' per contract')
  floatingPanel(root, $('Pop'))
  $('Close').onclick = () => {
    root.classList.remove('order-floating')
    close()
  }
  $('Flatten').onclick = () => {
    flatten()
    update()
  }
  $('Bracket').onclick = () => bracket()
  $('Partials').onclick = () => partials()
  // A pointer click must not leave the next Space armed to submit another order.
  // Keyboard activation has zero detail and keeps its native button focus.
  $('Submit').onclick = (event) => {
    if (event.detail) $('Submit').blur()
  }
  root.onkeydown = (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && event.target.closest('button, summary'))
      event.stopPropagation()
  }

  function select(side, type) {
    picking = null
    if (side !== dir) {
      // Reversing the ticket keeps distances, never prices from the other side.
      if (plan)
        for (const id of ids) {
          if (fixed[id]) $(id + 'Points').value = planDistance(id)
        }
      plan = null
      fixed.TP = fixed.SL = false
    }
    const resetPrice = kind !== type || (type === 'Stop' && side !== dir)
    dir = side
    kind = type
    $('Buy').setAttribute('aria-pressed', dir === 1)
    $('Sell').setAttribute('aria-pressed', dir === -1)
    for (const name of ['Market', 'Limit', 'Stop']) {
      $(name).setAttribute('aria-pressed', name === kind)
    }
    const market = kind === 'Market'
    $('PriceLabel').textContent = market ? 'Market price' : kind + ' price'
    $('PricePick').hidden = market
    entry.readOnly = market
    entry.type = market ? 'text' : 'number'
    entry.step = entry.min = step
    if (!market && resetPrice) {
      const last = mark(symbol)
      entry.value = plan
        ? inputPrice(plan.at)
        : Number.isFinite(last)
          ? inputPrice(last + (kind === 'Stop' ? dir * spec.tick : 0))
          : ''
    }
    $('Fill').textContent = market
      ? 'Fills immediately at the displayed price, even while paused.'
      : kind === 'Limit'
        ? 'Fills immediately if the displayed price is at the limit or better. Otherwise it waits for a new touch.'
        : 'A gap through the stop fills at the next open.'
    return update()
  }
  for (const kind of ['Market', 'Limit', 'Stop']) {
    $(kind).onclick = () => select(dir, kind)
  }
  $('Buy').onclick = () => select(1, kind)
  $('Sell').onclick = () => select(-1, kind)
  $('Auto').onclick = () => {
    picking = null
    levels.TP = levels.SL = !(levels.TP && levels.SL)
    if (!levels.SL) locked = false
    update()
  }
  function planDistance(id) {
    return inputPrice(Math.abs(plan.at - (id === 'TP' ? plan.target : plan.stop)))
  }
  function usePlan(byPrice) {
    for (const id of ids) {
      levels[id] = true
      fixed[id] = byPrice
      $(id + 'At').value = inputPrice(id === 'TP' ? plan.target : plan.stop)
      $(id + 'Points').value = planDistance(id)
    }
    picking = null
    update()
  }
  $('Basis').onclick = () => usePlan(!(fixed.TP && fixed.SL))
  for (const id of ids) {
    $(id).onclick = () => {
      picking = null
      levels[id] = !levels[id]
      if (!levels.SL) locked = false
      update()
    }
  }
  for (const id of [...ids, 'Price']) {
    $(id + 'Pick').onclick = () => {
      if (picking === id) return cancelPick()
      beginPick?.()
      picking = id
      update()
    }
  }
  function cancelPick() {
    if (!picking) return
    picking = null
    update()
  }
  function pick(value) {
    if (!picking || !Number.isFinite(value)) return
    if (picking === 'Price') entry.value = inputPrice(value)
    else {
      $(picking + 'At').value = inputPrice(value)
      fixed[picking] = true
    }
    cancelPick()
  }
  $('Risk').onclick = () => {
    locked = !locked
    if (locked) {
      levels.SL = true
      const points = $('SLPoints').valueAsNumber
      budget.value = ((qty.valueAsNumber || 1) * distanceRisk(points)).toFixed(decimals)
    } else if (qty.valueAsNumber < 1) {
      qty.value = 1
    }
    update()
    if (locked) {
      budget.focus()
      budget.select()
    }
  }
  $('Minus').onclick = () => {
    qty.stepDown()
    update()
  }
  $('Plus').onclick = () => {
    qty.stepUp()
    update()
  }

  function showPosition(p) {
    position.hidden = !p
    if (!p) return
    const open = !!a.open
    const pnl = open && !session.hidePL ? metrics(a, mark(p.symbol)).unreal : 0
    const side = open ? (p.dir > 0 ? 'Long' : 'Short') : p.dir > 0 ? 'Buy' : 'Sell'
    $('Position').textContent = side + ' ' + size(p.symbol, p.qty)
    const planned = p.limit ?? p.stopEntry
    const amount = session.hidePL
      ? '•••'
      : Number.isFinite(pnl)
        ? (pnl > 0 ? '+' : '') + cashLabel(p.symbol, pnl)
        : '—'
    $('PnL').textContent = open ? amount : planned == null ? 'Queued' : 'Working'
    $('PnL').className = pnl > 0 ? 'rise' : pnl < 0 ? 'fall' : ''
    const trigger =
      p.stopEntry != null
        ? 'Stop ' + price(p.stopEntry)
        : p.limit != null
          ? 'Limit ' + price(p.limit)
          : 'Market at next open'
    const pendingLevel = (points, sign) => {
      if (!points) return '—'
      if (planned == null) return extra ? 'Δ ' + price(points) : points + ' pts'
      return price(planned + p.dir * points * sign)
    }
    const stop = open ? price(p.stop) : pendingLevel(p.sl, -1)
    const target = open ? price(p.target) : pendingLevel(p.tp, 1)
    $('Levels').textContent =
      (open ? 'Entry ' + price(p.entry) : trigger) + ' · SL ' + stop + ' · TP ' + target
    $('Bracket').hidden = open ? !!p.exitNext : planned == null
    $('Bracket').textContent = open ? 'Stop & target' : 'Edit order'
    $('Partials').hidden = !open || !!p.exitNext
    $('Partials').textContent = p.exitTargets?.length
      ? 'Partials · ' + p.exitTargets.length
      : 'Partials'
    $('Flatten').textContent = open ? 'Close position' : 'Cancel order'
    $('Flatten').title = open
      ? 'Close all ' + size(p.symbol, p.qty) + ' at market now'
      : 'Cancel ' + trigger
  }

  let working = false
  function update() {
    // A filled limit/stop becomes a tradable position. Leave the ticket
    // ready for an immediate exit instead of submitting another entry.
    const max = a.r.max
    $('Max').textContent = String(max)
    const blocked = orderBlock(a, now())
    const ended = finishedBacktest()
    const filled = working && a.open
    working = !!a.pending
    if (filled && kind !== 'Market') return select(dir, 'Market')
    const last = mark(symbol)
    $('BuyPrice').textContent = $('SellPrice').textContent = price(last)
    if (kind === 'Market') entry.value = price(last)
    showPosition(a.open || a.pending)
    const p = a.open
    const active = p && p.symbol === symbol && kind === 'Market'
    const adding = active && dir === p.dir
    if (p || a.pending) locked = false
    $('Risk').disabled = !!(p || a.pending)
    const reversing = active && !adding && qty.valueAsNumber > p.qty
    const newPosition = !p || reversing
    const reference = kind === 'Market' ? last : entry.valueAsNumber
    const immediate = kind === 'Limit' && executableLimit({ limit: reference, dir }, last)
    const fill = immediate ? last : reference
    if (!newPosition || a.pending) picking = null
    $('PricePick').disabled = !!(p || a.pending)
    $('PricePick').setAttribute('aria-pressed', picking === 'Price')
    $('Auto').hidden = !newPosition || !!a.pending
    $('Auto').setAttribute('aria-pressed', levels.TP && levels.SL)
    $('Plan').hidden = !plan || !newPosition || !!a.pending
    $('Basis').textContent = fixed.TP && fixed.SL ? 'Use drawing distances' : 'Use drawing prices'
    let exitError = ''
    const guide = { symbol, dir, entry: fill }
    for (const id of ids) {
      const on = newPosition && !a.pending && levels[id]
      const points = $(id + 'Points')
      const at = $(id + 'At')
      $(id + 'Row').hidden = !newPosition || !!a.pending
      $(id).setAttribute('aria-checked', on)
      $(id + 'Fields').hidden = !on
      points.disabled = at.disabled = !on
      $(id + 'Pick').setAttribute('aria-pressed', picking === id)
      $(id + 'Mode').textContent = fixed[id] ? 'Fixed price' : 'From fill'
      const sign = id === 'TP' ? dir : -dir
      if (on) {
        if (fixed[id]) {
          const gap = tick((at.valueAsNumber - fill) * sign, symbol)
          points.value = gap > 0 ? inputPrice(gap) : ''
        } else at.value = inputPrice(fill + sign * points.valueAsNumber)
        const level = at.valueAsNumber
        if (
          picking !== id &&
          level > 0 &&
          at.validity.valid &&
          (fixed[id] || points.validity.valid)
        )
          guide[id === 'TP' ? 'target' : 'stop'] = level
        if (fixed[id] && (!at.validity.valid || !(level > 0)))
          exitError = 'Use a positive ' + id + ' price in increments of ' + step + '.'
        else if (fixed[id] && ((level - fill) * sign <= 0 || (level - reference) * sign <= 0))
          exitError =
            id + ' must be ' + (sign > 0 ? 'above' : 'below') + ' the entry and fill price.'
      }
      $(id + 'Price').textContent = on && at.valueAsNumber > 0 ? '@ ' + price(at.valueAsNumber) : ''
    }
    overlay =
      !ended &&
      !p &&
      !a.pending &&
      picking !== 'Price' &&
      entry.validity.valid &&
      fill > 0 &&
      (kind !== 'Market' || levels.TP || levels.SL)
        ? guide
        : null
    refresh?.()
    const sl = $('SLPoints').disabled ? 0 : $('SLPoints').valueAsNumber
    const tp = $('TPPoints').disabled ? 0 : $('TPPoints').valueAsNumber
    const perQty = distanceRisk(sl)
    $('Risk').setAttribute('aria-pressed', locked)
    $('Risk').title = locked
      ? 'Unlock to set the quantity manually'
      : 'Lock a ' + spec.quote + ' budget and size from the stop and fees'
    qty.readOnly = locked
    budget.readOnly = !locked
    if (locked) qty.value = riskQuantity(symbol, budget.valueAsNumber, perQty, max)
    const n = qty.valueAsNumber
    const opening = reversing ? n - p.qty : n
    const loss = sl ? round(opening * perQty, symbol) : null
    const profit = tp ? round(opening * (tp * point[symbol] - 2 * fee), symbol) : null
    if (!locked) budget.value = Number.isFinite(loss) ? loss.toFixed(decimals) : ''
    $('Minus').disabled = locked || n <= 1
    const available = active ? orderCapacity(a, symbol, dir) : max
    qty.max = String(Math.max(1, available))
    $('Plus').disabled = locked || n >= available
    $('Loss').textContent = money(loss)
    $('Profit').textContent = $('TPValue').textContent = money(profit)
    $('TPValue').className = profit < 0 ? 'fall' : 'rise'
    $('SLValue').textContent = money(loss == null ? null : -loss)
    $('FeeLabel').textContent = active ? 'Fees on this order' : 'Round-trip fees'
    $('Fees').textContent = money(n * fee * (active ? 1 : 2))
    $('Ratio').textContent = loss && tp ? (profit / loss).toFixed(2) + 'R' : '—'

    const value = entry.valueAsNumber
    let error = ''
    if (a.status !== 'In progress') error = [a.status, a.reason].filter(Boolean).join(' · ')
    else if (blocked) error = blocked
    else if (ended) error = 'Backtest complete.'
    else if (a.pending) error = 'Cancel the working order before submitting another.'
    else if (p && p.symbol !== symbol)
      error = 'Close ' + p.symbol + ' before trading ' + symbol + '.'
    else if (p && kind !== 'Market') error = 'Choose Market to change this position.'
    else if (!Number.isFinite(last) || last <= 0) error = 'Waiting for a price.'
    else if (!entry.validity.valid) error = 'Enter a positive price in increments of ' + step + '.'
    else if (kind === 'Stop' && (value - last) * dir <= 0)
      error = dir > 0 ? 'Set the buy stop above market.' : 'Set the sell stop below market.'
    else if (exitError) error = exitError
    else if (
      (!$('TPPoints').disabled && !$('TPPoints').validity.valid) ||
      (!$('SLPoints').disabled && !$('SLPoints').validity.valid)
    )
      error = 'Enter a positive price distance in increments of ' + step + '.'
    else if ((dir === 1 ? sl : tp) >= fill) error = 'Stop and target prices must be positive.'
    else if (locked && !budget.validity.valid)
      error = 'Enter a positive risk budget in ' + spec.quote + '.'
    else if (locked && n < 1)
      error =
        (extra ? size(symbol, 1) : 'One contract') + ' risks ' + money(perQty) + ' including fees.'
    else if (available < 1) error = 'Maximum position size is ' + size(symbol, max) + '.'
    else if (!/^\d+$/.test(qty.value) || !Number.isSafeInteger(n) || n < 1 || n > available)
      error = 'Enter a quantity from 1 to ' + available + '.'
    $('Error').textContent = error
    let effect = immediate && !error ? 'Marketable limit · fills now at ' + price(last) : ''
    if (picking)
      effect =
        'Click the chart to place ' + (picking === 'Price' ? 'entry' : picking) + ' · Esc to cancel'
    else if (active && !error) {
      if (adding) effect = 'Adds to ' + size(symbol, p.qty + n) + ' total · keeps current exits'
      else if (reversing)
        effect = 'Reverses to ' + (dir > 0 ? 'long ' : 'short ') + size(symbol, opening)
      else if (n === p.qty) effect = 'Closes the entire position'
      else effect = 'Reduces position to ' + size(symbol, p.qty - n)
    }
    $('Effect').textContent = effect
    const button = $('Submit')
    button.hidden = ended && a.status === 'In progress'
    $('Extend').hidden = !button.hidden
    button.disabled = !!error || !!picking
    button.dataset.side = dir > 0 ? 'buy' : 'sell'
    const side = dir > 0 ? 'Buy' : 'Sell'
    const terms = kind === 'Market' ? '@ Market' : kind + ' @ ' + price(value)
    button.textContent = [side, n ? size(symbol, n) : '—', terms].join(' ')
    return {
      symbol,
      dir,
      qty: n,
      sl: fixed.SL && sl ? tick((reference - $('SLAt').valueAsNumber) * dir, symbol) : sl,
      tp: fixed.TP && tp ? tick(($('TPAt').valueAsNumber - reference) * dir, symbol) : tp,
      ...(fixed.SL && sl ? { fixedSL: true } : {}),
      ...(fixed.TP && tp ? { fixedTP: true } : {}),
      ...(plan?.planId && { planId: plan.planId }),
      limit: kind === 'Limit' ? value : null,
      stopEntry: kind === 'Stop' ? value : null,
    }
  }
  form.oninput = form.onchange = (event) => {
    picking = null
    for (const id of ids) {
      if (event?.target === $(id + 'At')) fixed[id] = true
      if (event?.target === $(id + 'Points')) fixed[id] = false
    }
    update()
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const order = update()
    if (!$('Submit').disabled && submit(order, origin)) {
      origin = undefined
      if (plan || fixed.TP || fixed.SL) {
        plan = null
        fixed.SL = fixed.TP = levels.SL = levels.TP = false
      }
      if (a.open && kind !== 'Market') select(dir, 'Market')
      else update()
      root.querySelector('.order-scroll').scrollTop = 0
    }
  }
  function preview({ side, at, stop, target, planId, kind: type }, view) {
    // Chart actions populate the ticket. Only an explicit submit can fill it.
    origin = view
    if (plan || fixed.SL || fixed.TP) levels.SL = levels.TP = false
    plan = null
    // A locked budget survives plan changes. A price-only preview keeps
    // the previous stop distance until the user supplies another one.
    if (locked) levels.SL = true
    fixed.SL = fixed.TP = false
    select(side, type ?? entryType(side, at, mark(symbol)))
    if (at != null && kind !== 'Market') entry.value = inputPrice(at)
    if (at != null && stop != null && target != null) {
      plan = { at, stop, target, planId }
      usePlan(true)
    }
    root.querySelector('.order-scroll').scrollTop = 0
    update()
  }
  select(1, 'Market')
  return {
    update,
    preview,
    levels: () => overlay,
    picking: () => picking && { symbol, id: picking },
    pick,
    cancelPick,
  }
}
