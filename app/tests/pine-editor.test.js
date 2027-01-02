import test from 'node:test'
import assert from 'node:assert/strict'
import { highlightPine, pineBlockEdit, pineExamples, withPineStudy } from '../src/pine-editor.js'

test('all editor examples run on local OHLCV bars and expose working inputs', async (t) => {
  const now = Date.now
  t.after(() => {
    Date.now = now
  })
  await import('../src/pine-runtime.js')
  const rows = Array.from({ length: 96 }, (_, i) => {
    const price = 100 + 5 * Math.sin(i / 5)
    return [1700000000 + i * 60, price, price + 1, price - 1, price + 0.25, 100 + i]
  })
  async function run(source, inputs = {}) {
    await globalThis.runStudy(
      JSON.stringify({ source, inputs, rows, tf: 60, symbol: 'MNQ', now: rows.at(-1)[0] }),
    )
    const result = JSON.parse(globalThis.studyReply)
    assert.equal(result.error, undefined)
    return result
  }
  for (const example of pineExamples) {
    const report = await run(example.source)
    assert.equal(report.title, example.name)
    assert.equal(report.overlay, example.overlay)
    assert.ok(report.plots[0].values.some(Number.isFinite))
    assert.ok(report.inputs.length)
    const period = report.inputs.find((input) => input.type === 'int')
    const edited = await run(example.source, { [period.key]: period.defval + 2 })
    assert.notDeepEqual(edited.plots[0].values, report.plots[0].values)
  }
})

test('highlighting keeps comments and quoted HTML inert while preserving whitespace', () => {
  const code = '//@version=6\nindicator("<i>// a & b")\n\tplot(ta.ema(close, 9)) // </span><b>\n'
  const html = highlightPine(code)
  assert.ok(html.includes('class="pe-directive"'))
  assert.ok(html.includes('class="pe-function">ema'))
  assert.ok(html.includes('&lt;i>// a &amp; b'))
  assert.doesNotMatch(html, /<[ib]>/)
  const plain = html
    .replace(/<\/?span[^>]*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
  assert.equal(plain, code)
})

test('block edits preserve the next line and keep the selection on the edited block', () => {
  const code = 'a\nb\nc'
  const indented = pineBlockEdit(code, 0, 4, 'indent')
  assert.deepEqual(indented, { from: 0, to: 3, value: '    a\n    b', start: 4, end: 12 })
  const reversed = pineBlockEdit(indented.value + '\nc', indented.start, indented.end, 'outdent')
  assert.deepEqual(reversed, { from: 0, to: 11, value: 'a\nb', start: 0, end: 4 })
  const comments = pineBlockEdit(code, 0, 3, 'comment')
  assert.equal(comments.value, '// a\n// b')
  assert.equal(pineBlockEdit(comments.value, comments.start, comments.end, 'comment').value, 'a\nb')
  assert.equal(pineBlockEdit('\nabc', 0, 0, 'outdent').from, 0)
  assert.equal(pineBlockEdit('abc', 1, 1, 'indent').value, '    ')
})

test('four studies and two panes include hidden copies and allow in-place updates', () => {
  const chart = [false, false, true, true].map((overlay, id) => ({
    id,
    overlay,
    hidden: id === 1,
    libraryId: 'one',
  }))
  assert.throws(() => withPineStudy(chart, { id: 4, overlay: true }), /Four Pine/)
  assert.throws(() => withPineStudy(chart, { id: 2, overlay: false }), /Both Pine/)
  const replacement = { ...chart[0], inputs: { in_0: 12 } }
  const next = withPineStudy(chart, replacement)
  assert.equal(next.length, 4)
  assert.equal(next[0], replacement)
  assert.equal(next[1], chart[1])
  assert.equal(chart[0].inputs, undefined)
  assert.deepEqual(withPineStudy([], replacement), [replacement])
})
