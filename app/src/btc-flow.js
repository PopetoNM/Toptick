import { bucket, clock, date, lower } from './engine.js'
import { formatVolume } from './flow-chart.js'
import { flowChoices } from './tape-engine.js'
import { revealStudy, studyPicker } from './tape-flow.js'

const btc = 'BTCUSDT'
const day = 86400
const sats = 100000000
const width = 24
const label = 'BTCUSDT · Binance spot taker volume · UTC day'
const zero = { buy: 0, sell: 0, trades: 0 }

// One Binance kline per observed minute. Validate the day index up front, but
// join quantities to the replay feed only through the revealed minute.
function decode(bytes, start) {
  if (
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length % width ||
    bytes.length > 1440 * width
  )
    throw Error('Invalid BTC flow file.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const rows = []
  for (let p = 0; p < bytes.length; p += width) {
    const time = view.getInt32(p, true)
    if (time < start || time >= start + day || time % 60)
      throw Error('BTC flow timestamps do not match this UTC day.')
    if (rows.length && time <= rows.at(-1).time)
      throw Error('Duplicate or unordered BTC flow minutes.')
    rows.push({
      time,
      buy: Number(view.getBigUint64(p + 4, true)),
      sell: Number(view.getBigUint64(p + 12, true)),
      trades: view.getUint32(p + 20, true),
    })
  }
  return rows
}

function quantities({ buy, sell, trades }) {
  return {
    buy: buy / sats,
    sell: sell / sats,
    neutral: 0,
    volume: (buy + sell) / sats,
    delta: (buy - sell) / sats,
    trades,
  }
}

// Keep integer running totals. A panel and a chart may request different
// intervals. Copy the developing bar so old chart snapshots never advance.
function aggregate(page, count, frame) {
  let state = page.frames.get(frame)
  if (!state || count < state.count) {
    state = { count: 0, bars: [], totals: { ...zero } }
    page.frames.set(frame, state)
  }
  if (state.count === count) return state.snapshot
  const { bars, totals } = state
  for (; state.count < count; state.count++) {
    const row = page.rows[state.count]
    const time = bucket(row.time, frame, btc)
    if (time !== state.current?.time) {
      state.current = { time, ...zero }
      bars.push(null)
    }
    const current = state.current
    current.buy += row.buy
    current.sell += row.sell
    current.trades += row.trades
    totals.buy += row.buy
    totals.sell += row.sell
    totals.trades += row.trades
    bars[bars.length - 1] = {
      time,
      ...quantities(current),
      cvd: (totals.buy - totals.sell) / sats,
    }
  }
  state.snapshot = { bars: bars.slice(), totals: quantities(totals) }
  return state.snapshot
}

export function createBTCFlow({ read, refresh } = {}) {
  const pages = new Map()
  let revision
  const listeners = new Set()
  function notify() {
    for (const fn of listeners) fn()
    refresh?.()
  }
  async function load(page, prices) {
    try {
      const bytes = await read(page.start / day, prices)
      page.rows = decode(bytes, page.start)
      page.status = ''
    } catch (error) {
      page.status = error?.message || 'Could not load Binance flow.'
      page.retry = true
    }
    if (pages.get(page.start) === page) notify()
  }
  function series({ s, symbol, now, feed, bar: frame = 60 }) {
    const result = { symbol: btc, estimated: false, label, status: '', bars: [], frame }
    const unavailable = (status) => ({ ...result, status })
    if (symbol !== btc) return unavailable('Select BTCUSDT to view Binance flow.')
    if (
      (s.base ?? 60) !== 60 ||
      !Number.isInteger(frame) ||
      frame % 60 ||
      frame < 60 ||
      frame > day
    )
      return unavailable('Choose a chart interval from 1m to 1D for UTC day flow.')
    const t = now()
    if (!Number.isFinite(t)) return unavailable('Waiting for the replay clock.')
    const start = Math.floor(t / day) * day
    const end = Math.floor(t / 60) * 60 + 60
    const prices = feed?.(btc)
    if (!prices?.length || prices.length % 6) return unavailable('Waiting for BTC minute prices.')
    const snapshot = read?.revision?.(prices)
    if (snapshot !== revision) {
      revision = snapshot
      pages.clear()
    }
    let page = pages.get(start)
    if (!page) {
      page = { start, status: 'Loading Binance flow…', frames: new Map() }
      pages.set(start, page)
      if (pages.size > 2) pages.delete(pages.keys().next().value)
      load(page, prices)
    }
    if (page.status) return { ...unavailable(page.status), retry: page.retry }
    const { rows } = page
    const from = lower(prices, start, 6)
    const count = lower(prices, end, 6) - from
    const mismatch = 'BTC flow minutes do not match the price history.'
    if (count > rows.length || rows[count]?.time < end) return unavailable(mismatch)
    let volume = 0
    for (let i = 0; i < count; i++) {
      const { time, buy, sell, trades } = rows[i]
      const p = (from + i) * 6
      if (time !== prices[p] || time >= end) return unavailable(mismatch)
      volume += buy + sell
      if (!Number.isSafeInteger(volume) || (buy + sell) / sats !== prices[p + 5])
        return unavailable('BTC taker volume does not match the price history.')
      if ((trades === 0) !== (buy + sell === 0))
        return unavailable('BTC trade count disagrees with traded volume.')
    }
    if (!count) return unavailable('No Binance minutes revealed today.')
    return { ...result, start, end, observations: count, ...aggregate(page, count, frame) }
  }
  return {
    series,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    retry() {
      for (const [key, page] of pages) if (page.retry) pages.delete(key)
      notify()
    },
  }
}

const format = (n) => formatVolume(btc, n)
const signed = (n) => (n > 0 ? '+' : '') + format(n)
const metrics = { buy: 'Taker buy', sell: 'Taker sell', volume: 'Volume', trades: 'Trades' }

export function mountBTC(root, { s, symbol, now, feed, changed, tape }) {
  if (symbol !== btc) return () => {}
  const choices = flowChoices(s, symbol)
  const validStudy = (key) => key === 'off' || Object.hasOwn(choices, key)
  root.innerHTML = `<div class="btc-flow">
    ${studyPicker(choices)}
    <div class="btc-caption"><strong>Binance spot · 1m</strong><span data-btc="date"></span></div>
    <div class="btc-status" role="status" hidden></div>
    <button type="button" hidden>Retry</button>
    <div class="btc-values" hidden>
      <div class="btc-deltas">
        <div>1m delta · BTC<b data-btc="delta"></b></div>
        <div>Day CVD · BTC<b data-btc="cvd"></b></div>
      </div>
      <table aria-label="Binance spot taker volume in BTC and trade counts">
        <thead><tr><th>BTC</th><th data-btc="time"></th><th>UTC day</th></tr></thead>
        <tbody>${Object.entries(metrics)
          .map(
            ([key, title]) =>
              `<tr><th scope="row">${title}</th><td data-btc="${key}"></td><td data-btc="day-${key}"></td></tr>`,
          )
          .join('')}</tbody>
      </table>
      <div class="btc-coverage" data-btc="coverage"></div>
    </div>
    <div class="btc-note">Binance reports total BTC, taker buys and trade count per minute.
    Sells equal total minus buys. Delta is buy minus sell. CVD and cumulative volume reset at 00:00 UTC.</div>
  </div>`
  const q = (selector) => root.querySelector(selector)
  const study = q('select')
  const status = q('.btc-status')
  const retry = q('button')
  const values = q('.btc-values')
  const fields = Object.fromEntries(
    [...root.querySelectorAll('[data-btc]')].map((el) => [el.dataset.btc, el]),
  )
  function set(key, text, sign) {
    const node = fields[key]
    if (node.textContent !== text) node.textContent = text
    if (sign != null) node.className = sign > 0 ? 'positive' : sign < 0 ? 'negative' : ''
  }
  study.onchange = () => {
    if (!validStudy(study.value)) return
    s.tape = { ...s.tape, study: study.value }
    revealStudy(s, symbol)
    changed?.()
  }
  retry.onclick = () => tape.retry()
  let destroyed = false,
    previous
  function update() {
    if (destroyed) return
    const selected = validStudy(s.tape?.study) ? s.tape.study : 'off'
    if (study.value !== selected) study.value = selected
    const p = tape.series({ s, symbol, now, feed, bar: 60 })
    if (previous?.bars === p.bars && previous.end === p.end) return
    previous = p
    status.hidden = !p.status
    if (status.textContent !== p.status) status.textContent = p.status
    retry.hidden = !p.retry
    const minute = p.bars.at(-1)
    values.hidden = !minute
    if (!minute) {
      for (const key of Object.keys(fields)) set(key, '')
      return
    }
    set('date', date(minute.time))
    set('time', clock(minute.time).slice(0, 5) + ' UTC')
    set('delta', signed(minute.delta), minute.delta)
    set('cvd', signed(minute.cvd), minute.cvd)
    for (const key of Object.keys(metrics)) {
      set(key, format(minute[key]))
      set('day-' + key, format(p.totals[key]))
    }
    const expected = (p.end - p.start) / 60
    set(
      'coverage',
      format(p.observations) +
        ' of ' +
        format(expected) +
        ' minutes recorded today.' +
        (p.observations < expected ? ' Gaps are omitted.' : ''),
    )
  }
  const unsubscribe = tape.subscribe(update)
  update.destroy = () => {
    destroyed = true
    unsubscribe()
    retry.onclick = study.onchange = null
  }
  update()
  return update
}
