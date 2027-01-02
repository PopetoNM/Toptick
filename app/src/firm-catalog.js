import alpha from './firm-data/alpha.js'
import bravo from './firm-data/bravo.js'
import charlie from './firm-data/charlie.js'
import delta from './firm-data/delta.js'
import echo from './firm-data/echo.js'
import foxtrot from './firm-data/foxtrot.js'

export const catalogFirms = Object.fromEntries(
  [...alpha, ...bravo, ...charlie, ...delta, ...echo, ...foxtrot].map((f) => [
    f.id,
    {
      ...f,
      program: f.plans[0].name,
      funded: f.plans[0].funded,
      source: new URL(f.sources[0]).hostname,
      sizes: [...new Set(f.plans.map((p) => p.size))].sort((a, b) => a - b),
    },
  ]),
)

// Plans are copied into the session. A reset, activation or rewind must not
// pick up the terms of a later product with the same name.
export function applyStage(r, at, isFunded) {
  const p = r.prop,
    plan = p.contract
  const x = isFunded ? plan.live : plan.eval
  if (!x || !x.loss || !(x.cutoff > 0) || (!isFunded && !x.target))
    throw Error('This stage is unavailable.')
  const mini = !!r.symbol
  const max = mini ? x.minis : x.micros
  if (!(max > 0)) throw Error('Choose a supported contract for this plan.')
  const scaling = mini
    ? x.scaling
    : (x.microScaling ?? x.scaling?.map(([v, n]) => [v, Math.min(max, n * 10)]))
  const fee = mini ? x.feeMini : x.feeMicro
  Object.assign(r, {
    cash: x.zeroStart ? 0 : p.size * 1000,
    loss: x.loss,
    daily: x.daily ?? 0,
    lock: x.lock ?? 0,
    days: isFunded ? 0 : (x.days ?? 1),
    target: isFunded ? 0 : x.target,
    consistency: isFunded ? 0 : (x.consistency ?? 0),
    mode: x.mode,
    max,
    fee: fee ?? (mini ? 2 : 0.6),
  })
  Object.assign(p, {
    stage: isFunded ? 'funded' : 'evaluation',
    cutoff: x.cutoff,
    scaling: scaling ?? [],
    profitStop: x.profitStop ?? 0,
    strictConsistency: !!x.strict,
    dailyAction: x.dailyAction ?? 'pause',
    uncappedTrail: x.lock == null && x.mode !== 'Static',
    qualifyingWin: x.qualifyingWin ?? 0,
    dailyScaling: x.dailyScaling ?? [],
    cumulativeScaling: !!x.cumulativeScaling,
    dailyPeak: x.dailyPeak ?? false,
    estimatedFee: fee == null,
    expiresAt: x.expiry ? at + x.expiry * 86400 : null,
  })
  return r
}

export function catalogRules(f, plan, options, miniSymbol) {
  const { at, stage, quote } = options
  if (!plan) throw Error('Choose a current plan and account size.')
  const pay = plan.payout
  if (!(pay.minimum >= 0 && pay.minimum != null && pay.split > 0 && pay.split <= 100))
    throw Error('Payout rules for this plan are incomplete.')
  const price = plan.price ?? quote ?? null
  const prop = {
    version: f.checked,
    firm: f.id,
    size: plan.size,
    planName: plan.name,
    fundedName: plan.funded,
    contract: structuredClone(plan),
    started: at,
    price,
    resetPrice: plan.reset,
    activation: plan.eval ? plan.activation : price,
    rebill: plan.rebill,
    minimum: Math.max(0.01, pay.minimum),
    split: pay.split,
    cap: pay.cap,
    winningDay: pay.win ?? 0,
    maxPayouts: pay.limit ?? null,
    priorCost: 0,
    resets: 0,
    credits: 0,
    direct: stage === 'funded',
    noReset: plan.reset == null && ['tradeify', 'daytraders', 'tradeday'].includes(f.id),
  }
  return applyStage({ prop, ...(miniSymbol ? { symbol: miniSymbol } : {}) }, at, stage === 'funded')
}
