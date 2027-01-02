import test from 'node:test'
import assert from 'node:assert/strict'
import { escapeHtml } from '../src/markup.js'

test('labels preserve text inside markup and double-quoted attributes', () => {
  assert.equal(escapeHtml('NQ "A&B" <5>'), 'NQ &quot;A&amp;B&quot; &lt;5&gt;')
  assert.equal(escapeHtml('&lt;'), '&amp;lt;')
  assert.equal(escapeHtml(null), '')
  assert.equal(escapeHtml(0), '0')
})
