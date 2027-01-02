const checked = '2027-01-01'
const oneTime = { rebill: 'once', activation: 0, reset: null }

// Each size is in thousands of USD. The session close is in New York time.
function stage(mode, loss, lock, daily, minis, cutoff) {
  return { mode, loss, lock, daily, minis, micros: minis * 10, cutoff }
}

const familyHelp = 'https://intercom.help/funded-futures-family/en/articles/'
const raw = stage('Static', 2000, 0, 1000, 5, 1005)
const family = {
  id: 'ffone',
  name: 'Funded Family One',
  accent: '#41cba6',
  checked,
  sources: [
    'https://fundedfamilyone.com/',
    ...[
      '19011284-raw-evaluation',
      '19011345-raw-funded-account',
      '19013113-raw-drawdown',
      '19011363-raw-payout-requirements',
      '15879855-account-overview',
      '15879981-payout-requirements',
      '15880555-consistency-rule',
      '15880602-drawdown-and-daily-loss-limits',
      '16310780-position-limits-and-scaling',
      '19220127-cashout-plan-overview',
      '19220136-cashout-plan-payout-requirements',
      '19220134-cashout-plan-consistency',
      '15892350-permitted-times-to-trade',
      '15892419-micro-scalping-policy',
      '15892427-maximum-account-idle-time',
      '15650785-account-fees',
    ].map((path) => familyHelp + path),
  ],
  notes: [
    'Formerly Funded Futures Family. TruTik list prices exclude other platform fees. Trade commissions are estimates.',
    'Manual checks include a weekly trade of at least 10 seconds and over half of both trades and profit held longer than 10 seconds.',
    'Payout review, payment fees and discretionary advancement are outside the simulation.',
  ],
  plans: [
    {
      ...oneTime,
      name: 'RAW',
      funded: 'RAW Funded',
      size: 50,
      price: 149,
      reset: 149,
      eval: { ...raw, target: 4000, days: 2, consistency: 50, strict: false },
      live: { ...raw },
      payout: {
        days: 5,
        win: 250,
        minimum: 500,
        split: 90,
        cap: 3000,
        fraction: 50,
        buffer: 0,
        consistency: 0,
        cycle: 1000,
        cycleMultiple: 0.5,
        floorLock: 0,
      },
      notes:
        'The first request raises the floor to $50,000. Only half of new profit is available. Three consecutive funded daily stops close the account outside replay.',
    },
    ...[
      // Size, fee, trailing loss, daily pause, funded tiers, cycle targets, caps for 1–3 and 4+.
      [
        50,
        489,
        2000,
        1250,
        [
          [0, 3],
          [1500, 4],
          [2000, 5],
        ],
        [3000, 3000, 2000],
        2000,
        2500,
      ],
      [
        100,
        629,
        4000,
        2500,
        [
          [0, 4],
          [1500, 6],
          [2000, 7],
          [3000, 10],
        ],
        [6000, 4000, 2500],
        2500,
        3000,
      ],
      [
        150,
        749,
        5500,
        3000,
        [
          [0, 5],
          [1500, 7],
          [2000, 10],
          [3000, 12],
          [4500, 15],
        ],
        [9000, 5000, 3000],
        3000,
        3500,
      ],
    ].map(([size, price, loss, daily, scaling, cycles, cap, later]) => ({
      ...oneTime,
      name: 'Straight to Funded',
      funded: 'S2F',
      size,
      price,
      eval: null,
      live: { ...stage('EOD', loss, null, daily, scaling.at(-1)[1], 1005), scaling },
      payout: {
        days: 7,
        win: 0,
        minimum: 1000,
        split: 90,
        cap,
        caps: [cap, cap, cap, later],
        fraction: 100,
        buffer: 0,
        consistency: 25,
        cycles,
      },
      notes:
        'S2F uses the firm-wide 90% split. With no published lock, the simulated floor keeps trailing and can reduce payouts below the cap. Size limits change at session close. No funded reset.',
    })),
    {
      ...oneTime,
      name: 'S2F Cashout',
      funded: 'Cashout',
      size: 50,
      price: 59,
      eval: null,
      live: stage('Intraday', 2000, 0, 1000, 2, 1005),
      payout: {
        days: 5,
        win: 200,
        minimum: 500,
        split: 90,
        cap: 750,
        caps: [750, 1000],
        fraction: 100,
        buffer: 2100,
        consistency: 20,
        consistencies: [20, 25],
      },
      notes:
        'Check consistency manually after payouts. The largest day stays on record and is divided by current profit above $50,000, including the buffer.',
    },
  ],
}

const aquaSizes = [25, 50, 100, 150]
const aquaHelp = 'https://www.aquafunded.com/help/futures/'

function aquaPlans(name, prices, mode, consistency, losses, dailyLimits, rewards) {
  return aquaSizes.map((size, i) => {
    const daily = dailyLimits[i]
    const rules = {
      ...stage(mode, losses[i], null, daily, [2, 4, 8, 12][i], 970),
      ...(daily ? { dailyAction: 'fail' } : {}),
      feeMicro: 0.4,
      feeMini: 1.25,
    }
    const { funded, fundedMode = mode, ...payout } = rewards(i, size)
    return {
      ...oneTime,
      name,
      funded,
      size,
      price: prices[i],
      eval: { ...rules, target: size * 60, days: 0, consistency, strict: false },
      live: { ...rules, mode: fundedMode, lock: 100 },
      payout: {
        win: size * 5,
        minimum: 500,
        split: 90,
        fraction: 100,
        consistency: 0,
        floorLock: 100,
        ...payout,
      },
    }
  })
}

function aquaFlex(dll, consistency, prices) {
  const variant = dll ? 'Daily Loss' : 'No Daily Loss'
  return aquaPlans(
    'Flex ' + variant + ' ' + consistency + '%',
    prices,
    dll ? 'EOD' : 'Intraday',
    consistency,
    dll ? [1000, 2000, 3000, 4500] : [750, 1500, 2500, 3500],
    dll ? [600, 1200, 1700, 3000] : [0, 0, 0, 0],
    (i) => ({
      funded: 'Flex ' + variant + ' Funded',
      days: 5,
      cap: [1000, 2000, 2500, 3000][i],
      fraction: 50,
      buffer: 0,
    }),
  )
}

function aquaDaily(mode, consistency, prices) {
  return aquaPlans(
    'Daily ' + mode + ' ' + consistency + '%',
    prices,
    mode,
    consistency,
    [1000, 2000, 3000, 4500],
    [600, 1200, 1800, 2700],
    (i, size) => ({
      funded: 'Daily Funded',
      fundedMode: 'Intraday',
      days: 0,
      win: 0,
      cycles: [0, size * 10],
      cap: [600, 1250, 1750, 2500][i],
      buffer: [1100, 2100, 3100, 4600][i],
    }),
  )
}

const aqua = {
  id: 'aqua',
  name: 'AquaFunded Futures',
  accent: '#429bf5',
  checked,
  sources: [
    'https://www.aquafunded.com/futures',
    ...[
      'models/flex-daily-loss',
      'models/flex-no-daily-loss',
      'models/bolt',
      'models/daily',
      'general-rules/drawdown-limits/max-drawdown',
      'general-rules/trading-requirements/consistency',
      'trading-conditions/commissions',
      'trading-conditions/hours',
    ].map((path) => aquaHelp + path),
    'https://www.aquafunded.com/help/rewards/rewards-futures',
  ],
  notes: [
    'Single-account list prices are shown in whole dollars. Reset fees are unverified. Round-turn commissions are divided equally between sides.',
    'Evaluation floors trail without a cap. The first reward locks the funded floor at start + $100. Replay also caps the floor there before approval.',
    'Daily allows one request per trading day. Rise limits apply here. Crypto requests stop at $1,000. Review pauses and live promotion are excluded.',
    'News is allowed. Check 7-day activity, 50% of trades and profit held over 10 seconds, and average risk-to-reward above 0.3 separately.',
  ],
  plans: [
    ...aquaFlex(true, 40, [85, 127, 215, 327]),
    ...aquaFlex(true, 50, [92, 141, 248, 364]),
    ...aquaFlex(false, 40, [98, 150, 241, 355]),
    ...aquaFlex(false, 50, [112, 164, 270, 398]),
    ...aquaPlans(
      'Bolt',
      [98, 155, 270, 384],
      'EOD',
      0,
      [1000, 2000, 3500, 5000],
      [600, 1250, 2500, 3750],
      (i) => {
        const cap = [1000, 2500, 3000, 4000][i]
        return {
          funded: 'Bolt Funded',
          days: 3,
          consistency: 35,
          cap,
          caps: [cap, [1000, 3000, 3500, 4500][i]],
          buffer: [1100, 2100, 3600, 5100][i],
        }
      },
    ),
    ...aquaDaily('EOD', 30, [70, 107, 170, 250]),
    ...aquaDaily('EOD', 40, [88, 124, 202, 288]),
    ...aquaDaily('Intraday', 30, [64, 78, 135, 192]),
    ...aquaDaily('Intraday', 40, [74, 95, 160, 231]),
  ],
}

const goatHelp = 'https://help.goatfundedfutures.com/'
const goatSizes = [25, 50, 100, 150]
const goatFees = { feeMini: 2.88, feeMicro: 0.95 }

// A repeat request cannot exceed twice the net new profit. The first cycle
// already limits withdrawals to available profit, so the same bound is safe.
function goatPayout(terms) {
  return {
    days: 0,
    win: 0,
    minimum: 500,
    split: 80,
    fraction: 100,
    buffer: 0,
    consistency: 0,
    cycles: [0, 250],
    cycleMultiple: 2,
    ...terms,
  }
}

function goatEval(rules, size, consistency) {
  return { ...rules, target: size * 60, days: 0, consistency, strict: false }
}

function goatDailyOrInstant(i) {
  return {
    ...stage(
      'EOD',
      [1000, 2000, 3000, 4500][i],
      100,
      [500, 1000, 1500, 2250][i],
      [2, 4, 6, 8][i],
      1015,
    ),
    ...goatFees,
    dailyAction: 'fail',
  }
}

function goatDaily(fundedMode, prices) {
  return goatSizes.map((size, i) => {
    const rules = goatDailyOrInstant(i)
    return {
      ...oneTime,
      name: 'GOAT Daily 40% · ' + fundedMode + ' funded',
      funded: 'GOAT Daily ' + fundedMode,
      size,
      price: prices[i],
      eval: goatEval(rules, size, 40),
      live: { ...rules, mode: fundedMode },
      payout: goatPayout({
        firstGap: 1,
        gap: 1,
        buffer: rules.loss + 100,
        cap: [650, 1000, 1500, 2500][i],
      }),
      notes:
        'Daily loss limit enabled. Requests open 24 hours after the first funded trade and every 24 hours thereafter. Replay counts calendar days.',
    }
  })
}

function goatInstant(consistency, prices, caps) {
  return goatSizes.map((size, i) => ({
    ...oneTime,
    name: 'Instant ' + consistency + '%',
    funded: 'Instant ' + consistency + '%',
    size,
    price: prices[i],
    eval: null,
    live: goatDailyOrInstant(i),
    payout: goatPayout({ consistency, cap: caps[i], cycles: [size * 60, size * 50] }),
    notes:
      'Daily loss limit enabled. The first cycle requires 6% and subsequent cycles require 5%. No resets.',
  }))
}

function goatEod(consistency, prices) {
  return [50, 100, 150].map((size, i) => {
    const rules = {
      ...stage('EOD', [2000, 3000, 4500][i], 0, 0, [5, 9, 12][i], 1015),
      ...goatFees,
    }
    const caps = [
      [1500, 2000, 2500, 2750],
      [2000, 2750, 3250, 3750],
      [2500, 3250, 3750, 4250],
    ][i]
    return {
      ...oneTime,
      name: consistency ? 'EOD ' + consistency + '%' : 'EOD · No eval consistency',
      funded: 'EOD Funded',
      size,
      price: prices[i],
      eval: goatEval(rules, size, consistency),
      live: { ...rules, daily: size * 25 },
      payout: goatPayout({
        days: 7,
        win: size * 2,
        fraction: 50,
        consistency: 30,
        cap: caps[0],
        caps,
      }),
    }
  })
}

function goatFlex(dll, consistency, prices) {
  return [50, 100, 150].map((size, i) => {
    const daily = dll ? [1000, 1500, 2500][i] : 0
    const rules = {
      ...stage('EOD', [2000, 3000, 4500][i], 0, daily, [3, 5, 8][i], 1015),
      ...goatFees,
      ...(dll ? { dailyAction: 'fail' } : {}),
    }
    const scaling = [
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
    ][i]
    const minis = scaling.at(-1)[1]
    return {
      ...oneTime,
      name: 'Flex ' + consistency + (dll ? '% · Daily limit' : '% · No daily limit'),
      funded: 'Flex Funded',
      size,
      price: prices[i],
      eval: goatEval(rules, size, consistency),
      live: { ...rules, minis, micros: minis * 10, scaling },
      payout: goatPayout({
        days: 5,
        win: [250, 400, 450][i],
        fraction: 50,
        cap: [2000, 2500, 3000][i],
      }),
    }
  })
}

const goat = {
  id: 'goat',
  name: 'Goat Funded Futures',
  accent: '#e8b664',
  checked,
  sources: [
    'https://goatfundedfutures.com/',
    ...[
      'daily-payouts',
      'flex-challenge',
      'eod-challenge',
      'instant',
      'payouts',
      'trading-rules',
      'billing',
      'manage-account',
    ].map((path) => goatHelp + path + '.html'),
  ],
  notes: [
    'Standard 80% split before the 3% payout fee. Fees per side use ES/NQ and MES/MNQ. Two evaluation resets allowed, regular reset prices unverified.',
    'Outside GOAT Daily, requests run only on the 5th–8th and 20th–23rd. Check these windows manually.',
    'At least half of each repeat request must come from new profit. The $500 minimum therefore requires at least $250 in new profit.',
    'Check 14-day activity and the 70% test for both trades and profit held over one minute. High-impact news blocks orders within two minutes on funded accounts and Daily evaluations.',
  ],
  plans: [
    ...goatDaily('Intraday', [164, 220, 353, 508]),
    ...goatDaily('EOD', [306, 408, 653, 920]),
    ...goatFlex(true, 40, [175, 308, 448]),
    ...goatFlex(true, 50, [197, 351, 515]),
    ...goatFlex(false, 40, [264, 420, 571]),
    ...goatFlex(false, 50, [302, 462, 635]),
    ...goatEod(50, [173, 288, 400]),
    ...goatEod(35, [131, 220, 304]),
    ...goatEod(0, [235, 473, 662]),
    ...goatInstant(15, [313, 448, 605, 718], [600, 1200, 1800, 2400]),
    ...goatInstant(20, [403, 582, 785, 943], [1000, 2000, 3000, 4000]),
  ],
}

export default [family, aqua, goat]
