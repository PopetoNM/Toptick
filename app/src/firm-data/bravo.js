// Selected base offers, USD. A mini uses ten micro slots on these index contracts.
const checked = '2027-01-01'

function nextChallenge(name, { size, price, reset, target, loss, minis, daily = 0 }, payout) {
  const live = { loss, mode: 'EOD', lock: 100, daily, minis, micros: 10 * minis, cutoff: 970 }
  const flex = name === 'Flex'
  return {
    name,
    funded: name + ' FundedNext Account',
    size,
    price,
    rebill: 'once',
    reset,
    activation: 0,
    eval: { ...live, target, days: flex ? 3 : 1, consistency: flex ? 40 : 0, strict: false },
    live,
    payout: { minimum: 250, cycle: 500, limit: 5, ...payout },
  }
}

function flex(row) {
  return nextChallenge('Flex', row, {
    days: 5,
    win: row.win,
    split: 95,
    cap: row.cap,
    fraction: 50,
    buffer: 0,
    consistency: 0,
    floorLock: 100,
  })
}

const rapidSizes = [
  {
    size: 25,
    price: 125.99,
    reset: 72.99,
    target: 1500,
    loss: 1000,
    minis: 2,
    daily: 500,
    cap: 600,
    later: 850,
  },
  {
    size: 50,
    price: 299.99,
    reset: 172.99,
    target: 3000,
    loss: 2000,
    minis: 4,
    daily: 1000,
    cap: 1000,
    later: 1250,
  },
  {
    size: 100,
    price: 483.99,
    reset: 287.99,
    target: 5000,
    loss: 2500,
    minis: 6,
    daily: 1250,
    cap: 2000,
    later: 2500,
  },
]

function rapid(name, row) {
  const pro = name === 'Rapid Pro'
  const { size, cap, later } = row
  return nextChallenge(
    name,
    {
      ...row,
      daily: pro ? 0 : row.daily,
      reset: !pro && size === 50 ? 177.99 : row.reset,
    },
    {
      days: pro ? 3 : 0,
      win: 0,
      gap: pro ? 3 : 1,
      split: 90,
      cap,
      caps: [cap, cap, cap, later],
      fraction: 100,
      buffer: pro ? 0 : row.loss + 100,
      consistency: pro ? 40 : 0,
    },
  )
}

const fundedNext = {
  id: 'fundednext',
  name: 'FundedNext Futures',
  accent: '#9783f9',
  checked,
  sources: [
    'https://fundednext.com/futures',
    'https://helpfutures.fundednext.com/en/articles/18732222-fundednext-futures-flex',
    'https://helpfutures.fundednext.com/en/articles/18568699-fundednext-futures-rapid-pro',
    'https://helpfutures.fundednext.com/en/articles/18568768-fundednext-futures-rapid-daily',
    'https://helpfutures.fundednext.com/en/articles/17228852-what-are-the-reset-conditions-and-fees-at-fundednext-futures',
    'https://helpfutures.fundednext.com/en/articles/17225788-fundednext-futures-most-frequently-asked-questions',
    'https://helpfutures.fundednext.com/en/articles/17225754-what-are-the-trading-hours-in-fundednext-futures',
    'https://helpfutures.fundednext.com/en/articles/17230203-how-do-commissions-work-in-futures-trading',
    'https://helpfutures.fundednext.com/en/articles/17230292-daily-loss-limit-and-maximum-loss-limit-at-fundednext-futures',
    'https://helpfutures.fundednext.com/en/articles/17228935-is-there-any-inactivity-period-in-fundednext-futures',
    'https://helpfutures.fundednext.com/en/articles/17242064-how-can-i-withdraw-my-performance-reward',
  ],
  notes: [
    'Base prices exclude discounts and add-ons. Commissions depend on the platform and are estimated.',
    'Flex locks the loss floor at starting balance plus $100 on the first payout. Rapid Daily retains its buffer.',
    'Request after settlement before trading again. Wallet timing, inactivity and short-trade profit deductions are outside replay.',
  ],
  plans: [
    flex({
      size: 50,
      price: 141.99,
      reset: 82.99,
      target: 2500,
      loss: 1500,
      minis: 3,
      win: 200,
      cap: 1500,
    }),
    flex({
      size: 100,
      price: 273.99,
      reset: 157.99,
      target: 5000,
      loss: 2500,
      minis: 5,
      win: 200,
      cap: 2500,
    }),
    flex({
      size: 150,
      price: 490.99,
      reset: 284.99,
      target: 8000,
      loss: 4000,
      minis: 8,
      win: 250,
      cap: 4000,
    }),
    ...rapidSizes.map((row) => rapid('Rapid Pro', row)),
    ...rapidSizes.map((row) => rapid('Rapid Daily', row)),
  ],
}

// Separate the daily stop from the trailing loss, which changes at funding.
const eliteSizes = [
  {
    size: 25,
    target: 1500,
    daily: 500,
    minis: 1,
    price: 178,
    reset: 93,
    activation: 139,
    win: 200,
  },
  {
    size: 50,
    target: 3000,
    daily: 1000,
    minis: 3,
    price: 218,
    reset: 115,
    activation: 189,
    win: 250,
  },
  {
    size: 100,
    target: 6000,
    daily: 1250,
    minis: 5,
    price: 398,
    reset: 214,
    activation: 259,
    win: 300,
  },
  {
    size: 150,
    target: 9000,
    daily: 1750,
    minis: 7,
    price: 549,
    reset: 297,
    activation: 359,
    win: 350,
  },
]

function eliteScaling(size, access) {
  if (size === 25) return [[0, 1]]
  if (size === 50)
    return [
      [0, 1],
      [1500, 2],
      [2000, 3],
    ]
  if (size === 100)
    return [
      [0, 2],
      [1500, 3],
      [2000, 4],
      [3000, 5],
    ]
  return [
    [0, 3],
    [1500, 4],
    [access ? 2500 : 2000, 5],
    [access ? 3500 : 3000, 6],
    [4500, 7],
  ]
}

function elite(name, i, { size, target, daily, minis, price, reset, activation, win }) {
  const access = name !== 'Elite Daily V2'
  const fixed = name === 'Elite ACCESS Static'
  const shared = { minis, micros: 10 * minis, cutoff: 970, feeMicro: 0.95, feeMini: 2.88 }
  const buffer = (access ? [1500, 2000, 3000, 4500] : [1500, 2500, 3500, 4500])[i]

  return {
    name,
    funded: name + ' Sim Funded',
    size,
    price: access ? 39 : price,
    rebill: 'once',
    reset: access ? 35 : reset,
    activation: access ? activation : 0,
    eval: {
      ...shared,
      target,
      days: access ? 1 : 3,
      consistency: access ? 0 : 40,
      strict: false,
      loss: (access ? [1000, 2000, 3000, 4000] : [1000, 2000, 3000, 4500])[i],
      mode: fixed ? 'Static' : 'EOD',
      lock: fixed ? null : 100,
      daily: access ? 0 : daily,
      ...(access ? { expiry: 30 } : {}),
    },
    live: {
      ...shared,
      loss: (access ? [1000, 2000, 3000, 3500] : [1000, 2000, 2500, 3500])[i],
      mode: 'EOD',
      lock: 100,
      daily,
      scaling: eliteScaling(size, access),
    },
    payout: {
      days: access ? 5 : 1,
      win: access ? win : 0,
      minimum: 500,
      split: 90,
      cap: (access ? [1000, 1500, 2000, 2500] : [750, 1000, 1500, 2250])[i],
      fraction: 100,
      buffer,
      gate: buffer + 500,
      consistency: access ? 40 : 0,
      // Half of each repeat request must be new profit. The first is already bounded by retained profit.
      cycleMultiple: 2,
      ...(access ? {} : { gap: 1 }),
    },
    notes: access
      ? 'Uses the help center’s 6% standard target. The store also shows reduced targets. Check the purchased terms.'
      : 'Daily requests are spaced 24 hours apart, approximated by calendar day. Evaluation reset prices can change.',
  }
}

const topOne = {
  id: 'topone',
  name: 'Top One Futures',
  accent: '#a4d458',
  checked,
  sources: [
    'https://www.toponefutures.com/',
    'https://faq.toponefutures.com/articles/elite-daily-v2-overview?plan=elite-daily',
    'https://faq.toponefutures.com/articles/elite-daily-v2-max-loss-limit-mll',
    'https://faq.toponefutures.com/articles/elite-daily-v2-daily-payout-rules',
    'https://faq.toponefutures.com/articles/elite-access-accounts-overview?plan=elite-access',
    'https://faq.toponefutures.com/articles/elite-access-static-accounts-overview?plan=elite-access-static',
    'https://faq.toponefutures.com/articles/elite-access-evaluation-profit-target',
    'https://faq.toponefutures.com/articles/elite-access-maximum-loss-limit-mll-eod',
    'https://faq.toponefutures.com/articles/elite-access-activation-fees-explained',
    'https://faq.toponefutures.com/articles/elite-access-payout-requirements',
    'https://faq.toponefutures.com/articles/elite-access-contract-scaling-plan',
    'https://faq.toponefutures.com/articles/elite-access-reset-fees',
    'https://faq.toponefutures.com/articles/trading-hours-at-top-one-futures',
    'https://faq.toponefutures.com/articles/top-one-futures-commissions-and-fees?plan=elite-daily',
    'https://faq.toponefutures.com/articles/minimum-trade-time-rule-explained',
    'https://faq.toponefutures.com/articles/inactivity-rule-explained',
    'https://faq.toponefutures.com/articles/daily-drawdown-what-you-need-to-know',
  ],
  notes: [
    'At least half of each repeat payout must come from new profits. Position limits update at the daily close.',
    'Hold trades longer than 10 seconds. Replay skips this rule, 14-day inactivity and the two-minute funded news restrictions.',
    'Live review is discretionary, typically after three ACCESS payouts or five Daily payouts. Funded resets are separate.',
  ],
  plans: ['Elite Daily V2', 'Elite ACCESS', 'Elite ACCESS Static'].flatMap((name) =>
    eliteSizes.map((row, i) => elite(name, i, row)),
  ),
}

function alphaStage(loss, daily, minis) {
  return {
    loss,
    mode: 'EOD',
    lock: 0,
    daily,
    minis,
    micros: 10 * minis,
    cutoff: 980,
    feeMicro: 0.66,
    feeMini: 2.39,
  }
}

function alphaEvaluation(name, { size, price, reset, target, loss, minis, cap, scaling }) {
  const zero = name === 'Zero'
  const advanced = name === 'Advanced'
  const daily = advanced ? 0 : size * 20
  return {
    name,
    funded: name + ' Qualified',
    size,
    price,
    rebill: 'monthly',
    reset,
    activation: 0,
    eval: {
      ...alphaStage(loss, zero ? daily : 0, minis),
      target,
      days: zero ? 1 : advanced ? 3 : 2,
      consistency: zero ? 0 : advanced ? 40 : 50,
      strict: false,
    },
    live: {
      ...alphaStage(loss, daily, minis),
      ...(scaling ? { scaling } : {}),
    },
    payout: {
      days: 5,
      win: 200,
      minimum: zero ? 200 : advanced ? 1000 : 500,
      split: 90,
      cap,
      fraction: 50,
      buffer: 0,
      consistency: advanced ? 0 : 40,
    },
  }
}

function alphaDirect({ size, price, loss, minis, first, repeat, cap }) {
  return {
    name: 'Direct',
    funded: 'Direct Qualified',
    size,
    price,
    rebill: 'once',
    reset: null,
    activation: 0,
    eval: null,
    live: alphaStage(loss, size * 20, minis),
    payout: {
      days: 0,
      win: 0,
      minimum: 500,
      split: 90,
      cap,
      fraction: 100,
      buffer: 0,
      consistency: 20,
      cycles: [first, repeat],
    },
    notes:
      'Direct skips evaluation. Each payout requires new net profit. Prior gains do not count toward the next target.',
  }
}

const alphaFutures = {
  id: 'alphafutures',
  name: 'Alpha Futures',
  accent: '#62adfc',
  checked,
  sources: [
    'https://alpha-futures.com/',
    'https://help.alpha-futures.com/en/articles/11632512-standard-account-overview',
    'https://help.alpha-futures.com/en/articles/11634907-advanced-account-overview',
    'https://help.alpha-futures.com/en/articles/11771813-zero-account-overview',
    'https://help.alpha-futures.com/en/articles/15838742-direct-account-overview',
    'https://help.alpha-futures.com/en/articles/9492051-payout-policy',
    'https://help.alpha-futures.com/en/articles/9491999-maximum-loss-limit-mll',
    'https://help.alpha-futures.com/en/articles/9492014-daily-loss-guard',
    'https://help.alpha-futures.com/en/articles/9492025-scaling-plan',
    'https://help.alpha-futures.com/en/articles/9492048-consistency-rule',
    'https://help.alpha-futures.com/en/articles/9492096-what-and-when-you-can-trade',
    'https://help.alpha-futures.com/en/articles/9492063-news-trading-policy',
    'https://help.alpha-futures.com/en/articles/12757982-inactivity-rule',
    'https://help.alpha-futures.com/en/articles/10743344-path-to-live-structure',
    'https://help.alpha-futures.com/en/articles/9492077-reset',
    'https://help.alpha-futures.com/en/articles/9492068-monthly-subscription',
  ],
  notes: [
    'Evaluation subscriptions end on passing. Reset fees shown cover evaluations only. Qualified payouts preserve the existing drawdown floor.',
    'Qualified accounts except Advanced restrict executions within two minutes of relevant high-impact news. Replay skips this and the ten-trading-day activity rule.',
    'Replay excludes the four-request monthly limit and discretionary live review, which may occur after five payouts or earlier.',
  ],
  plans: [
    alphaEvaluation('Standard', {
      size: 50,
      price: 149,
      reset: 129,
      target: 3000,
      loss: 2000,
      minis: 5,
      cap: 3000,
      scaling: [
        [0, 2],
        [1500, 3],
        [2000, 5],
      ],
    }),
    alphaEvaluation('Standard', {
      size: 100,
      price: 249,
      reset: 209,
      target: 6000,
      loss: 3000,
      minis: 10,
      cap: 4000,
      scaling: [
        [0, 3],
        [1500, 4],
        [2000, 5],
        [3000, 10],
      ],
    }),
    alphaEvaluation('Standard', {
      size: 150,
      price: 349,
      reset: 299,
      target: 9000,
      loss: 4500,
      minis: 15,
      cap: 5000,
      scaling: [
        [0, 3],
        [1500, 4],
        [2000, 5],
        [3000, 10],
        [4500, 15],
      ],
    }),
    alphaEvaluation('Advanced', {
      size: 50,
      price: 209,
      reset: 189,
      target: 4000,
      loss: 1750,
      minis: 5,
      cap: 15000,
    }),
    alphaEvaluation('Advanced', {
      size: 100,
      price: 349,
      reset: 319,
      target: 8000,
      loss: 3500,
      minis: 10,
      cap: 15000,
    }),
    alphaEvaluation('Advanced', {
      size: 150,
      price: 489,
      reset: 449,
      target: 12000,
      loss: 5250,
      minis: 15,
      cap: 15000,
    }),
    alphaEvaluation('Zero', {
      size: 25,
      price: 89,
      reset: 79,
      target: 1500,
      loss: 1000,
      minis: 1,
      cap: 1000,
    }),
    alphaEvaluation('Zero', {
      size: 50,
      price: 169,
      reset: 149,
      target: 3000,
      loss: 2000,
      minis: 3,
      cap: 1500,
      scaling: [
        [0, 1],
        [1500, 2],
        [2000, 3],
      ],
    }),
    alphaEvaluation('Zero', {
      size: 100,
      price: 279,
      reset: 249,
      target: 6000,
      loss: 3000,
      minis: 6,
      cap: 2500,
      scaling: [
        [0, 2],
        [1500, 3],
        [2000, 4],
        [3000, 5],
        [4500, 6],
      ],
    }),
    alphaDirect({
      size: 25,
      price: 349,
      loss: 1000,
      minis: 2,
      first: 1500,
      repeat: 1000,
      cap: 1000,
    }),
    alphaDirect({
      size: 50,
      price: 519,
      loss: 2000,
      minis: 4,
      first: 3000,
      repeat: 2000,
      cap: 2000,
    }),
    alphaDirect({
      size: 100,
      price: 689,
      loss: 3000,
      minis: 8,
      first: 6000,
      repeat: 4000,
      cap: 2500,
    }),
    alphaDirect({
      size: 150,
      price: 859,
      loss: 4500,
      minis: 10,
      first: 9000,
      repeat: 6000,
      cap: 3000,
    }),
  ],
}

export default [fundedNext, topOne, alphaFutures]
