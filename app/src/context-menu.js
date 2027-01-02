import { isProfile, sessionTool } from './orderflow.js'
import { labelable } from './drawing-style.js'
import {
  createElement,
  RotateCcw,
  Copy,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  ChartNoAxesColumn,
  NotebookPen,
  Layers,
  Settings,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  CopyPlus,
  ChartNoAxesCombined,
  Undo2,
  ArrowUpDown,
  SquareEqual,
  SlidersHorizontal,
  BringToFront,
  SendToBack,
  Type,
  X,
} from 'lucide'
import { isPosition, pricePlan, reversePlan, duplicateDrawing } from './geometry.js'
import { canFade, fadedSetup } from './journal-position.js'
import { entryType } from './order.js'
import { tools, drawingVisibilityLabel } from './toolbox.js'

// A transient menu owns only the actions for the current click. Neither
// keyboard shortcuts nor chart clicks should fall through while it is open.
export function createContextMenu(document = globalThis.document) {
  const window = document.defaultView
  const menu = document.createElement('div')
  menu.id = 'contextMenu'
  menu.hidden = true
  menu.setAttribute('role', 'menu')
  document.body.append(menu)
  function close() {
    menu.hidden = true
    menu.replaceChildren()
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!menu.hidden && !menu.contains(e.target)) close()
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (menu.hidden) return
      if (e.key === 'Shift' || e.key === 'Meta') return
      e.stopPropagation()
      if (e.key === 'Enter' || e.key === ' ') return
      e.preventDefault()
      const rows = [...menu.querySelectorAll('button')]
      if (['Tab', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        const dir = e.shiftKey || e.key === 'ArrowUp' ? -1 : 1
        rows[(rows.indexOf(document.activeElement) + dir + rows.length) % rows.length]?.focus()
      } else close()
    },
    true,
  )
  menu.oncontextmenu = (e) => e.preventDefault()
  window.addEventListener('blur', close)
  window.addEventListener('resize', close)
  function row(id, icon, name, perform, hint = '', tone = '') {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.context = id
    b.className = tone
    b.setAttribute('role', 'menuitem')
    const label = document.createElement('span')
    label.textContent = name
    b.append(createElement(icon, { width: 16, height: 16, 'stroke-width': 1.65 }), label)
    if (hint) {
      const key = document.createElement('small')
      key.textContent = hint
      b.append(key)
    }
    b.onclick = () => {
      close()
      perform()
    }
    menu.append(b)
  }
  const divider = () => menu.append(document.createElement('hr'))
  function open(
    { x, y, index, symbol, p, reset },
    { s, api, action, mark, ticket, price, copy, undo },
  ) {
    close()
    const d = s.drawings[index]
    const pending = s.account.pending,
      position = s.account.open
    const trading = position || pending
    const allowed = !trading && s.account.status === 'In progress'
    const at = p?.v
    const toggle = (flag) => action(flag + '-' + index)
    if (d) {
      const title = tools[d.type]?.[1].split(' · ')[0] || 'Drawing'
      menu.setAttribute('aria-label', title)
      if (!isPosition(d.type))
        row('edit', SlidersHorizontal, title + ' settings…', () => api.edit(index), 'Enter')
      if (!d.fixed && isProfile(d.type) && !sessionTool(d.type))
        row(
          'follow',
          ChartNoAxesCombined,
          d.flow?.follow ? 'Pin original range' : 'Follow replay',
          () => api.styleDrawing({ ...d, flow: { ...d.flow, follow: !d.flow?.follow } }, index),
        )
      if (!d.fixed && labelable(d.type))
        row('text', Type, d.text ? 'Edit text' : 'Add text', () => api.editText(index), 'F2')
      if (
        !d.fixed &&
        [
          'line',
          'hray',
          'horizontal',
          'vertical',
          'cross',
          'ray',
          'extended',
          'arrow',
          'channel',
        ].includes(d.type)
      ) {
        const style = document.createElement('div')
        style.className = 'context-style'
        const choice = (hint, key, value) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.setAttribute('role', 'menuitem')
          button.setAttribute('aria-label', hint)
          button.title = hint
          button.dataset.context = key + '-' + value
          const sample = document.createElement('i')
          if (key === 'color') sample.style.backgroundColor = value
          else sample.style.borderTopStyle = value
          button.append(sample)
          button.onclick = () => {
            close()
            api.styleDrawing({ ...d, [key]: value }, index)
          }
          style.append(button)
        }
        for (const [name, color] of [
          ['Black', '#000000'],
          ['Blue', '#307efb'],
          ['Red', '#ef5968'],
          ['Green', '#1dad86'],
          ['Gold', '#e9a23c'],
        ])
          choice(name, 'color', color)
        for (const dash of ['solid', 'dashed', 'dotted']) choice(dash + ' line', 'dash', dash)
        menu.append(style)
      }
      if (isPosition(d.type)) {
        const plan = pricePlan(d)
        if (allowed) {
          const side = plan.side > 0 ? 'Buy' : 'Sell'
          const tone = plan.side > 0 ? 'bid' : 'ask'
          const preview = (kind) => () => ticket(symbol, { ...plan, kind, drawing: d })
          row(
            'plan',
            ChartNoAxesColumn,
            'Create limit order…',
            preview('Limit'),
            side + ' ' + price(plan.at),
            tone,
          )
          row(
            'plan-market',
            plan.side > 0 ? ArrowUpRight : ArrowDownRight,
            side + ' ' + symbol + ' at market…',
            preview('Market'),
            'TP + SL',
            tone,
          )
          if (entryType(plan.side, plan.at, mark(symbol)) === 'Stop')
            row(
              'plan-stop',
              ChartNoAxesColumn,
              'Create stop order…',
              preview('Stop'),
              side + ' ' + price(plan.at),
              tone,
            )
          divider()
        }
        if (api.openJournal && canFade(s, d, s.tf?.[symbol] || s.base)) {
          const saved = fadedSetup(s, d)
          row('fade', NotebookPen, saved ? 'Open faded setup' : 'Mark as faded', () =>
            api.openJournal(d, undefined, true),
          )
        }
        if (!d.fixed) {
          row('reverse', ArrowUpDown, 'Reverse', () => api.commit(reversePlan(d), index))
          row('equal', SquareEqual, 'Set target to 1:1', () =>
            api.commit({ ...d, reward: plan.risk }, index),
          )
        }
      }
      divider()
      row('duplicate', CopyPlus, 'Duplicate', () => api.commit(duplicateDrawing(d)), '⌘D')
      const sibling = (other) => other.symbol === d.symbol && !other.hidden
      if (!d.fixed && s.drawings.slice(index + 1).some(sibling))
        row('front', BringToFront, 'Bring to front', () => api.reorder(index, true))
      if (!d.fixed && s.drawings.slice(0, index).some(sibling))
        row('back', SendToBack, 'Send to back', () => api.reorder(index, false))
      row('lock', d.fixed ? LockOpen : Lock, d.fixed ? 'Unlock' : 'Lock', () => toggle('layerLock'))
      row('hide', EyeOff, 'Hide', () => toggle('layerHide'))
      if (!d.fixed) {
        divider()
        row('delete', Trash2, 'Remove drawing', () => action('delete'), '⌫', 'danger')
      }
      if (isPosition(d.type)) {
        divider()
        row('edit', Settings, 'Settings…', () => api.edit(index), 'Enter')
      }
    } else {
      menu.setAttribute('aria-label', symbol + ' chart')
      row('reset', RotateCcw, 'Reset chart view', reset)
      if (Number.isFinite(at) && at > 0) {
        row('copy', Copy, 'Copy price ' + price(at), () => copy(at))
        row('horizontal', Plus, 'Horizontal line at ' + price(at), () =>
          api.commit({
            ...api.toolStyle('horizontal'),
            type: 'horizontal',
            symbol,
            a: p,
            b: p,
          }),
        )
        if (allowed) {
          divider()
          for (const side of [1, -1]) {
            const type = entryType(side, at, mark(symbol))
            row(
              side === 1 ? 'buy' : 'sell',
              side === 1 ? ArrowUpRight : ArrowDownRight,
              (side === 1 ? 'Buy ' : 'Sell ') + symbol + ' @ ' + price(at),
              () => ticket(symbol, { side, at }),
              type,
              side === 1 ? 'bid' : 'ask',
            )
          }
        }
      }
      if (trading) {
        divider()
        if (
          (position && !position.exitNext) ||
          pending?.limit != null ||
          pending?.stopEntry != null
        )
          row('bracket', SlidersHorizontal, 'Edit ' + trading.symbol + ' stop & target…', () =>
            action('bracket'),
          )
        row(
          'exit',
          X,
          pending
            ? 'Cancel ' + pending.symbol + ' order'
            : 'Close ' + position.symbol + ' at market',
          () => action('flatten'),
        )
      }
      divider()
      row('layers', Layers, 'Object tree', () => action('showLayers'))
      row('drawings', s.hide ? Eye : EyeOff, drawingVisibilityLabel(s.hide), () => action('hide'))
      row('indicators', ChartNoAxesCombined, 'Indicators…', () => action('indicators'))
      if (undo) row('undo', Undo2, 'Undo drawing', () => action('undo'), '⌘Z')
      divider()
      row('settings', Settings, 'Chart settings…', () => action('settings'))
    }
    menu.hidden = false
    menu.style.left = Math.max(6, Math.min(x + 2, window.innerWidth - menu.offsetWidth - 8)) + 'px'
    menu.style.top = Math.max(6, Math.min(y + 2, window.innerHeight - menu.offsetHeight - 8)) + 'px'
    menu.scrollTop = 0
    menu.querySelector('button').focus({ preventScroll: true })
  }
  return { open, close }
}
