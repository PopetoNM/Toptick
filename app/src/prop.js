import { practice } from './practice-feed.js'
// Offline snapshots of selected futures plans. Save the whole contract with
// each attempt so later changes to the price list cannot rewrite past results.
import { day, funded, round, settledDay, syncSize } from './engine.js'
import lucidPlans from './firm-data/lucid-options.js'
import { isMini, microLSE } from './markets.js'
import { makeSession } from './session-store.js'

import { catalogFirms, catalogRules, applyStage } from './firm-catalog.js'
export const baseFirms = {
  topstep: {
    name: 'Topstep',
    accent: '#ffe453',
    program: 'Trading Combine',
    funded: 'Express Funded',
    sizes: [50, 100, 150],
    prices: [49, 99, 199],
    noActivation: [95, 149, 229],
    targets: [3000, 6000, 9000],
    losses: [2000, 3000, 4500],
    minis: [5, 10, 15],
    limits: [1000, 2000, 3000],
    caps: [2000, 3000, 5000],
    consistencyCaps: [3000, 4000, 6000],
    scaling: [
      [
        [0, 2],
        [1500, 3],
        [2000.01, 5],
      ],
      [
        [0, 3],
        [1500, 4],
        [2000.01, 5],
        [3000.01, 10],
      ],
      [
        [0, 3],
        [1500, 4],
        [2000.01, 5],
        [3000.01, 10],
        [4500.01, 15],
      ],
    ],
    consistency: 55,
    days: 2,
    lock: 0,
    activation: 149,
    cutoff: 970,
    fees: [0.61, 1.89],
    minimum: 125,
    winningDay: [150, 150, 150],
    split: 90,
    source: 'help.topstep.com',
  },
  lucid: {
    name: 'Lucid Trading',
    extraPlans: lucidPlans,
    checked: '2027-01-01',
    notes: [
      'Purchase and reset fees are unverified. Enter a quote if you have one. Daily uses the 16:45 ET close as a replay convention.',
    ],
    accent: '#72edbd',
    program: 'LucidFlex',
    funded: 'LucidFlex Funded',
    sizes: [25, 50, 100, 150],
    targets: [1250, 3000, 6000, 9000],
    losses: [1000, 2000, 3000, 4500],
    minis: [2, 4, 6, 10],
    caps: [1000, 2000, 2500, 3000],
    winningDay: [100, 150, 200, 250],
    scaling: [
      [
        [0, 1],
        [1000, 2],
      ],
      [
        [0, 2],
        [1000, 3],
        [2000, 4],
      ],
      [
        [0, 3],
        [1000, 4],
        [2000, 5],
        [3000, 6],
      ],
      [
        [0, 4],
        [1000, 5],
        [2000, 6],
        [3000, 8],
        [4500, 10],
      ],
    ],
    consistency: 40,
    days: 3,
    lock: 100,
    activation: 0,
    cutoff: 1005,
    fees: [0.5, 1.75],
    minimum: 500,
    split: 90,
    source: 'support.lucidtrading.com',
  },
  tpt: {
    name: 'Take Profit Trader',
    accent: '#94ed77',
    program: 'EOD Test',
    funded: 'EOD PRO',
    sizes: [25, 50, 150],
    prices: [160, 209, 499],
    resets: [89, 109, 269],
    targets: [1500, 3000, 9000],
    losses: [1000, 2000, 4500],
    minis: [3, 6, 12],
    limits: [500, 1000, 2500],
    consistency: 50,
    days: 3,
    lock: 0,
    activation: 130,
    cutoff: 1015,
    fees: [0.75, 2.25],
    minimum: 0.01,
    split: 80,
    source: 'takeprofittraderhelp.zendesk.com',
  },
}

export const firms = { ...baseFirms, ...catalogFirms }
export const tptPaths = {
  'EOD Test': {
    test: 'EOD',
    live: 'EOD',
    price: baseFirms.tpt.prices,
    reset: baseFirms.tpt.resets,
  },
  'Classic Test': { test: 'EOD', live: 'Intraday', price: [150, 170, 465], reset: [79, 99, 249] },
  'Intraday Test': {
    test: 'Intraday',
    live: 'Intraday',
    price: [110, 150, 360],
    reset: [59, 89, 199],
  },
}
export const planFor = (f, name, size) =>
  (f.plans ?? f.extraPlans)?.find((p) => p.name === name && p.size === size)
export const planNames = (id, f = firms[id]) =>
  id === 'tpt'
    ? Object.keys(tptPaths)
    : f.plans
      ? [...new Set(f.plans.map((p) => p.name))]
      : [f.program, ...new Set((f.extraPlans ?? []).map((p) => p.name))]
export const planSizes = (f, name) =>
  f.plans || (f.extraPlans && name !== f.program)
    ? f.sizes.filter((size) => planFor(f, name, size))
    : f.sizes

export function resetAvailable(a, t) {
  const p = a.r.prop
  return !p.noReset && !(p.contract?.eval?.keepExpiry && p.expiresAt && t >= p.expiresAt)
}

const cents = (v) => Math.round(v * 100)
export { funded }
export const tradingNet = (a) => round(a.balance - a.r.cash + (a.withdrawn || 0), a.r.symbol)
export const payoutTotal = (a) => round((a.payouts || []).reduce((sum, p) => sum + p.net, 0))

export function firmRules({
  firm,
  size,
  source,
  noActivation = false,
  dll = false,
  quote = null,
  plan,
  stage = 'evaluation',
  path = 'standard',
  at,
}) {
  const f = Object.hasOwn(firms, firm) && firms[firm]
  const i = f ? f.sizes.indexOf(size) : -1
  if (
    i < 0 ||
    !['evaluation', 'funded'].includes(stage) ||
    !['standard', 'consistency'].includes(path) ||
    (path === 'consistency' && firm !== 'topstep') ||
    (!practice(source) &&
      !microLSE(source) &&
      !/^(?:(?:pair|MNQ|MES|NQ)-(?:1|60)|ES-60)$/.test(source)) ||
    !Number.isSafeInteger(at)
  )
    throw Error('Choose a firm, size and supported futures market.')
  if (
    quote != null &&
    (!Number.isFinite(quote) || quote < 0 || quote > 100000 || round(quote) !== quote)
  )
    throw Error('Enter a price in dollars and cents.')
  const symbol = source.split('-')[0]
  const mini = isMini(symbol),
    multiple = mini ? 1 : 10
  if (f.extraPlans && plan && plan !== f.program)
    return catalogRules(
      { ...f, id: firm },
      f.extraPlans.find((x) => x.size === size && x.name === plan),
      { at, stage, quote },
      mini ? symbol : null,
    )
  if (f.plans) {
    const picked = f.plans.find((x) => x.size === size && (!plan || x.name === plan))
    return catalogRules(f, picked, { at, stage, quote }, mini ? symbol : null)
  }
  const route = firm === 'tpt' ? tptPaths[plan ?? f.program] : null
  if (firm === 'tpt' && !route?.price) throw Error('Unknown plan.')
  const top = firm === 'topstep',
    waived = top && noActivation
  const price = waived
    ? f.noActivation[i] - (dll ? 10 * (i + 1) : 0)
    : (route?.price[i] ?? f.prices?.[i] ?? quote)
  const prop = {
    version: '2026-12-28',
    firm,
    size,
    stage: 'evaluation',
    planName: route ? (plan ?? f.program) : f.program,
    fundedName: route ? (plan ?? f.program).replace('Test', 'PRO') : f.funded,
    fundedMode: route?.live ?? 'EOD',
    waived,
    direct: stage === 'funded',
    cutoff: f.cutoff,
    strictConsistency: firm === 'tpt',
    price,
    resetPrice:
      firm === 'lucid'
        ? null
        : (route?.reset[i] ?? f.resets?.[i] ?? (waived ? f.noActivation[i] : price)),
    activation: waived ? 0 : f.activation,
    started: at,
    rebill: firm === 'lucid' ? 'once' : top ? '30 days' : 'monthly',
    minimum: f.minimum,
    split: f.split,
    cap: f.caps?.[i] ?? null,
    alternateCap: f.consistencyCaps?.[i] ?? null,
    winningDay: f.winningDay?.[i] ?? 0,
    fundedScaling: f.scaling?.[i].map(([level, n]) => [level, n * multiple]) ?? [],
    maxPayouts: firm === 'lucid' ? 5 : null,
    priorCost: 0,
    resets: 0,
    credits: 0,
  }
  const rules = {
    cash: size * 1000,
    target: f.targets[i],
    loss: f.losses[i],
    max: f.minis[i] * multiple,
    fee: f.fees[mini ? 1 : 0],
    lock: f.lock,
    consistency: f.consistency,
    days: f.days,
    mode: route?.test ?? 'EOD',
    daily: (firm === 'tpt' && route.live === 'EOD') || (top && dll) ? f.limits[i] : 0,
    prop,
    ...(mini ? { symbol } : {}),
  }
  return stage === 'funded' ? startFunding(rules, at, path) : rules
}

function startFunding(rules, at, path) {
  const p = rules.prop
  if (path !== 'standard' && !(p.firm === 'topstep' && path === 'consistency'))
    throw Error('Invalid payout path.')
  Object.assign(p, { stage: 'funded', path, started: at })
  if (p.contract) return applyStage(rules, at, true)
  p.scaling = p.fundedScaling
  p.profitStop = p.firm === 'tpt' ? (p.fundedMode === 'Intraday' ? 10000 : 5000) : 0
  if (p.firm === 'topstep') rules.cash = 0
  if (path === 'consistency') p.cap = p.alternateCap
  return Object.assign(rules, {
    days: 0,
    target: 0,
    consistency: 0,
    mode: p.fundedMode ?? rules.mode,
  })
}

// Direct practice is an alternative starting point, never a paid evaluation.
export function restartRules(r, source, at) {
  const p = r.prop
  if (p.contract) {
    const rules = structuredClone(r),
      q = rules.prop
    Object.assign(q, { started: at, resets: 0, credits: 0, priorCost: 0, direct: !q.contract.eval })
    return applyStage(rules, at, q.direct)
  }
  return firmRules({
    firm: p.firm,
    size: p.size,
    source,
    at,
    plan: p.planName,
    noActivation: p.waived ?? p.activation === 0,
    dll: !!r.daily,
    quote: p.price,
  })
}

// Billing uses the replay calendar, never the computer clock or real money.
export function costs(a, t) {
  const p = a.r.prop
  const elapsed = Math.max(0, Math.floor(t / 86400) - Math.floor(p.started / 86400))
  let renewals = 0
  if (!funded(a) && p.rebill === '30 days') renewals = Math.floor(elapsed / 30)
  if (!funded(a) && p.rebill === 'monthly') {
    const start = new Date(p.started * 1000),
      now = new Date(t * 1000)
    const y = now.getUTCFullYear(),
      m = now.getUTCMonth()
    const due = Math.min(start.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())
    renewals = Math.max(
      0,
      (y - start.getUTCFullYear()) * 12 +
        m -
        start.getUTCMonth() -
        (now.getUTCDate() < due ? 1 : 0),
    )
  }
  const current = funded(a) ? p.activation : p.resets ? p.resetPaid : p.price
  const total =
    current == null || p.priorCost == null || (renewals && p.price == null)
      ? null
      : round(p.priorCost + current + renewals * p.price)
  const credits = p.firm === 'topstep' ? (p.credits || 0) + renewals : 0
  return {
    renewals,
    credits,
    current,
    total,
    net: total == null ? null : round(payoutTotal(a) - total),
  }
}

export function nextAttempt(s, t, action, path = 'standard') {
  const a = s.account
  if (
    !a.r.prop ||
    funded(a) ||
    a.nextAttempt ||
    a.open ||
    a.pending ||
    !Number.isSafeInteger(t) ||
    t < s.at ||
    t < (a.lastBarTime ?? 0) ||
    !['activate', 'reset'].includes(action) ||
    a.status !== (action === 'activate' ? 'Passed' : 'Failed')
  )
    throw Error('This evaluation cannot start another attempt.')
  const rules = structuredClone(a.r),
    p = rules.prop
  const last = costs(a, t)
  p.priorCost = last.total
  if (action === 'activate') {
    startFunding(rules, t, path)
  } else {
    if (p.noReset) throw Error('This evaluation requires a new plan.')
    p.resets++
    p.resetPaid = last.credits ? 0 : p.resetPrice
    p.credits = Math.max(0, last.credits - 1)
    if (p.firm === 'topstep') {
      p.resetsToday = p.resetDate === day(t) ? p.resetsToday + 1 : 1
      p.resetDate = day(t)
      if (p.resetsToday > 2) throw Error('Two resets already used today.')
    }
    // TPT resets preserve the original monthly renewal date.
    if (p.rebill !== 'monthly' && !['oneup', 'etf'].includes(p.firm)) p.started = t
    else if (p.priorCost != null) p.priorCost = round(p.priorCost - last.renewals * p.price)
    if (p.contract) {
      const expires = p.expiresAt
      applyStage(rules, t, false)
      if (p.contract.eval.keepExpiry && expires) {
        if (t >= expires) throw Error('Evaluation period ended. Select a new plan.')
        p.expiresAt = expires
      }
    }
  }
  const name = firms[p.firm]
  const session = makeSession(
    s.source,
    t,
    rules,
    (p.stage === 'funded'
      ? (p.fundedName ?? name.funded)
      : (p.planName ?? name.program) + ' · Reset ' + p.resets) +
      ' ' +
      p.size +
      'K',
    s.endAt,
  )
  session.previousAttempt = s.id
  session.hidePL = !!s.hidePL
  return session
}

// A request spends only settled profit. An unfinished day can reduce available
// equity, but cannot supply a winning day or make an early withdrawal possible.
export function payoutTerms(a) {
  const p = a.r.prop,
    q = p.contract?.payout,
    n = a.payouts?.length ?? 0
  if (!q) {
    const tpt = p.firm === 'tpt',
      alt = p.path === 'consistency'
    return {
      days: tpt ? 0 : alt ? 3 : 5,
      win: alt ? 0 : p.winningDay,
      minimum: p.minimum,
      split: p.split,
      cap: p.cap,
      fraction: tpt ? 100 : 50,
      buffer: tpt ? a.r.loss : 0,
      gate: 0,
      cycle: tpt ? 0 : 0.01,
      consistency: alt ? 40 : 0,
      strict: false,
      limit: p.maxPayouts,
      gap: 0,
      firstGap: 0,
    }
  }
  const firstRemaining = Math.max(0, cents(q.firstFull ?? 0) - cents(a.withdrawn ?? 0))
  const minimumNet = cents(q.netMinimum ?? 0)
  const minimumGross =
    minimumNet > firstRemaining
      ? firstRemaining + Math.ceil((100 * (minimumNet - firstRemaining) - 50) / q.split)
      : minimumNet
  const best = q.bestDayPercent ? Math.max(0, ...Object.values(a.pnl ?? {})) : 0
  const scheduled = (name, key = name + 's') =>
    q[key]?.length ? q[key][Math.min(n, q[key].length - 1)] : q[name]
  return {
    ...q,
    firstRemaining: firstRemaining / 100,
    days: n && q.repeatDays ? q.repeatDays : (q.days ?? 0),
    win: Math.max(q.win ?? 0, Math.ceil((cents(best) * (q.bestDayPercent ?? 0)) / 100) / 100),
    minimum: Math.max(p.minimum, minimumGross / 100),
    split: scheduled('split'),
    cap: scheduled('cap') ?? null,
    fraction: scheduled('fraction') ?? 100,
    buffer: scheduled('buffer') ?? 0,
    gate: scheduled('gate') ?? 0,
    cycle: scheduled('cycle') ?? 0,
    consistency: scheduled('consistency', 'consistencies') ?? 0,
    gap: q.gap ?? 0,
    firstGap: q.firstGap ?? 0,
  }
}

function withdrawalFloor(a) {
  const { prop: p, cash, lock } = a.r
  if (p.contract && p.contract.payout.floorLock == null) return a.floor
  return Math.max(a.floor, cash + (p.contract?.payout.floorLock ?? lock))
}

// Use integer cents so a one-cent shortfall never rounds into eligibility.
export function eligibility(a, t) {
  if (!funded(a)) throw Error('Pass the evaluation and activate a simulated funded account first.')
  const p = a.r.prop,
    terms = payoutTerms(a),
    prior = a.payouts?.at(-1)
  const settled = settledDay(a, t),
    since = prior?.through ?? -Infinity
  const rows = Object.entries(a.pnl)
    .filter(([d]) => Number(d) > since && Number(d) <= settled)
    .map(([, v]) => cents(v))
  const net = rows.reduce((s, n) => s + n, 0),
    best = Math.max(0, ...rows)
  const { buffer, days: needed, minimum, consistency, win, gate, cycle, fraction } = terms
  const consistent = consistency > 0
  const counted =
    terms.excludeRequestDay && settled === day(t) && Object.hasOwn(a.pnl, day(t)) && day(t) > since
      ? rows.slice(0, -1)
      : rows
  const count = win > 0 ? counted.filter((n) => n >= cents(win)).length : counted.length
  const pending = Object.entries(a.pnl).reduce(
    (sum, [d, v]) => (Number(d) > settled ? sum + cents(v) : sum),
    0,
  )
  const profit = Math.max(0, cents(a.balance - a.r.cash) - Math.max(0, pending))
  const qualifyingProfit = net + Math.min(0, pending)
  const balanceGoal =
    Math.max(
      cents(gate),
      cents(buffer) + cents(minimum),
      Math.ceil((cents(minimum) * 100) / fraction),
    ) / 100
  const gap = prior ? terms.gap : terms.firstGap
  const daysLeft = gap - (Math.floor(t / 86400) - Math.floor((prior?.time ?? p.started) / 86400))
  let cap = terms.cap == null ? Infinity : cents(terms.cap)
  if (terms.capWindow) {
    for (const entry of a.payouts ?? [])
      if (t - entry.time < terms.capWindow * 86400) cap -= cents(entry.gross)
  }
  const strictFraction =
    terms.strictFractionFrom && (a.payouts?.length ?? 0) + 1 >= terms.strictFractionFrom
  const step = Math.max(1, cents(terms.increment ?? 0.01))
  const maximum =
    Math.floor(
      Math.max(
        0,
        Math.min(
          cap,
          profit - cents(buffer),
          Math.floor((profit * fraction - (strictFraction ? 1 : 0)) / 100),
          cents(a.balance - withdrawalFloor(a)) - 1,
          terms.cycleMultiple ? Math.floor(qualifyingProfit * terms.cycleMultiple) : Infinity,
        ),
      ) / step,
    ) * step
  const ratioNet = terms.cumulativeBest
    ? cents(a.balance - a.r.cash + (a.withdrawn ?? 0)) - Math.max(0, pending)
    : qualifyingProfit
  const ratioBest = terms.cumulativeBest
    ? Math.max(
        0,
        ...Object.entries(a.pnl)
          .filter(([d]) => Number(d) <= settled)
          .map(([, v]) => cents(v)),
      )
    : best
  let reason = ''
  if (a.status !== 'In progress') reason = 'Account ' + a.status.toLowerCase() + '.'
  else if (!Number.isSafeInteger(t) || t < p.started || t < (a.lastBarTime ?? 0))
    reason = 'Return to the latest replay time.'
  else if (p.expiresAt && t >= p.expiresAt) reason = 'Account expired.'
  else if (terms.limit && (a.payouts?.length ?? 0) >= terms.limit)
    reason = 'Simulated payout limit reached.'
  else if (a.open || a.pending) reason = 'Close the position and cancel working orders first.'
  else if (a.dailyLock?.day === day(t)) reason = 'Wait for the next trading session.'
  else if (prior && day(t) <= day(prior.time)) reason = 'One payout per trading day.'
  else if (gap && daysLeft > 0)
    reason = 'Wait ' + daysLeft + ' more calendar day' + (daysLeft === 1 ? '' : 's') + '.'
  else if (count < needed)
    reason =
      'Complete ' +
      (needed - count) +
      ' more qualifying day' +
      (needed - count === 1 ? '' : 's') +
      (win > 0 ? ' at $' + win + ' or more.' : '.')
  else if ((cycle > 0 && qualifyingProfit < cents(cycle)) || (consistent && qualifyingProfit <= 0))
    reason =
      cycle > 0.01
        ? 'Earn $' + cycle + ' in settled profit this cycle.'
        : 'Finish this cycle in profit.'
  else if (
    consistent &&
    (terms.strict
      ? ratioBest * 100 >= ratioNet * consistency
      : ratioBest * 100 > ratioNet * consistency)
  )
    reason =
      'Best day must be ' +
      (terms.strict ? 'below ' : 'at most ') +
      consistency +
      (terms.cumulativeBest ? '% of cumulative profit.' : '% of cycle profit.')
  else if (profit < cents(gate))
    reason = 'Reach $' + gate + ' in retained profit to unlock withdrawals.'
  else if (cap < cents(minimum) && terms.capWindow)
    reason = 'Wait for room under the ' + terms.capWindow + '-day payout cap.'
  else if (maximum < cents(minimum))
    reason = buffer
      ? 'Build profit above the required buffer.'
      : 'Build enough settled profit for the minimum payout.'
  return {
    reason,
    eligible: !reason,
    count,
    needed,
    consistent,
    terms,
    balanceGoal,
    ratioNet: ratioNet / 100,
    ratioBest: ratioBest / 100,
    profit: net / 100,
    qualifyingProfit: qualifyingProfit / 100,
    retained: profit / 100,
    best: best / 100,
    maximum: maximum / 100,
    buffer,
    settled,
  }
}

// The firm receives the remainder so a half-cent split never creates an extra cent.
export function payoutSplit(gross, split, firstRemaining = 0) {
  const full = Math.min(cents(gross), cents(firstRemaining))
  const net = full + Math.round(((cents(gross) - full) * split) / 100)
  return { net: net / 100, firm: (cents(gross) - net) / 100 }
}

export function payoutQuote(a, t, gross) {
  const q = eligibility(a, t),
    p = a.r.prop
  if (q.reason) throw Error(q.reason)
  if (
    !Number.isSafeInteger(t) ||
    t < (a.lastBarTime ?? 0) ||
    t < p.started ||
    !Number.isFinite(gross) ||
    round(gross) !== gross ||
    gross < q.terms.minimum ||
    gross > q.maximum
  )
    throw Error('Enter a valid amount within the payout range.')
  if (q.terms.increment && cents(gross) % cents(q.terms.increment))
    throw Error('Use $' + q.terms.increment + ' increments.')
  const { net } = payoutSplit(gross, q.terms.split, q.terms.firstRemaining)
  const balance = round(a.balance - gross)
  const floor = withdrawalFloor(a)
  if (balance <= floor || net <= 0) throw Error('Leave enough balance above the locked floor.')
  // Topstep excludes the entire request date. Other plans can count a fresh
  // session after approval, but never reuse an already traded day.
  const through = p.firm === 'topstep' || Object.hasOwn(a.pnl, day(t)) ? day(t) : q.settled
  return { time: t, through, gross, net, balance, floor }
}

// Keep the original account intact if the local store rejects the write.
// Only the contract tier and the payout ledger are mutable nested data here.
export function savePayout(item, gross, save, t = item.at) {
  if (item.hidePL) throw Error('Show P&L to request a payout.')
  const a = item.account
  const next = { ...a, r: { ...a.r }, payouts: [...(a.payouts ?? [])] }
  const entry = requestPayout(next, t, gross)
  item.account = next
  try {
    if (!save())
      throw Error('Could not save your payout. Check available disk space and try again.')
  } catch (e) {
    item.account = a
    throw e
  }
  item.account = a
  Object.assign(a.r, next.r)
  Object.assign(a, next, { r: a.r })
  return entry
}

export function requestPayout(a, t, gross) {
  const entry = payoutQuote(a, t, gross)
  a.balance = entry.balance
  a.floor = entry.floor
  a.withdrawn = round((a.withdrawn || 0) + gross)
  ;(a.payouts ??= []).push(entry)
  const currentLimit = a.r.max
  syncSize(a)
  // Withdrawals can cut capacity immediately. Intraday profit cannot
  // promote a tier until the close.
  if (entry.through === day(t) && settledDay(a, t) < day(t))
    a.r.max = Math.min(a.r.max, currentLimit)
  if (a.r.prop.maxPayouts && a.payouts.length >= a.r.prop.maxPayouts) {
    a.status = 'Completed'
    a.reason = 'Simulated payout limit reached.'
  }
  return entry
}
