import { readableColor } from './contrast.js'

export const light = {
  borderUp: '#000000',
  borderDown: '#000000',
  drawing: '#000000',
  zone: '#d6d6d6',
  grid: '#e8e8e8',
  bg: '#ffffff',
  axis: '#626b78',
  up: '#388e3c',
  down: '#000000',
  wickUp: '#000000',
  wickDown: '#000000',
  ink: '#323b4a',
  accent: '#285fc1',
  gain: '#177469',
  loss: '#ae3943',
  amber: '#99611a',
  cross: '#838895',
}
export const night = {
  borderUp: '#5096ff',
  borderDown: '#f07379',
  drawing: '#e4e6e9',
  zone: '#555860',
  grid: '#282a2d',
  bg: '#0f1011',
  axis: '#9299a4',
  up: '#2d82ff',
  down: '#e4e6e9',
  wickUp: '#5096ff',
  wickDown: '#f07379',
  ink: '#d8dce2',
  accent: '#6aa6ff',
  gain: '#32c3a5',
  loss: '#fa808b',
  amber: '#edc078',
  cross: '#9299a4',
}
export const themeKey = (s) => (s.dark ? 'nightColors' : 'dayColors')
export const paletteFor = (s) => ({ ...(s.dark ? night : light), ...s[themeKey(s)] })

// OHLC bars have no outline. Reuse the outline of hollow candles for their stroke.
export function barInk(palette, up) {
  const body = up ? palette.up : palette.down
  const border = up ? palette.borderUp : palette.borderDown
  const hollow = String(body).toLowerCase() === String(palette.bg).toLowerCase()
  return readableColor(hollow ? border : body, palette.bg, 3)
}

// These are the colors exposed by Chart Settings. Keep the semantic P&L
// colors and any future, unrelated palette fields out of chart presets.
export const chartColors = [
  'up',
  'down',
  'wickUp',
  'wickDown',
  'borderUp',
  'borderDown',
  'bg',
  'grid',
  'axis',
  'ink',
  'cross',
  'accent',
  'drawing',
  'zone',
]
const visualOptions = ['dark', 'borders', 'showWicks', 'gridH', 'gridV']
const pick = (source, keys) =>
  Object.fromEntries(
    keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]),
  )

// Saved charts from before the picker had a canvas, but no theme flag or
// text color. Recover them on use without rewriting the saved template.
export function chartTemplateStyle(style) {
  if (style.dark != null || !style.bg) return style
  const dark = readableColor(null, style.bg) === '#ffffff'
  return { dark, ink: (dark ? night : light).ink, ...style }
}

// The form and saved custom templates use flat fields. The chart keeps two
// independent palettes, and "zone" at the session level is the time zone.
export function applyChartTemplate(settings, template) {
  const style = chartTemplateStyle(template.style)
  const key = themeKey({ dark: style.dark ?? settings.dark })
  return {
    ...settings,
    ...pick(style, visualOptions),
    [key]: { ...settings[key], ...pick(style, chartColors) },
  }
}

function preset(id, title, dark, colors, { grid = true, borders = true } = {}) {
  const { up, down, wickUp = up, wickDown = down } = colors
  const palette = {
    ...(dark ? night : light),
    wickUp,
    wickDown,
    borderUp: wickUp,
    borderDown: wickDown,
    ...colors,
  }
  return {
    id,
    title,
    style: {
      ...pick(palette, chartColors),
      dark,
      borders,
      showWicks: true,
      gridH: grid,
      gridV: grid,
    },
  }
}

// A selection of familiar chart styles, grouped by canvas color.
export const chartTemplates = [
  preset('plamen', 'Plamen', false, light, { grid: false }),
  preset('classic-light', 'Classic Light', false, {
    up: '#089981',
    down: '#f23645',
    grid: '#edf0f3',
    axis: '#434651',
    ink: '#131722',
    cross: '#787b86',
    accent: '#2962ff',
    drawing: '#2a2e39',
  }),
  preset(
    'ict-mono',
    'ICT Mono',
    false,
    {
      up: '#ffffff',
      down: '#101010',
      wickUp: '#101010',
      ink: '#101010',
      accent: '#323232',
      axis: '#4b4b4b',
      cross: '#757575',
    },
    { grid: false },
  ),
  preset('blue-black', 'Blue & Black', false, {
    up: '#2866df',
    down: '#171c28',
    wickUp: '#173e94',
    bg: '#f4f7fc',
    grid: '#e1e7f2',
    drawing: '#162f5a',
    zone: '#b3c9f0',
    accent: '#1658d1',
  }),
  preset('colorblind-light', 'Colorblind Light', false, {
    up: '#0072b2',
    down: '#e69f00',
    wickDown: '#994900',
    wickUp: '#004b76',
    accent: '#6343a7',
    axis: '#354352',
    cross: '#546177',
    drawing: '#172835',
    zone: '#b1cadf',
  }),
  preset('hollow-red', 'Hollow Red', false, {
    up: '#ffffff',
    down: '#be2644',
    wickUp: '#11604a',
    wickDown: '#862339',
    accent: '#107059',
    axis: '#424d49',
    drawing: '#1f3430',
    grid: '#e5ece8',
  }),
  preset('paper', 'Paper', false, {
    bg: '#f8f2e5',
    up: '#267468',
    down: '#a24228',
    wickUp: '#294c3e',
    wickDown: '#683326',
    grid: '#e7decb',
    axis: '#685c4d',
    ink: '#35291f',
    cross: '#867762',
    accent: '#96502d',
    drawing: '#4a3628',
    zone: '#cbb68c',
  }),
  preset('solarized-light', 'Solarized Light', false, {
    bg: '#fdf6e3',
    up: '#859900',
    down: '#dc322f',
    wickUp: '#586e02',
    wickDown: '#a62c2a',
    grid: '#eee8d5',
    axis: '#52676e',
    ink: '#073642',
    cross: '#738687',
    accent: '#196eaa',
    drawing: '#073642',
    zone: '#93a1a1',
  }),
  preset('sakura', 'Sakura', false, {
    bg: '#fff7fa',
    up: '#6b51b8',
    down: '#c4316b',
    grid: '#f1e2eb',
    axis: '#6a5264',
    ink: '#34293b',
    cross: '#956586',
    accent: '#88469b',
    drawing: '#472946',
    zone: '#d9accc',
  }),
  preset(
    'mint-plum',
    'Mint & Plum',
    false,
    {
      bg: '#f3faf7',
      up: '#098877',
      down: '#633f79',
      wickUp: '#16574e',
      wickDown: '#472658',
      grid: '#d9ebe5',
      axis: '#425f59',
      ink: '#233f3a',
      accent: '#0a736b',
      cross: '#6a8880',
      drawing: '#214640',
      zone: '#97c9b9',
    },
    { grid: false },
  ),

  preset('midnight', 'Midnight', true, {
    bg: '#131722',
    up: '#26a69a',
    down: '#ef5350',
    grid: '#242936',
    axis: '#b2b5be',
    ink: '#d1d4dc',
    cross: '#9598a1',
    accent: '#5d91ff',
    drawing: '#e0e3eb',
    zone: '#565c72',
  }),
  preset('toptick-night', 'Toptick Night', true, night, { grid: false, borders: false }),
  preset(
    'ict-dark',
    'ICT Dark',
    true,
    {
      bg: '#161616',
      up: '#eeeeee',
      down: '#535353',
      wickDown: '#bdbdbd',
      grid: '#2a2a2a',
      axis: '#a9a9a9',
      ink: '#f5f5f5',
      cross: '#909090',
      accent: '#dedede',
      drawing: '#e4e4e4',
      zone: '#686868',
    },
    { grid: false },
  ),
  preset(
    'neon',
    'Neon Black',
    true,
    {
      bg: '#000000',
      up: '#00ee85',
      down: '#ff3859',
      grid: '#1a1a1a',
      axis: '#b0b5b7',
      ink: '#ffffff',
      cross: '#848e91',
      accent: '#02caff',
      drawing: '#f1f5f8',
      zone: '#4a5963',
    },
    { grid: false },
  ),
  preset('colorblind-dark', 'Colorblind Dark', true, {
    bg: '#101923',
    up: '#56b4e9',
    down: '#ffb52e',
    wickUp: '#97d6f7',
    wickDown: '#ffdf91',
    grid: '#233342',
    axis: '#c5d0da',
    ink: '#f4f8fc',
    cross: '#8fa7bd',
    accent: '#b599ff',
    drawing: '#eef5ff',
    zone: '#496986',
  }),
  preset('exchange', 'Exchange', true, {
    bg: '#0b0e11',
    up: '#0ecb81',
    down: '#f6465d',
    grid: '#20262d',
    axis: '#a5b0bf',
    ink: '#eaecef',
    cross: '#848e9c',
    accent: '#fcd535',
    drawing: '#ced3db',
    zone: '#475364',
  }),
  preset('nord', 'Nord', true, {
    bg: '#2e3440',
    up: '#a3be8c',
    down: '#d47483',
    wickDown: '#eb95a2',
    grid: '#3b4252',
    axis: '#c1cada',
    ink: '#eceff4',
    cross: '#96a6bf',
    accent: '#88c0d0',
    drawing: '#e5e9f0',
    zone: '#657999',
  }),
  preset('tokyo-night', 'Tokyo Night', true, {
    bg: '#1a1b26',
    up: '#7aa2f7',
    down: '#f7768e',
    grid: '#282b3c',
    axis: '#a9b1d6',
    ink: '#c0caf5',
    cross: '#808bb8',
    accent: '#bb9af7',
    drawing: '#d5ddff',
    zone: '#545c89',
  }),
  preset('dracula', 'Dracula', true, {
    bg: '#282a36',
    up: '#50fa7b',
    down: '#ff79c6',
    grid: '#383b4c',
    axis: '#babed7',
    ink: '#f8f8f2',
    cross: '#939ec7',
    accent: '#bd93f9',
    drawing: '#f8f8f2',
    zone: '#626987',
  }),
  preset('solarized-dark', 'Solarized Dark', true, {
    bg: '#002b36',
    up: '#2aa198',
    down: '#cb4b16',
    wickUp: '#4bc1b7',
    wickDown: '#f58253',
    grid: '#073c48',
    axis: '#a7b7b7',
    ink: '#eee8d5',
    cross: '#839496',
    accent: '#62adf0',
    drawing: '#fdf6e3',
    zone: '#477684',
  }),
]

export function activeChartTemplate(draft, saved) {
  // Old custom saves don't contain dark or ink. Compare only fields they stored.
  const matches = ({ style }) => Object.keys(style).every((key) => draft[key] === style[key])
  return saved.find(matches) || chartTemplates.find(matches)
}
