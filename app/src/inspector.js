import { createElement, ChevronDown, Trash2, Check, Search, Save, RotateCcw } from 'lucide'
import { activeChartTemplate, chartTemplates } from './chart-templates.js'

const icon = (source) => createElement(source, { width: 16, height: 16, 'stroke-width': 1.6 })
export function button(text, run, source) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = text
  if (source) b.prepend(icon(source))
  b.onclick = run
  return b
}
let current
export function closePopover() {
  if (!current) return
  current.anchor.removeAttribute('aria-expanded')
  current.remove()
  current = null
}
export function bindPopovers(document) {
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (current && !current.contains(e.target) && !current.anchor.contains(e.target))
        closePopover()
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (!current) return
      if (e.key === 'Escape') {
        const anchor = current.anchor
        closePopover()
        anchor.focus({ preventScroll: true })
        e.stopImmediatePropagation()
        e.preventDefault()
      }
    },
    true,
  )
  document.defaultView.addEventListener('resize', closePopover)
}
if (typeof document !== 'undefined') bindPopovers(document)
export function popover(anchor, fill) {
  const document = anchor.ownerDocument
  const owner = document.defaultView
  const toggle = current?.anchor === anchor
  closePopover()
  if (toggle) return
  const p = document.createElement('div')
  p.className = 'style-pop'
  p.anchor = anchor
  anchor.setAttribute('aria-expanded', 'true')
  p.addEventListener('keydown', (e) => e.stopPropagation())
  current = p
  ;(anchor.closest('dialog') || document.body).append(p)
  function position() {
    const a = anchor.getBoundingClientRect()
    if (p.classList.contains('chart-picker')) {
      p.style.maxHeight = Math.max(a.top - 12, owner.innerHeight - a.bottom - 14) + 'px'
    }
    p.style.left = Math.max(6, Math.min(owner.innerWidth - p.offsetWidth - 6, a.left)) + 'px'
    const below = a.bottom + 5
    p.style.top =
      Math.max(
        6,
        below + p.offsetHeight < owner.innerHeight - 8 ? below : a.top - 5 - p.offsetHeight,
      ) + 'px'
  }
  fill(p, position)
  position()
  p.querySelector('input[type="search"], button')?.focus({ preventScroll: true })
}

// Draw a fixed five-bar sample using the actual draft, including wick and
// border visibility. Saved names never go through the SVG markup.
function candleSample(style) {
  const sample = document.createElement('span')
  sample.className = 'template-swatch'
  sample.setAttribute('aria-hidden', 'true')
  const color = (key) => (/^#[0-9a-f]{6}$/i.test(style[key]) ? style[key] : 'none')
  const wick = (key) => (style.showWicks ? color(key) : 'none')
  const border = (key) => (style.borders ? color(key) : 'none')
  sample.innerHTML = `<svg width="54" height="30" viewBox="0 0 54 30" shape-rendering="crispEdges">
    <rect width="54" height="30" fill="${color('bg')}"/>
    <path d="M0 10.5H54M0 20.5H54" stroke="${style.gridH ? color('grid') : 'none'}"/>
    <path d="M12.5 0V30M27.5 0V30M42.5 0V30" stroke="${style.gridV ? color('grid') : 'none'}"/>
    <path d="M7.5 14V27M27.5 7V24M37.5 2V15" stroke="${wick('wickUp')}"/>
    <path d="M17.5 12V24M47.5 4V19" stroke="${wick('wickDown')}"/>
    <path d="M4.5 17.5h6v6h-6zM24.5 10.5h6v10h-6zM34.5 5.5h6v6h-6z" fill="${color('up')}" stroke="${border('borderUp')}"/>
    <path d="M14.5 16.5h6v4h-6zM44.5 8.5h6v6h-6z" fill="${color('down')}" stroke="${border('borderDown')}"/>
  </svg>`
  return sample
}

export function updateTemplateButton(anchor, draft, db) {
  const active = activeChartTemplate(draft, db.templates?.chart || [])
  const name = active?.title || 'Custom'
  anchor.setAttribute('aria-haspopup', 'dialog')
  anchor.title = 'Template · ' + name
  anchor.querySelector('.template-swatch')?.remove()
  anchor.prepend(candleSample(draft))
  anchor.parentElement.querySelector('.template-name').textContent = name
}

function chartPicker(p, draft, items, row, actions) {
  p.classList.add('chart-picker')
  p.setAttribute('role', 'dialog')
  p.setAttribute('aria-label', 'Chart templates')
  p.innerHTML = `<div class="template-search"><input type="search" aria-label="Search templates" placeholder="Search templates" autocomplete="off"></div>
    <div class="template-catalog"><p role="status" hidden>No matching templates</p></div>
    <div class="template-actions"></div>`
  const search = p.querySelector('input')
  search.before(icon(Search))
  const catalog = p.querySelector('.template-catalog')
  const empty = catalog.querySelector('p')
  const active = activeChartTemplate(draft, items)
  const groups = []
  for (const [label, list] of [
    ['Saved', items],
    ['Light', chartTemplates.filter((item) => !item.style.dark)],
    ['Dark', chartTemplates.filter((item) => item.style.dark)],
  ]) {
    if (!list.length) continue
    const group = document.createElement('section')
    group.setAttribute('aria-label', label)
    const heading = document.createElement('h3')
    heading.textContent = label
    group.append(heading)
    const rows = list.map((item) => {
      const option = row(item, item === active, list !== items)
      const use = option.firstElementChild
      use.prepend(candleSample(item.style))
      group.append(option)
      return { option, use, terms: (label + ' ' + item.title).toLowerCase() }
    })
    catalog.append(group)
    groups.push({ group, rows })
  }
  p.querySelector('.template-actions').append(...actions)
  search.oninput = () => {
    const words = search.value.toLowerCase().trim().split(/\s+/)
    for (const { group, rows } of groups) {
      for (const { option, terms } of rows)
        option.hidden = !words.every((word) => terms.includes(word))
      group.hidden = rows.every(({ option }) => option.hidden)
    }
    empty.hidden = groups.some(({ group }) => !group.hidden)
    catalog.scrollTop = 0
  }
  p.onkeydown = (e) => {
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
    const lists = groups.map(({ rows }) =>
      rows.filter(({ option }) => !option.hidden).map(({ use }) => use),
    )
    const options = lists.flat()
    if (!options.length) return
    const index = options.indexOf(e.target)
    if (index < 0 && e.target !== search) return
    let target
    if (e.key === 'ArrowDown') target = options[index + 1] || search
    else if (e.key === 'ArrowUp')
      target = index === -1 ? options.at(-1) : options[index - 1] || search
    else if (e.target === search) {
      if (e.key === 'Enter' && search.value.trim()) {
        e.preventDefault()
        options[0].click()
      }
      return
    } else if (e.key === 'Home') target = options[0]
    else if (e.key === 'End') target = options.at(-1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const from = lists.findIndex((list) => list.includes(e.target))
      const to = lists[from + (e.key === 'ArrowLeft' ? -1 : 1)]
      target = to?.[Math.min(to.length - 1, lists[from].indexOf(e.target))]
    }
    if (target) {
      e.preventDefault()
      target.focus()
    }
  }
  p.onfocusout = (e) => {
    if (
      e.relatedTarget &&
      e.relatedTarget !== p.anchor &&
      !p.contains(e.relatedTarget) &&
      current === p
    )
      closePopover()
  }
  const selected = catalog.querySelector('[aria-current]')
  if (selected) selected.scrollIntoView({ block: 'nearest' })
}
export function templates(anchor, db, key, read, apply, defaults, save) {
  popover(anchor, (p, position) => {
    const items = db.templates?.[key] || []
    const chart = key === 'chart'
    function dismiss() {
      closePopover()
      if (chart) anchor.focus({ preventScroll: true })
    }
    function write(next) {
      ;(db.templates ??= {})[key] = next
      save()
      if (chart) updateTemplateButton(anchor, read(false), db)
      dismiss()
    }
    const add = button(chart ? 'Save as…' : 'Save drawing template as…', () => {
      const draft = read()
      if (!draft) {
        closePopover()
        return
      }
      const name = document.createElement('input')
      name.type = 'text'
      name.maxLength = 54
      name.placeholder = 'Template name'
      name.setAttribute('aria-label', 'Template name')
      const confirm = button('Save', () => {
        if (!name.value.trim()) return name.focus()
        const title = name.value.trim()
        write([
          { title, style: structuredClone(draft) },
          ...items.filter((item) => item.title !== title),
        ])
      })
      name.oninput = () => {
        confirm.disabled = !name.value.trim()
        confirm.textContent = items.some((item) => item.title === name.value.trim())
          ? 'Replace'
          : 'Save'
      }
      confirm.disabled = true
      name.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          confirm.click()
        }
      }
      p.classList.remove('chart-picker')
      p.classList.add('name-template')
      p.onkeydown = null
      p.replaceChildren(name, confirm)
      position()
      name.focus()
    })
    add.dataset.template = 'save'
    const applyStyle = (id, name, style) => {
      const control = button(name, () => {
        dismiss()
        apply(structuredClone(style))
      })
      control.dataset.template = id
      return control
    }
    function templateRow(item, active, preset) {
      const row = document.createElement('div')
      row.className = chart ? 'template-row' : 'preset'
      const use = button('', () => {
        dismiss()
        if (preset) apply(item.style, true)
        else apply(structuredClone(item.style))
      })
      use.dataset.template = preset ? 'preset' : 'use'
      if (preset) use.dataset.preset = item.id
      if (chart) {
        const label = document.createElement('span')
        label.textContent = item.title
        use.append(label)
        use.title = item.title
      } else use.textContent = item.title
      if (active) {
        if (chart) use.append(icon(Check))
        else {
          use.prepend(icon(Check))
          use.title = item.title + ' · Style used for new drawings'
        }
        use.setAttribute('aria-current', 'true')
      }
      row.append(use)
      if (preset) return row
      const remove = button(
        '',
        () => {
          remove.textContent = 'Delete?'
          remove.setAttribute('aria-label', 'Confirm deletion of ' + item.title)
          remove.onclick = () => write(items.filter((i) => i !== item))
          position()
        },
        Trash2,
      )
      remove.title = 'Delete ' + item.title
      remove.setAttribute('aria-label', remove.title)
      remove.dataset.template = 'remove'
      row.append(remove)
      return row
    }
    if (chart) {
      const reset = applyStyle('default', 'Apply defaults', defaults)
      add.prepend(icon(Save))
      reset.prepend(icon(RotateCcw))
      chartPicker(p, read(false), items, templateRow, [add, reset])
      return
    }
    p.append(add)
    if (Object.keys(defaults).length) p.append(applyStyle('saved', 'Apply saved style', defaults))
    p.append(applyStyle('default', 'Reset to original style', {}))
    if (items.length) p.append(document.createElement('hr'))
    for (const item of items)
      p.append(templateRow(item, JSON.stringify(item.style) === JSON.stringify(defaults)))
  })
}
const lastTab = new Map()
export function inspector(form, { db, key, read, apply, defaults, save, first, cancel }) {
  const modal = form.closest('dialog')
  const launch = form.querySelector('.template')
  launch.append(icon(ChevronDown))
  launch.onclick = () => templates(launch, db, key, read, apply, defaults, save)
  if (key === 'chart')
    launch.onkeydown = (event) => {
      if (event.key !== 'ArrowDown') return
      event.preventDefault()
      launch.click()
    }
  form.querySelector('.inspector-foot .discard').onclick = () => modal.close()
  const tabs = [...form.querySelectorAll('[data-page]')]
  const pages = [...form.querySelectorAll('[data-section]')]
  function show(id) {
    lastTab.set(key, id)
    for (const tab of tabs) {
      const active = tab.dataset.page === id
      tab.classList.toggle('chosen', active)
      tab.setAttribute('aria-selected', active)
      tab.tabIndex = active ? 0 : -1
    }
    for (const page of pages) page.hidden = page.dataset.section !== id
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => show(tab.dataset.page)
    tab.onkeydown = (e) => {
      const dx = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key]
      if (!dx) return
      e.preventDefault()
      const next = tabs[(i + dx + tabs.length) % tabs.length]
      next.click()
      next.focus()
    }
  })
  const remembered = lastTab.get(key)
  show(tabs.some((t) => t.dataset.page === remembered) ? remembered : first || tabs[0].dataset.page)
  form.addEventListener(
    'invalid',
    (e) => {
      const page = e.target.closest('[data-section]')
      if (page) show(page.dataset.section)
    },
    true,
  )
  const head = modal.querySelector('.heading')
  head.onpointerdown = (e) => {
    if (e.button || e.target.closest('button')) return
    const r = modal.getBoundingClientRect()
    if (e.isTrusted) head.setPointerCapture(e.pointerId)
    head.onpointermove = (ev) => {
      modal.style.margin = '0'
      modal.style.left =
        Math.max(0, Math.min(innerWidth - r.width, r.left + ev.clientX - e.clientX)) + 'px'
      modal.style.top =
        Math.max(0, Math.min(innerHeight - r.height, r.top + ev.clientY - e.clientY)) + 'px'
    }
    head.onpointerup = head.onpointercancel = () => {
      head.onpointermove = null
    }
  }
  modal.addEventListener(
    'close',
    () => {
      // The close event is queued. A different menu may already be open.
      if (current && modal.contains(current)) closePopover()
      for (const prop of ['margin', 'top', 'left']) modal.style.removeProperty(prop)
      cancel?.()
    },
    { once: true },
  )
  return show
}
export const tab = (id, name, ico) =>
  '<button role="tab" type="button" data-page="' +
  id +
  '">' +
  (ico ? '<i data-lucide="' + ico + '"></i>' : '') +
  name +
  '</button>'
export const page = (id, body) =>
  '<section role="tabpanel" data-section="' + id + '">' + body + '</section>'
export const footer = (extra = '') =>
  '<div class="inspector-foot"><button type="button" class="template">Template</button>' +
  extra +
  '<div class="grow"></div><button type="button" class="discard">Cancel</button><button type="submit" class="ok">Ok</button></div>'
export function choices(anchor, items, selected, change) {
  popover(anchor, (p) => {
    for (const [value, name] of items) {
      const b = button(
        name,
        () => {
          closePopover()
          change(value)
        },
        value === selected ? Check : null,
      )
      b.dataset.value = value
      p.append(b)
    }
  })
}
