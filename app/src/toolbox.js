import {
  ChevronRight,
  Plus,
  Square,
  Ellipsis,
  Link2,
  Unlink,
  CodeXml,
  Check,
  ListFilter,
  Clock3,
  EyeOff,
  Eye,
  Lock,
  LockOpen,
  Star,
  Camera,
  PanelBottom,
} from 'lucide'
import { drawingIcons } from './tool-icons.js'

export const toolIcons = {
  ...drawingIcons,
  ChevronRight,
  Plus,
  Square,
  Ellipsis,
  Link2,
  Unlink,
  CodeXml,
  Check,
  ListFilter,
  Clock3,
  EyeOff,
  Eye,
  Lock,
  LockOpen,
  Star,
  Camera,
  PanelBottom,
}

export const tools = {
  cursor: ['crosshair', 'Cursor · Esc'],
  line: ['slash', 'Trendline · T'],
  channel: ['gallery-vertical-end', 'Parallel channel'],
  hray: ['move-right', 'Horizontal ray'],
  horizontal: ['minus', 'Horizontal line · H'],
  ray: ['move-up-right', 'Ray'],
  extended: ['move-diagonal', 'Extended line'],
  arrow: ['arrow-up-right', 'Arrow'],
  vertical: ['separator-vertical', 'Vertical line · V'],
  cross: ['cross-line', 'Cross line'],
  brush: ['brush', 'Brush'],
  highlighter: ['highlighter', 'Highlighter'],
  rect: ['rectangle', 'Rectangle · R'],
  rotated: ['rectangle-horizontal', 'Rotated rectangle'],
  circle: ['circle', 'Circle'],
  ellipse: ['ellipse', 'Ellipse'],
  path: ['waypoints', 'Path'],
  pathline: ['trending-up', 'Pathline'],
  triangle: ['triangle', 'Triangle'],
  arc: ['spline', 'Arc'],
  fib: ['chart-no-axes-gantt', 'Fib retracement · F'],
  fibext: ['chart-no-axes-combined', 'Trend-based Fib extension'],
  fibtime: ['chart-no-axes-column', 'Fib time zones'],
  fibcircles: ['orbit', 'Fib circles'],
  fan: ['fan', 'Gann fan'],
  gann: ['square-slash', 'Gann box'],
  long: ['long-position', 'Long position · Buy 1:1'],
  short: ['short-position', 'Short position · Sell 1:1'],
  profile: ['chart-bar', 'Fixed range volume profile'],
  tpo: ['align-start-vertical', 'Fixed range TPO'],
  sessionvp: ['chart-bar-big', 'Session volume profile'],
  sessiontpo: ['grid-2x2', 'Session TPO'],
  vwap: ['anchored-vwap', 'Anchored VWAP'],
  text: ['type', 'Text'],
  callout: ['message-square', 'Callout'],
  price: ['tags', 'Price label'],
  up: ['arrow-up', 'Arrow up'],
  down: ['arrow-down', 'Arrow down'],
  measure: ['ruler', 'Measure · Shift + click'],
  pricerange: ['move-vertical', 'Price range'],
  daterange: ['move-horizontal', 'Date range'],
  range: ['pencil-ruler', 'Date and price range'],
}
export const groups = {
  lines: [
    'Lines',
    'line',
    'hray',
    'horizontal',
    'ray',
    'extended',
    'arrow',
    'vertical',
    'cross',
    'channel',
  ],
  shapes: [
    'Shapes',
    'rect',
    'brush',
    'highlighter',
    'rotated',
    'circle',
    'ellipse',
    'path',
    'pathline',
    'triangle',
    'arc',
  ],
  levels: ['Fib & Gann', 'fib', 'fibext', 'fibtime', 'fibcircles', 'fan', 'gann'],
  forecast: ['Forecasting', 'long', 'short'],
  profile: ['Order Flow', 'profile', 'sessionvp', 'tpo', 'sessiontpo', 'vwap'],
  notes: ['Text & notes', 'text', 'callout', 'price', 'up', 'down'],
  measure: ['Measure & capture', 'measure', 'range', 'pricerange', 'daterange'],
}
export const defaults = [
  'line',
  'rect',
  'fib',
  'long',
  'short',
  'text',
  'gann',
  'brush',
  'highlighter',
  'path',
]
export const favoriteTools = (s) => s.pinnedTools ?? defaults
export const drawingVisibilityLabel = (hidden) => (hidden ? 'Show drawings' : 'Hide all drawings')
export function rememberTool(s, key) {
  for (const [id, [, ...items]] of Object.entries(groups)) {
    if (items.includes(key)) (s.lastTools ??= {})[id] = key
  }
}
export function splitButton(id, title, main, icon) {
  return (
    '<div class="rail-group">' +
    main +
    '<button class="more" data-do="menu-' +
    id +
    '" title="' +
    title +
    '" aria-label="' +
    title +
    '" aria-haspopup="true">' +
    icon('chevron-right') +
    '</button></div>'
  )
}
export function toolbox(s, key, draw, icon) {
  const [title, first] = groups[key]
  return splitButton(key, title + ' tools', draw(s.lastTools?.[key] ?? first), icon)
}
export function toolMenu(key, s, tool, icon) {
  const choice = (act, ico, label, on) =>
    '<button data-do="' +
    act +
    '" class="tool-choice" aria-pressed="' +
    !!on +
    '">' +
    icon(ico) +
    '<span>' +
    label +
    '</span>' +
    (on ? icon('check') : '') +
    '</button>'
  const section = (name, body) => '<h3>' + name + '</h3>' + body
  if (key === 'magnet')
    return section(
      'Magnet strength',
      ['Off', 'Weak', 'Strong']
        .map((l, n) => choice('magnet-' + n, 'magnet', l, (s.snap ? s.magnet || 1 : 0) === n))
        .join(''),
    )
  if (key === 'visibility')
    return section(
      'Visibility',
      choice('hide', 'eye-off', 'Hide all drawings', s.hide) +
        choice('hideStudies', 'eye-off', 'Hide indicators', s.hideStudies) +
        choice('hideAll', 'eye-off', 'Hide both', s.hide && s.hideStudies),
    )
  if (key === 'remove')
    return section(
      'Remove',
      choice('delete', 'trash-2', 'Selected drawing') +
        choice('clearDrawings', 'trash-2', 'Unlocked drawings'),
    )
  const set = key === 'all' ? Object.values(groups) : [groups[key]]
  return (
    set
      .map(([name, ...list]) =>
        section(
          name,
          list
            .map((k) => {
              const [ico, title] = tools[k],
                [label, hotkey] = title.split(' · '),
                pinned = favoriteTools(s).includes(k)
              return (
                '<div class="tool-item"><button data-do="draw-' +
                k +
                '" class="tool-choice" aria-pressed="' +
                (tool === k) +
                '">' +
                icon(ico) +
                '<span>' +
                label +
                '</span>' +
                (hotkey ? '<small>' + hotkey + '</small>' : '') +
                '</button><button class="pin" data-do="pin-' +
                k +
                '" title="' +
                (pinned ? 'Unpin ' : 'Pin ') +
                label +
                '" aria-pressed="' +
                pinned +
                '">' +
                icon('star') +
                '</button></div>'
              )
            })
            .join('') +
            (name === groups.measure[0] ? choice('capture', 'camera', 'Copy studio image') : ''),
        ),
      )
      .join('') + (key !== 'all' ? choice('menu-all', 'shapes', 'All drawing tools') : '')
  )
}
