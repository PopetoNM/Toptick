import { market } from './markets.js'
import { date } from './engine.js'
import { importPersonalMarket, personalMarketError, personalSymbols } from './personal-store.js'
export { importPersonalMarket, personalMarketError }

const settings = new WeakMap()
export function mountPersonalMarkets(root, catalog, changed) {
  if (!root) return
  const state = settings.get(catalog) || { symbol: personalSymbols[0], note: '', busy: false }
  settings.set(catalog, state)
  root.innerHTML = `<article class="tt-market">
  <div class="tt-market-info">
    <div><strong>Import FX or Bitcoin</strong><span>1m · UTC</span></div>
    <small>Choose licensed CSV files for one symbol. Times without offsets are UTC.</small>
    <small data-format style="overflow-wrap:anywhere"></small>
    <small>Existing minutes are kept. Conflicting rows cancel the import.</small>
  </div>
  <div class="tt-market-buttons">
    <select class="tt-control" aria-label="CSV market">${personalSymbols.map((s) => '<option value="' + s + '">' + market(s).label + '</option>').join('')}</select>
    <input type="file" accept=".csv,.txt,.tsv" multiple hidden aria-label="Local candle files">
    <button class="tt-control tt-bright" type="button">Import CSV…</button>
  </div>
  <p role="status" style="display:none"></p></article>`
  const select = root.querySelector('select')
  const file = root.querySelector('input')
  const button = root.querySelector('button')
  const status = root.querySelector('[role=status]')
  file.style.display = 'none'
  state.paint = () => {
    select.value = state.symbol
    select.disabled = state.busy
    button.disabled = state.busy || !!personalMarketError(state.symbol)
    button.textContent = state.busy ? 'Importing…' : 'Import CSV…'
    root.querySelector('[data-format]').textContent =
      state.symbol === 'BTCUSDT'
        ? 'Raw Binance spot 1m klines or time,open,high,low,close,volume,taker_buy_base_volume,trades'
        : 'time,open,high,low,close,volume · ISO or Unix time, GMT time or separate Date and Time'
    status.textContent = personalMarketError(state.symbol) || state.note
    status.style.display = status.textContent ? '' : 'none'
  }
  state.refresh = () => {
    if (root.isConnected) changed?.(true)
  }
  select.onchange = () => {
    state.symbol = select.value
    state.note = ''
    state.paint()
  }
  button.onclick = () => file.click()
  file.onchange = async () => {
    if (!file.files?.length || state.busy) return
    const files = Array.from(file.files)
    file.value = ''
    const symbol = state.symbol
    state.busy = true
    state.note = 'Checking ' + symbol + '…'
    state.paint()
    let success = false
    try {
      const result = await importPersonalMarket(catalog, symbol, files, (p) => {
        const text = symbol + ' · ' + Math.floor(100 * p) + '%'
        if (text !== state.note) {
          state.note = text
          state.paint()
        }
      })
      state.note =
        symbol +
        ' · ' +
        result.added.toLocaleString('en-US') +
        ' minutes added · ' +
        date(result.first) +
        ' – ' +
        date(result.last) +
        ' UTC. Open a Classic replay.'
      success = true
    } catch (error) {
      state.note = error.message || 'Import failed. Check the files and available storage.'
    } finally {
      state.busy = false
      state.paint()
      if (success) state.refresh()
    }
  }
  state.paint()
}
