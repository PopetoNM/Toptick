import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTapeCSV, createTape } from '../src/tape-flow.js'

const et = (iso) => Date.parse(iso + 'Z') / 1000
const header = 'timestamp,price,quantity,side,symbol\n'
const one = '2025-03-10 09:30:59.999999999,21234.25,2,BUY,NQH5'
const entry = { text: header + one, name: 'trades.csv', zone: 'ET', sides: 'standard' }
const parse = (text, options) => parseTapeCSV(text, { symbol: 'NQ', ...options })
const at = et('2025-03-10T09:30:59')

test('UTC, Unix, offsets and New York wall timestamps retain all nine fractional digits', async () => {
  for (const [timestamp, zone, nanos] of [
    ['2025-03-10 09:30:59.999999999', 'ET', 999999999],
    ['2025-03-10T13:30:59.999999999', 'UTC', 999999999],
    ['2025-03-10T13:30:59.999999999Z', 'ET', 999999999],
    ['2025-03-10T15:30:59.012345600+02:00', 'ET', 12345600],
    ['2025-03-10 09:30:59.000000001-0400', 'UTC', 1],
    [String(at + 14400), 'ET', 0],
    [String(at + 14400) + '.999999999', 'ET', 999999999],
    [String(at + 14400) + '123', 'ET', 123000000],
    [String(at + 14400) + '012345', 'ET', 12345000],
    [String(at + 14400) + '999999999', 'ET', 999999999],
  ]) {
    const { data, contract } = await parse(header + timestamp + ',21234.250000000,2,BUY,NQH5', {
      zone,
    })
    assert.equal(contract, 'NQH5')
    assert.deepEqual([...data], [at, nanos, 84937, 2, 1])
  }
})

test('DST conversions are independent of system time zone and invalid wall hours are rejected', async () => {
  const csv = (date) => header + date + ',21234.5,2,B,NQH5'
  for (const [date, hour] of [
    ['2025-03-07', '14'],
    ['2025-03-10', '13'],
    ['2025-10-31', '13'],
    ['2025-11-03', '14'],
  ]) {
    const source = date + 'T' + hour + ':30:00Z'
    assert.equal((await parse(csv(source))).data[0], et(date + 'T09:30:00'))
  }
  for (const invalid of [
    '2025-11-02 01:15:00',
    '2025-03-09 02:30:00',
    '2025-02-29 12:00:00',
    '2025-05-01T12:00:00.1234567890Z',
    '2025-05-01T12:00:00+25:00',
    '03/01/2025 09:30:00',
  ])
    await assert.rejects(parse(csv(invalid)), /CSV line 2/)
})

test('Databento uses ts_event over ts_recv, B/A/N, and accepts decimal or fixed-point prices', async () => {
  const raw =
    'ts_recv,ts_event,rtype,publisher_id,instrument_id,action,side,depth,price,size,flags,sequence,symbol\n' +
    '2025-03-10T13:31:00Z,2025-03-10T13:30:59.999999999Z,0,1,123,T,B,0,21234.25,3,0,1,NQH5\n' +
    '2025-03-10T13:31:00Z,2025-03-10T13:30:59.000000002Z,0,1,123,T,A,0,21234000000000,4,0,2,NQH5\n' +
    '2025-03-10T13:31:00Z,2025-03-10T13:30:59.000000002Z,0,1,123,T,N,0,21234000000000,6,0,3,NQH5'
  const options = { sides: 'databento', zone: 'UTC' }
  const { instrument, data } = await parse(raw, options)
  assert.equal(instrument, '123')
  assert.deepEqual([...data], [at, 2, 84936, 4, -1, at, 2, 84936, 6, 0, at, 999999999, 84937, 3, 1])
  await assert.rejects(parse(raw.replace(',123,T,B', ',123,A,B'), options), /Only trades/)
  await assert.rejects(parse(raw.replace(',123,T,A', ',124,T,A'), options), /single instrument/)
  await assert.rejects(parse(raw), /Databento/)
  const tape = createTape()
  await tape.restore('NQ', { text: raw, ...options })
  const p = tape.series({ s: { base: 1, tape: { source: 'NQ' } }, now: () => at, symbol: 'MNQ' })
  assert.deepEqual(p.totals, { volume: 13, buy: 3, sell: 4, neutral: 6, trades: 3, delta: -1 })
})

test('BOM, CRLF, quoted commas, aliases, split timestamps, and repeated identical prints', async () => {
  const raw =
    '\ufeff"Date","Time","Price","Qty","Aggressor Side","Note"\r\n' +
    '2025-03-10,09:30:59,100,3,BID,"x ""y"", z"\r\n' +
    '2025-03-10,09:30:59,100.50,4,ASK,""\r\n'.repeat(2)
  const { data, contract } = await parse(raw)
  assert.equal(contract, undefined)
  assert.deepEqual([...data], [at, 0, 400, 3, -1, at, 0, 402, 4, 1, at, 0, 402, 4, 1])
  const tsv = 'datetime\tlast\tsize\tside\tticker\n2025-03-10 09:30:59\t123.75\t5.0\tS\t/MNQH25'
  assert.deepEqual([...(await parse(tsv, { symbol: 'MNQ' })).data], [at, 0, 495, 5, -1])
})

test('reject mixed contracts, invalid ticks, malformed rows, invalid sides, sizes and overflow', async () => {
  for (const [value, replacement] of [
    ['NQH5', 'MNQH5'],
    ['NQH5', 'NQM5'],
    ['NQH5', 'NQH5-NQM5'],
    ['NQH5', 'NQ.futures'],
    ['21234.25', '21234.250000000001'],
    ['21234.25', '21234.24'],
    ['21234.25', '0'],
    ['21234.25', '1e2'],
    ['BUY', 'N'],
    ['BUY', ''],
    [',2,', ',-1,'],
    [',2,', ',0,'],
    [',2,', ',1.25,'],
    [',2,', ',9007199254740991,'],
    ['BUY', '"BUY'],
    ['BUY', 'BUY,unknown'],
  ])
    await assert.rejects(parse(header + one + '\n' + one.replace(value, replacement)), /CSV line 3/)
  await assert.rejects(parse(header), /No trade rows/)
  await assert.rejects(parse('time,open,high,low,close,volume\n'), /Missing price/)
  await assert.rejects(parse('time,price,price,quantity,side\n'), /Duplicate/)
  await assert.rejects(parse(entry.text, { symbol: 'MES' }), /Select NQ/)
  await assert.rejects(parse(entry.text, { zone: 'Local' }), /time zone/)
  const both = header.trim() + ',raw_symbol\n' + one.replace('NQH5', 'NQ.v.0') + ','
  assert.equal((await parse(both + 'NQH5')).contract, 'NQH5')
  await assert.rejects(parse(both + 'MNQH5'), /Expected only NQ/)
  await assert.rejects(parse(header.trim() + ',contract\n' + one + ',NQM5'), /Conflicting/)
})

test('restore is read-only, save is atomic, failed replacement preserves the previous instrument', async () => {
  const writes = []
  let reject = false
  let changes = 0
  const tape = createTape({
    save: async (...args) => {
      if (reject) throw Error('Disk full')
      writes.push(args)
    },
  })
  const unsubscribe = tape.subscribe(() => changes++)
  await tape.restore('NQ', entry)
  assert.equal(writes.length, 0)
  assert.equal(tape.info('NQ').name, 'trades.csv')
  assert.equal(tape.info('NQ').text, undefined)
  await assert.rejects(tape.replace('MNQ', entry), /Expected only MNQ/)
  assert.equal(writes.length, 0)
  reject = true
  const replacement = { ...entry, name: 'another.csv', text: entry.text.replace('BUY', 'SELL') }
  await assert.rejects(tape.replace('NQ', replacement), /Disk full/)
  await assert.rejects(tape.replace('NQ', null), /Disk full/)
  const request = { s: { base: 1, tape: { source: 'NQ' } }, now: () => at, symbol: 'MNQ' }
  assert.equal(tape.series(request).totals.delta, 2)
  reject = false
  await tape.replace('NQ', replacement)
  assert.equal(tape.series(request).totals.delta, -2)
  assert.deepEqual(writes, [['NQ', replacement]])
  unsubscribe()
  await tape.replace('NQ', null)
  assert.equal(changes, 2)
  assert.equal(tape.info('NQ'), undefined)
  assert.deepEqual(tape.series(request).bars, [])
  assert.deepEqual(writes.at(-1), ['NQ', null])
})

test('blank lines allocate no trade slots and malformed or oversized replacements preserve the tape', async () => {
  const csv = '\n\r\n' + header + '  \n'.repeat(25000) + one + '\n\n'
  const { data } = await parse(csv)
  assert.equal(data.buffer.byteLength, 5 * Float64Array.BYTES_PER_ELEMENT)
  const writes = []
  const tape = createTape({ save: (...args) => writes.push(args) })
  await tape.restore('NQ', entry)
  const original = tape.signedTrades('NQ')
  await assert.rejects(tape.replace('NQ', { text: header + 'a'.repeat(16385) }), /16,384/)
  await assert.rejects(tape.replace('NQ', { text: header + 'x\n'.repeat(3_000_001) }), /3,000,000/)
  assert.equal(tape.signedTrades('NQ'), original)
  assert.deepEqual(writes, [])
})
