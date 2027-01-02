// Fixed New York weeks keep independent downloads immutable, even across a restart.
// Never put a week in the catalogue until its complete export has been validated.
const fs = require('node:fs')
const { join } = require('node:path')
const { deflateSync, inflateSync } = require('node:zlib')
const { createHash } = require('node:crypto')
const { timestamp, check } = require('./lse-client.cjs')
const { midnight, number } = require('./lse-page.cjs')
const { eastern } = require('./weekly.cjs')
const first = 18021,
  last = 20808,
  day = 86400
const startOfWeek = (d) => d - ((d - first) % 7)
const hash = (data) => createHash('sha256').update(data).digest('hex')
function validate(symbol, week) {
  check(
    ['MNQ', 'MES'].includes(symbol) &&
      Number.isInteger(week) &&
      week >= first &&
      week <= last &&
      startOfWeek(week) === week,
  )
}
function parseWeek({ csv, rows }, from, to, save) {
  check(Buffer.isBuffer(csv) && Number.isSafeInteger(rows) && rows > 0 && rows <= to - from)
  let d,
    bars = [],
    minutes = [],
    previous = 0,
    count = 0
  function flush() {
    if (bars.length) save(d, bars, minutes)
    bars = []
    minutes = []
  }
  for (let i = 0, line = 0; i < csv.length; line++) {
    let end = csv.indexOf(10, i)
    if (end < 0) end = csv.length
    check(end - i <= 240)
    const fields = csv
      .toString('utf8', i, end)
      .replace(/^\uFEFF/, '')
      .replace(/\r$/, '')
      .split(',')
      .map((f) => (f.startsWith('"') && f.endsWith('"') ? f.slice(1, -1) : f))
    i = end + 1
    if (!line) {
      check(fields.join(',') === 'time,open,high,low,close,volume,trades')
      continue
    }
    check(fields.length === 7 && fields[0].length >= 19)
    const { seconds, nanoseconds } = timestamp(fields[0])
    check(!nanoseconds && seconds >= from && seconds < to)
    const t = eastern(seconds)
    check(t > previous)
    previous = t
    const next = Math.floor(t / day)
    if (next !== d) {
      flush()
      d = next
    }
    const [o, h, l, c] = fields.slice(1, 5).map((x) => number(x, 2))
    const v = number(fields[5], 0, true)
    number(fields[6], 0, true)
    check(
      l > 0 &&
        l <= Math.min(o, c) &&
        h >= Math.max(o, c) &&
        [o, h, l, c].every((x) => x % 25 === 0),
    )
    bars.push(t, o, h, l, c, v)
    const m = t - (t % 60),
      n = minutes.length
    if (!n || minutes[n - 6] !== m) minutes.push(m, o, h, l, c, v)
    else {
      minutes[n - 4] = Math.max(minutes[n - 4], h)
      minutes[n - 3] = Math.min(minutes[n - 3], l)
      minutes[n - 2] = c
      minutes[n - 1] += v
      check(minutes[n - 1] <= 2147483647)
    }
    count++
  }
  check(count === rows)
  flush()
}
function microStore(root) {
  function location(symbol, week) {
    validate(symbol, week)
    return join(root, symbol + '-' + week)
  }
  function load(symbol, week) {
    const path = join(location(symbol, week), 'index.json')
    check(fs.statSync(path).size < 12000, 'damaged')
    const data = JSON.parse(fs.readFileSync(path, 'utf8'))
    check(
      data.symbol === symbol &&
        data.week === week &&
        Array.isArray(data.days) &&
        data.days.length > 0 &&
        data.days.length <= 7,
      'damaged',
    )
    return data
  }
  function summary({ symbol, week, days }) {
    return {
      symbol,
      week,
      days: days.map(({ day, first, last, bars, minutes }) => [
        day,
        first,
        last,
        bars.count / 24,
        minutes.count / 24,
      ]),
    }
  }
  function list() {
    if (!fs.existsSync(root)) return []
    const out = []
    for (const name of fs.readdirSync(root)) {
      const match = /^(MNQ|MES)-(\d{5})$/.exec(name)
      if (match) out.push(summary(load(match[1], +match[2])))
    }
    return out
  }
  async function fetchWeek(client, symbol, week) {
    const path = location(symbol, week)
    if (fs.existsSync(path)) return summary(load(symbol, week))
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
    const space = fs.statfsSync(root)
    check(space.bavail * space.bsize > 1600000000, 'capacity')
    const from = midnight(week),
      to = week + 7 > last ? midnight(last) + 43200 : midnight(week + 7)
    const result = await client.microCandles(symbol, from, to)
    const tmp = fs.mkdtempSync(join(root, '.part-'))
    const days = []
    function write(name, a) {
      const raw = Buffer.from(new Int32Array(a).buffer)
      const encoded = deflateSync(raw)
      fs.writeFileSync(join(tmp, name), encoded, { mode: 0o600 })
      return { count: raw.length, hash: hash(encoded) }
    }
    try {
      parseWeek(result, from, to, (day, bars, minutes) => {
        days.push({
          day,
          first: bars[0],
          last: bars.at(-6),
          bars: write(day + '.bars', bars),
          minutes: write(day + '.minutes', minutes),
        })
      })
      const data = { symbol, week, days }
      fs.writeFileSync(join(tmp, 'index.json'), JSON.stringify(data), { mode: 0o600 })
      fs.renameSync(tmp, path)
      return summary(data)
    } finally {
      if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true })
    }
  }
  function read(symbol, days, step) {
    check(
      [1, 60].includes(step) &&
        Array.isArray(days) &&
        days.length > 0 &&
        days.length <= (step === 1 ? 12 : 160),
    )
    const series = step === 1 ? 'bars' : 'minutes'
    let index
    return Buffer.concat(
      days.map((d, i) => {
        check(Number.isInteger(d) && d >= first && d <= last && (!i || d > days[i - 1]))
        const week = startOfWeek(d)
        if (index?.week !== week) index = load(symbol, week)
        const info = index.days.find((x) => x.day === d)?.[series]
        check(
          info &&
            Number.isInteger(info.count) &&
            info.count > 0 &&
            info.count % 24 === 0 &&
            info.count <= (day / step) * 24,
          'damaged',
        )
        const file = join(location(symbol, week), d + '.' + series)
        check(fs.statSync(file).size <= info.count + 65536, 'damaged')
        const encoded = fs.readFileSync(file)
        check(hash(encoded) === info.hash, 'damaged')
        const raw = inflateSync(encoded, { maxOutputLength: info.count })
        check(raw.length === info.count, 'damaged')
        return raw
      }),
    )
  }
  return { list, read, fetchWeek }
}
module.exports = { microStore, parseWeek }
