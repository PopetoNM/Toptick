import {
  BookOpen,
  ChartSpline,
  Check,
  ChevronDown,
  ClipboardPaste,
  CodeXml,
  CopyPlus,
  Eye,
  EyeOff,
  FileCode2,
  PanelLeft,
  Play,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  createElement,
} from 'lucide'
import { escapeCode as escape } from './markup.js'

const maxSource = 32000
const maxStudies = 4
const maxPanes = 2
const sources = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume']

export const pineExamples = [
  {
    name: 'EMA crossover',
    overlay: true,
    source: `//@version=6
indicator("EMA crossover", overlay=true)

fastLen = input.int(9, "Fast length", minval=1)
slowLen = input.int(21, "Slow length", minval=1)
src = input.source(close, "Source")

fast = ta.ema(src, fastLen)
slow = ta.ema(src, slowLen)
plot(fast, "Fast EMA", color=#36CDA6, linewidth=2)
plot(slow, "Slow EMA", color=#FFAA54, linewidth=2)

// Mark the bar where the fast EMA crosses the slow EMA.
up = ta.crossover(fast, slow)
down = ta.crossunder(fast, slow)
plotshape(up, "Cross up", shape.triangleup, location.belowbar, #36CDA6)
plotshape(down, "Cross down", shape.triangledown, location.abovebar, #FF666E)`,
  },
  {
    name: 'Bollinger Bands',
    overlay: true,
    source: `//@version=6
indicator("Bollinger Bands", overlay=true)

length = input.int(20, "Length", minval=2)
mult = input.float(2.0, "Deviations", minval=0.1, step=0.1)
src = input.source(close, "Source")

basis = ta.sma(src, length)
width = mult * ta.stdev(src, length)
plot(basis, "Basis", color=#FFAA54)
upper = plot(basis + width, "Upper", color=#579DFF)
lower = plot(basis - width, "Lower", color=#579DFF)
fill(upper, lower, color=color.new(#579DFF, 90))`,
  },
  {
    name: 'RSI',
    overlay: false,
    source: `//@version=5
indicator("RSI", overlay=false)

length = input.int(14, "Length", minval=1)
src = input.source(close, "Source")
lineColor = input.color(#BA94FF, "Line color")

plot(ta.rsi(src, length), "RSI", color=lineColor, linewidth=2)
hline(70, "Overbought", color=#FF666E)
hline(50, "Midpoint", color=#737985)
hline(30, "Oversold", color=#36CDA6)`,
  },
  {
    name: 'MACD',
    overlay: false,
    source: `//@version=6
indicator("MACD", overlay=false)

fastLen = input.int(12, "Fast length", minval=1)
slowLen = input.int(26, "Slow length", minval=1)
signalLen = input.int(9, "Signal smoothing", minval=1)

macd = ta.ema(close, fastLen) - ta.ema(close, slowLen)
signal = ta.ema(macd, signalLen)
plot(macd, "MACD", color=#579DFF, linewidth=2)
plot(signal, "Signal", color=#FFAA54, linewidth=2)
hline(0, "Zero", color=#737985)`,
  },
]

function icon(shape) {
  return createElement(shape, {
    width: 16,
    height: 16,
    'stroke-width': 1.7,
    'aria-hidden': 'true',
  }).outerHTML
}

function button(action, shape, title, label = '') {
  return `<button type="button" data-pine="${action}" title="${escape(title)}"
    aria-label="${escape(title)}">${icon(shape)}${label && `<span>${label}</span>`}</button>`
}

// Only the escaped text and fixed token classes enter the presentation layer.
const tokens =
  /\/\/[^\n]*|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|#[\da-fA-F]{6,8}\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|:=|=>|[+*/%=<>?:-]/g
const keywords = new Set(
  'if else switch for in while break continue var varip const simple series export method type int float string color bool true false na and or not'.split(
    ' ',
  ),
)
const builtins = new Set([...sources, 'time', 'bar_index', 'last_bar_index', 'timenow'])

export function highlightPine(source) {
  let html = '',
    start = 0
  for (const match of source.matchAll(tokens)) {
    const word = match[0],
      next = match.index + word.length
    let type
    if (word.startsWith('//')) type = word.startsWith('//@') ? 'directive' : 'comment'
    else if (/^["']/.test(word)) type = 'string'
    else if (/^[\d#]/.test(word)) type = 'number'
    else if (!/^\w/.test(word)) type = 'operator'
    else if (source[next] === '.') type = 'namespace'
    else if (source[next] === '(') type = 'function'
    else if (keywords.has(word)) type = 'keyword'
    else if (builtins.has(word)) type = 'series'
    else continue
    html +=
      escape(source.slice(start, match.index)) + `<span class="pe-${type}">${escape(word)}</span>`
    start = next
  }
  return html + escape(source.slice(start))
}

export function pineBlockEdit(text, start, end, action) {
  if (action === 'indent' && start === end)
    return { from: start, to: end, value: '    ', start: start + 4, end: start + 4 }
  const from = text.slice(0, start).lastIndexOf('\n') + 1
  const stop = end > start && text[end - 1] === '\n' ? end - 1 : end
  const newline = text.indexOf('\n', stop)
  const to = newline < 0 ? text.length : newline
  const lines = text.slice(from, to).split('\n')
  const uncomment = action === 'comment' && lines.every((line) => /^\s*(\/\/|$)/.test(line))
  const result = lines.map((line) => {
    if (action === 'indent') return '    ' + line
    if (action === 'outdent') return line.replace(/^(\t| {1,4})/, '')
    return uncomment ? line.replace(/^(\s*)\/\/ ?/, '$1') : '// ' + line
  })
  const value = result.join('\n')
  const cursor = Math.max(from, start + result[0].length - lines[0].length)
  return { from, to, value, start: cursor, end: Math.max(cursor, end + value.length - (to - from)) }
}

// Replace by instance ID so chart copies of one saved script stay independent.
export function withPineStudy(studies, study) {
  const others = studies.filter((item) => item.id !== study.id)
  if (others.length >= maxStudies)
    throw Error('Four Pine indicators are already on this chart. Remove one before adding another.')
  if (!study.overlay && others.filter((item) => !item.overlay).length >= maxPanes)
    throw Error('Both Pine panes are in use. Remove a pane before adding another.')
  return others.length === studies.length
    ? [...studies, study]
    : studies.map((item) => (item.id === study.id ? study : item))
}

function inputField(field, value, index) {
  const attrs = `data-field="${index}" name="${escape(field.key)}"`
  const options = field.options?.length
    ? field.options
    : field.type === 'source'
      ? [...new Set([...sources, field.defval])]
      : null
  let control
  if (options) {
    control = `<select ${attrs}>${options
      .map(
        (option) =>
          `<option value="${escape(option)}" ${option === value ? 'selected' : ''}>${escape(option)}</option>`,
      )
      .join('')}</select>`
  } else if (field.type === 'bool') {
    control = `<input type="checkbox" ${attrs} ${value ? 'checked' : ''}>`
  } else if (field.type === 'float' || field.type === 'int') {
    const step = field.step ?? (field.type === 'int' ? 1 : 'any')
    control = `<input type="number" ${attrs} value="${escape(value)}" step="${escape(step)}" required
      ${field.minval == null ? '' : `min="${escape(field.minval)}"`}
      ${field.maxval == null ? '' : `max="${escape(field.maxval)}"`}>`
  } else if (field.type === 'color') {
    control = `<input type="color" ${attrs} value="${escape(String(value).slice(0, 7))}">`
  } else {
    control = `<input type="text" ${attrs} value="${escape(value)}">`
  }
  return `<label class="pe-field" title="${escape(field.tooltip || field.title || field.key)}">
    <span>${escape(field.title || field.key)}${field.tooltip ? ' ⓘ' : ''}</span>${control}</label>`
}

const titleFrom = (source) =>
  source.match(/^[ \t]*indicator\s*\(\s*(?:title\s*=\s*)?["']([^"'\n]+)/m)?.[1]?.slice(0, 80) || ''
const inputDeclarations = (code) =>
  code
    .split('\n')
    .filter((line) => /\binput\s*(?:\.\w+)?\s*\(/.test(line))
    .map((line) => line.trim())
    .join('\n')

function layout(symbol) {
  return `<div class="pine-editor">
    <div class="pe-sidebar">
      <div class="pe-actions">
        ${button('new', Plus, 'New blank script', 'New')}
        ${button('paste', ClipboardPaste, 'Paste a script into a new draft', 'Paste script')}
      </div>
      <div class="pe-list"></div>
      ${button('help', BookOpen, 'Guide and shortcuts', 'Guide & shortcuts')}
    </div>
    <div class="pe-main">
      <div class="pe-toolbar">
        ${button('library', PanelLeft, 'Toggle script library')}
        <input id="pineName" aria-label="Script name" placeholder="Untitled indicator" maxlength="80" autocomplete="off" spellcheck="false">
        <i class="pe-dirty" title="Unsaved edits" hidden></i>
        ${button('save', Save, 'Save to library (⌘/Ctrl S)', 'Save')}
        ${button('copy', CopyPlus, 'Save as a new script')}
        ${button('run', Play, 'Run without applying (⌘/Ctrl Shift Enter)', 'Run')}
        ${button('apply', Plus, 'Add to chart (⌘/Ctrl Enter)', 'Add to chart')}
      </div>
      <div class="pe-code">
        <pre class="pe-gutter" aria-hidden="true"></pre>
        <pre class="pe-highlight" aria-hidden="true"></pre>
        <textarea id="pineSource" aria-label="Pine Script source" autocomplete="off"
          autocorrect="off" autocapitalize="off" spellcheck="false" wrap="off" maxlength="${maxSource}"
          placeholder="Paste an indicator here or start with an example"></textarea>
      </div>
      <div class="pe-info">
        ${button('inputs', SlidersHorizontal, 'Toggle inputs', 'Inputs')}
        ${button('reset', RotateCcw, 'Reset inputs to script defaults', 'Reset')}
        <span class="pe-cursor"></span>
        <span class="pe-count"></span>
      </div>
      <div class="pe-fields" id="pineInputs"></div>
      <div class="pe-bottom">
        <div class="pe-status" role="status" aria-live="polite"></div>
        <span class="pe-symbol">${escape(symbol)} · Local OHLCV</span>
      </div>
    </div>
    <dialog class="pe-question" aria-labelledby="pineQuestion"></dialog>
  </div>`
}

export function openPineEditor({
  s,
  db,
  symbol,
  modal,
  close,
  changed,
  run,
  initialId,
  initialRecord,
}) {
  modal('Pine Editor', layout(symbol))
  const root = document.querySelector('.pine-editor')
  const dialog = root.closest('dialog')
  const find = (selector) => root.querySelector(selector)
  const action = (id) => find(`[data-pine="${id}"]`)
  const list = find('.pe-list'),
    name = find('#pineName'),
    source = find('#pineSource'),
    gutter = find('.pe-gutter'),
    highlight = find('.pe-highlight'),
    status = find('.pe-status'),
    fields = find('.pe-fields'),
    question = find('.pe-question')
  const heading = dialog.querySelector('.heading')
  heading?.insertAdjacentHTML('afterbegin', icon(CodeXml))
  heading
    ?.querySelector('button')
    ?.insertAdjacentHTML('beforebegin', '<span class="pe-version">Pine v5 / v6</span>')

  const studies = () => s.pine?.[symbol] ?? []
  const library = () => db.pineScripts ?? []
  const narrow = matchMedia('(max-width: 720px)')
  let studyId, libraryId, example, baseline, autoName, declarations, loadedSource
  let inputs = {},
    schema = [],
    revision = 0,
    lines = 0,
    expanded = true,
    captureTab = true

  function report(message, kind = '') {
    status.dataset.kind = kind
    status.textContent = message
    status.scrollTop = 0
    const location = kind === 'error' && /(?:at |line )(\d+):(\d+)/i.exec(message)
    if (location) {
      const row = Number(location[1]) - 1
      const lines = source.value.split('\n')
      if (row < 0 || row >= lines.length) return
      const jump = document.createElement('button')
      jump.type = 'button'
      jump.textContent = 'Go to line ' + (row + 1)
      jump.onclick = () => {
        source.focus()
        const start = row ? lines.slice(0, row).join('\n').length + 1 : 0
        source.setSelectionRange(start, start + lines[row].length)
        const height = parseFloat(getComputedStyle(source).lineHeight)
        source.scrollTop = Math.max(0, row * height - source.clientHeight / 2)
        cursor()
      }
      status.prepend(jump)
    }
  }
  function showLibrary(show) {
    root.classList.toggle('pe-folded', !show)
    action('library').setAttribute('aria-expanded', show)
  }
  function signature() {
    return JSON.stringify([name.value, source.value, inputs])
  }
  function refresh() {
    const dirty = signature() !== baseline
    find('.pe-dirty').hidden = !dirty
    name.title = (name.value || name.placeholder) + (dirty ? ' · Unsaved edits' : '')
    action('copy').hidden = !libraryId
    action('reset').hidden = !Object.keys(inputs).length
    const apply = action('apply')
    const label = studyId ? 'Update chart' : 'Add to chart'
    if (apply.textContent === label) return
    apply.innerHTML = icon(studyId ? Check : Plus) + `<span>${label}</span>`
    apply.title = label + ' (⌘/Ctrl Enter)'
    apply.setAttribute('aria-label', apply.title)
  }
  function prompt(title, body, accept, proceed, style = 'sell') {
    question.innerHTML = `<h2 id="pineQuestion">${escape(title)}</h2>${body}
      <div>${proceed ? '<button type="button" class="muted" autofocus>Cancel</button>' : ''}
      <button type="button" class="${proceed ? style : 'blue'}" data-confirm>${accept}</button></div>`
    question.onclick = (event) => {
      const button = event.target.closest('button')
      if (!button) return
      question.close()
      if (button.hasAttribute('data-confirm')) proceed?.()
    }
    question.showModal()
  }
  function guard(proceed) {
    if (signature() === baseline) return proceed()
    prompt(
      'Discard unsaved edits?',
      `<p>Your changes to <b>${escape(name.value || name.placeholder)}</b> will be lost.</p>`,
      'Discard',
      proceed,
    )
  }
  function help() {
    prompt(
      'Pine Editor',
      `<p>Paste a Pine v5 or v6 indicator using the current chart’s local OHLCV bars. Run checks the script and loads its inputs. Save keeps a local library copy. Applying saves a separate copy on ${escape(symbol)}.</p>
      <p>Supports <code>plot</code>, <code>hline</code>, <code>plotshape</code>, <code>plotchar</code> and <code>fill</code>. Strategies, imports, request calls and drawing objects are unavailable. PineTS runs locally. Check results before relying on an indicator.</p>
      <p>Up to 32,000 characters, four indicators and two separate Pine panes per symbol, including hidden studies.</p>
      <dl>
        <dt>⌘ / Ctrl + S</dt><dd>Save to library</dd>
        <dt>⌘ / Ctrl + Enter</dt><dd>Apply to chart</dd>
        <dt>⌘ / Ctrl + Shift + Enter</dt><dd>Run only</dd>
        <dt>⌘ / Ctrl + /</dt><dd>Toggle comment</dd>
        <dt>Tab / Shift + Tab</dt><dd>Indent / outdent</dd>
        <dt>Ctrl + M</dt><dd>Toggle Tab focus</dd>
      </dl>`,
      'Done',
    )
  }
  function renderList() {
    function section(kind, title, records, empty) {
      return (
        `<h3>${title}</h3>` +
        (records.length
          ? records
              .map((record, index) => {
                const active = kind === 'study'
                const selected = active
                  ? record.id === studyId
                  : kind === 'saved'
                    ? !studyId && record.id === libraryId
                    : record === example
                const title = escape(record.name)
                return `<div class="pe-item" data-kind="${kind}" data-index="${index}">
          <button type="button" data-pine="edit" aria-pressed="${selected}" title="${title}">
          ${icon(record.overlay === false ? ChartSpline : FileCode2)}<span>${title}</span></button>
          ${active ? button('visibility', record.hidden ? EyeOff : Eye, (record.hidden ? 'Show ' : 'Hide ') + record.name) : ''}
          ${kind === 'example' ? '' : button('remove', Trash2, (active ? 'Remove ' : 'Delete ') + record.name)}
          </div>`
              })
              .join('')
          : `<p>${empty}</p>`)
      )
    }
    list.innerHTML =
      section(
        'study',
        `On chart · ${escape(symbol)} <small>${studies().length} / ${maxStudies}</small>`,
        studies(),
        'No Pine studies on this chart',
      ) +
      (s.hideStudies ? button('reveal', Eye, 'Show all hidden studies', 'Show all studies') : '') +
      section('saved', 'My scripts', library(), 'Saved scripts appear here') +
      section('example', 'Examples', pineExamples)
  }
  function selectItem(row, task) {
    const { kind, index } = row.dataset
    const records = kind === 'study' ? studies() : kind === 'saved' ? library() : pineExamples
    const item = records[index]
    if (task === 'edit') {
      if (row.querySelector('button').ariaPressed === 'true') {
        if (narrow.matches) showLibrary(false)
        source.focus()
      } else guard(() => load(kind, item))
    } else if (task === 'visibility') {
      item.hidden = !item.hidden
      if (!item.hidden) s.hideStudies = false
      changed()
      renderList()
    } else if (task === 'remove') {
      const active = kind === 'study'
      const message = active
        ? `Remove this study from ${escape(symbol)}? Any saved library copy will stay in My scripts.`
        : 'Delete this script from My scripts? Copies on your charts will stay in place.'
      prompt(item.name, `<p>${message}</p>`, active ? 'Remove' : 'Delete', () => {
        invalidate()
        records.splice(index, 1)
        if (active && item.id === studyId) studyId = undefined
        if (!active && item.id === libraryId) libraryId = undefined
        changed()
        renderList()
        refresh()
      })
    }
  }

  function syncScroll() {
    gutter.style.transform = `translateY(${-source.scrollTop}px)`
    highlight.style.transform = `translate(${-source.scrollLeft}px,${-source.scrollTop}px)`
  }
  function cursor() {
    const pos =
      source.selectionDirection === 'backward' ? source.selectionStart : source.selectionEnd
    const before = source.value.slice(0, pos)
    const line = before.split('\n').length
    const column = pos - before.lastIndexOf('\n')
    find('.pe-cursor').textContent = `Ln ${line}, Col ${column}`
    find('.pe-code').style.setProperty('--pe-line', line - 1)
  }
  function paint() {
    const code = source.value
    const count = code.split('\n').length
    if (count !== lines) {
      lines = count
      gutter.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n')
    }
    highlight.innerHTML = highlightPine(code) + '\n'
    find('.pe-count').textContent = `${code.length.toLocaleString('en-US')} / 32,000`
    cursor()
    syncScroll()
  }

  function showInputs() {
    const toggle = action('inputs')
    toggle.innerHTML = icon(SlidersHorizontal) + `Inputs (${schema.length})` + icon(ChevronDown)
    toggle.disabled = !schema.length
    fields.hidden = !schema.length || !expanded
    toggle.setAttribute('aria-expanded', !fields.hidden)
  }
  function renderFields() {
    let group
    fields.innerHTML = schema
      .map((field, index) => {
        const heading =
          field.group && group !== field.group ? `<h3>${escape(field.group)}</h3>` : ''
        group = field.group
        const value = Object.hasOwn(inputs, field.key) ? inputs[field.key] : field.defval
        return heading + inputField(field, value, index)
      })
      .join('')
    showInputs()
  }
  function valid() {
    if (!source.value.trim() || source.value.length > maxSource) {
      report('Enter a Pine indicator with up to 32,000 characters.', 'error')
      source.focus()
      return false
    }
    const invalid = fields.querySelector(':invalid')
    if (invalid) {
      expanded = true
      showInputs()
      invalid.reportValidity()
      return false
    }
    return true
  }
  function draft() {
    return {
      name: name.value.trim() || titleFrom(source.value) || name.placeholder,
      source: source.value,
      inputs: { ...inputs },
    }
  }
  function save(copy, replace = false) {
    if (!valid()) return
    const entry = draft()
    const old = !copy && library().find((item) => item.id === libraryId)
    if (!replace && old && old.source !== loadedSource && old.source !== entry.source)
      return prompt(
        'Replace saved script?',
        '<p>The library copy has different code. Use Save as a new script to keep both.</p>',
        'Replace',
        () => save(false, true),
      )
    if (copy && entry.name === library().find((item) => item.id === libraryId)?.name)
      entry.name = entry.name.slice(0, 73) + ' (copy)'
    if (old) Object.assign(old, entry)
    else {
      libraryId = crypto.randomUUID()
      ;(db.pineScripts ??= []).unshift({ id: libraryId, ...entry })
    }
    example = undefined
    loadedSource = entry.source
    name.value = entry.name
    baseline = signature()
    changed()
    renderList()
    refresh()
    report('Saved to My scripts. Chart copies change only when you apply.', 'success')
  }
  function busy(value) {
    action('run').disabled = action('apply').disabled = value
    root.setAttribute('aria-busy', value)
  }
  function invalidate() {
    revision++
    busy(false)
  }
  async function evaluate(apply = false) {
    if (!valid() || action('run').disabled) return
    const current = ++revision
    const snapshot = draft()
    busy(true)
    report('Running on local bars…')
    try {
      const result = await run(snapshot.source, snapshot.inputs)
      if (current !== revision || !root.isConnected || !dialog.open) return
      schema = result.inputs
      renderFields()
      if (!name.value && result.title) name.value = result.title.slice(0, 80)
      refresh()
      const { plots, warnings, overlay } = result
      const info = `${plots.length} plot${plots.length === 1 ? '' : 's'} · ${overlay ? 'Price chart' : 'Separate pane'}`
      report([info, ...warnings].join(' · '), warnings.length ? 'warning' : 'success')
      if (apply && !question.open) {
        const next = withPineStudy(studies(), {
          id: studyId ?? crypto.randomUUID(),
          ...draft(),
          overlay,
          hidden: false,
          ...(libraryId && { libraryId }),
        })
        const commit = () => {
          ;(s.pine ??= {})[symbol] = next
          s.hideStudies = false
          changed()
          finish()
        }
        if (warnings.length)
          prompt(
            'Apply with warnings?',
            `<p>${escape(warnings.join(' '))}</p>`,
            'Apply',
            commit,
            'blue',
          )
        else commit()
      }
    } catch (error) {
      if (current === revision) report(error.message || String(error), 'error')
    } finally {
      if (current === revision) busy(false)
    }
  }

  function load(kind, item = {}) {
    invalidate()
    studyId = kind === 'study' ? item.id : undefined
    libraryId =
      kind === 'saved' ? item.id : library().find((entry) => entry.id === item.libraryId)?.id
    example = kind === 'example' ? item : undefined
    source.value = item.source || ''
    loadedSource = source.value
    declarations = inputDeclarations(source.value)
    name.value = item.name || ''
    autoName = !name.value || name.value === titleFrom(source.value)
    inputs = { ...item.inputs }
    schema = []
    baseline = signature()
    renderList()
    renderFields()
    refresh()
    if (narrow.matches) showLibrary(false)
    source.focus()
    source.setSelectionRange(0, 0)
    source.scrollTop = source.scrollLeft = 0
    paint()
    if (kind === 'example' || kind === 'study') evaluate()
    else
      report(
        kind === 'saved'
          ? 'Run to load inputs. Applying adds a new copy to the chart.'
          : 'Paste a Pine v5 or v6 indicator here with ⌘V or Ctrl+V.',
      )
  }

  async function paste() {
    load('new')
    const current = revision
    let text
    try {
      text = await navigator.clipboard.readText()
    } catch {
      // File-based WebKit can require a native paste gesture instead.
      return
    }
    if (!text || current !== revision || !root.isConnected || !dialog.open) return
    if (text.length > maxSource) return report('Paste up to 32,000 characters.', 'error')
    source.value = text
    source.oninput()
    source.setSelectionRange(0, 0)
  }
  source.onpaste = (event) => {
    const text = event.clipboardData?.getData('text/plain')
    if (!text) return
    // A whole pasted indicator can replace an untouched example in one step.
    const replace = example && signature() === baseline && /^\/\/@version\s*=/m.test(text)
    const remaining = replace
      ? 0
      : source.value.length - (source.selectionEnd - source.selectionStart)
    if (remaining + text.replace(/\r\n?/g, '\n').length > maxSource) {
      event.preventDefault()
      report('Paste up to 32,000 characters. Nothing was inserted.', 'error')
    } else if (replace) source.select()
  }
  source.onscroll = syncScroll
  source.onselect = source.onkeyup = source.onclick = cursor
  source.oninput = () => {
    invalidate()
    // Pine input IDs are positional. Never apply old values to a new declaration.
    const nextDeclarations = inputDeclarations(source.value)
    const reset = declarations !== nextDeclarations && Object.keys(inputs).length > 0
    if (declarations !== nextDeclarations) {
      declarations = nextDeclarations
      schema = []
      inputs = {}
      renderFields()
    }
    if (autoName) name.value = titleFrom(source.value)
    paint()
    refresh()
    report(
      reset
        ? 'Input declarations changed. Run to reload defaults.'
        : 'Run to check edits or apply directly to the chart.',
    )
  }
  name.oninput = () => {
    autoName = !name.value
    refresh()
  }
  fields.oninput = (event) => {
    const control = event.target
    const field = schema[control.dataset.field]
    let value = control.value
    if (field.type === 'bool') value = control.checked
    if (field.type === 'int' || field.type === 'float')
      value = control.value === '' ? null : Number(value)
    if (field.type === 'color')
      value = value.toUpperCase() + String(inputs[field.key] ?? field.defval).slice(7)
    if (value === field.defval) delete inputs[field.key]
    else inputs = { ...inputs, [field.key]: value }
    invalidate()
    refresh()
    report('Input changed. Run to check or apply to the chart.')
  }

  const handlers = {
    library: () => showLibrary(root.classList.contains('pe-folded')),
    new: () => guard(() => load('new')),
    paste: () => guard(paste),
    help,
    run: () => evaluate(),
    apply: () => evaluate(true),
    save: () => save(false),
    copy: () => save(true),
    inputs() {
      expanded = !expanded
      showInputs()
    },
    reset() {
      inputs = {}
      invalidate()
      renderFields()
      refresh()
      evaluate()
    },
    reveal() {
      s.hideStudies = false
      changed()
      renderList()
    },
  }
  root.onclick = (event) => {
    const button = event.target.closest('[data-pine]')
    if (!button) return
    const row = button.closest('.pe-item')
    if (row) selectItem(row, button.dataset.pine)
    else handlers[button.dataset.pine]()
  }

  function editBlock(task) {
    const edit = pineBlockEdit(source.value, source.selectionStart, source.selectionEnd, task)
    if (source.value.length + edit.value.length - (edit.to - edit.from) > maxSource)
      return report('Limit the script to 32,000 characters.', 'error')
    source.setSelectionRange(edit.from, edit.to)
    // Keep block edits in the native textarea undo history when supported.
    if (!document.execCommand('insertText', false, edit.value)) {
      source.setRangeText(edit.value, edit.from, edit.to)
      source.oninput()
    }
    source.setSelectionRange(edit.start, edit.end)
    cursor()
  }
  const life = new AbortController()
  const options = { signal: life.signal }
  function finish() {
    life.abort()
    invalidate()
    close()
  }
  function dismiss(event) {
    event.stopPropagation()
    event.preventDefault()
    if (question.open) question.close()
    else guard(finish)
  }
  heading?.querySelector('[data-do="dismiss"]')?.addEventListener('click', dismiss, options)
  dialog.addEventListener('cancel', dismiss, options)
  dialog.addEventListener(
    'close',
    () => {
      // The shared dialog may reopen before a previous close event arrives.
      if (dialog.open && root.isConnected) return
      invalidate()
      life.abort()
    },
    options,
  )
  dialog.addEventListener(
    'keydown',
    (event) => {
      event.stopPropagation()
      if (event.isComposing || question.open) return
      const key = event.key.toLowerCase()
      const command = event.metaKey || event.ctrlKey
      if (key === 'escape') return dismiss(event)
      if (command && key === 's') {
        event.preventDefault()
        save(false)
      } else if (command && key === 'enter') {
        event.preventDefault()
        evaluate(!event.shiftKey)
      } else if (event.target === source) {
        if (event.ctrlKey && key === 'm') {
          event.preventDefault()
          captureTab = !captureTab
          report(
            captureTab ? 'Tab indents code.' : 'Tab moves focus. Press Ctrl+M to indent again.',
          )
        } else if ((key === 'tab' && captureTab && !command) || (command && key === '/')) {
          event.preventDefault()
          editBlock(key === '/' ? 'comment' : event.shiftKey ? 'outdent' : 'indent')
        } else if (key === 'enter' && !command && !event.altKey) {
          const before = source.value.slice(0, source.selectionStart).split('\n').at(-1)
          const indent = before.match(/^[ \t]+/)?.[0]
          if (indent && document.execCommand('insertText', false, '\n' + indent))
            event.preventDefault()
        }
      }
    },
    options,
  )
  dialog.addEventListener('keyup', (event) => event.stopPropagation(), options)

  narrow.addEventListener('change', () => showLibrary(!narrow.matches), options)
  showLibrary(!narrow.matches)
  const active = studies().find((item) => item.id === initialId) ?? studies()[0]
  if (initialRecord?.imported) {
    load('new', initialRecord)
    baseline = ''
    refresh()
    report('Imported as a draft. Review the source, then Run to check compatibility.')
  } else if (initialRecord) load(initialRecord.id ? 'saved' : 'example', initialRecord)
  else if (active) load('study', active)
  else load('example', pineExamples[0])
}
