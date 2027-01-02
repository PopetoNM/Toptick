// Offline list prices and stage terms. Balance thresholds are relative to starting cash.
const checked = '2027-01-01'
const once = { rebill: 'once', activation: 0, reset: null }
const unrestricted = { days: 0, win: 0, consistency: 0, buffer: 0, fraction: 100, cap: null }

function mffuPlan(name, size, price, target, loss, minis, daily, days, consistency, payout) {
  const stage = {
    loss,
    mode: 'EOD',
    lock: 100,
    daily,
    minis,
    micros: minis * 10,
    cutoff: 970,
    feeMicro: 0.95,
    feeMini: 2.34,
  }
  return {
    ...once,
    name,
    funded: name + ' Sim Funded',
    size,
    price,
    reset: price,
    eval: { ...stage, target, days, consistency, strict: false },
    live: { ...stage },
    payout: { ...unrestricted, floorLock: 100, buffer: loss + 100, ...payout },
  }
}

// Rapid always evaluates with end-of-day trailing. The variant selects the funded trail.
function rapid(size, price, target, loss, minis, daily, mode, cycle = 0) {
  const eod = mode === 'EOD'
  const name = 'Rapid ' + mode + (daily ? ' + DLL' : '')
  const plan = mffuPlan(name, size, price, target, loss, minis, daily, eod ? 4 : 2, eod ? 30 : 50, {
    minimum: 500,
    split: 90,
    firstGap: 1,
    gap: 1,
    cycles: [0, cycle],
  })
  plan.live.mode = mode
  plan.live.zeroStart = true
  return plan
}

function builder(size, price, target, loss, minis, daily, minimum, cap) {
  const name = size === 50 && loss === 1500 ? 'Builder · $1,500 drawdown' : 'Builder'
  const plan = mffuPlan(name, size, price, target, loss, minis, daily, 1, 0, {
    days: 2,
    minimum,
    split: 80,
    cap,
    consistency: 50,
    firstGap: 2,
    gap: 2,
    cycles: [0, minimum],
    limit: 5,
  })
  plan.live.zeroStart = true
  return plan
}

function pro(size, price, target, loss, minis, oneDay = false) {
  const plan = mffuPlan(
    oneDay ? 'Pro · One Day' : 'Pro',
    size,
    price,
    target,
    loss,
    minis,
    0,
    oneDay ? 1 : 2,
    oneDay ? 0 : 50,
    {
      minimum: 1000,
      split: 80,
      firstGap: 14,
      gap: 14,
      cap: 100000,
    },
  )
  // The redesigned Pro counts each funded micro as one full contract.
  plan.live.micros = minis
  plan.notes =
    'Pro has a $100,000 per-user sim ceiling. Replay applies it per request and omits the live review.'
  return plan
}

const mffu = {
  id: 'mffu',
  name: 'My Funded Futures',
  accent: '#4895FF',
  checked,
  sources: [
    'https://myfundedfutures.com/',
    'https://help.myfundedfutures.com/en/articles/18337038-rapid-eod-with-dll-a-detailed-look',
    'https://help.myfundedfutures.com/en/articles/16727601-rapid-eod-25k-a-comprehensive-look',
    'https://help.myfundedfutures.com/en/articles/16158363-rapid-eod-50k-a-comprehensive-look',
    'https://help.myfundedfutures.com/en/articles/14116402-rapid-plan-25k-a-comprehensive-look',
    'https://help.myfundedfutures.com/en/articles/13286542-rapid-plan-100k-a-comprehensive-look',
    'https://help.myfundedfutures.com/en/articles/13286582-rapid-plan-150k-a-comprehensive-look',
    'https://help.myfundedfutures.com/en/articles/17036130-builder-plan-25k-a-comprehensive-look',
    'https://help.myfundedfutures.com/en/articles/14290805-builder-plan-50k-a-comprehensive-guide',
    'https://help.myfundedfutures.com/en/articles/17005296-builder-plan-100k-comprehensive-guide',
    'https://help.myfundedfutures.com/en/articles/17035331-builder-plan-150k-comprehensive-guide',
    'https://help.myfundedfutures.com/en/articles/17573707-comprehensive-look-into-redesigned-pro-plan',
    'https://help.myfundedfutures.com/en/articles/13745661-payout-policy-overview-best-and-fastest-prop-firm-payouts',
    'https://help.myfundedfutures.com/en/articles/11994562-consistency-rule-at-my-fundedfutures',
    'https://help.myfundedfutures.com/en/articles/8348565-end-of-day-eod-drawdown-explained',
    'https://help.myfundedfutures.com/en/articles/9558251-permitted-times-to-trade',
    'https://help.myfundedfutures.com/en/articles/9735811-futures-instrument-list',
    'https://help.myfundedfutures.com/en/articles/8230009-news-trading-policy',
    'https://help.myfundedfutures.com/en/articles/16596524-inactivity-rule-one-time-payment-model',
  ],
  notes: [
    'Rapid and Builder show P&L relative to starting cash. Their funded dashboards start at $0.',
    'Rapid and Pro funded accounts must clear positions and orders two minutes either side of Tier 1 releases. Builder allows Tier 1 trading.',
    'Replay omits news checks, seven-day inactivity and live transfers. Payout waits count calendar days from stage entry or the last request.',
    'Commissions use the published NQ and MNQ round trips, divided by two.',
  ],
  plans: [
    rapid(50, 275, 3000, 2000, 3, 0, 'EOD', 500),
    rapid(25, 162, 1500, 1000, 2, 0, 'EOD', 250),
    rapid(25, 145, 1500, 1000, 2, 500, 'EOD', 250),
    rapid(50, 200, 3000, 2000, 3, 1000, 'EOD', 500),
    rapid(25, 145, 1500, 1000, 3, 0, 'Intraday'),
    rapid(100, 356, 6000, 3000, 8, 0, 'Intraday'),
    rapid(150, 463, 9000, 4500, 10, 0, 'Intraday'),
    rapid(25, 100, 1500, 1000, 3, 500, 'Intraday'),
    rapid(100, 250, 6000, 3000, 8, 1750, 'Intraday'),
    rapid(150, 359, 9000, 4500, 10, 2500, 'Intraday'),
    builder(25, 105, 1500, 1000, 2, 600, 250, 1000),
    builder(50, 153, 3000, 2000, 4, 1000, 500, 2000),
    builder(50, 125, 3000, 1500, 4, 1000, 500, 2000),
    builder(100, 282, 6000, 3000, 6, 1750, 1000, 3000),
    builder(150, 398, 9000, 4500, 9, 2500, 1500, 4500),
    pro(50, 265, 3000, 2000, 3),
    pro(100, 401, 6000, 3000, 6),
    pro(150, 557, 9000, 4500, 9),
    pro(50, 379, 4000, 2000, 3, true),
  ],
}

// Tradeify uses an uncapped evaluation trail and locks the funded floor at +$100.
function tradeifyStage(loss, daily, minis) {
  return {
    loss,
    daily,
    minis,
    micros: minis ? minis * 10 : 5,
    mode: 'EOD',
    lock: 100,
    cutoff: 1005,
    feeMicro: 0.91,
    feeMini: 2.88,
  }
}

const tradeifyPayout = { ...unrestricted, floorLock: 100, split: 90 }

function select(consistency, days, price, reset, flexCap) {
  return ['Flex', 'Daily'].map((path) => {
    const flex = path === 'Flex'
    return {
      ...once,
      name: 'Select ' + path + ' · ' + consistency + '%',
      funded: 'Select ' + path,
      size: 50,
      price,
      reset,
      eval: {
        ...tradeifyStage(2000, 0, 4),
        lock: null,
        target: 3000,
        days,
        consistency,
        strict: false,
      },
      live: {
        ...tradeifyStage(2000, flex ? 0 : 1000, 4),
        cumulativeScaling: true,
        scaling: [
          [0, 2],
          [1500, 3],
          [2000, 4],
        ],
      },
      payout: {
        ...tradeifyPayout,
        minimum: 250,
        cycles: [0, 0.01],
        ...(flex
          ? { days: 5, win: 150, fraction: 50, cap: flexCap }
          : { gap: 1, cap: 1250, buffer: 2100, cycleMultiple: 2 }),
      },
      notes:
        'Choose Flex or Daily permanently on activation. Higher contract limits take effect the next session.',
    }
  })
}

function gauntlet(size, price, target, loss, daily, minis, gate, minimum, cap) {
  const stage = tradeifyStage(loss, daily, minis)
  const raiseAt = size * 1000 * 0.06
  return {
    ...once,
    name: 'Growth Gauntlet',
    funded: 'Growth Gauntlet Sim Funded',
    size,
    price,
    eval: { ...stage, lock: null, target, days: 1, consistency: 0, strict: false },
    live: {
      ...stage,
      dailyScaling: [
        [0, daily],
        [raiseAt, loss],
      ],
    },
    payout: { ...tradeifyPayout, gate, minimum, cap, consistency: 40, limit: 5 },
    notes:
      'No resets. After 6% funded profit, the daily limit rises to the drawdown amount next session. Payout five ends the account.',
  }
}

function lightning(size, price, loss, daily, minis, firstGoal, laterGoal, cap, laterCap) {
  return {
    ...once,
    name: 'Lightning',
    funded: 'Lightning Funded',
    size,
    price,
    eval: null,
    live: tradeifyStage(loss, daily, minis),
    payout: {
      ...tradeifyPayout,
      minimum: 1000,
      cap,
      caps: [cap, cap, cap, laterCap],
      cycles: [firstGoal, laterGoal],
      consistency: 20,
      consistencies: [20, 25, 30],
    },
    notes:
      'Direct sim funding with no resets. Each profit goal uses fresh profit since the last payout.',
  }
}

const tradeify = {
  id: 'tradeify',
  name: 'Tradeify',
  accent: '#25C99F',
  checked,
  sources: [
    'https://tradeify.co/',
    'https://tradeify.co/plan-select-v2',
    'https://tradeify.co/plan-growth-gauntlet-v1',
    'https://tradeify.co/plan-lightning-v1',
    'https://tradeify.co/education/funded-account-payouts',
    'https://tradeify.co/post/prop-firm-payout-rules-every-funded-trader-should-know',
    'https://tradeify.co/education/scaling-plans',
    'https://tradeify.co/education/trailing-drawdown',
    'https://tradeify.co/education/minimum-and-maximum-trading-days',
    'https://tradeify.co/education/consistency-rules',
    'https://tradeify.co/education/commission-adjusted-futures-breakeven',
    'https://tradeify.co/funded-trader-agreement',
  ],
  notes: [
    'Tradovate list prices. Fees use the published ES and MES rates as proxies for other index contracts.',
    'Evaluations keep trailing. Funded floors stop at $100 above starting cash or lock there on payout.',
    'Weekly activity and the requirement to earn at least half of profits on trades over ten seconds are outside replay. Consistency may differ due to commissions.',
  ],
  plans: [
    ...select(40, 3, 174, 119, 2500),
    ...select(30, 4, 145, 99, 2500),
    ...select(50, 2, 216, 149, 2000),
    gauntlet(10, 46, 1000, 600, 300, 0, 1000, 100, 500),
    gauntlet(25, 89, 1500, 1000, 600, 1, 1500, 250, 1000),
    gauntlet(50, 136, 3000, 2000, 1250, 4, 3000, 500, 1500),
    gauntlet(100, 243, 6000, 3500, 2500, 8, 4500, 1000, 2000),
    gauntlet(150, 384, 9000, 5000, 3750, 12, 6500, 1500, 2500),
    lightning(25, 345, 1000, 0, 1, 1500, 1000, 1000, 1000),
    lightning(50, 492, 2000, 1250, 4, 3000, 2000, 2000, 2500),
    lightning(100, 660, 3500, 2250, 8, 6000, 3500, 2500, 3000),
    lightning(150, 796, 5250, 3000, 12, 9000, 4500, 3000, 3500),
  ],
}

const bluSkyStage = { mode: 'EOD', lock: 0, daily: 0, cutoff: 1005, feeMicro: 0.94, feeMini: 2.87 }
const bluSkyPayout = { ...unrestricted, minimum: 250, cycles: [0, 250], capWindow: 7 }

function orbit(size, price, reset, target, loss, minis, fundedMinis, cap) {
  return {
    ...once,
    name: 'Orbit',
    funded: 'Orbit Sim Funded',
    size,
    price,
    reset,
    eval: {
      ...bluSkyStage,
      loss,
      minis,
      micros: minis * 10,
      mode: size === 200 ? 'Static' : 'EOD',
      lock: null,
      expiry: 30,
      keepExpiry: true,
      target,
      days: 1,
      consistency: 0,
      strict: false,
    },
    live: { ...bluSkyStage, loss, minis: fundedMinis, micros: fundedMinis * 10 },
    payout: { ...bluSkyPayout, days: 3, split: 90, cap, buffer: loss, consistency: 40 },
    notes:
      'Resets keep the original 30-day deadline. The Orbit guides specify a $250 minimum despite $500 on the sales card.',
  }
}

const blusky = {
  id: 'blusky',
  name: 'BluSky Trading Company',
  accent: '#38B9F5',
  checked,
  sources: [
    'https://blusky.pro/',
    'https://help.blusky.pro/en/articles/16300866-orbit-plans-two-phases-faster-payouts',
    'https://help.blusky.pro/en/articles/15756814-orbit-accounts-how-do-payout-rewards-work',
    'https://help.blusky.pro/en/articles/16300869-instant-funding-direct-2-funded-and-instant-sim-funded',
    'https://help.blusky.pro/en/articles/12434059-evaluation-rules',
    'https://help.blusky.pro/en/articles/12292284-sim-funded-payout-rewards',
    'https://help.blusky.pro/en/articles/17297032-sim-funded-accounts-rules',
    'https://help.blusky.pro/en/articles/11760172-scaling-contract-size-in-sim-funded-brokerage-accounts',
    'https://help.blusky.pro/en/articles/17115915-markets-symbols-commissions',
  ],
  notes: [
    'Replay uses the recommended 4:45 PM ET exit for both stages and the Tradovate standard all-in index rates. Broker margin changes are excluded.',
    'Orbit evaluation trailing has no verified lock. The 200K evaluation is static. All Orbit funded accounts trail to breakeven.',
    'Payout caps roll over seven days from approval. Replay uses request dates and omits whole-dollar checks and the $10,000 brokerage review.',
  ],
  plans: [
    orbit(50, 199, 129, 3000, 2000, 5, 2, 2000),
    orbit(100, 299, 199, 6000, 3000, 10, 3, 2500),
    orbit(150, 419, 279, 9000, 4500, 15, 5, 3000),
    orbit(200, 419, 279, 8000, 3000, 3, 3, 2500),
    {
      ...once,
      name: 'Instant Sim Funded',
      funded: 'Instant Sim Funded',
      size: 50,
      price: 599,
      eval: null,
      live: {
        ...bluSkyStage,
        mode: 'Intraday',
        loss: 2000,
        lock: 1000,
        daily: 1000,
        minis: 5,
        micros: 50,
      },
      payout: { ...bluSkyPayout, gap: 1, split: 80, cap: 2500, buffer: 3000, consistency: 21 },
      notes:
        'No resets. Replay treats the $1,000 daily limit as a pause. The plan guide does not state the consequence.',
    },
  ],
}

export default [mffu, tradeify, blusky]
