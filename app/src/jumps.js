import { clock, day, lower } from './engine.js'
import { isExtra } from './markets.js'
import { displayTime } from './chart-time.js'

const DAY = 86400
export const shortcuts = { n: 'ny', i: 'asia', l: 'london', y: 'open', z: 'next' }
export function sessionsFor(s) {
  const extra = isExtra(s.active)
  return [
    ['ny', 'New York', 570, 'N'],
    ['asia', 'Asia', 1200, 'I'],
    ['london', 'London', 180, 'L'],
    ['open', extra ? 'UTC open' : 'Market open', extra ? 0 : 1080, 'Y'],
    ['next', 'Next session', null, 'Z'],
    ...(s.customJumps || []).map(({ name, minute }, i) => ['custom' + i, name, minute, '']),
  ].map(([id, name, minute, key]) => ({
    id,
    name,
    minute,
    key,
    zone: extra && (id === 'open' || id.startsWith('custom')) ? 'UTC' : 'ET',
  }))
}

// Convert New York wall time to a UTC feed without hard-coding DST.
function convert(time, symbol, zone) {
  if (!isExtra(symbol) || zone === 'UTC') return time
  let value = time + 5 * 3600
  for (let n = 0; n < 2; n++) value += time - displayTime(value, 'ET', 1, symbol)
  return value
}
export function jumpCandidate(s, days, now, target) {
  const symbol = s.active
  const extra = isExtra(symbol)
  const date = Math.floor(now / DAY)
  if (target.id === 'next') {
    for (const [d, [first, last]] of days) {
      if (d < date) continue
      if (extra) {
        if (d > date) return first
        continue
      }
      const open = d * DAY + 64800
      if (open > now && last >= open) return Math.max(first, open)
      if (first > now && day(first, symbol) > day(now, symbol)) return first
    }
    return null
  }
  const lastDay = [...days.keys()].at(-1)
  for (let d = date - 1; d <= lastDay; d++) {
    const t = convert(d * DAY + target.minute * 60, symbol, target.zone)
    if (t <= now) continue
    const range = days.get(Math.floor(t / DAY))
    if (!range || t > range[1] || t < range[0] - 1200) continue
    return t
  }
  return null
}
export async function resolveJump(s, days, after, target, load) {
  let start = after
  while (true) {
    const t = jumpCandidate(s, days, start, target)
    if (t == null) throw Error('No later ' + target.name + ' in this archive.')
    const tape = await load(s.source, t)
    const i = lower(tape.times, t)
    const found = tape.times[i]
    if (found != null && (target.id === 'next' || found - t < 1200)) return { tape, i }
    start = t
  }
}
export function jumpMenu(s, esc) {
  return (
    '<div class="go-menu">' +
    sessionsFor(s)
      .map(
        ({ id, name, key, minute, zone }) =>
          '<button data-do="goto-' +
          id +
          '"><span>' +
          esc(name) +
          '</span><small>' +
          (minute == null ? '' : clock(minute * 60).slice(0, 5) + ' ' + zone) +
          '</small><kbd>' +
          key +
          '</kbd></button>',
      )
      .join('') +
    '<hr><button data-do="customJumps">Custom sessions…</button></div>'
  )
}
export function editJumps(s, { dialog, modal, save, esc }) {
  dialog(
    'Custom sessions',
    '<form id="jump-settings"><p class="sub">Use ' +
      (isExtra(s.active) ? 'UTC' : 'New York time') +
      '. Select a time to jump to the next available occurrence.</p><div id="jump-rows"></div><button type="button" class="muted" id="jump-add">Add session</button><button class="blue wide" type="submit">Save sessions</button></form>',
  )
  const panel = modal.querySelector('#jump-rows'),
    add = modal.querySelector('#jump-add')
  function row({ name = '', minute = 570 } = {}) {
    const el = document.createElement('div')
    el.className = 'jump-row'
    el.innerHTML =
      '<input aria-label="Name" placeholder="Session name" maxlength="24" required pattern=".*\\S.*" value="' +
      esc(name) +
      '"><input aria-label="Time" type="time" required value="' +
      clock(minute * 60).slice(0, 5) +
      '"><button type="button" aria-label="Remove session">×</button>'
    el.lastChild.onclick = () => {
      el.remove()
      add.disabled = false
    }
    panel.append(el)
    add.disabled = panel.children.length >= 8
  }
  for (const item of s.customJumps || []) row(item)
  add.onclick = () => row()
  modal.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    s.customJumps = Array.from(panel.children, (el) => ({
      name: el.children[0].value.trim(),
      minute: el.children[1].valueAsNumber / 60000,
    }))
    modal.close()
    save()
  }
}
