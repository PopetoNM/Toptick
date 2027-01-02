import { createElement, ChevronDown, Trash2, Check } from 'lucide'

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
  p.querySelector('button')?.focus({ preventScroll: true })
}
export function templates(anchor, db, key, read, apply, defaults, save) {
  popover(anchor, (p, position) => {
    const items = db.templates?.[key] || []
    function write(next) {
      ;(db.templates ??= {})[key] = next
      save()
      closePopover()
    }
    const add = button(key === 'chart' ? 'Save as…' : 'Save drawing template as…', () => {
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
      p.classList.add('name-template')
      p.replaceChildren(name, confirm)
      position()
      name.focus()
    })
    add.dataset.template = 'save'
    p.append(add)
    const applyStyle = (id, name, style) => {
      const control = button(name, () => {
        closePopover()
        apply(structuredClone(style))
      })
      control.dataset.template = id
      p.append(control)
    }
    if (key === 'chart') applyStyle('default', 'Apply defaults', defaults)
    else {
      if (Object.keys(defaults).length) applyStyle('saved', 'Apply saved style', defaults)
      applyStyle('default', 'Reset to original style', {})
    }
    if (items.length) p.append(document.createElement('hr'))
    for (const item of items) {
      const row = document.createElement('div')
      row.className = 'preset'
      const use = button(item.title, () => {
        closePopover()
        apply(structuredClone(item.style))
      })
      use.dataset.template = 'use'
      if (key !== 'chart' && JSON.stringify(item.style) === JSON.stringify(defaults)) {
        use.prepend(icon(Check))
        use.title = item.title + ' · Style used for new drawings'
        use.setAttribute('aria-current', 'true')
      }
      const remove = button(
        '',
        () => {
          remove.textContent = 'Delete?'
          remove.onclick = () => write(items.filter((i) => i !== item))
          position()
        },
        Trash2,
      )
      remove.title = 'Delete ' + item.title
      remove.setAttribute('aria-label', remove.title)
      remove.dataset.template = 'remove'
      row.append(use, remove)
      p.append(row)
    }
  })
}
const lastTab = new Map()
export function inspector(form, { db, key, read, apply, defaults, save, first, cancel }) {
  const modal = form.closest('dialog')
  const launch = form.querySelector('.template')
  launch.append(icon(ChevronDown))
  launch.onclick = () => templates(launch, db, key, read, apply, defaults, save)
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
