// The time scale sits below every indicator pane. Use the chart's own scale
// height rather than treating everything below the price pane as a time drag.
export function navigationArea(x, y, width, height, bottom, timeHeight) {
  if (x < 0 || y < 0 || y >= bottom || width <= 0 || height <= 0) return
  if (x < width && y >= bottom - timeHeight) return 'time'
  if (y < height) return x >= width ? 'price' : 'plot'
}

// Axis drags are handled by the chart on the document, even outside the
// originating canvas. Observe them without capturing input from the chart.
export function viewportPointer(owner, refresh, release) {
  let current
  function move(e) {
    if (e.pointerId !== current.id) return
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) return release(e)
    if (
      !current.moving &&
      current.area === 'plot' &&
      Math.hypot(e.clientX - current.x, e.clientY - current.y) < 4
    )
      return
    current.moving = true
    refresh()
  }
  function stop() {
    if (!current) return
    owner.removeEventListener('pointermove', move, true)
    current = undefined
    refresh()
  }
  return {
    start(e, area) {
      if (!area || current || e.button !== 0 || e.ctrlKey) return
      current = { id: e.pointerId, area, moving: false, x: e.clientX, y: e.clientY }
      owner.addEventListener('pointermove', move, true)
    },
    accepts(e) {
      return !current || e.pointerId == null || current.id === e.pointerId
    },
    onAxis(e) {
      return current && current.id === e.pointerId && current.area !== 'plot'
    },
    dragging: () => !!current?.moving,
    stop,
  }
}
