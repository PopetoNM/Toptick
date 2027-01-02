import {
  createElement,
  ChartCandlestick,
  ChevronLeft,
  ChevronRight,
  Film,
  Maximize2,
  Play,
  Pause,
  StepForward,
  StepBack,
  LocateFixed,
  RotateCcw,
  NotebookPen,
  Check,
  List,
} from 'lucide'
import { detectTradeContext } from './journal-signals.js'
import { frameOptions } from './interval-input.js'
import { mount, frames, label } from './chart.js'
import { clock, date } from './engine.js'
import { cashLabel, formatPrice, sourceZone } from './markets.js'
import { tradeSession } from './journal-context.js'
import { mountReviewForm } from './journal-form.js'
import { fadedReader, showFadedOutcome } from './faded-outcome.js'
import { savedPlan, recordPlan, classifyPlan, planLabels } from './journal-position.js'
import { setupView, setupChart, setupDrawing } from './journal-setup.js'
import {
  journalChart,
  previewReader,
  setupSvg,
  reviewFrame,
  reviewBounds,
} from './journal-charts.js'
import { quantity, fees } from './session-insights.js'
import { journalFeed, windowAt } from './history.js'
import { escapeHtml as esc } from './markup.js'
import { reviewTools } from './review-tools.js'
import {
  originalDrawings,
  linkedDrawing,
  extendArchive,
  replayRange,
  reviewThrough,
  reviewStep,
} from './review-session.js'
import { weeklyData } from './weekly-history.js'

function chartReader(root, state, symbol, tape, now, tools, entryOnly, plan, capacity) {
  const noop = () => {}
  const chart = mount(root, symbol, {
    state: () => state,
    readOnly: true,
    ...tools.api,
    get editDrawings() {
      return tools.api.editDrawings
    },
    get entryOnly() {
      return entryOnly()
    },
    reviewFills: true,
    reviewPlan: plan,
    reviewCapacity: capacity,
    focus: () => symbol,
    feed: (k) => tape.data[k],
    context: (k) => tape.context?.[k],
    longContext: (k) => tape.longContext?.[k],
    days: () => tape.days,
    now,
    align: noop,
    range: noop,
    sync: noop,
    save: noop,
  })
  tools.attach(chart)
  chart.update(true)
  return chart
}
const icon = (node, size = 16) =>
  createElement(node, { width: size, height: size, 'stroke-width': 1.75, 'aria-hidden': true })
    .outerHTML
function quickKeys(dialog) {
  dialog.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || dialog.classList.contains('jr-expanded'))
      return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      dialog.close()
      return
    }
    if (
      e.target.matches('input,textarea,select') ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey
    )
      return
    if (e.key.toLowerCase() === 'n') {
      e.preventDefault()
      dialog.querySelector('[data-write=note]').focus()
    } else if (/^[1-5]$/.test(e.key)) {
      e.preventDefault()
      dialog.querySelectorAll('[data-field=grade] button')[Number(e.key) - 1].click()
    }
  })
}

// Plans can have a journal before an order exists. Never fabricate a fill
// or put an unexecuted plan in the account's trade list.
export function reflectPosition(
  item,
  drawing,
  open,
  now,
  save,
  gallery,
  {
    view = item,
    feed,
    fade,
    catalog,
    editing,
    look,
    preview,
    returnToReplay,
    setup = savedPlan(item, drawing),
    done,
  } = {},
) {
  const symbol = open?.symbol || setup?.symbol || drawing.symbol
  const dialog = document.createElement('dialog')
  dialog.id = 'reflection'
  dialog.className = 'jr-position'
  const fmt = (v) => (v > 0 ? formatPrice(symbol, v) : '—')
  if (!open && !setup) setup = recordPlan(item, drawing, now, view, feed)
  if (open) setup = null
  const working = setup && item.account.pending?.entryView?.planId === setup.planId
  const readPreview = previewReader(catalog)
  function select(status) {
    setup = classifyPlan(item, setup, status, now, drawing, view, feed)
    save()
  }
  function render(cardPreview) {
    const trade = open || setup
    const picture = open || setupView(item, setup)
    const status = open ? 'taken' : setup.status || 'faded'
    const faded = status === 'faded'
    const title = open ? 'Taken · Open position' : faded ? 'Faded setup' : 'Position plan'
    const hint = open
      ? 'Notes follow this position on exit.'
      : working
        ? 'Order working · Waiting for a fill'
        : picture.recovered
          ? 'Original drawing candle · No fill'
          : status === 'missed' && picture.touchedAt != null
            ? 'Entry touched ' + stamp(picture.touchedAt) + ' · No fill'
            : 'Unfilled · Excluded from P&L'
    dialog.setAttribute('aria-label', title + ' journal')
    dialog.innerHTML = `<div class="review-head"><b>${icon(NotebookPen)} ${title}</b><div class="grow"></div>
    ${gallery ? '<button data-gallery>Journal</button>' : ''}<button data-done>Done</button></div>
    <div class="jr-plan-summary"><strong>${esc(symbol)} <span class="${trade.dir === 1 ? 'rise' : 'fall'}">${trade.dir === 1 ? 'Long' : 'Short'}</span></strong>
    <span data-session-label></span>
    <div>${stamp(picture.start)} ${sourceZone(symbol)} · ${label(trade.journal?.tf || trade.entryView?.tf || item.base)}</div>
    <div>${setup ? 'Planned entry' : 'Entry'} ${fmt(trade.entry)} · SL ${fmt(trade.stop)} · TP ${fmt(trade.target)}</div>
    <div class="jr-plan-status"><small data-local>${hint}</small>${setup ? `<button data-jump>${icon(ChartCandlestick)} Open chart</button>` : ''}
    ${
      open
        ? jumpButton()
        : `<div class="jr-categories" role="group" aria-label="Setup status">${Object.entries(
            planLabels,
          )
            .map(
              ([key, name]) =>
                `<button data-classify="${key}" aria-pressed="${key === status}" ${key === 'faded' ? 'data-fade' : ''} ${key === 'pending' && faded ? 'data-unfade' : ''} ${working && key === 'faded' ? 'disabled' : ''}>${name}</button>`,
            )
            .join('')}</div>`
    }</div>
    ${faded ? '<div class="jr-outcome"><b data-outcome="loading">Checking…</b><span data-outcome-detail></span></div>' : ''}
    ${setup ? `<button type="button" class="jr-faded-chart" aria-label="Open setup chart" title="Open setup chart">Loading chart…</button>` : ''}</div>
    <div class="jr-fields"></div>`
    dialog.querySelector('[data-done]').onclick = () => dialog.close()
    if (gallery) dialog.querySelector('[data-gallery]').onclick = () => dialog.close('gallery')
    const jump = () => {
      const current = open || setupChart(picture)
      jumpToEntry(
        item,
        current,
        catalog,
        () => dialog.close('replay'),
        editing,
        () => {
          if (!setup || !dialog.open) return
          // Editing in the chart can replace a setup object or remove its live drawing.
          const updated = savedPlan(item, setup)
          if (!updated) return dialog.close()
          const nextDrawing = setupDrawing(item, updated)
          if (updated !== setup || drawing !== nextDrawing) {
            setup = updated
            drawing = nextDrawing
            render()
          }
        },
        !done || !!returnToReplay,
        look,
      )
    }
    dialog.querySelector('[data-jump]').onclick = jump
    if (setup) {
      const button = dialog.querySelector('.jr-faded-chart')
      button.onclick = jump
      // Reuse the visible card on first open only. Edits and reclassification
      // must render the new levels and decision time from the setup.
      if (cardPreview) button.replaceChildren(cardPreview.cloneNode(true))
      else if (picture.candles?.length || !catalog) button.innerHTML = setupSvg(picture, item, look)
      else {
        button.setAttribute('aria-busy', 'true')
        button.innerHTML = setupSvg(picture, item, look, { loading: true })
        readPreview(picture, item, look).then((svg) => {
          if (!button.isConnected) return
          button.innerHTML = svg
          button.removeAttribute('aria-busy')
        })
      }
    }
    if (faded) {
      const outcome = dialog.querySelector('[data-outcome]')
      queueMicrotask(() =>
        showFadedOutcome(outcome, setup, item, fadedReader(catalog), () => !outcome.isConnected),
      )
    }
    for (const button of dialog.querySelectorAll('[data-classify]'))
      button.onclick = () => {
        const key = button.dataset.classify
        if (key === status) return
        select(key)
        render()
        dialog.querySelector('[data-classify][aria-pressed=true]').focus({ preventScroll: true })
      }
    mountReviewForm(
      dialog.querySelector('.jr-fields'),
      item,
      trade,
      () => {
        if (!open) {
          const notes = { note: trade.note, review: trade.review }
          if (drawing) drawing.planNotes = structuredClone(notes)
          const pending = item.account.pending?.entryView
          if (pending?.planId === setup.planId) pending.planNotes = structuredClone(notes)
        }
        save()
      },
      !!setup,
      picture,
    )
  }
  if (fade && !open && !working) select('faded')
  render(preview)
  document.body.append(dialog)
  dialog.onclose = () => {
    dialog.remove()
    if (dialog.returnValue === 'replay' && returnToReplay) returnToReplay()
    else done?.(setup)
    if (dialog.returnValue === 'gallery') gallery()
  }
  quickKeys(dialog)
  dialog.showModal()
  dialog.querySelector('[data-done]').focus({ preventScroll: true })
}
const stamp = (t) => date(t) + ' · ' + clock(t)
const jumpButton = () =>
  `<button data-jump title="Open the full chart at entry">${icon(LocateFixed)} Jump to trade</button>`

// Both journal charts share the session's drawing tools, never its execution clock.
const transport = () => `
  <button data-step="-1" aria-label="Previous candle" title="Previous candle">${icon(StepBack, 14)}</button>
  <button data-play aria-label="Play trade" title="Play trade">${icon(Play, 14)}</button>
  <button data-step="1" aria-label="Next candle" title="Next candle">${icon(StepForward, 14)}</button>
  <button data-at="entry">Entry</button>
  <input type="range" min="0" aria-label="Inspect trade" step="1">
  <button data-at="exit">Exit</button>
  <button data-at="later" title="See how the plan developed after your exit">After exit</button>
  <output></output>`

async function reviewTape(catalog, item, t, source, base) {
  const { symbol, journal } = t
  const through = reviewThrough(item, t, base)
  if (journal?.bars?.length) {
    const current = ['NQ-60', 'ES-60'].includes(source)
      ? weeklyData(catalog?.[source], source)?.minutes
      : null
    const saved = extendArchive(
      journal.bars,
      current,
      Math.min(through, (t.end ?? t.start) + 86400),
    )
    return { data: { [symbol]: saved } }
  }
  if (source === 'NQ-1' || (t.setupOnly && base === 1 && journal.tf <= 900)) {
    // Limit second-data reads to the selected instrument and its follow-through.
    const until = Math.min(through, (t.end ?? t.start) + 86400)
    const feed = await journalFeed(catalog, symbol, base, t.start, until, source)
    return { data: { [symbol]: feed } }
  }
  return windowAt(catalog, source, t.end ?? t.start)
}

function tradeReader(dialog, item, t, tape, state, bounds, editing, jump) {
  const $ = (q) => dialog.querySelector(q)
  const { symbol } = t
  const { base } = state
  const a = tape.data[symbol]
  const { first, last } = bounds
  const frame = () => state.tf[symbol]
  const range = () =>
    replayRange(t, bounds, a, reviewThrough(item, t, base), item.drawings, frame())
  const cursor = $('.review-scrub input')
  const later = $('[data-at=later]')
  const play = $('[data-play]')
  const exit = last - first
  let entryOnly = jump
  const now = () =>
    entryOnly
      ? t.start
      : +cursor.value === exit
        ? (t.end ?? t.start)
        : Math.max(t.start, a[(first + Number(cursor.value)) * 6])
  const saved = () => originalDrawings(t, now(), entryOnly)
  let timer
  function pause() {
    if (!timer) return
    clearInterval(timer)
    timer = null
    play.innerHTML = icon(Play, 14)
    play.title = 'Play trade'
    play.setAttribute('aria-label', play.title)
  }
  const { max, focus } = range()
  cursor.max = max
  cursor.value = jump ? 0 : focus
  cursor.disabled = !max
  play.disabled = !max
  later.hidden = max === exit || (t.end == null && !t.setupOnly)
  if (t.setupOnly) {
    $('[data-at=entry]').textContent = 'Setup'
    later.textContent = 'After setup'
    later.title = 'Inspect later candles revealed in this replay'
    cursor.setAttribute('aria-label', 'Inspect setup')
  }
  $('[data-at=exit]').hidden = t.end == null
  const root = $('.review-plot')
  root.replaceChildren()
  const plan = () => linkedDrawing(t, state.drawings)
  const tools = reviewTools(
    dialog,
    item,
    state,
    editing,
    saved,
    pause,
    t.setupOnly || !!(linkedDrawing(t, saved() || []) && !plan()),
  )
  const chart = chartReader(
    root,
    state,
    symbol,
    tape,
    now,
    tools,
    () => entryOnly || t.end == null || now() < t.end,
    plan,
    Math.max(2400, max + 128),
  )
  function paint(reset = false) {
    tools.display()
    const time = now()
    const past = t.setupOnly ? time > t.start : t.end != null && time > t.end
    const out = $('.review-scrub output')
    out.textContent = stamp(time) + ' ' + sourceZone(symbol)
    out.classList.toggle('after-exit', past)
    cursor.setAttribute('aria-valuetext', out.textContent)
    $('[data-step="-1"]').disabled = +cursor.value === 0
    $('[data-step="1"]').disabled = +cursor.value === max
    $('[data-at=entry]').setAttribute('aria-pressed', String(entryOnly))
    $('[data-at=exit]').setAttribute('aria-pressed', String(!entryOnly && time === t.end))
    later.setAttribute('aria-pressed', String(past))
    chart.update(reset)
  }
  function move(value, atEntry = false, reset = false) {
    chart.cancel()
    cursor.value = value
    entryOnly = atEntry
    paint(reset)
  }
  function step(dir) {
    const i = reviewStep(a, first, +cursor.value, exit, max, frame(), symbol, dir)
    move(i, i === 0 && dir < 0)
    if (i === max) pause()
  }
  for (const b of dialog.querySelectorAll('[data-step]'))
    b.onclick = () => {
      pause()
      step(+b.dataset.step)
    }
  play.onclick = () => {
    if (timer) return pause()
    tools.refresh()
    if (+cursor.value === max) move(0, true, true)
    play.innerHTML = icon(Pause, 14)
    play.title = 'Pause trade'
    play.setAttribute('aria-label', play.title)
    timer = setInterval(() => step(1), 450)
  }
  dialog.addEventListener('keydown', (e) => {
    if (
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.target.closest('input,textarea,select,summary,[contenteditable=true]')
    )
      return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      pause()
      step(e.key === 'ArrowRight' ? 1 : -1)
    } else if (e.key === ' ' && !e.repeat && !e.target.closest('button')) {
      e.preventDefault()
      play.click()
    }
  })
  cursor.oninput = () => {
    pause()
    move(cursor.value, +cursor.value === 0 && exit > 0)
  }
  $('[data-at=entry]').onclick = () => {
    pause()
    move(0, true, true)
  }
  $('[data-at=exit]').onclick = () => {
    pause()
    move(exit, false, true)
  }
  later.onclick = () => {
    pause()
    const target = range().focus
    move(target > exit ? target : max, false, true)
  }
  paint(true)
  return {
    pause,
    resetView: chart.resetView,
    refresh() {
      tools.refresh()
      paint(true)
    },
    changeFrame(tf) {
      pause()
      state.tf[symbol] = tf
      tools.refresh()
      paint(true)
    },
    destroy() {
      pause()
      tools.destroy()
      chart.destroy()
    },
  }
}

export async function jumpToEntry(
  item,
  t,
  catalog,
  returnToReplay,
  editing,
  onBack,
  canReturn = true,
  look,
) {
  if (document.querySelector('#entryChart')) return
  const { symbol, journal, entryView } = t
  const base = journal?.entryBase || entryView?.base || journal?.base || item.base
  const source = journal?.entrySource || entryView?.source || journal?.source || item.source
  const tf = entryView?.tf || reviewFrame({ ...t, end: t.end ?? t.start }, base, item.tf?.[symbol])
  const drawings = journal?.entryDrawings ?? entryView?.drawings
  const saved = drawings ?? journal?.drawings
  const price = journal?.entryPrice ?? entryView?.price ?? t.entry
  const caption = t.setupOnly
    ? 'Saved setup · No fill'
    : drawings
      ? 'Entry drawings'
      : saved
        ? 'Drawings saved at exit'
        : 'No archived drawings'
  const dialog = document.createElement('dialog')
  dialog.id = 'entryChart'
  dialog.setAttribute('aria-label', t.setupOnly ? 'Setup chart' : 'Trade entry chart')
  dialog.innerHTML = `<div class="review-head">
    <button data-back>${icon(ChevronLeft)} Journal</button>
    <b>${esc(symbol)} <span class="${t.dir > 0 ? 'rise' : 'fall'}">${t.dir > 0 ? 'Long' : 'Short'}</span> · ${formatPrice(symbol, price)}</b>
    <time>${stamp(t.start)} ${sourceZone(symbol)}</time>
    ${t.setupOnly ? `<span class="jr-setup-prices"><span class="fall">SL ${formatPrice(symbol, t.stop)}</span><span class="rise">TP ${formatPrice(symbol, t.target)}</span></span>` : ''}
    <small data-snapshot>${caption}</small>
    <div class="grow"></div>
    <select aria-label="Chart interval">${frameOptions(frames, tf)
      .filter((n) => n >= base)
      .map((n) => `<option value="${n}" ${n === tf ? 'selected' : ''}>${label(n)}</option>`)
      .join('')}</select>
    <button data-fit>Fit</button>
    <button data-return ${canReturn ? '' : 'hidden'}>${icon(RotateCcw)} Return to replay</button>
    </div><div class="review-plot">Opening entry chart…</div>
    <div class="review-scrub" hidden>${transport()}</div>`
  let chart
  const root = dialog.querySelector('.review-plot')
  dialog.querySelector('[data-back]').onclick = () => dialog.close()
  dialog.querySelector('[data-return]').onclick = () => dialog.close('replay')
  dialog.querySelector('[data-fit]').onclick = () => chart?.resetView()
  dialog.onclose = () => {
    chart?.destroy()
    dialog.remove()
    if (dialog.returnValue === 'replay') returnToReplay()
    else onBack?.()
  }
  document.body.append(dialog)
  dialog.showModal()
  try {
    const tape = await reviewTape(catalog, item, t, source, base)
    if (!dialog.open) return
    const bounds = reviewBounds(
      { start: t.start, end: t.end ?? t.start },
      base,
      tape.data[symbol],
      source,
    )
    if (!bounds) throw Error('Entry candles are unavailable in local history.')
    const state = reviewState(item, symbol, source, base, tf, look, {
      ...t,
      symbol,
      start: bounds.entryBar,
      end: bounds.exitBar,
      dir: t.dir,
      entry: price,
      qty: journal?.entryQty ?? entryView?.qty ?? t.qty,
    })
    if (t.setupOnly) state.hideFills = true
    state.entryCaption = caption
    state.exitSnapshot = journal?.drawings || null
    dialog.querySelector('.review-scrub').hidden = false
    chart = tradeReader(dialog, item, t, tape, state, bounds, editing, true)
    dialog.querySelector('.review-head select').onchange = (e) => chart.changeFrame(+e.target.value)
  } catch (error) {
    chart?.destroy()
    chart = null
    dialog.querySelector('.review-tools')?.remove()
    dialog.querySelector('.review-scrub').hidden = true
    if (t.setupOnly && t.candles?.length) {
      // Weekly downloads can be removed or replaced. Keep the saved snapshot
      // accessible without inventing sub-bars or a later replay.
      root.innerHTML = `<div class="jr-saved-view">${setupSvg(t, item, look)}<p>Saved setup · Local replay history unavailable</p></div>`
      dialog.querySelector('.review-head select').hidden = true
      dialog.querySelector('[data-fit]').hidden = true
    } else root.textContent = error.message
  }
}

export function reviewState(item, symbol, source, base, tf, look, trade) {
  return {
    ...item,
    ...journalChart(item, look?.previewTheme),
    base,
    source,
    active: symbol,
    tf: { [symbol]: tf },
    countdown: false,
    topMargin: 18,
    bottomMargin: 15,
    hide: !!item.hide,
    quickTrade: false,
    hideFills: false,
    zone: sourceZone(symbol),
    rightBars: 10,
    hideStudies: true,
    orderFlow: {},
    research: false,
    chartStudies: {},
    pine: {},
    drawings: item.drawings,
    account: { ...item.account, trades: [trade], open: null, pending: null },
  }
}
export async function reflectTrade(
  item,
  index,
  catalog,
  { save, gallery, done, returnToReplay, editing, look },
) {
  if (document.querySelector('#reflection')) return
  const t = item.account.trades[index]
  if (!t) return
  const { symbol, journal } = t
  const base = journal?.base || item.base
  const source = journal?.source || item.source
  const dialog = document.createElement('dialog')
  dialog.id = 'reflection'
  const price = (v) => formatPrice(symbol, v)
  const money = (n) => cashLabel(symbol, n)
  const sign = item.hidePL ? '' : t.net < 0 ? 'fall' : t.net > 0 ? 'rise' : ''
  const detail = (title, value, caption) =>
    `<div><span>${title}</span><b>${value}</b><small>${caption}</small></div>`
  const level = (v) => (v > 0 ? price(v) : '—')
  const start = reviewFrame(t, base, item.tf?.[t.symbol])
  const total = item.account.trades.length
  const side = t.dir > 0 ? 'Long' : 'Short'
  const hasVideo = typeof window.toptickTradeVideo === 'function'
  dialog.setAttribute('aria-label', 'Journal trade #' + (index + 1))
  const session = tradeSession(t)
  const day = new Date(session.local * 1000).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  const frameOptionsHtml = frameOptions(frames, start)
    .filter((n) => n >= base)
    .map((n) => `<button data-interval="${n}" aria-pressed="${n === start}">${label(n)}</button>`)
    .join('')
  dialog.innerHTML = `
    <div class="review-head"><b>${icon(NotebookPen, 18)} Journal</b><span title="${esc(item.name)}">${esc(item.name)}</span>
    <div class="jr-nav"><button data-move="-1" aria-label="Previous trade" ${index ? '' : 'disabled'}>${icon(ChevronLeft)}</button>
    <strong>Trade ${index + 1} of ${total}</strong>
    <button data-move="1" aria-label="Next trade" ${index + 1 < total ? '' : 'disabled'}>${icon(ChevronRight)}</button></div>
    <div class="grow"></div><small data-local>${icon(Check, 14)} Saved locally</small>
    ${jumpButton()}
    ${hasVideo ? `<button data-create-video>${icon(Film)} Create video</button>` : ''}
    ${gallery ? `<button data-gallery>${icon(List)} All trades</button>` : ''}
    <button data-done title="Done · ⌘ Enter">${gallery ? 'Back to replay' : 'Done'}</button></div>
    <div class="jr-layout">
      <div class="jr-right">
        <div class="review-summary">
          <div class="jr-symbol"><div><strong>${esc(symbol)}</strong> <b class="jr-side ${t.dir > 0 ? 'rise' : 'fall'}">${side}</b> <span>× ${esc(quantity(t))} · ${label(start)}</span></div>
          <small>${day} <span>·</span> <b data-session-label></b> <span>·</span> ${session.time} ET</small></div>
          <div class="grow"></div>
          <strong class="${sign}" data-net><small>Net P&amp;L</small>${item.hidePL ? '••••' : (t.net > 0 ? '+' : '') + money(t.net)}</strong>
          <button data-expand aria-label="Expand chart" title="Expand chart" aria-expanded="false">${icon(Maximize2, 17)}</button>
        </div>
        <div class="review-plot">Opening local candles…</div>
        <div class="review-scrub">
          <details class="jr-interval"><summary aria-label="Chart interval">${label(start)}</summary><div>${frameOptionsHtml}</div></details>
          <button data-fit>Fit</button>
          ${transport()}</div>
        <div class="jr-execution">
          ${detail('Entry', price(t.entry), clock(t.start) + ' ' + sourceZone(symbol))}
          ${detail('Exit', price(t.exit), esc(t.why) + ' · ' + clock(t.end) + ' ' + sourceZone(symbol))}
          ${detail('Stop loss', level(t.stop), '')}
          ${detail('Target', level(t.target), '')}
          ${item.hidePL ? detail('Fees', '••••', '') : detail('Fees', money(fees(t)), money(t.gross) + ' gross')}
        </div>
        ${journal ? '' : '<div class="jr-hint">Earlier trade · using current session markings</div>'}
      </div>
      <div class="jr-fields"></div>
    </div>`
  const $ = (q) => dialog.querySelector(q)
  const root = $('.review-plot'),
    frame = $('.jr-interval')
  document.body.append(dialog)
  let chart, next
  const expanded = $('[data-expand]')
  function toggleChart() {
    const open = dialog.classList.toggle('jr-expanded')
    expanded.innerHTML = icon(open ? ChartCandlestick : Maximize2, 17)
    expanded.title = open ? 'Back to journal' : 'Expand chart'
    expanded.setAttribute('aria-label', expanded.title)
    expanded.setAttribute('aria-expanded', String(open))
    requestAnimationFrame(() => {
      if (dialog.open) chart?.resetView()
    })
  }
  expanded.onclick = toggleChart
  $('[data-fit]').onclick = () => chart?.resetView()
  dialog.oncancel = (event) => {
    if (frame.open) {
      event.preventDefault()
      frame.open = false
    } else if (dialog.classList.contains('jr-expanded')) {
      event.preventDefault()
      toggleChart()
    }
  }
  dialog.addEventListener(
    'click',
    (e) => {
      for (const el of dialog.querySelectorAll('.jr-choice[open],.jr-interval[open]'))
        if (!el.contains(e.target)) el.open = false
    },
    true,
  )

  $('[data-done]').onclick = () => dialog.close()
  $('[data-jump]').onclick = () => {
    chart?.pause()
    jumpToEntry(
      item,
      t,
      catalog,
      () => dialog.close('replay'),
      editing,
      () => chart?.refresh(),
      true,
      look,
    )
  }
  if (hasVideo)
    $('[data-create-video]').onclick = () => {
      chart?.pause()
      window.toptickTradeVideo?.(item, index, catalog)
    }
  if (gallery) $('[data-gallery]').onclick = () => dialog.close('gallery')
  for (const button of dialog.querySelectorAll('[data-move]'))
    button.onclick = () => {
      next = index + Number(button.dataset.move)
      dialog.close()
    }
  dialog.onclose = () => {
    chart?.destroy()
    dialog.remove()
    if (next != null)
      reflectTrade(item, next, catalog, { save, gallery, done, returnToReplay, editing, look })
    else if (dialog.returnValue === 'gallery') gallery()
    else if (dialog.returnValue === 'replay' && returnToReplay) returnToReplay()
    else done?.(index)
  }
  const offer = mountReviewForm($('.jr-fields'), item, t, save)
  quickKeys(dialog)
  dialog.showModal()
  $('[data-done]').focus({ preventScroll: true })

  try {
    const tape = await reviewTape(catalog, item, t, source, base)
    // A fast Jump can open the full chart before the journal finishes
    // loading. Wait to mount the covered chart until it has visible bounds.
    // This also avoids two chart layouts in the same WebKit resize cycle.
    const entry = document.querySelector('#entryChart[open]')
    if (entry)
      await new Promise((resolve) => entry.addEventListener('close', resolve, { once: true }))
    if (!dialog.open) return
    const a = tape.data[symbol]
    if (journal && !journal.signalsChecked) {
      offer(detectTradeContext(t, { ...journal, drawings: journal.drawings || [] }, tape.data))
    }
    const bounds = reviewBounds(t, base, a, source)
    if (!bounds)
      throw Error(
        'This trade is outside local candle coverage. Its prices and notes are still saved.',
      )
    const { entryBar, exitBar } = bounds
    const state = reviewState(item, symbol, source, base, start, look, {
      ...t,
      start: entryBar,
      end: exitBar,
    })
    chart = tradeReader(dialog, item, t, tape, state, bounds, editing, false)
    for (const choice of frame.querySelectorAll('button'))
      choice.onclick = () => {
        chart.changeFrame(+choice.dataset.interval)
        frame.querySelector('summary').textContent = choice.textContent
        for (const row of frame.querySelectorAll('button'))
          row.setAttribute('aria-pressed', String(row === choice))
        frame.open = false
      }
  } catch (error) {
    chart?.destroy()
    chart = null
    dialog.querySelector('.review-tools')?.remove()
    dialog.querySelector('.review-scrub').hidden = true
    root.textContent = error.message
    expanded.hidden = true
  }
}
