import { bindAppUpdates } from './app-update-controls.js'
import { marketSummary } from './market-data-panel.js'

const local = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const when = (seconds) => {
  const d = new Date(seconds * 1000)
  return seconds > 0 && Number.isFinite(d.getTime()) ? local.format(d) : ''
}

export function updateSchedule(s, ticks) {
  const info = marketSummary(s, ticks)
  const next = when(s.next)
  const last = when(info.last)
  const provider = ticks?.connected && when(ticks.next)
  return {
    busy: !!(s.busy || ticks?.busy),
    status:
      s.problem ||
      (s.pending ? 'Reopen your active minute replay to use the saved data.' : info.title),
    warning: info.warning,
    last: last ? 'Last check · ' + last : 'No checks yet',
    next: !s.enabled
      ? 'Automatic checks are off. You can still check manually.'
      : (s.priceStatus?.includes('NQ removed') ? 'Next calendar check' : 'Next data check') +
        ' · ' +
        (next || 'When online'),
    provider:
      ticks && (info.trades.tone === 'warning' || ticks.busy)
        ? info.trades.note || info.trades.label
        : ticks?.connected
          ? s.enabled
            ? 'Next tick check · ' + (provider || 'When online')
            : 'Connected. Check manually or turn on weekly updates.'
          : 'Create a personal Global Markets API key on the provider’s site, then enter it in the secure desktop prompt.',
    providerWarning: info.trades?.tone === 'warning',
  }
}

// Device preferences are independent of session saves, templates and chart previews.
export function bindUpdateSettings(root, weekly, checkWeekly, history) {
  root.innerHTML = `<div class="update-prefs">
    <div class="update-app"></div>
    <section class="update-group" aria-label="Market data">
      <div class="update-heading"><strong>Weekly market data</strong>
        <button type="button" class="update-toggle" role="switch" aria-label="Weekly market data" aria-checked="false" disabled><span></span><i></i></button>
      </div>
      <p>Refresh delayed NQ minute candles and the US calendar while Toptick is open. Connect once with your personal London Strategic Edge key below.</p>
      <div class="update-timing"><div><output role="status"></output><small class="update-last"></small><small class="update-next"></small></div>
        <button type="button" class="data-now" disabled>Check data now</button>
      </div>
    </section>
    <section class="update-group update-provider" aria-label="London Strategic Edge" hidden>
      <div class="update-heading"><strong>London Strategic Edge</strong><span class="provider-mode"></span></div>
      <p>Download one-second MNQ and MES candles by week. Weekly updates also check for NQ trades when connected.</p>
      <small role="status"></small>
      <div class="provider-actions">
        ${history ? '<button type="button" class="micro-open">MNQ + MES history</button>' : ''}
        <button type="button" data-provider="signup">Get a key ↗</button>
        <button type="button" data-provider="connect">Enter key</button>
        <button type="button" data-provider="disconnect">Disconnect</button>
      </div>
    </section>
    <small class="update-note">Changes save immediately on this device. Times are local.</small>
  </div>`
  const field = (sel) => root.querySelector(sel)
  if (history) field('.micro-open').onclick = history
  const release = bindAppUpdates(field('.update-app'))
  const check = field('.data-now'),
    toggle = field('.update-toggle')
  const status = field('.update-timing output')
  if (!weekly) {
    status.textContent = 'Market updates require the desktop data service.'
    check.hidden = toggle.hidden = true
    return release
  }
  let blocked = false
  function redraw() {
    const state = weekly.state(),
      ticks = weekly.ticks?.state()
    const info = updateSchedule(state, ticks)
    toggle.disabled = check.disabled = info.busy
    toggle.setAttribute('aria-checked', String(state.enabled))
    field('.update-toggle span').textContent = state.enabled ? 'On' : 'Off'
    check.textContent = state.busy && !state.saving ? 'Checking…' : 'Check data now'
    status.dataset.warning = String(blocked || info.warning)
    status.textContent = blocked
      ? 'A market download is in progress. Try again when it finishes.'
      : info.status
    field('.update-last').textContent = info.last
    field('.update-next').textContent = info.next
    if (!ticks) return
    field('.update-provider').hidden = false
    field('.provider-mode').textContent = ticks.connected ? 'Connected' : 'Optional'
    field('.provider-mode').dataset.connected = String(!!ticks.connected)
    field('.update-provider small').textContent = info.provider
    field('.update-provider small').dataset.warning = String(info.providerWarning)
    for (const b of root.querySelectorAll('[data-provider]')) {
      const action = b.dataset.provider
      b.disabled = info.busy
      if (action === 'connect') b.textContent = ticks.connected ? 'Change key' : 'Enter key'
      else b.hidden = action === 'signup' ? ticks.connected : !ticks.connected
    }
  }
  async function run(action) {
    blocked = false
    blocked = (await checkWeekly(action)) === false
    redraw()
  }
  toggle.onclick = async () => {
    blocked = false
    const enable = !weekly.state().enabled
    if ((await weekly.setEnabled(enable)) && enable) await run('auto')
  }
  check.onclick = () => run('check')
  for (const b of root.querySelectorAll('[data-provider]')) {
    const action = b.dataset.provider
    b.onclick = async () => {
      const connected = weekly.ticks?.state().connected
      await weekly.ticks?.check(action)
      if (
        action === 'connect' &&
        !connected &&
        weekly.ticks?.state().connected &&
        weekly.state().enabled
      )
        await run('connected')
    }
  }
  const unsubscribe = weekly.subscribe(redraw)
  redraw()
  return () => {
    unsubscribe()
    release?.()
  }
}
