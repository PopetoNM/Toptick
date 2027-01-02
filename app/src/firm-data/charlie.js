const checked = '2027-01-01'

// Each pair gives retained profit and the corresponding mini contract limit.
function oneUp(size, price, target, loss, scaling, pro = false) {
  const minis = scaling.at(-1)[1]
  const risk = { mode: 'Intraday', loss, lock: 0, daily: 0, cutoff: 975, minis }
  return {
    name: pro ? 'Pro Evaluation' : 'Evaluation',
    funded: 'Funded Trading Account',
    size,
    price,
    rebill: '30 days',
    reset: pro || size > 50 ? 100 : 50,
    activation: price,
    eval: {
      ...risk,
      target,
      days: pro ? 5 : 10,
      // OneUp compares the best day with the next three highest daily profits.
      consistency: 0,
      strict: false,
      micros: minis,
      feeMicro: 1,
      feeMini: 2.5,
    },
    live: { ...risk, micros: minis * 10, scaling, feeMicro: 0.6, feeMini: 2.04 },
    payout: {
      days: 0,
      win: 0,
      minimum: 1000,
      firstFull: 10000,
      netMinimum: 1000,
      split: 90,
      cap: null,
      fraction: 100,
      buffer: loss,
      consistency: 0,
    },
  }
}

function qualification(size, price, activation, target, loss, cap, daily, scaling) {
  const minis = scaling.at(-1)[1]
  return ['Intraday', 'EOD'].map((mode) => {
    const eod = mode === 'EOD'
    const risk = {
      mode,
      loss,
      minis,
      micros: minis * 10,
      cutoff: 1019,
      daily: eod ? daily : 0,
      ...(eod ? { scaling } : {}),
      feeMicro: 0.94,
      feeMini: 2.87,
    }
    return {
      name: 'Qualification · ' + mode,
      funded: 'Master · ' + mode,
      size,
      price,
      rebill: 'once',
      reset: 78,
      activation,
      eval: {
        ...risk,
        lock: null,
        target,
        days: 0,
        consistency: 0,
        strict: false,
        expiry: 30,
        keepExpiry: true,
      },
      live: { ...risk, lock: 100 },
      payout: {
        days: 10,
        win: 0,
        minimum: 1000,
        split: 90,
        consistency: 40,
        buffer: loss + 100,
        cap: null,
        caps: [cap, cap, cap, null],
        fraction: 100,
        fractions: [100, 100, 100, 50],
        strictFractionFrom: 4,
      },
      notes: eod
        ? 'The Master daily stop ends when the floor locks. Replay keeps it active.'
        : 'No scaling or daily stop. Open profits move the trailing floor.',
    }
  })
}

function fastTrack(size, price, loss, minis, eodMinis, daily, first, next, cap, laterCap) {
  return ['Intraday', 'EOD'].map((mode) => {
    const lots = mode === 'EOD' ? eodMinis : minis
    return {
      name: 'Fast Track · ' + mode,
      funded: 'Fast Track · ' + mode,
      size,
      price,
      rebill: 'once',
      reset: null,
      activation: 0,
      eval: null,
      live: {
        mode,
        loss,
        lock: 100,
        daily: mode === 'EOD' ? daily : 0,
        minis: lots,
        micros: lots * 10,
        cutoff: 1019,
      },
      payout: {
        days: 0,
        win: 0,
        minimum: 1000,
        split: 90,
        fraction: 100,
        buffer: 0,
        cap,
        caps: [cap, cap, cap, laterCap],
        consistency: 20,
        consistencies: [20, 25, 30],
        cycle: first,
        cycles: [first, next],
      },
      notes:
        'Direct simulation. Each approval starts a new profit cycle. Withdrawals must leave equity above the drawdown floor.',
    }
  })
}

function dayPlans(
  size,
  target,
  loss,
  scaling,
  buffer,
  cap,
  softDaily,
  softPrice,
  softReset,
  flexPrice,
  flexReset,
) {
  const minis = scaling.at(-1)[1]
  return ['Soft', 'Flex'].map((variant) => {
    const soft = variant === 'Soft'
    const risk = {
      mode: 'EOD',
      loss,
      lock: 0,
      daily: soft ? softDaily : 0,
      minis,
      micros: minis * 10,
      cutoff: 970,
    }
    return {
      name: 'Day ' + variant + ' 2.0',
      funded: variant + ' Live Virtual',
      size,
      price: soft ? softPrice : flexPrice,
      rebill: '30 days',
      reset: soft ? softReset : flexReset,
      activation: 0,
      eval: { ...risk, target, days: 2, consistency: 50, strict: false },
      live: { ...risk, scaling },
      payout: {
        days: 3,
        win: 200,
        minimum: 0,
        split: 90,
        cap,
        fraction: 100,
        buffer,
        consistency: 40,
        strict: true,
        limit: 6,
      },
    }
  })
}

export default [
  {
    id: 'oneup',
    name: 'OneUp Trader',
    accent: '#e65aa6',
    checked,
    sources: [
      'https://www.oneuptrader.com/',
      'https://help.oneuptrader.com/article/379-what-are-the-account-options',
      'https://help.oneuptrader.com/article/371-how-does-the-billing-work',
      'https://help.oneuptrader.com/article/381-can-i-reset-my-balance',
      'https://help.oneuptrader.com/article/389-rules-definitions',
      'https://help.oneuptrader.com/article/385-evaluation-rules-parameters',
      'https://help.oneuptrader.com/article/468-most-popular-questions',
      'https://help.oneuptrader.com/article/354-are-commissions-factored-into-my-evaluation',
      'https://help.oneuptrader.com/article/372-funded-trader-rules',
      'https://help.oneuptrader.com/article/388-funded-trader-trailing-drawdown',
      'https://help.oneuptrader.com/article/386-funded-trader-dynamic-scaling-targets',
      'https://help.oneuptrader.com/article/378-funded-trader-permissible-products',
      'https://help.oneuptrader.com/article/361-funded-trader-commissions',
      'https://help.oneuptrader.com/article/376-profit-info',
    ],
    notes: [
      'The next three best days together must cover at least 80% of your best day.',
      'Evaluation micros count one for one. Funded scaling assumes approval for ten micros per mini.',
      'Replay simulates partner rules. Funded news restrictions, the 10-second trade minimum, weekly activity and probation reviews are manual.',
      'Traders keep the first $10,000 in full. The $1,000 minimum applies to the trader share.',
      'Replay models bank wires and excludes the 10% fee on extra weekly requests. OneUp resets keep the original renewal date.',
    ],
    plans: [
      oneUp(25, 65, 1500, 1500, [
        [0, 2],
        [1501, 3],
      ]),
      oneUp(50, 75, 3000, 2500, [
        [0, 2],
        [1501, 4],
        [4001, 6],
      ]),
      oneUp(100, 150, 6000, 3500, [
        [0, 3],
        [2001, 4],
        [3001, 6],
        [5001, 12],
      ]),
      oneUp(150, 175, 9000, 5000, [
        [0, 5],
        [4001, 8],
        [8001, 10],
        [12001, 15],
      ]),
      oneUp(250, 325, 15000, 5500, [
        [0, 6],
        [5001, 12],
        [12001, 18],
        [20001, 25],
      ]),
      oneUp(
        100,
        225,
        6000,
        3500,
        [
          [0, 3],
          [2001, 4],
          [3001, 6],
          [5001, 12],
        ],
        true,
      ),
    ],
  },
  {
    id: 'bulenox',
    name: 'Bulenox',
    accent: '#68c8ff',
    checked,
    sources: [
      'https://bulenox.com/accounts-pricing',
      'https://bulenox.com/help-center/qualification',
      'https://bulenox.com/help-center/master',
      'https://bulenox.com/help-center/fast-track',
      'https://bulenox.com/help-center/funded',
      'https://bulenox.com/faq',
    ],
    notes: [
      'Qualification trails without a lock. Bulenox resets preserve the 30-day deadline. Master activation links last seven days.',
      'Master payouts process on Wednesdays after a Friday cutoff. Replay skips processing delays, weekly activity checks and discretionary live transfers.',
      'From payout four, Master requests must be strictly below half of profits.',
      'Qualification and Master use Tradovate equity-index commissions. Fast Track reset pricing and per-side fees are unconfirmed. News trading is allowed.',
    ],
    plans: [
      ...qualification(25, 145, 143, 1500, 1500, 1000, 500, [
        [0, 2],
        [1501, 3],
      ]),
      ...qualification(50, 175, 148, 3000, 2500, 1500, 1100, [
        [0, 2],
        [1501, 4],
        [4001, 7],
      ]),
      ...qualification(100, 215, 248, 6000, 3000, 1750, 2200, [
        [0, 3],
        [2001, 5],
        [3001, 8],
        [5001, 12],
      ]),
      ...qualification(150, 325, 498, 9000, 4500, 2000, 3300, [
        [0, 5],
        [4001, 8],
        [8001, 10],
        [12001, 15],
      ]),
      ...fastTrack(25, 338, 1000, 3, 2, 0, 1500, 1000, 1000, 1250),
      ...fastTrack(50, 488, 2000, 7, 4, 1200, 3000, 2000, 2000, 2500),
      ...fastTrack(100, 648, 4000, 12, 8, 2500, 6000, 3000, 2500, 3000),
      ...fastTrack(150, 788, 5500, 15, 12, 3300, 9000, 4500, 3000, 3500),
    ],
  },
  {
    id: 'uprofit',
    name: 'UProfit',
    accent: '#43d8aa',
    checked,
    sources: [
      'https://uprofit.com/day-programs',
      'https://uprofit.com/help/uprofit-soft-trading-parameters-52063207935892',
      'https://uprofit.com/help/uprofit-flex-trading-parameters-52062905513620',
      'https://uprofit.com/help/uprofit-soft-payout-policy-52063548100500',
      'https://uprofit.com/help/uprofit-flex-payout-policy-52062715698580',
      'https://uprofit.com/help/uprofit-soft-50k-52063403210132',
      'https://uprofit.com/help/uprofit-soft-100k-52063415195668',
      'https://uprofit.com/help/uprofit-soft-150k-52063440373780',
      'https://uprofit.com/help/uprofit-soft-live-virtual-50k-52063647938580',
      'https://uprofit.com/help/uprofit-soft-live-virtual-100k-52063655534228',
      'https://uprofit.com/help/uprofit-soft-live-virtual-150k-52063703228692',
      'https://uprofit.com/help/uprofit-flex-50k-52062400375060',
      'https://uprofit.com/help/uprofit-flex-100k-52062454952980',
      'https://uprofit.com/help/uprofit-flex-150k-52062432918292',
      'https://uprofit.com/help/uprofit-flex-live-virtual-50k-52062598543508',
      'https://uprofit.com/help/uprofit-flex-live-virtual-100k-52062625551636',
      'https://uprofit.com/help/uprofit-flex-live-virtual-150k-52062642415636',
    ],
    notes: [
      'Soft pauses at the daily limit. Flex has no daily stop. Replay uses closing balances for EOD drawdown. UProfit refers to the highest session balance.',
      'Live Virtual requires one completed trade per week unless paused. Replay skips inactivity checks, paid live resets and renewal reset credits.',
      'Replay requires the best day to stay below 40% for payouts. The policies list no separate minimum request above the protected balance.',
      'Per-side fees are estimates. UProfit quotes $5 per mini and $1 per micro without specifying sides. The $20 first monthly RISE payout fee is excluded.',
    ],
    plans: [
      ...dayPlans(
        50,
        3000,
        2000,
        [
          [0, 2],
          [1501, 3],
        ],
        2500,
        1500,
        1100,
        130,
        78,
        147,
        88,
      ),
      ...dayPlans(
        100,
        6000,
        3000,
        [
          [0, 3],
          [2001, 4],
          [3001, 6],
        ],
        4500,
        3000,
        2200,
        193,
        116,
        227,
        136,
      ),
      ...dayPlans(
        150,
        9000,
        4500,
        [
          [0, 3],
          [2001, 4],
          [3001, 6],
          [5001, 9],
        ],
        6500,
        4500,
        3000,
        327,
        196,
        377,
        226,
      ),
    ],
  },
]
