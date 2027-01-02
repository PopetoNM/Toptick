import { escapeHtml as esc } from './markup.js'
import { tourButton } from './beginner-tour.js'
import { date } from './engine.js'
import { market, marketSymbols, isExtra, minuteProvider } from './markets.js'

export const accents = {
  mint: '#65dfbd',
  iris: '#b5a2ff',
  sky: '#85c9ff',
  rose: '#ff9db7',
  amber: '#f4c078',
}
const themes = { graphite: 'Graphite', midnight: 'Midnight', plum: 'Aubergine' }
const sizes = { small: 'Small', regular: 'Default', large: 'Large' }
const layouts = { row: 'Rows', gallery: 'Gallery', list: 'List' }
const previews = { chart: 'Follow chart', dark: 'Dark', light: 'Light' }
const allowed = (options, value, defaultValue = Object.keys(options)[0]) =>
  typeof value === 'string' && Object.hasOwn(options, value) ? value : defaultValue
export function appearance(p = {}) {
  p ??= {}
  return {
    theme: allowed(themes, p.theme),
    accent: allowed(accents, p.accent),
    textSize: allowed(sizes, p.textSize, 'regular'),
    layout: allowed(layouts, p.layout),
    previewTheme: allowed(previews, p.previewTheme),
    compact: p.compact === true,
    levels: p.levels !== false,
    tags: p.tags !== false,
    notes: p.notes !== false,
    prices: p.prices !== false,
  }
}
export function applyAppearance(prefs) {
  const a = appearance(prefs)
  const html = document.documentElement
  if (html?.style?.setProperty) {
    html.style.setProperty('--tt-accent', accents[a.accent])
    html.dataset.ttTheme = a.theme
  }
  return a
}
const groups = {
  theme: themes,
  accent: accents,
  textSize: sizes,
  layout: layouts,
  previewTheme: previews,
}
const toggles = [
  'compact',
  'notes',
  'tags',
  'prices',
  'levels',
  'monday',
  'hideIntro',
  'autoJournal',
]
export function changePreference(p, key, value) {
  if (key === 'reset') {
    Object.assign(p, appearance())
  } else if (toggles.includes(key))
    p[key] = !(Object.hasOwn(appearance(), key) ? appearance(p)[key] : p[key])
  else if (Object.hasOwn(groups, key) && Object.hasOwn(groups[key], value)) p[key] = value
  else return false
  return true
}
const switcher = (key, title, on, hint = '') =>
  `<button type="button" class="tt-switch" role="switch" aria-checked="${!!on}" data-pref="${key}"><span>${title}${hint ? '<small>' + hint + '</small>' : ''}</span><i></i></button>`
const choices = (key, label, a) =>
  `<div class="tt-choice" role="group" aria-label="${label}"><strong>${label}</strong><div>${Object.entries(
    groups[key],
  )
    .map(([id, title]) => {
      const text = key === 'accent' ? id[0].toUpperCase() + id.slice(1) : title
      return `<button type="button" aria-label="${text}" title="${text}" aria-pressed="${a[key] === id}" data-pref="${key}" data-option="${id}" class="tt-${key}">${key === 'accent' ? '<i style="background:' + title + '"></i>' : key === 'layout' ? '<i class="tt-demo-' + id + '"></i>' + title : key === 'theme' ? '<i class="tt-swatch-' + id + '"></i>' + title : title}</button>`
    })
    .join('')}</div></div>`
export function stylesPanel(p, quick = false) {
  const a = appearance(p)
  return `<div class="tt-styles">
 <div class="tt-section-head"><h3>Appearance</h3><button data-pref="reset" type="button">Reset defaults</button></div>
 ${choices('theme', 'Theme', a)}${choices('accent', 'Accent', a)}${choices('textSize', 'Text size', a)}
 ${switcher('compact', 'Compact spacing', a.compact)}
 <div class="tt-section-head"><h3>Journal</h3></div>
 ${choices('layout', 'Layout', a)}${choices('previewTheme', 'Charts', a)}
 ${switcher('levels', 'Stop & target zones', a.levels)}
 ${switcher('notes', 'Trade notes', a.notes)}${switcher('tags', 'Tags', a.tags)}${switcher('prices', 'Price details', a.prices)}
 ${quick ? '<button type="button" class="tt-all" data-session="Appearance">All appearance settings →</button>' : ''}</div>`
}

const feedId = (s) => s + '-60'
export function marketVisible(p, id) {
  const symbols = id.startsWith('pair-') ? ['MES', 'MNQ'] : [id.split('-')[0]]
  return !Array.isArray(p?.hiddenMarkets) || symbols.every((s) => !p.hiddenMarkets.includes(s))
}
export function setVisibility(p, symbol, visible) {
  if (!marketSymbols.includes(symbol)) return false
  const hidden = new Set(Array.isArray(p.hiddenMarkets) ? p.hiddenMarkets : [])
  if (visible) hidden.delete(symbol)
  else hidden.add(symbol)
  // Always leave a usable local replay.
  if (hidden.has('MNQ') && hidden.has('MES')) return false
  p.hiddenMarkets = [...hidden]
  return true
}
export function usesMarket(db, id) {
  return (
    db.items.some((i) => i.source === id) ||
    (db.deleted || []).some((row) => row.item?.source === id)
  )
}
function describe(entry) {
  if (!entry?.rows) return 'No local history'
  const days = Object.keys(entry.days || {})
  return (
    entry.rows.toLocaleString('en-US') +
    ' bars' +
    (days.length ? ' · ' + date(+days[0] * 86400) + ' – ' + date(+days.at(-1) * 86400) : '')
  )
}
const control = (key, symbol, title, style = '', disabled = false) =>
  `<button type="button" class="tt-control ${style}" data-market="${symbol}" data-op="${key}" ${disabled ? 'disabled' : ''}>${title}</button>`
function markets(db, catalog, p, state) {
  const row = (s, cloud = false) => {
    const id = feedId(s),
      micro = catalog[s + '-lse-1'],
      entry = catalog[id] ?? micro,
      enabled = marketVisible(p, id)
    const meta = market(s),
      has = !!entry?.rows
    const title =
      s === 'ES' ? 'E-mini S&amp;P 500' : s === 'NQ' ? 'E-mini Nasdaq-100' : esc(meta.description)
    const busy = !!state.busy
    const size = state.bytes?.[s]
    const inUse = cloud && has && usesMarket(db, id)
    const info = cloud
      ? esc(minuteProvider(s)) + ' · 1m · 24h+ delay'
      : isExtra(s)
        ? esc(meta.venue) + ' · 1m'
        : catalog[id]
          ? 'Built in · 1s and 1m'
          : 'London Strategic Edge · 1s · Settings → Updates'
    return `<article class="tt-market">
 <div class="tt-market-info"><div><strong>${esc(meta.label)}</strong><span>${title}</span></div>
 <small>${info}</small><small>${describe(entry)}${size > 0 ? ' · ' + (size / 1048576).toFixed(1) + ' MB' : ''}</small>${catalog[id] && micro ? '<small>London Strategic Edge · 1s · ' + describe(micro) + '</small>' : ''}</div>
 <div class="tt-market-buttons">
 ${has || (s === 'NQ' && catalog['NQ-1']) ? control('toggle', s, enabled ? 'In picker' : 'Hidden', enabled ? 'tt-on' : '', busy) : ''}
 ${cloud ? control('download', s, state.busy === s ? 'Working…' : has ? 'Refresh' : 'Download', 'tt-bright', busy || !state.supported) : ''}
 ${cloud && has ? control('remove', s, 'Delete', 'tt-danger', busy || !state.supported || inUse) : ''}
 </div>
 ${inUse ? '<small class="tt-used">Used by a saved or deleted replay. You can hide it without losing history.</small>' : ''}
 ${state.confirm === s ? `<div class="tt-confirm" role="alert">Delete ${s} minute data from this device? Earlier dates may be unavailable to download again. ${control('cancel', s, 'Cancel')}${control('delete', s, 'Delete data', 'tt-danger')}</div>` : ''}
 ${state.symbol === s && state.note ? '<p role="status">' + esc(state.note) + '</p>' : ''}</article>`
  }
  const extra = marketSymbols.filter(
    (s) => isExtra(s) && catalog[feedId(s)]?.rows && !catalog[feedId(s)].recoveryOnly,
  )
  return `<div class="tt-market-page">
 <div class="tt-section-head"><h3>Cloud downloads</h3><button type="button" data-session="update-data">Updates &amp; tick data ↗</button></div>
 <p>Connect a free London Strategic Edge key in Updates. Download delayed minute bars for offline replay. Weekly checks refresh NQ. Refresh ES here. Deleting a download keeps your journals intact.</p>
 ${!state.supported ? '<p role="status">Downloads require the desktop data service.</p>' : ''}
 <div class="tt-group">${row('ES', true)}${row('NQ', true)}</div>
 ${catalog['NQ-1'] ? '<p>NQ tick replay is separate · ' + describe(catalog['NQ-1']) + '</p>' : ''}
 ${state.personal ? '<div class="tt-section-head"><h3>Forex &amp; Bitcoin</h3></div><div class="tt-group" data-personal-markets></div>' : ''}
 <div class="tt-section-head"><h3>Local history</h3></div>
 <p>Click In picker to hide a market from new sessions. Local data stays available to saved replays.</p>
 <div class="tt-group">${['MNQ', 'MES', ...extra].map((s) => row(s)).join('')}</div></div>`
}
export function settingsPage(tab, p, db, catalog, state) {
  const labels = ['Markets', 'Updates', 'Appearance', 'General']
  return `<div class="tt-page"><div class="tt-section-head"><h2>Settings</h2>${tourButton}</div><div class="tt-tabs" role="group" aria-label="Settings">${labels.map((t) => `<button type="button" data-session="${t}" aria-pressed="${tab === t}">${t}</button>`).join('')}</div>
 ${
   tab === 'Updates'
     ? '<div class="tt-update-page"></div>'
     : tab === 'Appearance'
       ? stylesPanel(p)
       : tab === 'General'
         ? `<div class="tt-styles">
 <div class="tt-section-head"><h3>Workspace</h3></div>
 ${switcher('hideIntro', 'Hide mode banner', p.hideIntro, 'Go straight to the session library.')}
 ${switcher('monday', 'Start the week on Monday', p.monday, 'Change the trading calendar.')}
 ${switcher('autoJournal', 'Open journal after exit', p.autoJournal, 'Pause replay when a position closes.')}
 <button type="button" class="tt-all" data-session="about">Data sources &amp; keyboard shortcuts ↗</button></div>`
         : markets(db, catalog, p, state)
 }
 </div>`
}
