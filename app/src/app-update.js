// Display-only. The native updater owns all package, install and trust decisions.
const steps = {
  checking: ['Checking for updates', 'Looking for a signed release…'],
  download: ['Downloading Toptick', 'Keep working while the update downloads.'],
  verify: ['Verifying update', 'Checking the downloaded files…'],
  prepare: ['Preparing update', 'Unpacking the new version…'],
  ready: ['Update ready', 'Quit Toptick normally to install, then reopen.'],
  install: ['Installing update', 'Wait until installation finishes before reopening.'],
  current: ['Up to date', 'You have the latest version of Toptick.'],
  available: ['Update available', 'Open Toptick → Check for App Updates…'],
}
const issues = {
  101: ['Update server unavailable', 'Check your connection, then try again.'],
  102: ['Update could not be verified', 'Try again. Only verified updates can install.'],
  103: ['Not enough space', 'Free at least 5 GB, then try again.'],
  104: ['Cannot write update files', 'Check folder permissions and try again.'],
  105: ['Installation interrupted', 'Close all copies of Toptick and try again.'],
  106: ['Updates unavailable here', 'Run the installed app from a writable folder.'],
  107: ['Update interrupted', 'Reopen Toptick and check for updates again.'],
}
export function updateDisplay({ stage, code, version, progress } = {}) {
  const failed = stage === 'error'
  if (typeof stage !== 'string' || (!failed && !Object.hasOwn(steps, stage))) return
  const id = Number.isInteger(code) && Object.hasOwn(issues, code) ? code : 107
  const [title, detail] = failed ? issues[id] : steps[stage]
  const number =
    typeof version === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}(-preview\.\d{1,5})?$/.test(version)
      ? version
      : ''
  const percent =
    ['download', 'prepare'].includes(stage) &&
    Number.isInteger(progress) &&
    progress >= 0 &&
    progress <= 100
      ? progress
      : null
  const active = ['checking', 'download', 'verify', 'prepare', 'install'].includes(stage)
  return {
    stage,
    title,
    detail,
    active,
    percent,
    tag: failed ? 'TT-' + id : percent !== null ? percent + '%' : number,
  }
}

export function updateNotice() {
  let node,
    timer,
    dismissed = false,
    previous
  function close() {
    clearTimeout(timer)
    node?.remove()
    node = undefined
  }
  return (data) => {
    const view = updateDisplay(data)
    if (!view) {
      dismissed = false
      return close()
    }
    const { stage, title, detail, active, percent, tag } = view
    if (!active || stage === 'checking' || data?.reveal) dismissed = false
    if (dismissed) return
    if (!node) {
      node = document.createElement('div')
      node.id = 'appUpdate'
      node.setAttribute('role', 'region')
      node.setAttribute('aria-label', 'Toptick app update')
      node.innerHTML =
        '<div role="status" aria-live="polite" aria-atomic="true"><strong></strong><span></span></div><b></b><button type="button" aria-label="Dismiss update status">×</button><progress max="100" aria-label="Update progress"></progress>'
      node.querySelector('button').onclick = () => {
        dismissed = node.dataset.active === 'true'
        close()
      }
      document.body.append(node)
      previous = null
    }
    if (stage !== previous || stage === 'error') {
      node.dataset.stage = stage
      node.dataset.active = String(active)
      node.querySelector('strong').textContent = title
      node.querySelector('span').textContent = detail
      node
        .querySelector('strong')
        .setAttribute('aria-label', stage === 'error' ? title + ' · ' + tag : title)
      previous = stage
    }
    node.querySelector('b').textContent = tag
    const bar = node.querySelector('progress')
    bar.hidden = !active
    if (percent === null) bar.removeAttribute('value')
    else bar.value = percent
    clearTimeout(timer)
    if (!active) timer = setTimeout(close, stage === 'current' ? 3500 : 15000)
  }
}
