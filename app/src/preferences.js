import { linkFrames } from './chart-time.js'
import { tourButton } from './beginner-tour.js'
import { isExtra } from './markets.js'
import {
  applyChartTemplate,
  chartColors,
  chartTemplateStyle,
  light,
  night,
  paletteFor,
} from './chart-templates.js'
import { tab, page, footer, inspector, updateTemplateButton } from './inspector.js'
export { light, night, paletteFor, themeKey } from './chart-templates.js'

export const defaultLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.79, 1]
export function parseLevels(raw) {
  const values = [
    ...new Set(
      raw
        .trim()
        .split(/[ ,\n]+/)
        .filter(Boolean)
        .map(Number),
    ),
  ]
  if (
    values.length < 2 ||
    values.length > 24 ||
    values.some((n) => !Number.isFinite(n) || Math.abs(n) > 100)
  )
    throw Error('Enter 2–24 different ratios between −100 and 100.')
  return values.sort((a, b) => a - b)
}
export function chartPreferences(s, dialog, close, apply, { db, save, preview, mountUpdates }) {
  const palette = paletteFor(s)
  const base = s.dark ? night : light
  let dark = !!s.dark
  const original = {},
    defaults = {}
  const row = (name, body) => '<div class="setting-row"><span>' + name + '</span>' + body + '</div>'
  const toggle = (key, name, def = true, value = s[key] ?? def) => {
    original[key] = !!value
    defaults[key] = def
    return '<label><input type="checkbox" name="' + key + '">' + name + '</label>'
  }
  const color = (key, title) => {
    defaults[key] = base[key]
    original[key] = palette[key]
    return (
      '<input type="color" name="' + key + '" title="' + title + '" aria-label="' + title + '">'
    )
  }
  const select = (key, title, list, def) => {
    original[key] = s[key] ?? def
    defaults[key] = def
    return (
      '<select aria-label="' +
      title +
      '" name="' +
      key +
      '">' +
      list.map(([v, name]) => '<option value="' + v + '">' + name + '</option>').join('') +
      '</select>'
    )
  }
  const margin = (key, title, def, unit, max) => {
    original[key] = s[key] ?? def
    defaults[key] = def
    return row(
      title,
      '<input type="number" aria-label="' +
        title +
        '" required min="0" max="' +
        max +
        '" name="' +
        key +
        '"><small>' +
        unit +
        '</small>',
    )
  }
  const style = [
    [0, 'Solid'],
    [1, 'Dotted'],
    [2, 'Dashed'],
    [3, 'Long dash'],
  ]
  const pages = [
    [
      'symbol',
      'Symbol',
      'chart-candlestick',
      '<h3>Candles</h3>' +
        row('Body', color('up', 'Up body') + color('down', 'Down body')) +
        row(
          toggle('borders', 'Borders', !s.dark),
          color('borderUp', 'Up border') + color('borderDown', 'Down border'),
        ) +
        row(
          toggle('showWicks', 'Wick'),
          color('wickUp', 'Up wick') + color('wickDown', 'Down wick'),
        ) +
        '<h3>Other charts</h3>' +
        row('Line and area', color('accent', 'Line chart')) +
        '<button type="button" class="discard" id="resetColors">Reset colors</button>',
    ],
    [
      'status',
      'Status line',
      'list',
      '<h3>Symbol</h3>' +
        row(toggle('titleVisible', 'Title'), '') +
        row(toggle('showLegend', 'OHLC values'), '') +
        '<h3>Studies</h3>' +
        row(toggle('research', 'Session research'), '') +
        row(
          'HTF candle',
          select(
            'po3Frame',
            'HTF candle',
            [
              [0, 'Automatic'],
              [60, '1 minute'],
              [900, '15 minutes'],
              [3600, '1 hour'],
              [14400, '4 hours'],
              [86400, 'Daily'],
              [604800, 'Weekly'],
              [2592000, 'Monthly'],
            ],
            0,
          ),
        ) +
        row(toggle('gapMarkers', 'Intraday gaps · 20m+'), '') +
        (isExtra(s.active)
          ? ''
          : row(toggle('newsMarkers', 'USD release markers'), '') +
            row(toggle('dataWicks', 'Automatic data wick', false), '') +
            '<p class="setting-hint">Shows the latest wick with release markers. You can remove the optional News / Data Wick study separately.</p>') +
        row(
          'Data wick window',
          select(
            'dataWickMinutes',
            'Data wick window',
            [
              [1, '1 minute'],
              [5, '5 minutes'],
              [15, '15 minutes'],
              [30, '30 minutes'],
            ],
            1,
          ),
        ),
    ],
    [
      'scale',
      'Scales and lines',
      'move-vertical',
      '<h3>Price scale</h3>' +
        row(
          'Last price line',
          select('lastStyle', 'Current price', [...style, [-1, 'Hidden']], 1),
        ) +
        row(toggle('countdown', 'Candle countdown'), '') +
        row(
          'Text',
          color('axis', 'Axis labels') +
            select(
              'fontSize',
              'Axis label size',
              [10, 11, 12, 13, 14, 15, 16].map((v) => [v, v]),
              12,
            ),
        ),
    ],
    [
      'canvas',
      'Canvas',
      'pencil',
      '<h3>Navigation</h3>' +
        row(toggle('zoomBothAxes', 'Zoom both axes when the interval lock is on', false), '') +
        row(toggle('fastDrawingPreview', 'Fast preview from the first scroll or zoom', false), '') +
        '<h3>Chart basic styles</h3>' +
        row('Background', color('bg', 'Background')) +
        row('Chart text', color('ink', 'Chart text')) +
        row(toggle('gridV', 'Vertical grid lines', false), '') +
        row(toggle('gridH', 'Horizontal grid lines', false), '') +
        row('Grid color', color('grid', 'Grid color')) +
        row(
          'Cursor lines',
          color('cross', 'Crosshair') + select('crossStyle', 'Crosshair style', style, 2),
        ) +
        '<h3>Margins</h3>' +
        margin('topMargin', 'Top', 10, '%', 40) +
        margin('bottomMargin', 'Bottom', 8, '%', 40) +
        margin('rightBars', 'Right', 10, 'bars', 100) +
        '<button type="button" class="muted" data-do="fit">Reset layout</button>',
    ],
    [
      'trading',
      'Trading',
      'arrow-up-right',
      '<h3>Simulated trading</h3>' +
        row(toggle('quickTrade', 'Buy and sell buttons'), '') +
        row(toggle('showFills', 'Trade markers', true, !s.hideFills), ''),
    ],
    [
      'draw',
      'Drawings',
      'shapes',
      '<h3>Visibility</h3>' +
        row(toggle('hide', 'Hide all drawings', false), '') +
        '<h3>Drawing tools</h3>' +
        row(
          'Magnet',
          select(
            'magnet',
            'Magnet',
            [
              [0, 'Off'],
              [1, 'Weak'],
              [2, 'Strong'],
            ],
            1,
          ),
        ) +
        row(toggle('keep', 'Keep drawing', false, s.stay), '') +
        row(
          toggle(
            'favorites',
            'Favorite toolbar',
            true,
            s.workspace ? s.multiFavorites === true : !s.noFavorites,
          ),
          '',
        ) +
        row('Default line', color('drawing', 'Default drawing color')) +
        row('Rectangle fill', color('zone', 'Default rectangle fill')),
    ],
    ['updates', 'Updates', 'refresh-cw', ''],
    ...(isExtra(s.active) || ['NQ', 'ES'].includes(s.active) || s.workspace
      ? []
      : [
          [
            'sync',
            'Sync charts',
            'link-2',
            '<h3>MNQ and MES</h3>' +
              row(toggle('linkFrames', 'Timeframe'), '') +
              row(toggle('linkCursor', 'Crosshair'), '') +
              row(toggle('linkRange', 'Pan and zoom'), ''),
          ],
        ]),
  ]
  original.magnet = s.magnet ?? (s.snap ? 1 : 0)
  dialog(
    'Settings',
    '<form id="chartSettings" class="inspector"><div class="settings-grid"><div role="tablist" aria-label="Settings">' +
      pages.map(([id, n, icon]) => tab(id, n, icon)).join('') +
      '</div>' +
      pages.map(([id, , , content]) => page(id, content)).join('') +
      '</div>' +
      footer('<span class="template-name" role="status"></span>') +
      '</form>',
  )
  const form = document.querySelector('#chartSettings')
  form
    .closest('dialog')
    .querySelector('.heading button')
    .insertAdjacentHTML('beforebegin', tourButton)
  const dispose = mountUpdates?.(form.querySelector('[data-section="updates"]'))
  if (dispose) form.closest('dialog').addEventListener('close', dispose, { once: true })
  const ctrl = (k) => form.elements.namedItem(k)
  const read = () => ({
    dark,
    ...Object.fromEntries(
      Object.keys(original).map((k) => {
        const field = ctrl(k)
        return [
          k,
          field.type === 'checkbox'
            ? field.checked
            : field.type === 'color'
              ? field.value
              : Number(field.value),
        ]
      }),
    ),
  })
  const write = (values, preset = false) => {
    dark = values.dark ?? !!s.dark
    // Built-ins only touch the visual controls, including when another field
    // is still being edited. Saved templates restore a complete form.
    for (const [k, v] of Object.entries(preset ? values : { ...original, ...values })) {
      const field = ctrl(k)
      if (field) field[typeof v === 'boolean' ? 'checked' : 'value'] = v
    }
  }
  write(original)
  const initial = read()
  function settings(data) {
    const result = applyChartTemplate(s, { style: data })
    // Applying a color preset must not materialize unrelated defaults in a
    // session, or discard edits the user made on another page of the form.
    for (const [key, value] of Object.entries(data)) {
      if (value === initial[key] || chartColors.includes(key)) continue
      if (key === 'showFills') result.hideFills = !value
      else if (key === 'favorites') {
        if (s.workspace) result.multiFavorites = value
        else result.noFavorites = !value
      } else if (key === 'keep') result.stay = value
      else if (key === 'linkFrames') linkFrames(result, value)
      else result[key] = value
    }
    if (data.magnet !== initial.magnet) result.snap = data.magnet > 0
    return result
  }
  const launch = form.querySelector('.template')
  updateTemplateButton(launch, initial, db)
  let committed = false
  const update = () => {
    const draft = read()
    updateTemplateButton(launch, draft, db)
    if (form.matches(':valid')) preview(settings(draft))
  }
  form.oninput = form.onchange = (event) => {
    if (!event.target.closest('.update-prefs')) update()
  }
  inspector(form, {
    db,
    save,
    key: 'chart',
    read: (validate = true) => (!validate || form.reportValidity() ? read() : null),
    defaults,
    apply: (values, preset) => {
      write(chartTemplateStyle(values), preset)
      update()
    },
    cancel: () => {
      if (!committed) preview(s)
    },
  })
  form.querySelector('#resetColors').onclick = () => {
    for (const k of chartColors) ctrl(k).value = (dark ? night : light)[k]
    update()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    committed = true
    Object.assign(s, settings(read()))
    close()
    apply()
  }
}
