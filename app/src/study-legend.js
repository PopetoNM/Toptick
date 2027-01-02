import { createElement, Eye, EyeOff, Settings, Braces, Trash2, Ellipsis, ChevronUp } from 'lucide'
import { button, popover, closePopover } from './inspector.js'
import { getIndicators, removeIndicator, indicatorTitle, editIndicator } from './indicators.js'
import { isExtra } from './markets.js'
import { paletteFor } from './preferences.js'
import { liveOptions } from './live-flow.js'
import { flowChoices } from './flow-study.js'
import {
  researchNames,
  researchIds,
  removeResearch,
  visibleStudy,
  studyState,
} from './study-options.js'
import {
  colorField,
  lineSizes,
  numberField,
  sessionSettings,
  studySettings,
} from './study-settings.js'

const check = (key, title) => [key, title, 'check']
const width = ['width', 'Line width', lineSizes]

function researchSettings({ s, symbol, modal, changed, first }, id) {
  const state = studyState(s, symbol)
  const p = paletteFor(s)
  const defs = {
    session: {
      defaults: { previous: true, opening: true, color: p.accent, prior: p.axis },
      inputs: [
        check('previous', 'Previous session close'),
        check('opening', 'New York opening range · 09:30–10:00'),
      ],
      style: [colorField('color', 'Opening range'), colorField('prior', 'Previous close')],
    },
    extremes: {
      defaults: { high: true, low: true, up: p.gain, down: p.loss },
      inputs: [check('high', 'Session high'), check('low', 'Session low')],
      style: [colorField('up', 'Session high'), colorField('down', 'Session low')],
    },
    open: {
      defaults: { label: true, color: p.amber },
      inputs: [check('label', 'Show opening price label')],
      style: [colorField('color', 'Opening price')],
    },
    equal: {
      defaults: { lookback: 120, ticks: 1, color: p.accent },
      inputs: [
        numberField('lookback', 'Closed bars', 3, 1500),
        numberField('ticks', 'Tolerance (ticks)', 0, 100),
      ],
      style: [colorField('color', 'Equal highs / lows')],
    },
    po3: {
      defaults: { frame: 0, up: p.up, down: p.down },
      inputs: [
        [
          'frame',
          'Timeframe',
          {
            0: 'Automatic',
            60: '1 minute',
            900: '15 minutes',
            3600: '1 hour',
            14400: '4 hours',
            86400: 'Daily',
            604800: 'Weekly',
            2592000: 'Monthly',
          },
        ],
      ],
      style: [colorField('up', 'Up candle'), colorField('down', 'Down candle')],
      description: 'Uses the next larger interval if the selected timeframe is too short.',
    },
  }
  const spec = defs[id]
  studySettings({
    modal,
    first,
    title: researchNames(symbol)[id],
    ...spec,
    defaults: { ...spec.defaults, width: 1 },
    style: [...spec.style, width],
    values: { frame: s.po3Frame, ...state.options?.[id] },
    save(data) {
      ;(state.options ??= {})[id] = data
      changed()
    },
  })
}

function tapeSettings({ s, symbol, modal, changed, first }) {
  const state = studyState(s, symbol)
  const { accent, gain, loss } = paletteFor(s)
  const choices = flowChoices(s, symbol)
  studySettings({
    modal,
    first,
    title: 'Order flow',
    defaults: { study: 'cvd', accent, gain, loss, width: 2 },
    values: { ...state.flow, study: s.tape.study },
    inputs: [['study', 'Chart study', choices]],
    style: [
      colorField('accent', 'Study color'),
      ['width', 'Line width', lineSizes],
      colorField('gain', 'Buy / positive delta'),
      colorField('loss', 'Sell / negative delta'),
    ],
    save({ study, ...data }) {
      s.tape.study = study
      state.flow = { ...state.flow, ...data }
      changed()
    },
  })
}

function profileSettings({ s, symbol, modal, changed, first }, id, title) {
  const state = studyState(s, symbol)
  studySettings({
    modal,
    first,
    title,
    defaults: liveOptions(symbol),
    values: { ...s.orderFlow[symbol], ...state[id] },
    inputs: [
      numberField('area', 'Value area (%)', 1, 100),
      ...(id === 'tpo'
        ? [
            [
              'block',
              'Duration (min)',
              Object.fromEntries([1, 5, 10, 15, 20, 30, 60, 120, 240].map((n) => [n, n])),
            ],
          ]
        : []),
    ],
    style: [
      numberField('width', 'Width (%)', 5, 36),
      numberField('opacity', 'Opacity (%)', 5, 100),
      check('labels', 'Show profile labels'),
    ],
    description: 'Volume and TPO share profile layout and value area settings.',
    save({ visibility, ...data }) {
      Object.assign(s.orderFlow[symbol], data)
      state[id] = { ...state[id], visibility }
      changed()
    },
  })
}

function pineSettings({ s, symbol, modal, changed, first, pine }, item) {
  const state = studyState(s, symbol)
  const style = state.pine?.[item.id]
  const result = pine.get(item.id)?.original
  const defaults = { color: result?.plots[0]?.color.slice(0, 7) || '#4387ec', width: 0 }
  const values = { ...style }
  const fields = result?.inputs || []
  const inputs = fields.map((f) => {
    const { key, title, type, defval } = f
    defaults[key] = defval
    values[key] = item.inputs?.[key] ?? defval
    if (type === 'color') {
      defaults[key] = String(defval).slice(0, 7)
      values[key] = String(values[key]).slice(0, 7)
      return colorField(key, title)
    }
    const options = f.options?.length
      ? f.options
      : type === 'source'
        ? ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume', defval]
        : null
    if (options) return [key, title, Object.fromEntries(options.map((v) => [v, v]))]
    if (type === 'float' || type === 'int')
      return numberField(key, title, f.minval, f.maxval, f.step ?? (type === 'int' ? 1 : 'any'))
    return [key, title, type === 'bool' ? 'check' : 'optional', 2048]
  })
  defaults.override = false
  values.override = !!style?.color
  studySettings({
    modal,
    first,
    title: item.name,
    defaults,
    values,
    inputs,
    description: result
      ? inputs.length
        ? ''
        : 'This script declares no inputs.'
      : 'Show this study to load its script inputs, or open its source in Pine Editor.',
    style: [
      check('override', 'Override first plot color'),
      colorField('color', 'Plot color'),
      ['width', 'Line width', { 0: 'Script', ...lineSizes }],
    ],
    save({ visibility, override, color, width, ...data }) {
      if (result) {
        const inputs = {}
        for (const f of fields) {
          let value = data[f.key]
          if (f.type === 'color')
            value = value.toUpperCase() + String(item.inputs?.[f.key] ?? f.defval).slice(7)
          if (value !== f.defval) inputs[f.key] = value
        }
        item.inputs = inputs
      }
      ;(state.pine ??= {})[item.id] = { visibility, width, ...(override ? { color } : {}) }
      changed()
    },
  })
}

export function studyRows(ctx) {
  const { s, symbol, changed, api, pine } = ctx
  const state = studyState(s, symbol)
  const tf = s.tf[symbol]
  const names = researchNames(symbol)
  const rows = []
  function add(id, name, options, edit, toggle, remove, extra = {}) {
    const hidden = !!options?.hidden
    rows.push({
      id,
      name,
      hidden,
      filtered: !visibleStudy({ ...options, hidden: false }, tf),
      edit: (first) => edit({ ...ctx, first }),
      toggle: () => {
        toggle(!hidden)
        changed()
      },
      remove: () => {
        remove()
        changed()
      },
      ...extra,
    })
  }
  for (const id of researchIds(s, symbol)) {
    add(
      id,
      names[id],
      { ...state.options?.[id], hidden: state[id] === false },
      (ctx) => researchSettings(ctx, id),
      (hidden) => (state[id] = !hidden),
      () => removeResearch(s, symbol, id),
    )
  }
  if (state.sessions)
    add(
      'sessions',
      'Trading sessions',
      state.sessions,
      sessionSettings,
      (hidden) => (state.sessions.hidden = hidden),
      () => delete state.sessions,
      { filtered: tf >= 86400 || !visibleStudy({ visibility: state.sessions.visibility }, tf) },
    )
  const items = getIndicators(s, symbol)
  if (
    s.dataWicks === true &&
    !isExtra(symbol) &&
    s.newsMarkers !== false &&
    tf <= 3600 &&
    !items.some((i) => i.type === 'newsWick')
  ) {
    const off = () => {
      s.dataWicks = false
    }
    add('automatic-wick', 'Data Wick · latest', {}, () => api.chartSettings?.(), off, off)
  }
  const palette = paletteFor(s)
  items.forEach((item, index) => {
    const edit = (ctx) => editIndicator({ ...ctx, index })
    const status = visibleStudy(item, tf) ? ctx.indicators?.status(item) : ''
    function write(remove, hidden) {
      if (remove) removeIndicator(s, items, index)
      else items[index] = { ...item, hidden }
      ;(s.indicators ??= {})[symbol] = items
    }
    add(
      'indicator-' + index,
      [indicatorTitle(item, palette, symbol), status].filter(Boolean).join(' · '),
      item,
      edit,
      (hidden) => write(false, hidden),
      () => write(true),
      {
        pane: () => ctx.indicators?.paneFor?.(index),
        source: item.type === 'custom' ? () => edit(ctx) : undefined,
      },
    )
  })
  for (const item of s.pine?.[symbol] || []) {
    add(
      'pine-' + item.id,
      item.name,
      { ...state.pine?.[item.id], hidden: item.hidden },
      (ctx) => pineSettings(ctx, item),
      (hidden) => (item.hidden = hidden),
      () => {
        s.pine[symbol] = s.pine[symbol].filter((other) => other.id !== item.id)
        if (state.pine) delete state.pine[item.id]
      },
      {
        source: () => api.openPine(symbol, item.id),
        readout: pine.get(item.id)?.button,
        pane: () => pine.get(item.id)?.renderer?.paneElement(),
      },
    )
  }
  const tapeStudies = api.tape && flowChoices(s, symbol)
  if (tapeStudies && Object.hasOwn(tapeStudies, s.tape?.study))
    add(
      'flow',
      tapeStudies[s.tape.study],
      state.flow,
      tapeSettings,
      (hidden) => ((state.flow ??= {}).hidden = hidden),
      () => {
        s.tape.study = 'off'
        delete state.flow
      },
    )
  for (const [id, title] of [
    ['vp', 'Volume profile'],
    ['tpo', 'Time price opportunity'],
  ]) {
    if (s.orderFlow?.[symbol]?.[id])
      add(
        id,
        title,
        state[id],
        (ctx) => profileSettings(ctx, id, title),
        (hidden) => ((state[id] ??= {}).hidden = hidden),
        () => {
          s.orderFlow[symbol][id] = false
          delete state[id]
        },
      )
  }
  return rows
}

function control(key, label, icon) {
  const b = document.createElement('button')
  b.type = 'button'
  b.dataset.studyAction = key
  b.title = label
  b.setAttribute('aria-label', label)
  b.append(createElement(icon, { width: 15, height: 15, 'stroke-width': 1.65 }))
  return b
}

function studyRow(item) {
  const row = document.createElement('div')
  row.className = 'study-row'
  row.dataset.study = item.id
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', item.name)
  const off = item.hidden || item.filtered
  row.classList.toggle('is-muted', off)
  const name = document.createElement('span')
  name.className = 'study-name'
  if (item.readout) {
    name.classList.add('pine-legend')
    name.append(item.readout)
  } else {
    const title = button(item.name, () => row.querySelector('[data-study-action=settings]').click())
    title.title = item.name + ' · Settings'
    name.append(title)
  }
  row.append(name)
  row.append(
    control(
      'toggle',
      item.hidden ? 'Show' : item.filtered ? 'Hidden on this interval · Visibility' : 'Hide',
      off ? EyeOff : Eye,
    ),
  )
  row.append(control('settings', 'Settings', Settings))
  if (item.source) row.append(control('source', 'Source code', Braces))
  row.append(control('remove', 'Remove', Trash2), control('menu', 'More', Ellipsis))
  return row
}

export function mountStudyLegend(group, symbol, api, pine, indicators) {
  const s = api.state()
  const state = studyState(s, symbol)
  const ctx = {
    s,
    symbol,
    api,
    pine,
    indicators,
    modal: api.studyDialog,
    changed: api.studiesChanged,
  }
  const fold = control('fold', 'Collapse chart studies', ChevronUp)
  fold.className = 'fold'
  fold.append(document.createElement('span'))
  const list = document.createElement('div')
  list.className = 'study-rows'
  group.append(list, fold)
  const legend = group.closest('.legend')
  const observer = new group.ownerDocument.defaultView.ResizeObserver(position)
  let rows = [],
    nodes = [],
    panes = [],
    previous
  // Keep the original controls and event delegation. Lower rows sit outside
  // the scrolling overlay list so they can follow independently sized panes.
  function position() {
    if (group.hidden) return
    const next = rows.map((item) => item.pane?.())
    if (next.length !== panes.length || next.some((pane, i) => pane !== panes[i])) {
      observer.disconnect()
      panes = next
      nodes.forEach((node, i) => {
        const pane = panes[i]
        node.classList.toggle('pane-study', !!pane)
        if (pane) {
          observer.observe(pane)
          group.append(node)
        } else {
          node.style.removeProperty('top')
          node.style.removeProperty('left')
          list.append(node)
        }
      })
      reflect()
    }
    if (!panes.some(Boolean)) return
    const origin = legend.getBoundingClientRect()
    panes.forEach((pane, i) => {
      if (!pane) return
      const box = pane.getBoundingClientRect()
      nodes[i].style.top = box.top - origin.top + 3 + 'px'
      nodes[i].style.left = box.left - origin.left + 8 + 'px'
    })
  }
  function reflect() {
    group.hidden = !!s.hideStudies || !rows.length
    if (group.hidden) return
    const chart = group.closest('.chart')
    const count = list.childElementCount
    const compact =
      chart.classList.contains('short-price') ||
      chart.clientWidth < 430 ||
      (count > 5 && chart.clientWidth < 800)
    list.style.maxHeight = Math.max(48, Math.floor(chart.clientHeight * 0.52)) + 'px'
    const collapsed = state.collapsed ?? compact
    list.hidden = collapsed || !count
    fold.hidden = !count
    fold.setAttribute('aria-expanded', String(!collapsed))
    fold.title = (collapsed ? 'Expand' : 'Collapse') + ' chart studies'
    fold.setAttribute('aria-label', fold.title)
    fold.lastElementChild.textContent = count
  }
  function update() {
    const next = studyRows(ctx)
    const key = JSON.stringify(
      next.map(({ id, name, hidden, filtered, source }) => [id, name, hidden, filtered, !!source]),
    )
    const rebuild = previous !== key || next.some((item, i) => item.readout !== rows[i]?.readout)
    if (rebuild) {
      previous = key
      observer.disconnect()
      panes = []
      for (const node of nodes) node.remove()
      nodes = next.map(studyRow)
      list.replaceChildren(...nodes)
    }
    rows = next
    if (rebuild || group.hidden !== (!!s.hideStudies || !next.length)) reflect()
  }
  group.addEventListener('focusin', () => api.activate(symbol))
  group.addEventListener('contextmenu', (e) => {
    const menu = e.target.closest('.study-row')?.querySelector('[data-study-action=menu]')
    if (!menu) return
    e.preventDefault()
    e.stopPropagation()
    menu.click()
  })
  group.addEventListener('keydown', (e) => {
    if (['Enter', ' '].includes(e.key)) e.stopPropagation()
  })
  group.addEventListener('click', (e) => {
    const b = e.target.closest('[data-study-action]')
    if (!b) return
    api.activate(symbol)
    const collapse = () => {
      state.collapsed = !list.hidden
      reflect()
      api.save?.()
    }
    const action = b.dataset.studyAction
    if (action === 'fold') return collapse()
    const item = rows.find((item) => item.id === b.closest('[data-study]').dataset.study)
    if (!item) return
    const toggle = () => (item.filtered && !item.hidden ? item.edit('visibility') : item.toggle())
    if (action === 'toggle') toggle()
    else if (action === 'settings') item.edit('inputs')
    else if (action === 'source') item.source()
    else if (action === 'remove') item.remove()
    else if (action === 'menu')
      popover(b, (p) => {
        const entry = (name, action, icon) =>
          p.append(
            button(
              name,
              () => {
                closePopover()
                action()
              },
              icon,
            ),
          )
        entry('Settings', () => item.edit('inputs'), Settings)
        entry('Visibility', () => item.edit('visibility'), Eye)
        if (item.source) entry('Source code', item.source, Braces)
        if (!fold.hidden)
          entry(list.hidden ? 'Expand studies' : 'Collapse studies', collapse, ChevronUp)
        entry('Remove', item.remove, Trash2)
      })
  })
  return { reflect, update, position, destroy: () => observer.disconnect() }
}
