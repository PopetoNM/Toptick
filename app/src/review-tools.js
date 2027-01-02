import { createElement, Undo2, Redo2, Trash2, Pencil, Lock, LockOpen, Link2, History } from 'lucide'
import { tools, groups, toolIcons, drawingVisibilityLabel } from './toolbox.js'
import { editLabel } from './drawing-ui.js'
import { labelable, appearance } from './drawing-style.js'
import { paletteFor } from './preferences.js'
import { duplicateDrawing } from './geometry.js'

const quick = ['cursor', 'line', 'horizontal', 'rect', 'fib', 'long', 'short', 'brush', 'text']
const shortcut = { t: 'line', h: 'horizontal', r: 'rect', v: 'vertical', f: 'fib' }
const glyph = (source) =>
  createElement(source, { width: 16, height: 16, 'stroke-width': 1.7, 'aria-hidden': true })
    .outerHTML
const toolIcon = (type) =>
  glyph(toolIcons[tools[type][0].replace(/(^|-)(\w)/g, (_, dash, c) => c.toUpperCase())])
function button(attr, title, icon, text = '') {
  return `<button type="button" ${attr} title="${title}" aria-label="${title}">${icon}${text}</button>`
}

// The same drawing engine as the workspace, with no order or seek callbacks.
// Originals are inspectable even when the working drawings have been removed.
export function reviewTools(dialog, item, state, editing, original, pause, missingPlan) {
  const symbol = state.active
  const bar = document.createElement('div')
  bar.className = 'review-tools'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', 'Trade replay drawings')
  bar.innerHTML = `<div class="rt-mode">
    ${button('data-layer="latest"', 'Edit drawings on the session chart', glyph(Link2), 'Latest')}
    ${button('data-layer="original"', 'View the original drawings saved at entry or exit', glyph(History), 'Original')}
    </div>
    ${button('data-ink="visibility"', drawingVisibilityLabel(state.hide), glyph(state.hide ? toolIcons.Eye : toolIcons.EyeOff))}
    <div class="rt-pens">
    ${quick.map((k) => button('data-pen="' + k + '"', tools[k][1], toolIcon(k))).join('')}
    <select aria-label="All drawing tools"><option value="">More…</option>${Object.values(groups)
      .map(
        ([name, ...keys]) =>
          `<optgroup label="${name}">${keys.map((k) => `<option value="${k}">${tools[k][1]}</option>`).join('')}</optgroup>`,
      )
      .join('')}</select>
    </div>
    <div class="rt-actions">
    ${button('data-ink="undo"', 'Undo drawing', glyph(Undo2))}
    ${button('data-ink="redo"', 'Redo drawing', glyph(Redo2))}
    <input type="color" aria-label="Drawing color" title="Drawing color" hidden>
    ${button('data-ink="label"', 'Edit text · F2', glyph(Pencil))}
    ${button('data-ink="lock"', 'Lock drawing', glyph(LockOpen))}
    ${button('data-ink="remove"', 'Delete selected drawing', glyph(Trash2))}
    </div>`
  dialog.querySelector('.review-plot').before(bar)
  const get = (q) => bar.querySelector(q)
  const menu = get('select')
  const color = get('input')
  const visibility = get('[data-ink=visibility]')
  let tool = 'cursor',
    selected = null,
    chart
  let snapshot =
    missingPlan || (!!original()?.length && !item.drawings.some((d) => d.symbol === symbol))
  const current = () => state.drawings[selected]
  const selectedItem = () => current() && current().symbol === symbol
  function display() {
    state.drawings = snapshot ? original() || [] : item.drawings
    const title = drawingVisibilityLabel(state.hide)
    if (visibility.title !== title) {
      visibility.title = title
      visibility.setAttribute('aria-label', title)
      visibility.innerHTML = glyph(state.hide ? toolIcons.Eye : toolIcons.EyeOff)
    }
    chart?.el.classList.toggle('editable-drawings', !snapshot)
    get('[data-layer=latest]').setAttribute('aria-pressed', String(!snapshot))
    get('[data-layer=original]').setAttribute('aria-pressed', String(snapshot))
    const caption = dialog.querySelector('[data-snapshot]')
    if (caption)
      caption.textContent = snapshot
        ? original() === state.exitSnapshot
          ? 'Drawings saved at exit'
          : state.entryCaption
        : 'Edits sync to chart'
    for (const b of bar.querySelectorAll('[data-pen]'))
      b.setAttribute('aria-pressed', String(tool === b.dataset.pen))
    menu.value = get('[data-pen=' + tool + ']')?.offsetWidth ? '' : tool
    get('[data-ink=undo]').disabled = !editing.canUndo
    get('[data-ink=redo]').disabled = !editing.canRedo
    const d = selectedItem() && current()
    get('[data-ink=remove]').disabled = !d || !!d.fixed
    get('[data-ink=label]').hidden = !d || d.fixed || !labelable(d.type)
    const lock = get('[data-ink=lock]')
    lock.hidden = !d
    if (d) {
      lock.innerHTML = glyph(d.fixed ? Lock : LockOpen)
      lock.title = d.fixed ? 'Unlock drawing' : 'Lock drawing'
      lock.setAttribute('aria-label', lock.title)
    }
    color.hidden = !d || !!d.fixed
    if (!color.hidden) color.value = appearance(d, paletteFor(state)).color.slice(0, 7)
    bar.classList.toggle('is-original', snapshot)

    chart?.refresh()
  }
  function choose(next = 'cursor') {
    pause()
    chart?.cancel()
    tool = next
    if (tool !== 'cursor' && tool !== 'measure') state.hide = false
    selected = null
    display()
  }
  function change(d, i) {
    if (snapshot || !dialog.open || (i != null && state.drawings[i] !== item.drawings[i])) return
    editing.write(d, i, state)
    tool = 'cursor'
    selected = d ? (i ?? item.drawings.length - 1) : null
    display()
  }
  function label(i) {
    if (!snapshot) editLabel({ drawing: state.drawings[i], index: i, s: state, api, chart, pause })
  }
  function action(key) {
    if (key === 'visibility') {
      state.hide = !state.hide
      return choose()
    }
    const d = current()
    if (snapshot) return
    if (key === 'undo' || key === 'redo') {
      editing.undo(key === 'redo')
      choose()
    } else if (selectedItem()) {
      if (key === 'remove' && !d.fixed) change(null, selected)
      if (key === 'label') label(selected)
      if (key === 'lock') change({ ...d, fixed: !d.fixed }, selected)
      if (key === 'duplicate') change(duplicateDrawing(d))
    }
  }
  bar.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.layer) {
      snapshot = b.dataset.layer === 'original'
      choose()
      chart?.resetView()
    } else if (b.dataset.pen) choose(b.dataset.pen)
    else action(b.dataset.ink)
  }
  menu.onchange = () => choose(menu.value || 'cursor')
  color.onchange = () => {
    if (selectedItem() && !current().fixed) change({ ...current(), color: color.value }, selected)
  }
  dialog.addEventListener('keydown', (e) => {
    if (
      snapshot ||
      e.defaultPrevented ||
      e.isComposing ||
      e.target.closest('textarea,input,select,[contenteditable=true]')
    )
      return
    const k = e.key.toLowerCase(),
      cmd = e.ctrlKey || e.metaKey
    if (cmd && k === 'z') action(e.shiftKey ? 'redo' : 'undo')
    else if (cmd && k === 'y') action('redo')
    else if (cmd && k === 'd' && selectedItem()) action('duplicate')
    else if (cmd || e.altKey) return
    else if (k === 'escape' && (tool !== 'cursor' || selected != null)) choose()
    else if ((k === 'delete' || k === 'backspace') && selectedItem()) action('remove')
    else if (k === 'f2' && selectedItem()) label(selected)
    else if (Object.hasOwn(shortcut, k)) choose(shortcut[k])
    else return
    e.preventDefault()
  })
  const api = {
    tool: () => tool,
    selected: () => selected,
    get editDrawings() {
      return !snapshot
    },
    activate: pause,
    select(i) {
      selected = i
      display()
    },
    deselect: () => choose(),
    commit: change,
    toolStyle: editing.style,
    text(p, symbol, drawing) {
      editLabel({
        drawing: drawing || { ...editing.style('text'), symbol, type: 'text', a: p, b: p },
        s: state,
        api,
        chart,
        pause,
      })
    },
    editText: label,
    edit(i) {
      const d = state.drawings[i]
      if (d && labelable(d.type)) label(i)
      else if (d) {
        selected = i
        display()
        ;(d.fixed ? get('[data-ink=lock]') : color).focus({ preventScroll: true })
      }
    },
    contextMenu({ index }) {
      if (index != null)
        (current()?.fixed ? get('[data-ink=lock]') : color).focus({ preventScroll: true })
    },
  }
  display()
  return {
    api,
    attach(c) {
      chart = c
      display()
    },
    display,
    refresh() {
      choose()
    },
    destroy() {
      bar.remove()
    },
  }
}
