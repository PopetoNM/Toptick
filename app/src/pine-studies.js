import { createPinePlots } from './pine-plots.js'
import { studyQueue, previewPine } from './pine-client.js'
import { lower } from './engine.js'
import { visiblePine } from './study-options.js'
import { market } from './markets.js'

export function createPineStudies(chart, legend, symbol, s, edit) {
  const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: market(symbol).precision })
    .format
  const active = new Map()
  let frame,
    clock,
    rows = [],
    hover

  function readout(study) {
    const { button, result, times } = study
    if (!result) return
    const index = hover == null ? times.length - 1 : lower(times, hover)
    const plots = result.plots.filter(
      (p) => !['plotshape', 'plotchar', 'fill', 'hline'].includes(p.style),
    )
    const value = (p) => (index < times.length ? p.values[index - Math.trunc(p.offset || 0)] : null)
    const values = plots.slice(0, legend.classList.contains('compact') ? 1 : 3).map(value)
    button.lastElementChild.textContent = values
      .map((v) => (v == null ? '—' : format(v)))
      .join('  ')
    button.title = [
      result.title,
      ...plots.map((p) => p.title + '  ' + (value(p) == null ? '—' : format(value(p)))),
      'Click to edit',
    ].join('\n')
  }
  function mount(spec, key, style) {
    const button = document.createElement('button')
    button.type = 'button'
    button.innerHTML = '<i></i><span></span><b>…</b>'
    button.querySelector('span').textContent = spec.name
    button.onclick = () => edit(symbol, spec.id)
    const renderer = createPinePlots(chart, symbol)
    const study = { button, key, renderer }
    study.queue = studyQueue(
      spec,
      symbol,
      (result, snapshot) => {
        study.original = result
        if (style?.color || style?.width) {
          const plots = result.plots.slice()
          plots[0] = {
            ...plots[0],
            ...(style.color ? { color: style.color, colors: undefined } : {}),
            ...(style.width ? { linewidth: style.width } : {}),
          }
          result = { ...result, plots }
        }
        renderer.update(result, snapshot)
        study.times = snapshot.map((b) => b.time)
        study.result = result
        button.dataset.time = study.times.at(-1)
        button.dataset.frame = frame
        button.style.setProperty('--pine-ink', result.plots[0].color)
        readout(study)
      },
      (error) => {
        renderer.destroy()
        study.result = null
        button.dataset.failed = 'true'
        button.lastElementChild.textContent = 'Error · Edit'
        button.title = String(error?.message || error)
      },
    )
    active.set(spec.id, study)
    return study
  }
  function remove(id) {
    const study = active.get(id)
    study.queue.stop()
    study.renderer.destroy()
    study.button.remove()
    active.delete(id)
  }
  function clear() {
    for (const id of active.keys()) remove(id)
  }
  return {
    get: (id) => active.get(id),
    update(list, tf, now) {
      if (frame !== tf || now < clock || rows[0] !== list[0] || !list.length) clear()
      rows = list
      frame = tf
      clock = now
      const specs = rows.length ? visiblePine(s, symbol, tf) : []
      for (const id of active.keys()) if (!specs.some((x) => x.id === id)) remove(id)
      for (const spec of specs) {
        const style = s.chartStudies?.[symbol]?.pine?.[spec.id]
        const key = JSON.stringify([spec.source, spec.inputs, spec.name, style])
        if (active.has(spec.id) && active.get(spec.id).key !== key) remove(spec.id)
        const study = active.get(spec.id) || mount(spec, key, style)
        if (study.last === rows.at(-1) && study.now === now) continue
        study.last = rows.at(-1)
        study.now = now
        study.queue.update(rows, tf, now)
      }
    },
    hover(t) {
      if (hover === t) return
      hover = t
      for (const study of active.values()) readout(study)
    },
    run(source, inputs) {
      return previewPine(source, inputs, { symbol, tf: frame, now: clock, rows })
    },
    destroy() {
      clear()
    },
  }
}
