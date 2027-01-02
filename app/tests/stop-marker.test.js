import assert from 'node:assert/strict'
import test from 'node:test'
import { mountPriceGuide, orderPickPrice } from '../src/price-guide.js'

// The MNQ price scale from the paired replay as the order panel opened.
const series = {
  coordinateToPrice: (y) => 26639.268351483915 - ((y - 211) * 24.222711779868) / 180,
}

for (const [side, y, expected, label] of [
  ['short', 211, 26639.25, '26,639.25'],
  ['long', 391, 26615, '26,615.00'],
]) {
  test(side + ' stop marker and click use the axis tick across a plot resize', () => {
    const marker = {
      children: [{}, {}, {}],
      dataset: {},
      style: { setProperty() {} },
      classList: { toggle() {} },
      setAttribute() {},
    }
    const guide = mountPriceGuide(
      { ownerDocument: { createElement: () => marker }, append() {} },
      'MNQ',
    )
    for (const width of [596, 558]) {
      const price = orderPickPrice('MNQ', series, y)
      guide('stop', price, 210, y, width, 588)
      assert.equal(marker.hidden, false)
      assert.equal(marker.children[1].textContent, 'SL  ' + label)
      assert.equal(+marker.dataset.price, expected)
    }
    assert.equal(orderPickPrice('MNQ', series, y), +marker.dataset.price)
    assert.notEqual(orderPickPrice('MNQ', series, y + 10), expected)
  })
}

test('ticket picks use the instrument tick and reject unavailable scale values', () => {
  const scale = { coordinateToPrice: (y) => y }
  assert.equal(orderPickPrice('EURUSD', scale, 1.058256), 1.05826)
  assert.equal(orderPickPrice('BTCUSDT', scale, 65000.126), 65000.13)
  for (const unavailable of [null, undefined, NaN, Infinity])
    assert.equal(orderPickPrice('MNQ', scale, unavailable), null)
})
