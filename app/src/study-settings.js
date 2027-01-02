import { inspector, page, tab, footer, popover, button, closePopover } from './inspector.js'
import { intervals, sessionDefaults, sessionZones, studyState } from './study-options.js'
import { escapeHtml as esc } from './markup.js'

export const lineSizes = { 1: '1 px', 2: '2 px', 3: '3 px', 4: '4 px' }
export const colorField = (key, name) => [key, name, 'color']
export const numberField = (key, name, min, max, step = 1) => [key, name, 'number', min, max, step]

function fieldHtml(field) {
  if (typeof field === 'string') return '<h3>' + esc(field) + '</h3>'
  const [key, label, type, min, max, step] = field
  const attr = 'name="' + esc(key) + '"'
  if (type === 'check')
    return '<label class="tick"><input type="checkbox" ' + attr + '>' + esc(label) + '</label>'
  let control
  if (typeof type === 'object')
    control =
      '<select ' +
      attr +
      '>' +
      Object.entries(type)
        .map(([v, n]) => '<option value="' + esc(v) + '">' + esc(n) + '</option>')
        .join('') +
      '</select>'
  else if (type === 'formula')
    control =
      '<textarea ' + attr + ' spellcheck="false" required maxlength="' + min + '"></textarea>'
  else if (type === 'datetime-local')
    control = '<input type="datetime-local" step="1" required ' + attr + '>'
  else if (type === 'time')
    control =
      '<input type="time" required ' +
      attr +
      '> – <input type="time" required name="' +
      esc(min) +
      '" aria-label="Session end">'
  else if (type === 'number')
    control =
      '<input type="number" required ' +
      attr +
      (min == null ? '' : ' min="' + esc(min) + '"') +
      (max == null ? '' : ' max="' + esc(max) + '"') +
      ' step="' +
      esc(step) +
      '">'
  else if (type === 'color') control = '<input type="color" ' + attr + '>'
  else
    control =
      '<input type="text" ' +
      attr +
      ' maxlength="' +
      (min || 80) +
      '" ' +
      (type === 'optional' ? '' : 'required') +
      '>'
  return '<label class="setting-row"><span>' + esc(label) + '</span>' + control + '</label>'
}

// Inputs stay in a private draft until Ok, including after resetting defaults.
export function studySettings({
  modal,
  title,
  description,
  defaults,
  values,
  inputs,
  style,
  save,
  first = 'inputs',
  intraday = false,
}) {
  const keys = Object.keys(intervals).filter(
    (key) => !intraday || ['seconds', 'minutes', 'hours'].includes(key),
  )
  const fields = keys.map((key) => ['visible-' + key, intervals[key], 'check'])
  modal(
    title,
    '<form id="studySettings" class="inspector">' +
      '<div role="tablist">' +
      tab('inputs', 'Inputs') +
      tab('style', 'Style') +
      tab('visibility', 'Visibility') +
      '</div>' +
      page(
        'inputs',
        inputs.map(fieldHtml).join('') + (description ? '<p>' + esc(description) + '</p>' : ''),
      ) +
      page('style', style.map(fieldHtml).join('')) +
      page('visibility', '<h3>Show on intervals</h3>' + fields.map(fieldHtml).join('')) +
      '<output role="alert"></output>' +
      footer() +
      '</form>',
  )
  const form = document.getElementById('studySettings')
  const dialog = form.closest('dialog')
  const output = form.querySelector('output')
  const controls = [...form.querySelectorAll('[name]')]
  function apply(data) {
    for (const el of controls) {
      const key = el.name
      if (key.startsWith('visible-')) el.checked = data.visibility?.[key.slice(8)] !== false
      else if (el.type === 'checkbox') el.checked = data[key] ?? defaults[key]
      else el.value = data[key] ?? defaults[key] ?? ''
    }
    output.textContent = ''
  }
  const show = inspector(form, { key: 'indicator', first, defaults, apply })
  show(first)
  const reset = form.querySelector('.template')
  reset.firstChild.textContent = 'Defaults'
  reset.onclick = () =>
    popover(reset, (p) =>
      p.append(
        button('Reset settings', () => {
          apply(defaults)
          closePopover()
          reset.focus()
        }),
      ),
    )
  apply(values)
  form.onsubmit = (e) => {
    e.preventDefault()
    const result = { visibility: {} }
    for (const el of controls) {
      const key = el.name
      if (key.startsWith('visible-')) result.visibility[key.slice(8)] = el.checked
      else
        result[key] =
          el.type === 'checkbox'
            ? el.checked
            : el.type === 'number' || typeof defaults[key] === 'number'
              ? Number(el.value)
              : el.value
    }
    try {
      save(result)
      dialog.close()
    } catch (error) {
      output.textContent = error.message
      show('inputs')
    }
  }
}

export function sessionSettings({ s, symbol, modal, changed, first }) {
  const state = studyState(s, symbol)
  const zones = Object.fromEntries(Object.keys(sessionZones).map((zone) => [zone, zone]))
  const inputs = [
    ['names', 'Show session names', 'check'],
    ['lines', 'Draw session open and close lines', 'check'],
    ['ticks', 'Show tick range for each session', 'check'],
    ['average', 'Show average price per session', 'check'],
  ]
  for (const [i, name] of ['First session', 'Second session', 'Third session'].entries())
    inputs.push(
      name,
      ['show' + i, 'Show session', 'check'],
      ['name' + i, 'Displayed name', 'text', 32],
      ['start' + i, 'Session time', 'time', 'end' + i],
      ['zone' + i, 'Session timezone', zones],
      colorField('color' + i, 'Session color'),
    )
  studySettings({
    modal,
    title: 'Trading sessions',
    values: state.sessions || {},
    defaults: sessionDefaults,
    first,
    intraday: true,
    inputs,
    style: [numberField('opacity', 'Fill opacity (%)', 0, 100), ['width', 'Line width', lineSizes]],
    description:
      'Uses the local time of each session and the available intraday bars. The average is the mean of their closes.',
    save(data) {
      if (!state.sessions) {
        state.collapsed = false
        s.hideStudies = false
      }
      state.sessions = { ...state.sessions, ...data }
      changed()
    },
  })
}
