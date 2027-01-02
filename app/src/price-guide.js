import { formatPrice, snapPrice } from './markets.js'

export const levelColors = { entry: '#2962ff', stop: '#f23645', target: '#089981', be: '#7c3aed' }
const titles = { stop: 'SL', target: 'TP', be: 'BE' }

// Like a working order drag, a ticket pick follows the price axis. Opening the
// ticket can shift a different candle under the drawing magnet between paints.
export function orderPickPrice(symbol, series, y) {
  const price = series.coordinateToPrice(y)
  return Number.isFinite(price) ? snapPrice(symbol, price) : null
}

// The native crosshair disappears beyond the last bar. Render this guide in
// plot coordinates so placement and edits also work in the empty right margin.
export function mountPriceGuide(el, symbol) {
  const layer = el.ownerDocument.createElement('div')
  layer.className = 'price-guide'
  layer.hidden = true
  layer.setAttribute('aria-hidden', 'true')
  layer.innerHTML = '<i></i><b></b><time></time>'
  const [dot, label, time] = layer.children
  el.append(layer)
  return (key, value, x, y, width, height, stamp = '', onScale = false) => {
    if (!key || ![value, x, y].every(Number.isFinite) || !width || !height) {
      layer.hidden = true
      delete layer.dataset.be
      return
    }
    layer.hidden = false
    const axisOnly = key === 'entry' || key === 'cursor'
    layer.classList.toggle('axis-only', axisOnly)
    dot.hidden = axisOnly
    layer.dataset.level = key === 'be' ? 'stop' : key
    layer.dataset.be = String(key === 'be')
    layer.dataset.price = String(value)
    layer.style.width = width + 'px'
    layer.style.height = height + 'px'
    layer.style.setProperty('--guide-x', Math.max(0, Math.min(x, width)) + 'px')
    layer.style.setProperty('--guide-y', Math.max(0, Math.min(y, height)) + 'px')
    layer.style.setProperty('--guide-color', axisOnly ? 'var(--cursor-color)' : levelColors[key])
    layer.classList.toggle('left', x > width - 146)
    layer.classList.toggle('below', y < 36)
    label.hidden = onScale
    label.textContent = (axisOnly ? '' : titles[key] + '  ') + formatPrice(symbol, value)
    if (axisOnly) {
      layer.style.setProperty('--axis-width', Math.max(0, el.clientWidth - width) + 'px')
      layer.style.setProperty('--axis-bottom', el.clientHeight - height + 'px')
    }
    time.textContent = stamp
  }
}
