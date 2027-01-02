import {
  createElement,
  Undo2,
  Redo2,
  Trash2,
  PaintBucket,
  Settings,
  ChartCandlestick,
  SkipBack,
  RotateCcw,
  Plus,
  Minus,
  Link2,
  Play,
  Pause,
  StepForward,
  FastForward,
  Lock,
  LockOpen,
  Pencil,
  ChevronDown,
} from 'lucide'
import { createContextMenu } from './context-menu.js'
import { bindPopovers, closePopover } from './inspector.js'
import { comparison } from './structure.js'
import { mount, label } from './chart.js'
import { displayTime } from './chart-time.js'
import { clock, date } from './engine.js'
import { intervalInput } from './interval-input.js'
import { intervalBar, renderIntervalBar } from './interval-picker.js'
import { sourceZone } from './markets.js'
import { visibleProfiles } from './study-options.js'
import { liveOptions } from './live-flow.js'
import { toolMenu } from './toolbox.js'
import { editLabel } from './drawing-ui.js'
import { appearance, labelable, startsLabel, visibleAt } from './drawing-style.js'
import { paletteFor } from './preferences.js'
import { duplicateDrawing } from './geometry.js'

const icon = (node) =>
  createElement(node, {
    width: 18,
    height: 18,
    'stroke-width': 1.65,
    'aria-hidden': true,
  }).outerHTML
const button = (key, title, glyph) =>
  `<button data-screen="${key}" aria-label="${title}" title="${title}">${typeof glyph === 'string' ? glyph : icon(glyph)}</button>`
const shortcuts = { t: 'line', h: 'horizontal', v: 'vertical', f: 'fib', r: 'rect' }
const select = (name, title, options = '') =>
  `<label class="screen-picker"><select data-picker="${name}" aria-label="${title}" title="${title}">${options}</select>${icon(ChevronDown)}</label>`
function toolbar() {
  return `<header></header>
  <main>
  <nav id="tools" aria-label="Drawing tools"></nav>
  <section id="workspace">
  <div id="top" class="screen-head">
    <strong></strong>
    ${select('mode', 'Synced studies', '<option value="mirror">Main chart</option><option value="clean">Price only</option><option value="smt">SMT divergence</option><option value="vwap">VWAP + volume</option><option value="profile">VP + TPO</option><option value="delta">VWAP + delta</option>')}
    ${intervalBar(true)}
    ${button('link', 'Link pan and zoom across windows', icon(Link2) + '<span>Link</span>')}
    ${button('match', 'Match main chart and interval', 'Match main')}
    <i class="sep"></i>
    ${button('style', 'Chart type', ChartCandlestick)}
    <div class="study-actions"></div>
    ${button('undo', 'Undo drawing · ⌘Z', Undo2)}${button('redo', 'Redo drawing · ⇧⌘Z', Redo2)}
    <div class="grow"></div>
    <div class="screen-zoom">
      ${button('out', 'Zoom out · −', Minus)}${button('in', 'Zoom in · +', Plus)}
      ${button('reset', 'Reset zoom and return to replay', RotateCcw)}
    </div>
    ${button('dark', 'Switch chart theme', PaintBucket)}${button('settings', 'Chart settings', Settings)}
  </div>
  <div class="review-plot" id="charts"></div>
  <div id="favorites" class="floating" role="toolbar" aria-label="Favorite drawings"></div>
    <div class="screen-edit" hidden>
      <i></i><input aria-label="Line color" title="Line color" type="color">
      ${button('middle', 'Dashed 50% line', '50%')}${button('text', 'Edit label · F2', Pencil)}
      ${button('lock', 'Lock drawing', LockOpen)}${button('delete', 'Delete drawing', Trash2)}
    </div>
  <div class="screen-replay" role="toolbar" aria-label="Shared replay">
    ${button('draw-selectBar', 'Select bar to rewind', SkipBack)}<i></i>
    ${button('play', 'Play or pause · Space', Play)}
    ${button('next', 'Next replay step · →', StepForward)}
    ${button('skip', 'Advance 10 steps · ⇧→', FastForward)}
    <i></i>${select('pace', 'Replay mode')}${select('speed', 'Replay speed')}${select('step', 'Replay step')}
  </div>
  <footer></footer>
  </section>
  </main>
  <div id="toolMenu" hidden></div>`
}

// The detached chart owns only its view and drawing gesture. Every durable edit and
// replay command goes through the opener's undo history, clock and save path.
export function secondScreen({
  api,
  focused,
  current,
  getMain,
  linkChanged,
  detached,
  tapeFor,
  action,
  visibilityChanged,
  available,
  status,
  icons,
  allMinutes,
}) {
  const w = window.open('about:blank', '_blank')
  if (!w) throw Error('The synced window could not open. Try Side by side in Screens.')
  const doc = w.document
  doc.title = 'Toptick · Synced chart'
  const style = doc.createElement('link')
  style.rel = 'stylesheet'
  style.href = document.querySelector('link[rel=stylesheet]').href
  doc.head.append(style)
  doc.body.className = 'screen-two'
  doc.body.innerHTML = toolbar()
  const $ = (q) => doc.querySelector(q)
  const byId = (id) => document.getElementById(id)
  const copy = (target, source) =>
    target.replaceChildren(...Array.from(source.childNodes, (node) => doc.importNode(node, true)))
  copy($('header'), document.querySelector('header'))
  copy($('footer'), document.querySelector('footer'))
  $('#leave').remove()
  const clockField = doc.createElement('output')
  clockField.id = 'jump'
  $('#jump').replaceWith(clockField)
  const menu = $('#toolMenu')
  const popup = createContextMenu(doc)
  bindPopovers(doc)
  const buttons = Object.fromEntries(
    [...doc.querySelectorAll('[data-screen]')].map((b) => [b.dataset.screen, b]),
  )
  const pickers = Object.fromEntries(
    [...doc.querySelectorAll('[data-picker]')].map((b) => [b.dataset.picker, b]),
  )
  const { interval, mode } = pickers
  const root = $('.review-plot')
  const color = $('input[type=color]')
  const replaySources = {}
  let chart,
    state,
    symbol,
    tape,
    session,
    disposed = false,
    tool = 'cursor',
    linked = false,
    pane,
    mainRail,
    mainStudies,
    following = true
  const pressed = (key, on) => buttons[key].setAttribute('aria-pressed', String(!!on))
  const selected = () => {
    const d = state?.drawings[api.selected()]
    return d && !state.hide && d.symbol === symbol && visibleAt(d, state.tf[symbol]) ? d : null
  }
  function controls() {
    if (disposed || w.closed || !state) return
    const { playing, undo, redo } = status()
    const d = selected()
    $('.screen-edit').hidden = !d
    if (d) {
      buttons.middle.hidden = d.type !== 'rect'
      pressed('middle', d.middle)
      buttons.text.hidden = !labelable(d.type)
      buttons.text.disabled =
        buttons.middle.disabled =
        buttons.delete.disabled =
        color.disabled =
          !!d.fixed
      color.value = appearance(d, paletteFor(state)).color
      const title = d.fixed ? 'Unlock drawing' : 'Lock drawing'
      if (buttons.lock.title !== title) {
        buttons.lock.setAttribute('aria-label', (buttons.lock.title = title))
        buttons.lock.innerHTML = icon(d.fixed ? Lock : LockOpen)
      }
      pressed('lock', d.fixed)
    }
    if (mainRail !== byId('tools').firstChild) {
      mainRail = byId('tools').firstChild
      for (const id of ['tools', 'favorites']) copy($('#' + id), byId(id))
      $('#favorites').hidden = byId('favorites').hidden
      $('#favorites .grip')?.remove()
      for (const el of doc.querySelectorAll('[data-do^="draw-"]')) el.dataset.screen = el.dataset.do
      $('#sessionTitle').textContent = byId('sessionTitle').textContent
    }
    if (mainStudies !== byId('indicators')) {
      mainStudies = byId('indicators')
      $('.study-actions').replaceChildren(
        ...['indicators', 'flowButton'].map((id) => doc.importNode(byId(id), true)),
      )
    }
    for (const el of doc.querySelectorAll('[data-screen^="draw-"]')) {
      const current = el.dataset.screen === 'draw-' + tool
      el.classList.toggle('active', current)
      el.setAttribute('aria-pressed', String(current))
    }
    $('#favorites').classList.toggle('editing', !!d)
    pressed('match', following && mode.value === 'mirror')
    pressed('link', linked)
    const linkLabel = linked ? 'Unlink pan and zoom' : 'Link pan and zoom across windows'
    if (buttons.link.title !== linkLabel) {
      buttons.link.title = linkLabel
      buttons.link.setAttribute('aria-label', linkLabel)
      buttons.link.querySelector('span').textContent = linked ? 'Linked' : 'Link'
    }
    buttons.undo.disabled = !undo
    buttons.redo.disabled = !redo
    if (buttons.play.getAttribute('aria-pressed') !== String(playing)) {
      pressed('play', playing)
      buttons.play.innerHTML = icon(playing ? Pause : Play)
      buttons.play.title = playing ? 'Pause replay · Space' : 'Play replay · Space'
      buttons.play.setAttribute('aria-label', buttons.play.title)
    }
    for (const k of ['pace', 'speed', 'step']) {
      const field = pickers[k],
        source = document.getElementById(k)
      if (!source) continue
      if (replaySources[k] !== source) {
        replaySources[k] = source
        field.innerHTML = source.innerHTML
        if (k === 'step') field.options[0].textContent = 'Bar · ' + label(focused().tf[api.focus()])
      }
      field.value = source.value
      field.parentElement.hidden = source.hidden
    }
  }
  function setTool(k) {
    if (state.hide && k !== 'cursor' && k !== 'measure' && k !== 'selectBar') action('hide')
    chart?.cancel()
    tool = k
    api.select(null)
    controls()
  }
  function editText(index, seed) {
    const drawing = state.drawings[index]
    if (!drawing || !available()) return
    editLabel({ drawing, index, s: state, api: draw, chart, pause: api.pause, seed })
  }
  // The secondary document has no native bridge or independent save path.
  function focusMain() {
    window.webkit?.messageHandlers?.studio?.postMessage('focusMain')
    window.focus()
  }
  const draw = {
    ...api,
    allMinutes,
    ticket: (name, preview) => {
      if (!available()) return
      focusMain()
      api.ticket(name, preview, state)
    },
    orderAction: (name, position, values) => {
      if (available()) api.orderAction(name, position, values, state)
    },
    openJournal: (drawing, index, fade = false) => {
      if (!available()) return
      focusMain()
      api.openJournal(drawing, index, fade, state)
    },
    studyDialog: (...args) => {
      focusMain()
      return api.studyDialog(...args)
    },
    seek: (...args) => {
      if (!available()) return
      setTool('cursor')
      focusMain()
      return api.seek(...args)
    },
    editDrawings: true,
    detached: true,
    state: () => state,
    days: () => tape.days,
    flowSpace: () => {
      const o = !state.hideStudies && visibleProfiles(state, symbol)
      return o && (o.placement === 'right' || (o.vp && o.tpo)) ? o.width : 0
    },
    focus: () => symbol,
    activate: () => {},
    align: () => {
      if (linked) api.align()
    },
    range: (_, range) => {
      if (!linked && following) {
        following = false
        pressed('match', false)
      }
      if (linked) api.range('second', range)
    },
    sync: (_, t) => api.sync('second', t),
    tool: () => tool,
    select: (i) => {
      if (available()) api.select(i, true)
    },
    deselect: () => setTool('cursor'),
    edit(index) {
      if (!available()) return
      focusMain()
      api.edit(index)
    },
    editText,
    contextMenu(input) {
      if (!available()) return
      api.contextMenu(input, popup, draw, (k) => {
        if (['settings', 'indicators', 'showLayers', 'bracket'].includes(k)) focusMain()
        action(k)
      })
    },
    text(p, name, callout) {
      if (!available()) return
      const drawing = callout || {
        ...api.toolStyle('text'),
        type: 'text',
        symbol: name,
        a: p,
        b: p,
      }
      editLabel({ drawing, s: state, api: draw, chart, pause: api.pause })
    },
    commit(d, i) {
      if (disposed || !available() || api.state() !== session || d.symbol !== symbol) return
      if (!session.stay || i != null) tool = 'cursor'
      api.commit(d, i, false, true, state)
    },
  }
  function end() {
    if (disposed) return
    disposed = true
    closePopover()
    popup.close()
    doc.removeEventListener('visibilitychange', visibilityChanged)
    window.syncedScreenClosed = null
    chart?.destroy()
    api.sync('second', null)
    detached()
  }
  // The preset follows the main chart's inputs but has its own visibility and interval.
  function smtStudy(view) {
    const saved = view.indicators?.[symbol]?.find((item) => item?.type === 'smt')
    return { ...saved, type: 'smt', hidden: false, visibility: undefined }
  }
  function update(reset = false) {
    if (disposed) return
    if (w.closed) return end()
    const view = focused(),
      next = api.focus()
    const mirror = mode.value === 'mirror'
    const changed = !chart || session !== api.state() || symbol !== next
    if (changed) following = true
    const nextFrame = following ? view.tf[next] : Math.max(state.tf[next], view.base)
    const rebuild =
      changed ||
      tape !== current() ||
      pane !== view ||
      root.dataset.mode !== mode.value ||
      root.dataset.dark !== String(!!view.dark) ||
      (reset && mirror)
    if (rebuild) {
      popup.close()
      const prior = changed ? null : chart.rangeInfo(true)
      const tf = nextFrame
      pane = view
      if (changed) tool = 'cursor'
      symbol = next
      session = api.state()
      tape = current()
      chart?.destroy()
      const source = tapeFor(symbol)
      const peer = comparison(symbol)
      const paired = peer && api.feed(peer)?.length
      mode.querySelector('[value=smt]').disabled = !paired
      if (!paired && mode.value === 'smt') mode.value = 'clean'
      mode.querySelector('[value=delta]').disabled = !source
      if (!source && mode.value === 'delta') mode.value = 'clean'
      const profile = mode.value === 'profile',
        delta = mode.value === 'delta'
      const studies =
        mode.value === 'smt'
          ? [smtStudy(view)]
          : delta
            ? [{ type: 'vwap' }]
            : mode.value === 'vwap'
              ? [{ type: 'vwap' }, { type: 'volume' }]
              : []
      // Keep the editable studies, appearance, account and drawing references
      // on the focused pane. Only a detached interval belongs to this window.
      const localFrame = { [symbol]: tf }
      state = mirror
        ? new Proxy(view, {
            get(target, key) {
              return key === 'tf' ? localFrame : target[key]
            },
          })
        : {
            ...view,
            tf: { [symbol]: tf },
            active: symbol,
            quickTrade: false,
            linkRange: false,
            pine: {},
            orderFlow: profile ? { [symbol]: liveOptions(symbol, { hideManual: false }) } : {},
            tape: delta ? { ...view.tape, study: 'delta' } : {},
            research: false,
            chartStudies: {},
            indicators: { [symbol]: studies },
            volume: false,
            ema: false,
            hideStudies: mode.value === 'clean',
          }
      root.dataset.dark = String(!!view.dark)
      root.dataset.mode = mode.value
      $('.screen-head strong').textContent = symbol
      chart = mount(root, symbol, {
        ...draw,
        readOnly: !mirror,
        tape: mirror || delta ? source : null,
      })
      chart.update(true)
      if (linked) {
        chart.follow(getMain()?.rangeInfo(), true)
        if (prior?.price) chart.holdPrice(prior.price)
      } else if (prior && (prior.tf === tf || api.keepIntervalRange())) chart.follow(prior, true)
      else if (following) chart.follow(getMain()?.rangeInfo())
      showFrame()
      controls()
    } else {
      syncShared(view)
      if (state.tf[symbol] !== nextFrame) {
        state.tf[symbol] = nextFrame
        showFrame()
      }
      chart.update()
      if (reset) chart.previewAppearance(view)
    }
    // Privacy can change without any of the account values changing.
    const stats = $('#stats'),
      mainStats = byId('stats'),
      privacy = $('#privacy'),
      mainPrivacy = byId('privacy')
    if (stats.className !== mainStats.className) stats.className = mainStats.className
    if (privacy.title !== mainPrivacy.title) {
      privacy.title = mainPrivacy.title
      privacy.setAttribute('aria-label', mainPrivacy.title)
      copy(privacy, mainPrivacy)
    }
    if (stats.textContent !== mainStats.textContent) copy(stats, mainStats)
    $('#saved').textContent = byId('saved').textContent
    for (const id of ['day', 'timelineEnd', 'zone']) {
      const source = byId(id),
        field = $('#' + id)
      if (id === 'timelineEnd') {
        if (field.title !== source.title) {
          field.title = source.title
          field.setAttribute('aria-label', source.title)
          field.className = source.className
          field.querySelector('span').textContent = source.querySelector('span').textContent
        }
      } else {
        field.title = source.title
        if (field.textContent !== source.textContent) field.textContent = source.textContent
      }
    }
    $('.eth').textContent = document.querySelector('.eth').textContent
    const track = $('#scrub'),
      source = byId('scrub')
    if (!track.matches(':active')) {
      track.min = source.min
      track.max = source.max
      track.value = source.value
      track.style.setProperty('--pos', source.style.getPropertyValue('--pos'))
    }
    const now = displayTime(api.now() + view.base - 1, view.zone, 1, symbol)
    $('output').textContent =
      date(now) + '  ' + clock(now) + ' ' + (view.zone || sourceZone(symbol))
  }
  function syncShared(view) {
    if (mode.value === 'mirror') return
    if (mode.value === 'smt') state.indicators[symbol][0] = smtStudy(view)
    if (mode.value === 'delta') state.tape = { ...view.tape, study: 'delta' }
    for (const k of [
      'drawings',
      'hide',
      'hidePL',
      'hideFills',
      'account',
      'snap',
      'magnet',
      'stay',
      'candleStyle',
      'zone',
      'newsMarkers',
      'dataWicks',
      'dataWickMinutes',
      'newsImpacts',
      'newsImports',
      'countdown',
      'gapMarkers',
      'lastStyle',
      'rightBars',
      'zoomBothAxes',
      'fastDrawingPreview',
      'showWicks',
      'borders',
    ])
      state[k] = view[k]
  }
  function showFrame() {
    if (!disposed && !w.closed && state)
      renderIntervalBar(interval, state.tf[symbol], state.base, api, true)
  }
  function apply(tf, match = false) {
    following = match
    chart.cancel()
    state.tf[symbol] = Math.max(tf, state.base)
    if (!match) api.editIntervals('add', state.tf[symbol])
    showFrame()
    chart.update()
    controls()
    if (linked) chart.follow(getMain()?.rangeInfo(), true)
  }
  function toggleLink() {
    if (disposed || !available()) return
    linked = !linked
    chart.preserveRangeOnResize(linked)
    if (linked) chart.follow(getMain()?.rangeInfo(), true)
    else following = false
    controls()
    linkChanged(linked)
  }
  function command(k) {
    if (disposed || !available()) return
    const d = selected(),
      index = api.selected()
    if (k === 'draw-selectBar') api.pause()
    if (k.startsWith('draw-')) return setTool(k.slice(5))
    if (k === 'in' || k === 'out') {
      if (!linked) following = false
      controls()
      return chart.zoom(k === 'in' ? 1.35 : 1 / 1.35)
    }
    if (k === 'reset') {
      chart.resetView()
      if (!linked && mode.value === 'mirror') chart.follow(getMain()?.rangeInfo())
      return
    }
    if (k === 'match') {
      mode.value = 'mirror'
      following = true
      update()
      apply(focused().tf[symbol], true)
      return chart.follow(getMain()?.rangeInfo())
    }
    if (['settings', 'style', 'dark'].includes(k)) {
      if (k !== 'dark') focusMain()
      return action(k)
    }
    if (k === 'link') return toggleLink()
    if (['play', 'next', 'skip', 'snap', 'undo', 'redo'].includes(k)) {
      if (k === 'undo' || k === 'redo') chart.cancel()
      return action(k)
    }
    if (!d) return
    if (k === 'lock') return action('layerLock-' + index)
    if (k === 'duplicate') return draw.commit(duplicateDrawing(d))
    if (d.fixed) return
    if (k === 'delete') return action('delete')
    if (k === 'text') return editText(index)
    if (k === 'middle' && d.type === 'rect') draw.styleDrawing({ ...d, middle: !d.middle }, index)
    if (k === 'color') draw.styleDrawing({ ...d, color: color.value }, index)
  }
  for (const [k, b] of Object.entries(buttons))
    b.onclick = (e) => {
      if (e.detail) b.blur()
      command(k)
    }
  for (const field of Object.values(pickers)) field.addEventListener('change', () => field.blur())
  color.onchange = () => command('color')
  mode.onchange = () => update()
  interval.onchange = () => apply(Number(interval.value))
  function hideMenu() {
    menu.hidden = true
    menu.replaceChildren()
    delete menu.dataset.menu
  }
  doc.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#toolMenu,[data-do^="menu-"]')) hideMenu()
  })
  doc.addEventListener('click', (e) => {
    if (disposed || !available()) return
    const period = e.target.closest('[data-period]')
    if (period) return apply(Number(period.dataset.period))
    const b = e.target.closest('button[data-do]')
    if (!b) return
    const k = b.dataset.do
    if (k.startsWith('menu-')) {
      const key = k.slice(5)
      if (key === menu.dataset.menu) return hideMenu()
      const box = b.getBoundingClientRect()
      const glyph = (name) =>
        icon(icons[name.replace(/(^|-)(.)/g, (_, dash, c) => c.toUpperCase())])
      menu.innerHTML = toolMenu(key, state, tool, glyph)
      menu.querySelectorAll('.pin,[data-do=capture]').forEach((node) => node.remove())
      menu.dataset.menu = key
      menu.hidden = false
      menu.style.left =
        Math.max(4, Math.min(box.right + 4, w.innerWidth - menu.offsetWidth - 6)) + 'px'
      menu.style.top = Math.max(4, Math.min(box.top, w.innerHeight - menu.offsetHeight - 6)) + 'px'
      return
    }
    hideMenu()
    if (k.startsWith('draw-') || k === 'delete') return command(k)
    if (['flow', 'indicators'].includes(k) && mode.value !== 'mirror') {
      mode.value = 'mirror'
      update()
    }
    if (
      [
        'order',
        'sessions',
        'flow',
        'indicators',
        'editEnd',
        'seek',
        'timezone',
        'clearDrawings',
      ].includes(k)
    )
      focusMain()
    action(k, b, state)
    controls()
  })
  const track = $('#scrub')
  track.onpointerdown = api.pause
  track.oninput = () => {
    if (!available()) return
    const source = byId('scrub')
    source.value = track.value
    source.dispatchEvent(new Event('input'))
    $('#day').textContent = byId('day').textContent
  }
  track.onchange = () => {
    if (!available()) return
    focusMain()
    byId('scrub').value = track.value
    byId('scrub').dispatchEvent(new Event('change'))
  }
  for (const k of ['pace', 'speed', 'step'])
    pickers[k].onchange = () => {
      if (!available()) return
      const field = document.getElementById(k)
      field.value = pickers[k].value
      field.dispatchEvent(new Event('change', { bubbles: true }))
    }
  doc.addEventListener('keydown', (e) => {
    if (
      disposed ||
      !state ||
      !available() ||
      e.defaultPrevented ||
      e.isComposing ||
      e.target.isContentEditable ||
      e.target.closest?.('input,textarea,select,dialog')
    )
      return
    if (
      e.target.matches?.('button:focus-visible,summary:focus-visible') &&
      ['Enter', ' '].includes(e.key)
    )
      return
    if (!menu.hidden && e.key === 'Escape') return hideMenu()
    const cmd = e.metaKey || e.ctrlKey,
      key = e.key.toLowerCase()
    if (tool === 'cursor' && startsLabel(e, selected())) {
      e.preventDefault()
      editText(api.selected(), key === 'f2' ? undefined : e.key)
      return
    }
    if (!cmd && !e.altKey && !e.repeat && key === 'j' && tool === 'cursor' && !api.orderPick()) {
      e.preventDefault()
      chart.journalShortcut()
      return
    }
    const shortcut = e.altKey
      ? Object.keys(shortcuts).find((k) => e.code === 'Key' + k.toUpperCase())
      : key
    const task = cmd
      ? key === 'z'
        ? e.shiftKey
          ? 'redo'
          : 'undo'
        : key === 'd'
          ? 'duplicate'
          : null
      : {
          ' ': 'play',
          arrowright: e.shiftKey ? 'skip' : 'next',
          escape: 'draw-cursor',
          backspace: 'delete',
          delete: 'delete',
          f2: 'text',
          enter: 'text',
          '+': 'in',
          '=': 'in',
          '-': 'out',
        }[key] ||
        (shortcuts[shortcut] && 'draw-' + shortcuts[shortcut])
    if (task) {
      e.preventDefault()
      if (!e.repeat || ['next', 'in', 'out'].includes(task)) command(task)
    } else if (!cmd && !e.altKey) intervalInput(e, { minimum: state.base, apply })
  })
  doc.addEventListener('visibilitychange', visibilityChanged)
  w.addEventListener('pagehide', end, { once: true })
  window.syncedScreenClosed = end
  try {
    update()
  } catch (error) {
    end()
    w.close()
    throw error
  }
  return {
    doc,
    update,
    cancelDrawing() {
      tool = 'cursor'
      chart?.cancel()
    },
    showFrame,
    controls,
    toggleLink,
    linked: () => linked,
    visible: () => !disposed && !w.closed && !doc.hidden,
    refresh() {
      if (disposed) return
      if (
        w.closed ||
        pane !== focused() ||
        symbol !== api.focus() ||
        session !== api.state() ||
        tape !== current()
      )
        return update()
      syncShared(focused())
      controls()
      chart.refresh()
    },
    fitPrice: () => chart?.fitPrice(),
    countdown: (elapsed) => chart?.countdown(elapsed),
    follow: (info) => {
      if (linked) chart?.follow(info, true)
    },
    sync: (t) => chart?.sync(t, false),
    close() {
      end()
      w.close()
    },
  }
}
