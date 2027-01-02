import test from 'node:test'
import assert from 'node:assert/strict'
import { timeline, series } from '../src/engine.js'
import {
  elapsedStep,
  nextDelay,
  nextUpdateIndex,
  playbackMode,
  secondCursor,
  switchPace,
  useSeconds,
} from '../src/replay-clock.js'

const leg = (rows) => Int32Array.from(rows.flatMap(([t, v]) => [t, v, v, v, v, 1]))
function fixture() {
  const data = {
    MNQ: leg([
      [0, 10000],
      [36, 11000],
      [53, 10500],
      [62, 10400],
      [64, 10600],
    ]),
    MES: leg([
      [0, 20000],
      [46, 19800],
      [63, 20600],
      [64, 20700],
    ]),
  }
  const sparse = { data, ...timeline(data, 1), base: 1 }
  const minutes = {
    MNQ: new Int32Array([0, 10000, 11000, 10000, 10500, 3, 60, 10400, 10600, 10400, 10600, 2]),
    MES: new Int32Array([0, 20000, 20000, 19800, 19800, 2, 60, 20600, 20700, 20600, 20700, 2]),
  }
  return [{ data: minutes, ...timeline(minutes, 60), base: 60 }, sparse]
}
test('real-time promotion starts at the displayed minute close, not the last sparse print', () => {
  const [minutes, seconds] = fixture()
  const { i, end } = secondCursor(minutes, seconds, 0)
  assert.equal(seconds.times[i], 53)
  assert.equal(end, 59)
  assert.equal(elapsedStep(seconds, i, 2.999, end), null)
  const { to, remainder } = elapsedStep(seconds, i, 3.125, end)
  assert.equal(seconds.times[to], 62)
  assert.equal(remainder, 0.125)
  assert.equal(series(seconds.data.MNQ, seconds.times[to], 60, 1)[0].volume, 1)
  assert.equal(series(seconds.data.MES, seconds.times[to], 60, 1)[0].time, 0)
  assert.equal(elapsedStep(seconds, to, 0.9), null)
  assert.equal(elapsedStep(seconds, to, 1).to, to + 1)
})
test('promotion falls back on a revised price, volume, missing leg, unpaired tail or break', () => {
  for (const name of ['MNQ', 'MES'])
    for (let offset = 1; offset < 6; offset++) {
      const [minutes, seconds] = fixture()
      minutes.data[name][offset]++
      assert.equal(secondCursor(minutes, seconds, 0), null)
    }
  const [minutes, seconds] = fixture()
  seconds.ends.add(3)
  assert.equal(secondCursor(minutes, seconds, 0), null)
  seconds.ends.clear()
  seconds.times[3] = 50
  assert.throws(() => secondCursor(minutes, seconds, 0), /ends early/)
  seconds.times[3] = 53
  seconds.data.MES = new Int32Array()
  assert.equal(secondCursor(minutes, seconds, 0), null)
  minutes.times[1] = 120
  assert.equal(secondCursor(minutes, seconds, 0), null)
})
test('no change to minute-only, fast, bar-by-bar or closing playback', () => {
  const [minutes] = fixture()
  const s = { i: 0, speed: 2, active: 'MNQ', realTime: true, base: 60 }
  assert.ok(useSeconds(s, minutes))
  assert.ok(useSeconds({ ...s, active: 'MES' }, minutes))
  for (const extra of [
    { active: 'NQ' },
    { active: 'EURUSD' },
    { active: 'BTCUSDT' },
    { i: 1 },
    { realTime: false },
    { speed: 25 },
    { base: 1 },
  ]) {
    assert.equal(useSeconds({ ...s, ...extra }, minutes), false)
  }
  assert.equal(nextDelay(minutes, 0), 60)
  assert.equal(elapsedStep(minutes, 0, 59.9), null)
  assert.deepEqual(elapsedStep(minutes, 0, 60.125), { to: 1, remainder: 0.125 })
})
test('a session break waits one step and never incurs overnight time debt', () => {
  const tape = { times: [0, 86400, 86460], base: 60, ends: new Set([0]) }
  assert.equal(nextDelay(tape, 0), 60)
  assert.equal(elapsedStep(tape, 0, 59), null)
  assert.deepEqual(elapsedStep(tape, 0, 70), { to: 1, remainder: 0 })
})
test('separate speeds prevent 100× elapsed replay from turning into 100 bars per second', () => {
  const a = { speed: 100, realTime: true }
  switchPace(a, 'bars')
  assert.equal(a.speed, 2)
  assert.equal(a.realTime, false)
  a.speed = 5
  switchPace(a, 'clock')
  assert.equal(a.speed, 100)
  assert.equal(a.realTime, true)
  switchPace(a, 'bars')
  assert.equal(a.speed, 5)
})

test('update mode advances through sparse active records, preserving same-price volume', () => {
  const data = {
    MNQ: leg([
      [33, 1641400],
      [50, 1641475],
      [56, 1641550],
      [57, 1641550],
      [61, 1641600],
    ]),
    MES: leg([
      [33, 476675],
      [37, 476675],
      [52, 476675],
      [57, 476700],
      [61, 476750],
    ]),
  }
  const tape = { data, ...timeline(data, 1) }
  tape.breaks = Int32Array.from(tape.ends)
  const next = (at, symbol, traded) =>
    tape.times[nextUpdateIndex(tape, Array.from(tape.times).indexOf(at), symbol, traded)]
  assert.equal(next(33, 'MNQ'), 50)
  assert.equal(next(37, 'MNQ'), 50)
  assert.equal(next(50, 'MNQ'), 56)
  assert.equal(next(56, 'MNQ'), 57)
  assert.equal(next(50, 'MNQ', 'MES'), 52)
  assert.equal(next(33, 'MES'), 37)
  assert.equal(next(61, 'MNQ'), 61)
})
test('an update cannot look across closing prints or jump a data boundary', () => {
  const data = {
    MNQ: leg([
      [0, 100],
      [20, 110],
      [1000, 120],
      [1005, 125],
    ]),
    MES: leg([
      [0, 50],
      [9, 49],
      [1000, 52],
      [1005, 53],
    ]),
  }
  const tape = { data, ...timeline(data, 1) }
  tape.breaks = Int32Array.from(tape.ends)
  assert.deepEqual([...tape.times], [0, 9, 1000, 1005])
  assert.equal(nextUpdateIndex(tape, 0, 'MNQ'), 1)
  assert.equal(nextUpdateIndex(tape, 1, 'MNQ'), 2)
  assert.equal(nextUpdateIndex(tape, 2, 'MNQ'), 3)
})
test('update speed is independent and only offered for existing 1s micro futures', () => {
  const s = { active: 'MNQ', base: 1, speed: 5, realTime: true }
  switchPace(s, 'updates')
  assert.equal(playbackMode(s), 'updates')
  assert.equal(s.speed, 1)
  s.speed = 10
  switchPace(s, 'bars')
  assert.equal(s.speed, 2)
  switchPace(s, 'clock')
  assert.equal(s.speed, 5)
  switchPace(s, 'updates')
  assert.equal(s.speed, 10)
  for (const other of [{ active: 'NQ' }, { active: 'EURUSD' }, { base: 60 }]) {
    const bad = { ...s, ...other }
    assert.equal(playbackMode(bad), 'clock')
    assert.throws(() => switchPace(bad, 'updates'), /one-second/)
  }
})
