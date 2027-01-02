import { practice } from './practice-feed.js'
// Feed prices are stored as integers in the smallest quoted decimal.
// Trade tick size and order quantity are independent of storage precision.
const instruments = new Map()
function register(symbol, kind, description, venue, volume, precision, size, quote, unit) {
  const scale = 10 ** precision
  instruments.set(
    symbol,
    Object.freeze({
      symbol,
      kind,
      description,
      venue,
      volume,
      precision,
      scale,
      size,
      quote,
      unit,
      tick: kind === 'future' ? 0.25 : 1 / scale,
      label: kind === 'future' ? symbol : symbol.slice(0, 3) + '/' + quote,
    }),
  )
}
register('MNQ', 'future', 'Micro E-mini Nasdaq-100', 'CME', 'Contracts', 2, 2, 'USD', '1 contract')
register('MES', 'future', 'Micro E-mini S&P 500', 'CME', 'Contracts', 2, 5, 'USD', '1 contract')
register(
  'NQ',
  'future',
  'E-mini Nasdaq-100',
  'London Strategic Edge · NASDAQ100',
  'Contracts',
  2,
  20,
  'USD',
  '1 contract',
)
register(
  'ES',
  'future',
  'E-mini S&P 500',
  'London Strategic Edge · SP500',
  'Contracts',
  2,
  50,
  'USD',
  '1 contract',
)
for (const [symbol, description] of Object.entries({
  EURUSD: 'Euro / US Dollar',
  GBPJPY: 'British Pound / Japanese Yen',
  GBPUSD: 'British Pound / US Dollar',
  USDJPY: 'US Dollar / Japanese Yen',
  AUDUSD: 'Australian Dollar / US Dollar',
  NZDUSD: 'New Zealand Dollar / US Dollar',
  EURGBP: 'Euro / British Pound',
})) {
  const quote = symbol.slice(3)
  register(
    symbol,
    'fx',
    description,
    'Local CSV',
    'Volume',
    quote === 'JPY' ? 3 : 5,
    1000,
    quote,
    '1,000 ' + symbol.slice(0, 3),
  )
}
register(
  'BTCUSDT',
  'crypto',
  'Bitcoin / TetherUS',
  'Binance spot · Local CSV',
  'BTC',
  2,
  0.01,
  'USDT',
  '0.01 BTC',
)
export const marketSymbols = Object.freeze([...instruments.keys()])
const lse = Object.freeze({ ...instruments.get('NQ'), venue: 'London Strategic Edge' })
// Preserve the inclusive cutoff of a v1 archive. Never relabel a saved
// minute as a London Strategic Edge observation after installing the update.
const minuteOrigins = new Map()
export function setMinuteProvider(symbol, bars, legacyThrough) {
  if (!['NQ', 'ES'].includes(symbol)) return
  const prior = minuteOrigins.get(symbol)
  if (Number.isSafeInteger(legacyThrough) && legacyThrough > 0 && bars.length) {
    const through = new Date(legacyThrough * 1000).toISOString().slice(0, 16).replace('T', ' ')
    const venue =
      bars.at(-1)[0] <= legacyThrough
        ? 'Yahoo Finance · saved history'
        : 'Yahoo Finance through ' + through + ' ET, then London Strategic Edge'
    minuteOrigins.set(symbol, Object.freeze({ ...instruments.get(symbol), venue }))
  } else minuteOrigins.delete(symbol)
  return () => (prior ? minuteOrigins.set(symbol, prior) : minuteOrigins.delete(symbol))
}
export const minuteProvider = (symbol) =>
  minuteOrigins.get(symbol)?.venue ?? 'London Strategic Edge'
export const lseReplay = '1s replay from ticks'
export const lseCredit = 'Data: London Strategic Edge · ' + lseReplay
export const microLSE = (id) => /^(?:MNQ|MES|pair)-lse-1$/.test(id)
function minuteCredit(symbol) {
  const name = minuteProvider(symbol)
  return name.includes('then London Strategic Edge')
    ? 'Data: London Strategic Edge · ' + name + ' · 1m candles'
    : 'Data: ' + name + ' · 1m candles'
}
export const providerCredit = (id) =>
  practice(id)
    ? 'Practice · Generated prices'
    : microLSE(id)
      ? 'Data: London Strategic Edge · 1s candles'
      : id === 'NQ-1'
        ? lseCredit
        : id === 'NQ-60' || id === 'ES-60'
          ? minuteCredit(id.split('-')[0])
          : ''
const micros = new Map(
  ['MNQ', 'MES'].map((symbol) => [
    symbol,
    Object.freeze({ ...instruments.get(symbol), venue: 'London Strategic Edge' }),
  ]),
)
export const market = (symbol, source) =>
  microLSE(source) && micros.has(symbol)
    ? micros.get(symbol)
    : symbol === 'NQ' && source === 'NQ-1'
      ? lse
      : (minuteOrigins.get(symbol) ?? instruments.get(symbol) ?? instruments.get('MNQ'))
export const isExtra = (symbol) => market(symbol).kind !== 'future'
export const isMini = (symbol) => symbol === 'NQ' || symbol === 'ES'
export const isMiniSource = (id) => isMini(id?.split('-')[0])
// Only the micros have interchangeable minute and second archives.
export const hasSeconds = (symbol, source) =>
  symbol === 'MNQ' || symbol === 'MES' || (symbol === 'NQ' && source === 'NQ-1')
export const pointValue = (symbol) => market(symbol).size
export const sourceZone = (symbol) => (isExtra(symbol) ? 'UTC' : 'ET')
export const snapPrice = (symbol, value) => {
  const inverse = Math.round(1 / market(symbol).tick)
  return Math.round(value * inverse) / inverse
}
const formats = new Map()
export function formatPrice(symbol, value) {
  const precision = market(symbol).precision
  if (!formats.has(precision))
    formats.set(
      precision,
      new Intl.NumberFormat('en-US', {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision,
      }),
    )
  return Number.isFinite(value) ? formats.get(precision).format(value) : '—'
}
export function cashLabel(symbol, value, precision = market(symbol).kind === 'crypto' ? 4 : 2) {
  const { quote } = market(symbol)
  const prefix = { USD: '$', GBP: '£', JPY: '¥', USDT: '' }[quote]
  return (
    (value < 0 ? '−' : '') +
    prefix +
    Math.abs(value).toLocaleString('en-US', {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    }) +
    (quote === 'USDT' ? ' USDT' : '')
  )
}
