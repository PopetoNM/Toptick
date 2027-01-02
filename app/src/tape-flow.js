import { practice } from './practice-feed.js'
import { microLSE, minuteProvider } from './markets.js'
import { checkTapeSize } from './tape-csv.js'
import { clock, date } from './engine.js'
import {
  createTape,
  flowChoices,
  flowTitles,
  lseSession,
  tapeDefaults,
  tapeSettings,
  tapeFrames,
  tapeTicks,
} from './tape-engine.js'

export { createTape, tapeSettings } from './tape-engine.js'
export { parseTapeCSV } from './tape-csv.js'

const fmt = new Intl.NumberFormat('en-US').format
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
  .format
const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  .format
const sign = (n) => (n > 0 ? '+' : '') + fmt(n)
const tone = (n) => (n > 0 ? 'tf-up' : n < 0 ? 'tf-down' : '')
const compact = (n) => (Math.abs(n) < 10000 ? fmt(n) : short(n))
const time = (t, frame) => clock(t).slice(0, frame < 60 ? 8 : 5)
const frameLabel = (t) => (t < 60 ? t + 's' : t === 3600 ? '1h' : t / 60 + 'm')

function select(k, title, opts) {
  return `<label>${title}<select data-tape="${k}">${opts
    .map(([v, t]) => `<option value="${v}">${t}</option>`)
    .join('')}</select></label>`
}
function numeric(k, title, min, max) {
  return `<label>${title}<input type="number" data-tape="${k}" required min="${min}" max="${max}"></label>`
}

export function studyPicker(choices = flowTitles) {
  return `<div class="tf-study">${select('study', 'Chart study', [
    ['off', 'Off · Choose a study'],
    ...Object.entries(choices),
  ])}</div>`
}

export function revealStudy(s, symbol) {
  if (s.tape.study === 'off') return
  s.hideStudies = false
  const style = s.chartStudies?.[symbol]?.flow
  if (style) style.hidden = false
}

function markup(symbol, lse) {
  const nq = symbol === 'NQ'
  return `<div class="tape-flow">
    ${studyPicker()}
    <div class="tf-line tf-source">
      ${select('source', 'Tape', [
        lse
          ? ['lse', 'NQ · LSE ticks']
          : ['estimate', nq ? 'NQ · 1m estimate' : 'MNQ · 1s estimate'],
        ['NQ', 'NQ · Trade CSV'],
        ...(nq ? [] : [['MNQ', 'MNQ · Trade CSV']]),
      ])}
      <button data-tf="import" aria-expanded="false">Import</button>
    </div>
    <section class="tf-import" hidden>
      <fieldset>
        ${select('target', 'Contract', [
          ['NQ', 'NQ · E-mini'],
          ...(nq ? [] : [['MNQ', 'MNQ · Micro']]),
        ])}
        ${select('zone', 'Unzoned times', [
          ['ET', 'New York (ET)'],
          ['UTC', 'UTC'],
        ])}
        ${select('sides', 'Aggressor', [
          ['standard', 'Buy / sell'],
          ['databento', 'Databento B / A'],
        ])}
        <p class="tf-format"></p>
        <p>One contract per file. Include a symbol column to verify it. Offsets and Unix times override the zone.</p>
        <div class="tf-filename"></div>
        <div class="tf-line">
          <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" hidden>
          <button data-tf="choose"></button>
          <button data-tf="remove" hidden>Remove</button>
        </div>
        <p class="tf-persistence"></p>
      </fieldset>
      <div class="tf-report" role="status"></div>
    </section>
    <div class="tf-origin"></div>
    <div class="tf-controls">
      ${select('scope', 'Reset', [
        ['eth', '18:00 ET'],
        ['rth', 'Cash'],
        ['hour', 'Hourly'],
      ])}
      ${select(
        'bar',
        'Bars',
        tapeFrames.map((v) => [v, frameLabel(v)]),
      )}
      ${select(
        'ticks',
        'Ticks / row',
        tapeTicks.map((v) => [v, v]),
      )}
    </div>
    <div class="tf-status" role="status" hidden></div>
    <div class="tf-stats">
      <div><span>Bar Δ</span><strong></strong></div>
      <div><span>CVD</span><strong></strong></div>
      <div><span>Volume</span><strong></strong></div>
      <div><span>Trades</span><strong></strong></div>
    </div>
    <div class="tf-ratio"><i></i><i></i></div>
    <div class="tf-balance"></div>
    <div class="tf-line tf-tabs">
      ${['Footprint', 'Bars', 'Prints', 'Settings']
        .map((tab) => `<button data-tf-tab="${tab}">${tab}</button>`)
        .join('')}
    </div>
    <section class="tf-ladder">
      <div class="tf-line">
        ${select('ladder', 'Show', [
          ['bar', 'One bar'],
          ['clusters', 'Three bars'],
          ['range', 'Range'],
        ])}
        <button data-tf="last">Last</button><button data-tf="poc">POC</button>
      </div>
      <div class="tf-row-note"></div>
    </section>
    <section class="tf-settings" hidden>
      <p class="tf-explain"></p>
      ${numeric('minSize', 'Min. size', 1, 1000000)}
      ${numeric('ratio', 'Diagonal ratio ×', 2, 100)}
      ${numeric('threshold', 'Min. imbalance volume', 1, 1000000)}
      <p>Buy volume compares with sell volume one row below. Sell compares with buy one row above. A missing or zero opposite side never qualifies.</p>
      <p>Chart studies follow the chart interval. Percentages use total bar volume, including neutral volume. CVD, cumulative volume and VWAP reset at 18:00 ET, the cash open (09:30–16:00), or the start of the hour. Filters apply to the entire range.</p>
      <p class="tf-vwap"></p>
      <div class="tf-line"><button data-tf="reset">Reset settings</button><button data-tf="retry" hidden>Retry</button></div>
    </section>
    <section class="tf-grid">
      <div class="tf-columns"></div>
      <div class="tf-scroll" tabindex="0" aria-label="Tape rows"><div><div></div></div></div>
      <div class="tf-empty" hidden></div>
      <div class="tf-guide"></div>
    </section>
    <div class="tf-coverage"></div>
  </div>`
}

// Rows are always 23px. Render just the viewport plus a small scroll buffer,
// including in a full-session one-second table.
function virtualTable(scroll) {
  const page = scroll.firstElementChild,
    body = page.firstElementChild
  let count = 0,
    render,
    lastFrom,
    lastTo,
    rendered = ''
  function draw(force) {
    const from = Math.max(0, Math.min(count - 1, Math.floor(scroll.scrollTop / 23)) - 6)
    const to = Math.min(count, from + Math.ceil(scroll.clientHeight / 23) + 13)
    if (!force && from === lastFrom && to === lastTo) return
    const html = []
    for (let i = from; i < to; i++) html.push(render(i))
    body.style.transform = 'translateY(' + 23 * from + 'px)'
    const next = html.join('')
    if (rendered !== next) {
      body.innerHTML = next
      rendered = next
    }
    lastFrom = from
    lastTo = to
  }
  scroll.onscroll = () => draw(false)
  const observer = new ResizeObserver(() => draw(false))
  observer.observe(scroll)
  return {
    set(length, row, focus) {
      count = length
      render = row
      page.style.height = 23 * count + 'px'
      if (focus != null) scroll.scrollTop = Math.max(0, 23 * focus - (scroll.clientHeight - 23) / 2)
      draw(true)
    },
    destroy() {
      observer.disconnect()
      scroll.onscroll = null
    },
  }
}

function footprintRow(r, ladder, gap) {
  const cell = (kind, flag) =>
    `<span class="tf-${kind}${flag ? ' tf-hit' : ''}${r[kind + 'Stack'] ? ' tf-stack' : ''}" style="--v:${((r[kind] * 100) / ladder.peak).toFixed(2)}%">${compact(r[kind])}</span>`
  const label = price(r.low)
  const title =
    `${label}–${price(r.high)} · ↓ ${fmt(r.sell)} · ↑ ${fmt(r.buy)} · Neutral ${fmt(r.neutral)} · Δ ${sign(r.delta)} · Vol ${fmt(r.volume)}` +
    (r.trades == null ? '' : ' · Trades ' + fmt(r.trades))
  return `<div title="${title}" class="tf-row${gap ? ' tf-gap' : ''}${r.last ? ' tf-last' : ''}${r.low === ladder.poc ? ' tf-poc' : ''}">
    <span>${label}</span>${cell('sell', r.sellImbalance)}${cell('buy', r.buyImbalance)}
    <span class="${tone(r.delta)}">${compact(r.delta)}</span>${cell('volume')}
  </div>`
}

function clusterRow(level, ladder, gap, estimated) {
  const cells = level.cells
    .map((row, i) => {
      if (!row) return '<span></span>'
      const col = ladder.columns[i]
      const detail =
        (estimated ? 'Down ' : 'Sell ') +
        fmt(row.sell) +
        (estimated ? ' · Up ' : ' · Buy ') +
        fmt(row.buy) +
        ' · Neutral ' +
        fmt(row.neutral) +
        ' · Total ' +
        fmt(row.volume)
      const half = (key) => {
        const style = '--heat:' + (0.1 + 0.65 * Math.sqrt(row[key] / col.peak)).toFixed(2)
        return (
          '<b style="' +
          style +
          '" class="tf-' +
          key +
          (row[key + 'Imbalance'] ? ' imbalance' : '') +
          (row[key + 'Stack'] ? ' stack' : '') +
          '">' +
          compact(row[key]) +
          '</b>'
        )
      }
      return (
        '<button class="cluster-cell' +
        (row.low === col.poc ? ' peak' : '') +
        '" data-tf-time="' +
        col.time +
        '" title="' +
        detail +
        '">' +
        half('sell') +
        half('buy') +
        '</button>'
      )
    })
    .join('')
  return (
    '<div class="tf-row' +
    (gap ? ' tf-gap' : '') +
    (level.last ? ' tf-last' : '') +
    '"><span>' +
    price(level.low) +
    '</span>' +
    cells +
    '</div>'
  )
}

function barRow(bar, frame, gap, selected) {
  const title =
    `${date(bar.time)} ${clock(bar.time)} ET · Vol ${fmt(bar.volume)} · Δ ${sign(bar.delta)} · CVD ${sign(bar.cvd)}` +
    (bar.trades == null ? '' : ' · Trades ' + fmt(bar.trades))
  return `<button title="${title}" class="tf-row${gap ? ' tf-gap' : ''}${selected ? ' tf-selected' : ''}" data-tf-time="${bar.time}">
    <span>${time(bar.time, frame)}</span><span>${compact(bar.volume)}</span>
    <span>${bar.trades == null ? '—' : compact(bar.trades)}</span>
    <span class="${tone(bar.delta)}">${compact(bar.delta)}</span>
    <span class="${tone(bar.cvd)}">${compact(bar.cvd)}</span>
  </button>`
}

function tradeRow(row, tickRule) {
  const full = clock(row.time) + '.' + String(row.nanos).padStart(9, '0')
  const side = row.side > 0 ? 'Buy' : row.side < 0 ? 'Sell' : 'N/A'
  const note = tickRule ? ' · ' + side + ' (tick-rule estimate)' : ''
  return `<div class="tf-row ${tone(row.side)}" title="${date(row.time)} ${full} ET · ${fmt(row.size)}${note}">
    <span>${full.slice(0, 12)}</span><span>${price(row.price)}</span>
    <span>${side}</span><span>${compact(row.size)}</span>
  </div>`
}

export function mountTape(
  root,
  { s, symbol, now, feed, show, changed, detail, save, tape = createTape({ detail, save }) },
) {
  root.innerHTML = markup(symbol, lseSession(s, symbol))
  const nq = symbol === 'NQ'
  const settings = () => tapeSettings(s, symbol)
  const el = root.firstElementChild
  const q = (selector) => el.querySelector(selector)
  const field = (k) => q('[data-tape="' + k + '"]')
  const button = (k) => q('[data-tf="' + k + '"]')
  const table = virtualTable(q('.tf-scroll'))
  const tabs = el.querySelectorAll('[data-tf-tab]')
  const stats = el.querySelectorAll('.tf-stats strong')
  const file = q('input[type=file]')
  let tab = 'Footprint',
    selected,
    synced,
    focus = 'last',
    previous,
    dead = false
  let removing = false
  function message(selector, text) {
    const target = q(selector)
    if (target.textContent !== text) target.textContent = text
  }
  function importInfo() {
    const target = field('target').value
    const info = tape.info(target)
    message(
      '.tf-format',
      field('sides').value === 'databento'
        ? 'Databento trades · ts_event, price, size, side. B buys, A sells, N stays neutral.'
        : 'CSV · timestamp, price, quantity, side. Buy = B or ASK. Sell = S or BID.',
    )
    message(
      '.tf-filename',
      info
        ? (info.name || target) +
            ' · ' +
            (info.contract || target + ' assigned manually') +
            ' · ' +
            info.zone +
            ' · ' +
            (info.sides === 'databento' ? 'Databento' : 'Buy / sell')
        : '',
    )
    button('choose').textContent = (info ? 'Replace ' : 'Choose ') + target + ' CSV'
    button('remove').hidden = !info
    button('remove').textContent = removing ? 'Confirm removal' : 'Remove'
    message('.tf-persistence', tape.persistent ? 'One saved file per symbol.' : 'In memory only.')
  }
  function setImport(open) {
    q('.tf-import').hidden = !open
    button('import').setAttribute('aria-expanded', String(open))
    removing = false
    importInfo()
  }
  function sync() {
    const o = settings()
    synced = o
    for (const k of Object.keys(o)) field(k).value = String(o[k])
    const est = o.source === 'estimate'
    const ticks = o.source === 'lse'
    if (tab === 'Prints' && est) tab = 'Footprint'
    for (const b of tabs) {
      b.setAttribute('aria-pressed', String(tab === b.dataset.tfTab))
      b.hidden = est && b.dataset.tfTab === 'Prints'
    }
    q('.tf-grid').hidden = tab === 'Settings'
    q('.tf-settings').hidden = tab !== 'Settings'
    q('.tf-ladder').hidden = tab !== 'Footprint'
    const choices = flowChoices(s, symbol)
    for (const key of Object.keys(flowTitles)) {
      const option = field('study').querySelector('[value=' + key + ']')
      option.disabled = !Object.hasOwn(choices, key)
      option.textContent = choices[key] ?? flowTitles[key]
    }
    if (nq)
      for (const frame of tapeFrames)
        if (frame < 60) field('bar').querySelector('[value="' + frame + '"]').disabled = est
    field('minSize').parentNode.firstChild.data = est
      ? nq
        ? 'Min. 1m volume'
        : 'Min. 1s volume'
      : 'Min. contracts / trade'
    message(
      '.tf-explain',
      ticks
        ? 'London Strategic Edge trades have no aggressor side. The tick rule estimates buys on upticks and sells on downticks. Equal prices keep the last direction. Each reset starts neutral until price moves. All trades set direction before size filtering.'
        : est
          ? (nq
              ? minuteProvider('NQ') + ' · 1m.'
              : microLSE(s.source)
                ? 'London Strategic Edge · 1s candles.'
                : practice(s.source)
                  ? 'Practice MNQ · 1s.'
                  : 'Alltra synthetic MNQ · 1s.') +
            ' Volume goes to each candle’s close. Up candles count as estimated buys, down candles as estimated sells. Flat candles stay neutral. No trade count or aggressor data.'
          : 'Signed CSV volume. Delta is buy minus sell. Each row is one execution. Neutral trades contribute to total volume, trade count, average size and trade VWAP.',
    )
    message(
      '.tf-vwap',
      ticks
        ? 'Trade VWAP weights every matching trade price by size. Buy and sell VWAP use tick-rule estimates.'
        : 'Trade, buy and sell VWAP use execution prices weighted by size. Import a CSV matching the chart symbol to overlay them.',
    )
    message('.tf-stats div:first-child span', ticks ? 'Est. bar Δ' : 'Bar Δ')
    message('.tf-stats div:nth-child(2) span', ticks ? 'Est. CVD' : 'CVD')
    focus = tab === 'Footprint' ? 'last' : 'top'
    previous = null
  }
  function commit(value, selectStudy = false) {
    s.tape = tapeSettings({ source: s.source, base: s.base, tape: value }, symbol)
    if (selectStudy) revealStudy(s, symbol)
    sync()
    update()
    changed?.()
  }
  async function loadFile(blob) {
    const target = field('target').value
    const zone = field('zone').value,
      sides = field('sides').value
    q('fieldset').disabled = true
    removing = false
    message('.tf-report', blob ? 'Reading ' + target + ' trades…' : 'Removing file…')
    try {
      if (blob) checkTapeSize(blob.size)
      const entry = blob ? { name: blob.name, text: await blob.text(), zone, sides } : null
      if (dead) return
      await tape.replace(target, entry)
      if (dead) return
      message('.tf-report', blob ? 'Loaded ' + target + '.' : 'Removed ' + target + '.')
      if (blob) {
        setImport(false)
        selected = undefined
        tab = 'Footprint'
        commit({ ...settings(), source: target })
        show?.(target + ' trades loaded')
      }
    } catch (error) {
      if (!dead) {
        setImport(true)
        message('.tf-report', error.message || 'Could not load trades.')
      }
    } finally {
      if (!dead) {
        q('fieldset').disabled = false
        importInfo()
      }
    }
  }
  el.onchange = (e) => {
    const control = e.target,
      key = control.dataset.tape
    if (control === file) {
      const blob = file.files[0]
      file.value = ''
      if (blob) loadFile(blob)
      return
    }
    if (!key) return
    if (!Object.hasOwn(tapeDefaults, key)) {
      removing = false
      if (key === 'sides') field('zone').value = control.value === 'databento' ? 'UTC' : 'ET'
      message('.tf-report', '')
      importInfo()
      return
    }
    if (!control.checkValidity()) {
      show?.('Enter a whole number between ' + control.min + ' and ' + control.max)
      sync()
      return
    }
    const value = typeof tapeDefaults[key] === 'number' ? Number(control.value) : control.value
    if (['bar', 'scope', 'ladder', 'source'].includes(key)) selected = undefined
    if (key === 'source') {
      const csv = value === 'NQ' || value === 'MNQ'
      field('target').value = csv ? value : 'NQ'
      message('.tf-report', '')
      setImport(csv && !tape.info(value))
    }
    commit({ ...settings(), [key]: value }, key === 'study')
  }
  el.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    const { tf, tfTab, tfTime } = b.dataset
    if (tfTab) {
      tab = tfTab
      sync()
    }
    if (tfTime) {
      selected = Number(tfTime)
      tab = 'Footprint'
      commit({ ...settings(), ladder: 'bar' })
      return
    }
    if (tf === 'import') setImport(q('.tf-import').hidden)
    if (tf === 'choose') file.click()
    if (tf === 'remove') {
      if (removing) loadFile(null)
      else {
        removing = true
        importInfo()
      }
    }
    if (tf === 'retry') tape.retry()
    if (tf === 'reset') {
      selected = undefined
      setImport(false)
      commit({ ...tapeDefaults, source: settings().source })
      return
    }
    if (tf === 'last') selected = undefined
    if (tf === 'last' || tf === 'poc') focus = tf
    update()
  }
  function renderTable(p) {
    const { bars, frame, estimated, tickRule, ladder, recent } = p
    if (tab === 'Settings') return
    const footprint = tab === 'Footprint',
      prints = tab === 'Prints'
    const list = footprint ? ladder?.rows || [] : prints ? recent || [] : bars
    const grouped = footprint && synced.ladder === 'clusters'
    const directional = (title) => (tickRule ? title + '*' : title)
    q('.tf-grid').classList.toggle('tf-clusters', grouped)
    const columns = grouped
      ? ['Price', ...(ladder?.columns.map((c) => time(c.time, frame)) || [])]
      : footprint
        ? [
            'Price',
            estimated ? 'Down' : directional('Sell'),
            estimated ? 'Up' : directional('Buy'),
            directional('Δ'),
            'Vol',
          ]
        : prints
          ? ['ET', 'Price', directional('Side'), 'Size']
          : ['ET', 'Vol', 'Trades', directional('Δ'), directional('CVD')]
    q('.tf-grid').classList.toggle('tf-prints', prints)
    const headings = q('.tf-columns')
    if (headings.dataset.key !== columns.join()) {
      headings.dataset.key = columns.join()
      headings.innerHTML = columns.map((c) => '<span>' + c + '</span>').join('')
    }
    q('.tf-empty').hidden = list.length > 0 || !!p.status
    message(
      '.tf-empty',
      estimated
        ? nq
          ? 'No matching minutes in this bar.'
          : 'No matching seconds in this bar.'
        : 'No matching trades in this bar.',
    )
    const guide = grouped
      ? (estimated ? 'Down / up' : 'Sell / buy') +
        ' per price. Gold outlines each POC. Select a cell to inspect the bar. Dots mark skipped prices.'
      : footprint
        ? 'Price is the row low. Color shows diagonal imbalance. A stripe marks 3+ in a row. Dots mark skipped prices.'
        : prints
          ? 'Last 100 matching trades. Hover for nanosecond time.'
          : 'Choose a bar for its footprint. Missing bars are omitted.'
    message('.tf-guide', (tickRule ? '* Tick-rule estimate. ' : '') + guide)
    if (footprint) {
      button('last').textContent = selected == null ? 'Last' : 'Resume'
      button('poc').disabled = !list.length || ladder?.poc == null
      if (grouped && ladder) {
        message(
          '.tf-row-note',
          directional('Δ') +
            ' by bar   ' +
            ladder.columns.map((c) => (c.delta == null ? '—' : sign(c.delta))).join('  ·  '),
        )
      } else if (ladder) {
        const label =
          (selected != null ? 'Pinned · ' : '') +
          clock(ladder.start) +
          '–' +
          clock(ladder.end - 1) +
          ' ET'
        message(
          '.tf-row-note',
          label + (list.length ? '  ·  ' + directional('Δ') + ' ' + sign(ladder.delta) : ''),
        )
      } else message('.tf-row-note', '')
    }
    if (previous?.list === list && !focus) return
    let at = focus === 'top' ? 0 : undefined
    if (footprint && list.length && (focus || previous?.start !== ladder.start))
      at = list.findIndex((r) => (focus === 'poc' ? r.low === ladder.poc : r.last))
    previous = { list, start: ladder?.start }
    focus = null
    table.set(
      list.length,
      (i) => {
        if (prints) return tradeRow(list[i], tickRule)
        if (grouped)
          return clusterRow(list[i], ladder, i && list[i - 1].low > list[i].high + 0.25, estimated)
        if (footprint)
          return footprintRow(list[i], ladder, i && list[i - 1].low > list[i].high + 0.25)
        const n = list.length - i - 1
        return barRow(
          list[n],
          frame,
          i && list[n + 1].time - list[n].time > frame,
          selected === list[n].time,
        )
      },
      at,
    )
  }
  function update() {
    if (dead) return
    const o = settings()
    if (Object.keys(o).some((key) => o[key] !== synced[key])) {
      selected = undefined
      sync()
    }
    const input = { s, symbol, now, feed, time: selected, prints: tab === 'Prints' }
    let p = tab === 'Footprint' ? tape.footprint(input) : tape.series(input)
    if (selected != null && (selected >= p.end || selected + p.frame <= p.start)) {
      selected = undefined
      if (tab === 'Footprint') p = tape.footprint({ ...input, time: undefined })
    }
    const { estimated, frame, bars, totals, first, last, status, start, end } = p
    const current = bars.at(-1)
    const revealed = Math.floor(now()) + s.base - 1
    const stamp = Number.isFinite(revealed) ? clock(revealed) + ' ET' : '—'
    const info = tape.info(o.source)
    message(
      '.tf-origin',
      p.tickRule
        ? 'London Strategic Edge · ' + stamp + ' · Buy, sell, Δ and CVD are tick-rule estimates.'
        : (estimated
            ? nq
              ? 'NQ · 1m estimate · ' + minuteProvider('NQ')
              : microLSE(s.source)
                ? 'LSE · 1s estimate'
                : practice(s.source)
                  ? 'Practice · 1s estimate'
                  : 'Alltra synthetic · 1s estimate'
            : (info?.contract || p.symbol + (info ? ' (manual)' : '')) +
              ' · Signed CSV' +
              (p.symbol !== symbol ? ' · Separate from ' + symbol : '')) +
            ' · ' +
            stamp,
    )
    message('.tf-status', status)
    q('.tf-status').hidden = !status
    button('retry').hidden = !p.retry
    const recent = current && current.time + frame >= end ? current.delta : null
    const values = [
      recent,
      current ? current.cvd : null,
      current ? totals.volume : null,
      current ? totals.trades : null,
    ]
    stats.forEach((v, i) => {
      const n = values[i]
      const text = n == null ? '—' : (i < 2 && n > 0 ? '+' : '') + compact(n)
      if (text !== v.textContent) v.textContent = text
      v.title = n == null ? (estimated && i === 3 ? 'No trade count in OHLCV' : '') : fmt(n)
      v.className = i < 2 ? tone(n) : ''
    })
    for (const [i, k] of ['sell', 'buy'].entries())
      q('.tf-ratio').children[i].style.width = (100 * totals[k]) / (totals.volume || 1) + '%'
    message(
      '.tf-balance',
      current
        ? (estimated ? 'Down ' : 'Sell ') +
            fmt(totals.sell) +
            '  ·  ' +
            (estimated ? 'Up ' : 'Buy ') +
            fmt(totals.buy) +
            (totals.neutral
              ? (estimated ? '  ·  Flat ' : '  ·  Unknown ') + fmt(totals.neutral)
              : '')
        : '',
    )
    const range =
      first == null
        ? ''
        : 'Observed ' +
          date(first).slice(5) +
          ' ' +
          clock(first) +
          '–' +
          (date(first) !== date(last) ? date(last).slice(5) + ' ' : '') +
          clock(last) +
          ' ET. '
    const coverage = p.tickRule
      ? first == null
        ? ''
        : fmt(p.observations) + ' trades recorded before size filtering.'
      : estimated && first != null
        ? fmt(p.observations) +
          ' of ' +
          fmt((end - start) / (nq ? 60 : 1)) +
          (nq
            ? ' minutes recorded. Missing or zero volume stays empty.'
            : ' seconds recorded. Unreported seconds stay empty.')
        : estimated
          ? 'Candle estimates have no aggressor data.'
          : 'CSV only. Completeness unverified.'
    message(
      '.tf-coverage',
      (o.minSize > 1 ? 'Min. size ' + fmt(o.minSize) + '. ' : '') + range + coverage,
    )
    renderTable(p)
  }
  const unsubscribe = tape.subscribe(() => {
    if (!q('.tf-import').hidden) importInfo()
    update()
  })
  update.destroy = () => {
    dead = true
    unsubscribe()
    table.destroy()
    el.onclick = el.onchange = null
  }
  const source = settings().source
  const csv = source === 'NQ' || (!nq && source === 'MNQ')
  if (csv) field('target').value = source
  setImport(csv && !tape.info(source))
  sync()
  update()
  return update
}
