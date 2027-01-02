import { test } from 'node:test'
import assert from 'node:assert/strict'
import { account } from '../src/engine.js'
import { markFaded } from '../src/journal-position.js'
import { fadedEstimate, fadedStats, fadedSummary } from '../src/faded-performance.js'
import { showFadedOutcome } from '../src/faded-outcome.js'

const plan = { symbol: 'MNQ', entry: 100, dir: 1, stop: 95, target: 110 }
const item = { account: account({ fee: 0.6 }) }
const price = (state, p = plan, openExit) => fadedEstimate(p, { state, openExit }, item)

test('marking freezes whole risk units and fees with min and account max, independent of edits', () => {
  const s = { account: account({ max: 8, fee: 0.8 }), tf: { MNQ: 300 }, base: 60 }
  const before = structuredClone(s.account)
  for (const [planRisk, qty] of [
    [1, 8],
    [0.23, 5],
    [0.01, 1],
  ]) {
    const d = {
      type: 'long',
      symbol: 'MNQ',
      planRisk,
      planLot: 2,
      a: { t: 60, v: 100 },
      b: { t: 300, v: 95 },
    }
    const saved = markFaded(s, d, 60, s)
    d.planRisk = 4
    assert.deepEqual(saved.estimate, { qty, fee: 0.8 })
  }
  assert.deepEqual(s.account, before)
  s.account.r.fee = 10
  const p = JSON.parse(JSON.stringify(s.fadedSetups[1]))
  assert.equal(price('tp', p).net, 92)
  assert.equal(price('sl', p).net, -58)
})

test('win rate, opportunity cost and avoided losses use only resolved net results', () => {
  const short = { ...plan, dir: -1, stop: 105, target: 90, estimate: { qty: 2, fee: 0.5 } }
  const skipped = ['active', 'untouched', 'neither', 'unclear', 'waiting', 'gap', 'missing'].map(
    (s) => price(s),
  )
  const rows = [price('tp'), price('sl', short), ...skipped]
  assert.deepEqual(fadedStats(rows), {
    wins: 1,
    losses: 1,
    flat: 0,
    rate: 50,
    excluded: 7,
    legacy: 1,
    totals: [{ symbol: 'MNQ', gains: 18.8, avoided: 22, net: -3.2 }],
  })
  assert.equal(price('sl', short, 108).net, -34)
  assert.equal(price('tp', short, 87).net, 50)
  assert.equal(price('sl', plan, 93).net, -15.2)
  assert.equal(fadedStats(skipped).rate, null)
  assert.doesNotMatch(fadedSummary(skipped, false), /0%|\$|NaN|undefined/)
  assert.match(fadedSummary(rows, false), /50.0%.*\$18.80.*\$22.00.*−\$3.20.*7 excluded.*1 older/s)
  assert.doesNotMatch(fadedSummary(rows, true), /\$|18\.80|22\.00|3\.20|class="loss"/)
})

test('flat and fee-negative targets are not net wins', () => {
  const flat = price('tp', { ...plan, target: 100.5, estimate: { qty: 1, fee: 0.5 } })
  const loss = price('tp', { ...plan, target: 100.25 })
  const stats = fadedStats([flat, loss])
  assert.deepEqual([stats.rate, stats.flat, stats.losses, stats.totals[0].net], [0, 1, 1, -0.7])
  assert.equal(fadedStats([price('tp')]).rate, 100)
  assert.equal(price('tp', { ...plan, estimate: { qty: 0, fee: 0 } }), null)
})

test('currency precision and quote groups follow the simulator without converting FX or BTC', () => {
  const rows = [
    price('tp', { ...plan, symbol: 'NQ' }),
    price('sl', { ...plan, symbol: 'MES' }),
    price('sl', { ...plan, symbol: 'GBPJPY', stop: 99.98, estimate: { qty: 4, fee: 0 } }),
    price('tp', { ...plan, symbol: 'BTCUSDT', target: 100.01, estimate: { qty: 1, fee: 0 } }),
  ]
  assert.deepEqual(
    fadedStats(rows).totals.map((t) => t.net),
    [172.6, -80, 0.0001],
  )
  assert.match(fadedSummary(rows, false), /\$172.60.*¥80.00.*0.0001 USDT/s)
})

test('Hide P&L suppresses amounts in card, tooltip, accessible name and review', async () => {
  const detail = {},
    amount = {}
  const card = {
    getAttribute: () => 'Plan',
    setAttribute: (k, v) => {
      card.label = v
    },
  }
  const node = {
    isConnected: true,
    dataset: {},
    parentElement: { querySelector: (q) => (q === '[data-outcome-detail]' ? detail : amount) },
    closest: () => card,
  }
  const read = async () => [60, 10000, 10000, 10000, 10000, 1, 120, 11200, 11200, 11200, 11200, 1]
  const p = { ...plan, start: 60, candles: [{ close: 100 }] }
  for (const hidePL of [true, false]) {
    const estimate = await showFadedOutcome(node, p, { ...item, base: 60, at: 120, hidePL }, read)
    assert.equal(estimate.net, 22.8)
    for (const text of [detail.textContent, amount.textContent || '', node.title, card.label])
      assert.equal(text.includes('$22.80'), !hidePL)
  }
})
