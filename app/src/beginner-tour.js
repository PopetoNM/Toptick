export const tourButton = `<button type="button" class="tour-open" data-do="beginnerTour" aria-haspopup="dialog">
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5"/><path d="m16.5 7.5-3 6-6 3 3-6z"/>
  </svg>Beginner tour</button>`

const library = [
  [
    '#dashboard .ses-nav[data-session=Backtest]',
    'Start a practice session',
    'In Backtest, choose Classic to practice freely or Prop to simulate a challenge. Pick a market and a past date to start replaying.',
  ],
  [
    '#dashboard .ses-nav[data-session=Journal]',
    'Keep a trading journal',
    'Your trades appear here automatically. Add a note about your decision, then jump back to the entry to review it.',
  ],
]
const resume = [
  '#dashboard [data-session=sessions]',
  'Find your saved sessions',
  'Your charts, drawings and trades are saved on this device. Open a session to pick up where you left off.',
]
const start = [
  '#dashboard [data-session=sessions]',
  'Explore the chart next',
  'Open or create a session. Choose the gear above the chart, then Beginner tour to learn the replay and drawing controls.',
]
const chart = [
  [
    '#top .market',
    'Choose your market',
    'This symbol tells you which market is active. Open the list to switch charts or start a session in another market.',
  ],
  [
    '#top .interval-bar',
    'Set the candle length',
    'On 1m, each candle represents one minute. Try 15m for a wider view. Changing the interval keeps your replay time.',
  ],
  [
    '#transport',
    'Control the replay',
    'On the chart, press Space to play or pause. Press → to advance one step. Use the speed menu to slow down a busy stretch.',
  ],
  [
    '#tools [data-do=menu-all]',
    'Plan a trade',
    'Choose Long position or Short position, then click the chart. Drag the stop and target to plan your risk. Drawing a plan won’t place an order.',
  ],
  [
    '#tools [data-do=hide]',
    'See the candles clearly',
    'Click the eye to hide your drawings. Click again to bring them back. Your indicators and trade markers stay visible.',
  ],
  [
    '#indicators',
    'Add an indicator',
    'Search for a study such as Volume to add it to your chart. Use the eye beside its name to hide it temporarily.',
  ],
  [
    '#trade',
    'Practice placing an order',
    'Trade opens the simulated order ticket. Choose Buy or Sell, check the quantity and set your exits before submitting.',
  ],
  [
    '#dock [data-do=journal]',
    'Review your decisions',
    'Open Journal to compare trades you took with setups you skipped. Jump to trade reopens the chart at your entry with its drawings.',
  ],
  [
    '#logo',
    'Return to your sessions',
    'Click the Toptick logo to open your library. Start a new backtest or resume a saved session. You can repeat this tour from Settings.',
  ],
]

// Prefer a clear side of the control and keep the whole card inside the window.
export function tourPosition(rect, card, width, height) {
  const pad = 12,
    gap = 18
  const clamp = (n, limit) => Math.max(pad, Math.min(n, limit - pad))
  const x = clamp((rect.left + rect.right - card.width) / 2, width - card.width)
  const y = clamp((rect.top + rect.bottom - card.height) / 2, height - card.height)
  const fitsRight = rect.right + gap + card.width <= width - pad
  const fitsLeft = rect.left - gap - card.width >= pad
  // Keep the rest of a side toolbar visible while explaining a tool.
  if (rect.top > 48 && rect.left < 48 && fitsRight) return [rect.right + gap, y]
  if (rect.top > 48 && rect.right > width - 48 && fitsLeft) return [rect.left - gap - card.width, y]
  if (rect.bottom + gap + card.height <= height - pad) return [x, rect.bottom + gap]
  if (rect.top - gap - card.height >= pad) return [x, rect.top - gap - card.height]
  if (fitsRight) return [rect.right + gap, y]
  if (fitsLeft) return [rect.left - gap - card.width, y]
  return [x, rect.top + rect.bottom < height ? height - card.height - pad : pad]
}

export function beginnerTour(trigger, hasChart) {
  if (document.getElementById('beginnerTour')) return
  const dashboard = document.getElementById('dashboard')
  const settings = trigger.closest('dialog')
  const steps = dashboard.hidden ? [] : [...library, hasChart ? resume : start]
  if (hasChart) steps.push(...chart)
  if (!steps.length) return
  const tour = document.createElement('dialog')
  tour.id = 'beginnerTour'
  tour.setAttribute('aria-label', 'Beginner tour')
  tour.innerHTML = `<div class="tour-ring" aria-hidden="true"></div>
    <div class="tour-card">
      <div class="tour-top"><span></span><button type="button" aria-label="Close tour" title="Close tour · Esc">×</button></div>
      <div aria-live="polite" aria-atomic="true"><h2></h2><p></p></div>
      <div class="tour-nav"><button type="button" data-back>Back</button>
        <progress aria-label="Tour progress"></progress>
        <button type="button" data-next autofocus>Next</button></div>
    </div>`
  const get = (q) => tour.querySelector(q)
  const ring = get('.tour-ring'),
    card = get('.tour-card')
  const back = get('[data-back]'),
    next = get('[data-next]')
  const progress = get('progress')
  let index = 0
  function place() {
    const rect = document.querySelector(steps[index][0])?.getBoundingClientRect()
    const width = tour.clientWidth,
      height = tour.clientHeight
    const visible =
      rect?.width &&
      rect.height &&
      rect.right > 0 &&
      rect.left < width &&
      rect.bottom > 0 &&
      rect.top < height
    ring.hidden = !visible
    if (visible) {
      const left = Math.max(1, rect.left - 4),
        top = Math.max(1, rect.top - 4)
      Object.assign(ring.style, {
        left: left + 'px',
        top: top + 'px',
        width: Math.min(rect.right + 4, width - 1) - left + 'px',
        height: Math.min(rect.bottom + 4, height - 1) - top + 'px',
      })
    }
    const [x, y] = visible
      ? tourPosition(rect, card.getBoundingClientRect(), width, height)
      : [(width - card.offsetWidth) / 2, (height - card.offsetHeight) / 2]
    card.style.left = x + 'px'
    card.style.top = y + 'px'
  }
  function show(i) {
    if (i < 0) return
    if (i >= steps.length) return tour.close()
    index = i
    const [selector, title, detail] = steps[i]
    // Keep Settings mounted so a tour never commits or discards unsaved edits.
    const inLibrary = selector.startsWith('#dashboard')
    dashboard.classList.toggle('tour-behind', !inLibrary && !dashboard.hidden)
    get('.tour-top span').textContent =
      (inLibrary ? 'Sessions' : 'Chart') + '  ·  ' + (i + 1) + ' of ' + steps.length
    get('h2').textContent = title
    get('p').textContent = detail
    progress.max = steps.length
    progress.value = i + 1
    if (!i && document.activeElement === back) next.focus({ preventScroll: true })
    back.disabled = !i
    next.textContent = i === steps.length - 1 ? 'Finish' : 'Next'
    place()
  }
  back.onclick = () => show(index - 1)
  next.onclick = () => show(index + 1)
  get('.tour-top button').onclick = () => tour.close()
  tour.onkeydown = (event) => {
    event.stopPropagation()
    if (event.key === 'Tab') {
      const close = get('.tour-top button')
      if (event.shiftKey ? event.target === close : event.target === next) {
        event.preventDefault()
        ;(event.shiftKey ? next : close).focus({ preventScroll: true })
      }
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      if (!event.repeat) show(index + (event.key === 'ArrowRight' ? 1 : -1))
    }
  }
  const resize = new ResizeObserver(place)
  tour.onclose = () => {
    resize.disconnect()
    dashboard.classList.remove('tour-behind')
    settings?.classList.remove('tour-behind')
    tour.remove()
    trigger.focus({ preventScroll: true })
  }
  document.body.append(tour)
  settings?.classList.add('tour-behind')
  tour.showModal()
  show(0)
  resize.observe(tour)
  resize.observe(card)
}
