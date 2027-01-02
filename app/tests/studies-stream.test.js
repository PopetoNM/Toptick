import test from 'node:test'
import assert from 'node:assert/strict'
import { runner } from '../src/studies/stream.js'
import { pineDraft } from '../src/studies/pine-file.js'
import { matchStudy, normalize } from '../src/studies/search.js'

function bar(x) {
  return { time: 100000 + x, open: x, high: x + 1, low: x - 1, close: x, volume: 10 }
}
test('live previews do not commit past values, rolling windows or recursive state', () => {
  const study = {
    lines: Array(13),
    calc(t) {
      const x = t.b().close
      const next = t.put('p', t.prev('p', 0) + x)
      return [
        t.i,
        t.b(1).close,
        t.tr(),
        t.sum('sum', x, 3),
        t.highest('high', x, 3),
        t.lowest('low', x, 3),
        t.sma('sma', x, 3),
        t.sd('sd', x, 3),
        t.lag('lag', x, 2),
        t.ema('ema', x, 3),
        t.rma('rma', x, 3),
        next,
        t.prev('p'),
      ]
    },
  }
  const live = runner(study),
    clean = runner(study)
  assert.deepEqual(live(bar(5), false), [0, NaN, 2, NaN, NaN, NaN, NaN, NaN, NaN, 5, NaN, 5, NaN])
  for (const x of [1, 2, 3, 7, 5, 6, 9, 10]) {
    live(bar(100), false)
    live(bar(300), false)
    const result = clean(bar(x))
    if (x === 3) assert.deepEqual(result, [2, 2, 2, 6, 3, 1, 2, Math.sqrt(2 / 3), 1, 2.25, 2, 6, 3])
    assert.deepEqual(live(bar(x), false), result)
    assert.deepEqual(live(bar(x)), result)
  }
})
test('input ring wraps without retaining the tape or exposing future bars', () => {
  const run = runner({
    lines: Array(6),
    calc: (t) => [t.b().close, t.b(1).close, t.b(1023).close, t.b(-1).time, t.b(1024).time, t.tr()],
  })
  for (let i = 0; i < 4200; i++)
    assert.deepEqual(run(bar(i)), [i, i ? i - 1 : NaN, i >= 1023 ? i - 1023 : NaN, NaN, NaN, 2])
})
test('flat and missing values recover without bridging invalid windows', () => {
  const run = runner({
    lines: Array(4),
    calc(t) {
      const x = t.b().close
      return [t.sd('d', x, 2), t.lag('l', x, 1), t.sma('s', x, 2), t.rma('r', x, 2)]
    },
  })
  assert.deepEqual(
    [2, 2, NaN, 3, 4].map((x) => run(bar(x))),
    [
      [NaN, NaN, NaN, NaN],
      [0, 2, 2, 2],
      [NaN, 2, NaN, NaN],
      [NaN, NaN, NaN, NaN],
      [0.5, 3, 3.5, 3.5],
    ],
  )
})
test('imported scripts are bounded text drafts, never pre-approved examples', async () => {
  const source = '//@version=6\nindicator("My script")\nplot(close)'
  const file = (text, name = 'example.pine') => ({
    name,
    size: text.length,
    text: async () => text,
  })
  assert.deepEqual(await pineDraft(file('\uFEFF' + source.replaceAll('\n', '\r\n'))), {
    source,
    imported: true,
    name: 'My script',
  })
  await assert.rejects(pineDraft(file(source, 'example.exe')), /Choose/)
  await assert.rejects(pineDraft(file('//@version=6\nstrategy("test")')), /Unavailable/)
  await assert.rejects(pineDraft(file(source + 'x'.repeat(32000))), /32,000/)
  await assert.rejects(pineDraft(file(source + '\0')), /UTF-8/)
  let read = false
  await assert.rejects(
    pineDraft({
      name: 'x.pine',
      size: 128001,
      text: async () => {
        read = true
      },
    }),
  )
  assert.equal(read, false)
})
test('search favors the exact name or ticker, then prefixes, then other words', () => {
  const match = matchStudy(normalize('  ALMA '))
  const hit = (name, alias, terms) => match({ name, alias, terms, categories: [] })
  assert.equal(hit('Arnaud Legoux', 'ALMA'), 5)
  assert.equal(hit('ALMA Shift'), 4)
  assert.equal(hit('Example of ALMA'), 3)
  assert.equal(hit('Example', null, 'ALMA signal'), 2)
  assert.equal(hit('Relative strength'), 0)
  assert.equal(normalize('  Sâmple–Price / Range '), 'sample price range')
})
