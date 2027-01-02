import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('Mac, Windows Setup and Portable share the project release number', () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  const version = JSON.parse(read('package.json')).version
  assert.match(version, /^\d+\.\d+\.\d+$/)
  const plist = read('native/Info.plist')
  assert.equal(
    plist.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)?.[1],
    version,
  )
  const windows = JSON.parse(read('windows/package.json')).version
  assert.match(windows, /^\d+\.\d+\.\d+-preview\.\d+$/)
  assert.equal(windows.split('-')[0], version)
  for (const [dir, expected] of [
    ['', version],
    ['windows/', windows],
  ]) {
    const lock = JSON.parse(read(dir + 'package-lock.json'))
    assert.equal(lock.version, expected)
    assert.equal(lock.packages[''].version, expected)
  }
})
