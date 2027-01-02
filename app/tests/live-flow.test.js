import test from 'node:test'
import assert from 'node:assert/strict'
import { createLiveProfile, flowDefaults, liveRange, liveEnabled } from '../src/live-flow.js'
import { buildProfile } from '../src/orderflow.js'
const origin = 1700006400
const opts = { ...flowDefaults, layout: 'ticks', rows: 3, block: 1 }
const feed = {
  step: 1,
  data: Int32Array.from([
    0, 10000, 10000, 10000, 10000, 4, 1, 10000, 10025, 10000, 10025, 10, 2, 10025, 10150, 10025,
    10050, 13, 60, 10050, 10050, 10000, 10000, 16, 61, 10000, 10200, 9875, 9900, 6, 120, 9900,
    10325, 9650, 10000, 15, 121, 10000, 20000, 5000, 15000, 10000,
  ]),
}
test('session scope resets at the exchange boundary and RTH freezes at 16 ET', () => {
  const day = origin
  assert.equal(day % 86400, 0)
  assert.deepEqual(liveRange('eth', day + 18 * 3600, 1, 60), {
    start: day + 64800,
    end: day + 64801,
  })
  assert.deepEqual(liveRange('eth', day + 1, 60, 60), { start: day - 21600, end: day + 61 })
  assert.deepEqual(liveRange('rth', day + 59400, 1, 60), { start: day + 34200, end: day + 57600 })
  const pre = liveRange('rth', day + 64801, 1, 60)
  assert.ok(pre.start > pre.end)
  assert.equal(liveEnabled({}, 'MNQ'), false)
})
test('visible, developing candle and rolling windows respect the clock', () => {
  assert.equal(liveRange('visible', 0, 1, 60), null)
  assert.deepEqual(liveRange('visible', 181, 1, 60, { start: 60, last: 120 }), {
    start: 60,
    end: 180,
  })
  assert.deepEqual(liveRange('visible', 125, 1, 60, { start: 60, last: 120 }), {
    start: 60,
    end: 126,
  })
  assert.deepEqual(liveRange('candle', 122.9, 1, 60), { start: 120, end: 123 })
  assert.deepEqual(liveRange('hour', 3600, 60, 60), { start: 60, end: 3660 })
  assert.deepEqual(liveRange('four', 14400, 1, 60), { start: 1, end: 14401 })
})
test('live profile agrees row for row with independent fixed profiles after every append, rewind and input change', () => {
  const calc = createLiveProfile()
  for (const config of [
    opts,
    { ...opts, layout: 'rows', rows: 5 },
    { ...opts, area: 90, block: 2 },
  ]) {
    for (const end of [1, 2, 3, 4, 60, 61, 62, 121, 3, 2, 62, 121, 122, 1]) {
      const range = { start: 0, end }
      const p = calc([feed], range, config)
      const vp = buildProfile([feed], range, 'profile', config, 60)
      const tpo = buildProfile([feed], range, 'tpo', config, 60)
      assert.equal(p.volume, vp.volume)
      assert.deepEqual(p.ib, tpo.ib)
      assert.equal(p.vp.price, vp.poc)
      assert.equal(p.tpo.price, tpo.poc)
      assert.equal(p.vp.vah, vp.vah)
      assert.equal(p.tpo.val, tpo.val)
      assert.ok(p.last < end)
      assert.equal(p.rows.length, vp.rows.length)
      for (const [i, r] of p.rows.entries()) {
        assert.equal(r.low, vp.rows[i].low)
        assert.equal(r.high, vp.rows[i].high)
        assert.equal(r.volume, vp.rows[i].count)
        assert.equal(r.up, vp.rows[i].up)
        assert.equal(r.letters, tpo.rows[i].letters)
        assert.equal(r.blocks, tpo.rows[i].count)
      }
      assert.equal(calc([feed], range, config), p)
    }
  }
})
test('two resolutions, early cutoffs, zero rows, changing source and IB do not double count', () => {
  const calc = createLiveProfile()
  const mins = { step: 60, data: Int32Array.from([-60, 10000, 10000, 10000, 10000, 100]) }
  const compute = (end) => calc([mins, feed], { start: -60, end }, opts)
  assert.equal(compute(-1), null)
  assert.equal(compute(0).volume, 100)
  const p = compute(121)
  assert.equal(p.volume, 164)
  assert.deepEqual(p.ib, [100, 101.5])
  assert.equal(p.resolution, '1s + 1m')
  assert.equal(p.last, 120)
  assert.equal(p.close, 100)
  const replacement = { step: 1, data: feed.data.slice() }
  replacement.data[5] += 5
  assert.equal(calc([mins, replacement], { start: -60, end: 121 }, opts).volume, 169)
  assert.equal(calc([], { start: 0, end: 1 }, opts), null)
})
test('repeated touches in one time block count once, and changing the value area never adds volume', () => {
  const calc = createLiveProfile()
  const original = calc([feed], { start: 0, end: 61 }, opts)
  assert.equal(original.rows[0].letters, 'AB')
  assert.equal(original.volume, 43)
  assert.equal(original.delta, 11)
  const other = calc([feed], { start: 0, end: 61 }, { ...opts, area: 95 })
  assert.equal(other.volume, 43)
  assert.equal(other.tpo.total, original.tpo.total)
  assert.ok(other.vp.inside >= original.vp.inside)
})
