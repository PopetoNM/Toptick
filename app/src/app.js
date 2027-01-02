import { practice, addPractice, practiceStart } from './practice-feed.js'
import { microHistory, showMicroHistory } from './micro-history.js'
import { planBalance } from './position-view.js'
import { bindUpdateSettings } from './update-settings.js'
import { updateNotice } from './app-update.js'
import { browseFirms, accountSummary } from './challenge.js'
import { mountGrind } from './grind.js'
import { beginnerTour } from './beginner-tour.js'
import './trade-video.js'
import { cutoffDay, endCalendar, endField, setEndBounds } from './end-calendar.js'
import { intervalInput, startsInterval } from './interval-input.js'
import { editIntervals, presets } from './intervals.js'
import { intervalBar, renderIntervalBar } from './interval-picker.js'
import { entryView } from './journal-context.js'
import { resumeJournal, recordTrades, cleanSession, branchTitle } from './journal.js'
import {
  checkEntries,
  planTouches,
  linkPlanEdit,
  positionTrade,
  recordPlan,
  restoreDrawings,
  retainAnchors,
  syncPlans,
} from './journal-position.js'
import { setupDrawing } from './journal-setup.js'
import { reviewSession } from './review-session.js'
import { jumpToEntry, reflectTrade, reflectPosition } from './review.js'
import { secondScreen } from './synced-screen.js'
import { escapeHtml as esc } from './markup.js'
import { visibleProfiles, pineCount } from './study-options.js'
import { levelsFor, reviseLevels } from './order-levels.js'
import {
  chartSpecs,
  chooseWorkspace,
  multi,
  paneCount,
  setViewFrame,
  toggleViewLink,
  workspaceOptions,
} from './workspace.js'
import { classifyBreak } from './breaks.js'
import { sessionsFor, jumpMenu, editJumps, resolveJump, shortcuts } from './jumps.js'
import { mountNews, registerWeeklyNews } from './news.js'
import { weeklyUpdates } from './weekly.js'
import { updatePanel } from './market-data-panel.js'
import { createTape, mountTape } from './tape-flow.js'
import { createBTCFlow, mountBTC } from './btc-flow.js'
import { readDetail, readBTC, tradeStorage } from './trade-data.js'
import { openPineEditor } from './pine-editor.js'
import { drawingBar, editLabel, sizes, thickness, patterns } from './drawing-ui.js'
import {
  styleOf,
  toolStyle,
  remembersStyle,
  rememberStyle,
  appearance,
  labelable,
  startsLabel,
  filledShape,
  angled,
  frameGroup,
  styled,
  visibleAt,
} from './drawing-style.js'
import { inspector, tab, page, footer } from './inspector.js'
import {
  createIcons,
  LayoutGrid,
  CalendarDays,
  ChevronLeft,
  ChevronDown,
  Pencil,
  GripVertical,
  Zap,
  PanelsTopLeft,
  Maximize,
  PaintBucket,
  Settings,
  RefreshCw,
  FastForward,
  Search,
  Undo2,
  Redo2,
  Layers,
  List,
  Notebook,
  Trophy,
  X,
  Play,
  Pause,
  StepForward,
  SkipBack,
  Info,
} from 'lucide'
import {
  tools,
  toolIcons,
  rememberTool,
  favoriteTools,
  drawingVisibilityLabel,
  toolbox,
  splitButton,
  toolMenu,
} from './toolbox.js'
import {
  market,
  microLSE,
  providerCredit,
  minuteProvider,
  setMinuteProvider,
  marketSymbols,
  isExtra,
  hasSeconds,
  lseCredit,
  lseReplay,
  formatPrice,
  snapPrice,
  cashLabel,
  sourceZone,
} from './markets.js'
import { chartPreferences, defaultLevels, parseLevels, paletteFor } from './preferences.js'
import { assignFrame, linkFrames, calendarLabel, displayTime, zones } from './chart-time.js'
import { openIndicators, indicatorCount, researchCount } from './indicators.js'
import { mount, label, frames } from './chart.js'
import {
  elapsedStep,
  nextDelay,
  nextUpdateIndex,
  playbackMode,
  secondCursor,
  secondSource,
  switchPace,
  useSeconds,
} from './replay-clock.js'
import {
  defaults,
  point,
  clock,
  date,
  day,
  round,
  lower,
  bar,
  bucket,
  afterBucket,
  account,
  metrics,
  submitEntry,
  reducePosition,
  setExitTargets,
  processBar,
  atCutoff,
  skipFlat,
} from './engine.js'
import { liveEnabled, liveOptions } from './live-flow.js'
import { mountFlow } from './flow-panel.js'
import { isProfile, sessionTool } from './orderflow.js'
import { profileControls, flowValues, readFlow } from './profile-ui.js'
import {
  microSpan,
  profileHistory,
  checkSecondCursor,
  catalogue,
  registerWeeklyHistory,
  calendarDay,
  available,
  nearest,
  nextOpen,
  windowAt,
  coversReplayTime,
} from './history.js'
import { funded, nextAttempt, payoutTotal, savePayout, tradingNet, restartRules } from './prop.js'
import { firmDialog, firmPanel, mountFirmPicker, pickerHTML } from './prop-ui.js'
import { backtestEnd, makeSession, trashSession, restoreSession } from './session-store.js'
import { applyAppearance, marketVisible, usesMarket } from './workspace-settings.js'
import { mountSessionDesign, sessionFields } from './session-design.js'
import { showSessions } from './sessions.js'
import { createContextMenu } from './context-menu.js'
import { duplicateDrawing, isPosition, pricePlan } from './geometry.js'
import { changeExit, mountPartialExits } from './partials.js'
import { mountOrder } from './order.js'
const icons = {
  LayoutGrid,
  CalendarDays,
  ChevronLeft,
  ChevronDown,
  Pencil,
  GripVertical,
  Zap,
  PanelsTopLeft,
  Maximize,
  PaintBucket,
  Settings,
  RefreshCw,
  FastForward,
  Search,
  Undo2,
  Redo2,
  Layers,
  List,
  Notebook,
  Trophy,
  X,
  Play,
  Pause,
  StepForward,
  SkipBack,
  Info,
  ...toolIcons,
}
const $ = (q) => document.querySelector(q),
  refreshIcons = () =>
    createIcons({ icons, attrs: { width: 17, height: 17, 'stroke-width': 1.65 } })
const ic = (name) => '<i data-lucide="' + name + '"></i>'
const btn = (a, icon, title, active = false, cls = '') =>
  '<button class="icon ' +
  cls +
  (active ? ' active' : '') +
  '" title="' +
  title +
  '" aria-label="' +
  title +
  '" data-do="' +
  a +
  '">' +
  ic(icon) +
  '</button>'
const num = (n, p = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p })
const money = (n, p) => cashLabel(s?.active, n, p)
const tone = (n) => (n < 0 ? 'fall' : n > 0 ? 'rise' : '')
const options = (items, selected) =>
  items
    .map(
      ([v, title]) =>
        '<option value="' +
        v +
        '" ' +
        (String(v) === String(selected) ? 'selected' : '') +
        '>' +
        esc(title) +
        '</option>',
    )
    .join('')
const field = (key, title, val, min = 0, step = 1) =>
  '<label>' +
  title +
  '<input type="number" id="' +
  key +
  '" min="' +
  min +
  '" step="' +
  step +
  '" value="' +
  val +
  '" required></label>'
const read = (k) => Number($('#' + k).value)
const sep = '<div class="sep"></div>',
  grow = '<div class="grow"></div>'
const head = (title, act = 'dismiss') =>
  '<div class="heading">' + esc(title) + btn(act, 'x', 'Close') + '</div>'
const stamp = (t) => calendarLabel(t) + ' ' + clock(t)
const key = 'micro-replay-v1'
const native = window.webkit?.messageHandlers?.storage
let db
function restoreDatabase() {
  if (window.sessionsReadOnly) return null
  let saved = window.localSessions
  if (saved === undefined) {
    // The Windows bridge omits localSessions for both a new and a locked store.
    // Ask only in that case to avoid transferring a large database twice.
    if (window.toptickNative) {
      const state = window.toptickNative.load()
      if (state.readOnly || state.initial != null) return null
    }
    const raw = localStorage.getItem(key)
    if (raw === null) return { items: [] }
    saved = JSON.parse(raw)
  }
  const { items, last, deleted = [] } = saved
  if (!Array.isArray(items) || !Array.isArray(deleted) || typeof last !== 'string') return null
  if (last ? !items.some((item) => item.id === last) : !items.length && !deleted.length) return null
  for (const item of [...items, ...deleted.map((row) => row.item)]) {
    if (
      typeof item?.source !== 'string' ||
      !item.source.trim() ||
      !Number.isSafeInteger(item.at) ||
      !Array.isArray(item.account?.trades)
    )
      return null
    cleanSession(item)
  }
  return saved
}
let companion
let s,
  feeds = {},
  time,
  charts = {},
  playing = false,
  timer,
  replayFallback,
  toastTimer,
  tool = 'cursor',
  selected = null,
  planSelection = null,
  undo = [],
  redo = [],
  panel = 'challenge',
  showBoth = true,
  loading = false

const now = () => time.times[s.i],
  active = () => s.active
const mark = (symbol) => bar(feeds[symbol], lower(feeds[symbol], now() + 1, 6) - 1, symbol)?.close
const values = () => metrics(s.account, s.account.open ? mark(s.account.open.symbol) : 0)
const modal = $('#modal')
let catalog = {},
  personalHistory = false
let flowPanel, newsPanel
const weeklyBridge = window.webkit?.messageHandlers?.weekly
function sourceLabel(id) {
  if (practice(id))
    return (id.startsWith('pair') ? 'MNQ + MES' : id.split('-')[0]) + ' · Practice · 1s'
  if (microLSE(id))
    return (
      (id.startsWith('pair-') ? 'MNQ + MES' : id.split('-')[0]) + ' · 1s · London Strategic Edge'
    )
  if (id === 'NQ-1') return 'NQ · ' + lseReplay + ' · London Strategic Edge'
  if (id === 'NQ-60' || id === 'ES-60')
    return id.split('-')[0] + ' · 1m · ' + minuteProvider(id.split('-')[0])
  const [symbol, base] = id.split('-')
  return symbol + ' only · ' + label(+base) + ' · ' + num(catalog[id].rows, 0) + ' bars'
}
function visibleMarket(id) {
  return !catalog?.[id]?.recoveryOnly && marketVisible(db?.dashboard, id)
}
function openMarketSettings() {
  if (modal.open) modal.close()
  sessions('Settings')
}
const marketState = { supported: !!weeklyBridge, bytes: {} }
async function cloudMarket(symbol, op) {
  const id = symbol + '-60'
  if (
    !weeklyBridge ||
    !['NQ', 'ES'].includes(symbol) ||
    !['load', 'download', 'delete'].includes(op)
  )
    throw Error('Market data service unavailable.')
  if (
    op !== 'load' &&
    (updates.state().busy ||
      updates.ticks?.state().busy ||
      micros?.state().busy ||
      (updates.state().pending && symbol === 'NQ'))
  )
    throw Error('Finish the current update or reopen the session first.')
  if (op === 'delete' && usesMarket(db, id))
    throw Error('A saved replay uses these minutes. Hide the market to keep your history.')
  if (op === 'download' && s?.source === id)
    throw Error('Open another replay first to keep this chart on its original data.')
  const response = await weeklyBridge.postMessage('market:' + symbol + ':' + op)
  const data = JSON.parse(response)
  if (data?.symbol !== symbol || !Array.isArray(data.bars))
    throw Error('No valid market data received.')
  if (op === 'delete') {
    if (data.bars.length) throw Error('Could not remove the download.')
    delete catalog[id]
  } else if (data.bars.length) {
    registerWeeklyHistory(catalog, data.bars, symbol)
  } else if (op === 'download') throw Error(data.status || 'No minutes available. Try again later.')
  setMinuteProvider(symbol, data.bars, data.legacyThrough)
  if (data.bars.length) updateSourceOption(id)
  marketState.bytes[symbol] = +data.bytes || 0
  if (symbol === 'NQ') updates.setCoverage(data.bars, data)
  return data.status || (op === 'delete' ? 'Download removed.' : 'Ready for offline replay.')
}
function updateSourceOption(id) {
  if (!modal.open) return
  const select = $('#create #source')
  if (select && visibleMarket(id) && !select.querySelector('option[value="' + id + '"]'))
    select.add(new Option(sourceLabel(id), id))
  const selected = select?.value || ($('#modal [data-do=selectDate]') && s?.source)
  if (selected === id && $('#date').value && $('#time').value)
    picker(id, wanted(), select ? null : s.endAt)
}
const updates = weeklyUpdates({
  bridge: weeklyBridge,
  apply(bars, news) {
    if (bars.length) {
      registerWeeklyHistory(catalog, bars)
      // The serialized minute array contains only ASCII numbers and delimiters.
      marketState.bytes.NQ = JSON.stringify(bars).length
    }
    registerWeeklyNews(news)
    if (!loading && s && time) {
      newsPanel?.(true)
      render()
    }
    if (bars.length) {
      updateSourceOption('NQ-60')
      $('#dashboard')?.refreshMarkets?.()
    }
  },
  applyTicks(entry) {
    if (!entry?.rows) return
    catalog['NQ-1'] = entry
    updateSourceOption('NQ-1')
    $('#dashboard')?.refreshMarkets?.()
  },
})
// Only the replaceable weekly snapshot needs to stay frozen during replay.
let micros
const browseHistory = () => showMicroHistory(micros, updates, s ? calendarDay(now()) : undefined)
const historyAction = () => (micros?.state().supported ? browseHistory : null)
const checkWeekly = (action) =>
  marketState.busy || micros?.state().busy
    ? Promise.resolve(false)
    : updates.check(action, () => s?.source === 'NQ-60')
function showUpdates() {
  if (modal.open) return modal.focus()
  dialog('App & market data updates', '<section class="weekly"></section>')
  updatePanel($('.weekly'), updates, checkWeekly, historyAction())
}
const mountUpdates = (root) =>
  bindUpdateSettings(root, weeklyBridge ? updates : null, checkWeekly, historyAction())
window.marketUpdates = showUpdates
window.showAppUpdate = updateNotice()

let chartStates = new Map()
const viewKey = () => (multi(s) && s.paneFocus ? 'view' + s.paneFocus : active())
const focused = () => chartStates.get(viewKey()) || s
const activeChart = (symbol) => charts[symbol === active() ? viewKey() : symbol]
const linkOn = () => (multi(s) ? !!s.viewLink : s.linkFrames !== false)
const sameGrid = () => showBoth || multi(s)
const repaintData = () => {
  if (s && time && !loading) render()
}
const marketTape = createTape({
  detail: (symbol, from, to) => readDetail(catalog, symbol, from, to),
  refresh: repaintData,
  save: tradeStorage.save,
})
const bitcoinTape = createBTCFlow({ read: readBTC, refresh: repaintData })
const tapeFor = (symbol) =>
  ['MNQ', 'NQ'].includes(symbol) ? marketTape : symbol === 'BTCUSDT' ? bitcoinTape : null
async function restoreTapes() {
  for (const name of ['MNQ', 'NQ']) {
    try {
      const file = await tradeStorage.load(name)
      if (file) await marketTape.restore(name, file)
    } catch (e) {
      show(name + ' tape could not be opened · ' + e.message)
    }
  }
}
function attachTape(root, symbol, changed) {
  const btc = symbol === 'BTCUSDT'
  return (btc ? mountBTC : mountTape)(root, {
    s: focused(),
    symbol,
    now,
    feed: api.feed,
    show,
    changed,
    tape: btc ? bitcoinTape : marketTape,
  })
}
let orderUI
let destination
const atEnd = () => s.i === time.times.length - 1 && !time.more
const finishedBacktest = () => s.endAt != null && atEnd()
async function source(id, at, endAt = s?.endAt) {
  if (coversReplayTime(time, catalog, id, at, endAt)) return time
  return windowAt(catalog, id, at, endAt)
}
function indexAt(tape, at) {
  const i = lower(tape.times, at + 1) - 1
  if (i < 0 || at - tape.times[i] >= Math.max(60, tape.base))
    throw Error(
      tape.id.startsWith('pair-')
        ? 'No shared bar at this time. Choose another trading time.'
        : 'No bar at this time. Choose a time within the available range.',
    )
  return i
}
function show(msg) {
  clearTimeout(toastTimer)
  $('#message').textContent = msg
  $('#message').hidden = false
  toastTimer = setTimeout(() => ($('#message').hidden = true), 3800)
}
window.snapshotCopied = () => show('Studio copied to clipboard')
let grind
function save() {
  if (!db) return
  if (s && time) {
    recordTrades(s, focused(), feeds)
    db.last = s.id
    s.at = now()
    if (s.endAt != null) s.endReached = atEnd()
  } else if (db.last !== '' && !db.items.some((item) => item.id === db.last)) return
  return persistDatabase()
}
function persistDatabase() {
  try {
    if (native) native.postMessage(JSON.stringify(db))
    else localStorage.setItem(key, JSON.stringify(db))
    $('#saved').textContent = 'Saved'
    return true
  } catch {
    window.saveError()
    return false
  }
}
window.saveError = () => {
  if (!db) return
  $('#saved').textContent = 'Save failed'
  const warning = $('#reflection [data-local]')
  if (warning) warning.textContent = 'Save failed · check disk space'
  show('Could not write session data. Check free disk space.')
}
function hideSessions() {
  if (!s) return
  $('main').inert = $('header').inert = false
  $('#dashboard').hidden = true
  grind?.sync()
  $('#dashboard').disposeJournal?.()
  $('#dashboard').replaceChildren()
  $('#dashboard').onclick = null
  $('#dashboard').refreshMarkets = null
  refresh()
}
async function load(next, provided, form) {
  pause()
  loading = true
  try {
    resumeClock = null
    if (!provided) updates.commit()
    if (
      (next.source.startsWith('NQ-') || next.source === 'ES-60') &&
      !available(catalog, next.source).has(calendarDay(next.at))
    )
      throw Error(
        next.active +
          ' data unavailable for this date. Check Settings → Markets. Your session is saved.',
      )
    const tape = provided || (await source(next.source, next.at, next.endAt ?? null))
    if (form && (!modal.open || !form.isConnected)) return
    if (tape.id !== next.source || tape.base !== next.base || tape.endAt !== (next.endAt ?? null))
      throw Error('Replay source does not match the saved session.')
    const i = indexAt(tape, next.at)
    if (orderUI) setOrder(false)
    time = tape
    feeds = tape.data
    s = next
    resumeJournal(s)
    dismissLog()
    s.i = i
    syncPlans(s, feeds, s.at)
    if (!s.studio) {
      // Preserve the saved price, drawings, account and orders when migrating v1.
      if (s.base === 60 && s.tf.MNQ === 60 && s.tf.MES === 180) s.tf = { MNQ: 14400, MES: 900 }
      s.speed = 100
      s.realTime = true
      s.studio = 2
    }
    // Older slow second sessions used wall-clock waits between sparse records.
    s.byUpdate ??= s.base === 1 && s.realTime !== false && !s.step && s.speed <= 10
    if (!multi(s) && s.linkFrames !== false && s.source.startsWith('pair-'))
      assignFrame(s, s.tf.MNQ)
    if (!db.items.includes(s)) db.items.unshift(s)
    showBoth = !multi(s) && s.both && Object.keys(feeds).length === 2
    selected = null
    tool = 'cursor'
    undo = []
    redo = []
    panel = 'challenge'
    $('#panel').style.width = s.panelWidth ? s.panelWidth + 'px' : ''
    hideSessions()
    layout()
    save()
    $('#startup')?.remove()
    document.title = 'Toptick  ·  ' + s.name + '  —  Offline'
  } finally {
    loading = false
    grind?.sync()
  }
}
function activatePane(i) {
  if (!multi(s) || i === s.paneFocus || loading) return
  s.paneFocus = i
  selected = null
  for (const chart of Object.values(charts)) chart.cancel()
  chrome()
  side()
  refresh()
  save()
}
function mountViews() {
  const root = $('#charts')
  chartStates = new Map()
  if (multi(s) && s.paneFocus >= paneCount(s)) s.paneFocus = 0
  for (const { key, symbol, state, index } of chartSpecs(s)) {
    chartStates.set(key, state)
    const perPane = {
      ...api,
      state: () => state,
      activate: (name) => (multi(s) ? activatePane(index) : api.activate(name)),
      isFocused: () => viewKey() === key,
      range: (_, info) => api.range(key, info),
      sync: (_, t) => api.sync(key, t),
      flowSpace: () => api.flowSpace(key),
      flowHover: (_, value) => {
        if (viewKey() === key) flowPanel?.hover?.(value)
      },
      liveResult: (_, profile, status) => {
        if (viewKey() === key) flowPanel?.(profile, status)
      },
      selected: () => (multi(s) && key !== viewKey() ? null : selected),
      tape: tapeFor(symbol),
      days: () => time.days,
      allMinutes: (name, redraw) => profileHistory(catalog, name, Infinity, redraw, 60, time.id),
    }
    const c = (charts[key] = mount(root, symbol, perPane))
    c.el.dataset.pane = String(index)
  }
}
function layout() {
  popup.close()
  Object.values(charts).forEach((c) => c.destroy())
  $('#charts').replaceChildren()
  charts = {}
  mountViews()
  split()
  if (orderUI && $('#orderSymbol').textContent !== active()) setOrder(true)
  chrome()
  side()
  render(true)
}

let alignJob
function alignCharts() {
  if (alignJob || !s || (!sameGrid() && !companion)) return
  alignJob = requestAnimationFrame(() => {
    alignJob = null
    if (!s || (!sameGrid() && !companion)) return
    const key = showBoth && !companion ? 'MNQ' : viewKey()
    if (charts[key]) api.range(key, charts[key].rangeInfo())
  })
}

const popup = createContextMenu()
function ticket(symbol, preview, source) {
  if (loading) return
  pause()
  if (!showBoth && active() !== symbol) {
    if (multi(s)) chooseWorkspace(s, 'single')
    s.active = symbol
    layout()
    save()
  } else api.activate(symbol)
  if (!orderUI) setOrder(true)
  const view = source ?? focused()
  const drawing = s.drawings[selected]
  if (
    preview.at == null &&
    !s.hide &&
    !s.account.open &&
    !s.account.pending &&
    drawing?.symbol === symbol &&
    isPosition(drawing.type) &&
    visibleAt(drawing, view.tf[symbol]) &&
    pricePlan(drawing).side === preview.side
  )
    preview = { ...pricePlan(drawing), kind: 'Market', drawing }
  if (preview.drawing) {
    preview.drawing.planId ??= crypto.randomUUID()
    preview.planId = preview.drawing.planId
  }
  orderUI.preview(preview, entryView(view, symbol))
  chrome()
}
function copyPrice(price, symbol) {
  const value = price.toFixed(market(symbol).precision)
  if (native) window.webkit.messageHandlers.studio.postMessage('price:' + value)
  else
    navigator.clipboard.writeText(value).then(
      () => show('Price copied'),
      () => show('Could not copy price'),
    )
}
window.priceCopied = () => show('Price copied')
let previewDrawing, previewHide
// Use the free space in the chart header first. Keep both strips
// draggable, including at the narrowest supported window size.
function dockTools() {
  const gap = $('#top .grow')
  if (!gap || !s) return
  const bounds = gap.getBoundingClientRect()
  const start = $('#workspace').getBoundingClientRect().left
  let x = bounds.right - 6
  for (const el of [$('#favorites'), $('#drawingBar')]) {
    const fits =
      !el.hidden && !el.classList.contains('moved') && el.offsetWidth + 10 <= x - bounds.left
    if (fits) {
      x -= el.offsetWidth
      el.style.setProperty('--slot', x - start + 'px')
      x -= 10
    }
    if (!fits && !el.hidden && !el.classList.contains('moved')) {
      const chart = charts.MNQ?.el
      const pane = chart?.getBoundingClientRect()
      const left = pane ? pane.left - start : 0
      const mid = pane ? left + (pane.width - 80 + 195) / 2 : gap.parentElement.clientWidth / 2
      const bound = pane ? left + pane.width - 78 - el.offsetWidth / 2 : mid
      el.style.setProperty(
        '--float-center',
        Math.max(el.offsetWidth / 2 + 6, Math.min(mid, bound)) + 'px',
      )
    }
    el.classList.toggle('in-header', fits)
  }
}
function properties() {
  if (!s) return
  drawingBar({
    bar: $('#drawingBar'),
    s: focused(),
    db,
    index: selected,
    api,
    action,
    grip,
    ic,
    movable,
    refreshIcons,
  })
  dockTools()
}
// Drawings are shared between the windows, but only the chart that selected
// a position may offer its shortcuts. An array index alone can be reused.
function selectDrawing(index, detached = false) {
  selected = index
  const drawing = s.drawings[index]
  planSelection = isPosition(drawing?.type) ? { drawing, detached } : null
}
const api = {
  intervals: () => db?.intervals,
  keepIntervalRange: () => db?.keepIntervalRange === true,
  toggleIntervalRange() {
    if (!db || !s || loading) return
    db.keepIntervalRange = !api.keepIntervalRange()
    if (!db.keepIntervalRange) {
      for (const chart of Object.values(charts)) chart.fitPrice()
      companion?.fitPrice()
    }
    showFrames()
    companion?.showFrame()
    save()
    show(
      db.keepIntervalRange
        ? s.zoomBothAxes === true
          ? 'Time and price locked. Scroll to zoom both axes.'
          : 'Time range locked. Prices fit the visible candles.'
        : 'Price auto-fit on. Interval changes reset the view.',
    )
  },
  editIntervals(operation, step) {
    if (!db || !s) return
    if (
      operation === 'add' &&
      (presets.includes(step) ||
        (Array.isArray(db.intervals?.custom) && db.intervals.custom.includes(step)))
    )
      return
    db.intervals = editIntervals(db.intervals, operation, step)
    showFrames()
    companion?.showFrame()
    save()
  },
  openPine,
  studyDialog: dialog,
  chartSettings: () => optionsDialog('settings'),
  studiesChanged() {
    chrome()
    if (panel === 'flow') side()
    render()
    save()
  },
  pause,
  orderAction,
  openJournal,
  orderPreview: () => orderUI?.levels(),
  orderPick: () => orderUI?.picking(),
  pickLevel: (value) => orderUI?.pick(value),
  reorder(i, front) {
    const d = s.drawings[i]
    if (!d || d.fixed) return
    history()
    s.drawings.splice(i, 1)
    if (front) s.drawings.push(d)
    else s.drawings.unshift(d)
    api.select(front ? s.drawings.length - 1 : 0, planSelection?.detached)
    chrome()
    save()
  },
  preview: (i) => (previewDrawing?.index === i ? previewDrawing.value : undefined),
  previewHide: () => previewHide,
  editText(index, seed) {
    const drawing = s.drawings[index]
    if (drawing)
      editLabel({ drawing, index, s, api, chart: activeChart(drawing.symbol), pause, seed })
  },
  align: alignCharts,
  windowsLinked: () => companion?.linked(),
  state: () => s,
  edit: drawingSettings,
  deselect: () => selectTool('cursor'),
  ticket,
  contextMenu(input, menu = popup, owner = api, run = action) {
    if (loading) return
    pause()
    hideMenu()
    menu.open(input, {
      s,
      api: owner,
      action: run,
      mark,
      ticket: owner.ticket,
      price: (value) => formatPrice(input.symbol, value),
      copy: (value) => copyPrice(value, input.symbol),
      undo: undo.length,
    })
  },
  range(from, info) {
    if (!info) return
    const layoutLinked = sameGrid() && s.linkRange !== false
    if (from === 'second') {
      // The detached screen tracks the focused pane. Only matching grid
      // siblings share that pane's range when layout syncing is enabled.
      if (!companion?.linked()) return
      const frame = focused().tf[active()]
      for (const [k, c] of Object.entries(charts)) {
        if (k === viewKey() || (layoutLinked && c.rangeInfo()?.tf === frame)) c.follow(info, true)
      }
      return
    }
    if (from === viewKey() || (layoutLinked && info.tf === focused().tf[active()]))
      companion?.follow(info)
    if (!layoutLinked) return
    for (const [k, c] of Object.entries(charts)) if (k !== from) c.follow(info)
  },
  context: (k) => time.context[k],
  longContext: (k) => time.longContext[k],
  flowSpace(k) {
    const state = chartStates.get(k)
    if (!state || state.hideStudies) return 0
    const name = multi(s) ? active() : k
    const width = (view, symbol) => {
      const o = visibleProfiles(view, symbol)
      return o && (o.placement === 'right' || (o.vp && o.tpo)) ? o.width : 0
    }
    if (!sameGrid() || s.linkRange === false) return width(state, name)
    return Math.max(
      0,
      ...Array.from(chartStates, ([id, view]) => {
        const other = multi(s) ? active() : id
        return !view.hideStudies && state.tf[name] === view.tf[other] ? width(view, other) : 0
      }),
    )
  },
  profileSeconds: (k, refresh) => profileHistory(catalog, k, Infinity, refresh, 1, time.id),
  olderMinutes: (k, refresh) => profileHistory(catalog, k, time.minuteStart, refresh, 60, time.id),
  save,
  async seek(t, tf) {
    pause()
    selectTool('cursor')
    try {
      const data = t < time.times[0] ? await windowAt(catalog, s.source, t, s.endAt) : time
      const i = lower(data.times, t)
      if (i >= data.times.length || data.times[i] >= afterBucket(t, tf, active()))
        throw Error('No common trading time in the selected bar.')
      askSeek(data, i)
    } catch (e) {
      show(e.message)
    }
  },
  now,
  feed: (k) => feeds[k],
  tool: () => tool,
  focus: active,
  selected: () => selected,
  ownsPlan: (d, detached = false) =>
    planSelection?.drawing === d && planSelection.detached === detached,
  select(i, detached) {
    selectDrawing(i, detached)
    properties()
    if (panel === 'layers') layers()
    refresh()
  },
  sync(from, t) {
    if (s.linkCursor === false) return
    if (from !== 'second') companion?.sync(t)
    for (const [k, c] of Object.entries(charts)) if (from !== k) c.sync(t, from !== 'second')
  },
  activate(k) {
    if (active() === k) return
    s.active = k
    selected = null
    if (orderUI) setOrder(true)
    chrome()
    side()
    refresh()
    save()
  },
  toolStyle: (type) => toolStyle(db, s, type),
  styleDrawing(drawing, index) {
    rememberStyle(db, drawing)
    api.commit(drawing, index)
  },
  commit(d, i, preserveControl = false, detached = false, view = focused()) {
    history()
    if (i != null) s.drawings[i] = linkPlanEdit(s.drawings[i], d)
    else {
      s.drawings.push(d)
      // A deliberately placed profile should remain visible after deselection.
      if (
        isProfile(d.type) &&
        liveEnabled(focused(), d.symbol) &&
        focused().orderFlow[d.symbol].hideManual
      ) {
        focused().orderFlow[d.symbol].hideManual = false
        if (panel === 'flow') side()
      }
    }
    recordPlan(s, d, now(), view, feeds[d.symbol])
    s.hide = false
    selectDrawing(i ?? s.drawings.length - 1, detached)
    if (!s.stay || i != null) tool = 'cursor'
    // Keep the pressed control in the DOM until WebKit delivers its click.
    const updateControls = () => {
      if (panel === 'layers') layers()
      chrome()
    }
    if (preserveControl) {
      const completed = () => {
        window.removeEventListener('pointerup', completed, true)
        window.removeEventListener('pointercancel', completed, true)
        setTimeout(updateControls, 0)
      }
      window.addEventListener('pointerup', completed, true)
      window.addEventListener('pointercancel', completed, true)
    } else updateControls()
    refresh()
    save()
  },
  text(p, symbol, callout) {
    const drawing = callout || { ...api.toolStyle('text'), type: 'text', symbol, a: p, b: p }
    editLabel({ drawing, s, api, chart: activeChart(symbol), pause })
  },
}
function refresh() {
  Object.values(charts).forEach((c) => c.refresh())
  companion?.refresh()
}
function history() {
  undo.push(s.drawings.slice())
  if (undo.length > 60) undo.shift()
  redo = []
}
function clearDrawingInteraction() {
  tool = 'cursor'
  selectDrawing(null)
  for (const chart of Object.values(charts)) chart.cancel()
  companion?.cancelDrawing()
}
function selectTool(t) {
  orderUI?.cancelPick()
  tool = t
  if (tools[t] && t !== 'cursor') {
    rememberTool(s, t)
    if (s.hide && t !== 'measure') s.hide = false
    save()
  }
  selected = null
  Object.values(charts).forEach((c) => c.cancel())
  companion?.refresh()
  chrome()
}
const flyout = $('#toolMenu')
function hideMenu() {
  flyout.hidden = true
  flyout.replaceChildren()
  delete flyout.dataset.menu
}
function showMenu(key, anchor, keep = false) {
  if (flyout.dataset.menu === key && !keep) return hideMenu()
  const ref = anchor?.closest('#toolMenu') ? null : anchor?.getBoundingClientRect()
  if (key === 'charts' || key === 'jumps') pause()
  const scroll = keep ? flyout.scrollTop : 0
  flyout.innerHTML =
    key === 'charts'
      ? layoutMenu()
      : key === 'jumps'
        ? jumpMenu(s, esc)
        : toolMenu(key, focused(), tool, ic)
  flyout.hidden = false
  flyout.dataset.menu = key
  refreshIcons()
  if (ref) {
    const fromRail = !!anchor.closest('#tools')
    const fromDock = !!anchor.closest('#dock')
    flyout.style.left =
      clamp(
        fromRail
          ? $('#tools').getBoundingClientRect().right + 5
          : fromDock
            ? ref.left - flyout.offsetWidth - 9
            : ref.left,
        6,
        innerWidth - flyout.offsetWidth - 8,
      ) + 'px'
    flyout.style.top =
      clamp(
        fromRail || fromDock ? ref.top : ref.bottom + 4,
        8,
        innerHeight - flyout.offsetHeight - 10,
      ) + 'px'
  } else if (key === 'all') flyout.style.top = '12px'
  flyout.scrollTop = scroll
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!e.target.closest('#toolMenu,[data-do^="menu-"]')) hideMenu()
  },
  true,
)
window.addEventListener('resize', hideMenu)
const drawingButton = (k) => (k ? btn('draw-' + k, ...tools[k], tool === k) : sep)
const grip = '<span class="grip" title="Drag toolbar">' + ic('grip-vertical') + '</span>'
function dragAt(element, e, fn) {
  e.preventDefault()
  const finish = () => {
    document.removeEventListener('pointermove', fn)
    document.removeEventListener('pointerup', finish)
    document.removeEventListener('pointercancel', finish)
    document.body.classList.remove('dragging')
    save()
  }
  document.body.classList.add('dragging')
  document.addEventListener('pointermove', fn)
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
}
const clamp = (x, min, max) => Math.max(min, Math.min(x, max))
const toolbarKey = (el) =>
  (multi(s) && el.id === 'transport' ? 'multiTransport' : el.id) + 'Position'
const dockField = () => (multi(s) ? 'multiDocked' : 'docked')
function transportDocked() {
  // Older saves simulated a dock by dragging over the time axis. Preserve
  // that location for undocking, but keep the price pane unobstructed.
  const pos = s[toolbarKey($('#transport'))]
  return s[dockField()] ?? (!pos || pos.y >= 0.85)
}
function positionToolbar(el) {
  const docked = el.id === 'transport' && transportDocked()
  const pos = !docked && s[toolbarKey(el)]
  if (el.id === 'transport') el.classList.toggle('docked', docked)
  el.classList.toggle('moved', !!pos)
  if (pos) {
    const bounds = $('#workspace').getBoundingClientRect()
    el.style.left = clamp(pos.x * bounds.width, 0, bounds.width - el.offsetWidth) + 'px'
    el.style.top = clamp(pos.y * bounds.height, 0, bounds.height - el.offsetHeight) + 'px'
  } else {
    el.style.removeProperty('left')
    el.style.removeProperty('top')
  }
}
function movable(el) {
  el.querySelector('.grip').onpointerdown = (e) => {
    const a = el.getBoundingClientRect(),
      b = $('#workspace').getBoundingClientRect()
    dragAt(el, e, (p) => {
      if (el.id === 'transport') s[dockField()] = false
      s[toolbarKey(el)] = {
        x: (p.clientX - e.clientX + a.left - b.left) / b.width,
        y: (p.clientY - e.clientY + a.top - b.top) / b.height,
      }
      positionToolbar(el)
    })
  }
  el.querySelector('.grip').ondblclick = () => {
    delete s[toolbarKey(el)]
    if (el.id === 'transport') delete s[dockField()]
    positionToolbar(el)
    dockTools()
    save()
  }
  positionToolbar(el)
}
function screenLink(linked) {
  const button = $('#top [data-do=linkWindow]')
  if (!button) return
  const label = linked ? 'Unlink pan and zoom' : 'Link pan and zoom across windows'
  button.title = label
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-pressed', String(linked))
  button.classList.toggle('active', linked)
}
function layoutMenu() {
  const current = s.workspace || (showBoth ? 'pair' : 'single')
  return (
    '<div class="go-menu layouts">' +
    (native
      ? '<strong>Two displays</strong><button class="open-screen" data-do="secondWindow"><i class="layout-mini"></i><span>' +
        (companion ? 'Close synced window' : 'Open synced window') +
        '<small>Use the chain to link pan and zoom</small></span></button><hr>'
      : '') +
    '<strong>Chart layout</strong>' +
    workspaceOptions(s, market(active()).label)
      .map(
        ([id, title, sub]) =>
          '<button data-do="layout-' +
          id +
          '" aria-pressed="' +
          (current === id) +
          '"><i class="layout-mini ' +
          id +
          '"></i><span>' +
          title +
          '<small>' +
          sub +
          '</small></span></button>',
      )
      .join('') +
    '<hr><strong>Sync in layout</strong>' +
    [
      ['linkCursor', 'Crosshair'],
      ['linkRange', 'Pan and zoom · same interval'],
    ]
      .map(
        ([key, title]) =>
          '<button data-do="sync-' +
          key +
          '" aria-pressed="' +
          (s[key] !== false) +
          '">' +
          title +
          '</button>',
      )
      .join('') +
    '</div>'
  )
}
function split() {
  const area = $('#charts')
  const twin = multi(s) && s.workspace !== 'grid' && s.workspace !== 'stack'
  area.dataset.layout = s.workspace || ''
  area.classList.toggle('both', showBoth || twin)
  const field = twin ? 'viewSplit' : 'split',
    ratio = twin ? 0.5 : 0.708
  area.style.setProperty('--split', (s[field] || ratio) * 100 + '%')
  if (showBoth || twin) {
    const handle = document.createElement('div')
    handle.id = 'splitter'
    handle.title = 'Drag to resize charts · Double-click to reset'
    area.append(handle)
    handle.onpointerdown = (e) => {
      const b = area.getBoundingClientRect()
      dragAt(handle, e, (p) => {
        s[field] = clamp((p.clientX - b.left) / b.width, 0.18, 0.82)
        area.style.setProperty('--split', s[field] * 100 + '%')
      })
    }
    handle.ondblclick = () => {
      s[field] = ratio
      area.style.setProperty('--split', ratio * 100 + '%')
      save()
    }
  }
}
$('#resizePanel').onpointerdown = (e) => {
  const el = $('#panel'),
    w = el.offsetWidth
  dragAt(el, e, (p) => {
    s.panelWidth = clamp(w + e.clientX - p.clientX, 260, Math.min(innerWidth * 0.36, 600))
    el.style.width = s.panelWidth + 'px'
  })
}
$('#resizePanel').ondblclick = () => {
  delete s.panelWidth
  $('#panel').style.width = ''
  save()
}
const reflow = new ResizeObserver(() => {
  if (!s) return
  positionToolbar($('#drawingBar'))
  positionToolbar($('#transport'))
  positionToolbar($('#favorites'))
  dockTools()
})
reflow.observe($('#workspace'))
function favoritesHidden() {
  return multi(s) ? s.multiFavorites !== true : !!s.noFavorites
}
function frameMinimum() {
  const finer = secondSource(s.source)
  return finer && available(catalog, finer).has(calendarDay(now())) ? 1 : s.base
}
function showFrames() {
  return renderIntervalBar($('#frames'), focused().tf[active()], frameMinimum(), api)
}
function chrome() {
  $('#tools').innerHTML =
    drawingButton('cursor') +
    sep +
    ['lines', 'shapes', 'levels', 'forecast', 'profile', 'notes']
      .map((key) => toolbox(s, key, drawingButton, ic))
      .join('') +
    btn('menu-all', 'shapes', 'All drawing tools') +
    sep +
    splitButton(
      'magnet',
      'Magnet strength',
      btn('snap', 'magnet', s.snap && s.magnet === 2 ? 'Strong magnet' : 'Snap to OHLC', s.snap),
      ic,
    ) +
    btn('stay', 'pencil-line', 'Stay in drawing mode', s.stay) +
    splitButton(
      'visibility',
      'Visibility',
      btn('hide', s.hide ? 'eye' : 'eye-off', drawingVisibilityLabel(s.hide), s.hide),
      ic,
    ) +
    toolbox(s, 'measure', drawingButton, ic) +
    grow +
    splitButton(
      'remove',
      'Remove drawings',
      btn('delete', 'trash-2', 'Remove selected drawing · Delete'),
      ic,
    ) +
    btn('favorites', 'star', 'Toggle favorite drawings', !favoritesHidden())
  const dock = [
    ['layers', 'layers', 'Object tree · Drawing layers'],
    ['menu-jumps', 'clock-3', 'Go to session · N / I / L / Y / Z'],
    ['trades', 'list', 'Executions'],
    ['journal', 'notebook', 'Journal'],
    ['scripts', 'code-xml', 'Pine Editor · Custom indicators'],
    ...(!isExtra(active()) ? [['news', 'zap', 'USD news · Economic calendar']] : []),
    ['challenge', 'trophy', s.classic ? 'Account' : 'Challenge'],
  ]
  $('#dock').innerHTML =
    dock.map(([k, i, l]) => btn(k, i, l, k === panel)).join('') +
    grow +
    btn('about', 'info', 'Local data & shortcuts')
  $('#sessionTitle').textContent =
    s.name +
    (s.classic
      ? /^Classic(?: · |$)/.test(s.name)
        ? ''
        : ' · Classic'
      : funded(s.account)
        ? ' · Funded'
        : ' · Evaluation')
  $('#favorites').hidden = favoritesHidden()
  $('#favorites').innerHTML =
    grip +
    sep +
    favoriteTools(s).map(drawingButton).join('') +
    btn('menu-all', 'list-filter', 'Choose favorite drawings')
  const view = focused()
  const studies = view.hideStudies
    ? 0
    : researchCount(view, active()) + indicatorCount(view, active()) + pineCount(view, active())
  $('#top').innerHTML =
    '<div class="market">' +
    ic('search') +
    '<select id="symbol" title="Active chart" class="' +
    (isExtra(active()) ? 'wide-market' : '') +
    '">' +
    options(
      Object.keys(feeds).map((k) => [k, market(k).label]),
      active(),
    ) +
    '<option value="new">New market session…</option></select></div>' +
    '<button class="screens ' +
    (sameGrid() || companion ? 'active' : '') +
    '" data-do="menu-charts" title="Chart layout · Synced screens">' +
    ic('layout-grid') +
    '<span>Screens</span></button>' +
    (companion ? btn('linkWindow', 'link-2', 'Link pan and zoom across windows') : '') +
    sep +
    intervalBar(false) +
    sep +
    btn('style', 'chart-candlestick', 'Chart type') +
    '<button data-do="indicators" id="indicators" title="Indicators" aria-label="Indicators">' +
    ic('parentheses') +
    '<span>Indicators (' +
    studies +
    ')</span></button>' +
    '<button data-do="flow" id="flowButton" title="Order Flow" aria-label="Order Flow" aria-expanded="' +
    (panel === 'flow') +
    '" class="' +
    (panel === 'flow' || (liveEnabled(view, active()) && !view.hideStudies) ? 'active' : '') +
    '">' +
    ic('order-flow') +
    '<span>Order Flow</span></button>' +
    sep +
    btn('undo', 'undo-2', 'Undo drawing · ⌘Z') +
    btn('redo', 'redo-2', 'Redo drawing · ⇧⌘Z') +
    grow +
    '<div class="utilities">' +
    (sameGrid()
      ? btn(
          'link',
          linkOn() ? 'link-2' : 'unlink',
          linkOn() ? 'Unlink chart timeframes' : 'Link chart timeframes',
          linkOn(),
        )
      : '') +
    btn('capture', 'camera', 'Copy studio image to clipboard') +
    btn('fullscreen', 'maximize', 'Full screen') +
    sep +
    btn('dark', 'paint-bucket', 'Switch chart theme', s.dark) +
    btn('settings', 'settings', 'Chart settings') +
    '</div>'
  $('#top [data-do=undo]').disabled = !undo.length
  $('#top [data-do=redo]').disabled = !redo.length
  const instrument = market(active())
  $('.eth').textContent = { future: 'ETH', fx: 'BID', crypto: 'SPOT' }[instrument.kind]
  $('.eth').title = isExtra(active())
    ? instrument.venue + ' · ' + instrument.volume + ' · UTC'
    : 'All available extended trading hours'
  $('#symbol').onchange = (e) => {
    if (e.target.value === 'new') {
      e.target.value = active()
      return newSession(s.classic ? 'classic' : 'prop')
    }
    if (multi(s)) chooseWorkspace(s, 'single')
    s.active = e.target.value
    selected = null
    layout()
    save()
  }
  const all = showFrames()
  $('#frames').onchange = (e) => {
    const frame = Number(e.target.value)
    // Keep the current selection if changing history resolution is rejected.
    e.target.value = String(focused().tf[active()])
    if (frame) action('tf-' + frame)
  }
  const docked = transportDocked()
  const pace = playbackMode(s)
  const updates = pace === 'updates'
  const modes = [
    ['clock', 'Real-time'],
    ['bars', 'Bar replay'],
  ]
  if (s.base === 1 && hasSeconds(active(), s.source)) modes.unshift(['updates', 'By update'])
  $('#transport').classList.toggle('playing', playing)
  $('#transport').innerHTML =
    grip +
    sep +
    '<button class="selectBar ' +
    (tool === 'selectBar' ? 'active' : '') +
    '" data-do="draw-selectBar" title="Choose a candle to rewind">' +
    ic('skip-back') +
    '<span>Select bar</span></button>' +
    sep +
    btn('play', playing ? 'pause' : 'play', 'Play or pause · Space') +
    btn('next', 'step-forward', updates ? 'Next recorded update · →' : 'Next bar · →') +
    btn('skip', 'fast-forward', updates ? 'Advance 10 updates · ⇧→' : 'Skip 10 bars · ⇧→') +
    sep +
    '<div class="realtime"><select id="pace" aria-label="Replay mode" title="By update advances one recorded second and skips empty seconds. Real-time follows elapsed market time. Bar replay follows the selected interval.">' +
    options(modes, pace) +
    '</select><time id="nextPrint" title="Wall time until next price update" hidden></time></div>' +
    '<select aria-label="Replay speed" title="' +
    (updates
      ? 'Recorded updates per second'
      : pace === 'bars'
        ? 'Steps per second'
        : 'Market time multiplier') +
    '" id="speed">' +
    options(
      [0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500].map((v) => [
        v,
        v + (pace === 'clock' ? '×' : '/s'),
      ]),
      s.speed,
    ) +
    '</select>' +
    '<select id="step" title="Replay step"' +
    (updates ? ' hidden' : '') +
    '>' +
    options(
      [[0, 'Bar'], ...all.filter((n) => n >= s.base && n <= 14400).map((v) => [v, label(v)])],
      s.step,
    ) +
    '</select>' +
    sep +
    btn('dock', 'panel-bottom', 'Dock or float replay controls', docked)
  $('#pace').onchange = (e) => {
    switchPace(s, e.target.value)
    resumeClock = null
    if (playing) play()
    else chrome()
    render()
    save()
  }
  $('#speed').onchange = (e) => {
    s.speed = +e.target.value
    companion?.controls()
    e.target.blur()
    save()
    if (playing) play()
  }
  $('#step').onchange = (e) => {
    s.step = +e.target.value
    companion?.controls()
    e.target.blur()
    save()
  }
  const slider = $('#scrub')
  const last = time.dayList.at(-1)
  // The scrubber describes this replay, even when the end is still open.
  // Earlier history remains available through Jump to date and rewind.
  const start = Math.min(s.startAt ?? time.days.get(time.dayList[0])[0], now())
  const first = lower(time.dayList, calendarDay(start))
  slider.min = first * 86400 + (time.dayList[first] === calendarDay(start) ? start % 86400 : 0)
  slider.max = (time.dayList.length - 1) * 86400 + (time.days.get(last)[1] % 86400)
  const end = $('#timelineEnd')
  const through = calendarLabel(s.endAt ?? time.days.get(last)[1])
  end.querySelector('span').textContent = s.endAt == null ? 'Set end date' : 'End ' + through
  end.title =
    s.endAt == null
      ? 'Set backtest end date · History through ' + through
      : 'Change end date · ' + through
  end.setAttribute('aria-label', end.title)
  end.classList.toggle('bounded', s.endAt != null)
  $('#day').title = calendarLabel(start) + ' – ' + through + ' · Edit backtest end date'
  if (companion) screenLink(companion.linked())
  refreshIcons()
  companion?.controls()
  movable($('#favorites'))
  movable($('#transport'))
  properties()
}

function render(reset = false) {
  const a = s.account,
    m = values(),
    r = a.r
  const metrics = [
    ['BAL', a.balance],
    ['NET', m.net, 1],
    ['RP&L', tradingNet(a), 1],
    ['UP&L', m.unreal, 1],
    ['MLL', a.floor, 0, (m.equity - a.floor) / r.loss],
    funded(a) ? ['PAID', payoutTotal(a)] : ['TGT', m.needed, 0, (a.balance - r.cash) / m.needed],
  ]
  if (s.classic) metrics.length = 4
  if ($('#stats').classList.contains('private') !== !!s.hidePL || !$('#privacy').firstChild) {
    $('#stats').classList.toggle('private', !!s.hidePL)
    $('#privacy').innerHTML = ic(s.hidePL ? 'eye' : 'eye-off')
    $('#privacy').title = s.hidePL ? 'Show P&L' : 'Hide P&L'
    $('#privacy').setAttribute('aria-label', $('#privacy').title)
    createIcons({ icons, root: $('#privacy'), attrs: { width: 15, height: 15 } })
  }
  $('#stats').innerHTML = metrics
    .map(
      ([k, v, c, part]) =>
        '<div class="metric"><small>' +
        k +
        '</small><span class="' +
        (c && !s.hidePL ? tone(v) : '') +
        '">' +
        (s.hidePL ? '••••' : money(round(v, active()))) +
        '</span>' +
        (!s.hidePL && part != null
          ? '<i style="width:' +
            Math.min(85, Math.max(0, part * 85)) +
            '%;background:' +
            (k === 'TGT' ? '#14c28b' : '#929cab') +
            '"></i>'
          : '') +
        '</div>',
    )
    .join('')
  for (const c of Object.values(charts)) c.update(reset)
  if (reset) alignCharts()
  if (panel === 'challenge') challenge()
  else if (panel === 'layers') layers()
  else if (panel === 'trades') executions()
  else if (panel === 'news') newsPanel?.()
  orderUI?.update()
  const currentClock = displayTime(now() + s.base - 1, s.zone, 1, active())
  $('#jump').innerHTML =
    calendarLabel(currentClock, true) + ' &nbsp;<b>' + clock(currentClock) + '</b>'
  $('#zone').textContent = s.zone || sourceZone(active())
  const current = lower(time.dayList, calendarDay(now()))
  const offset = current * 86400 + (now() % 86400)
  const slider = $('#scrub')
  const first = calendarDay(+slider.min)
  $('#day').textContent = 'Day ' + (current - first + 1) + ' of ' + (time.dayList.length - first)
  slider.value = offset
  const progress = atEnd() ? 1 : (offset - slider.min) / Math.max(1, slider.max - slider.min)
  slider.style.setProperty('--pos', clamp(progress, 0, 1) * 100 + '%')
  companion?.update(reset)
}
function progressBar(x, col = 'var(--green)') {
  return (
    '<div class="bar"><i style="background:' +
    col +
    ';width:' +
    Math.min(100, Math.max(0, x * 100)) +
    '%"></i></div>'
  )
}
function challenge() {
  const a = s.account,
    m = values(),
    r = a.r
  const hidden = s.hidePL
  const amount = (v) => (hidden ? '••••' : money(v, Number.isInteger(v) ? 0 : undefined))
  const pnl = (v) => `<strong class="${hidden ? '' : tone(v)}">${amount(v)}</strong>`
  const row = (name, value) => `<div class="pair"><span>${name}</span>${value}</div>`
  const today = (a.pnl[day(now(), active())] || 0) + m.unreal
  const finished = finishedBacktest()
  const status =
    a.status !== 'In progress' ? a.status : finished ? 'Ended' : r.classic ? 'Classic' : a.status
  const position = (a.open?.qty || 0) + ' / ' + r.max + ' ' + esc(a.open?.symbol || active())
  let goals = ''
  if (!r.classic) {
    // Profit qualification is checked flat. The risk limit, in contrast,
    // continuously includes the open position.
    const booked = round(a.balance - r.cash, active())
    const left = Math.max(0, m.needed - booked)
    const room = m.equity - a.floor
    const ratio = booked > 0 ? num((100 * m.best) / booked, 1) + '%' : '—'
    const floor = { EOD: 'End-of-day floor', Static: 'Fixed floor', Intraday: 'Bar-close floor' }[
      r.mode
    ]
    const warning =
      a.status === 'Failed'
        ? esc(a.reason)
        : a.status === 'Passed'
          ? ''
          : finished
            ? 'Backtest ended before qualification.'
            : hidden
              ? ''
              : left > 0
                ? ''
                : a.open || a.pending
                  ? 'Finish flat to qualify.'
                  : m.days < r.days
                    ? 'Minimum trading days still required.'
                    : ''
    goals =
      (funded(a)
        ? ''
        : `<section class="account-goal">
      ${row('Profit target', '<b>' + amount(m.needed) + '</b>')}
      ${
        hidden
          ? ''
          : progressBar(booked / m.needed, 'var(--mint)') +
            row('Realized ' + amount(booked), amount(left) + ' left')
      }
      ${!hidden && m.needed > r.target ? '<small>Raised from ' + amount(r.target) + ' by the best-day rule.</small>' : ''}
    </section>`) +
      `<section class="account-goal">
      ${row('Drawdown remaining', '<b>' + amount(room) + '</b>')}
      ${hidden ? '' : progressBar(room / r.loss, room < r.loss * 0.25 ? 'var(--red)' : '#82b5ec')}
      ${row(floor, amount(a.floor))}
      ${r.daily ? row('Daily loss remaining', amount(Math.max(0, r.daily + today))) : ''}
    </section>
    <section class="account-rules">
      ${row(r.prop?.qualifyingWin ? 'Days at ' + amount(r.prop.qualifyingWin) + '+' : 'Trading days', funded(a) ? m.days : m.days + ' / ' + r.days)}
      ${r.consistency ? row('Best day / profit', hidden ? '••••' : ratio + ' / ' + (r.prop?.strictConsistency ? '&lt; ' : '') + r.consistency + '% max') : ''}
      ${row('Open contracts', position)}
      ${row('Closed trades', a.trades.length)}
      ${warning && (!funded(a) || a.status === 'Failed') ? '<p class="account-note">' + warning + '</p>' : ''}
    </section>`
  }
  $('#body').innerHTML =
    `<section class="account-view" data-mode="${r.classic ? 'classic' : 'prop'}">
    <div class="account-head"><h3>${esc(s.name)}</h3>
      <span class="account-status ${status === 'Failed' ? 'fall' : status === 'Passed' ? 'rise' : ''}">${esc(status)}</span>
    </div>
    ${r.prop ? firmPanel(a, now(), hidden) : ''}
    <div class="account-card">
      <small>Equity</small><h2>${hidden ? '••••' : money(m.equity)}</h2>
      ${row('Net P&amp;L', pnl(m.net))}
      ${row('Today', pnl(today))}
      ${row('Open P&amp;L', pnl(m.unreal))}
      ${row('Balance', amount(a.balance))}
    </div>
    ${
      r.classic
        ? `<section class="account-rules">
      ${row('Closed trades', a.trades.length)}${row('Trading days', m.days)}
      ${row('Position', position)}
    </section>`
        : goals
    }
    <button class="account-end" data-do="editEnd" title="Change backtest end date">
      <span>End date</span><b>${s.endAt == null ? 'Set date' : calendarLabel(s.endAt)}</b>
    </button>
    ${r.classic ? '' : '<button class="firm-button" data-do="payouts">Payouts</button>'}
    <button class="account-new" data-do="new">${r.classic ? 'Start prop challenge' : 'New challenge'}</button>
    <p>Simulated · ${money(r.fee)} per side</p>
  </section>`
}
function side() {
  flowPanel?.destroy?.()
  newsPanel?.destroy?.()
  newsPanel = null
  flowPanel = null
  const el = $('#panel')
  $('#resizePanel').hidden = !panel
  if (!panel) {
    el.innerHTML = ''
    return
  }
  el.innerHTML =
    head(
      {
        challenge: s.classic ? 'Account' : 'Challenge',
        flow: 'Order Flow',
        news: 'News',
        layers: 'Object tree',
        trades: 'Executions',
      }[panel],
      'closeSide',
    ) + '<div id="body"></div>'
  if (panel === 'challenge') challenge()
  if (panel === 'layers') layers()
  if (panel === 'trades') executions()
  if (panel === 'news') {
    newsPanel = mountNews($('#body'), {
      s,
      symbol: active(),
      now,
      show,
      save() {
        save()
        refresh()
      },
      jump: jumpNews,
    })
    newsPanel()
  }
  if (panel === 'flow') {
    const symbol = active()
    const changed = () => {
      chrome()
      render()
      save()
    }
    flowPanel = mountFlow($('#body'), {
      s: focused(),
      symbol,
      other: multi(s) ? null : Object.keys(feeds).find((name) => name !== symbol),
      now,
      show,
      changed,
      tape: ['MNQ', 'NQ', 'BTCUSDT'].includes(symbol)
        ? (root) => attachTape(root, symbol, changed)
        : undefined,
    })
    refresh()
  }
  refreshIcons()
}
// Use only the mark already visible on this replay clock. Never reprocess
// the candle that supplied a new fill or an amended bracket.
function submitOrder(order, origin) {
  if (loading) return false
  const a = s.account
  const p = a.open
  const marketOrder = order.limit == null && order.stopEntry == null
  const reducing =
    marketOrder && p && p.symbol === order.symbol && p.dir === -order.dir && order.qty <= p.qty
  try {
    if (!reducing && finishedBacktest())
      throw Error('Backtest complete. Extend the end date to trade again.')
    if (!reducing && time.ends.has(s.i)) throw Error('Advance into the next data segment first.')
    let message
    const closed = a.trades.length
    const { planId, ...fields } = order
    const view = origin ? { ...origin } : entryView(focused(), order.symbol)
    if (planId) {
      view.planId = planId
      view.planNotes = s.drawings.find((d) => d.planId === planId)?.planNotes
    }
    const result = submitEntry(a, { ...fields, entryView: view }, mark(order.symbol), now())
    if (result) {
      const description = {
        open: 'Opened',
        add: 'Added',
        reduce: 'Reduced',
        close: 'Closed',
        reverse: 'Reversed',
      }
      message =
        description[result.action] +
        ' · ' +
        order.symbol +
        ' @ ' +
        formatPrice(order.symbol, result.price)
      if (a.status !== 'In progress') {
        pause()
        message = [a.status, a.reason].filter(Boolean).join(' · ')
      }
    } else {
      const side = order.dir > 0 ? 'Buy' : 'Sell'
      const type = order.limit != null ? 'limit' : 'stop'
      const price = formatPrice(order.symbol, order.limit ?? order.stopEntry)
      message = `Working · ${side} ${order.symbol} ${type} @ ${price}`
    }
    show(message)
    save()
    render()
    reviewExit(closed)
    return true
  } catch (e) {
    show(e.message)
    return false
  }
}
function partialExits() {
  const account = s.account
  const p = account.open
  if (!p || p.exitNext || loading) return
  const quote = mark(p.symbol)
  const targets = p.exitTargets
  const timestamp = now()
  dialog('Partial exits · ' + esc(p.symbol), '<section class="partial-exits"></section>')
  const root = modal.querySelector('.partial-exits')
  function ensureCurrent() {
    if (
      loading ||
      !modal.open ||
      !root.isConnected ||
      s.account !== account ||
      account.open !== p ||
      p.exitNext ||
      targets !== p.exitTargets ||
      quote !== mark(p.symbol) ||
      timestamp !== now()
    )
      throw Error('The position changed. Reopen Partial exits to review the current order.')
  }
  function finish(message) {
    modal.close()
    show(message)
    save()
    render()
  }
  mountPartialExits(root, {
    account,
    mark: quote,
    hidden: s.hidePL,
    saveLimits(rows) {
      ensureCurrent()
      setExitTargets(account, quote, rows)
      finish(rows.length ? 'Exit limits saved' : 'Exit limits canceled')
    },
    reduce(qty) {
      ensureCurrent()
      const before = account.trades.length
      const result = reducePosition(account, quote, qty, timestamp)
      finish(
        account.status !== 'In progress'
          ? account.reason || account.status
          : 'Closed ' +
              result.closed +
              ' · ' +
              p.symbol +
              ' @ ' +
              formatPrice(p.symbol, result.price),
      )
      reviewExit(before)
    },
  })
}
function orderAction(name, p, values, source) {
  const a = s.account
  if (loading || !p || (a.open || a.pending) !== p) return
  if (name === 'partials' && a.open === p) return partialExits()
  if (name === 'move-partial' || name === 'remove-partial') {
    if (a.open !== p || !values || (name === 'move-partial' && !Number.isFinite(values.price)))
      return
    try {
      changeExit(
        a,
        mark(p.symbol),
        values.index,
        name === 'move-partial' ? values.price : undefined,
      )
    } catch (e) {
      return show(e.message)
    }
    save()
    return render()
  }
  if (name === 'edit') return action('bracket')
  if (name === 'close' && a.pending) {
    a.pending = null
    show('Order canceled')
  } else if (name === 'close' || name === 'reverse') {
    if (!a.open) return
    return submitOrder(
      { symbol: p.symbol, dir: -p.dir, qty: p.qty * (name === 'reverse' ? 2 : 1), sl: 0, tp: 0 },
      source && entryView(source, p.symbol),
    )
  } else {
    if (name === 'remove-target') values = { ...levelsFor(p), target: 0 }
    if (name === 'remove-stop') values = { ...levelsFor(p), stop: 0 }
    if (!values) return
    try {
      if (name === 'move' && Object.values(values).some((v) => v != null && !(v > 0)))
        throw Error('Drag to a positive price.')
      reviseLevels(a, mark(p.symbol), values, now())
    } catch (e) {
      show(e.message)
      return
    }
  }
  save()
  render()
}
function setOrder(visible, source) {
  const root = $('#orderPanel')
  root.classList.remove('order-floating')
  root.removeAttribute('style')
  root.replaceChildren()
  root.hidden = !visible
  orderUI = visible
    ? mountOrder({
        root,
        session: s,
        now,
        mark,
        refresh,
        beginPick: () => {
          pause()
          selectTool('cursor')
        },
        close: () => {
          setOrder(false)
          chrome()
        },
        finishedBacktest,
        submit: submitOrder,
        origin: source && entryView(source, active()),
        flatten: () => action('flatten'),
        bracket: () => action('bracket'),
        partials: partialExits,
      })
    : null
  $('#trade').classList.toggle('open', visible)
  refresh()
}
function drawingSettings(i) {
  const d = s.drawings[i]
  if (!d) return
  const type = d.type
  const usesLabel = labelable(type)
  const filled = filledShape(type)
  const canExtend = ['line', 'rect', 'fib'].includes(type)
  const one =
    sessionTool(type) ||
    ['horizontal', 'vertical', 'hray', 'price', 'cross', 'up', 'down', 'text', 'vwap'].includes(
      type,
    )
  const coords = !d.points
  const side = type === 'long' ? 1 : type === 'short' ? -1 : 0
  const ratios = {
    fib: defaultLevels,
    fibext: [0, 0.618, 1, 1.272, 1.618, 2, 2.618],
    fibtime: [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89],
    fibcircles: [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618],
  }[type]
  const palette = paletteFor(s)
  const groups = [...new Set(frames.map(frameGroup))]
  const select = (key, title, list) =>
    '<label>' + title + '<select id="' + key + '">' + options(list, null) + '</select></label>'
  const color = (key, title) => '<label>' + title + '<input type="color" id="' + key + '"></label>'
  const check = (key, title, value = false) =>
    '<label class="tick"><input type="checkbox" id="' +
    key +
    '" ' +
    (value ? 'checked' : '') +
    '>' +
    title +
    '</label>'
  const flow = isProfile(type)
    ? profileControls(type, { select, check, field, color }, d.symbol, s.source)
    : null
  const style =
    '<div class="row">' +
    (type === 'text'
      ? ''
      : color('drawingColor', flow ? 'POC' : filled ? 'Border' : 'Line') +
        select('weight', 'Width', thickness) +
        select('lineDash', 'Style', patterns)) +
    '</div>' +
    (flow?.style || '') +
    (filled
      ? '<div class="row">' +
        color('shapeFill', 'Background') +
        field('fillOpacity', 'Opacity (%)', 38) +
        '</div>'
      : '') +
    (type === 'rect'
      ? '<div class="row">' +
        check('middle', 'Dashed 50% line') +
        color('middleColor', '50% line color') +
        '</div>'
      : '') +
    (side
      ? '<div class="row">' +
        color('profitColor', 'Profit area') +
        field('profitOpacity', 'Opacity (%)', 20) +
        color('riskColor', 'Stop area') +
        field('riskOpacity', 'Opacity (%)', 20) +
        '</div><div class="row">' +
        color('textColor', 'Text color') +
        select(
          'fontSize',
          'Size',
          sizes.filter(([v]) => v <= 20),
        ) +
        '</div><div class="pref-grid">' +
        check('showPrices', 'Price labels') +
        check('alwaysShow', 'Always show stats') +
        check('compact', 'Compact stats') +
        '</div>'
      : '') +
    (canExtend
      ? select('lineExtend', 'Extend', [
          [0, 'None'],
          [1, 'Left'],
          [2, 'Right'],
          [3, 'Both ways'],
        ])
      : '') +
    (ratios
      ? '<label>Levels · comma separated<input type="text" required id="ratios"></label>'
      : '') +
    '<div class="row">' +
    select('fixed', 'Drawing', [
      [0, 'Unlocked'],
      [1, 'Locked'],
    ]) +
    '</div>' +
    check('saveStyle', 'Remember this tool’s style across sessions', remembersStyle(db, type))
  const textFields = usesLabel
    ? '<div class="row">' +
      color('textColor', 'Text color') +
      select('fontSize', 'Size', sizes) +
      check('bold', 'Bold') +
      check('italic', 'Italic') +
      '</div>' +
      '<textarea id="caption" aria-label="Drawing text" maxlength="1600" placeholder="Add text"></textarea>' +
      '<div class="row">' +
      select('align', 'Alignment', [
        ['left', 'Left'],
        ['center', 'Center'],
        ['right', 'Right'],
      ]) +
      (type === 'text' || type === 'vertical'
        ? ''
        : select('valign', 'Position', [
            ['top', 'Top'],
            ['inside', 'Inside'],
            ['bottom', 'Bottom'],
          ])) +
      '</div>' +
      (angled(type) ? check('rotateText', 'Follow line angle') : '')
    : ''
  const { risk, reward, stop, target } = pricePlan(d)
  const { tick } = market(d.symbol)
  const plan = side
    ? '<div class="row">' +
      field('planCash', 'Account size', d.planCash ?? planBalance(s.account), 0.01, 0.01) +
      field('planRisk', 'Risk %', d.planRisk ?? 1, 0.01, 0.01).replace(
        ' required',
        ' max="100" required',
      ) +
      field('planLot', 'Lot size', d.planLot ?? 1, 0.001, 0.001) +
      '</div><div class="row">' +
      field('planEntry', 'Entry', d.a.v, tick, tick) +
      field('planStop', 'Stop loss', stop, tick, tick) +
      field('planTarget', 'Take profit', target, tick, tick) +
      '</div><div class="row">' +
      field('stopTicks', 'Stop (ticks)', Math.round(risk / tick), 1) +
      field('targetTicks', 'Target (ticks)', Math.round(reward / tick), 1) +
      '</div><div class="pair"><div class="sub" id="planInfo"></div><button type="button" class="muted" id="equalRisk">Set 1:1</button></div><button class="wide muted" type="button" id="planTicket">Preview simulated order</button>'
    : ''
  const anchors = one ? ['a'] : d.c ? ['a', 'b', 'c'] : ['a', 'b']
  const coordinateFields = coords
    ? anchors
        .map((name, j) => {
          const anchor = d[name]
          const date = new Date(anchor.t * 1000).toISOString().slice(0, 19)
          const showPrice =
            !side && !flow && !['vertical', 'vwap', 'fibtime', 'daterange'].includes(type)
          return (
            '<div class="row">' +
            (showPrice
              ? field(
                  'price' + name.toUpperCase(),
                  one ? 'Price' : ['Start price', 'End price', 'Third price'][j],
                  anchor.v,
                  tick,
                  tick,
                )
              : '') +
            (type === 'horizontal'
              ? ''
              : '<label>Point ' +
                (j + 1) +
                ' · ' +
                sourceZone(d.symbol) +
                '<input type="datetime-local" step="1" required id="time' +
                name +
                '" value="' +
                date +
                '"></label>') +
            '</div>'
          )
        })
        .join('')
    : ''
  const pages = [
    ...(flow ? [['flow', 'Inputs', flow.inputs]] : []),
    ...(side ? [['plan', 'Inputs', plan]] : []),
    ['style', 'Style', style],
    ...(usesLabel ? [['text', 'Text', textFields]] : []),
    ...(coordinateFields ? [['coords', 'Coordinates', coordinateFields]] : []),
    [
      'visibility',
      'Visibility',
      '<p>Show on these timeframes</p><div class="pref-grid">' +
        groups
          .map((group) => check('visible' + group, group, !d.exclude?.includes(group)))
          .join('') +
        '</div>',
    ],
  ]
  dialog(
    tools[type]?.[1].split(' · ')[0] || 'Drawing',
    '<form id="editShape" class="inspector"><div role="tablist" aria-label="Drawing settings">' +
      pages.map(([id, n]) => tab(id, n)).join('') +
      '</div>' +
      pages.map(([id, , body]) => page(id, body)).join('') +
      '<div class="fall" role="status" id="styleError"></div>' +
      footer('<button id="copyShape" type="button">Duplicate</button>') +
      '</form>',
  )
  const form = $('#editShape')
  if (filled) $('#fillOpacity').max = 100
  if (side) $('#profitOpacity').max = $('#riskOpacity').max = 100
  if (usesLabel) $('#caption').value = d.text || ''
  $('#fixed').value = +!!d.fixed
  const colors = {
    drawingColor: 'color',
    textColor: 'textColor',
    shapeFill: 'fill',
    middleColor: 'midColor',
    profitColor: 'profitColor',
    riskColor: 'riskColor',
  }
  function populate(source) {
    const a = appearance(source, palette)
    const values = {
      ...(flow ? flowValues(source) : {}),
      weight: a.weight,
      lineDash: a.dash,
      profitOpacity: a.profitOpacity,
      riskOpacity: a.riskOpacity,
      fillOpacity: a.opacity,
      middle: !!source.middle,
      showPrices: source.showPrices !== false,
      alwaysShow: !!source.alwaysShow,
      compact: !!source.compact,
      lineExtend: +!!source.extendLeft + 2 * !!source.extendRight,
      ratios: (source.levels || ratios || []).join(', '),
      fontSize: a.size,
      align: a.align,
      valign: a.valign,
      bold: !!source.bold,
      italic: !!source.italic,
      rotateText: a.rotate,
    }
    for (const [key, prop] of Object.entries(colors)) values[key] = a[prop]
    for (const [key, v] of Object.entries(values)) {
      const ctrl = form.querySelector('#' + key)
      if (ctrl) ctrl[ctrl.type === 'checkbox' ? 'checked' : 'value'] = v
    }
  }
  populate(d)
  function readPlan() {
    const at = read('planEntry'),
      stop = read('planStop'),
      target = read('planTarget')
    const sl = (at - stop) * side,
      tp = (target - at) * side
    const rate = point[d.symbol],
      fees = s.account.r.fee * 2
    const ok = sl > 0 && tp > 0 && form.matches(':valid')
    $('#planInfo').textContent = ok
      ? d.symbol +
        ' · ' +
        Number((tp / sl).toFixed(2)) +
        'R · ' +
        market(d.symbol).unit +
        ' · ' +
        money(sl * rate + fees) +
        ' risk · ' +
        money(tp * rate - fees) +
        ' profit after fees'
      : 'Check the entry, stop and target for this ' + type + ' position.'
    $('#planInfo').classList.toggle('fall', !ok)
    $('#planTicket').disabled =
      !ok || !!s.account.open || !!s.account.pending || s.account.status !== 'In progress'
    return ok ? { at, stop, target, side } : null
  }
  function collect() {
    $('#styleError').textContent = ''
    if (side && !readPlan()) return
    if (!form.matches(':valid')) {
      $('#styleError').textContent = 'Check the settings before saving.'
      return
    }
    const next = structuredClone(d)
    next.fixed = !!read('fixed')
    if (flow) next.flow = readFlow(form, next)
    for (const [id, key] of Object.entries(colors))
      if (form.querySelector('#' + id)) next[key] = $('#' + id).value
    if (type !== 'text') {
      next.dash = $('#lineDash').value
      next.weight = read('weight')
    }
    if (usesLabel) {
      next.text = $('#caption').value.trim()
      next.size = read('fontSize')
      next.align = $('#align').value
      next.bold = $('#bold').checked
      next.italic = $('#italic').checked
      if ($('#valign')) next.valign = $('#valign').value
      if (angled(type)) next.rotate = $('#rotateText').checked
      if (['text', 'callout'].includes(type) && !next.text) throw Error('Enter a note.')
    }
    if (type === 'rect') next.middle = $('#middle').checked
    if (filled) next.opacity = read('fillOpacity')
    if (canExtend) {
      next.extendLeft = !!(read('lineExtend') & 1)
      next.extendRight = !!(read('lineExtend') & 2)
    }
    if (ratios) next.levels = parseLevels($('#ratios').value)
    if (coords)
      for (const name of anchors) {
        const t = $('#time' + name),
          v = $('#price' + name.toUpperCase())
        if (t) {
          const stamp = Date.parse(t.value + 'Z') / 1000
          if (!Number.isFinite(stamp)) throw Error('Check point time.')
          next[name].t = stamp
        }
        if (v) next[name].v = Number(v.value)
      }
    if (one) next.b = { ...next.a }
    if (side) {
      const plan = readPlan()
      next.planCash = read('planCash')
      next.planRisk = read('planRisk')
      next.planLot = read('planLot')
      next.profitOpacity = read('profitOpacity')
      next.riskOpacity = read('riskOpacity')
      next.size = read('fontSize')
      next.showPrices = $('#showPrices').checked
      next.alwaysShow = $('#alwaysShow').checked
      next.compact = $('#compact').checked
      next.a.v = plan.at
      next.b.v = plan.stop
      next.reward = snapPrice(d.symbol, Math.abs(plan.target - plan.at))
    }
    next.exclude = groups.filter((group) => !$('#visible' + group).checked)
    if (next.exclude.length === groups.length) throw Error('Select at least one timeframe.')
    return next
  }
  const preview = { index: i, value: d }
  previewDrawing = preview
  function update() {
    try {
      const next = collect()
      if (next) {
        preview.value = next
        refresh()
      }
      return next
    } catch (error) {
      $('#styleError').textContent = error.message
    }
  }
  const showPage = inspector(form, {
    db,
    key: type,
    read: () => {
      if (!form.reportValidity()) return
      const next = update()
      return next && styleOf(next)
    },
    apply: (values) => {
      populate(styled(d, values))
      update()
    },
    defaults: api.toolStyle(type),
    save,
    first: type === 'text' ? 'text' : undefined,
    cancel: () => {
      if (previewDrawing === preview) {
        previewDrawing = null
        refresh()
      }
    },
  })
  function syncDistances(source) {
    const at = read('planEntry')
    for (const [level, distance, direction] of [
      ['planStop', 'stopTicks', -side],
      ['planTarget', 'targetTicks', side],
    ]) {
      const price = $('#' + level),
        ticks = $('#' + distance)
      if (source === ticks) {
        if (ticks.validity.valid)
          price.value = snapPrice(d.symbol, at + direction * read(distance) * tick)
      } else if (source?.id === 'planEntry' || source === price || !source) {
        ticks.value = Math.max(0, Math.round(((read(level) - at) * direction) / tick))
      }
    }
  }
  if (side) {
    $('#equalRisk').onclick = () => {
      $('#planTarget').value = snapPrice(d.symbol, 2 * read('planEntry') - read('planStop'))
      syncDistances()
      update()
    }
    readPlan()
    $('#planTicket').onclick = () => {
      const values = readPlan()
      if (!values) return
      modal.close()
      ticket(d.symbol, { ...values, drawing: d })
    }
  }
  form.oninput = form.onchange = (e) => {
    if (side) syncDistances(e.target)
    update()
  }
  function apply(copy) {
    if (!form.reportValidity()) return
    const revised = update()
    if (!revised) {
      if (side) showPage('plan')
      return
    }
    rememberStyle(db, revised, $('#saveStyle').checked)
    previewDrawing = null
    api.commit(copy ? duplicateDrawing(revised) : revised, copy ? null : i)
    modal.close()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    apply(false)
  }
  $('#copyShape').onclick = () => apply(true)
}
function layers() {
  $('#body').innerHTML =
    (selected == null
      ? ''
      : '<button class="wide muted" data-do="editShape">Edit selected drawing</button>') +
    (s.drawings.length
      ? s.drawings
          .map(
            (d, i) =>
              '<div class="layerRow"><button data-do="select-' +
              i +
              '" class="entry ' +
              (selected === i ? 'active' : '') +
              '">' +
              ic(tools[d.type]?.[0] || 'shapes') +
              '<span>' +
              esc(d.symbol) +
              ' · ' +
              esc(tools[d.type]?.[1].split(' · ')[0] || d.type) +
              '<br><small class="sub">' +
              (d.text ? esc(d.text.split('\n')[0].slice(0, 32)) : stamp(d.a.t)) +
              '</small></span><b>' +
              formatPrice(d.symbol, d.a.v) +
              '</b></button>' +
              btn(
                'layerHide-' + i,
                d.hidden ? 'eye-off' : 'eye',
                d.hidden ? 'Show drawing' : 'Hide drawing',
              ) +
              btn(
                'layerLock-' + i,
                d.fixed ? 'lock' : 'lock-open',
                d.fixed ? 'Unlock drawing' : 'Lock drawing',
              ) +
              '</div>',
          )
          .reverse()
          .join('')
      : '<div class="block sub">Drawings from both charts will appear here.</div>')
  refreshIcons()
}
function openPine(symbol = active(), initialId, initialRecord) {
  openPineEditor({
    s: focused(),
    db,
    symbol,
    initialId,
    initialRecord,
    modal: dialog,
    close: () => modal.close(),
    run: activeChart(symbol).runPine,
    changed: () => {
      chrome()
      render()
      save()
    },
  })
}
function optionsDialog(k) {
  const row = (id, label, selected) =>
    '<button class="entry" data-do="' +
    id +
    '"><span>' +
    label +
    '</span><b class="' +
    (selected ? 'rise' : 'sub') +
    '">' +
    (selected ? 'On' : 'Off') +
    '</b></button>'
  if (k === 'scripts') return openPine()
  if (k === 'indicators') {
    openIndicators({
      db,
      editPine: (record, id) => openPine(active(), id, record),
      runPine: activeChart(active()).runPine,
      s: focused(),
      symbol: active(),
      now,
      openFlow(tab) {
        if (
          orderUI &&
          !$('#orderPanel').classList.contains('order-floating') &&
          !$('#panel').offsetWidth
        )
          setOrder(false)
        panel = 'flow'
        focused().hideStudies = false
        side()
        chrome()
        save()
        $('#panel [data-tab="' + tab + '"]')?.click()
      },
      modal: dialog,
      close: () => modal.close(),
      changed: () => {
        chrome()
        render()
        save()
      },
    })
    return
  }
  if (k === 'style')
    dialog(
      'Chart type',
      ['candles', 'hollow', 'bars', 'line', 'area']
        .map((v) =>
          row(
            'style-' + v,
            {
              candles: 'Candlesticks',
              bars: 'OHLC bars',
              line: 'Line',
              area: 'Area',
              hollow: 'Hollow candles',
            }[v],
            (focused().candleStyle || 'candles') === v,
          ),
        )
        .join(''),
    )
  if (k === 'settings') {
    const right = s.rightBars ?? 10
    const zoomBothAxes = s.zoomBothAxes === true
    const hidden = !!s.hide
    const preview = (next) => {
      // Keep the live session and any saves untouched until the user applies the settings.
      previewHide = next === s ? undefined : next.hide
      Object.values(charts).forEach((c) => c.previewAppearance(next))
      companion?.refresh()
    }
    chartPreferences(
      s,
      dialog,
      () => modal.close(),
      () => {
        if (hidden !== !!s.hide) clearDrawingInteraction()
        preview(s)
        chrome()
        render()
        if (zoomBothAxes !== (s.zoomBothAxes === true)) {
          companion?.showFrame()
          if (zoomBothAxes && api.keepIntervalRange()) {
            for (const chart of Object.values(charts)) chart.fitPrice()
            companion?.fitPrice()
          }
        }
        if (right !== (s.rightBars ?? 10)) Object.values(charts).forEach((c) => c.resetView())
        save()
      },
      { db, save, preview, mountUpdates },
    )
  }
}

function executions() {
  const trades = s.account.trades
  $('#body').innerHTML =
    '<div class="block pair"><span>' +
    trades.length +
    ' closed</span><b>' +
    (s.hidePL ? '••••' : money(tradingNet(s.account))) +
    '</b></div>' +
    '<div class="execution-journal"><button class="journal-open" data-do="journal">Open journal &amp; review trades →</button></div>' +
    [...trades]
      .reverse()
      .map(
        (t) =>
          '<div class="block"><div class="pair"><b>' +
          t.symbol +
          ' · ' +
          t.qty +
          ' ' +
          (t.dir > 0 ? 'long' : 'short') +
          '</b><span class="' +
          (s.hidePL ? '' : tone(t.net)) +
          '">' +
          (s.hidePL ? '••••' : money(t.net)) +
          '</span></div><p class="sub">' +
          stamp(t.start) +
          ' ' +
          sourceZone(t.symbol) +
          '<br>' +
          formatPrice(t.symbol, t.entry) +
          ' → ' +
          formatPrice(t.symbol, t.exit) +
          '</p><div class="tiny">' +
          esc(t.why) +
          ' · ' +
          clock(t.end) +
          '</div></div>',
      )
      .join('') +
    (!trades.length
      ? '<div class="block sub">Closed positions will appear here with fees deducted.</div>'
      : '')
}
let playbackId = 0
let resumeClock
function pause() {
  playbackId++
  cancelAnimationFrame(timer)
  clearTimeout(replayFallback)
  if (playing) {
    playing = false
    for (const chart of Object.values(charts)) chart.countdown()
    companion?.countdown()
    chrome()
    save()
  }
}
// Both direct market orders and time-driven fills pass here. A scale-out or
// reversal is recorded immediately but never obscures the remaining position.
function reviewExit(before) {
  const item = s
  const { trades, open } = item.account
  if (trades.length === before) return false
  if (open || db.dashboard?.autoJournal !== true) {
    const index = trades.length - 1
    const notice = $('#tradeLogged')
    notice.querySelector('span').textContent =
      trades[index].symbol + ' · Trade #' + (index + 1) + ' logged'
    notice.querySelector('[data-log-open]').onclick = () => openJournal(null, index)
    notice.querySelector('[data-log-hide]').onclick = dismissLog
    notice.hidden = false
    clearTimeout(logTimer)
    logTimer = setTimeout(() => {
      if (!notice.matches(':focus-within,:hover')) dismissLog()
    }, 12000)
    return false
  }
  dismissLog()
  pause()
  resumeClock = null
  const index = trades.length - 1
  queueMicrotask(() => {
    if (s !== item || item.account.open || !$('#dashboard').hidden) return
    popup.close()
    hideMenu()
    leaveLabelSelection()
    reflectTrade(item, index, catalog, {
      look: db.dashboard,
      editing: reviewTools(item),
      save,
      gallery: () => sessions('Journal'),
    })
  })
  return true
}
function advance(until, quiet = false, remount = null) {
  const a = s.account
  if (a.status !== 'In progress') {
    pause()
    show(
      a.r.prop
        ? a.status + ' · Open Challenge for account options.'
        : 'Evaluation ' + a.status.toLowerCase() + ' · start a new challenge from Sessions.',
    )
    return true
  }
  if (/^(Data gap|Working|Queued|Exit queued)/.test($('#message').textContent))
    $('#message').hidden = true
  until = Math.min(until, time.times.length - 1)
  // Extending a finished range can reveal a session close after its final
  // bar was settled. Ratchet a flat account without replaying that bar.
  const before = now()
  const first = time.times[s.i + 1]
  if (s.i < until && !a.open && !a.pending && !a.r.classic && day(first) !== day(now()))
    skipFlat(a, now(), first)
  let msg = '',
    reviewing = false
  while (s.i < until) {
    // If flat, the only intermediate events that can affect the account are
    // session closes. A working order or position always examines each print.
    s.i =
      a.open || a.pending
        ? s.i + 1
        : Math.min(until, time.breaks[lower(time.breaks, s.i + 1)] ?? until)
    const t = now(),
      next = time.times[s.i + 1],
      boundary = time.ends.has(s.i),
      reason = finishedBacktest() ? 'Backtest end' : undefined
    const future = next ?? (time.more ? time.days.get(time.more)[0] : undefined)
    const newDay = !isExtra(active()) && future != null && day(t) !== day(future)
    const name = a.open?.symbol || a.pending?.symbol || active(),
      arr = feeds[name]
    const b = bar(arr, lower(arr, t + 1, 6) - 1, name)
    const closed = a.trades.length
    if (b?.time === t) processBar(a, { ...b, symbol: name }, newDay, boundary, reason)
    else if (newDay || boundary || atCutoff(a, t)) {
      if (a.pending) a.pending = null
      if (b)
        processBar(
          a,
          { time: t, open: b.close, high: b.close, low: b.close, close: b.close, symbol: name },
          newDay,
          boundary,
          reason,
        )
    }
    if (a.trades.length !== closed) {
      save()
      reviewing = reviewExit(closed)
    }
    if (a.status !== 'In progress') {
      msg =
        (funded(a) ? 'Funded account ' : 'Evaluation ') + a.status.toLowerCase() + ' ' + a.reason
      panel = 'challenge'
      side()
      break
    }
    if (reviewing) break
    if (boundary && future != null) {
      const event = classifyBreak(active(), t, future, s.base)
      if (event.kind === 'gap') {
        msg =
          'Data gap · ' +
          stamp(t) +
          ' → ' +
          stamp(future) +
          ' ' +
          sourceZone(active()) +
          ' · Play to continue'
        break
      }
      if (event.emptySeconds >= 900)
        show(event.label + ' · Next bar ' + stamp(future) + ' ' + sourceZone(active()))
    }
  }
  checkEntries(s, feeds, before, now(), time.times)
  if (atEnd()) msg ||= finishedBacktest() ? 'End of backtest' : 'End of local data'
  if (msg) {
    pause()
    show(msg)
  }
  if (!quiet || msg || reviewing) {
    if (remount) remount()
    else render()
    save()
  }
  return !!msg || reviewing
}
async function forward(n = 1) {
  const wasPlaying = playing
  for (let i = 0; i < n; i++) {
    const step = s.step || focused().tf[active()]
    const updates = playbackMode(s) === 'updates'
    // If a bucket ends during a market closure, the first available print
    // identifies the next actual candle, including weekends and holidays.
    const next = time.times[s.i + 1] ?? now() + s.base
    const traded = s.account.open?.symbol || s.account.pending?.symbol
    const target = updates
      ? time.times[nextUpdateIndex(time, s.i, active(), traded)]
      : afterBucket(next, step, active()) - s.base
    while (true) {
      const ix = lower(time.times, target + 1) - 1
      if (advance(Math.max(s.i + 1, ix), true)) return
      if (s.i < time.times.length - 1 || !time.more || target < time.days.get(time.more)[0]) break
      const last = now()
      await ensureAhead()
      if (wasPlaying && !playing) {
        render()
        save()
        return
      }
      if (time.times.at(-1) <= last) throw Error('No shared interval at the next date.')
    }
    if (i + 1 < n) await ensureAhead()
    if (wasPlaying && !playing) {
      render()
      save()
      return
    }
  }
  render()
  save()
}
async function ensureAhead() {
  const exhausted = s.i === time.times.length - 1
  if (!exhausted && calendarDay(now()) < time.b - 2) return
  // New weeks can arrive while a replay is open. Refresh at the edge,
  // preserving the exact cursor and never stepping over an unsaved week.
  if (
    !time.more &&
    (!time.span || microSpan(catalog, s.source, calendarDay(now()))[1] <= time.span[1])
  )
    return
  loading = true
  try {
    const at = now()
    let ahead = exhausted ? time.more : undefined
    let newer = await windowAt(catalog, s.source, at, s.endAt, ahead)
    // Paired calendars can overlap on paper without a shared trading interval.
    while (exhausted && newer.times.at(-1) <= at) {
      ahead = newer.dayList.find((d) => d > Math.max(ahead ?? newer.b, newer.b))
      if (ahead == null) {
        newer.more = undefined
        break
      }
      newer = await windowAt(catalog, s.source, at, s.endAt, ahead)
    }
    const i = indexAt(newer, at)
    s.i = i
    time = newer
    feeds = time.data
    layout()
  } finally {
    loading = false
  }
}
// A minute session stays intact until a genuinely new second is due. This
// also lets Pause cancel an in-flight read without changing the saved feed.
async function finerPlayback() {
  const minutes = time,
    index = s.i
  try {
    const id = secondSource(s.source)
    if (!id) return null
    const seconds = await windowAt(catalog, id, now() + 59, s.endAt)
    return secondCursor(minutes, seconds, index)
  } catch {
    // Minute-only installations and sparse closing minutes keep their original clock.
    return null
  }
}
function beginSeconds(detail, to) {
  const ranges = Object.entries(charts).map(([key, chart]) => [key, chart.rangeInfo()])
  time = detail.tape
  feeds = time.data
  s.source = time.id
  s.base = time.base
  s.i = detail.i
  advance(to, false, () => {
    layout()
    for (const [key, range] of ranges) charts[key]?.follow(range)
  })
}
function showPace(carry, detail) {
  const field = $('#nextPrint')
  if (!field || !playing || playbackMode(s) !== 'clock') return
  const gap = detail ? detail.tape.times[detail.i + 1] - detail.end : nextDelay(time, s.i)
  const wait = Math.max(1, Math.ceil((gap - carry) / s.speed))
  field.hidden = gap / s.speed < 2
  if (!field.hidden) {
    const text = wait + 's'
    if (field.textContent !== text) field.textContent = text
  }
  for (const chart of Object.values(charts)) chart.countdown(Math.floor(carry))
  companion?.countdown(Math.floor(carry))
}
function play() {
  cancelAnimationFrame(timer)
  clearTimeout(replayFallback)
  const id = ++playbackId
  playing = true
  chrome()
  const current = () => playing && id === playbackId
  const pace = playbackMode(s)
  const elapsed = pace === 'clock'
  const priorClock = resumeClock
  let carry =
    priorClock?.session === s && priorClock.at === now() && priorClock.pace === pace
      ? priorClock.carry
      : 0
  let prior = performance.now()
  let attemptedAt, detail
  // Background WebKit timers can coalesce to one tick per second. Advance
  // on visible frames and never replay a long stall as a burst of fills.
  function scheduleFrame() {
    // WKWebView can suspend the display link even with a visible page.
    // Cancel the slower callback so a late frame never advances twice.
    function tick() {
      if (!current()) return
      cancelAnimationFrame(timer)
      clearTimeout(replayFallback)
      run()
    }
    function frame(t) {
      if (!current()) return
      if (t - prior < 32) timer = requestAnimationFrame(frame)
      else tick()
    }
    timer = requestAnimationFrame(frame)
    replayFallback = setTimeout(tick, 150)
  }
  async function run() {
    if (!current()) return
    try {
      await ensureAhead()
      if (!current()) return
      if (s.account.status !== 'In progress' || atEnd()) {
        advance(s.i)
        return
      }
      if (elapsed && attemptedAt !== now() && useSeconds(s, time)) {
        attemptedAt = now()
        detail = await finerPlayback()
        if (!current()) return
      }
      // An order may arrive during the read or while waiting for the first second.
      if (detail && (attemptedAt !== now() || !useSeconds(s, time, detail))) detail = null
      const t = performance.now()
      carry += (Math.min(250, t - prior) / 1000) * s.speed
      prior = t
      if (elapsed) {
        const step = detail
          ? elapsedStep(detail.tape, detail.i, carry, detail.end)
          : elapsedStep(time, s.i, carry)
        if (step) {
          carry = step.remainder
          if (detail) {
            beginSeconds(detail, step.to)
            detail = null
          } else advance(step.to)
        }
        showPace(carry, detail)
      } else if (carry >= 1) {
        const n = Math.min(50, Math.floor(carry))
        await forward(n)
        carry -= n
      }
      if (current()) {
        resumeClock = { session: s, at: now(), pace, carry }
        scheduleFrame()
      }
    } catch (e) {
      if (!current()) return
      pause()
      show(e.message)
    }
  }
  run()
}
function dialog(title, html) {
  pause()
  modal.innerHTML = head(title) + '<div class="block">' + html + '</div>'
  if (!modal.open) modal.showModal()
  refreshIcons()
}
function removeSession(item) {
  if (!item || loading) return
  dialog(
    'Delete session?',
    '<p>Move <b>' +
      esc(item.name) +
      '</b> to Deleted?</p><p class="sub">Restore it anytime with its trades, notes, drawings and replay position.</p><div class="row"><button id="cancelDelete" data-do="dismiss" class="muted wide">Cancel</button><button id="confirmDelete" class="sell wide">Delete session</button></div>',
  )
  $('#cancelDelete').focus()
  $('#confirmDelete').onclick = () => {
    modal.close()
    if (loading || !trashSession(db, item.id)) return
    if (s === item) {
      if (orderUI) setOrder(false)
      for (const chart of Object.values(charts)) chart.destroy()
      charts = {}
      $('#charts').replaceChildren()
      s = time = null
      feeds = {}
      undo = []
      redo = []
      document.title = 'Toptick · Sessions'
    }
    save()
    sessions()
  }
}
let logTimer
function dismissLog() {
  clearTimeout(logTimer)
  $('#tradeLogged').hidden = true
}
function leaveLabelSelection() {
  // Don't let an old drawing steal J or interval shortcuts on return from review.
  const drawing = s?.drawings[selected]
  if (drawing && labelable(drawing.type)) api.select(null)
}
function reviewTools(item) {
  return reviewSession(item, {
    ...(item === s && { past: undo, future: redo, feeds }),
    style: (type) => toolStyle(db, item, type),
    changed() {
      if (item === s) {
        selectDrawing(null)
        if (panel === 'layers') layers()
        chrome()
        refresh()
      }
      save()
    },
  })
}
function openJournal(drawing, index, fade = false, view = focused()) {
  if (loading || !s || $('#reflection') || modal.open) return
  leaveLabelSelection()
  const item = s
  const matched = drawing && positionTrade(drawing, item.account, view.tf[drawing.symbol])
  if (drawing) index = matched?.index
  else if (index == null && !item.account.open && item.account.trades.length)
    index = item.account.trades.length - 1
  dismissLog()
  pause()
  resumeClock = null
  popup.close()
  hideMenu()
  if (index != null) {
    reflectTrade(item, index, catalog, {
      look: db.dashboard,
      editing: reviewTools(item),
      save,
      gallery: () => sessions('Journal'),
    })
  } else if (drawing || item.account.open) {
    const open = drawing ? matched?.trade : item.account.open
    reflectPosition(item, drawing, open, now(), save, () => sessions('Journal'), {
      editing: reviewTools(item),
      view,
      look: db.dashboard,
      feed: drawing && feeds[drawing.symbol],
      catalog,
      fade,
    })
  } else sessions('Journal')
}
function sessions(initial = 'Backtest') {
  dismissLog()
  if (loading) return
  companion?.close()
  leaveLabelSelection()
  popup.close()
  hideMenu()
  pause()
  $('main').inert = $('header').inert = true
  $('#message').hidden = true
  const root = $('#dashboard')
  root.hidden = false
  root.disposeJournal?.()
  grind?.sync()
  showSessions({
    grind,
    initial,
    catalog,
    marketState,
    cloudMarket,
    showUpdates,
    mountUpdates,
    jumpOpen: (item) =>
      jumpToEntry(
        item,
        item.account.open,
        catalog,
        hideSessions,
        reviewTools(item),
        undefined,
        true,
        db.dashboard,
      ),
    reviewPlan: (item, setup, done, preview) => {
      const drawing = setupDrawing(item, setup)
      reflectPosition(item, drawing, null, item.at, save, null, {
        setup,
        done,
        preview,
        look: db.dashboard,
        editing: reviewTools(item),
        returnToReplay: s && hideSessions,
        catalog,
        feed: item === s ? feeds[setup.symbol] : null,
      })
    },
    reflect: (item, index, done) =>
      reflectTrade(item, index, catalog, {
        look: db.dashboard,
        editing: reviewTools(item),
        save,
        done,
        returnToReplay: s && hideSessions,
      }),
    root,
    db,
    open: (item) => load(item).catch((e) => show(e.message)),
    create: newSession,
    firmAction,
    remove: removeSession,
    restore: (item) => {
      if (loading || !restoreSession(db, item.id)) return
      save()
      sessions()
      show('Session restored')
    },
    about,
    save,
    close: hideSessions,
  })
}
function picker(id, suggested, endAt) {
  const zone = sourceZone(id.split('-')[0])
  $('#pickerZone').textContent = zone === 'UTC' ? zone : 'New York'
  const days = available(catalog, id, endAt)
  const dayEl = $('#date')
  const d = nearest(days, suggested),
    list = [...days.keys()]
  dayEl.min = date(list[0] * 86400)
  dayEl.max = date(list.at(-1) * 86400)
  dayEl.value = date(d * 86400)
  for (const [selector, t] of [
    ['#firstBar', days.get(list[0])[0]],
    ['#lastBar', days.get(list.at(-1))[1]],
  ]) {
    const button = $(selector)
    button.textContent = calendarLabel(t)
    button.title =
      (selector === '#firstBar' ? 'First' : 'Last') + ' available bar · ' + stamp(t) + ' ' + zone
    button.onclick = () => {
      dayEl.value = date(t)
      dayEl.onchange()
      $('#time').value = clock(t)
    }
  }
  dayEl.onchange = () => {
    const dayNumber = dayEl.valueAsNumber / 86400000
    const range = days.get(dayNumber)
    if ($('#create #endDate')) setEndBounds(days, dayEl.value, zone)
    $('#range').classList.toggle('fall', !range)
    if (!range) {
      $('#range').textContent = id.startsWith('pair-')
        ? 'No shared bars on this date. Choose another date or use the arrows.'
        : 'No bars on this date. Use the arrows to find the nearest trading day.'
      return
    }
    const [ts, te] = range
    const want = dayNumber * 86400 + (suggested % 86400)
    $('#time').value = clock(want >= ts && want <= te ? want : ts)
    $('#range').textContent =
      clock(ts) +
      ' – ' +
      clock(te) +
      ' ' +
      zone +
      ' · ' +
      list.length.toLocaleString() +
      (list.length === 1 ? ' date' : ' dates')
  }
  for (const dir of [-1, 1]) {
    $('#' + (dir === 1 ? 'nextDate' : 'prevDate')).onclick = () => {
      const n = dayEl.valueAsNumber / 86400000
      const j = lower(list, n + (dir === 1 ? 1 : 0)) + (dir === 1 ? 0 : -1)
      dayEl.value = date(list[clamp(j, 0, list.length - 1)] * 86400)
      dayEl.onchange()
    }
  }
  dayEl.onchange()
}
function selectedEnd(at) {
  const end = $('#endDate')
  return backtestEnd(
    end.value ? cutoffDay(end.value) * 86400 : null,
    at,
    Date.parse(end.max) / 1000,
  )
}
function editEnd() {
  const days = available(catalog, s.source)
  if (microLSE(s.source)) {
    const [first, last] = microSpan(catalog, s.source, calendarDay(now()))
    for (const d of days.keys()) if (d < first || d > last) days.delete(d)
  }
  if (!days.has(calendarDay(now()))) return show('History unavailable for this date.')
  dialog(
    'Backtest end date',
    `<form id="editEnd">
    <div class="end-layout">
      ${endCalendar()}
      <div class="end-summary">
        <div class="end-start">Started<b>${calendarLabel(s.startAt ?? now(), true)}</b></div>
        <div class="end-current">Replay<button type="button" id="endReplay" title="Show replay date">${calendarLabel(now(), true)}</button></div>
        ${endField()}
        <small id="endCount"></small>
      </div>
    </div>
    <div class="end-actions">
      <div><div id="endHint" class="sub" role="status"></div><div id="error" class="fall" role="alert"></div></div>
      <button type="submit" class="blue">Save end date</button>
    </div></form>`,
  )
  if (s.endAt != null) $('#endDate').value = date(s.endAt)
  setEndBounds(days, date(now()), sourceZone(active()))
  const form = $('#editEnd')
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (loading) return
    const at = now()
    loading = true
    try {
      const endAt = selectedEnd(at)
      if (endAt === (s.endAt ?? null)) return modal.close()
      const tape = await windowAt(catalog, s.source, at, endAt)
      if (!modal.open || !form.isConnected) return
      const i = indexAt(tape, at)
      if (i === tape.times.length - 1 && !tape.more && (s.account.open || s.account.pending))
        throw Error('Close the position or cancel the order before ending here.')
      if (endAt == null) {
        delete s.endAt
        delete s.endReached
      } else s.endAt = endAt
      s.i = i
      time = tape
      feeds = tape.data
      resumeClock = null
      modal.close()
      layout()
      save()
    } catch (error) {
      form.querySelector('#error').textContent = error.message
    } finally {
      loading = false
    }
  }
}
const datesForm = (create = false) =>
  '<div class="row replay-dates"><label>' +
  (create ? 'Start date' : 'Trading date') +
  '<div class="calendar"><button type="button" class="muted" id="prevDate" title="Previous available date">‹</button><input id="date" type="date" required><button type="button" class="muted" id="nextDate" title="Next available date">›</button></div></label><label>Bar open · <span id="pickerZone"></span><input id="time" type="time" step="1" required></label>' +
  (create ? endField(true) : '') +
  '</div>' +
  '<div class="pair sub"><span id="range"></span><span class="history-ends"><button type="button" id="firstBar" aria-label="First available bar"></button> – <button type="button" id="lastBar" aria-label="Last available bar"></button></span></div>'
function wanted() {
  const d = $('#date').valueAsNumber,
    t = $('#time').valueAsNumber
  if (!Number.isFinite(d + t)) throw Error('Choose a trading date and time.')
  return Math.floor((d + t) / 1000)
}
function selectPersonalHistory(id, d) {
  const select = $('#create #source')
  if (!select) return
  if (![...select.options].some((o) => o.value === id)) select.add(new Option(sourceLabel(id), id))
  select.value = id
  $('#date').value = date(d * 86400)
  $('#time').value = '09:30:00'
  select.dispatchEvent(new Event('change', { bubbles: true }))
  $('#error').textContent = ''
}
function choosePersonalHistory(mode, preset) {
  const dates = [...available(catalog, 'pair-lse-1').keys()]
  showMicroHistory(
    micros,
    updates,
    dates.at(-1) ?? calendarDay(defaultStart),
    (id, d) => {
      newSession(mode, preset)
      selectPersonalHistory(id, d)
    },
    visibleMarket,
    () => {
      addPractice(catalog)
      const id = ['pair-demo-1', 'MNQ-demo-1', 'MES-demo-1'].find(visibleMarket)
      newSession(mode, preset)
      selectPersonalHistory(id, practiceStart)
    },
  )
}
function challengePicker(initial) {
  return browseFirms({
    dialog,
    initial,
    choose: (choice) => newSession('prop', choice),
    favorites: Array.isArray(db.favoriteFirms) ? db.favoriteFirms : [],
    favorite: (next) => {
      db.favoriteFirms = next
      persistDatabase()
    },
  })
}
function newSession(mode = 'prop', preset) {
  if (mode === 'prop' && !preset?.custom && !preset?.confirmed) return challengePicker(preset)
  const planned = !!preset?.confirmed
  const sources = [
    ['pair-60', 'MNQ + MES · 1 minute'],
    ['pair-1', 'MNQ + MES · 1 second'],
    ['pair-lse-1', sourceLabel('pair-lse-1')],
    ['pair-demo-1', sourceLabel('pair-demo-1')],
    ...Object.keys(catalog)
      .filter((k) => !isExtra(k.split('-')[0]))
      .sort()
      .map((k) => [k, sourceLabel(k)]),
    ...marketSymbols
      .filter(isExtra)
      .map((symbol) => [
        symbol + '-60',
        market(symbol).label + ' · ' + (market(symbol).kind === 'fx' ? 'FX' : 'Spot') + ' · 1m',
      ]),
  ].filter(
    ([id]) =>
      visibleMarket(id) &&
      available(catalog, id).size &&
      (!planned || (!isExtra(id.split('-')[0]) && (!preset.microOnly || !/^(ES|NQ)-/.test(id)))),
  )
  if (!sources.length) {
    if (personalHistory && historyAction()) return choosePersonalHistory(mode, preset)
    dialog(
      'New session',
      `<div class="session-empty">
        <p>No visible markets have replay history. Enable a market to start a session.</p>
        <button type="button" id="sessionMarkets">${ic('settings')} Settings → Markets</button>
      </div>`,
    )
    $('#sessionMarkets').onclick = () => openMarketSettings()
    return
  }
  const r =
    s?.account.r.prop || isExtra(s?.active) || (s?.classic && mode === 'prop')
      ? defaults
      : (s?.account.r ?? defaults)
  const sourceOptions = options(
    sources,
    mode === 'prop' && isExtra(s?.active) ? 'pair-60' : (s?.source ?? 'pair-60'),
  )
  const drawdownOptions = options(
    [
      ['EOD', 'End of day'],
      ['Static', 'Fixed'],
      ['Intraday', 'Bar close'],
    ],
    r.mode,
  )
  dialog(
    planned ? 'Replay setup' : 'New session',
    `<form id="create" ${planned ? 'class="fc-replay"' : ''}>
      ${planned ? accountSummary(preset) : ''}
      <div class="tabs" role="group" aria-label="Account type" ${planned ? 'hidden' : ''}>
        <button id="classic" type="button">Classic</button>
        <button id="prop" type="button">Prop challenge</button>
      </div>
      <div class="setup-body">
        ${sessionFields(sourceOptions)}
        <section class="setup-account">
          <div class="setup-heading"><h3>Account</h3><span id="currency"></span></div>
          <div class="setup-plan">
            ${pickerHTML}
            <div id="accountInputs" class="row">${field('cash', 'Starting balance', r.cash, 1)}${field('max', 'Max size', r.max, 1)}${field('fee', 'Fee per side', r.fee, 0, 0.01)}</div>
          </div>
        </section>
        <section id="evaluation">
          <div class="setup-heading"><h3>Evaluation rules</h3><button type="button" id="preset">Reset to 25K</button></div>
          <div class="row">
            ${field('target', 'Profit target', r.target, 1)}
            ${field('loss', 'Max drawdown', r.loss, 1)}
            <label>Drawdown type<select id="mode">${drawdownOptions}</select></label>
            ${field('lock', 'Floor cap above start', r.lock)}
          </div>
          <div class="row">
            ${field('days', 'Min. trading days', r.days, 1)}
            ${field('consistency', 'Best day limit (%)', r.consistency)}
            ${field('daily', 'Daily loss limit', r.daily)}
            <span class="rule-help">Set either limit to 0 to turn it off.</span>
          </div>
          <div id="limits" aria-live="polite"></div>
        </section>
      </div>
      <div class="setup-actions">
        <div><p id="marketInfo" class="sub"></p><div id="error" class="fall" role="alert"></div></div>
        <button type="submit" id="start">Start session</button>
      </div>
    </form>`,
  )
  if (historyAction()) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.id = 'microHistory'
    btn.textContent = 'Download MNQ + MES'
    $('#sessionMarkets').before(btn)
    btn.onclick = () =>
      showMicroHistory(
        micros,
        updates,
        $('#date').valueAsNumber / 86400000,
        selectPersonalHistory,
        visibleMarket,
      )
  }
  const planPicker = mountFirmPicker($('#create'), planned ? preset : null)
  if (planned) $('#editChallenge').onclick = () => challengePicker(preset)
  $('#browseChallenge').onclick = () => challengePicker()
  const previewRules = () => {
    planPicker.update(mode)
    if (planPicker.choice()) return
    const fixed = $('#mode').value === 'Static'
    $('#lock').disabled = mode === 'classic' || fixed
    const cash = read('cash'),
      loss = read('loss'),
      target = read('target')
    const dollars = (n) => cashLabel('MNQ', n, 0)
    $('#limits').innerHTML =
      cash > loss && loss > 0 && target > 0
        ? `<span>Starting floor <b>${dollars(cash - loss)}</b></span>
       ${fixed ? '' : '<span>Floor cap <b>' + dollars(cash + read('lock')) + '</b></span>'}
       <span>Target balance <b>${dollars(cash + target)}</b></span>`
        : 'Drawdown must be smaller than the balance. Enter a positive target.'
  }
  $('#consistency').max = 100
  $('#max').max = 10000
  $('#create').oninput = $('#create').onchange = () => {
    $('#error').textContent = ''
    previewRules()
  }
  let requestedMode = mode
  const select = (m) => {
    if (!$('#prop').disabled) requestedMode = m
    mode = m
    $('#classic').classList.toggle('active', m === 'classic')
    $('#prop').classList.toggle('active', m === 'prop')
    $('#evaluation').hidden = m === 'classic'
    $('#prop').setAttribute('aria-pressed', m === 'prop')
    $('#classic').setAttribute('aria-pressed', m === 'classic')
    $('#start').textContent =
      m === 'classic'
        ? 'Start session'
        : planned && preset.stage === 'funded'
          ? 'Start funded replay'
          : 'Start challenge'
    for (const input of $('#evaluation').querySelectorAll('input,select'))
      input.disabled = m === 'classic'
    if (['', 'Classic', 'Custom 25K'].includes($('#name').value))
      $('#name').value = m === 'classic' ? 'Classic' : 'Custom 25K'
    previewRules()
  }
  select(mode)
  $('#classic').onclick = () => select('classic')
  $('#prop').onclick = () => (mode === 'prop' ? select('prop') : challengePicker())
  let previous, defaultName
  $('#source').onchange = () => {
    const symbol = $('#source').value.split('-')[0]
    const extra = isExtra(symbol)
    const info = market(symbol)
    const name = $('#name')
    const updateName = ['', 'Classic', 'Custom 25K', defaultName].includes(name.value)
    $('#prop').disabled = extra
    if (extra) select('classic')
    else if (previous && isExtra(previous)) select(requestedMode)
    defaultName = extra ? info.label + ' · Replay' : mode === 'classic' ? 'Classic' : 'Custom 25K'
    if (updateName) name.value = defaultName
    if (!previous || isExtra(previous) !== extra || market(previous).quote !== info.quote) {
      $('#cash').value = extra ? (info.quote === 'JPY' ? 1000000 : 25000) : r.cash
      $('#fee').value = extra ? 0 : r.fee
      $('#max').value = extra ? 1000 : r.max
    }
    previous = symbol
    $('#currency').textContent = info.quote
    $('#marketInfo').textContent = extra
      ? (info.kind === 'fx'
          ? 'Your imported FX prices and volume. FX has no consolidated trade volume.'
          : 'Your imported Binance spot prices and traded BTC volume.') +
        ' Classic · ' +
        info.quote +
        ' account · 1 qty = ' +
        info.unit +
        '. No spread or slippage. Positions close at data gaps and the archive end.'
      : practice($('#source').value)
        ? 'Offline practice · Generated candles and volume. These are simulated prices.'
        : microLSE($('#source').value)
          ? providerCredit($('#source').value) +
            ' · Continuous futures. Replay stops at weeks you haven’t downloaded.'
          : $('#source').value === 'NQ-1'
            ? lseCredit +
              ' (NASDAQ100). Full-size NQ simulation · $20 per point · $5 per tick. Orders use one-second OHLC bars.'
            : symbol === 'NQ' || symbol === 'ES'
              ? `Full-size ${symbol} · $${info.size} per point · $${info.size * info.tick} per tick. ${minuteProvider(symbol)} · 24h+ delay. Continuous futures can gap at rolls. Review your fee and size limits. Volume can be missing or zero.`
              : 'Alltra synthetic history · Stops take priority if both exits trade in one candle. Positions close at the end of the trading day.'
    picker(
      $('#source').value,
      $('#date').value && $('#time').value ? wanted() : s ? now() : defaultStart,
    )
  }
  $('#source').onchange()
  if (planned) previewRules()
  mountSessionDesign($('#create'), {
    days: () => available(catalog, $('#source').value),
    visibleMarket,
    openMarketSettings,
  })
  $('#preset').onclick = () => {
    for (const [k, v] of Object.entries(defaults)) $('#modal #' + k).value = v
    previewRules()
  }
  $('#create').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    const submit = $('#start')
    submit.disabled = true
    try {
      const at = wanted()
      const rules = planPicker.choice()
        ? planPicker.read(at)
        : Object.fromEntries(
            Object.entries(defaults).map(([k, v]) => {
              const el = $('#create #' + k)
              return [k, el.disabled ? v : k === 'mode' ? el.value : Number(el.value)]
            }),
          )
      rules.classic = mode === 'classic'
      if (
        (!rules.classic && !rules.prop && (rules.loss >= rules.cash || rules.consistency > 100)) ||
        rules.max > 10000
      )
        throw Error('Check drawdown, consistency and contract limits.')
      if (microLSE($('#source').value)) {
        const id = $('#source').value
        const [, last] = microSpan(catalog, id, calendarDay(at))
        if (!available(catalog, id).has(calendarDay(at))) throw Error('No candles for that date.')
        if (selectedEnd(at) != null && calendarDay(selectedEnd(at)) > last)
          throw Error('Download the weeks through your end date first.')
      }
      const next = makeSession(
        $('#source').value,
        at,
        rules,
        $('#name').value.trim() || 'Practice',
        selectedEnd(at),
      )
      await load(next, undefined, form)
      if (modal.open && form.isConnected) modal.close()
    } catch (err) {
      if (modal.open && form.isConnected) $('#error').textContent = err.message
    } finally {
      submit.disabled = false
    }
  }
}

function seek(i) {
  pause()
  const t = time.times[i]
  if (t == null) return
  return askSeek(time, i)
}
async function jumpKeepingAccount(tape, i) {
  loading = true
  try {
    const applyTouches = await planTouches(s, now(), tape.times[i], time, tape, (at) =>
      windowAt(catalog, s.source, at, s.endAt),
    )
    skipFlat(s.account, now(), tape.times[i])
    applyTouches()
    time = tape
    feeds = tape.data
    s.i = i
    layout()
    save()
  } catch (e) {
    show(e.message)
  } finally {
    loading = false
  }
}
function askSeek(tape, i) {
  const t = tape.times[i]
  if (microLSE(s.source)) {
    const [first, last] = microSpan(catalog, s.source, calendarDay(now()))
    if (calendarDay(t) < first || calendarDay(t) > last)
      return show('Download the missing weeks before jumping across the gap.')
  }
  if (tape.endAt !== (s.endAt ?? null) || (s.endAt != null && t > s.endAt)) {
    show('Choose a time within this backtest.')
    return
  }
  if (t === now()) {
    render()
    modal.close()
    return
  }
  // Keep the option to branch. Only a flat account can jump over unloaded prices.
  const branch = t < now() || tape !== time || day(t, active()) !== day(now(), active())
  const a = s.account
  const keep = branch && t > now() && a.status === 'In progress' && !a.open && !a.pending
  destination = { tape, i, branch }
  dialog(
    t < now() ? 'Rewind safely' : 'Jump forward',
    '<p>' +
      stamp(t) +
      ' ' +
      sourceZone(active()) +
      '</p><p class="sub">' +
      (keep
        ? 'Continue with your balance, trades and drawings. A new branch starts a fresh account.'
        : branch
          ? 'This opens a fresh account with a copy of your drawings. Your current session and trades stay saved.'
          : 'Every intervening bar is processed. Replay stops at the next gap or challenge result.') +
      '</p>' +
      (keep
        ? '<button class="blue wide" data-do="keepAccount">Continue with this account</button>'
        : '') +
      '<button class="' +
      (keep ? 'muted' : 'blue') +
      ' wide" data-do="confirmSeek">' +
      (branch ? 'Create replay branch' : 'Continue') +
      '</button>',
  )
}
async function jumpNews(t) {
  if (loading) return
  pause()
  loading = true
  try {
    const tape = await source(s.source, t)
    const i = lower(tape.times, t)
    if (tape.times[i] == null || tape.times[i] - t >= 60)
      throw Error('No price print at this release.')
    askSeek(tape, i)
  } catch (e) {
    show(e.message)
  } finally {
    loading = false
  }
}
async function goToSession(id) {
  const target = sessionsFor(s).find((t) => t.id === id)
  if (!target || loading) return
  pause()
  loading = true
  try {
    const { tape, i } = await resolveJump(s, time.days, now(), target, source)
    askSeek(tape, i)
  } catch (e) {
    show(e.message)
  } finally {
    loading = false
  }
}
function jump() {
  dialog(
    'Jump to date',
    datesForm() +
      '<p class="fall" id="error"></p><div class="row"><button class="muted wide" data-do="nextOpen">Next 09:30 ET open</button><button class="blue wide" data-do="selectDate">Go to bar</button></div>',
  )
  picker(s.source, now(), s.endAt)
  if (isExtra(active())) modal.querySelector('[data-do=nextOpen]').textContent = 'Next UTC date'
}
async function chooseDate(open = false) {
  const buttons = [...modal.querySelectorAll('[data-do=selectDate],[data-do=nextOpen]')]
  buttons.forEach((b) => (b.disabled = true))
  try {
    let t
    if (open && isExtra(active())) {
      const next = time.dayList.find((day) => day > calendarDay(now()))
      if (next == null) throw Error('No later date in this archive.')
      t = time.days.get(next)[0]
    } else t = open ? nextOpen(time.days, now()) : wanted()
    const tape = await source(s.source, t)
    if (!modal.open || !buttons[0].isConnected) return
    const i = open ? lower(tape.times, t) : indexAt(tape, t)
    if (open && !(tape.times[i] < t + 60))
      throw Error('No print at this open. Choose a trading time.')
    askSeek(tape, i)
  } catch (e) {
    if ($('#error')) $('#error').textContent = e.message
  } finally {
    buttons.forEach((b) => (b.disabled = false))
  }
}
function about() {
  dialog(
    'Data & controls',
    (weeklyBridge ? '<section class="weekly"></section>' : '') +
      '<b>MNQ and MES · New York time</b><p class="sub">Data: London Strategic Edge. Your personal key downloads one-second Global Markets candles directly to your device. These can differ from exchange prices. Missing bars are left empty. Paired playback follows overlapping trading intervals.</p>' +
      '<b>Forex &amp; Bitcoin · UTC</b><p class="sub">FX uses volume from your imported file. Binance BTC/USDT uses BTC traded on spot. These one-minute feeds use UTC calendar days. Classic accounts settle in the quote currency. Volume profiles estimate distribution within candles.</p>' +
      Object.entries(catalog)
        .map(
          ([k, v]) =>
            '<div class="pair sub"><span>' +
            k.split('-')[0] +
            ' · ' +
            label(+k.split('-').at(-1)) +
            (microLSE(k) ? ' · LSE' : '') +
            '</span><span>' +
            calendarLabel(v.first) +
            ' — ' +
            stamp(v.cursor) +
            ' ' +
            sourceZone(k.split('-')[0]) +
            '</span><b>' +
            num(v.rows, 0) +
            ' bars</b></div>',
        )
        .join('') +
      '<p class="sub">Order Flow follows the replay clock. Its VP and TPO can run independently. Settings lets you keep drawn profiles visible or copy settings to the second chart. Open Ladder for estimated volume by price. Open Trades to choose a delta or volume study. Settings → Markets downloads delayed ES and NQ minutes for replay. MNQ estimates use the selected candle source. Micro futures and full-size contracts have independent histories. NQ and ES use delayed one-minute candles. The separate NQ 1s replay uses NASDAQ100 ticks from London Strategic Edge. By update advances one recorded second. Fills are simulated from one-second OHLC bars. Import signed trade CSVs for executed sides. Binance spot uses reported taker volume. N, I, L, Y and Z jump to New York, Asia, London, market open and the next session. Use Screens for linked layouts or a second window. Each exit is logged automatically. Press J to review a selected position or the latest trade. Use 1–5 to grade and N to write. Enable Open after exit in Journal to pause and review when flat.</p><p class="sub">Type 15, 2h or 1D on the chart and press Enter to change interval. Lowercase m means minutes, uppercase M means months. Escape cancels. Space plays or pauses. → advances a bar. Shift + → skips ten. T, H, V, R and F select drawing tools. Open a sidebar arrow for more tools. Star one to pin it. Drag or click two points. Press Enter to finish a path. Hold Shift for a level line. Click once to place a 1:1 long or short. Drag the entry, width, target and stop separately. Right-click for quick actions or double-click to edit. Click a line or its label to type. Enter saves, Shift + Enter starts a new line and Esc cancels. Use ⌥T, ⌥H, ⌥V, ⌥R or ⌥F to switch tools while a drawing is selected. Shift + click or Shift + drag with the cursor to measure. Click again to finish. Esc clears the ruler. ⌥Drag or ⌘D duplicates a drawing. Use the four-square button to save or reuse styles. Buy and Sell preview simulated orders. Market orders fill at the visible price. An opposite order reduces, closes or reverses the position. On an open position choose Partials to set exit limits or reduce at market. The nearest targets fill first. Drag a TP or SL handle to set a price. The × closes or cancels, and ⇄ reverses without carrying over the bracket. Esc returns to the cursor. Select a drawing to move or delete it. Double-click a toolbar grip to reset its position.</p><p class="sub">Simulation only. Futures flatten at session close. All markets flatten at data breaks or the end of the archive. Stops fill first on ambiguous candles. Fees apply per side. No queue, spread or slippage model. Prop challenges use custom rules or dated firm presets. Pass a preset, then use Challenge to activate a simulated funded account and request a simulated payout. No money changes hands.</p><p class="sub">TradingView Lightweight Charts™<br>Copyright (с) 2025 TradingView, Inc. <a id="chartProvider" href="https://www.tradingview.com/">tradingview.com</a></p><p class="sub">Toptick 3.2.46 · Independent replay simulator by Plamen. No affiliation with TopTick.io or TopTick.com. © 2026–2027 Plamen. Free software under GNU AGPL v3 only, without warranty. Original music under CC BY 4.0. Photos and data have separate terms.</p><button class="muted" id="openLicenses">Open licenses &amp; credits</button> <button class="muted" id="showSource">Show source code</button>',
  )
  for (const action of ['chartProvider', 'openLicenses', 'showSource']) {
    $('#' + action).onclick = (event) => {
      event.preventDefault()
      window.webkit.messageHandlers.studio.postMessage(action)
    }
  }
  if (weeklyBridge) updatePanel($('.weekly'), updates, checkWeekly, historyAction())
}
async function changeFrame(n) {
  if (!hasSeconds(active(), s.source) && n < 60) return show('This market starts at one minute.')
  if (n < s.base) {
    const id = secondSource(s.source)
    if (!id) return show('This market starts at one minute.')
    pause()
    if (s.account.open || s.account.pending) {
      showFrames()
      show('Close the open trade or cancel your order before switching data resolution.')
      return
    }
    loading = true
    try {
      const at = now() + s.base - 1
      const tape = await source(id, at),
        i = indexAt(tape, at)
      checkSecondCursor(tape, i, at)
      // The resolution switch replaces the chart instances, including any
      // independently panned siblings. Capture their timestamps before teardown.
      const ranges = api.keepIntervalRange()
        ? Object.entries(charts).map(([key, chart]) => [key, chart.rangeInfo(true)])
        : []
      time = tape
      feeds = tape.data
      s.i = i
      s.source = id
      s.base = 1
      setViewFrame(s, n)
      api.editIntervals('add', n)
      s.step = 0
      layout()
      for (const [key, range] of ranges) charts[key]?.follow(range, true)
      save()
    } catch (e) {
      showFrames()
      show(e.message)
    } finally {
      loading = false
    }
    return
  }
  setViewFrame(s, n)
  api.editIntervals('add', n)
  chrome()
  render(!api.keepIntervalRange())
  alignCharts()
  save()
}

async function firmAction(action, parent = s, grossRequest, approved) {
  const a = parent?.account
  if (!a?.r.prop || loading || !db.items.includes(parent)) return
  pause()
  const t = parent === s ? now() : parent.at
  const valid = () =>
    !loading &&
    db.items.includes(parent) &&
    parent.account === a &&
    (parent === s ? now() : parent.at) === t
  if (action === 'resume') {
    const next = db.items.find((item) => item.id === a.nextAttempt)
    if (!next) return show('Restore the next account from Deleted to resume it.')
    return load(next).catch((e) => show(e.message))
  }
  firmDialog({
    action,
    a,
    t,
    hidden: parent.hidePL,
    grossRequest,
    accountName: parent.name,
    dialog,
    change: async (path) => {
      if (!valid()) return
      try {
        const next = nextAttempt(parent, t, action, path)
        a.nextAttempt = next.id
        try {
          await load(next, parent === s ? time : undefined)
        } catch (e) {
          if (!db.items.includes(next)) delete a.nextAttempt
          throw e
        }
        modal.close()
      } catch (e) {
        modal.close()
        show(e.message)
      }
    },
    pay: (gross) => {
      if (!valid() || parent.hidePL || !modal.open) return
      try {
        const entry = savePayout(parent, gross, save, t)
        modal.close()
        if (parent === s) render()
        if (approved) approved(entry)
        else show('Simulated payout approved · ' + money(entry.net) + ' to you')
      } catch (e) {
        modal.close()
        show(e.message)
      }
    },
  })
}
function action(k, anchor, orderSource) {
  if (loading) {
    if (k === 'play' && playing) pause()
    return
  }
  if (k.startsWith('firm-')) return firmAction(k.slice(5))
  if (k === 'payouts') return sessions('Payouts')
  if (k.startsWith('menu-')) return showMenu(k.slice(5), anchor)
  if (k.startsWith('pin-')) {
    const name = k.slice(4),
      pinned = favoriteTools(s)
    s.pinnedTools = pinned.includes(name) ? pinned.filter((t) => t !== name) : [...pinned, name]
    if (s.pinnedTools.includes(name)) {
      if (multi(s)) s.multiFavorites = true
      else s.noFavorites = false
    }
    chrome()
    showMenu(flyout.dataset.menu, anchor, true)
    save()
    return
  }
  hideMenu()
  if (k === 'linkWindow') return companion?.toggleLink()
  if (k === 'secondWindow') {
    if (companion) return companion.close()
    try {
      companion = secondScreen({
        api,
        icons,
        allMinutes: (name, redraw) => profileHistory(catalog, name, Infinity, redraw, 60, time.id),
        focused,
        tapeFor,
        current: () => time,
        getMain: () => charts[viewKey()],
        linkChanged: screenLink,
        action,
        visibilityChanged: pauseIfHidden,
        available: () => !loading && !modal.open && !$('#reflection') && $('#dashboard').hidden,
        status: () => ({ playing, undo: undo.length, redo: redo.length }),
        detached() {
          companion = null
          grind?.attach(null)
          pauseIfHidden()
          chrome()
        },
      })
      grind?.attach(companion.doc)
      chrome()
    } catch (e) {
      show(e.message)
    }
    return
  }
  if (k.startsWith('layout-')) {
    const name = k.slice(7)
    chooseWorkspace(s, name)
    showBoth = !!s.both
    selected = null
    if (name === 'auction') panel = 'flow'
    layout()
    save()
    return
  }
  if (k.startsWith('sync-')) {
    const key = k.slice(5)
    s[key] = s[key] === false
    if (s[key]) alignCharts()
    refresh()
    save()
    return
  }
  if (k === 'customJumps') return editJumps(s, { dialog, modal, save, esc })
  if (k.startsWith('goto-')) return goToSession(k.slice(5))
  if (k.startsWith('magnet-')) {
    s.magnet = Number(k.slice(7))
    s.snap = !!s.magnet
    chrome()
    save()
    return
  }
  if (k.startsWith('layerHide-') || k.startsWith('layerLock-')) {
    const i = +k.split('-')[1],
      flag = k.startsWith('layerHide') ? 'hidden' : 'fixed'
    history()
    const d = s.drawings[i]
    s.drawings[i] = linkPlanEdit(d, { ...d, [flag]: !d[flag] })
    if (i === selected && isPosition(d.type))
      selectDrawing(flag === 'hidden' ? null : i, planSelection?.detached)
    chrome()
    render()
    save()
    return
  }
  if (k === 'draw-selectBar') pause()
  if (k.startsWith('draw-')) return selectTool(k.slice(5))
  if (k.startsWith('tf-')) return changeFrame(+k.slice(3))
  if (k.startsWith('zone-')) {
    s.zone = k.slice(5)
    modal.close()
    layout()
    save()
    return
  }
  if (k.startsWith('style-')) {
    focused().candleStyle = k.slice(6)
    modal.close()
    layout()
    save()
    return
  }
  if (k.startsWith('select-')) {
    const i = +k.slice(7),
      sym = s.drawings[i].symbol
    if (tool !== 'cursor') selectTool('cursor')
    if (!showBoth && active() !== sym) {
      if (multi(s)) chooseWorkspace(s, 'single')
      s.active = sym
      layout()
    }
    api.activate(sym)
    api.select(i)
    save()
    return
  }
  if (k === 'order') {
    setOrder(!orderUI, orderSource)
    chrome()
    return
  }
  if (['challenge', 'layers', 'trades', 'flow', 'news', 'closeSide', 'panel'].includes(k)) {
    if (
      orderUI &&
      !$('#orderPanel').classList.contains('order-floating') &&
      !$('#panel').offsetWidth
    ) {
      setOrder(false)
      panel = ''
    }
    panel =
      k === 'closeSide' || panel === k || (k === 'panel' && panel)
        ? ''
        : k === 'panel'
          ? 'challenge'
          : k
    if (panel === 'flow') {
      const symbol = active()
      const view = focused()
      view.orderFlow ??= {}
      view.orderFlow[symbol] ??= liveOptions(symbol)
      view.hideStudies = false
      if (isProfile(s.drawings[selected]?.type)) selected = null
      save()
    }
    side()
    chrome()
    return
  }
  switch (k) {
    case 'beginnerTour':
      return beginnerTour(anchor, !!s)
    case 'dismiss':
      modal.close()
      return
    case 'journal':
      return sessions('Journal')
    case 'sessions':
      sessions()
      return
    case 'new':
      newSession()
      return
    case 'editEnd':
      return editEnd()
    case 'seek':
      jump()
      return
    case 'about':
      about()
      return
    case 'back': {
      const before =
        playbackMode(s) === 'updates'
          ? now()
          : bucket(now(), s.step || focused().tf[active()], active())
      const i = lower(time.times, before) - 1
      if (i >= 0) seek(i)
      else if (before > 86400 * [...time.days.keys()][0]) {
        pause()
        windowAt(catalog, s.source, before - 86400, s.endAt)
          .then((tape) => {
            const j = lower(tape.times, before) - 1
            if (j >= 0) askSeek(tape, j)
          })
          .catch((e) => show(e.message))
      }
      return
    }
    case 'nextOpen':
      return chooseDate(true)
    case 'selectDate':
      return chooseDate()
    case 'keepAccount': {
      const { tape, i } = destination
      modal.close()
      destination = null
      return jumpKeepingAccount(tape, i)
    }
    case 'confirmSeek': {
      modal.close()
      const { tape, i, branch } = destination
      destination = null
      if (!branch) {
        advance(i)
        return
      }
      const next = structuredClone(s)
      next.id = crypto.randomUUID()
      next.at = tape.times[i]
      next.startAt = next.at
      next.name = branchTitle(s.name, next.at < now(), db.items)
      // A replay branch starts a fresh evaluation, never a cloned funded wallet.
      const contract = s.account.r.prop
      next.account = account(
        contract ? restartRules(s.account.r, next.source, next.at) : s.account.r,
      )
      if (contract) {
        delete next.previousAttempt
        next.name =
          contract.size + (funded(next.account) ? 'K funded · ' : 'K evaluation · ') + date(next.at)
      }
      delete next.fadedSetups
      delete next.positionPlans
      load(next, tape).catch((e) => show(e.message))
      return
    }
    case 'play':
      playing ? pause() : play()
      return
    case 'next':
    case 'skip':
      pause()
      ensureAhead()
        .then(() => forward(k === 'next' ? 1 : 10))
        .catch((e) => show(e.message))
      return
    case 'capture':
      window.webkit.messageHandlers.studio.postMessage('capture')
      return
    case 'fullscreen':
      window.webkit.messageHandlers.studio.postMessage('fullscreen')
      return
    case 'timezone':
      return dialog(
        'Chart time zone',
        '<p class="sub">Intraday chart labels and replay clock. Daily candles, order records, and the date picker stay on ' +
          sourceZone(active()) +
          '.</p>' +
          Object.entries(zones)
            .map(
              ([id, name]) =>
                '<button class="entry" data-do="zone-' +
                id +
                '"><span>' +
                name.replace('_', ' ') +
                '</span><b>' +
                clock(displayTime(now() + s.base - 1, id, 1, active())) +
                ((s.zone || sourceZone(active())) === id ? ' ✓' : '') +
                '</b></button>',
            )
            .join(''),
      )
    case 'privacy':
      s.hidePL = !s.hidePL
      break
    case 'link':
      if (multi(s)) toggleViewLink(s)
      else linkFrames(s, s.linkFrames === false)
      render(true)
      chrome()
      save()
      show(linkOn() ? 'Timeframes linked' : 'Independent timeframes')
      return
    case 'scripts':
    case 'settings':
    case 'style':
    case 'indicators':
      return optionsDialog(k)
    case 'fit':
      delete s.drawingBarPosition
      delete s.favoritesPosition
      delete s.transportPosition
      delete s.panelWidth
      $('#panel').style.width = ''
      s.split = 0.708
      delete s.multiTransportPosition
      delete s.multiDocked
      delete s.viewSplit
      delete s.docked
      modal.close()
      layout()
      save()
      return
    case 'showLayers':
      if (panel !== 'layers') action('layers')
      else {
        side()
        chrome()
      }
      return
    case 'editShape':
      return drawingSettings(selected)
    case 'fills':
      s.hideFills = !s.hideFills
      modal.close()
      break
    case 'favorites':
      if (multi(s)) s.multiFavorites = !s.multiFavorites
      else s.noFavorites = !s.noFavorites
      modal.close()
      break
    case 'dock':
      s[dockField()] = !transportDocked()
      break
    case 'research':
      focused().research = focused().research === false
      modal.close()
      layout()
      save()
      return
    case 'dark':
      s.dark = !s.dark
      modal.close()
      layout()
      save()
      return
    case 'clearDrawings':
      dialog(
        'Remove unlocked drawings?',
        '<p>Both charts in this session are affected. Locked drawings stay. You can undo this change with ⌘Z.</p><div class="row"><button data-do="dismiss" class="muted wide">Cancel</button><button data-do="confirmClear" class="sell wide">Remove drawings</button></div>',
      )
      return
    case 'confirmClear':
      modal.close()
      history()
      for (const d of s.drawings) if (!d.fixed) retainAnchors(s, d)
      s.drawings = s.drawings.filter((d) => d.fixed)
      selected = null
      break
    case 'hide':
    case 'hideAll':
      if (k === 'hideAll') s.hide = focused().hideStudies = !(s.hide && focused().hideStudies)
      else s.hide = !s.hide
      clearDrawingInteraction()
      break
    case 'snap':
      s.snap = !s.snap
      if (!s.snap) {
        s.previousMagnet = s.magnet
        s.magnet = 0
      } else s.magnet = s.previousMagnet || 1
      break
    case 'hideStudies':
      focused().hideStudies = !focused().hideStudies
      modal.close()
      break
    case 'stay':
      s[k] = !s[k]
      modal.close()
      break
    case 'undo':
      if (undo.length) {
        redo.push(s.drawings)
        s.drawings = restoreDrawings(s.drawings, undo.pop())
        syncPlans(s, feeds, now())
        selected = null
      }
      break
    case 'redo':
      if (redo.length) {
        undo.push(s.drawings)
        s.drawings = restoreDrawings(s.drawings, redo.pop())
        syncPlans(s, feeds, now())
        selected = null
      }
      break
    case 'delete':
      if (selected == null) {
        show('Select a drawing first.')
        return
      }
      if (s.drawings[selected]?.fixed) {
        show('Unlock this drawing before deleting it.')
        return
      }
      history()
      retainAnchors(s, s.drawings[selected])
      s.drawings.splice(selected, 1)
      selected = null
      break

    case 'partials':
      return partialExits()
    case 'bracket': {
      const p = s.account.open || s.account.pending
      if (!p || p.exitNext) return
      const { entry, stop, target } = levelsFor(p)
      if (entry == null) return show('Queued market order · cancel or advance replay.')
      const step = market(p.symbol).tick
      dialog(
        'Manage ' + p.symbol + ' · ' + formatPrice(p.symbol, mark(p.symbol)),
        (s.account.pending
          ? field(
              'workingPrice',
              p.limit != null ? 'Limit price' : 'Stop entry price',
              entry,
              step,
              step,
            )
          : '') +
          '<div class="row">' +
          field('stopPrice', 'Stop loss', stop || 0, 0, step) +
          field('takePrice', 'Take profit', target || 0, 0, step) +
          '</div><p class="sub">Use 0 to remove a level. A limit moved through market fills immediately.</p>' +
          (s.account.open
            ? '<button type="button" class="px-switch" data-do="partials">Partial exits · manage separately</button>'
            : '') +
          '<div id="error" class="fall"></div><button class="blue wide" data-do="updateBracket">Apply changes</button>',
      )
      return
    }
    case 'updateBracket':
      try {
        const p = s.account.open || s.account.pending
        if (!p || ![...modal.querySelectorAll('input')].every((input) => input.validity.valid))
          throw Error('Enter a valid price for each level.')
        reviseLevels(
          s.account,
          mark(p.symbol),
          {
            entry: p.entry ?? read('workingPrice'),
            stop: read('stopPrice'),
            target: read('takePrice'),
          },
          now(),
        )
        modal.close()
      } catch (e) {
        $('#error').textContent = e.message
        return
      }
      break
    case 'flatten':
      return orderAction('close', s.account.open || s.account.pending)
    default:
      return
  }
  chrome()
  render()
  save()
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]')
  if (b) action(b.dataset.do, b)
})
$('#leave').onclick = () => sessions()
$('#scrub').onpointerdown = pause
$('#scrub').oninput = (e) => {
  const n = +e.target.value
  $('#day').textContent = calendarLabel(time.dayList[calendarDay(n)] * 86400) + ' ' + clock(n)
}
$('#scrub').onchange = async (e) => {
  pause()
  const n = +e.target.value,
    d = time.dayList[calendarDay(n)]
  const [first, last] = time.days.get(d)
  const at = clamp(d * 86400 + (n % 86400), first, last)
  render()
  loading = true
  try {
    const tape = await source(s.source, at)
    const i = lower(tape.times, at)
    const previous = tape.times[i - 1]
    const j = i === tape.times.length || (i > 0 && at - previous < tape.times[i] - at) ? i - 1 : i
    if (calendarDay(tape.times[j]) !== d) throw Error('No shared trading time on that date.')
    askSeek(tape, j)
  } catch (e) {
    show(e.message)
  } finally {
    loading = false
  }
}
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    $('#reflection, #entryChart, #beginnerTour[open], #grindDialog[open], .micro-history[open]')
  )
    return
  if (e.key === 'Escape' && orderUI?.picking()) {
    e.preventDefault()
    orderUI.cancelPick()
    return
  }
  if (!flyout.hidden && e.key === 'Escape') {
    hideMenu()
    return
  }
  if (!$('#dashboard').hidden) {
    if (e.key === 'Escape' && !modal.open) hideSessions()
    return
  }
  if (modal.open || !s || e.target.isContentEditable || e.target.closest?.('input,textarea,select'))
    return
  const k = e.key.toLowerCase()
  const cmd = e.metaKey || e.ctrlKey
  if (
    ['Enter', ' '].includes(e.key) &&
    e.target.matches?.('button:focus-visible,summary:focus-visible')
  )
    return
  const current = s.drawings[selected]
  if (current && !s.hide && visibleAt(current, focused().tf[current.symbol]) && tool === 'cursor') {
    if (cmd && k === 'd') {
      e.preventDefault()
      api.commit(duplicateDrawing(current))
      return
    }
    if (startsLabel(e, current)) {
      e.preventDefault()
      api.editText(selected, k === 'f2' ? undefined : e.key)
      return
    }
  }
  if (!cmd && !e.altKey && !e.repeat && k === 'j' && tool === 'cursor' && !orderUI?.picking()) {
    e.preventDefault()
    charts[viewKey()]?.journalShortcut()
    return
  }
  if (!loading && !orderUI?.picking() && flyout.hidden && startsInterval(e)) {
    return intervalInput(e, {
      minimum: frameMinimum(),
      apply: changeFrame,
    })
  }
  if (e.altKey && !cmd) {
    const shortcut = {
      KeyT: 'line',
      KeyH: 'horizontal',
      KeyV: 'vertical',
      KeyR: 'rect',
      KeyF: 'fib',
    }[e.code]
    if (shortcut) {
      e.preventDefault()
      selectTool(shortcut)
      return
    }
  }
  if (
    current &&
    (s.hide || !visibleAt(current, focused().tf[current.symbol])) &&
    ['delete', 'backspace'].includes(k)
  )
    return
  if (!cmd && !e.altKey && !e.shiftKey && !e.repeat && shortcuts[k] && tool === 'cursor') {
    e.preventDefault()
    action('goto-' + shortcuts[k])
    return
  }
  const map = {
    ' ': 'play',
    arrowright: e.shiftKey ? 'skip' : 'next',
    arrowleft: 'back',
    escape: 'draw-cursor',
    t: 'draw-line',
    h: 'draw-horizontal',
    v: 'draw-vertical',
    r: 'draw-rect',
    f: 'draw-fib',
    backspace: 'delete',
    delete: 'delete',
    enter: 'editShape',
  }
  const act = cmd ? (k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : null) : map[k]
  if (act) {
    e.preventDefault()
    action(act)
  }
})
function pauseIfHidden() {
  if (document.hidden && !companion?.visible()) pause()
}
document.addEventListener('visibilitychange', pauseIfHidden)
const defaultStart = Date.parse('2026-12-07T09:29:00Z') / 1000
const historyWarning =
  'Could not open local price history. Check ReplayArchive and any overlapping CSV markets, then reopen Toptick. Your saved sessions are unchanged.'
function readOnlyStartup(message) {
  db = null
  $('main').inert = $('header').inert = true
  $('#saved').textContent = 'Read-only'
  const root = $('#startup')
  root.setAttribute('role', 'alert')
  root.textContent = 'Read-only · ' + message
}
async function init() {
  try {
    db = restoreDatabase()
  } catch {
    db = null
  }
  if (!db)
    return readOnlyStartup(
      'Could not open your saved sessions. Check access to sessions.json and previous.json, then reopen Toptick. Both files are unchanged.',
    )
  try {
    applyAppearance(db.dashboard)
    catalog = await catalogue(() => {
      marketState.personal = personalHistory = true
    })
  } catch {
    return readOnlyStartup(historyWarning)
  }
  if (weeklyBridge) {
    if (
      personalHistory &&
      [...db.items, ...(db.deleted ?? []).map((row) => row.item)].some((item) =>
        practice(item?.source),
      )
    )
      addPractice(catalog)
    await updates.check('load')
    if (updates.ticks) {
      micros = microHistory({
        bridge: window.webkit.messageHandlers.lseTicks,
        index: catalog,
        ticks: updates.ticks,
        otherDownload: () => updates.state().busy || !!marketState.busy,
        persist: (plan) => {
          if (plan) db.microPlan = plan
          else delete db.microPlan
          save()
        },
        notify: (symbol) => {
          for (const id of [symbol + '-lse-1', 'pair-lse-1']) {
            if ($('#create #source') && available(catalog, id).size) updateSourceOption(id)
          }
        },
      })
      await micros.init(db.microPlan)
    }
    // A missing optional ES cache must never prevent an offline launch.
    try {
      await cloudMarket('ES', 'load')
    } catch {
      marketState.note = 'ES minutes unavailable. Retry from Settings.'
      marketState.symbol = 'ES'
    }
    const auto = () => checkWeekly('auto')
    setInterval(auto, 15 * 60 * 1000)
    window.addEventListener('focus', auto)
    auto()
  }
  await restoreTapes()
  grind = mountGrind({
    db,
    save: persistDatabase,
    session: () => (!loading && $('#dashboard').hidden ? s?.id : null),
    pause,
  })
  // Only a genuinely empty store has no last field. An empty string means
  // the user left the replay library without an active session.
  if (db.last === undefined && personalHistory) {
    sessions()
    $('#startup')?.remove()
    if (historyAction() && !Object.values(catalog).some((entry) => entry.replayArchive))
      choosePersonalHistory('classic')
    return
  }
  if (db.last === undefined) {
    let tape
    try {
      tape = await windowAt(catalog, 'pair-60', defaultStart)
    } catch {
      return readOnlyStartup(historyWarning)
    }
    const start = Math.min(tape.times.at(-1), defaultStart)
    return load(makeSession('pair-60', start), tape)
  }
  if (db.last === '') {
    sessions()
    $('#startup')?.remove()
    return
  }
  const current = db.items.find((d) => d.id === db.last)
  try {
    if (available(catalog, current.source).has(calendarDay(current.at))) {
      await load(current)
      return
    }
  } catch {
    s = time = null
    feeds = {}
  }
  sessions()
  $('#startup')?.remove()
  if (microLSE(current.source))
    show('Saved LSE replay kept. Download its week again in Settings → Updates.')
  else if (current.source.startsWith('NQ-') || current.source === 'ES-60')
    show(
      'Saved ' + current.active + ' session kept. Check Market Data Updates in Settings → Markets.',
    )
  else
    dialog(
      'Could not open the saved replay',
      '<p>Your session is unchanged. Open it again to retry. If price history remains unavailable, repair or reinstall Toptick.</p><button class="wide" data-do="dismiss">View sessions</button>',
    )
}
init()
  .then(() => {
    if (!$('#startup')) return window.toptickNative?.studio?.('started')
  })
  .catch((e) => {
    if ($('#startup')) $('#startup').textContent = e.message
    window.webkit?.messageHandlers.diagnostic.postMessage('FAIL startup ' + e + ' ' + e.stack)
    console.error(e)
  })
window.addEventListener('focus', () => {
  if (s && !loading) refresh()
})
