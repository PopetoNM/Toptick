// SVG and the navigation canvas share these colors. Keep all work independent
// of the DOM and cache by value so palette changes take effect on the next paint.
const cache = new Map()
const black = [0, 0, 0]
const white = [255, 255, 255]
const linear = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})
const luminance = ([r, g, b]) => 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b]
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const strongest = (paper) => (ratio(0, paper) > ratio(1, paper) ? black : white)
const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

function remember(key, result) {
  if (cache.size >= 2048) cache.clear()
  cache.set(key, result)
  return result
}

// Saved swatches use hex. Accept shorthand, alpha and the literal black/white
// used by older chart labels. Invalid values never reach SVG or canvas.
function parse(value) {
  const color = value.trim().toLowerCase()
  if (color === 'white') return white
  if (color === 'black') return black
  if (!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(color)) return
  const digits = color.slice(1)
  const full = digits.length < 5 ? digits.replace(/./g, '$&$&') : digits
  return full.match(/../g).map((pair) => parseInt(pair, 16))
}

function composite(rgb, bg) {
  return rgb.length === 4 ? mix(bg, rgb, rgb[3] / 255) : rgb
}

// The starting mix fails, the end passes. Test the final rounded channels.
function minimumMix(start, end, paper, minimum, low = 0) {
  let high = 255
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (ratio(luminance(mix(start, end, mid / 255)), paper) >= minimum) high = mid
    else low = mid
  }
  return high
}

// Search towards both black and white. On midtone backgrounds either can
// work, so choose the smaller RGB change.
function adjust(rgb, paper, minimum) {
  let best = strongest(paper)
  let distance = Infinity
  for (const end of [black, white]) {
    if (ratio(luminance(end), paper) < minimum) continue
    const candidate = mix(rgb, end, minimumMix(rgb, end, paper, minimum) / 255)
    const delta = candidate.reduce((sum, v, i) => sum + (v - rgb[i]) ** 2, 0)
    if (delta < distance) {
      best = candidate
      distance = delta
    }
  }
  return best
}

export function readableColor(color, bg, minimum = 4.5) {
  if (typeof color !== 'string') color = ''
  if (typeof bg !== 'string') bg = ''
  const key = minimum + ':' + bg + ':' + color
  const hit = cache.get(key)
  if (hit) return hit
  const background = composite(parse(bg) || white, white)
  const paper = luminance(background)
  const source = parse(color)
  const ink = source ? composite(source, background) : strongest(paper)
  if (ratio(luminance(ink), paper) < minimum) return remember(key, hex(adjust(ink, paper, minimum)))
  return remember(key, /^#[\da-f]{6}$/i.test(color) ? color : hex(ink))
}

// Increase the alpha byte of a faded guide only as far as necessary, so
// candles underneath remain visible. The background is the opaque chart
// or the composited gap fill.
export function readableGuide(color, bg, alpha, minimum) {
  const key = 'guide:' + minimum + ':' + bg + ':' + color + ':' + alpha
  const hit = cache.get(key)
  if (hit) return hit
  const stroke = readableColor(color, bg, minimum)
  const rgb = parse(stroke)
  const background = parse(bg)
  const paper = luminance(background)
  if (ratio(luminance(mix(background, rgb, alpha / 255)), paper) < minimum)
    alpha = minimumMix(background, rgb, paper, minimum, alpha)
  return remember(key, stroke + alpha.toString(16).padStart(2, '0'))
}
