// Lucid Trading Help Center, 2027-01-01. Sources and exceptions in research/lucid.md.
// The parent catalog already supplies LucidFlex 40% without a daily loss limit.
const sizes = [
  {
    size: 25,
    target: 1250,
    loss: 1000,
    minis: 2,
    cap: 1000,
    daily: 600,
    dailyProfit: 6000,
    win: 100,
    scaling: [
      [0, 1],
      [1000, 2],
    ],
    proCycle: 250,
    direct: { loss: 1000, daily: 0, cycles: [1500, 1250], laterCap: 1000 },
  },
  {
    size: 50,
    target: 3000,
    loss: 2000,
    minis: 4,
    cap: 2000,
    daily: 1200,
    dailyProfit: 8000,
    win: 150,
    scaling: [
      [0, 2],
      [1000, 3],
      [2000, 4],
    ],
    proCycle: 500,
    direct: { loss: 2000, daily: 1200, cycles: [3000, 2500], laterCap: 2500 },
  },
  {
    size: 100,
    target: 6000,
    loss: 3000,
    minis: 6,
    cap: 2500,
    daily: 1800,
    dailyProfit: 10000,
    win: 200,
    scaling: [
      [0, 3],
      [1000, 4],
      [2000, 5],
      [3000, 6],
    ],
    proCycle: 750,
    direct: { loss: 3500, daily: 2100, cycles: [6000, 3500], laterCap: 3000 },
  },
  {
    size: 150,
    target: 9000,
    loss: 4500,
    minis: 10,
    cap: 3000,
    daily: 2700,
    dailyProfit: 12000,
    win: 250,
    scaling: [
      [0, 4],
      [1000, 5],
      [2000, 6],
      [3000, 8],
      [4500, 10],
    ],
    proCycle: 1000,
    direct: { loss: 5000, daily: 3000, cycles: [9000, 4500], laterCap: 3500 },
  },
]

const fees = { price: null, rebill: 'once', reset: null, activation: 0 }
const payout = {
  days: 0,
  win: 0,
  minimum: 500,
  split: 90,
  cap: null,
  fraction: 100,
  buffer: 0,
  consistency: 0,
  strict: false,
}

function stage({ loss, minis }, mode = 'EOD', daily = 0) {
  // Lucid names Flex, Pro and Direct in its hours article. Daily uses this
  // same replay session boundary with an explicit caveat on every option.
  return {
    loss,
    mode,
    lock: 100,
    daily,
    minis,
    micros: minis * 10,
    cutoff: 1005,
    feeMicro: 0.5,
    feeMini: 1.75,
  }
}

function evaluation(row, consistency, mode, daily) {
  // Earliest possible pass under the inclusive best-day percentage.
  const days = consistency ? Math.ceil(100 / consistency) : 1
  return { ...stage(row, mode, daily), target: row.target, days, consistency, strict: false }
}

const cushion = 'Replay applies 50% exactly. Lucid may allow a small variable margin.'
const scaledLimit =
  'Only the initial daily limit is listed. After a close above the trail threshold, Lucid allows 60% of peak end-of-day profit. Replay excludes intraday payouts.'

function flex(row) {
  return {
    name: 'LucidFlex · 50% · No DLL',
    funded: 'LucidFlex Funded',
    size: row.size,
    ...fees,
    eval: evaluation(row, 50),
    live: { ...stage(row), scaling: row.scaling },
    payout: {
      ...payout,
      days: 5,
      win: row.win,
      cycle: 0.01,
      cap: row.cap,
      fraction: 50,
      limit: 5,
      floorLock: 100,
    },
    notes: cushion + ' Funded contract limits change with retained profit at session close.',
  }
}

function pro(row, daily = 0) {
  return {
    name: daily ? 'LucidPro · DLL' : 'LucidPro · No DLL',
    funded: 'LucidPro Funded',
    size: row.size,
    ...fees,
    eval: evaluation(row, 0, 'EOD', daily),
    live: { ...stage(row, 'EOD', daily), dailyPeak: !!daily },
    payout: {
      ...payout,
      consistency: 40,
      cycle: row.proCycle,
      buffer: row.loss + 100,
      cap: row.cap,
      caps: [row.cap, row.cap + 500],
      limit: 5,
    },
    notes: daily
      ? scaledLimit
      : 'The 40% best-day rule applies only to funded payout cycles. The cap rises after payout one.',
  }
}

function direct(row) {
  const { loss, daily, cycles, laterCap } = row.direct
  return {
    name: 'LucidDirect',
    funded: 'LucidDirect Funded',
    size: row.size,
    ...fees,
    eval: null,
    live: { ...stage(row, 'EOD', daily), loss, dailyPeak: !!daily },
    payout: {
      ...payout,
      consistency: 20,
      cycle: cycles[0],
      cycles,
      cap: row.cap,
      caps: [row.cap, row.cap, row.cap, laterCap],
      limit: 5,
    },
    notes: daily
      ? scaledLimit
      : 'No evaluation or daily loss limit. The profit goal resets after each payout.',
  }
}

// Only the four combinations spelled out in LucidDaily Customization.
function dailyOptions(evalMode, fundedMode, withLimit, percentages) {
  const trail = evalMode === fundedMode ? evalMode : evalMode + ' → ' + fundedMode
  const limit = withLimit ? 'DLL' : 'No DLL'
  return percentages.flatMap((consistency) =>
    sizes.map((row) => {
      const daily = withLimit ? row.daily : 0
      return {
        name: `LucidDaily · ${trail} · ${consistency}% · ${limit}`,
        funded: 'LucidDaily Funded',
        size: row.size,
        ...fees,
        eval: evaluation(row, consistency, evalMode, daily),
        live: stage(row, fundedMode, daily),
        payout: { ...payout, cycle: 0.01, buffer: row.loss + 100 },
        notes: [
          'Replay uses 16:45 ET (Daily cutoff unconfirmed).',
          'Funded traders must be flat within one minute either side of high-impact USD news.',
          `News breaches and live review at $${row.dailyProfit} daily profit are outside replay.`,
          withLimit && 'Requests use settled profit only.',
          consistency === 50 && cushion,
        ]
          .filter(Boolean)
          .join(' '),
      }
    }),
  )
}

export default [
  ...sizes.map(flex),
  ...sizes.map((row) => pro(row)),
  // The Pro articles disagree about a fixed limit on 25K.
  ...sizes.filter((row) => row.size !== 25).map((row) => pro(row, row.daily)),
  ...dailyOptions('Intraday', 'Intraday', true, [40, 50]),
  ...dailyOptions('EOD', 'Intraday', true, [40, 50]),
  ...dailyOptions('Intraday', 'Intraday', false, [40, 50]),
  ...dailyOptions('EOD', 'EOD', false, [40, 30]),
  ...sizes.map(direct),
]
