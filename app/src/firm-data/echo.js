const checked = '2027-01-01'

// Phidias quotes a separate evaluation reset on subscriptions. The one-time
// configurator prices a new attempt at the one-time purchase price.
function fundamental({ size, monthly, once, reset, target, loss, minis, win, gate, cap }) {
  const stage = {
    loss,
    mode: 'EOD',
    daily: 0,
    minis,
    micros: minis * 10,
    cutoff: 1019,
    feeMicro: 0.79,
    feeMini: 2.2,
  }
  return [
    { name: 'Fundamental Monthly', price: monthly, rebill: '30 days', reset, activation: 149 },
    { name: 'Fundamental One-Time', price: once, rebill: 'once', reset: once, activation: 0 },
  ].map((billing) => ({
    ...billing,
    size,
    funded: 'Fundamental CASH',
    eval: { ...stage, lock: null, target, days: 3, consistency: 0, strict: false },
    live: { ...stage, lock: 100 },
    payout: {
      days: 10,
      win,
      minimum: 500,
      gate,
      buffer: 100,
      split: 80,
      cap,
      fraction: 100,
      consistency: 30,
    },
  }))
}

const phidias = {
  id: 'phidias',
  name: 'Phidias Propfirm',
  accent: '#D5A752',
  checked,
  sources: [
    'https://phidiaspropfirm.com/rules',
    'https://phidiaspropfirm.com/accounts',
    'https://helpcenter.phidiaspropfirm.com/help/4-regles-du-end-of-day-eod?locale=en',
    'https://helpcenter.phidiaspropfirm.com/help/6-demandes-de-retraits-et-nombre-de-jours-par-retrait?locale=en',
    'https://helpcenter.phidiaspropfirm.com/help/10-horaires-de-negociations-concerne-uniquement-les-comptes-fundamental?locale=en',
    'https://helpcenter.phidiaspropfirm.com/help/comment-fonctionne-le-systeme-d-abonnement-j-ai-un-compte-50-k-combien-ai-je-de-?locale=en',
  ],
  notes: [
    'Rithmic equity index fees. News allowed. Evaluation drawdown trails without a cap.',
    'Holding past 21:59 UTC disqualifies the account. Replay auto-closes positions at 16:59 ET year-round.',
    'The subscription renews after 30 days. Automatic resets of failed evaluations at renewal are excluded.',
    'Replay checks 30% consistency per payout cycle. Phidias does not specify when the calculation resets.',
    'Live review is discretionary after five payouts or $100,000 cumulative profit across accounts.',
  ],
  plans: [
    ...fundamental({
      size: 50,
      monthly: 164,
      once: 580,
      reset: 40,
      target: 4000,
      loss: 2500,
      minis: 10,
      win: 150,
      gate: 2600,
      cap: 2000,
    }),
    ...fundamental({
      size: 100,
      monthly: 273,
      once: 723,
      reset: 64,
      target: 6000,
      loss: 3000,
      minis: 14,
      win: 200,
      gate: 3700,
      cap: 2500,
    }),
  ],
}

function prime({ size, price, reset, target, loss, daily, minis, tiers, cap }) {
  const stage = { mode: 'EOD', loss, lock: 0, cutoff: 955 }
  // The next tier requires profit strictly above the published threshold.
  const scaling = [
    [0, tiers[0]],
    [2500.01, tiers[1]],
    [5000.01, tiers[2]],
  ]
  return {
    name: 'Futures Prime',
    funded: 'Futures Prime Earning',
    size,
    price,
    reset,
    rebill: 'once',
    activation: 0,
    eval: {
      ...stage,
      target,
      days: 3,
      consistency: 40,
      strict: false,
      daily,
      minis,
      micros: minis * 10,
      expiry: 30,
      keepExpiry: true,
    },
    live: { ...stage, daily: 0, minis: tiers[2], micros: tiers[2] * 10, scaling },
    payout: {
      days: 5,
      win: 150,
      minimum: 100,
      split: 80,
      cap,
      fraction: 50,
      buffer: 0,
      consistency: 0,
      gap: 7,
      cycles: [0, 0.01],
    },
    notes:
      'Prime resets keep the original deadline. Extensions and possible reset activation fees are excluded.',
  }
}

function instant({ size, price, loss, daily, minis, cycle, caps }) {
  return {
    name: 'Futures Instant',
    funded: 'Futures Instant Earning',
    size,
    price,
    rebill: 'once',
    reset: null,
    activation: 0,
    eval: null,
    live: {
      loss,
      mode: 'EOD',
      lock: 0,
      daily,
      dailyPeak: 'always',
      minis,
      micros: minis * 10,
      cutoff: 1015,
    },
    payout: {
      days: 5,
      win: 0,
      minimum: 500.01,
      split: 90,
      cap: caps[0],
      caps,
      fraction: 100,
      buffer: 0,
      consistency: 20,
      cycle,
      gap: 5,
    },
    notes:
      'The daily pause increases to 60% of peak accumulated EOD profit when higher. Requests must exceed $500.',
  }
}

const tradingPit = {
  id: 'tradingpit',
  name: 'The Trading Pit',
  accent: '#27B8B3',
  checked,
  sources: [
    'https://www.thetradingpit.com/futures',
    'https://support.thetradingpit.com/en/articles/836068-futures-prime-how-it-works',
    'https://support.thetradingpit.com/en/articles/836071-futures-prime-rules',
    'https://support.thetradingpit.com/en/articles/836079-futures-prime-rewards',
    'https://www.thetradingpit.com/lp/all-rewards',
    'https://support.thetradingpit.com/en/articles/836080-futures-prime-platforms-conditions',
    'https://support.thetradingpit.com/en/articles/857315-futures-instant-how-it-works',
    'https://support.thetradingpit.com/en/articles/857316-futures-instant-rules',
    'https://support.thetradingpit.com/en/articles/857320-futures-instant-rewards',
    'https://client-area.thetradingpit.com/quick-checkout/challenge/futures?program=prime&balance=50000&country=US',
    'https://client-area.thetradingpit.com/quick-checkout/challenge/futures?program=instant&balance=50000&country=US',
  ],
  notes: [
    'US pricing for new accounts. Replay estimates trading fees. No Instant reset price was verified.',
    'Prime sizes scale on closing profit in the Earning phase. Additional balance-based restrictions are unspecified.',
    'News allowed. Replay excludes conduct reviews and inactivity breaches after 21 days on Prime or 14 days on Instant.',
  ],
  plans: [
    prime({
      size: 50,
      price: 99,
      reset: 79,
      target: 3000,
      loss: 2000,
      daily: 1000,
      minis: 5,
      tiers: [2, 3, 4],
      cap: 2000,
    }),
    prime({
      size: 100,
      price: 189,
      reset: 149,
      target: 6000,
      loss: 3000,
      daily: 2000,
      minis: 10,
      tiers: [3, 4, 5],
      cap: 2500,
    }),
    prime({
      size: 150,
      price: 289,
      reset: 229,
      target: 9000,
      loss: 4500,
      daily: 3000,
      minis: 15,
      tiers: [5, 7, 10],
      cap: 3000,
    }),
    instant({
      size: 50,
      price: 499,
      loss: 2000,
      daily: 1200,
      minis: 4,
      cycle: 3000,
      caps: [2000, 2000, 2000, 2500, 2500, 3000],
    }),
    instant({
      size: 100,
      price: 699,
      loss: 3500,
      daily: 2200,
      minis: 8,
      cycle: 6000,
      caps: [2500, 2500, 2500, 3000, 3000, 3500],
    }),
  ],
}

const proLimits = {
  25: { win: 100, gate: 1600, buffer: 1000, cap: 1000 },
  50: { win: 200, gate: 2600, buffer: 2000, cap: 2000 },
  150: { win: 300, gate: 5100, buffer: 3500, cap: 3500 },
  300: { win: 400, gate: 7600, buffer: 5000, cap: 5000 },
}

function arcStage(mode, loss, daily, minis) {
  return {
    mode,
    loss,
    daily,
    minis,
    micros: minis * 10,
    cutoff: 1015,
    lock: mode === 'Static' ? null : 0,
    feeMicro: 0.51,
    feeMini: 1.99,
  }
}

function pro(name, size, price, target, loss, minis, daily = 0) {
  const stage = arcStage(name === 'Trail' ? 'Intraday' : name, loss, daily, minis)
  const limits = proLimits[size]
  return {
    name,
    funded: name + ' Pro',
    size,
    price,
    rebill: 'once',
    reset: null,
    activation: 5,
    eval: {
      ...stage,
      lock: name === 'Trail' ? target : null,
      qualifyingWin: limits.win,
      target,
      days: 2,
      consistency: 50,
      strict: false,
    },
    live: stage,
    payout: {
      ...limits,
      increment: 50,
      excludeRequestDay: true,
      days: 8,
      minimum: 500,
      split: 100,
      fraction: 100,
      consistency: 30,
    },
    notes:
      'Each of the two evaluation days must earn at least $' +
      limits.win +
      '. Replay counts qualifying days and applies 50% consistency without the firm’s tolerance.',
  }
}

function s2f(size, price, loss, daily, minis, cap, cycles) {
  return {
    name: 'Instant (S2F)',
    funded: 'S2F',
    size,
    price,
    rebill: 'once',
    reset: null,
    activation: 0,
    eval: null,
    live: arcStage('EOD', loss, daily, minis),
    payout: {
      days: 10,
      win: proLimits[size].win,
      increment: 50,
      excludeRequestDay: true,
      minimum: 500,
      split: 100,
      cap,
      fraction: 100,
      buffer: 0,
      consistency: 20,
      cycle: cycles[0],
      cycles,
    },
  }
}

const dayTraders = {
  id: 'daytraders',
  name: 'DayTraders.com',
  accent: '#6E93FA',
  checked,
  sources: [
    'https://daytraders.com/#pricing',
    'https://daytraders.com/help/articles/18688208-evaluation-rules-for-all-accounts',
    'https://daytraders.com/help/articles/18688166-pro-account-and-s2f-rules-simulated-funded',
    'https://daytraders.com/help/articles/18688099-payout-rules-for-all-accounts',
    'https://daytraders.com/help/articles/17704097-qualifying-days-qdays',
    'https://daytraders.com/help/articles/17704089-trading-hours-holidays-and-overnight-positions',
    'https://daytraders.com/help/articles/17704134-instruments-and-commissions',
    'https://daytraders.com/help/articles/17704104-billing',
    'https://daytraders.com/help/articles/17704072-minimum-activity-policy',
    'https://daytraders.com/help/articles/17684751-s2f-account',
    'https://daytraders.com/help/articles/17684752-s2f-payouts',
    'https://daytraders.com/help/articles/17684704-trail-drawdown',
    'https://daytraders.com/help/articles/17684746-eod-drawdown',
  ],
  notes: [
    'ArcTrader one-time prices and equity index commissions. No resets. Activate Pro within 10 days.',
    'EOD evaluations trail without a cap. Trail evaluations stop at the target balance. Static floors never move.',
    'Requests use $50 increments and the request day cannot qualify. Replay excludes approval delays.',
    'Lifetime accounts need four days at the minimum profit in every rolling 30 days. Replay excludes activity checks and discretionary live transfers.',
  ],
  plans: [
    pro('EOD', 25, 75, 1500, 1000, 6, 800),
    pro('EOD', 50, 110, 3000, 2000, 10, 1250),
    pro('EOD', 150, 220, 8500, 4000, 24, 2000),
    pro('EOD', 300, 395, 15000, 6500, 40, 3250),
    pro('Trail', 50, 75, 3000, 2500, 10),
    pro('Trail', 150, 105, 8500, 4500, 24),
    pro('Trail', 300, 135, 15000, 7000, 40),
    pro('Static', 25, 50, 2500, 750, 4),
    pro('Static', 50, 60, 3750, 1000, 6),
    pro('Static', 150, 95, 6750, 1750, 8),
    s2f(25, 217, 1000, 0, 2, 1000, [2000, 1500, 1000]),
    s2f(50, 337, 2500, 1250, 10, 2000, [3500, 3000, 2500]),
    s2f(150, 490, 6000, 3750, 24, 3000, [10000, 5000, 3500]),
  ],
}

export default [phidias, tradingPit, dayTraders]
