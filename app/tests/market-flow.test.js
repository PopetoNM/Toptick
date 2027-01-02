import test from 'node:test'
import assert from 'node:assert/strict'
import { marketSymbols, isExtra, market, formatPrice } from '../src/markets.js'
import { buildProfile, flowSettings, profileRange } from '../src/orderflow.js'
import { createLiveProfile, liveOptions, liveRange } from '../src/live-flow.js'
import { formatVolume, liveMarkup } from '../src/flow-chart.js'
import { mountFlow } from '../src/flow-panel.js'
import { profileControls, profileMarkup } from '../src/profile-ui.js'

const options = { layout: 'ticks', rows: 2, block: 1, balance: 2, area: 70 }
const near = (a, b, tolerance = 1e-10) => assert.ok(Math.abs(a - b) < tolerance, a + ' ≠ ' + b)
function fixture(symbol) {
  const { scale, kind, quote } = market(symbol)
  const base = kind === 'crypto' ? 6712345 : quote === 'JPY' ? 151123 : 105107
  const price = (i) => (base + i) / scale
  const raw = (i) => price(i) * 100
  const data = Float64Array.from(
    [
      [0, raw(0), raw(2), raw(0), raw(2), 0.03],
      [60, raw(4), raw(4), raw(1), raw(1), 0.08],
      [180, raw(2), raw(5), raw(-1), raw(1), 0.00000001],
      [240, raw(2), raw(99), raw(0), raw(99), 9999],
    ].flat(),
  )
  return { sources: [{ step: 60, data }], price }
}

for (const symbol of marketSymbols.filter(isExtra)) {
  test(symbol + ' fixed and live VP/TPO agree on fractional volume, append and rewind', () => {
    const { sources, price } = fixture(symbol)
    const calc = createLiveProfile(symbol)
    assert.equal(calc(sources, { start: 0, end: 59 }, options), null)
    for (const end of [60, 120, 239, 240, 60, 120]) {
      const range = { start: 0, end }
      const p = calc(sources, range, options)
      const vp = buildProfile(sources, range, 'profile', options, 3600, symbol)
      const tpo = buildProfile(sources, range, 'tpo', options, 3600, symbol)
      assert.equal(p.delta, null)
      assert.equal(p.resolution, '1m')
      assert.equal(p.volume, vp.volume)
      near(p.vp.total, vp.volume)
      assert.deepEqual(p.ib, tpo.ib)
      assert.deepEqual([p.vp.val, p.vp.price, p.vp.vah], [vp.val, vp.poc, vp.vah])
      assert.deepEqual([p.tpo.val, p.tpo.price, p.tpo.vah], [tpo.val, tpo.poc, tpo.vah])
      assert.deepEqual(
        p.rows.map((r) => [r.low, r.high, r.volume, r.up, r.letters]),
        vp.rows.map((r, i) => [r.low, r.high, r.count, r.up, tpo.rows[i].letters]),
      )
      if (end === 120 || end === 239) {
        assert.equal(p.vp.price, price(3))
        assert.deepEqual(p.ib, [price(0), price(4)])
        assert.equal(p.close, price(1))
        assert.deepEqual(
          p.rows.map((r) => r.letters),
          ['AB', 'AB', 'B'],
        )
        assert.deepEqual(
          p.rows.map((r) => r.high),
          [price(1), price(3), price(4)],
        )
        near(p.volume, 0.11)
        near(p.up, 0.03)
        near(p.rows[1].volume, 0.05)
        near(p.vwap, ((price(2) * 2 + price(0)) * 0.03 + (price(4) + price(1) * 2) * 0.08) / 0.33)
      } else if (end === 240) {
        near(p.volume, 0.11000001)
        assert.deepEqual([p.lo, p.hi], [price(-1), price(5)])
        assert.deepEqual(p.ib, [price(0), price(4)])
        assert.equal(p.latestBlock, 3)
      }
    }
  })
}

test('FX and crypto sessions and daily/4h ranges use UTC even with a futures template', () => {
  for (const symbol of ['EURUSD', 'BTCUSDT']) {
    const d = { symbol, type: 'sessionvp', a: { t: 64800 }, flow: { session: 'rth' } }
    assert.deepEqual(profileRange(d, 60, 86400, 60), { start: 0, end: 86400 })
    assert.deepEqual(liveRange('eth', 64800, 60, 60, null, symbol), { start: 0, end: 64860 })
    assert.deepEqual(liveRange('utc', 86400, 60, 60, null, symbol), { start: 86400, end: 86460 })
    assert.deepEqual(liveRange('candle', 64800, 60, 14400, null, symbol), {
      start: 57600,
      end: 64860,
    })
    const view = { start: 0, last: 0 }
    assert.deepEqual(liveRange('visible', 86400, 60, 86400, view, symbol), { start: 0, end: 86400 })
    const drawn = { symbol, type: 'profile', a: { t: 0 }, b: { t: 0 }, profileFrame: 86400 }
    assert.deepEqual(profileRange(drawn, 60, 86400, 60), { start: 0, end: 86400 })
  }
})

test('copied settings and controls keep futures-only features on futures', () => {
  const controls = {
    select: (key, title, values) => [key, title, ...values.flat()].join(' '),
    field: () => '',
    color: () => '',
    check: () => '',
  }
  const futures = { mode: 'delta', scope: 'rth', session: 'rth', sampling: 'futures' }
  for (const symbol of ['EURUSD', 'BTCUSDT']) {
    const o = liveOptions(symbol, futures)
    assert.equal(o.scope, 'utc')
    assert.equal(o.mode, 'total')
    assert.equal(liveOptions('MES', o).scope, 'eth')
    const s = flowSettings({ symbol, type: 'sessionvp', flow: futures })
    assert.deepEqual([s.session, s.sampling, s.mode], ['utc', 'detail', 'total'])
    const { inputs } = profileControls('sessionvp', controls, symbol)
    assert.doesNotMatch(inputs, /delta|cash|futures|alltra/i)
    assert.match(inputs, /UTC/)
    assert.ok(inputs.includes(market(symbol).venue))
    assert.ok(inputs.includes(market(symbol).volume))
  }
  assert.match(profileControls('sessionvp', controls, 'MNQ').inputs, /delta/)
  assert.equal(liveOptions('MNQ', futures).scope, 'rth')
})

test('large BTC range keeps the 800 row limit and tiny volume, zero volume still counts for TPO', () => {
  const symbol = 'BTCUSDT'
  const source = [{ step: 60, data: Float64Array.of(0, 6000000, 9000000, 6000000, 9000000, 1e-8) }]
  const range = { start: 0, end: 3600 }
  const p = buildProfile(
    source,
    range,
    'profile',
    { ...options, sampling: 'futures' },
    3600,
    symbol,
  )
  assert.ok(p.adjusted && p.rows.length <= 800)
  assert.equal(p.resolution, '1m')
  assert.equal(p.rows.at(-1).high, 90000)
  assert.ok(Math.abs(1e-8 - p.area.total) < 1e-19)
  assert.notEqual(formatVolume(symbol, p.rows[0].count), '0')
  source[0].data[5] = 0
  const live = createLiveProfile(symbol)(source, range, options)
  assert.equal(live.vp, null)
  assert.equal(live.vwap, null)
  assert.equal(live.tpo.total, p.rows.length)
})

test('FX totals hide float32 bid-size noise and BTC retains all eight decimals', () => {
  assert.equal(formatVolume('EURUSD', Math.fround(182.09)), '182.09')
  assert.equal(formatVolume('USDJPY', 0.00000125), '0.00000125')
  assert.equal(formatVolume('BTCUSDT', 12345.00123456), '12,345.00123456')
})

test('manual and live drawings use half-tick edges, fractional row values and full price labels', () => {
  for (const symbol of ['EURUSD', 'GBPJPY', 'BTCUSDT']) {
    const { sources, price } = fixture(symbol)
    const range = { start: 0, end: 60 }
    const opts = { ...options, values: true, mode: 'total', rows: 1 }
    const d = { symbol, type: 'profile', a: { t: 0 }, b: { t: 0 }, flow: opts }
    const boxes = []
    const context = {
      width: 900,
      height: 400,
      palette: { ink: '#112233', bg: '#ffffff', axis: '#123456' },
      xAt: () => 300,
      indexOf: () => 0,
      spacing: () => 200,
      yAt: (v) => 200 - (v - price(0)) * market(symbol).scale * 20,
      svg: (tag, attrs, children = '') => children,
      box: (x, y, u, v) => {
        boxes.push([x, y, u, v])
        return ''
      },
      text: (x, y, v) => String(v),
      line: () => '',
      stroke: () => '',
      handle: () => '',
    }
    const s = flowSettings(d)
    const fixed = profileMarkup(buildProfile(sources, range, d.type, s, 60, symbol), d, s, context)
    assert.ok(fixed.includes(formatPrice(symbol, price(1))))
    assert.ok(fixed.includes('0.01') && fixed.includes(market(symbol).volume))
    assert.equal(boxes.length, 3)
    near(boxes[0][2] - boxes[0][0], 88)
    near(boxes[0][3], 210, 1e-6)
    boxes.length = 0
    const o = liveOptions(symbol, { ...opts, tpo: false })
    const live = liveMarkup(createLiveProfile(symbol)(sources, range, o), o, context)
    assert.ok(live.includes(formatPrice(symbol, price(1))))
    assert.ok(live.includes('0.01'))
    assert.equal(boxes.length, 3)
    near(boxes[0][1], 190, 1e-6)
  }
})

test('ladder locates the exact FX or BTC row and shows the feed volume without a delta column', () => {
  for (const symbol of ['EURUSD', 'USDJPY', 'BTCUSDT']) {
    const { sources, price } = fixture(symbol)
    const opts = liveOptions(symbol, options)
    const p = createLiveProfile(symbol)(sources, { start: 0, end: 120 }, opts)
    const fields = {}
    const book = {
      scrollTop: 0,
      clientHeight: 100,
      children: p.rows.map((_, i) => {
        const classList = new Set()
        classList.remove = classList.delete
        return { offsetTop: i * 23, clientHeight: 23, classList }
      }),
    }
    const root = {
      querySelector: (key) => (key === '.flow-book' ? book : { firstChild: {}, style: {} }),
      querySelectorAll(key) {
        if (key !== '[data-value]') return []
        return Array.from(
          this.innerHTML.matchAll(/data-value="(\w+)"/g),
          ([, value]) => (fields[value] = { dataset: { value } }),
        )
      },
    }
    const s = { base: 60, orderFlow: { [symbol]: opts } }
    const update = mountFlow(root, { symbol, s, now: () => 60 })
    update(p)
    assert.doesNotMatch(root.innerHTML, /delta|Est. Δ|cash|alltra/i)
    assert.ok(root.innerHTML.includes(market(symbol).venue))
    assert.ok(root.innerHTML.includes(market(symbol).volume))
    assert.equal(fields.clock.textContent, '00:01:59')
    assert.equal(fields.volume.textContent, '0.11')
    assert.equal(fields.vpprice.textContent, formatPrice(symbol, price(3)))
    root.onclick({ target: { closest: () => ({ dataset: { tab: 'Ladder' } }) } })
    assert.ok(book.innerHTML.includes('>0.05</span>'))
    assert.equal(book.innerHTML.match(/<span/g).length, 3 * p.rows.length)
    update.hover(price(4))
    assert.ok(book.children[0].classList.has('inspect'))
    update.hover(price(1))
    assert.ok(!book.children[0].classList.has('inspect'))
    assert.ok(book.children.at(-1).classList.has('inspect'))
  }
})
