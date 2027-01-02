// These are mechanical OHLC(V) definitions. A bar can qualify during preview,
// but only the tape can commit it. Pivot indices measure elapsed time only.
const swing = { period: 3, max: 50 }
const pulse = { histogram: true, levels: [0] }
const zoneLines = { overlay: true, lines: ['Upper', 'Midpoint', 'Lower'] }
const wings = 'Length sets the number of bars on each side of a strict swing.'
const direction = 'Positive is bullish, negative bearish.'
const edge = (bar, d) => (d > 0 ? bar.high : bar.low)
const width = (bar) => bar.high - bar.low
const midpoint = (z) => (z.high + z.low) / 2
const bounds = (z) => (z ? [z.high, midpoint(z), z.low] : NaN)
const sign = (bar) => Math.sign(bar.close - bar.open)
const pair = (high, low) => (Number.isFinite(high) || Number.isFinite(low) ? [high, low] : NaN)
const beyond = (price, reference, d) => d * (price - reference) > 0
const failed = (z, b) => beyond(b.close, edge(z, -z.d), -z.d)
const touches = (b, z) => b.high >= z.low && b.low <= z.high
const zone = (low, high, d, i) => ({ low, high, d, i })
const intersect = (a, b) => {
  const low = Math.max(a.low, b.low)
  const high = Math.min(a.high, b.high)
  return high > low ? zone(low, high, b.d, Math.max(a.i, b.i)) : null
}

// All baselines exclude the candidate. A large bar cannot raise its own test.
function priorATR(t, n = 14) {
  return t.rma('atr', t.tr(1), n)
}

function priorRange(t, n) {
  return { high: t.highest('ceiling', t.b(1).high, n), low: t.lowest('floor', t.b(1).low, n) }
}

function confirmed(t, n, d) {
  if (t.i < n * 2) return null
  const p = edge(t.b(n), d)
  for (let k = 0; k <= 2 * n; k++) {
    if (k !== n && !beyond(p, edge(t.b(k), d), d)) return null
  }
  return { p, d, i: t.i - n, high: t.b(n).high, low: t.b(n).low }
}

// Use the swing known going INTO this bar for a close-through. A level can
// only break once, even when price subsequently recrosses it.
function structure(t, n, key = 'structure') {
  const old = t.prev(key, { bias: 0 })
  const b = t.b()
  const top = confirmed(t, n, 1)
  const bottom = confirmed(t, n, -1)
  const broken =
    old.h && !old.h.spent && b.close > old.h.p
      ? old.h
      : old.l && !old.l.spent && b.close < old.l.p
        ? old.l
        : null
  const d = broken?.d ?? 0
  const h = top || (d === 1 ? { ...old.h, spent: true } : old.h)
  const l = bottom || (d === -1 ? { ...old.l, spent: true } : old.l)
  const bias = d || old.bias
  let guard = old.guard
  if (guard && (beyond(b.close, guard.p, -old.bias) || bias !== old.bias)) guard = null
  if (d) {
    const next = d > 0 ? l : h
    if (next && !next.spent && (!guard || beyond(next.p, guard.p, d))) guard = next
  }
  t.put(key, { h, l, bias, guard })
  return { d, broken, bias, guard, old, top, bottom, h, l }
}

// Alternating confirmed turns. A wider same-side extreme extends only the
// current leg. Outside bars qualifying both ways have unknowable ordering.
function legs(t, n) {
  const last = t.prev('legs', [])
  // Volume through the pivot candle only, excluding its confirming shoulder.
  const cum = t.put('cum', t.prev('cum', 0) + (t.b(n).volume > 0 ? t.b(n).volume : 0))
  const h = confirmed(t, n, 1),
    l = confirmed(t, n, -1)
  const turn = h && l ? null : h || l
  let points = last
  if (turn && (!last.length || beyond(turn.p, last[0].p, turn.d))) {
    points = [{ ...turn, cum }, ...last.slice(last[0]?.d === turn.d ? 1 : 0, 7)]
  }
  t.put('legs', points)
  return { points, changed: points !== last }
}

function displacement(bar, atr) {
  const body = bar.close - bar.open
  return atr > 0 && Math.abs(body) >= Math.max(atr, width(bar) * 0.65) ? body / atr : 0
}

// Wick beyond a fixed boundary, close strictly back in. Omit two-sided raids.
function raid(b, r) {
  if (!(b.close > r.low && b.close < r.high)) return 0
  return Number(b.low < r.low) - Number(b.high > r.high)
}

const marketStructure = [
  {
    id: 'bos',
    name: 'Break of Structure',
    alias: 'BOS SMC',
    ...swing,
    ...pulse,
    help:
      'First close through the latest swing in the established direction. The initial break seeds direction and is counted. ' +
      direction +
      ' ' +
      wings,
    calc(t, n) {
      const { d, old } = structure(t, n)
      return t.i < 2 * n ? NaN : !old.bias || old.bias === d ? d : 0
    },
  },
  {
    id: 'choch',
    name: 'Change of Character',
    alias: 'CHoCH SMC',
    ...swing,
    ...pulse,
    help:
      'First close through a swing against the previous break direction. Wicks do not flip the bias. ' +
      direction +
      ' ' +
      wings,
    calc(t, n) {
      const { d, old } = structure(t, n)
      return t.i < 2 * n ? NaN : old.bias === -d ? d : 0
    },
  },
  {
    id: 'mss',
    name: 'Market Structure Shift',
    alias: 'MSS ICT',
    ...swing,
    ...pulse,
    help:
      'After a one-sided raid and reclaim of the prior 5-bar range, a close through an opposite swing within 10 bars. Body must cover 65% of the bar and at least one prior ATR(14). ' +
      direction +
      ' ' +
      wings,
    calc(t, n) {
      const { d } = structure(t, n)
      const b = t.b()
      const side = raid(b, priorRange(t, 5))
      const impulse = displacement(b, priorATR(t))
      const setup = t.prev('setup', null)
      const live = setup && t.i - setup.i <= 10 && !beyond(b.close, setup.stop, -setup.d)
      const crossed = live && d === setup.d
      t.put(
        'setup',
        side ? { i: t.i, d: side, stop: edge(b, -side) } : live && !crossed ? setup : null,
      )
      return t.i < Math.max(14, 2 * n) ? NaN : crossed && impulse * d > 0 ? d : 0
    },
  },
  {
    id: 'dow',
    name: 'Dow Swing Structure',
    alias: 'HH HL LH LL',
    ...swing,
    lines: ['High step', 'Low step'],
    levels: [0],
    help:
      'Each confirmed high and low compared with the previous one of its kind. +1 means higher, −1 lower. Matching signs show a trend, opposite signs expansion or compression. ' +
      wings,
    calc(t, n) {
      const { top, bottom, old } = structure(t, n)
      const high = t.put('highStep', top && old.h ? Math.sign(top.p - old.h.p) : t.prev('highStep'))
      const low = t.put(
        'lowStep',
        bottom && old.l ? Math.sign(bottom.p - old.l.p) : t.prev('lowStep'),
      )
      return pair(high, low)
    },
  },
  {
    id: 'protected',
    name: 'Protected High or Low',
    alias: 'SMC invalidation',
    ...swing,
    overlay: true,
    help:
      'A swing break protects the latest unbroken opposite turn. Trails only on further breaks and expires on a close through it. ' +
      wings,
    calc(t, n) {
      return structure(t, n).guard?.p ?? NaN
    },
  },
  {
    id: 'alignment',
    name: 'Internal and External Structure',
    alias: 'SMC bias',
    ...swing,
    ...pulse,
    help: 'Break direction at two scales. External swings carry two votes, internal swings one. ±3 means agreement, ±1 a pullback against the larger trend. External shoulders are 3× length.',
    calc(t, n) {
      const a = structure(t, n, 'inner'),
        b = structure(t, 3 * n, 'outer')
      return a.bias && b.bias ? a.bias + 2 * b.bias : NaN
    },
  },
  {
    id: 'retest',
    name: 'Structure Retest Confirmation',
    alias: 'Support resistance flip',
    ...swing,
    ...pulse,
    help:
      'First defended touch of a broken swing, then a later close through the retest candle in the break direction. Expires 20 bars after the break or on a close back to the level. ' +
      direction +
      ' ' +
      wings,
    calc(t, n) {
      const { broken } = structure(t, n)
      const test = t.prev('test', null),
        b = t.b()
      const live = test && t.i - test.i <= 20 && beyond(b.close, test.p, test.d)
      const hit = live && test.trigger != null && beyond(b.close, test.trigger, test.d)
      let pending = live && !hit ? test : null
      if (pending && pending.trigger == null && b.low <= test.p && b.high >= test.p)
        pending = { ...test, trigger: edge(b, test.d) }
      t.put('test', broken ? { ...broken, i: t.i } : pending)
      return t.i < 2 * n ? NaN : hit ? test.d : 0
    },
  },
  {
    id: 'trap',
    name: 'Failed Structure Break',
    alias: 'Bull trap bear trap',
    ...swing,
    ...pulse,
    help:
      'A swing break by close followed within three bars by a close back across that level. +1 traps sellers, −1 traps buyers. ' +
      wings,
    calc(t, n) {
      const { broken } = structure(t, n)
      const ref = t.prev('ref', null)
      const live = ref && t.i - ref.i <= 3
      const trapped = live && beyond(t.b().close, ref.p, -ref.d)
      t.put('ref', broken ? { ...broken, i: t.i } : live && !trapped ? ref : null)
      return t.i < 2 * n ? NaN : trapped ? -ref.d : 0
    },
  },
  {
    id: 'acceptance',
    name: 'Breakout Acceptance',
    ...swing,
    levels: [0, 50, 100],
    help:
      'Percent of chart volume closing beyond the latest broken swing, from the break through the next 10 bars. A new break restarts the sample. ' +
      wings,
    calc(t, n) {
      const { broken } = structure(t, n)
      const b = t.b()
      const ref = broken ? { ...broken, i: t.i, accepted: 0, total: 0 } : t.prev('ref', null)
      const live = ref && t.i - ref.i <= 10 && b.volume >= 0
      const sample = t.put(
        'ref',
        live
          ? {
              ...ref,
              total: ref.total + b.volume,
              accepted: ref.accepted + (beyond(b.close, ref.p, ref.d) ? b.volume : 0),
            }
          : null,
      )
      return sample?.total > 0 ? (100 * sample.accepted) / sample.total : NaN
    },
  },
  {
    id: 'retracement',
    name: 'Swing Retracement Depth',
    ...swing,
    levels: [50, 100],
    help:
      'Length of the latest confirmed leg as a percent of the preceding leg. Above 100 means it took out the prior origin. ' +
      wings,
    calc(t, n) {
      const [a, b, c] = legs(t, n).points
      return c ? 100 * Math.abs((a.p - b.p) / (c.p - b.p)) : NaN
    },
  },
  {
    id: 'premium-discount',
    name: 'Premium and Discount',
    alias: 'ICT dealing range equilibrium',
    ...swing,
    overlay: true,
    lines: ['Range high', 'Equilibrium', 'Range low'],
    help:
      'Latest confirmed alternating swing leg. Above equilibrium is premium, below is discount. Levels stay fixed until a new turn or a confirmed extension. ' +
      wings,
    calc(t, n) {
      const [a, b] = legs(t, n).points
      return b ? [Math.max(a.p, b.p), (a.p + b.p) / 2, Math.min(a.p, b.p)] : NaN
    },
  },
  {
    id: 'ote',
    name: 'Optimal Trade Entry',
    alias: 'OTE ICT',
    ...swing,
    overlay: true,
    lines: ['62%', '70.5%', '79%'],
    help:
      'Retracements from the post-break extreme to the opposite swing. Freeze on first return to 62% of the prior leg. Reset on a new break or close past the origin. ' +
      wings,
    calc(t, n) {
      const { d, h, l } = structure(t, n)
      const origin = d > 0 ? l : h
      const b = t.b()
      let s = t.prev('move', null)
      if (d)
        s =
          origin && !origin.spent && beyond(b.close, origin.p, d)
            ? { d, start: origin.p, end: edge(b, d) }
            : null
      else if (s && beyond(b.close, s.start, -s.d)) s = null
      else if (s && !s.locked) {
        const threshold = s.end + 0.62 * (s.start - s.end)
        if (!beyond(edge(b, -s.d), threshold, s.d)) s = { ...s, locked: true }
        else s = { ...s, end: s.d > 0 ? Math.max(b.high, s.end) : Math.min(b.low, s.end) }
      }
      t.put('move', s)
      return s ? [0.62, 0.705, 0.79].map((r) => s.end + r * (s.start - s.end)) : NaN
    },
  },
  {
    id: 'liquidity-risk',
    name: 'Liquidity Reward to Risk',
    alias: 'SMC draw on liquidity R multiple',
    ...swing,
    histogram: true,
    levels: [-2, -1, 0, 1, 2],
    help:
      'Distance from close to the nearest unpierced swing in the break direction divided by distance to the protected swing. Tracks 64 active levels. Positive for upside, negative for downside. ' +
      wings,
    calc(t, n) {
      const { bias, guard } = structure(t, n)
      const { live } = book(t, n)
      const price = t.b().close
      const target = nearest(live, price)[bias > 0 ? 0 : 1]
      const risk = guard && bias * (price - guard.p)
      return risk > 0 ? (target - price) / risk : NaN
    },
  },
]

// Candidate liquidity is inferred from price, never a count of actual orders.
// Identical prices share one target. A wick through a price retires it.
function book(t, n) {
  const b = t.b()
  const live = []
  let runs = 0
  for (const point of t.prev('book', [])) {
    if (beyond(edge(b, point.d), point.p, point.d)) {
      if (beyond(b.close, point.p, point.d)) runs += point.d
    } else live.push(point)
  }
  for (const d of [1, -1]) {
    const next = confirmed(t, n, d)
    if (next && !live.some((x) => x.d === d && x.p === next.p)) live.push(next)
  }
  return { runs, live: t.put('book', live.slice(-64)) }
}

function nearest(list, price) {
  let high = NaN,
    low = NaN
  for (const { p, d } of list) {
    if (d > 0 && p >= price && (Number.isNaN(high) || p < high)) high = p
    if (d < 0 && p <= price && (Number.isNaN(low) || p > low)) low = p
  }
  return [high, low]
}

const liquidity = [
  {
    id: 'pools',
    name: 'Equal High and Low Liquidity Pools',
    alias: 'EQH EQL ICT',
    ...swing,
    overlay: true,
    lines: ['Equal highs', 'Equal lows'],
    help:
      'Two consecutive same-side swings within 0.15 prior ATR(14). Plot the nearest outer edge on each side until pierced. Keeps 24 pools. ' +
      wings,
    calc(t, n) {
      const { top, bottom, old } = structure(t, n)
      const atr = priorATR(t)
      const b = t.b()
      const list = t.prev('pools', []).filter((x) => !beyond(edge(b, x.d), x.p, x.d))
      // Compare only bars between the turns. A plateau that pierced the
      // earlier level may never have become a strict swing in its own right.
      const delayed = t.i >= n ? t.b(n) : b
      const middle = t.prev('middle', delayed)
      for (const [a, prev] of [
        [top, old.h],
        [bottom, old.l],
      ]) {
        if (!a || !prev || !(atr > 0) || Math.abs(a.p - prev.p) > 0.15 * atr) continue
        const outer = beyond(a.p, prev.p, a.d) ? a : prev
        if (
          !beyond(edge(middle, a.d), outer.p, a.d) &&
          !list.some((x) => x.d === outer.d && x.p === outer.p)
        )
          list.push(outer)
      }
      t.put('middle', {
        high: top ? top.p : Math.max(middle.high, delayed.high),
        low: bottom ? bottom.p : Math.min(middle.low, delayed.low),
      })
      return pair(...nearest(t.put('pools', list.slice(-24)), b.close))
    },
  },
  {
    id: 'targets',
    name: 'Resting Liquidity Targets',
    alias: 'Buy side sell side BSL SSL',
    ...swing,
    overlay: true,
    lines: ['Buy side', 'Sell side'],
    help:
      'Nearest unpierced swing high and low among up to 64 active prices. These are potential stop locations inferred from price. ' +
      wings,
    calc(t, n) {
      return pair(...nearest(book(t, n).live, t.b().close))
    },
  },
  {
    id: 'density',
    name: 'Liquidity Concentration',
    ...swing,
    lines: ['Above', 'Below'],
    levels: [0],
    help:
      'Number of distinct unpierced swing highs above and lows below the close within two prior ATR(14). Keeps up to 64 active levels. ' +
      wings,
    calc(t, n) {
      const { live } = book(t, n)
      const atr = priorATR(t)
      let up = 0,
        down = 0
      for (const x of live) {
        const distance = (x.p - t.b().close) * x.d
        if (distance > 0 && distance <= 2 * atr) x.d > 0 ? up++ : down++
      }
      return t.i < 2 * n || !(atr > 0) ? NaN : [up, down]
    },
  },
  {
    id: 'run',
    name: 'Liquidity Run',
    ...swing,
    ...pulse,
    help:
      'Count distinct intact swing levels first cleared by wick and close on this bar. Positive takes highs, negative takes lows. Tracks up to 64 active levels. ' +
      wings,
    calc(t, n) {
      const { runs } = book(t, n)
      return t.i < 2 * n ? NaN : runs
    },
  },
  {
    id: 'inducement',
    name: 'Inducement Confirmation',
    alias: 'IDM SMC',
    period: 5,
    min: 3,
    max: 50,
    ...pulse,
    help:
      'While the protected swing holds, reclaim a later internal pullback (2-bar shoulders), then close past the raid bar in trend direction within three bars. Length sets external shoulders. ' +
      direction,
    calc(t, n) {
      const { bias, guard, d } = structure(t, n)
      const inner = structure(t, 2, 'inner')
      const b = t.b()
      const ref = bias > 0 ? inner.old.l : inner.old.h
      const old = t.prev('induced', null)
      const holds = guard && beyond(edge(b, -bias), guard.p, bias)
      const live =
        holds &&
        old &&
        old.d === bias &&
        t.i - old.i <= 3 &&
        !beyond(edge(b, -bias), old.stop, -bias)
      const hit = live && beyond(b.close, old.trigger, bias)
      const grab =
        holds &&
        ref &&
        ref.i > guard.i &&
        !ref.spent &&
        beyond(ref.p, guard.p, bias) &&
        beyond(edge(b, -bias), ref.p, -bias) &&
        beyond(b.close, ref.p, bias)
      t.put(
        'induced',
        grab
          ? { d: bias, i: t.i, trigger: edge(b, bias), stop: edge(b, -bias) }
          : live && !hit && !d
            ? old
            : null,
      )
      return t.i < 2 * n ? NaN : hit ? bias : 0
    },
  },
  {
    id: 'resistance',
    name: 'Price Path Congestion',
    alias: 'High low resistance liquidity',
    period: 30,
    lines: ['Path up', 'Path down'],
    levels: [0],
    help: 'How often did price trade through the next ATR above or below the close? Sum prior candle overlap with each path in ATR(14) units. Lower readings mean less recent congestion.',
    calc(t, n) {
      const atr = priorATR(t)
      if (t.i < n || !(atr > 0)) return NaN
      const p = t.b().close
      let up = 0,
        down = 0
      for (let k = 1; k <= n; k++) {
        const { high, low } = t.b(k)
        up += Math.max(0, Math.min(p + atr, high) - Math.max(p, low))
        down += Math.max(0, Math.min(p, high) - Math.max(p - atr, low))
      }
      return [up / atr, down / atr]
    },
  },
  {
    id: 'displacement',
    name: 'Displacement',
    alias: 'ICT impulse',
    period: 14,
    histogram: true,
    levels: [-1, 0, 1],
    help: 'Signed body size in prior Wilder ATRs. Requires at least one ATR and a body covering 65% of the candle. Other bars read zero.',
    calc(t, n) {
      const atr = priorATR(t, n)
      return atr > 0 ? displacement(t.b(), atr) : NaN
    },
  },
  {
    id: 'retention',
    name: 'Displacement Retention',
    period: 5,
    levels: [0, 50, 100],
    help: 'Percent of the impulse body still held after the selected number of bars. 100 is the impulse close, 0 its open. Holds the last reading. Uses prior ATR(14) and a 65% body.',
    calc(t, n) {
      const atr = priorATR(t)
      const prior = t.lag('threshold', atr, n)
      const b = t.b(n)
      const retained = displacement(b, prior)
        ? (100 * (t.b().close - b.open)) / (b.close - b.open)
        : NaN
      return t.put('last', Number.isFinite(retained) ? retained : t.prev('last'))
    },
  },
  {
    id: 'power-three',
    name: 'Power of Three',
    alias: 'PO3 AMD accumulation manipulation distribution',
    period: 12,
    min: 4,
    ...pulse,
    help:
      'A range no wider than four prior ATR(14) over the selected bars, a one-sided raid closing inside, then a close through the opposite boundary within one range length. A close past the raid cancels. ' +
      direction,
    calc(t, n) {
      const range = priorRange(t, n)
      const atr = priorATR(t)
      const b = t.b()
      const d = width(range) <= 4 * atr ? raid(b, range) : 0
      const setup = t.prev('amd', null)
      const live = setup && t.i - setup.i <= n && !beyond(b.close, setup.stop, -setup.d)
      const hit = live && beyond(b.close, setup.target, setup.d)
      t.put(
        'amd',
        hit
          ? null
          : live
            ? setup
            : d
              ? { d, i: t.i, target: edge(range, d), stop: edge(b, -d) }
              : null,
      )
      return t.i < Math.max(n, 14) ? NaN : hit ? setup.d : 0
    },
  },
]

// A three-candle separation is an input to subsequent events, not a plotted
// FVG. Inversion uses a close, while outstanding width uses actual extremes.
function gap(t) {
  const b = t.b(),
    a = t.b(2)
  return b.low > a.high
    ? zone(a.high, b.low, 1, t.i)
    : b.high < a.low
      ? zone(b.high, a.low, -1, t.i)
      : null
}

function active(t, key, next, n) {
  const z = next || t.prev(key, null)
  return t.put(key, z && t.i - z.i <= n && !failed(z, t.b()) ? z : null)
}

function gaps(t, n) {
  const b = t.b()
  const fresh = gap(t)
  const open = []
  let reaction = 0,
    up = 0,
    down = 0
  for (const z of t.prev('gaps', [])) {
    if (t.i - z.i > n) continue
    const tip = edge(b, -z.d)
    if (!beyond(tip, edge(z, -z.d), z.d)) continue
    const tested = !beyond(tip, z.center, z.d)
    if (!z.tested && tested && beyond(b.close, z.near, z.d)) reaction += z.d
    if (beyond(edge(z, z.d), tip, z.d)) {
      open.push({ ...z, tested: z.tested || tested, ...(z.d > 0 ? { high: tip } : { low: tip }) })
    } else open.push(z)
  }
  if (fresh) open.push({ ...fresh, center: midpoint(fresh), near: edge(fresh, fresh.d) })
  for (const z of t.put('gaps', open.slice(-32))) {
    if (z.d > 0) up += width(z)
    else down += width(z)
  }
  return { reaction, up, down }
}

const imbalances = [
  {
    id: 'ifvg',
    name: 'Inversion Fair Value Gap',
    alias: 'IFVG ICT',
    period: 40,
    ...zoneLines,
    help: 'A close through the far edge of a three-bar gap flips its role. Plot the newest inversion until a close back across it. Length limits both the wait for inversion and zone life.',
    calc(t, n) {
      const fresh = gap(t)
      let inverse = null
      const open = []
      for (const z of t.prev('open', [])) {
        if (t.i - z.i > n) continue
        if (failed(z, t.b())) inverse = zone(z.low, z.high, -z.d, t.i)
        else open.push(z)
      }
      if (fresh) open.push(fresh)
      t.put('open', open)
      return bounds(active(t, 'inverse', inverse, n))
    },
  },
  {
    id: 'bpr',
    name: 'Balanced Price Range',
    alias: 'BPR ICT',
    period: 20,
    ...zoneLines,
    help: 'Overlap of opposing three-bar gaps within the selected number of bars, even if the earlier gap filled. Newest pair wins. Ends on a close through the far edge of the overlap or after the same length.',
    calc(t, n) {
      const fresh = gap(t)
      const list = t.prev('recent', []).filter((z) => t.i - z.i <= n)
      let overlap = null
      if (fresh) {
        for (let k = list.length - 1; k >= 0 && !overlap; k--) {
          if (list[k].d !== fresh.d) overlap = intersect(list[k], fresh)
        }
        list.push(fresh)
      }
      t.put('recent', list)
      return bounds(active(t, 'overlap', overlap, n))
    },
  },
  {
    id: 'volume-imbalance',
    name: 'Volume Imbalance Zone',
    alias: 'ICT VI body gap',
    period: 20,
    ...zoneLines,
    help: 'Adjacent real bodies leave space while candle ranges overlap. Uses price only. The latest zone expires after the selected bars or a full wick fill.',
    calc(t, n) {
      const b = t.b(),
        a = t.b(1)
      const high = Math.max(a.open, a.close),
        low = Math.min(a.open, a.close)
      const up = Math.min(b.open, b.close),
        down = Math.max(b.open, b.close)
      let z = t.prev('vi', null)
      if (z && (t.i - z.i > n || !beyond(edge(b, -z.d), edge(z, -z.d), z.d))) z = null
      if (touches(b, a)) {
        if (up > high) z = zone(high, up, 1, t.i)
        if (down < low) z = zone(down, low, -1, t.i)
      }
      return bounds(t.put('vi', z))
    },
  },
  {
    id: 'gap-inventory',
    name: 'Unfilled Imbalance Inventory',
    alias: 'BISI SIBI',
    period: 40,
    lines: ['Bullish points', 'Bearish points'],
    levels: [0],
    help: 'Sum remaining three-bar gap widths by direction within the lookback. Wicks reduce each gap independently, including overlapping zones. Tracks the latest 32 open gaps.',
    calc(t, n) {
      const { up, down } = gaps(t, n)
      return t.i < 2 ? NaN : [up, down]
    },
  },
  {
    id: 'ce',
    name: 'Consequent Encroachment Rejection',
    alias: 'CE ICT',
    period: 40,
    ...pulse,
    help:
      'First midpoint touch of a three-bar gap must close back beyond the near edge without fully filling it. Net count on the bar across up to 32 live gaps within the lookback. ' +
      direction,
    calc(t, n) {
      const { reaction } = gaps(t, n)
      return t.i < 2 ? NaN : reaction
    },
  },
  {
    id: 'void',
    name: 'Liquidity Void',
    alias: 'ICT repricing',
    period: 30,
    ...zoneLines,
    help: 'Envelope of consecutive same-direction three-bar gaps with both middle candles moving that way. Includes the candle between gaps. Retires on a full wick retracement or after the selected bars.',
    calc(t, n) {
      const a = t.prev('lastGap', null),
        b = t.put('lastGap', gap(t))
      let z = t.prev('void', null)
      if (z && (t.i - z.i > n || !beyond(edge(t.b(), -z.d), edge(z, -z.d), z.d))) z = null
      if (a && b && a.d === b.d && sign(t.b(2)) === b.d && sign(t.b(1)) === b.d)
        z = zone(Math.min(a.low, b.low), Math.max(a.high, b.high), b.d, t.i)
      return bounds(t.put('void', z))
    },
  },
]

// Full-range block, first established at the break close. An opposing
// candle already invalidated before the break cannot be its origin.
function orderBlock(t, n) {
  const { d } = structure(t, n)
  const b = t.b()
  const impulse = displacement(b, priorATR(t))
  const prior = t.prev('block', null)
  const old = prior && t.i - prior.i <= 50 ? prior : null
  let fresh = null
  if (d * impulse > 0) {
    for (let k = 1; k <= 8; k++) {
      const a = t.b(k)
      if (sign(a) !== -d) continue
      if (!beyond(b.close, edge(a, d), d)) break
      fresh = zone(a.low, a.high, d, t.i)
      for (let j = k - 1; j > 0; j--) {
        if (failed(fresh, t.b(j))) {
          fresh = null
          break
        }
      }
      break
    }
  }
  const flipped = old && failed(old, b) ? zone(old.low, old.high, -old.d, t.i) : null
  const block = t.put('block', fresh || (flipped ? null : old))
  return { fresh, old, block, flipped, impulse }
}

function breaker(t, n) {
  return active(t, 'breaker', orderBlock(t, n).flipped, 50)
}

const obHelp =
  'A swing break with a body ≥1 prior ATR(14) and ≥65% of range confirms the last opposite candle within 8 bars. '
const blocks = [
  {
    id: 'order-block',
    name: 'Order Block',
    alias: 'OB ICT mean threshold',
    ...swing,
    overlay: true,
    lines: ['Upper', 'Mean threshold', 'Lower'],
    help:
      obHelp +
      'Close must clear that candle. Show its full range for 50 bars or until a close through the far edge. ' +
      wings,
    calc(t, n) {
      return bounds(orderBlock(t, n).block)
    },
  },
  {
    id: 'mitigation-depth',
    name: 'Order Block Mitigation Depth',
    ...swing,
    levels: [0, 50, 100],
    help:
      'Deepest wick penetration of the latest displacement order block over its 50-bar life. 0% is untouched, 50% the mean threshold, 100% a full fill. A close through cancels. ' +
      wings,
    calc(t, n) {
      const { block: z, fresh } = orderBlock(t, n)
      const depth = z ? ((edge(z, z.d) - edge(t.b(), -z.d)) * z.d) / width(z) : NaN
      return t.put(
        'depth',
        !z ? NaN : fresh ? 0 : Math.max(t.prev('depth', 0), Math.min(100, 100 * depth)),
      )
    },
  },
  {
    id: 'breaker',
    name: 'Breaker Block',
    alias: 'ICT failed order block',
    ...swing,
    ...zoneLines,
    help:
      'A close through a displacement order block within 50 bars flips support to resistance or vice versa. Latest flip remains for 50 bars or until a close through the opposite edge. ' +
      wings,
    calc(t, n) {
      return bounds(breaker(t, n))
    },
  },
  {
    id: 'unicorn',
    name: 'Unicorn Zone',
    alias: 'ICT breaker imbalance',
    ...swing,
    ...zoneLines,
    help:
      'Overlap of a live breaker block and a new three-bar gap in the breaker direction. Both must remain valid by close. Ends with the breaker after at most 50 bars. ' +
      wings,
    calc(t, n) {
      const z = breaker(t, n)
      const g = gap(t)
      const overlap = z && g && z.d === g.d ? intersect(z, g) : null
      let ref = t.prev('unicorn', null)
      if (!z || ref?.parent !== z.i || failed(ref, t.b())) ref = null
      if (overlap) ref = { ...overlap, parent: z.i }
      return bounds(t.put('unicorn', ref))
    },
  },
  {
    id: 'mitigation-block',
    name: 'Mitigation Block',
    alias: 'ICT failure swing',
    ...swing,
    ...zoneLines,
    help:
      'A lower high then a close below the intervening low, or higher low then a close above the high. Mark the broken turn candle for up to 50 bars or until price closes through it. ' +
      wings,
    calc(t, n) {
      const { top, bottom, old, d, broken } = structure(t, n)
      const candidate = t.prev('failure', null)
      const next =
        candidate && candidate.d === d && broken.i === candidate.turn
          ? zone(candidate.low, candidate.high, d, t.i)
          : null
      let pending = d ? null : candidate
      if (top || bottom) {
        pending = null
        const ref = top ? old.l : old.h
        const base = top ? old.h : old.l
        const side = top ? -1 : 1
        const turn = top || bottom
        if (
          !(top && bottom) &&
          ref &&
          ref.high > ref.low &&
          base &&
          !ref.spent &&
          base.i < ref.i &&
          beyond(turn.p, base.p, side) &&
          !d
        ) {
          pending = { low: ref.low, high: ref.high, d: side, turn: ref.i }
        }
      }
      t.put('failure', pending)
      return bounds(active(t, 'mitigation', next, 50))
    },
  },
  {
    id: 'rejection-block',
    name: 'Rejection Block',
    alias: 'ICT wick zone',
    period: 10,
    ...zoneLines,
    help: 'A new lookback extreme with at least half the bar in its rejecting wick. A close past the opposite candle edge within three bars confirms the wick zone. Expires on a close through or after 50 bars.',
    calc(t, n) {
      const r = priorRange(t, n),
        b = t.b()
      const a = t.prev('tail', null)
      const valid = a && t.i - a.i <= 3 && !failed(a, b)
      const hit = valid && beyond(b.close, a.trigger, a.d)
      const high = Math.max(b.open, b.close),
        low = Math.min(b.open, b.close)
      const up = b.low < r.low && low - b.low >= width(b) / 2
      const down = b.high > r.high && b.high - high >= width(b) / 2
      const d = Number(up) - Number(down)
      const z = d > 0 ? zone(b.low, low, d, t.i) : zone(high, b.high, d, t.i)
      t.put('tail', width(b) > 0 && d ? { ...z, trigger: edge(b, d) } : valid && !hit ? a : null)
      return bounds(active(t, 'rejection', hit ? { ...a, i: t.i } : null, 50))
    },
  },
  {
    id: 'propulsion',
    name: 'Propulsion Block',
    alias: 'ICT continuation',
    ...swing,
    ...zoneLines,
    help:
      'An opposite candle tests a live order block. The next bar needs a 65% body ≥1 prior ATR(14) and a close past both near edges in the original direction. Mark the test candle for 50 bars or until broken by close. ' +
      wings,
    calc(t, n) {
      const { old: z, impulse } = orderBlock(t, n)
      const a = t.b(1),
        b = t.b()
      const hit =
        z &&
        z.i < t.i - 1 &&
        sign(a) === -z.d &&
        touches(a, z) &&
        z.d * impulse > 0 &&
        beyond(b.close, edge(a, z.d), z.d) &&
        beyond(b.close, edge(z, z.d), z.d)
      return bounds(active(t, 'propulsion', hit ? zone(a.low, a.high, z.d, t.i) : null, 50))
    },
  },
  {
    id: 'base',
    name: 'Supply and Demand Base',
    alias: 'Rally base drop RBD DBR RBR DBD',
    period: 14,
    ...zoneLines,
    help: 'Two to six overlapping bars each narrower than 0.8 prior ATR, then a close outside with a body ≥65% of range and ≥1 prior ATR. Show the base for 50 bars or until a close through it. Length sets ATR.',
    calc(t, n) {
      const atr = priorATR(t, n)
      const b = t.b(),
        d = Math.sign(displacement(b, atr))
      let base = null,
        count = 0
      if (d) {
        for (let k = 1; k <= 6; k++) {
          const a = t.b(k)
          if (!(width(a) < 0.8 * atr) || (k > 1 && !touches(t.b(k - 1), a))) break
          base = base
            ? zone(Math.min(base.low, a.low), Math.max(base.high, a.high), d, t.i)
            : zone(a.low, a.high, d, t.i)
          count++
        }
      }
      const hit = count >= 2 && width(base) > 0 && beyond(b.close, edge(base, d), d)
      return bounds(active(t, 'base', hit ? base : null, 50))
    },
  },
]

// A range starts at a high-effort extreme, then needs a confirmed automatic
// response. Never draw the range at its origin or across its confirmation lag.
function automatic(t, n) {
  const b = t.b(),
    range = priorRange(t, n)
  const atr = priorATR(t, n)
  const avg = t.sma('priorVolume', t.b(1).volume, n)
  const d = Number(b.low < range.low) - Number(b.high > range.high)
  let start = t.prev('climax', null),
    box = t.prev('box', null)
  if (box && (t.i - box.i > 3 * n || b.close < box.low || b.close > box.high)) box = null
  if (start && (t.i - start.i > n || beyond(b.close, edge(start, -start.d), -start.d))) start = null
  const p = start && confirmed(t, 2, start.d)
  if (p && p.i > start.i && beyond(p.p, edge(start, start.d), start.d)) {
    box = {
      ...zone(
        Math.min(p.p, edge(start, -start.d)),
        Math.max(p.p, edge(start, -start.d)),
        start.d,
        t.i,
      ),
      start,
    }
    start = null
  }
  if (!box && d && atr > 0 && width(b) >= atr && avg > 0 && b.volume >= 1.5 * avg)
    start = { ...zone(b.low, b.high, d, t.i), volume: b.volume }
  t.put('climax', start)
  t.put('box', box)
  return box
}

function strength(t, n) {
  const b = t.b(),
    range = priorRange(t, n)
  const spread = t.sma('priorSpread', width(t.b(1)), n)
  const avg = t.sma('priorVolume', t.b(1).volume, n)
  if (!(avg > 0 && spread > 0)) return NaN
  const d = b.close > range.high ? 1 : b.close < range.low ? -1 : 0
  if (
    !d ||
    width(b) < 1.2 * spread ||
    b.volume < 1.25 * avg ||
    sign(b) !== d ||
    Math.abs(edge(b, d) - b.close) > width(b) / 3
  )
    return null
  return { d, i: t.i, p: edge(range, d), volume: b.volume, spread: width(b) }
}

function creek(t, n, d) {
  const key = d > 0 ? 'creek' : 'ice'
  const pivot = confirmed(t, n, d)
  const old = t.prev(key, {})
  let line = old
  let hit = false
  if (old.slope && t.i - old.last.i <= 10 * n) {
    const level = old.last.p + (t.i - old.last.i) * old.slope
    hit = beyond(t.b().close, level, d) && !beyond(t.b(1).close, level - old.slope, d)
    if (beyond(t.b().close, level, d)) line = { last: old.last }
  }
  if (pivot) {
    const slope = old.last && (pivot.p - old.last.p) / (pivot.i - old.last.i)
    line = { last: pivot, slope: slope * d < 0 ? slope : null }
  }
  t.put(key, line)
  return hit
}

// Close-only horizontal P&F count. Freeze the box size at breakout so
// every column of the completed range uses the same price unit.
function columns(t, n, box) {
  const base = t.b(n).close
  let tip = 0,
    count = 0,
    d = 0
  for (let k = n - 1; k >= 1; k--) {
    const x = (t.b(k).close - base) / box
    const step = Math.trunc(x - tip)
    if (!step) continue
    if (!d || step * d <= -3) {
      count++
      d = Math.sign(step)
    }
    if (d * step > 0) tip += step
  }
  return count
}

const wyckoff = [
  {
    id: 'automatic',
    name: 'Wyckoff Automatic Rally or Reaction',
    alias: 'AR SC BC',
    period: 20,
    min: 5,
    ...zoneLines,
    help: 'New one-sided extreme on ≥1.5× prior mean volume and ≥1 prior ATR. A 2-bar swing beyond its other edge within length sets the range. Expires on a close outside or after 3× length.',
    calc(t, n) {
      return bounds(automatic(t, n))
    },
  },
  {
    id: 'secondary',
    name: 'Wyckoff Secondary Test',
    alias: 'ST',
    period: 20,
    min: 5,
    ...pulse,
    help:
      'First return to the climax-side fifth of the Automatic Rally or Reaction range on lower volume and narrower spread than the climax. Must hold the extreme and close in the opposite half of the bar. ' +
      direction,
    calc(t, n) {
      const z = automatic(t, n)
      const b = t.b()
      const tested = t.prev('tested')
      const hit =
        z &&
        z.i < t.i &&
        tested !== z.i &&
        b.volume > 0 &&
        b.volume < z.start.volume &&
        width(b) < width(z.start) &&
        Math.abs(edge(b, -z.d) - edge(z, -z.d)) <= 0.2 * width(z) &&
        !beyond(edge(b, -z.d), edge(z, -z.d), -z.d) &&
        beyond(b.close, midpoint(b), z.d)
      t.put('tested', hit ? z.i : tested)
      return t.i < n ? NaN : hit ? z.d : 0
    },
  },
  {
    id: 'spring',
    name: 'Wyckoff Spring and Upthrust Test',
    alias: 'UTAD',
    period: 20,
    ...pulse,
    help: 'After a one-sided range breach and recovery, look for a quieter retest within 10 bars. Revisit the breached level, hold the probe extreme and close inside on lower volume and narrower spread. +1 spring, −1 upthrust.',
    calc(t, n) {
      const r = priorRange(t, n),
        b = t.b()
      const d = raid(b, r)
      const a = t.prev('probe', null)
      const live = a && t.i - a.i <= 10 && !beyond(edge(b, -a.d), a.stop, -a.d)
      const hit =
        live &&
        b.volume > 0 &&
        b.volume < a.volume &&
        width(b) < a.spread &&
        !beyond(edge(b, -a.d), a.p, a.d) &&
        beyond(b.close, a.p, a.d) &&
        beyond(a.other, b.close, a.d)
      t.put(
        'probe',
        hit
          ? null
          : live
            ? a
            : d && b.volume > 0
              ? {
                  d,
                  i: t.i,
                  stop: edge(b, -d),
                  p: edge(r, -d),
                  other: edge(r, d),
                  volume: b.volume,
                  spread: width(b),
                }
              : null,
      )
      return t.i < n ? NaN : hit ? a.d : 0
    },
  },
  {
    id: 'strength',
    name: 'Wyckoff Sign of Strength or Weakness',
    alias: 'SOS SOW',
    period: 20,
    ...pulse,
    help: 'Directional close outside the prior range in the outer third of the candle. Requires at least 1.2× prior average spread and 1.25× average volume. +1 strength, −1 weakness.',
    calc(t, n) {
      const s = strength(t, n)
      return Number.isNaN(s) ? NaN : (s?.d ?? 0)
    },
  },
  {
    id: 'last-point',
    name: 'Wyckoff Last Point of Support or Supply',
    alias: 'LPS LPSY',
    period: 20,
    ...pulse,
    help: 'First return to the level broken by a Sign of Strength or Weakness within ten bars. Close must hold it with less volume and narrower spread than the breakout. +1 support, −1 supply.',
    calc(t, n) {
      const fresh = strength(t, n)
      const s = t.prev('level', null)
      const b = t.b()
      const live = s && t.i - s.i <= 10 && beyond(b.close, s.p, s.d)
      const test = live && !beyond(edge(b, -s.d), s.p, s.d)
      t.put('level', fresh || (live && !test ? s : null))
      const hit = test && b.volume > 0 && b.volume < s.volume && width(b) < s.spread
      return t.i < n ? NaN : hit ? s.d : 0
    },
  },
  {
    id: 'creek',
    name: 'Wyckoff Creek and Ice Break',
    alias: 'Jump across the creek fall through ice JAC',
    ...swing,
    ...pulse,
    help:
      'First close across two descending highs (+1) or ascending lows (−1) projected for up to 10× length from the second turn. Requires above-average volume versus the prior 20 bars. ' +
      wings,
    calc(t, n) {
      const up = creek(t, n, 1),
        down = creek(t, n, -1)
      const avg = t.sma('avg', t.b(1).volume, 20)
      return t.i < 2 * n || !(avg > 0) ? NaN : t.b().volume > avg ? Number(up) - Number(down) : 0
    },
  },
  {
    id: 'thrust',
    name: 'Wyckoff Shortening of Thrust',
    alias: 'SOT',
    ...swing,
    ...pulse,
    help:
      'Across three rising peaks or falling troughs, measure the percent shrinkage in the latest advance. Positive marks slowing downside, negative slowing upside. Only on confirmation. ' +
      wings,
    calc(t, n) {
      const {
        points: [a, , c, , e],
        changed,
      } = legs(t, n)
      if (!e) return NaN
      const first = (c.p - e.p) * a.d,
        next = (a.p - c.p) * a.d
      return changed && next > 0 && first > next ? -a.d * 100 * (1 - next / first) : 0
    },
  },
  {
    id: 'behavior',
    name: 'Wyckoff Change of Behavior',
    alias: 'Overbalance of price',
    ...swing,
    ...pulse,
    help:
      'After three rising highs or falling lows, a confirmed counter-move exceeds both previous corrections in points. Positive flags an outsized rally, negative an outsized decline. ' +
      wings,
    calc(t, n) {
      const {
        points: [a, b, c, d, e, f],
        changed,
      } = legs(t, n)
      if (!f) return NaN
      const trend = beyond(b.p, d.p, b.d) && beyond(d.p, f.p, b.d)
      const record = Math.abs(a.p - b.p) > Math.max(Math.abs(c.p - d.p), Math.abs(e.p - f.p))
      return changed && trend && record ? a.d : 0
    },
  },
  {
    id: 'wave-divergence',
    name: 'Wyckoff Wave Volume Divergence',
    ...swing,
    ...pulse,
    help:
      'A new swing extreme on less total volume than the previous same-direction leg. Shows percent volume loss on confirmation. Positive at lower lows, negative at higher highs. ' +
      wings,
    calc(t, n) {
      const {
        points: [a, b, c, d],
        changed,
      } = legs(t, n)
      if (!d) return NaN
      const recent = a.cum - b.cum,
        prev = c.cum - d.cum
      return changed && beyond(a.p, c.p, a.d) && recent > 0 && recent < prev
        ? -a.d * 100 * (1 - recent / prev)
        : 0
    },
  },
  {
    id: 'wave-cost',
    name: 'Wyckoff Wave Effort per Point',
    ...swing,
    lines: ['Up wave', 'Down wave'],
    help:
      'Volume per point for the latest confirmed up and down legs, from after each starting turn through its end. High values suggest more effort to move price. ' +
      wings,
    calc(t, n) {
      const [a, b, c] = legs(t, n).points
      if (!c || a.cum <= b.cum || b.cum <= c.cum) return NaN
      const latest = (a.cum - b.cum) / Math.abs(a.p - b.p),
        prior = (b.cum - c.cum) / Math.abs(b.p - c.p)
      return a.d > 0 ? [latest, prior] : [prior, latest]
    },
  },
  {
    id: 'hinge',
    name: 'Wyckoff Hinge',
    ...swing,
    overlay: true,
    lines: ['Resistance', 'Support'],
    help:
      'A lower high and higher low with each of the latest two legs carrying less volume than its same-direction predecessor. Holds the contracting boundaries until pierced or a new turn. ' +
      wings,
    calc(t, n) {
      const {
        points: [a, b, c, d, e],
        changed,
      } = legs(t, n)
      let z = t.prev('hinge', null)
      if (e && changed) {
        const tight = beyond(c.p, a.p, a.d) && beyond(d.p, b.p, b.d)
        const quiet =
          a.cum > b.cum &&
          b.cum > c.cum &&
          a.cum - b.cum < c.cum - d.cum &&
          b.cum - c.cum < d.cum - e.cum
        z = tight && quiet ? { high: Math.max(a.p, b.p), low: Math.min(a.p, b.p) } : null
      }
      if (z && (t.b().high > z.high || t.b().low < z.low)) z = null
      t.put('hinge', z)
      return z ? [z.high, z.low] : NaN
    },
  },
  {
    id: 'cause',
    name: 'Wyckoff Horizontal Count Objective',
    alias: 'Point and figure cause and effect',
    period: 30,
    min: 6,
    overlay: true,
    help: 'On a range break by close, project from the opposite edge using prior close-only P&F columns × 3 boxes × half a prior ATR. Requires three columns. Clears at target, re-entry or after one length.',
    calc(t, n) {
      const r = priorRange(t, n)
      const b = t.b(),
        box = priorATR(t, n) / 2
      let s = t.prev('count', null)
      if (
        s &&
        (t.i - s.i > n || !beyond(b.close, s.p, s.d) || !beyond(s.target, edge(b, s.d), s.d))
      )
        s = null
      const d = b.close > r.high ? 1 : b.close < r.low ? -1 : 0
      if (!s && d && box > 0) {
        const count = columns(t, n, box)
        const target = edge(r, -d) + d * 3 * box * count
        if (count >= 3 && beyond(target, edge(b, d), d)) s = { d, p: edge(r, d), target, i: t.i }
      }
      return t.put('count', s)?.target ?? NaN
    },
  },
]

const delivery = [
  {
    id: 'fill-time',
    name: 'Imbalance Fill Time',
    alias: 'Gap rebalancing',
    period: 40,
    help: 'Median bars to full wick fill among the last ten completed three-bar gaps. Length limits tracking per gap. Excludes unresolved or expired gaps, so slow fills can be underrepresented.',
    calc(t, n) {
      const open = [],
        times = t.prev('times', []).slice()
      for (const z of t.prev('pending', [])) {
        const age = t.i - z.i
        if (age > n) continue
        if (beyond(edge(t.b(), -z.d), edge(z, -z.d), z.d)) open.push(z)
        else times.push(age)
      }
      const fresh = gap(t)
      if (fresh) open.push(fresh)
      t.put('pending', open)
      const sample = t
        .put('times', times.slice(-10))
        .slice()
        .sort((a, b) => a - b)
      const mid = Math.floor(sample.length / 2)
      return !sample.length
        ? NaN
        : sample.length % 2
          ? sample[mid]
          : (sample[mid - 1] + sample[mid]) / 2
    },
  },
  {
    id: 'crt',
    name: 'Candle Range Theory Targets',
    alias: 'CRT',
    period: 10,
    overlay: true,
    lines: ['Equilibrium', 'Opposite edge', 'Invalidation'],
    help: 'After a candle wider than its prior average, the next candle takes one edge and closes inside. Plot midpoint, opposite edge and raid extreme. Ends on target touch, close past the raid or after one length.',
    calc(t, n) {
      const a = t.b(1),
        b = t.b()
      const avg = t.sma('prior', width(t.b(2)), n)
      const d = width(a) > avg ? raid(b, a) : 0
      let z = t.prev('crt', null)
      if (d) z = { d, i: t.i, target: edge(a, d), mid: midpoint(a), stop: edge(b, -d) }
      if (
        z &&
        (t.i - z.i > n || !beyond(z.target, edge(b, z.d), z.d) || beyond(b.close, z.stop, -z.d))
      )
        z = null
      t.put('crt', z)
      return z ? [z.mid, z.target, z.stop] : NaN
    },
  },
  {
    id: 'manipulation',
    name: 'Manipulation Leg Projections',
    alias: 'ICT standard deviation projections',
    period: 10,
    min: 3,
    overlay: true,
    lines: ['1×', '2×', '2.5×'],
    help: 'On a one-sided range raid and reclaim, project the leg from the last 3 bars’ opposite extreme to the raid tip back from its origin. Uses leg lengths. Ends on a close past the tip or after one length.',
    calc(t, n) {
      const b = t.b(),
        d = raid(b, priorRange(t, n))
      let leg = t.prev('projection', null)
      if (d) {
        const start = d * Math.max(...[1, 2, 3].map((k) => d * edge(t.b(k), d)))
        if (beyond(start, edge(b, -d), d)) leg = { i: t.i, d, start, stop: edge(b, -d) }
      }
      if (leg && (t.i - leg.i > n || beyond(b.close, leg.stop, -leg.d))) leg = null
      t.put('projection', leg)
      return leg ? [1, 2, 2.5].map((x) => leg.start + x * (leg.start - leg.stop)) : NaN
    },
  },
  {
    id: 'internal-external',
    name: 'Internal to External Range Liquidity',
    alias: 'IRL ERL ICT',
    ...swing,
    overlay: true,
    lines: ['Draw', 'Gap invalidation'],
    help:
      'Latest three-bar gap within the last confirmed swing leg. A later touch closing back beyond its near edge targets the same-side range extreme. Ends on target touch, far-edge breach or a new leg. ' +
      wings,
    calc(t, n) {
      const {
        points: [a, b],
        changed,
      } = legs(t, n)
      const bar = t.b(),
        fresh = gap(t)
      let s = changed ? null : t.prev('draw', null)
      if (
        s &&
        (!beyond(s.target, edge(bar, s.d), s.d) || !beyond(edge(bar, -s.d), edge(s, -s.d), s.d))
      )
        s = null
      if (s && touches(bar, s) && beyond(bar.close, edge(s, s.d), s.d)) s = { ...s, hit: true }
      if (fresh && b && !s?.hit) {
        const high = Math.max(a.p, b.p),
          low = Math.min(a.p, b.p)
        const target = fresh.d > 0 ? high : low
        if (fresh.high < high && fresh.low > low && beyond(target, edge(bar, fresh.d), fresh.d))
          s = { ...fresh, target }
      }
      t.put('draw', s)
      return s?.hit ? [s.target, edge(s, -s.d)] : NaN
    },
  },
  {
    id: 'block-reaction',
    name: 'Order Block First Test Reactions',
    alias: 'OB respect rate',
    ...swing,
    levels: [0, 50, 100],
    help:
      'Percent of the last 20 first touches of displacement order blocks that closed back past the near edge without piercing the far edge. Only the latest block is watched for 50 bars. ' +
      wings,
    calc(t, n) {
      const { old: z } = orderBlock(t, n)
      const b = t.b()
      const tested = t.prev('tested')
      const hit = z && z.i !== tested && touches(b, z)
      t.put('tested', hit ? z.i : tested)
      const sample = t.prev('reactions', [])
      const held =
        hit && beyond(b.close, edge(z, z.d), z.d) && !beyond(edge(b, -z.d), edge(z, -z.d), -z.d)
      const history = t.put('reactions', hit ? [...sample.slice(-19), Number(held)] : sample)
      return history.length ? (100 * history.reduce((a, b) => a + b)) / history.length : NaN
    },
  },
  {
    id: 'turtle-plus-one',
    name: 'Turtle Soup Plus One',
    alias: 'Delayed range reversal',
    period: 20,
    min: 4,
    ...pulse,
    help:
      'A new lookback extreme closes beyond the prior boundary set at least three bars earlier. The very next bar must close back inside that original range. Uses bars on the selected chart. ' +
      direction,
    calc(t, n) {
      const r = priorRange(t, n),
        b = t.b()
      const prev = t.prev('outside', null)
      const d = b.close < r.low ? 1 : b.close > r.high ? -1 : 0
      const older = d && [1, 2].every((k) => beyond(edge(t.b(k), -d), edge(r, -d), d))
      t.put('outside', older ? { ...r, d } : null)
      return t.i <= n ? NaN : prev && b.close > prev.low && b.close < prev.high ? prev.d : 0
    },
  },
  {
    id: 'range-effort',
    name: 'Wyckoff Range Edge Effort',
    alias: 'Absorption estimate',
    period: 20,
    min: 5,
    lines: ['At support', 'At resistance'],
    levels: [0, 50, 100],
    help: 'Percent of window volume on bars testing an outer fifth of the range and closing back toward the center beyond that fifth. Excludes bars testing both sides. A price and volume proxy for defended edges.',
    calc(t, n) {
      const high = t.highest('high', t.b().high, n),
        low = t.lowest('low', t.b().low, n)
      if (!(high > low)) return NaN
      const floor = low + 0.2 * (high - low),
        ceiling = high - 0.2 * (high - low)
      let support = 0,
        resistance = 0,
        total = 0
      for (let k = 0; k < n; k++) {
        const b = t.b(k)
        total += b.volume
        if (b.low <= floor && b.high < ceiling && b.close > floor) support += b.volume
        if (b.high >= ceiling && b.low > floor && b.close < ceiling) resistance += b.volume
      }
      return total > 0 ? [(100 * support) / total, (100 * resistance) / total] : NaN
    },
  },
]

export default [...marketStructure, ...liquidity, ...imbalances, ...blocks, ...wyckoff, ...delivery]

// Shared definitions for studies that depend on the same confirmed events.
export { confirmed, legs, orderBlock, gap, raid, bounds }
