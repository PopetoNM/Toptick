import averages from './averages.js'
import bars from './bars.js'
import candles from './candles.js'
import channels from './channels.js'
import classics from './classics.js'
import cycles from './cycles.js'
import formations from './formations.js'
import liquidity from './liquidity.js'
import momentum from './momentum.js'
import paired from './paired.js'
import participation from './participation.js'
import profile from './profile.js'
import regimes from './regimes.js'
import regression from './regression.js'
import risk from './risk.js'
import sessions from './sessions.js'
import statistics from './statistics.js'
import trend from './trend.js'
import volatility from './volatility.js'
import ictSessions from './ict-sessions.js'
import { barSetups, liquiditySetups } from './price-setups.js'
import {
  averageOverlays,
  channelOverlays,
  trendOverlays,
  volumeOverlays,
} from './price-overlays.js'
import { chop, mansfield, momentumTools, volumeStochastic } from './market-oscillators.js'

// Stable IDs are persisted in sessions and favorites. A renamed or re-ordered
// study must keep its original family key and ID.
const families = {
  averages: ['Moving averages', [...averages, ...averageOverlays]],
  classics: ['Technical classics', classics],
  trend: ['Trend & stops', [...trend, ...trendOverlays, chop]],
  momentum: ['Momentum', [...momentum, ...momentumTools]],
  channels: ['Bands & channels', [...channels, ...channelOverlays]],
  liquidity: ['Liquidity & structure', [...liquidity, ...liquiditySetups]],
  sessions: ['Sessions & pivots', [...sessions, ...ictSessions]],
  candles: ['Candlestick patterns', candles],
  bars: ['Price action', [...bars, ...barSetups]],
  formations: ['Chart patterns', formations],
  participation: ['Volume & money flow', [...participation, ...volumeOverlays, volumeStochastic]],
  paired: ['MNQ / MES comparison', [...paired, mansfield]],
  profile: ['Market profile & costs', profile],
  volatility: ['Volatility', volatility],
  cycles: ['Cycles & filters', cycles],
  regression: ['Regression', regression],
  regimes: ['Market regimes', regimes],
  statistics: ['Statistics', statistics],
  risk: ['Risk & returns', risk],
}
export const groups = Object.entries(families).map(([id, [label, studies]]) => ({
  id,
  label,
  count: studies.length,
}))
export const lineKeys = ['color', 'trigger', 'band', 'up', 'down']
const colors = ['accent', 'amber', '#9874e5', 'gain', 'loss']
export const catalog = Object.create(null)
for (const [family, [label, studies]] of Object.entries(families)) {
  for (const study of studies) {
    const { id, name, help, period, lines, histogram, overlay, levels } = study
    const type = 'lib-' + family + '-' + id
    const settings = period ? { period } : {}
    if (histogram) Object.assign(settings, { up: 'gain', down: 'loss' })
    else for (let i = 0; i < (lines?.length ?? 1); i++) settings[lineKeys[i]] = colors[i]
    catalog[type] = { study, name, help, settings, family, label, pane: !overlay, levels }
  }
}

// A small, alphabetical shortcut to studies found in multiple indicator
// references (TA-Lib, Tulip, Stock Indicators and StockCharts). These are
// existing catalog entries. The shortcut is independent of third-party ranks.
export const commonStudies = new Set([
  'ema',
  'sma',
  'supertrend',
  'bb',
  'stochrsi',
  'rsi',
  'macd',
  'atr',
  'vwap',
  'vwma',
  'rvol',
  'obv',
  'mfi',
  'cmf',
  'adl',
  'pvo',
  'efi',
  'pvi',
  'nvi',
])
for (const [family, names] of Object.entries({
  averages: 'rma kama t3 alma',
  bars: 'bop qstick heikin-ashi',
  candles: 'doji marubozu',
  classics: 'apo aroon-osc dx fractal dm intercept',
  cycles: 'fisher mama ht-trendline',
  formations: 'zigzag',
  momentum: 'ppo tsi trix ultimate kst coppock elder-ray dpo pmo connors-rsi stc kdj',
  paired: 'correlation beta relative',
  participation: 'chaikin-oscillator klinger ease',
  regression: 'linear tsf slope r-squared',
  risk: 'ulcer',
  trend: 'dmi adx adxr vortex aroon psar ichimoku alligator gator chandelier atr-stop',
  volatility: 'true-range normalized-atr chaikin mass historical',
}))
  for (const id of names.split(' ')) commonStudies.add('lib-' + family + '-' + id)
