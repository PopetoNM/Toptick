import { appearance, filledShape, labelable, styled, styleOf, visibleAt } from './drawing-style.js'
import { button, choices, popover, templates, closePopover } from './inspector.js'
import { readableColor } from './contrast.js'
import { paletteFor } from './preferences.js'
import { isProfile, sessionTool } from './orderflow.js'
import { isPosition } from './geometry.js'

export const sizes = [8, 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 28, 32, 40, 48].map((n) => [
  n,
  n + ' px',
])
export const thickness = [1, 1.5, 2, 2.5, 3, 4, 5, 6].map((n) => [n, n + ' px'])
export const patterns = [
  ['solid', 'Solid'],
  ['dashed', 'Dashed'],
  ['dotted', 'Dotted'],
  ['long', 'Long dash'],
]
const colors = [
  '#ffffff',
  '#d6d6d6',
  '#9598a1',
  '#50535e',
  '#1e2025',
  '#000000',
  '#f23645',
  '#ff9800',
  '#ffeb3b',
  '#4caf50',
  '#089981',
  '#00bcd4',
  '#2962ff',
  '#673ab7',
  '#9c27b0',
  '#e91e63',
  '#388e3c',
  '#195b44',
]
function showColors(anchor, value, choose, opacity) {
  popover(anchor, (p) => {
    const grid = document.createElement('div')
    grid.className = 'color-grid'
    let alpha = opacity
    const set = (color) => {
      closePopover()
      choose(color, alpha)
    }
    for (const color of colors) {
      const swatch = button('', () => set(color))
      swatch.title = color
      swatch.setAttribute('aria-label', color)
      swatch.style.backgroundColor = color
      swatch.dataset.color = color
      swatch.classList.toggle('chosen', color === value)
      grid.append(swatch)
    }
    const custom = document.createElement('input')
    custom.type = 'color'
    custom.value = value
    custom.setAttribute('aria-label', 'Custom color')
    custom.onchange = () => set(custom.value)
    const row = document.createElement('label')
    row.append('Custom color', custom)
    p.append(grid, row)
    if (opacity != null) {
      const range = document.createElement('input')
      range.type = 'range'
      range.value = opacity
      range.setAttribute('aria-label', 'Fill opacity')
      const row = document.createElement('label')
      const val = document.createElement('span')
      val.textContent = opacity + '%'
      range.oninput = () => {
        alpha = +range.value
        val.textContent = alpha + '%'
      }
      range.onchange = () => set(value)
      row.append('Opacity', range, val)
      p.append(row)
    }
  })
}

export function drawingBar({ bar, s, db, index, api, action, grip, ic, movable, refreshIcons }) {
  const d = s.drawings[index]
  if (
    !d ||
    s.hide ||
    !visibleAt(d, s.tf[d.symbol]) ||
    api.tool() !== 'cursor' ||
    d.symbol !== s.active
  ) {
    bar.hidden = true
    bar.replaceChildren()
    return
  }
  const a = appearance(d, paletteFor(s))
  bar.hidden = false
  bar.innerHTML = grip
  const change = (props) => api.styleDrawing({ ...s.drawings[index], ...props }, index)
  function tool(key, name, icon, click, locked = true) {
    const b = button('', () => click(b))
    b.dataset.quick = key
    b.innerHTML = icon ? ic(icon) : ''
    b.title = name
    b.setAttribute('aria-label', name)
    b.disabled = d.fixed && locked
    bar.append(b)
    return b
  }
  function swatch(key, name, icon, opacityKey = key === 'fill' ? 'opacity' : null) {
    const b = tool(key, name, icon, (target) =>
      showColors(
        target,
        a[key],
        (v, opacity) => change({ [key]: v, ...(opacity == null ? {} : { [opacityKey]: opacity }) }),
        opacityKey ? a[opacityKey] : null,
      ),
    )
    b.style.setProperty('--swatch', a[key])
    b.className = 'swatch'
  }
  function list(key, name, options) {
    const b = tool(key, name, '', (target) =>
      choices(target, options, a[key], (value) => change({ [key]: value })),
    )
    if (key === 'dash') {
      b.innerHTML = '<i class="dash-preview"></i>'
      b.firstChild.style.borderTopStyle = a[key] === 'long' ? 'dashed' : a[key]
    } else b.textContent = a[key] + (key === 'weight' ? 'px' : '')
  }
  tool('templates', 'Templates', 'layout-grid', (target) =>
    templates(
      target,
      db,
      d.type,
      () => styleOf(d),
      (style) => api.styleDrawing(styled(s.drawings[index], style), index),
      api.toolStyle(d.type),
      api.save,
    ),
  )
  if (d.type !== 'text' && !isPosition(d.type)) swatch('color', 'Line color', 'pencil')
  if (filledShape(d.type)) swatch('fill', 'Background and opacity', 'paint-bucket')
  if (d.type === 'rect') {
    const middle = tool('middle', 'Dashed 50% line', '', () => change({ middle: !d.middle }))
    middle.textContent = '50%'
    middle.setAttribute('aria-pressed', String(!!d.middle))
    middle.classList.toggle('active', !!d.middle)
  }
  if (isPosition(d.type)) {
    swatch('textColor', 'Text color', 'type')
    swatch(
      'profitColor',
      'Profit background color',
      d.type === 'long' ? 'arrow-up' : 'arrow-down',
      'profitOpacity',
    )
    swatch(
      'riskColor',
      'Stop background color',
      d.type === 'long' ? 'arrow-down' : 'arrow-up',
      'riskOpacity',
    )
  }
  if (labelable(d.type)) {
    swatch('textColor', 'Text color', 'type')
    if (d.text || d.type === 'text') list('size', 'Text size', sizes)
  }
  if (d.type !== 'text' && !isPosition(d.type)) {
    list('weight', 'Line width', thickness)
    list('dash', 'Line style', patterns)
  }
  if (labelable(d.type))
    tool('text', d.text ? 'Edit text · F2' : 'Add text · F2', 'message-square', () =>
      api.editText(index),
    )
  if (isProfile(d.type) && !sessionTool(d.type))
    tool('follow', d.flow?.follow ? 'Pin original range' : 'Follow replay', 'clock-3', () =>
      change({ flow: { ...d.flow, follow: !d.flow?.follow } }),
    ).classList.toggle('active', !!d.flow?.follow)
  tool('settings', 'Settings · Enter', 'settings', () => api.edit(index), false)
  tool(
    'lock',
    d.fixed ? 'Unlock' : 'Lock',
    d.fixed ? 'lock' : 'lock-open',
    () => action('layerLock-' + index),
    false,
  ).classList.toggle('active', !!d.fixed)
  tool('delete', 'Remove · Delete', 'trash-2', () => action('delete'))
  tool(
    'more',
    'More',
    'ellipsis',
    (b) => {
      const r = b.getBoundingClientRect()
      api.contextMenu({ index, x: r.left, y: r.bottom, symbol: d.symbol })
    },
    false,
  )
  refreshIcons()
  movable(bar)
}

export function editLabel({ drawing: d, index, s, api, chart, pause, seed }) {
  if (!d || d.fixed || !labelable(d.type) || !chart) return
  const document = chart.el.ownerDocument
  const window = document.defaultView
  document.querySelector('#inlineLabel textarea')?.blur()
  pause()
  closePopover()
  const a = appearance(d, paletteFor(s))
  const panel = document.createElement('div')
  panel.id = 'inlineLabel'
  panel.innerHTML =
    '<textarea id="inlineCaption" rows="1" maxlength="1600" placeholder="Add text" aria-label="Drawing text"></textarea><button type="button" data-do="insertText" title="Apply · Enter" aria-label="Apply text">✓</button>'
  const [field, done] = panel.children
  field.value = seed ?? d.text ?? ''
  field.style.fontSize = a.size + 'px'
  field.style.lineHeight = a.size + 4 + 'px'
  field.style.fontWeight = d.bold ? '700' : '400'
  field.style.fontStyle = d.italic ? 'italic' : 'normal'
  field.style.textAlign = a.align
  field.style.color = readableColor(a.textColor, paletteFor(s).bg)
  panel.style.background = paletteFor(s).bg
  const host = chart.el.closest('dialog') || document.body
  host.append(panel)
  chart.el.classList.add('typing')
  const measure = document.createElement('canvas').getContext('2d')
  function size() {
    const { innerWidth, innerHeight } = window
    const { x, y, anchor, angle } = chart.editorAnchor({ ...d, text: field.value })
    measure.font =
      (d.italic ? 'italic ' : '') +
      (d.bold ? '700 ' : '400 ') +
      a.size +
      'px Inter, -apple-system, sans-serif'
    const longest = Math.max(...field.value.split('\n').map((l) => measure.measureText(l).width))
    const max = Math.min(
      540,
      innerWidth * 0.7,
      Math.abs(angle) > 40 ? innerHeight * 0.65 : Infinity,
    )
    field.style.width = Math.min(max, Math.max(92, Math.ceil(longest) + 24)) + 'px'
    field.style.height = 'auto'
    field.style.height = Math.min(170, Math.max(a.size + 8, field.scrollHeight + 1)) + 'px'
    const offset =
      anchor === 'middle' ? field.offsetWidth / 2 : anchor === 'end' ? field.offsetWidth - 6 : 6
    panel.style.transformOrigin = offset + 'px 50%'
    panel.style.transform = 'rotate(' + angle + 'deg)'
    const origin = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect()
    const left = x - origin.left - offset,
      top =
        y -
        origin.top -
        panel.offsetHeight / 2 +
        (a.valign === 'top' ? -2 : a.valign === 'bottom' ? 2 : 0)
    panel.style.left = left + 'px'
    panel.style.top = top + 'px'
    const bounds = panel.getBoundingClientRect()
    const dx = Math.max(
      origin.left + 6 - bounds.left,
      Math.min(0, (origin.right ?? innerWidth) - 6 - bounds.right),
    )
    const dy = Math.max(
      origin.top + 6 - bounds.top,
      Math.min(0, (origin.bottom ?? innerHeight) - 6 - bounds.bottom),
    )
    panel.style.left = left + dx + 'px'
    panel.style.top = top + dy + 'px'
  }
  function finish(commit, control = false) {
    if (!panel.isConnected) return
    field.onblur = null
    window.removeEventListener('resize', size)
    document.removeEventListener('pointerdown', outside, true)
    chart.el.classList.remove('typing')
    panel.remove()
    const text = field.value.trim()
    if (index == null) {
      if (commit && text) api.commit({ ...d, text }, undefined, control)
      else api.deselect()
    } else if (
      commit &&
      s.drawings[index] === d &&
      text !== (d.text || '') &&
      (text || !['text', 'callout'].includes(d.type))
    )
      api.commit({ ...d, text }, index, control)
  }
  const outside = (e) => {
    if (!panel.contains(e.target)) finish(true, !!e.target.closest('button,select,input'))
  }
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('resize', size)
  field.oninput = size
  field.onkeydown = (e) => {
    e.stopPropagation()
    if (e.isComposing) return
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault()
      finish(e.key === 'Enter')
    }
  }
  field.onblur = () => finish(true)
  done.onpointerdown = (e) => e.preventDefault()
  done.onclick = (e) => {
    e.stopPropagation()
    finish(true)
  }
  size()
  field.focus({ preventScroll: true })
  if (seed == null) field.select()
  else field.setSelectionRange(field.value.length, field.value.length)
}
