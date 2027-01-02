import { updateDisplay } from './app-update.js'

const checkedAt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export function appUpdateView(state) {
  const { mode, enabled, checksOnly, version, checked, target } = state
  const installed = mode === 'installed'
  const portable = mode === 'launcher'
  const adjustable = installed || (portable && state.managed === true)
  const status = updateDisplay({ ...state, version: target })
  const busy = !!status?.active
  const versionText = version ? 'Toptick ' + version : 'Toptick'
  let message = enabled
    ? 'New versions download automatically and install when you quit.'
    : checksOnly
      ? 'Toptick checks for new versions. Turn this on to download them automatically.'
      : 'Use Check for app updates to look for new versions manually.'
  if (portable)
    message = adjustable
      ? 'This setting takes effect the next time you open Toptick-Portable.exe.'
      : 'Hold Shift while opening Toptick-Portable.exe to manage updates.'
  else if (!installed) message = 'Automatic updates are unavailable for this copy of Toptick.'
  let feedback = ''
  if (status && (installed || status.stage === 'error')) {
    if (status.stage === 'error')
      feedback = status.title + ' (' + status.tag + '). ' + status.detail
    else if (status.stage === 'ready')
      feedback = 'Update ready. Quit Toptick to install it, then reopen.'
    else
      feedback = status.title + (status.tag && status.stage !== 'current' ? ' · ' + status.tag : '')
  }
  const last =
    Number.isFinite(checked) && checked > 0 && checked < 8640000000000
      ? 'Last checked ' + checkedAt.format(checked * 1000)
      : ''
  return {
    versionText,
    message,
    feedback,
    last,
    busy,
    adjustable,
    installed,
    failed: status?.stage === 'error',
    ready: status?.stage === 'ready',
    percent: status?.percent,
    enabled: !!enabled,
    label: enabled ? 'On' : checksOnly ? 'Checks only' : 'Off',
  }
}

// The menu and all open Settings surfaces share the native updater as their source of truth.
export function bindAppUpdates(root) {
  const bridge = window.webkit?.messageHandlers?.appUpdates
  root.classList.add('app-auto')
  root.innerHTML = `<div class="app-auto-heading">
      <strong>Automatic app updates</strong>
      <label hidden><span></span><input type="checkbox" role="switch" aria-label="Automatic app updates"></label>
    </div>
    <div class="app-auto-message"></div>
    <div class="app-auto-meta"><span></span><button type="button" hidden>Check for app updates</button></div>
    <div class="app-auto-feedback" role="status" aria-atomic="true"></div>
    <progress hidden max="100" aria-label="Toptick update progress"></progress>`
  const field = (selector) => root.querySelector(selector)
  const input = field('input'),
    button = field('button'),
    feedback = field('.app-auto-feedback')
  const progress = field('progress')
  let state,
    pending = '',
    disposed = false,
    revision = 0,
    error = ''
  function draw() {
    if (disposed) return
    const view = state && appUpdateView(state)
    field('label').hidden = !view?.adjustable
    field('label span').textContent = view?.label || ''
    input.checked = !!view?.enabled
    input.indeterminate = !!state?.checksOnly
    input.disabled = !!pending || !view?.adjustable || view.busy
    button.hidden = !view?.installed && (!bridge || !!view || !error)
    button.disabled = !!pending || !!view?.busy || !!view?.ready
    button.textContent = !view
      ? 'Retry'
      : view.busy || pending === 'check'
        ? 'Checking…'
        : 'Check for app updates'
    field('.app-auto-message').textContent =
      view?.message ||
      (pending
        ? 'Reading update settings…'
        : bridge
          ? ''
          : 'App updates are unavailable in this window.')
    field('.app-auto-meta span').textContent = view
      ? [view.versionText, view.last].filter(Boolean).join(' · ')
      : ''
    feedback.textContent = error || view?.feedback || ''
    feedback.dataset.error = String(!!(error || view?.failed))
    progress.hidden = !view?.busy
    if (view?.percent == null) progress.removeAttribute('value')
    else progress.value = view.percent
  }
  function accept(value) {
    if (
      !value ||
      !['installed', 'manual', 'launcher'].includes(value.mode) ||
      typeof value.enabled !== 'boolean'
    )
      return false
    state = value
    error = ''
    revision++
    draw()
    return true
  }
  async function send(action) {
    if (pending || disposed || !bridge) return
    const start = revision
    pending = action
    draw()
    try {
      const result = await bridge.postMessage(action)
      if (!disposed && start === revision && !accept(result)) throw Error('Missing update status')
    } catch {
      if (start === revision)
        error =
          action === 'status'
            ? 'Couldn’t read update settings.'
            : action === 'check'
              ? 'Couldn’t start an update check. Try again shortly.'
              : 'Couldn’t save your preference. Try again.'
    } finally {
      pending = ''
      draw()
    }
  }
  const change = (event) => accept(event.detail)
  window.addEventListener('toptick-update-change', change)
  input.onchange = () => send(input.checked ? 'enable' : 'disable')
  button.onclick = () => send(state ? 'check' : 'status')
  if (bridge) send('status')
  else draw()
  return () => {
    disposed = true
    window.removeEventListener('toptick-update-change', change)
    input.onchange = button.onclick = null
  }
}
