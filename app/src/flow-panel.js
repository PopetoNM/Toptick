import { letter, maxColumns, profileMethods, sierraMethod } from './orderflow.js'
import { clock, date } from './engine.js'
import { flowDefaults, liveOptions, liveSettings, sessionPreset } from './live-flow.js'
import { flowThemes, formatVolume, volumeNote } from './flow-chart.js'
import { formatPrice, isExtra, market, sourceZone } from './markets.js'
const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
  .format
const sign = (n) => (Math.round(n) > 0 ? '+' : '') + fmt(Math.round(n) || 0)
const scopes = (extra) => [
  ...(extra
    ? [['utc', 'Day · 00:00 UTC']]
    : [
        ['eth', 'Full · 18:00–17:00 ET'],
        ['overnight', 'Overnight · 18:00–09:30 ET'],
        ['rth', 'RTH · 09:30–16:00 ET'],
        ['composite', 'Merged sessions'],
        ['year', 'Trading year to date'],
      ]),
  ['visible', 'Visible range'],
  ['candle', 'Current candle'],
  ['hour', 'Last hour'],
  ['four', 'Last 4 hours'],
]
const choose = (key, choices) =>
  '<select id="live-' +
  key +
  '" data-flow="' +
  key +
  '">' +
  choices
    .map(
      ([v, t]) =>
        '<option value="' + v + '"' + (v === '' ? ' disabled' : '') + '>' + t + '</option>',
    )
    .join('') +
  '</select>'
const field = (key, title, ctrl) => '<label for="live-' + key + '">' + title + ctrl + '</label>'
const number = (key, min, max) =>
  '<input type="number" id="live-' +
  key +
  '" data-flow="' +
  key +
  '" min="' +
  min +
  '" max="' +
  max +
  '" required>'
const toggle = (key, name) =>
  '<label><input type="checkbox" data-flow="' + key + '">' + name + '</label>'
const val = (key) => '<b data-value="' + key + '">—</b>'

// Keep the ladder legible when chart rows are too short for text. Spaces
// reserve missing periods without creating a DOM node for every cell.
function rowLetters(row, split, latest) {
  if (!row.blocks) return ''
  let text = row.letters
  if (split) {
    let from = 0
    text = row.periods
      .map((b, j) => {
        const gap = ' '.repeat(b - from)
        from = b + 1
        return gap + row.letters[j]
      })
      .join('')
  }
  if (row.blocks > row.letters.length) return text + '…'
  return latest ? text.slice(0, -1) + '<mark>' + text.at(-1) + '</mark>' : text
}

export function mountFlow(root, { s, symbol, other, changed, now, show, tape }) {
  const o = liveSettings(s, symbol)
  const m = market(symbol)
  const extra = isExtra(symbol)
  const price = (value) => formatPrice(symbol, value)
  const volume = extra ? (n) => formatVolume(symbol, n) : fmt
  const label = extra ? m.volume : 'Volume'
  const trades = (!extra || symbol === 'BTCUSDT') && typeof tape === 'function'
  const tabs = ['Profile', 'Ladder', ...(trades ? ['Trades'] : []), 'Settings']
  const presets = extra
    ? {}
    : {
        rth: sessionPreset(symbol),
        overnight: sessionPreset(symbol, 'overnight'),
        composite: sessionPreset(symbol, 'composite'),
      }
  const contract = ['MES', 'ES'].includes(symbol) ? 'ES' : 'NQ'
  if (!s.orderFlow?.[symbol]) o.vp = o.tpo = false
  root.className = extra ? 'flow-desk flow-extra' : 'flow-desk'
  root.innerHTML = `
 <div class="flow-clock"><strong>${symbol}</strong><span>Replay · ${val('clock')} ${sourceZone(symbol)}</span></div>
 <div class="flow-controls">
 <div class="flow-pair"><button data-toggle="vp" title="Volume profile">Volume profile</button><button data-toggle="tpo" title="Time price opportunity">TPO</button></div>
 ${
   extra
     ? ''
     : field(
         'preset',
         'Preset',
         choose('preset', [
           ['', 'Custom'],
           ['rth', contract + ' · RTH'],
           ['overnight', contract + ' · Overnight'],
           ['composite', contract + ' · Composite'],
         ]),
       )
 }
 ${field('scope', 'Range', choose('scope', scopes(extra)))}
 ${extra ? '' : field('mergeDays', 'Sessions', number('mergeDays', 2, 15))}
 </div>
 <nav>${tabs.map((k) => '<button data-tab="' + k + '">' + k + '</button>').join('')}</nav>
 <div class="flow-status" role="status" hidden></div>
 ${trades ? '<section data-view="Trades" data-tape hidden></section>' : ''}
 <section data-view="Profile">
 ${trades ? '<button type="button" class="flow-studies" data-studies>Chart studies <span>Delta, CVD, volume →</span></button>' : ''}
 <div class="flow-summary">
 <div>${extra ? m.venue + ' · ' + label : symbol + ' volume'}${val('volume')}</div>
 ${extra ? '' : '<div>Est. delta' + val('delta') + '</div>'}
 </div>
 <div class="flow-ratio"><i></i></div><div class="flow-balance">${val('up')}${val('down')}</div>
 <div class="flow-levels"><div><span>Value area</span><span>Volume</span><span>Time</span></div>
 ${[
   ['vah', 'VAH'],
   ['price', 'POC'],
   ['val', 'VAL'],
   ['coverage', 'Inside'],
 ]
   .map(
     ([key, title]) =>
       '<div><span>' + title + '</span>' + val('vp' + key) + val('tpo' + key) + '</div>',
   )
   .join('')}</div>
 ${
   extra
     ? ''
     : `<div class="flow-levels flow-prior" hidden>
  <div><span>Prior RTH</span>${val('priorDate')}${val('priorSource')}</div>
  ${[
    ['vah', 'VAH'],
    ['price', 'POC'],
    ['val', 'VAL'],
  ]
    .map(
      ([key, title]) =>
        '<div><span>' + title + '</span>' + val('priorvp' + key) + val('priortpo' + key) + '</div>',
    )
    .join('')}</div>`
 }
 <div class="flow-refs">
 ${[
   ...(extra ? [] : [['dates', 'Source dates']]),
   ['vwap', 'VWAP'],
   ['ib', 'IB high / low'],
   ['range', 'High / low'],
   ['count', 'TPOs / singles'],
   ['period', 'Last period'],
   ['method', 'Value area'],
   ['resolution', 'Source / row'],
 ]
   .map(([key, title]) => '<div><span>' + title + '</span>' + val(key) + '</div>')
   .join('')}
 </div>
 ${extra ? '' : '<div class="flow-foot" data-composite-note hidden></div>'}
 <div class="flow-foot">${volumeNote(symbol, s.source)}</div>
 </section>
 <section data-view="Ladder" hidden>
 <div class="flow-jump"><span>Center on</span><button data-center="last">Last</button><button data-center="vp">vPOC</button><button data-center="tpo">tPOC</button></div>
 <div class="flow-columns"></div>
 <div class="flow-book"></div>
 <div class="flow-foot" data-ladder-note></div>
 </section>
 <section data-view="Settings" hidden>
 <div class="flow-config">
 ${extra ? '' : field('method', 'Value area', choose('method', profileMethods))}
 ${field(
   'layout',
   'Row size',
   choose('layout', [
     ['rows', 'Number of rows'],
     ['ticks', 'Ticks per row'],
   ]),
 )}
 ${field('rows', 'Rows', number('rows', 1, 800))}
 ${field('area', 'Value area %', number('area', 1, 100))}
 ${field(
   'block',
   'TPO duration',
   choose(
     'block',
     [1, 5, 10, 15, 20, 30, 60, 120, 240].map((n) => [n, n + ' min']),
   ),
 )}
 ${field('balance', 'IB blocks', number('balance', 1, 24))}
 ${field(
   'tpoLayout',
   'Time blocks',
   choose('tpoLayout', [
     ['merged', 'Merged'],
     ['split', 'Split by period'],
   ]),
 )}
 ${field(
   'mode',
   'Volume',
   choose('mode', [
     ['split', extra ? 'Candle up / down' : 'Up / down'],
     ['total', 'Total'],
     ...(extra ? [] : [['delta', 'Est. delta']]),
   ]),
 )}
 ${field(
   'placement',
   'VP side',
   choose('placement', [
     ['right', 'Right'],
     ['left', 'Left'],
   ]),
 )}
 ${field('width', 'Width %', number('width', 5, 36))}
 ${field('opacity', 'Opacity %', number('opacity', 5, 100))}
 ${field(
   'theme',
   'Palette',
   choose('theme', [
     ['aqua', 'Cyan / pink'],
     ['blue', 'Blue'],
     ['graphite', 'Graphite'],
   ]),
 )}
 <div class="flow-colors">${[
   ['up', 'Up'],
   ['down', 'Down'],
   ['time', 'TPO'],
 ]
   .map(([key, name]) => '<label>' + name + '<input type="color" data-flow="' + key + '"></label>')
   .join('')}</div>
 </div>
 ${extra ? '' : '<div class="flow-foot" data-method-note></div>'}
 <div class="flow-checks">
 ${[
   ['showVAH', 'VAH line'],
   ['showVAL', 'VAL line'],
   ['showPOC', 'POC line'],
   ...(extra ? [] : [['priorRth', 'Prior RTH']]),
   ['developing', 'Latest block'],
   ['labels', 'Labels'],
   ['shade', 'Value fill'],
   ['values', 'Row counts'],
   ['letters', 'TPO letters'],
   ['singles', 'Singles'],
   ['ib', 'IB range'],
   ['hideManual', 'Hide drawn VP / TPO'],
 ]
   .map(([k, t]) => toggle(k, t))
   .join('')}
 </div>
 <div class="flow-pair"><button data-reset>Reset</button>${other ? '<button data-copy>Copy to ' + other + '</button>' : ''}</div>
 </section>`
  const q = (sel) => root.querySelector(sel)
  const values = Object.fromEntries(
    [...root.querySelectorAll('[data-value]')].map((e) => [e.dataset.value, e]),
  )
  const set = (k, v) => {
    if (values[k].textContent !== v) values[k].textContent = v
  }
  let prev,
    tab = 'Profile',
    center = 'last'
  const book = q('.flow-book')
  let matrix
  const tapeHost = trades ? q('[data-tape]') : null
  let tapeUpdate,
    destroyed = false
  function disposeTape() {
    tapeUpdate?.destroy?.()
    tapeUpdate = null
    tapeHost?.replaceChildren()
  }
  let inspected, hoverPrice
  function hover(price) {
    hoverPrice = price
    if (!prev || tab !== 'Ladder') return
    const i =
      price == null ? -1 : Math.floor(((price - prev.rows[0].low) / m.tick + 0.5) / prev.stride)
    const row = i >= 0 && i < prev.rows.length ? book.children[prev.rows.length - 1 - i] : null
    if (row === inspected) return
    inspected?.classList.remove('inspect')
    inspected = row
    if (!row) return
    row.classList.add('inspect')
    if (
      row.offsetTop < book.scrollTop ||
      row.offsetTop + row.clientHeight > book.scrollTop + book.clientHeight
    )
      book.scrollTop = row.offsetTop - book.clientHeight / 2
  }
  function sync() {
    for (const el of root.querySelectorAll('[data-flow]')) {
      const key = el.dataset.flow
      if (key === 'preset') {
        el.value =
          Object.keys(presets).find((k) =>
            Object.entries(presets[k]).every(([key, v]) => o[key] === v),
          ) ?? ''
        continue
      }
      const color = ['up', 'down', 'time'].indexOf(key)
      const value = o[key] ?? flowThemes[o.theme][color]
      if (el.type === 'checkbox') el.checked = value
      else el.value = value
    }
    for (const el of root.querySelectorAll('[data-toggle]'))
      el.setAttribute('aria-pressed', String(o[el.dataset.toggle]))
    for (const el of root.querySelectorAll('[data-tab]'))
      el.setAttribute('aria-pressed', String(tab === el.dataset.tab))
    for (const el of root.querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== tab
    q('.flow-controls').hidden = tab === 'Trades'
    q('.flow-status').hidden = tab === 'Trades' || !q('.flow-status').textContent
    if (!extra) {
      q('.flow-prior').hidden = !o.priorRth
      q('[for=live-mergeDays]').hidden = o.scope !== 'composite'
      const composite = o.scope === 'composite' || o.scope === 'year'
      q('[data-composite-note]').hidden = !composite
      q('[data-composite-note]').textContent =
        'Available bars only, including the developing session. IB starts at the first session open. Split columns merge after ' +
        fmt(maxColumns) +
        ' periods. Estimated delta changes with bar resolution.'
    }
    q('[for=live-rows]').firstChild.data = o.layout === 'ticks' ? 'Ticks per row' : 'Rows'
    q('[for=live-placement]').firstChild.data = o.tpo && o.vp ? 'VP side' : 'Profile side'
    const sierra = sierraMethod(o.method)
    if (!extra)
      q('[data-method-note]').textContent = sierra
        ? 'Centered tick groups. Compare ' +
          (o.method === 'sierra2' ? 'two rows' : 'one row') +
          ' on each side of POC. Ties include both sides. Stop at or above the target. Singles clear on retracement.'
        : 'VP stops before exceeding the target. TPO includes the crossing row. Ties favor the nearer row, then the higher price.'
    matrix = !extra && o.letters && o.tpo && (sierra || o.tpoLayout === 'split')
    const head = q('.flow-columns')
    head.className = 'flow-columns' + (matrix ? ' flow-matrix' : '')
    head.innerHTML =
      '<span>Price</span><span>' +
      label +
      '</span>' +
      (matrix
        ? '<span>TPO</span><span>Letters</span>'
        : (extra ? '' : '<span>Est. Δ</span>') + '<span>TPO</span>')
    book.className = 'flow-book' + (matrix ? ' flow-matrix' : '')
    q('[data-ladder-note]').textContent =
      (sierra ? 'Price is the row center. ' : 'Price is the row low. ') +
      (matrix
        ? 'Hover for row bounds. ' +
          (o.tpoLayout === 'split'
            ? 'Gaps preserve skipped periods. '
            : 'Letters run left to right. ') +
          (o.singles ? 'Amber letters mark single prints. ' : '') +
          (o.ib ? 'The gold edge marks initial balance.' : '')
        : 'Move the crosshair to locate a row. Hover for TPO letters. ' +
          (extra
            ? m.venue + ' · ' + label + ' distributed by price.'
            : 'Delta follows candle direction.'))
  }
  function commit() {
    s.orderFlow ??= {}
    s.orderFlow[symbol] = { ...o }
    if (o.vp || o.tpo) s.hideStudies = false
    prev = undefined
    sync()
    changed()
  }
  root.onchange = (e) => {
    if (tapeHost?.contains?.(e.target)) return
    const el = e.target,
      k = el.dataset.flow
    if (!k) return
    if (k === 'preset') {
      if (presets[el.value]) {
        Object.assign(o, presets[el.value])
        center = 'last'
        commit()
      }
      return
    }
    if (!el.checkValidity()) {
      sync()
      show('Choose a whole number from ' + el.min + ' to ' + el.max)
      return
    }
    o[k] =
      el.type === 'checkbox'
        ? el.checked
        : typeof flowDefaults[k] === 'number'
          ? Number(el.value)
          : el.value
    if (k === 'theme') for (const c of ['up', 'down', 'time']) delete o[c]
    if (k === 'scope' || k === 'mergeDays') center = 'last'
    commit()
  }
  root.onclick = (e) => {
    if (tapeHost?.contains?.(e.target)) return
    const b = e.target.closest('button')
    if (!b) return
    const { reset, copy, toggle, center: c } = b.dataset
    const t = b.dataset.studies != null ? 'Trades' : b.dataset.tab
    if (t && t !== tab && tabs.includes(t)) {
      hover(null)
      if (tab === 'Trades') disposeTape()
      tab = t
      sync()
      // Both tape modules render once on mount and own their listeners.
      if (t === 'Trades') {
        tapeUpdate = tape(tapeHost)
        if (b.dataset.studies != null) q('[data-tape="study"]')?.focus()
      }
      if (t === 'Ladder') {
        center = 'last'
        drawBook(prev)
      }
    }
    if (c) {
      center = c
      drawBook(prev)
    }
    if (toggle) {
      o[toggle] = !o[toggle]
      commit()
    }
    if (reset != null) {
      for (const k of Object.keys(o)) delete o[k]
      Object.assign(o, liveOptions(symbol))
      commit()
    }
    if (copy != null) {
      s.orderFlow ??= {}
      s.orderFlow[other] = liveOptions(other, o)
      changed()
      show('Order Flow copied to ' + other)
    }
  }
  function drawBook(p) {
    if (!p) {
      book.replaceChildren()
      return
    }
    const markup = []
    const split = o.tpoLayout === 'split' && p.latestBlock < maxColumns
    const sierra = sierraMethod(o.method)
    if (matrix) {
      const cols = split ? p.latestBlock + 1 : Math.min(p.tpo.max, maxColumns)
      book.style?.setProperty?.('--flow-cols', cols)
    }
    let focus
    for (let i = p.rows.length - 1; i >= 0; i--) {
      const r = p.rows[i]
      const amount = volume(r.volume)
      const low = price(sierra ? r.low + Math.floor(p.stride / 2) * m.tick : r.low)
      const title = `${price(r.low)} – ${price(r.high)} · ${amount} ${label}  ${r.letters.slice(0, 80)}${r.blocks > 80 ? '…' : ''}`
      let direction = ''
      if (!extra && !matrix) {
        const delta = 2 * r.up - r.volume
        const tone = delta < 0 ? 'negative' : delta > 0 ? 'positive' : ''
        direction = `<span class="${tone}">${sign(delta)}</span>`
      }
      const last = r.low <= p.close && r.high >= p.close
      if (center === 'last' ? last : p[center]?.poc === i) focus = markup.length
      const width = (100 * r.volume) / (p.vp?.max || 1)
      const cls = [
        last && 'last',
        i === p.vp?.poc && 'vpoc',
        i === p.tpo?.poc && 'tpoc',
        i >= p.vp?.low && i <= p.vp.high && 'in-vp',
        i >= p.tpo.low && i <= p.tpo.high && 'in-tpo',
        o.singles && p.singles.has(i) && 'single',
        o.ib && p.ib && r.high >= p.ib[0] && r.low <= p.ib[1] && 'in-ib',
      ]
        .filter(Boolean)
        .join(' ')
      const letters = matrix
        ? '<code>' + rowLetters(r, split, o.developing && r.lastBlock === p.latestBlock) + '</code>'
        : ''
      markup.push(
        `<div data-flow-row="${i}" class="${cls}" title="${title}"><span>${low}</span>` +
          `<span style="--volume:${width.toFixed(2)}%">${matrix && amount.length > 7 ? compact(r.volume) : amount}</span>` +
          direction +
          `<span class="time-count">${r.blocks}</span>${letters}</div>`,
      )
    }
    const scroll = book.scrollTop,
      left = book.scrollLeft
    book.innerHTML = markup.join('')
    book.scrollLeft = left
    book.scrollTop =
      focus == null
        ? scroll
        : Math.max(0, book.children[focus].offsetTop - (book.clientHeight - 23) / 2)
    center = null
    if (hoverPrice != null) hover(hoverPrice)
  }
  sync()
  function update(p, status) {
    if (destroyed) return
    set('clock', clock(now() + s.base - 1))
    const msg = q('.flow-status')
    msg.hidden = !status || tab === 'Trades'
    msg.textContent = status || ''
    tapeUpdate?.()
    if (prev === p) return
    prev = p
    const ratio = p?.volume ? p.up / p.volume : 0
    q('.flow-ratio i').style.width = 100 * ratio + '%'
    q('.flow-ratio').style.visibility = p?.volume ? 'visible' : 'hidden'
    if (tab === 'Ladder') drawBook(p)
    if (!p) {
      for (const k in values) if (k !== 'clock') set(k, '—')
      return
    }
    for (const key of ['vp', 'tpo']) {
      for (const field of ['vah', 'price', 'val']) {
        set(key + field, price(p[key]?.[field]))
        if (!extra && o.priorRth) set('prior' + key + field, price(p.priorRth?.[key]?.[field]))
      }
      set(key + 'coverage', p[key] ? ((100 * p[key].inside) / p[key].total).toFixed(1) + '%' : '—')
    }
    if (!extra && o.priorRth) {
      set('priorDate', p.priorRth ? date(p.priorRth.start) : '—')
      set('priorSource', p.priorRth?.resolution ?? 'No data')
    }
    set('volume', volume(p.volume))
    if (!extra) {
      const first = date(p.first),
        last = date(p.last)
      set('dates', first === last ? first : first.slice(2) + ' – ' + last.slice(2))
      set('delta', sign(p.delta))
      values.delta.className = p.delta < 0 ? 'negative' : p.delta > 0 ? 'positive' : ''
    }
    set('up', 'Up  ' + volume(p.up))
    set('down', volume(p.volume - p.up) + '  Down')
    set('vwap', price(p.vwap))
    set(
      'ib',
      p.ib
        ? p.ib
            .slice()
            .reverse()
            .map((v) => price(v))
            .join(' / ')
        : '—',
    )
    set('range', price(p.hi) + ' / ' + price(p.lo))
    set('count', fmt(p.tpo.total) + ' / ' + fmt(p.singles.size))
    set(
      'period',
      letter(p.latestBlock) +
        ' · ' +
        clock(p.start + p.latestBlock * o.block * 60).slice(0, 5) +
        ' · ' +
        o.block +
        'm',
    )
    set(
      'method',
      (profileMethods.find(([id]) => id === o.method)?.[1] ?? 'TradingView') + ' · ' + o.area + '%',
    )
    values.ib.title = 'First ' + o.balance * o.block + ' minutes from range start'
    set(
      'resolution',
      p.resolution +
        ' · ' +
        p.stride +
        ' tick' +
        (p.stride === 1 ? '' : 's') +
        (p.adjusted ? ' (auto)' : ''),
    )
  }
  update.hover = hover
  update.destroy = () => {
    if (destroyed) return
    destroyed = true
    root.onchange = root.onclick = null
    if (tab === 'Trades') disposeTape()
    prev = inspected = null
  }
  return update
}
