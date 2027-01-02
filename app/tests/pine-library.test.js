import test from 'node:test'
import assert from 'node:assert/strict'
import { pineLibrary } from '../src/pine-library.js'

const rows = Array.from({ length: 160 }, (_, i) => {
  const price = 100 + i / 12 + 5 * Math.sin(i / 4)
  return [1700000040 + 60 * i, price, price + 2, price - 1, price + Math.cos(i / 6), 100 + i]
})

function expected(bars) {
  const close = bars.map((r) => r[4])
  const median = bars.map((r) => (r[2] + r[3]) / 2)
  const typical = bars.map((r) => (r[2] + r[3] + r[4]) / 3)
  const sum = (values) => values.reduce((a, b) => a + b, 0)
  const avg = (values) => sum(values) / values.length
  const wma = (x, n) => (sum(x.slice(-n).map((v, i) => v * (i + 1))) * 2) / (n * (n + 1))
  const ema = (x, n) => {
    const a = 2 / (n + 1)
    const result = []
    for (const v of x) result.push(result.length ? (1 - a) * result.at(-1) + a * v : v)
    return result
  }
  const first = ema(close, 9),
    second = ema(first, 9),
    third = ema(second, 9)
  const hull = [-2, -1, bars.length].map((end) => {
    const values = close.slice(0, end)
    return 2 * wma(values, 4) - wma(values, 9)
  })
  const tr = bars.map((r, i) => {
    const prev = i ? bars[i - 1][4] : r[1]
    return Math.max(r[2], prev) - Math.min(r[3], prev)
  })
  const high = Math.max(...bars.slice(-14).map((r) => r[2]))
  const low = Math.min(...bars.slice(-14).map((r) => r[3]))
  const x = close.at(-1),
    ma = avg(close.slice(-20))
  const dev = Math.sqrt(avg(close.slice(-20).map((p) => (p - ma) ** 2)))
  const basis = avg(typical.slice(-20))
  const mad = avg(typical.slice(-20).map((p) => Math.abs(p - basis)))
  const delta = close.slice(-9).map((v, i) => v - close.at(i - 10))
  const atr = tr.slice(10).reduce((a, v) => (a * 9 + v) / 10, avg(tr.slice(0, 10)))
  const mid = ema(close, 20).at(-1)
  return {
    ao: avg(median.slice(-5)) - avg(median.slice(-34)),
    stoch: (100 * (x - low)) / (high - low),
    wma: wma(close, 9),
    hma: wma(hull, 3),
    dema: 2 * first.at(-1) - second.at(-1),
    tema: 3 * (first.at(-1) - second.at(-1)) + third.at(-1),
    chop: (100 * Math.log(sum(tr.slice(-14)) / (high - low))) / Math.log(14),
    cci: (typical.at(-1) - basis) / (0.015 * mad),
    mom: x - close.at(-11),
    roc: 100 * (x / close.at(-10) - 1),
    wpr: (-100 * (high - x)) / (high - low),
    kc: [mid, mid + 2 * atr, mid - 2 * atr],
    bbp: (x - ma + 2 * dev) / (4 * dev),
    bbw: (400 * dev) / ma,
    stdev: dev,
    cmo: (100 * sum(delta)) / sum(delta.map(Math.abs)),
  }
}

test('editable studies match their formulas on completed and revised replay candles', async (t) => {
  const now = Date.now
  t.after(() => {
    Date.now = now
  })
  await import('../src/pine-runtime.js')
  const revised = structuredClone(rows)
  revised.at(-1)[4] += 0.75
  const before = expected(rows),
    after = expected(revised)
  assert.deepEqual(pineLibrary.map((r) => r.slug).sort(), Object.keys(before).sort())
  for (const record of pineLibrary)
    await t.test(record.name, async () => {
      async function run(batch, tail = false, inputs = {}) {
        await globalThis.runStudy(
          JSON.stringify({
            source: record.source,
            inputs,
            tf: 60,
            symbol: 'MNQ',
            rows: batch,
            now: batch.at(-1)[0],
            tail,
          }),
        )
        const result = JSON.parse(globalThis.studyReply)
        assert.equal(result.error, undefined)
        assert.equal(result.title, record.name)
        assert.equal(result.overlay, record.overlay)
        assert.deepEqual(result.warnings, [])
        return result
      }
      function check(result, ref) {
        const values = [].concat(ref[record.slug])
        values.forEach((v, i) => {
          const actual = result.plots[i].values.at(-1)
          assert.ok(Number.isFinite(actual) && Math.abs(actual - v) < 1e-6, `${actual} vs ${v}`)
        })
      }
      const result = await run(rows)
      check(result, before)
      const live = await run(revised.slice(-1), true)
      check(live, after)
      const full = await run(revised)
      for (const [i, p] of full.plots.entries()) assert.deepEqual(live.plots[i].values, p.values)
      const input = result.inputs.find((v) => v.type === 'int')
      const edited = await run(rows, false, { [input.key]: input.defval + 2 })
      assert.notDeepEqual(edited.plots[0].values, result.plots[0].values)
    })
})
