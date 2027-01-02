import { firms } from './prop.js'

// Small original geometric badges, independent of any firm's logo assets.
const marks = [
  'M6 17 15 8h11l-4 4h-5l-7 7zm5 6 8-8h7l-9 9h-5z',
  'M5 19 14 6h5L9 21zm6 6 11-16 4 5-7 11zm10 0 6-9v9z',
  'M5 9h22l-3 5h-6v10l-5 3V14H8z',
  'M5 23 14 7h5l-9 16zm9 0 6-11 7 11h-5l-2-4-2 4z',
  'M5 8h21l-4 4H5zm0 6h15l-4 4H5zm0 6h9l-5 5H5z',
  'M5 23V12l6-5v11l5-4v7l-5 5zm12-12 5-5 5 4v11l-6 5V15l-4 3z',
  'M6 8h8v8H6zm11 8V8h9v8zm-6 9v-6h10v6z',
  'M5 13 16 6l11 7-5 3-6-4-6 4zm0 6 5-3 6 4 6-4 5 3-11 7z',
  'M5 7h7l4 5 4-5h7L16 21zm4 16 4-3 3 4 3-4 4 3-7 5z',
  'M5 14 16 5l11 9H17v12h-5V14zm15 4h5v7h-5z',
  'M5 21h5V11l5-4v18H5zm13-6 5-7v11h4l-9 7z',
  'M5 17 15 6v7h12L17 26v-7H5z',
  'M6 16 12 6h9l5 8h-6l-2-4h-3l-4 6zm1 2h6l2 4h3l4-6h5l-6 10h-9z',
  'M5 12h9V6l12 10-12 10v-6H5l5-4z',
  'M5 7h7l5 9-5 9H5l6-9zm12 0h6l5 9-5 9h-6l5-9z',
  'M6 7h20L16 17zm0 4 10 10 10-10v7l-10 9L6 18z',
  'M5 24 11 8h6l-6 16zm10 0 6-16h6l-6 16z',
  'M16 4 27 15l-4 4-7-7-7 7-4-4zm0 12 6 6-6 6-6-6z',
  'M6 7h20v5H12v13H6zm10 9h10v4h-6v5h-4z',
  'M6 9h7v7H6zm10-3h10v10H16zM6 19h20v5H6z',
  'M5 22 9 10h5l-4 12zm7 3 6-19h5l-6 19zm8-3 4-12h4l-4 12z',
  'M6 6h6v15h14v5H6zm9 0h11v11H15z',
]
export function firmMark(id, size = 34) {
  const i = Object.keys(firms).indexOf(id)
  const accent = i < 0 ? '#84e2cf' : firms[id].accent
  return `<svg width="${Number(size)}" height="${Number(size)}" viewBox="0 0 32 32" aria-hidden="true" style="flex:none;color:${accent}"><rect x=".5" y=".5" width="31" height="31" rx="9" stroke="currentColor" stroke-opacity=".22" fill="currentColor" fill-opacity=".09"/><path fill="currentColor" d="${marks[Math.max(0, i) % marks.length]}"/></svg>`
}
