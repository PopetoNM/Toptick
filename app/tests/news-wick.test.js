import test from 'node:test'
import assert from 'node:assert/strict'
import { createNewsMarkers, stream } from '../src/chart.js'
import { bucket, clock } from '../src/engine.js'
import { DAY, WEEK, MONTH, presets } from '../src/intervals.js'
import { createIndicators, indicatorCount, indicatorTitle } from '../src/indicators.js'
import { importNews, registerWeeklyNews } from '../src/news.js'
import { createNewsWick, wickCalendar, releaseBar, wickRange } from '../src/news-wick.js'
import { light } from '../src/preferences.js'

const et = (date, time) => Date.parse(date + 'T' + time + 'Z') / 1000
const range = { from: -1, to: 9999 }
const release = et('2028-07-11', '08:30')
const spec = { type: 'newsWick', color: '#cf1020', trigger: '#ffaa55', band: '#cca522', width: 2 }
const sample = {
  newsImports: {
    '2028-07-11': [
      ['08:30', 'low', 'CPI & <notes>', 'secret', '', '', 'local'],
      ['08:30', 'medium', 'Core CPI', '', '', '', 'local'],
      ['08:45', 'high', 'Later release', '', '', '', 'local'],
      [null, 'high', 'Unknown time', '', '', '', 'local'],
      ['All day', 'holiday', 'Holiday', '', '', '', 'local'],
    ],
  },
}

function view(rows, tf, through, spacing = 12) {
  return {
    times: rows.map((b) => b.time),
    rows,
    range,
    tf,
    through,
    width: 900,
    height: 480,
    spacing,
    palette: light,
    xAt: (i) => 20 + i * spacing,
    yAt: (value) => 320 - (value - 20000),
  }
}

const tick = (dt, high, low) => [release + dt, 2000000, high * 100, low * 100, 2000000, 1]
const tape = (...rows) => new Int32Array(rows.flat())
const paths = (html) =>
  Array.from(html.matchAll(/<path class="data-wick"[^>]* d="([^"]+)"/g), (m) => m[1])

function replay(feed, tf = 60, base = 1, minutes = null) {
  const bars = stream(feed, minutes, 2400, null, 'MNQ')
  return (dt) => {
    const through = release + dt
    const { rows } = bars(through - base + 1, tf)
    return { ...view(rows, tf, through), feed, base, minutes }
  }
}

test('the opt-in study installs no series, tooltip or pointer listeners even when visible', () => {
  const element = {
    addEventListener: () => assert.fail('unexpected pointer handler'),
    append: () => assert.fail('unexpected tooltip'),
  }
  const pane = {
    preserveEmptyPane: () => false,
    setPreserveEmptyPane() {},
    getStretchFactor: () => 1,
  }
  const chart = { panes: () => [pane] }
  const s = { tf: { MNQ: 300 } }
  const api = createIndicators(chart, 'MNQ', s, { element })
  const check = (count, tf = 300) => {
    s.tf.MNQ = tf
    api.update([], tf)
    assert.equal(indicatorCount(s, 'MNQ'), count)
    assert.equal(indicatorCount(s, 'MES'), 0)
    assert.equal(!!api.newsWick, !!count)
    assert.equal(api.overlays.length, 0)
  }
  check(0)
  const item = { type: 'newsWick', visibility: { hours: false } }
  s.indicators = { MNQ: [item] }
  check(1)
  assert.equal(indicatorTitle(item, light, 'MNQ'), 'News / Data Wick')
  check(0, 3600)
  check(1, DAY)
  item.hidden = true
  check(0)
  item.hidden = false
  check(1)
  s.hideStudies = true
  api.update([], 300)
  assert.equal(api.newsWick, undefined)
  s.hideStudies = false
  check(1)
  api.destroy()
})

test('downloaded and imported wire rows respect impact filters and refresh without moving the chart', () => {
  const at = et('2026-07-09', '08:30')
  const s = {}
  const read = wickCalendar('MNQ')
  const events = () => read(s, [at], 60, range, at).flatMap((m) => m.events)
  const original = { time: at, at, title: 'Unemployment Claims', impact: 'medium' }
  assert.deepEqual(events(), [])
  registerWeeklyNews({
    '2026-07-09': [['08:30', 'medium', 'Unemployment Claims', '', '', '', 'calendar']],
  })
  assert.deepEqual(events(), [original])
  try {
    registerWeeklyNews({
      '2026-07-09': [
        ['08:30', 'high', 'Unemployment Claims', '1K', '9K', '2K', 'quark'],
        ['08:30', 'low', 'Extra', '', '', '', 'quark'],
      ],
    })
    assert.deepEqual(
      events().map((e) => e.impact),
      ['high', 'low'],
    )
    s.newsImports = importNews(
      'date,time,currency,impact,event\n2026-07-09,08:30,USD,low,Unemployment Claims',
    )
    assert.deepEqual(
      events().map((e) => e.impact),
      ['low', 'low'],
    )
    s.newsImpacts = ['high', 'medium']
    assert.deepEqual(events(), [])
    s.newsImports = undefined
    assert.deepEqual(events(), [{ ...original, impact: 'high' }])
  } finally {
    registerWeeklyNews({})
  }
  assert.deepEqual(events(), [])
})

test('every interval uses exact chart buckets and drops unreleased events again on rewind', () => {
  const read = wickCalendar('MNQ')
  for (const tf of [...presets, 37, 420, 23 * 3600, 3 * DAY, 4 * WEEK, 7 * MONTH]) {
    const open = bucket(release, tf, 'MNQ')
    const at = (through) => read(sample, [open], tf, range, through).flatMap((m) => m.events)
    assert.deepEqual(at(release - 1), [], 'early at ' + tf)
    assert.deepEqual(
      at(release).map((e) => e.title),
      ['Core CPI', 'CPI & <notes>'],
    )
    const together = bucket(release + 900, tf, 'MNQ') === open
    assert.equal(at(release + 900).length, together ? 3 : 2)
    assert.equal(at(release + 899)[0].impact, 'medium')
    assert.equal(at(release + 899).length, 2)
    assert.deepEqual(at(release - 1), [], 'rewind at ' + tf)
  }
})

test('never pins a release to a neighboring candle or a future offscreen slot', () => {
  const read = wickCalendar('MNQ')
  const bars = [release - 60, release + 60, release + 900]
  assert.deepEqual(read(sample, bars, 60, range, release + 899), [])
  assert.deepEqual(read(sample, bars, 60, { from: 0, to: 1 }, release + 900), [])
  assert.deepEqual(read(sample, bars, 60, null, release + 900), [])
  assert.deepEqual(read(sample, [], 60, range, release + 900), [])
  assert.equal(read(sample, bars, 60, range, release + 900)[0].i, 2)
})

test('ET day, futures session and UTC dates stay distinct across DST and calendar boundaries', () => {
  const s = { newsImports: {} }
  for (const [day, hhmm, utc] of [
    ['2028-01-31', '21:00', '2028-02-01T02:00:00Z'],
    ['2028-07-11', '08:30', '2028-07-11T12:30:00Z'],
    ['2028-03-12', '01:30', '2028-03-12T06:30:00Z'],
    ['2028-03-12', '03:30', '2028-03-12T07:30:00Z'],
    ['2028-11-05', '08:30', '2028-11-05T13:30:00Z'],
  ]) {
    s.newsImports = { [day]: [[hhmm, 'high', 'Report', '', '', '', 'local']] }
    for (const symbol of ['MES', 'EURUSD', 'BTCUSDT']) {
      const read = wickCalendar(symbol)
      const t = symbol === 'MES' ? et(day, hhmm) : Date.parse(utc) / 1000
      for (const tf of [60, DAY, WEEK, MONTH]) {
        const times = [bucket(t, tf, symbol)]
        assert.deepEqual(read(s, times, tf, range, t - 1), [])
        const { events } = read(s, times, tf, range, t)[0]
        assert.equal(events[0].at, t)
        assert.equal(events[0].time, et(day, hhmm))
      }
    }
  }
  s.newsImports = { '2028-03-12': [['02:30', 'high', 'Missing hour', '', '', '', 'local']] }
  const t = et('2028-03-12', '00:00')
  assert.deepEqual(wickCalendar('BTCUSDT')(s, [t], DAY, range, t + DAY), [])
})

test('November 27 data wick keeps release-only prices on 1m, 30m and 4h', () => {
  const t = et('2026-11-27', '08:30')
  const newsImports = {
    '2026-11-27': [['08:30', 'medium', 'Synthetic report', '', '', '', 'local']],
  }
  const row = (dt, h, l) => [t + dt, 2000000, h * 100, l * 100, 2000050, 7]
  const feed = new Int32Array([
    ...row(-60, 20100, 19900),
    ...row(0, 20007, 19995),
    ...row(60, 20018, 19970),
    ...row(1800, 20110, 19800),
  ])
  for (const tf of [60, 1800, 14400]) {
    const rows = stream(feed, null, 100, null, 'MNQ')(t + 1859, tf).rows
    const chart = { ...view(rows, tf, t + 1859), feed, base: 60 }
    const wick = createNewsWick('MNQ', spec)
    const html = wick.markup({ newsImports }, chart)
    assert.match(html, /data-high="20007" data-low="19995"/)
    assert.doesNotMatch(html, /Synthetic report/)
    assert.equal(paths(html).length, 1)
    if (tf === 60) assert.deepEqual(paths(html), ['M32 313H44M32 325H44'])
    else {
      const x = chart.xAt(rows.findIndex((b) => b.time === bucket(t, tf, 'MNQ')))
      assert.deepEqual(paths(html), [`M${x - 6} 313H${x}M${x - 6} 325H${x}`])
    }
    assert.match(
      wick.markup({ newsImports, dataWickMinutes: 30 }, chart),
      /data-high="20018" data-low="19970"/,
    )
    assert.equal(wick.markup({ newsImports, newsImpacts: ['high'] }, chart), '')
    assert.equal(wick.markup({ newsImports }, { ...chart, through: t - 1 }), '')
    assert.equal(wick.markup({ newsImports }, { ...chart, feed: feed.slice(12) }), '')
    assert.equal(
      wickRange('MNQ', { time: t }, 100, '#ffaa11', {}, { ...chart, through: t - 1 }),
      '',
    )
  }
})

test('partial seconds, context and rewind never import an unrevealed high or fill a missing release', () => {
  const row = (dt, high) => [release + dt, 2000000, high * 100, 1999900, 2000000, 1]
  const feed = new Int32Array([...row(2, 20001), ...row(59, 20018), ...row(60, 20060)])
  const minutes = new Int32Array([...row(-60, 20040), ...row(0, 20100)])
  const at = (dt, t = release, window = 1) =>
    releaseBar('MNQ', t, { through: release + dt, feed, minutes }, window)
  assert.equal(at(-1), null)
  assert.equal(at(1), null)
  assert.equal(at(2).high, 20001)
  assert.equal(at(59).high, 20018)
  assert.equal(at(60).high, 20018)
  assert.equal(at(60, release, 5).high, 20060)
  assert.equal(at(2).high, 20001)
  assert.equal(at(10, release - 60).high, 20040)
  assert.equal(at(10, release - 120, 5), null)
  assert.equal(at(-2, release - 60), null)
})

test('plain high and low segments stop independently on the first later touch or sweep and reopen on rewind', () => {
  const at = replay(
    tape(
      tick(0, 20005, 19995),
      tick(8, 20020, 19985),
      tick(59, 20020, 19980),
      tick(60, 20020, 19990),
      tick(61, 20022, 19981),
      tick(62, 20030, 19979),
      tick(70, 20040, 19970),
    ),
    1,
  )
  const wick = createNewsWick('MNQ', spec)
  const show = (dt) => wick.markup(sample, at(dt))
  assert.equal(show(-1), '')
  const first = show(0)
  assert.deepEqual(paths(first), ['M20 315H900M20 325H900'])
  assert.match(first, /stroke="#ffaa55"/)
  assert.match(first, /stroke-width="2"/)
  assert.match(first, /pointer-events="none"/)
  assert.doesNotMatch(first, /<(?!\/?g\b|path\b)|dasharray|linecap|CPI|notes|secret|tooltip|label/)
  assert.deepEqual(paths(show(8)), ['M20 300H900M20 335H900'])
  const open = show(59)
  assert.deepEqual(paths(open), ['M20 300H900M20 340H900'])
  const high = show(60)
  assert.deepEqual(paths(high), ['M20 300H56M20 340H900'])
  assert.equal(show(61), high)
  const closed = show(62)
  assert.deepEqual(paths(closed), ['M20 300H56M20 340H80'])
  assert.equal(show(70), closed)
  assert.equal(show(60), high)
  assert.equal(show(59), open)
  assert.equal(show(0), first)
  assert.equal(show(-1), '')
})

for (const window of [1, 5, 15, 30]) {
  test(
    window +
      'm window includes its final minute and excludes the first post-range bar until revealed',
    () => {
      const end = window * 60
      const feed = tape(
        ...(window > 1 ? [tick(0, 20001, 19999)] : []),
        tick(end - 60, 20010, 19990),
        tick(end, 20008, 19990),
        tick(end + 3600, 20011, 19988),
        tick(end + 3660, 20016, 19980),
      )
      const at = replay(feed, 60, 60)
      const wick = createNewsWick('MNQ', spec)
      const s = { ...sample, newsImpacts: ['medium'], dataWickMinutes: window }
      const show = (dt) => paths(wick.markup(s, at(dt)))
      const x = window === 1 ? 32 : 44
      assert.deepEqual(show(end + 58), ['M20 310H900M20 330H900'])
      assert.deepEqual(show(end + 59), [`M20 310H900M20 330H${x}`])
      assert.deepEqual(show(end + 3719), [`M20 310H${x + 12}M20 330H${x}`])
      assert.deepEqual(show(end + 58), ['M20 310H900M20 330H900'])
    },
  )
}

test('minute context and seconds form a single search, excluding the overlapping minute', () => {
  const minutes = tape(tick(0, 20010, 19990), tick(60, 20010, 19993), tick(120, 20050, 19950))
  const feed = tape(tick(122, 20002, 19998), tick(190, 20001, 19990))
  const at = replay(feed, 60, 1, minutes)
  const wick = createNewsWick('MNQ', spec)
  const show = (dt) => paths(wick.markup(sample, at(dt)))
  assert.deepEqual(show(122), ['M20 310H32M20 330H900'])
  assert.deepEqual(show(190), ['M20 310H32M20 330H56'])
  assert.deepEqual(show(122), ['M20 310H32M20 330H900'])
})

test('higher intervals ignore earlier prices, keep distinct release ranges and rank simultaneous events after filtering', () => {
  const feed = tape(
    tick(-60, 20100, 19900),
    tick(0, 20010, 19990),
    tick(20, 20014, 19990),
    tick(60, 20014, 19995),
    tick(900, 20002, 19998),
    tick(1800, 20001, 19989),
  )
  const at = replay(feed, 3600)
  const wick = createNewsWick('MNQ', spec)
  const show = (dt, newsImpacts) => wick.markup({ ...sample, newsImpacts }, at(dt))
  const first = show(899)
  assert.deepEqual(paths(first), ['M14 306H20M20 330H900'])
  assert.match(first, /stroke="#ffaa55"/)
  assert.doesNotMatch(first, /#cf1020|#cca522/)
  assert.equal(paths(show(900)).length, 2)
  assert.deepEqual(paths(show(1800, ['high'])), ['M20 318H900M20 322H32'])
  assert.match(show(1800, ['low']), /stroke="#cca522"/)
  assert.equal(show(1800, []), '')
  assert.equal(show(899), first)
  assert.deepEqual(paths(show(0)), ['M20 310H900M20 330H900'])
  assert.equal(show(-1), '')
})

test('zoom, pan and price scaling clip each side separately without snapping through gaps', () => {
  const feed = tape(tick(0, 20010, 19990), tick(60, 20010, 19999), tick(3600, 20004, 19989))
  const chart = replay(feed)(3600)
  const wick = createNewsWick('MNQ', spec)
  const show = (changes) => paths(wick.markup(sample, { ...chart, ...changes }))
  assert.deepEqual(show({}), ['M20 310H32M20 330H44'])
  assert.deepEqual(show({ xAt: (i) => 50 + i * 120, width: 210 }), ['M50 310H170M50 330H210'])
  assert.deepEqual(show({ range: { from: 1.5, to: 5 }, xAt: (i) => -15 + i * 10 }), ['M0 330H5'])
  assert.deepEqual(show({ xAt: (i) => -25 + i * 10 }), [])
  assert.deepEqual(show({ yAt: (v) => v - 20000 }), ['M20 10H32'])
  assert.deepEqual(show({ times: chart.times.slice(1) }), [])
  assert.deepEqual(show({ range: null }), [])
  assert.deepEqual(show({ feed: tape(tick(0, 20050, 19950)) }), ['M20 270H900M20 370H900'])
})

test('the automatic overlay uses the same endpoints for only the latest release, separately from native news pins', () => {
  const render = createNewsMarkers('MNQ')
  const wick = createNewsWick('MNQ', spec)
  const feed = tape(tick(0, 20010, 19990), tick(60, 20010, 19997), tick(900, 20007, 19993))
  const at = replay(feed)
  const one = at(60)
  const study = render(sample, one, wick)
  assert.deepEqual(paths(render(sample, one)), [])
  const enabled = { ...sample, dataWicks: true }
  const auto = render(enabled, one)
  assert.deepEqual(paths(study), ['M20 310H32M20 330H900'])
  assert.deepEqual(paths(auto), paths(study))
  assert.match(auto, /stroke="#f68222"/)
  assert.match(study, /stroke="#ffaa55"/)
  for (const html of [study, auto]) {
    assert.match(html, /class="news-pin"/)
    assert.match(html, /<title >.*CPI &amp; &lt;notes&gt;/)
    assert.doesNotMatch(html, /Later release|secret/)
  }
  assert.equal(render({ ...sample, newsMarkers: false }, one), '')
  assert.equal(render({ ...sample, hideStudies: true }, one, wick), '')
  const onlyLines = render({ ...sample, newsMarkers: false, dataWicks: false }, one, wick)
  assert.deepEqual(paths(onlyLines), paths(study))
  assert.doesNotMatch(onlyLines, /news-pin|circle|title/)
  for (const settings of [
    { dataWicks: false },
    { indicators: { MNQ: [{ type: 'newsWick', hidden: true }] } },
    { indicators: { MNQ: [{ type: 'newsWick', visibility: { minutes: false } }] } },
  ]) {
    const pins = render({ ...enabled, ...settings }, one)
    assert.match(pins, /news-pin/)
    assert.deepEqual(paths(pins), [])
  }
  const both = at(900)
  assert.deepEqual(paths(render(enabled, both)), ['M44 313H900M44 327H900'])
  assert.equal(paths(render(sample, both, wick)).length, 2)
  assert.deepEqual(paths(render({ ...enabled, newsImpacts: ['medium'] }, both)), paths(auto))
  assert.equal(render({ ...sample, newsImpacts: [] }, both), '')
  const large = replay(feed, 14400)(900)
  assert.equal(render(sample, large), '')
  assert.doesNotMatch(render(sample, large, wick), /news-pin/)
  assert.equal(paths(render(sample, large, wick)).length, 2)
})

test('dense schedules produce only horizontal pairs in their impact colors without reading drawings', () => {
  const releases = Array.from({ length: 240 }, (_, i) => [
    clock(release + i * 60).slice(0, 5),
    ['high', 'medium', 'low'][i % 3],
    'Report ' + i,
    '',
    '',
    '',
    'local',
  ])
  const s = {
    newsImports: { '2028-07-11': releases },
    get drawings() {
      throw Error('Must not touch drawings')
    },
  }
  const feed = tape(...releases.map((_, i) => tick(i * 60, 20010, 19990)))
  const chart = replay(feed, 60, 60)(240 * 60 - 1)
  const html = createNewsWick('MNQ', spec).markup(s, { ...chart, xAt: (i) => 20 + i * 3 })
  assert.equal(paths(html).length, 240)
  assert.ok(paths(html).every((d) => /^(M\d+ \d+H\d+){2}$/.test(d)))
  for (const color of [spec.color, spec.trigger, spec.band])
    assert.equal(html.split(color).length - 1, 80)
})

test('panning and zooming reuse source hits, and advancing replay checks only new prints', () => {
  const rows = Array.from({ length: 12001 }, (_, i) => tick(i, i ? 20001 : 20010, 19999))
  const raw = tape(...rows)
  const at = replay(raw)
  let reads = 0
  const feed = new Proxy(raw, {
    get(target, key) {
      if (/^\d+$/.test(key)) reads++
      const value = target[key]
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const wick = createNewsWick('MNQ', spec)
  const s = { ...sample, newsImpacts: ['medium'] }
  const chart = { ...at(11999), feed }
  assert.deepEqual(paths(wick.markup(s, chart)), ['M20 310H900M20 321H32'])
  reads = 0
  for (let i = 1; i < 50; i++) {
    const moved = { ...chart, xAt: (j) => 20 - i + j * 10, range: { from: i / 10, to: 100 } }
    assert.ok(wick.markup(s, moved))
  }
  assert.equal(reads, 0)
  assert.ok(wick.markup(s, { ...at(12000), feed }))
  assert.ok(reads < 50, 'a one-second step must not rescan 12,000 old prints')
})

test('UTC release times use quoted FX precision for exact touches without adding native USD pins', () => {
  const time = release + 4 * 3600
  const feed = new Float64Array([
    time,
    110,
    110.012,
    109.988,
    110,
    1,
    time + 60,
    110,
    110.012 - 1e-12,
    109.99,
    110,
    1,
    time + 120,
    110,
    110.011,
    109.988 + 1e-12,
    110,
    1,
  ])
  const rows = stream(feed, null, 100, null, 'EURUSD')(time + 120, 60).rows
  const chart = {
    ...view(rows, 60, time + 179),
    feed,
    base: 60,
    yAt: (price) => 100 - (price - 1.1) * 100000,
  }
  const render = createNewsMarkers('EURUSD')
  const wick = createNewsWick('EURUSD', spec)
  assert.equal(render(sample, chart), '')
  const html = render(sample, chart, wick)
  assert.deepEqual(paths(html), ['M20 88H32M20 112H44'])
  assert.doesNotMatch(html, /news-pin/)
})

test('cached touch times reproject into different chart intervals, including a partial final candle', () => {
  const feed = tape(
    tick(-60, 20100, 19900),
    tick(0, 20010, 19990),
    tick(60, 20010, 19998),
    tick(300, 20004, 19989),
  )
  const wick = createNewsWick('MNQ', spec)
  const show = (tf) => paths(wick.markup(sample, replay(feed, tf)(300)))
  assert.deepEqual(show(60), ['M32 310H44M32 330H56'])
  assert.deepEqual(show(300), ['M26 310H32M32 330H44'])
  assert.deepEqual(show(3600), ['M14 310H20M14 330H20'])
  assert.deepEqual(show(1), ['M32 310H44M32 330H56'])
})
