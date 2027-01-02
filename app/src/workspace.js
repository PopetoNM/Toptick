import { assignFrame } from './chart-time.js'
import { sessionPreset, liveOptions } from './live-flow.js'
import { hasSeconds } from './markets.js'

// Chart-specific settings never own the account, replay cursor, or drawing objects.
const perChart = new Set([
  'tf',
  'chartStudies',
  'indicators',
  'research',
  'orderFlow',
  'tape',
  'pine',
  'ema',
  'volume',
  'hideStudies',
  'candleStyle',
  'btcFlow',
])
export const layoutSizes = { side: 2, stack: 2, grid: 4, auction: 2 }
export const paneCount = (s) => layoutSizes[s?.workspace] || 1
export const multi = (s) => paneCount(s) > 1
export function chooseWorkspace(s, layout) {
  const auction = layout === 'auction'
  if (multi(s) && s.viewLink) toggleViewLink(s)
  s.viewLink = false
  delete s.viewFrames
  if (auction && s.active !== 'MNQ') throw new Error('Choose an MNQ chart first.')
  s.workspace = Object.hasOwn(layoutSizes, layout) ? layout : ''
  s.both = layout === 'pair' && s.source.startsWith('pair-')
  s.paneFocus = 0
  if (!s.workspace && s.source.startsWith('pair-') && s.linkFrames !== false)
    assignFrame(s, s.tf[s.active])
  if (!multi(s)) return
  const key = auction ? 'auction' : s.active
  const slots = ((s.workspaces ??= {})[key] ??= [])
  const symbol = s.active
  for (let i = auction ? 0 : 1; i < paneCount(s); i++) {
    if (slots[i]) continue
    const frame = auction ? [900, 60][i] : [0, s.tf[symbol] === 60 ? 900 : 60, 300, 3600][i]
    const pane = (slots[i] = {
      tf: { [symbol]: frame },
      chartStudies: {},
      indicators: {},
      pine: {},
      orderFlow: {},
      research: false,
      volume: false,
    })
    if (auction) {
      pane.orderFlow.MNQ = liveOptions(
        'MNQ',
        i
          ? { ...sessionPreset('MNQ', 'rth'), scope: 'eth', tpo: false, mode: 'delta', width: 21 }
          : { ...sessionPreset('MNQ', 'composite'), mergeDays: 3, width: 24 },
      )
      pane.tape = { study: i ? 'cvd' : 'off' }
    }
  }
}

export function viewState(s, index) {
  if (!multi(s) || (!index && s.workspace !== 'auction')) return s
  const pane = s.workspaces?.[s.workspace === 'auction' ? 'auction' : s.active]?.[index]
  if (!pane) return s
  return new Proxy(s, {
    get(target, key) {
      return perChart.has(key) ? pane[key] : target[key]
    },
    set(target, key, value) {
      ;(perChart.has(key) ? pane : target)[key] = value
      return true
    },
    deleteProperty(target, key) {
      return delete (perChart.has(key) ? pane : target)[key]
    },
  })
}

export function setViewFrame(s, frame) {
  if (!multi(s)) return assignFrame(s, frame)
  if (!hasSeconds(s.active, s.source)) frame = Math.max(60, frame)
  for (let i = 0; i < paneCount(s); i++) {
    if (s.viewLink || i === (s.paneFocus ?? 0)) viewState(s, i).tf[s.active] = frame
  }
}
export function toggleViewLink(s) {
  if (!s.viewLink) {
    s.viewFrames = Array.from({ length: paneCount(s) }, (_, i) => viewState(s, i).tf[s.active])
    s.viewLink = true
    setViewFrame(s, s.viewFrames[s.paneFocus || 0])
  } else {
    s.viewLink = false
    s.viewFrames?.forEach((frame, i) => {
      if (i < paneCount(s)) viewState(s, i).tf[s.active] = Math.max(s.base, frame)
    })
    delete s.viewFrames
  }
}
export function chartSpecs(s) {
  if (multi(s))
    return Array.from({ length: paneCount(s) }, (_, i) => ({
      key: i ? 'view' + i : s.active,
      symbol: s.active,
      index: i,
      state: viewState(s, i),
    }))
  return (s.both && s.source.startsWith('pair-') ? ['MNQ', 'MES'] : [s.active]).map((symbol) => ({
    key: symbol,
    symbol,
    index: 0,
    state: s,
  }))
}
export function workspaceOptions(s, name) {
  const options = [['single', 'Single chart', 'One active instrument']]
  if (s.source.startsWith('pair-')) options.push(['pair', 'MNQ + MES', 'Linked markets'])
  options.push(
    ['side', 'Side by side', name + ' × 2'],
    ['stack', 'Stacked', name + ' × 2'],
    ['grid', 'Four charts', name + ' × 4'],
  )
  if (s.active === 'MNQ')
    options.push(['auction', 'NQ auction · MNQ', '15m composite  /  1m delta + CVD'])
  return options
}
