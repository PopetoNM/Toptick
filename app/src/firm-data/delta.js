const checked = '2027-01-01'
const etfSite = 'https://elitetraderfunding.app'
const tradeDayHelp = 'https://tradeday.freshdesk.com/support/solutions/articles'
const futuresEliteSite = 'https://futureselite.com'

// For both routes the safety net is retained profit, separate from the failure floor.
function etfPlan(mode, size, price, activation, target, loss, minis, win, caps) {
  const fixed = mode === 'Static'
  const name = fixed ? 'Static' : '1 Step'
  const stage = {
    loss,
    mode,
    daily: 0,
    minis,
    micros: minis * 10,
    cutoff: 1019,
    feeMini: 2.04,
    feeMicro: 0.51,
  }
  return {
    name,
    funded: name + ' Elite Sim-Funded',
    size,
    price,
    rebill: '30 days',
    reset: 47,
    activation,
    eval: { ...stage, lock: null, target, days: 5, consistency: 0, strict: false },
    live: { ...stage, lock: fixed ? null : 100 },
    payout: {
      days: 8,
      repeatDays: 10,
      bestDayPercent: 30,
      win,
      minimum: fixed ? 100 : 250,
      split: 100,
      cap: caps[0],
      caps,
      fraction: 100,
      buffer: loss + 100,
      consistency: 0,
    },
    notes: fixed
      ? 'The failure floor stays fixed. Unused reward room can expire when the next cycle opens.'
      : 'The evaluation trails open equity without a cap. The funded floor locks at +$100 on realized profit. Replay can lock early on an open gain.',
  }
}

const eliteTraderFunding = {
  id: 'etf',
  name: 'Elite Trader Funding',
  accent: '#40bea3',
  checked,
  sources: [
    etfSite + '/1-step-evaluation',
    etfSite + '/static-drawdown',
    etfSite + '/help/how-the-1-step-plan-works',
    etfSite + '/help/how-the-static-account-plan-works',
    etfSite + '/help/contract-limits',
    etfSite + '/help/what-are-the-elite-funded-account-fees',
    etfSite + '/help/what-instruments-can-i-trade',
    etfSite + '/help/how-do-payouts-work',
    etfSite + '/help/consistency-rule-and-active-trade-days-atd-explained',
    etfSite + '/help/understanding-the-loss-limit-rule-at-elite-trader-funding',
  ],
  notes: [
    'Standard evaluation without add-ons. Billing continues until activation or cancellation. Resets keep the original renewal date.',
    'Uses one-time activation. The alternative costs $87 monthly. Rithmic adds $45 monthly when funded. Fees use NQ and MNQ. MES costs $0.56 per side.',
    'ETF requires 8 for the first reward and 10 thereafter. Each day must also earn at least 30% of the best day across cycles.',
    'Scratch trades and trades under 10 seconds do not count. Trade weekly and pause while a reward is pending. Replay treats each request as a full cycle.',
    'Manual checks include a 35% giveback after reaching 20% profit, discretionary live transfer, and shared reward caps of $25,000 per sim round and $150,000 lifetime.',
  ],
  plans: [
    etfPlan('Intraday', 50, 207, 177, 3000, 2000, 8, 250, [1000, 1250, 1500, 1750]),
    etfPlan('Intraday', 100, 257, 247, 6000, 3000, 14, 250, [1250, 1500, 1750, 2000]),
    etfPlan('Intraday', 150, 347, 247, 9000, 5000, 18, 250, [1500, 1750, 2000, 2250]),
    etfPlan('Static', 10, 147, 177, 1000, 500, 1, 125, [500, 500, 500, 1000]),
    etfPlan('Static', 25, 277, 177, 2000, 1000, 2, 125, [750, 1000, 1250, 1500]),
    etfPlan('Static', 50, 497, 177, 4000, 2000, 4, 250, [1250, 1500, 1750, 2000]),
  ],
}

function fastPass(size, price, target, loss, minis, start, win, cap) {
  const micros = Math.min(50, minis * 10)
  const stage = {
    loss,
    mode: 'EOD',
    lock: 0,
    daily: 0,
    minis,
    micros,
    cutoff: 1010,
    feeMini: 2.88,
    feeMicro: 0.95,
  }
  const scaling = Array.from({ length: minis - start + 1 }, (_, i) => [i * 2000, start + i])
  const microScaling = scaling.filter(([, count]) => count <= 5).map(([v, n]) => [v, n * 10])
  return {
    name: 'Fast Pass',
    funded: 'Fast Pass Funded Sim',
    size,
    price,
    rebill: 'once',
    reset: null,
    activation: 0,
    eval: { ...stage, target, days: 3, consistency: 45, strict: false },
    live: { ...stage, scaling, microScaling },
    payout: {
      days: 5,
      win,
      minimum: 250,
      split: 80,
      cap,
      fraction: 50,
      buffer: 0,
      cycle: 0.01,
      consistency: 45,
      cumulativeBest: true,
      strict: false,
      limit: 5,
      floorLock: 0,
    },
  }
}

const tradeDay = {
  id: 'tradeday',
  name: 'TradeDay',
  accent: '#409cfc',
  checked,
  sources: [
    'https://www.tradeday.com/rules-and-fees',
    'https://www.tradeday.com/',
    tradeDayHelp +
      '/103000008847-what-are-the-objectives-and-rules-of-the-quick-pay-and-fast-pass-evaluation-',
    tradeDayHelp + '/103000404096-fast-pass-funded-sim-payout-policy',
    tradeDayHelp + '/103000250682-funded-accounts-withdrawals-and-the-impact-of-drawdowns',
    tradeDayHelp + '/103000008893-how-much-are-trading-commissions-',
    tradeDayHelp +
      '/103000008889-what-are-the-rules-for-funded-funded-sim-and-funded-live-traders-',
  ],
  notes: [
    'Failed evaluations require a new purchase. There is no separate reset. Accounts close after 30 days of inactivity.',
    'Funded size increases by one mini per $2,000 of closing profit, with a 50-micro ceiling. The first payout locks the floor at starting balance.',
    'TradeDay measures funded consistency against total profit including prior withdrawals.',
    'Pause until payment and resume the following session. Live transfer can occur before the fifth request. Replay omits processing delays and early transfers.',
    'Avoid the two minutes either side of Tier 1 releases. Funded traders must stay outside the 2% price-limit zone. Replay does not check either rule.',
  ],
  plans: [
    fastPass(25, 173, 1500, 1000, 2, 1, 100, 750),
    fastPass(50, 248, 3000, 2000, 5, 2, 150, 1500),
    fastPass(100, 498, 6000, 3000, 10, 3, 200, 1875),
    fastPass(150, 725, 9000, 4500, 15, 4, 250, 2250),
  ],
}

// FuturesElite counts each mini or micro as one contract on these two products.
function feStage(loss, scaling, lock, daily) {
  const maximum = scaling.at(-1)[1]
  return {
    loss,
    mode: 'EOD',
    lock,
    daily,
    minis: maximum,
    micros: maximum,
    cutoff: 1015,
    feeMini: 1.4,
    feeMicro: 0.37,
  }
}

function elitePlans(size, prices, reset, target, loss, lock, scaling, win, caps) {
  const stage = feStage(loss, scaling, lock, 0)
  return [40, 50].map((consistency, i) => ({
    name: 'Elite ' + consistency + '%',
    funded: 'Elite Sim Funded',
    size,
    price: prices[i],
    rebill: 'once',
    reset,
    activation: 0,
    eval: {
      ...stage,
      lock: null,
      target,
      days: consistency === 40 ? 3 : 2,
      consistency,
      strict: false,
    },
    live: { ...stage, scaling, microScaling: scaling },
    payout: {
      days: 6,
      win,
      minimum: 500,
      split: 90,
      cap: caps[0],
      caps,
      fraction: 50,
      buffer: 0,
      cycle: 1,
      consistency: 0,
    },
    notes:
      'No daily loss limit. Evaluation drawdown trails without a cap. Each payout needs $1 of new profit. The 50% limit uses all remaining profit.',
  }))
}

function instant(size, price, reset, loss, daily, scaling, win, buffer, minimum, caps) {
  return {
    name: 'Instant',
    funded: 'Instant Elite',
    size,
    price,
    rebill: 'once',
    reset,
    activation: 0,
    eval: null,
    live: {
      ...feStage(loss, scaling, 100, daily),
      dailyAction: 'fail',
      scaling,
      microScaling: scaling,
    },
    payout: {
      days: 6,
      win,
      minimum,
      split: 90,
      cap: caps[0],
      caps,
      fraction: 100,
      buffer,
      consistency: 0,
      gap: 1,
    },
    notes:
      'Standard hard daily loss limit. Keep the full cushion after each request. Up to two paid resets. Seven days without trading can close the account.',
  }
}

const futuresElite = {
  id: 'futureselite',
  name: 'FuturesElite',
  accent: '#a686ff',
  checked,
  sources: [
    futuresEliteSite + '/',
    'https://app.futureselite.com/website/choose-plan?transparent=true&version=v2',
    ...[
      'how-futureselite-works',
      'elite-rules-at-a-glance',
      'elite-checkout-options',
      'elite-drawdown-daily-loss-limit-and-contracts',
      'elite-payouts',
      'reset-prices',
      'instant-rules-at-a-glance',
      'instant-max-loss-limit-and-daily-loss-limit',
      'instant-payouts-and-cushion',
      'instant-reset-prices',
      'commissions-exchange-fees-and-market-data',
      'trading-hours-and-the-2-price-limit-rule',
      'news-trading',
      'inactivity-rules',
      'how-payouts-are-processed',
    ].map((slug) => futuresEliteSite + '/faq/' + slug),
  ],
  notes: [
    'Single accounts with the standard 90% split. The separate 3% payout processing fee and DX Feed pricing are excluded.',
    'Each mini and each micro uses one slot. The firm checks the EOD floor at the close. Replay may fail earlier on an intraday dip.',
    'Elite evaluations allow news trading. Funded Elite voids winning trades opened or closed in restricted Tier 1 windows. Instant permits news. Replay skips news and the 2% price-limit rule.',
    'Elite normally closes after 30 inactive days. The inactivity clock pauses Dec 20, 2026 through Jan 3, 2027. Reviews and discretionary moves to Express Live are outside replay.',
  ],
  plans: [
    ...elitePlans(
      25,
      [99, 116.95],
      79,
      1250,
      1000,
      100,
      [
        [0, 1],
        [1000, 2],
      ],
      100,
      [1000],
    ),
    ...elitePlans(
      50,
      [160, 189.01],
      89,
      3000,
      2000,
      100,
      [
        [0, 2],
        [2500, 3],
        [3499, 4],
      ],
      150,
      [2000],
    ),
    ...elitePlans(
      100,
      [306, 361.48],
      159,
      6000,
      3000,
      0,
      [
        [0, 2],
        [2000, 4],
        [3499, 6],
        [4499, 8],
      ],
      250,
      [2500, 2900],
    ),
    ...elitePlans(
      150,
      [368, 434.72],
      229,
      9000,
      4500,
      0,
      [
        [0, 3],
        [2500, 6],
        [4499, 9],
        [5499, 12],
      ],
      350,
      [3000, 3900],
    ),
    instant(
      25,
      449,
      289,
      1250,
      750,
      [
        [0, 1],
        [1000, 2],
      ],
      200,
      1000,
      500,
      [800, 1600, 1600],
    ),
    instant(
      50,
      699,
      449,
      2500,
      1500,
      [
        [0, 2],
        [1500, 3],
        [2500, 4],
      ],
      250,
      1500,
      500,
      [1200, 2000, 3000],
    ),
    instant(
      100,
      1263,
      699,
      5000,
      3000,
      [
        [0, 3],
        [6000, 6],
        [7000, 8],
      ],
      500,
      4000,
      1000,
      [2500, 4000, 6000],
    ),
    instant(
      150,
      1838,
      999,
      7500,
      4500,
      [
        [0, 3],
        [6000, 6],
        [7500, 8],
        [9000, 12],
      ],
      750,
      7500,
      1500,
      [3500, 6000, 9000],
    ),
  ],
}

export default [eliteTraderFunding, tradeDay, futuresElite]
