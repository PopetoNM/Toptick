import { motionStack, motionSurface } from './motion-drawings.js'

// Saved shapes move on nearly every pan or zoom. Keep their SVG elements,
// including the invisible resize targets, alive between chart paints.
const retained = new Set([
  'line',
  'ray',
  'extended',
  'horizontal',
  'vertical',
  'cross',
  'hray',
  'price',
  'rect',
  'long',
  'short',
  'text',
  'fib',
])
// Panning a dense chart by one pixel can otherwise invalidate thousands of
// SVG attributes. Keep coordinates local until zooming or moving far away.
// Preserve exact axis values when moving between selected and saved shapes.
// Only normalize the fractional subtraction during a translated pan.
const localX = (x, shift) => (shift ? Math.round((x - shift) * 1e6) / 1e6 : x)
const join = (...parts) => {
  const values = []
  for (const part of parts) {
    if (Array.isArray(part)) values.push(...part)
    else if (part) values.push(part)
  }
  return values
}
const element = (tag, attrs, content) => ({
  tag,
  attrs,
  children:
    content == null || typeof content === 'string'
      ? []
      : Array.isArray(content)
        ? content
        : [content],
  text: typeof content === 'string' ? content : '',
})

function patch(parent, previous, next) {
  const match = previous?.tag === next.tag
  const node = match
    ? previous.node
    : parent.ownerDocument.createElementNS(parent.namespaceURI, next.tag)
  next.node = node
  const attrs = match ? previous.attrs : {}
  for (const key in attrs) if (!(key in next.attrs)) node.removeAttribute(key)
  for (const key in next.attrs) {
    if (attrs[key] === next.attrs[key]) continue
    node.setAttribute(key, next.attrs[key])
  }
  if (next.text !== (match ? previous.text : '')) node.textContent = next.text
  const children = match ? previous.children : []
  for (let i = 0; i < next.children.length; i++) patch(node, children[i], next.children[i])
  for (let i = next.children.length; i < children.length; i++) children[i].node.remove()
  if (!match) {
    if (previous) previous.node.replaceWith(node)
    else parent.append(node)
  }
}

export function drawingLayer(overlay, kit, createSurface = motionSurface) {
  const group = () => overlay.ownerDocument.createElementNS(overlay.namespaceURI, 'g')
  const under = group(),
    saved = group(),
    over = group()
  overlay.append(under, saved, over)
  let origin,
    unit,
    span,
    shift = 0,
    applied = 0
  const tools = kit(
    (tag, attrs, children) => {
      // Text inside captions and trade readouts already uses group-local
      // coordinates. The enclosing translate positions it on the chart.
      if (tag !== 'text') {
        if (attrs.x != null) attrs.x = localX(attrs.x, shift)
        if (attrs.x1 != null) {
          attrs.x1 = localX(attrs.x1, shift)
          attrs.x2 = localX(attrs.x2, shift)
        }
        if (attrs.cx != null) attrs.cx = localX(attrs.cx, shift)
      }
      return element(tag, attrs, children)
    },
    join,
    String,
  )
  tools.translate = (x, y) => 'translate(' + localX(x, shift) + ' ' + y + ')'
  let background = '',
    foreground = ''
  const slots = []
  const pending = []
  let surface,
    stack,
    timer,
    previewing = false
  function showPreview(view) {
    if (pending.some((shape) => typeof shape === 'string')) {
      if (!view.draggingView && !view.burst) return false
      if (!stack) {
        surface?.destroy()
        surface = undefined
        stack = motionStack(overlay, over, createSurface)
      }
      if (stack.show(pending, shift, view)) return true
      stack.destroy()
      stack = undefined
      return false
    }
    stack?.destroy()
    stack = undefined
    if (surface === undefined) surface = createSurface(overlay, over)
    return surface?.show(pending, shift, view)
  }
  function resetMotion() {
    clearTimeout(timer)
    timer = undefined
    previewing = false
    stack?.destroy()
    stack = undefined
    surface?.hide()
    saved.removeAttribute('display')
  }
  function restore() {
    if (previewing) resetMotion()
    if (shift !== applied) {
      if (shift) saved.setAttribute('transform', 'translate(' + shift + ' 0)')
      else saved.removeAttribute('transform')
      applied = shift
    }
    for (let i = 0; i < pending.length; i++) {
      const next = pending[i]
      let slot = slots[i]
      if (!slot) {
        slot = slots[i] = { node: group(), counter: 0 }
        saved.append(slot.node)
      }
      // Tools with absolute SVG markup keep screen coordinates even
      // inside the translated group. This preserves drawing z-order.
      const counter = typeof next === 'string' ? shift : 0
      if (slot.counter !== counter) {
        if (counter) slot.node.setAttribute('transform', 'translate(' + -counter + ' 0)')
        else slot.node.removeAttribute('transform')
        slot.counter = counter
      }
      if (typeof next === 'string') {
        if (slot.value !== next) slot.node.innerHTML = next
      } else {
        if (typeof slot.value === 'string') {
          slot.node.replaceChildren()
          slot.value = undefined
        }
        patch(slot.node, slot.value, next)
      }
      slot.value = next
    }
    while (slots.length > pending.length) slots.pop().node.remove()
    pending.length = 0
  }
  return {
    destroy() {
      clearTimeout(timer)
      surface?.destroy()
      stack?.destroy()
      pending.length = 0
    },
    resumeHover() {
      if (timer) restore()
    },
    target(event) {
      if (!previewing) return event.target
      // A click can arrive before the idle timer. Restore the exact latest
      // geometry synchronously, then hit-test using the real SVG handles.
      restore()
      const hit = overlay.ownerDocument.elementFromPoint(event.clientX, event.clientY)
      return hit && overlay.contains(hit) ? hit : event.target
    },
    begin(x, step, width) {
      pending.length = 0
      // For small layers, absolute positions are cheaper than moving a group.
      if (
        slots.length < 16 ||
        width !== span ||
        Math.abs(step - unit) > 1e-7 ||
        origin == null ||
        Math.abs(x - origin) > width * 2
      ) {
        origin = x
        span = width
        unit = step
      }
      shift = x - origin
    },
    offset(shape) {
      return applied && saved.contains(shape) && !shape.parentNode.hasAttribute('transform')
        ? applied
        : 0
    },
    clear() {
      pending.length = 0
      shift = 0
      this.paint('', '')
    },
    add(d, index, draw) {
      // Common tools emit geometry for in-place updates.
      // Other tools can still provide arbitrary SVG in the same stacking order.
      const retain = retained.has(d.type)
      pending.push(draw(d, index, null, retain ? tools : undefined))
    },
    paint(back, front, view) {
      // Complete all price projections and text measurements before writing
      // any SVG. Interleaved measurement forces WebKit to lay out every plan.
      if (background !== back) under.innerHTML = background = back
      if (foreground !== front) over.innerHTML = foreground = front
      // Keep arbitrary SVG tools in their original stacking order. Small
      // layers are already cheap and need no extra canvas.
      if (
        view &&
        (view.draggingView || view.moving || timer) &&
        pending.length >= (view.burst && !view.fast && !view.draggingView ? 96 : 48) &&
        showPreview(view)
      ) {
        if (!previewing) saved.setAttribute('display', 'none')
        previewing = true
        // A chart or axis drag has a definite end. Keep the surface through
        // pauses and restore SVG on release rather than on a quiet frame.
        if (view.draggingView) {
          clearTimeout(timer)
          timer = undefined
          return
        }
        // Cursor or quote refreshes cannot postpone restoring hover controls.
        if (view.moving) {
          clearTimeout(timer)
          timer = setTimeout(restore, 120)
        }
        return
      }
      restore()
    },
  }
}
