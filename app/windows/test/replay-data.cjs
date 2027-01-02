const { join } = require('node:path')
const { weekly } = require('../weekly.cjs')
const { tickStore } = require('../lse-store.cjs')

// Same six ET dates, duplicate prints and subsecond positions as LSETickTests.swift.
// Exercise the normal importer without using an account or packaging any provider data.
async function seedTicks(root) {
  const now = Date.parse('2026-12-23T13:00:00Z') / 1000
  const archive = tickStore(join(root, 'Weekly', 'LSE-NASDAQ100'))
  await weekly(root)('disable')
  const source = {
    latest: async () => now - 86400,
    async ticks(from) {
      const date = new Date(from * 1000)
      const hour = date.getUTCDay() === 0 ? 23 : 14
      const start = date.setUTCHours(hour, 30, 0, 0)
      let lines = 'time,price,size,kind\r\n'
      for (let i = 0; i < 120; i++) {
        const prefix = new Date(start + i * 1000).toISOString().slice(0, 19)
        const price = 20000 + (i % 5)
        const first = prefix + '.000000001,' + price + '.25,2,trade\n'
        lines += first + first + prefix + '.9,' + price + '.50,3.00,trade\n'
      }
      return { csv: Buffer.from(lines), rows: 360 }
    },
  }
  await archive.refresh(source, now, true)
  const data = archive.snapshot()
  if (data.ticks !== 2160) throw Error(data.status)
}
module.exports = { seedTicks }
