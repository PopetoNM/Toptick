const { app } = require('electron')
const { join, resolve } = require('node:path')
const { readFileSync, existsSync } = require('node:fs')
const assert = require('node:assert/strict')
const location = resolve(__dirname, '../../build/personal/Toptick-win32-x64/resources/app')
const { start } = require(join(location, 'main.cjs'))
const dir = process.argv[2]
app.dock?.hide()
const mode = process.argv[3]
app.setPath('userData', dir)
app.commandLine.appendSwitch('disable-renderer-backgrounding')
let network = 0
global.fetch = async () => {
  network++
  throw Error('offline')
}
async function run() {
  const { weekly } = require(join(location, 'weekly.cjs'))
  await weekly(dir)('disable')
  if (mode === 'first') {
    const { microStore } = require(join(location, 'lse-micro.cjs'))
    const store = microStore(join(dir, 'Weekly', 'LSE-Micros'))
    for (const [sym, px] of [
      ['MNQ', 7500],
      ['MES', 2950],
    ]) {
      await store.fetchWeek(
        {
          async microCandles() {
            const start = Date.UTC(2019, 4, 6, 13, 29)
            const csv = ['time,open,high,low,close,volume,trades']
            for (let i = 0; i < 600; i++) {
              const p = px + (i % 10)
              csv.push(
                [
                  new Date(start + 1000 * i).toISOString(),
                  p,
                  p + 1,
                  p - 1,
                  p + '.25',
                  100 + i,
                  5,
                ].join(','),
              )
            }
            return { csv: Buffer.from(csv.join('\n')), rows: 600 }
          },
        },
        sym,
        18021,
      )
    }
  }
  const win = await start({ studio: join(location, 'Studio'), dir, qa: true })
  const script = readFileSync(resolve(__dirname, '../../tests/personal-verify.js'), 'utf8').replace(
    'window.webkit.messageHandlers.diagnostic.postMessage(s)',
    'window.testMessages.push(s)',
  )
  const result = await win.webContents.executeJavaScript(
    '(async()=>{window.testMessages=[];window.practiceCheck=' +
      String(mode.startsWith('demo')) +
      ';await ' +
      script.trim().slice(1) +
      '; return window.testMessages})()',
  )
  console.log(mode, result)
  assert.equal(result.at(-1), 'PASS')
  assert.equal(network, 0)
  assert.equal(existsSync(join(dir, 'sessions.json')), mode !== 'clean')
}
setTimeout(() => app.exit(2), 30000)
run().then(
  () => app.exit(0),
  (e) => {
    console.error(e)
    app.exit(1)
  },
)
