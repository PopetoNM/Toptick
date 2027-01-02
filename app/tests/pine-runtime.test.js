import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { buildSync } from 'esbuild'
import { pineExamples } from '../src/pine-editor.js'
import { previewPine, studyQueue, parseStudy } from '../src/pine-client.js'

// Exercise the browser-targeted bundle in a fresh JS realm, as in the
// native helper. All source strings here are fixed test fixtures.
const runtime = new vm.Script(
  buildSync({
    entryPoints: ['src/pine-runtime.js'],
    bundle: true,
    format: 'iife',
    target: 'safari17',
    write: false,
  }).outputFiles[0].text,
)
const epoch = Date.UTC(2026, 6, 9, 10, 0) / 1000
const rows = Array.from({ length: 94 }, (_, i) => {
  const price = 100 + Math.round(Math.sin(i / 5) * 20) / 4
  return [epoch + i * 60, price, price + 2, price - 1, price + 0.25, 10 + i]
})
const study = (code, v = 6) => '//@version=' + v + '\nindicator("Study",overlay=true)\n' + code
function worker() {
  const env = vm.createContext({})
  runtime.runInContext(env)
  return async (source, options = {}) => {
    const params = { symbol: 'MNQ', tf: 60, rows, now: rows.at(-1)[0] + 3, source, ...options }
    await env.runStudy(JSON.stringify(params))
    return JSON.parse(env.studyReply)
  }
}
function ok(result) {
  assert.ifError(result.error)
  return result.plots
}
for (const example of pineExamples)
  test(example.name + ' matches a complete rebuild on revisions and appended bars', async () => {
    const run = worker()
    const original = await run(example.source)
    assert.equal(original.overlay, example.overlay)
    assert.equal(original.title, example.name)
    assert.ok(ok(original).every((p) => p.values.length === rows.length))
    let data = rows.slice()
    for (let n = 0; n < 6; n++) {
      const t = data.at(-1)[0],
        price = n % 2 ? 111 : 92
      const batch = [[t, 100, 113, 90, price, 160 + n]]
      if (n % 2) batch.push([t + 60, price, price + 3, price - 1, price + 1, 60])
      data = data.slice(0, -1).concat(batch)
      const now = batch.at(-1)[0] + 4
      const tail = await run(undefined, { tail: true, rows: batch, now })
      const full = await worker()(example.source, { rows: data, now })
      assert.deepEqual(ok(tail), ok(full))
    }
  })
test('real Pine functions, history, var, tuple outputs and configurable source', async () => {
  const source = study(`fast(x, n) => ta.ema(x,n)
src=input.source(close, "Price")
len=input.int(9,"Length",minval=1)
var int count=0
count += 1
[base,top,bottom]=ta.bb(src,len,2.0)
plot(fast(src,len),"EMA")
plot(base,"Mean")
plot(top-bottom,"Width")
plot(count,"Count")
plot(src[1],"Lag")`)
  const run = worker()
  const result = await run(source, { inputs: { in_0: 'high', in_1: 3 } })
  const [ema, mean, width, count, lag] = ok(result)
  const highs = rows.map((b) => b[2])
  let expected = highs[0]
  for (const [i, x] of highs.entries()) {
    expected += (x - expected) / 2
    assert.ok(Math.abs(ema.values[i] - expected) < 1e-8)
    assert.equal(lag.values[i], highs[i - 1] ?? null)
    assert.equal(count.values[i], i + 1)
  }
  assert.ok(Math.abs(mean.values.at(-1) - highs.slice(-3).reduce((a, b) => a + b) / 3) < 1e-8)
  assert.ok(width.values.at(-1) > 0)
  assert.match((await run(source, { inputs: { in_1: 0 } })).error, /Invalid value/)
})
test('ET futures VWAP rolls at 18:00 and preserves cumulative volume across midnight', async () => {
  const data = [16, 18, 24, 25].map((h, i) => [
    Date.UTC(2025, 0, 9, h) / 1000,
    1,
    7,
    1,
    i + 1,
    i + 1,
  ])
  const result = await worker()(
    study(`plot(ta.vwap(close))
plot(hour)
plot(syminfo.pointvalue)
plot(syminfo.mintick)
plot(time)
plot(timeframe.in_seconds())
plot(barstate.isconfirmed ? 1:0)`),
    { rows: data, symbol: 'MES', tf: 3600, now: data.at(-1)[0] + 10 },
  )
  const [v, h, p, t, time, frame, confirmed] = ok(result).map((x) => x.values)
  assert.deepEqual(h, [16, 18, 0, 1])
  assert.equal(p[0], 5)
  assert.equal(t[0], 0.25)
  assert.equal(frame[0], 3600)
  assert.equal(time[0], (data[0][0] + 5 * 3600) * 1000)
  assert.deepEqual(confirmed, [1, 1, 1, 0])
  assert.equal(v[0], 1)
  assert.equal(v[1], 2)
  assert.ok(Math.abs(v[3] - 29 / 9) < 1e-8)
})
test('malformed, offline-incompatible, oversized and non-indicator scripts report errors', async () => {
  const run = worker()
  for (const [source, reason] of [
    ['plot(close)', /version/],
    [study('plot(ta.ema(close, 9)'), /3:/],
    [study('plot(unknownSource)'), /Undeclared/],
    ['//@version=5\nstrategy("test")\nplot(1)', /indicator/],
    [study('plot(request.security("X","D",close))'), /offline/],
    [study('label.new(bar_index,close,"Hi")'), /cannot display/],
    [study('plot(close)\n//' + 'x'.repeat(32000)), /32,000/],
    [study('plot(window)'), /Pine Script only/],
    [study('value=1'), /visible plot/],
  ])
    assert.match((await run(source)).error, reason)
  assert.ok(ok(await run(study('plot(close,"request.security") // line.new'))))
})
test('local source and one script only cross the bridge. Invalid or stale replies never paint', async () => {
  const bar = (time) => ({
    time,
    open: 1,
    high: 2,
    low: 1,
    close: 1.75,
    volume: 7,
    secret: 'ignored',
  })
  const result = (n) =>
    JSON.stringify({
      title: 'OK',
      overlay: true,
      inputs: [],
      warnings: [],
      plots: [{ title: 'Close', color: '#112233', values: Array(n).fill(1) }],
    })
  const calls = [],
    paints = [],
    replies = []
  const send = async (msg) => {
    calls.push(msg)
    if (msg.close) return true
    return new Promise((r) => replies.push(r))
  }
  const queue = studyQueue(
    { source: 'src', inputs: {}, private: 'ignored' },
    'MNQ',
    (_, r) => paints.push(r.length),
    assert.fail,
    send,
  )
  const list = [bar(100), bar(101)]
  queue.update(list, 1, 102)
  list.push(bar(102))
  queue.update(list, 1, 103)
  list.push(bar(103))
  queue.update(list, 1, 104)
  assert.equal(calls.length, 1)
  assert.ok(!calls[0].request.includes('ignored'))
  replies.shift()(result(2))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(paints, [2])
  assert.deepEqual(
    JSON.parse(calls[1].request).rows.map((r) => r[0]),
    [101, 102, 103],
  )
  assert.ok(JSON.parse(calls[1].request).tail)
  queue.stop()
  replies.shift()(result(4))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(paints, [2])
  assert.equal(calls.at(-1).close, true)
  assert.throws(() => parseStudy(result(1), 5), /invalid chart/)
  const closed = []
  await assert.rejects(
    previewPine('src', {}, { rows: list }, async (msg) => {
      if (msg.close) return closed.push(msg.id)
      throw Error('timeout')
    }),
    /timeout/,
  )
  assert.equal(closed.length, 1)
})

test('mutating a collection during an intrabar revision never appends the same candle twice', async () => {
  const run = worker()
  const code = study(`var prices = array.new_float(0)
array.push(prices,close)
plot(array.size(prices))
plot(array.sum(prices))`)
  const initial = ok(await run(code))
  const updated = rows.at(-1).slice()
  updated[4] += 1
  const revised = ok(await run(undefined, { tail: true, rows: [updated] }))
  assert.equal(revised[0].values.at(-1), rows.length)
  assert.equal(revised[1].values.at(-1), initial[1].values.at(-1) + 1)
})
test('timenow and time_tradingday use the simulated session, including daylight time', async () => {
  const run = worker()
  const now = epoch + 9 * 3600
  const code = study('plot(timenow)\nplot(time_tradingday)\nplot(time)')
  const data = [
    [now - 60, 1, 1, 1, 1, 1],
    [now, 2, 2, 2, 2, 2],
  ]
  const plots = ok(await run(code, { now: now + 5, rows: data }))
  assert.equal(plots[0].values[0], (now + 5 + 14400) * 1000)
  assert.equal(plots[1].values[1], Date.UTC(2026, 6, 10))
  assert.equal(plots[2].values[1], (now + 14400) * 1000)
  const next = ok(await run(undefined, { now: now + 9, rows: data.slice(-1), tail: true }))
  assert.equal(next[0].values[0], (now + 9 + 14400) * 1000)
})
