import { createElement, Clock3, X } from 'lucide'

import { intervalName, parseInterval } from './intervals.js'
export { intervalName, parseInterval }

export const frameOptions = (frames, current) =>
  !current || frames.includes(current) ? frames : [...frames, current].sort((a, b) => a - b)

export function startsInterval(e) {
  return (
    /^[0-9]$/.test(e.key) &&
    !e.defaultPrevented &&
    !e.repeat &&
    !e.isComposing &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.shiftKey &&
    !e.target?.isContentEditable &&
    !e.target?.closest?.('input,textarea,select,dialog,[role="textbox"],[contenteditable]')
  )
}

export function intervalInput(e, { minimum, apply }) {
  if (!startsInterval(e)) return
  const doc = e.target.ownerDocument || e.currentTarget
  if (doc.querySelector('dialog[open]')) return
  e.preventDefault()
  const panel = doc.createElement('dialog')
  panel.className = 'interval-input'
  panel.setAttribute('aria-label', 'Change interval')
  const icon = (node) =>
    createElement(node, { height: 19, width: 19, 'stroke-width': 1.65, 'aria-hidden': true })
      .outerHTML
  panel.innerHTML = `<form>
    <div><strong>Change interval</strong><button type="button" aria-label="Close">${icon(X)}</button></div>
    <label>${icon(Clock3)}<input aria-label="Interval" aria-describedby="intervalDescription" maxlength="10" autocomplete="off" spellcheck="false"></label>
    <output id="intervalDescription" aria-live="polite"></output>
    <small>7m · 2h · 2D · 1W · 3M</small>
  </form>`
  const input = panel.querySelector('input'),
    output = panel.querySelector('output')
  function refresh() {
    const value = parseInterval(input.value)
    const error = !value
      ? 'Enter a supported interval'
      : value < minimum
        ? 'Minimum interval is ' + intervalName(minimum)
        : ''
    input.setAttribute('aria-invalid', String(!!error))
    output.textContent = error || intervalName(value)
    return error ? null : value
  }
  input.value = e.key
  input.oninput = refresh
  panel.querySelector('form').onsubmit = (event) => {
    event.preventDefault()
    const value = refresh()
    if (!value) return
    panel.close()
    apply(value)
  }
  panel.onkeydown = (event) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      panel.close()
    }
  }
  panel.querySelector('button').onclick = () => panel.close()
  panel.onclick = (event) => {
    if (event.target === panel) panel.close()
  }
  panel.onclose = () => panel.remove()
  doc.body.append(panel)
  panel.showModal()
  refresh()
  input.focus()
  input.setSelectionRange(1, 1)
}
