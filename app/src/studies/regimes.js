// Fixed windows in time order. Stateful studies use the tape directly so previews
// always start from the last committed state, including during warm-up.
function windowed(difference, evaluate) {
  return (t, n) => {
    if (t.i < n - 1 + difference) return NaN
    const x = new Array(n)
    let last = difference ? t.b(n).close : 0
    for (let i = 0; i < n; i++) {
      const c = t.b(n - 1 - i).close
      x[i] = c - last
      if (!Number.isFinite(x[i])) return NaN
      if (difference) last = c
    }
    return evaluate(x)
  }
}
const closes = (evaluate) => windowed(0, evaluate)
const changes = (evaluate) => windowed(1, evaluate)
const ratio = (a, b) => (b > 0 ? a / b : NaN)

function center(x) {
  const origin = x[0]
  let total = 0
  for (const v of x) total += v - origin
  const mean = total / x.length
  let ss = 0
  for (let i = 0; i < x.length; i++) {
    x[i] = x[i] - origin - mean
    ss += x[i] ** 2
  }
  return ss
}

function span(x) {
  let lo = x[0],
    hi = x[0]
  for (const v of x) {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  return [lo, hi]
}

// Log-log fit. Skip scales with no measurable variation.
function scaling(first, last, measure, step = 2) {
  let sx = 0,
    sy = 0,
    xx = 0,
    xy = 0,
    count = 0
  for (let k = first; k <= last; k = step ? step * k : k + 1) {
    const value = measure(k)
    if (!(value > 0)) continue
    const a = Math.log(k),
      b = Math.log(value)
    count++
    sx += a
    sy += b
    xx += a * a
    xy += a * b
  }
  return count < 2 ? NaN : (count * xy - sx * sy) / (count * xx - sx * sx)
}

function higuchi(x) {
  const n = x.length
  return -scaling(
    1,
    6,
    (k) => {
      let length = 0
      for (let m = 0; m < k; m++) {
        let sum = 0
        const steps = Math.floor((n - 1 - m) / k)
        for (let j = m + k; j < n; j += k) sum += Math.abs(x[j] - x[j - k])
        length += (sum * (n - 1)) / (steps * k * k)
      }
      return length / k
    },
    0,
  )
}

function rescaledRange(x) {
  const n = x.length
  return scaling(8, n, (k) => {
    let valid = 0,
      total = 0
    for (let end = n; end >= k; end -= k) {
      let mean = 0
      for (let j = end - k; j < end; j++) mean += x[j]
      mean /= k
      let path = 0,
        lo = 0,
        hi = 0,
        ss = 0
      for (let j = end - k; j < end; j++) {
        const d = x[j] - mean
        ss += d * d
        path += d
        lo = Math.min(lo, path)
        hi = Math.max(hi, path)
      }
      if (ss > 0) {
        total += (hi - lo) / Math.sqrt(ss / k)
        valid++
      }
    }
    return ratio(total, valid)
  })
}

// The profile of centered price changes differs from closes by a straight
// line. Removing a local linear fit from closes gives the same residuals.
function dfa(x) {
  const n = x.length
  return scaling(4, n, (k) => {
    let ss = 0
    const mid = (k - 1) / 2
    for (let end = n; end >= k; end -= k) {
      const start = end - k,
        origin = x[start]
      let sum = 0,
        cross = 0
      for (let j = 0; j < k; j++) {
        const y = x[start + j] - origin
        sum += y
        cross += (j - mid) * y
      }
      const slope = (12 * cross) / (k * (k * k - 1))
      for (let j = 0; j < k; j++) ss += (x[start + j] - origin - sum / k - (j - mid) * slope) ** 2
    }
    return Math.sqrt(ss / (k * Math.floor(n / k)))
  })
}

const geometry = [
  {
    id: 'higuchi',
    name: 'Higuchi Fractal Dimension',
    alias: 'HFD',
    period: 64,
    min: 16,
    help: 'Estimates close-path roughness from normalized lengths at strides 1 through 6. A nonflat straight line reads 1. Zero-length scales are omitted.',
    calc: closes(higuchi),
  },
  {
    id: 'sevcik',
    name: 'Sevcik Fractal Dimension',
    alias: 'SFD',
    period: 64,
    min: 4,
    help: 'Rescales time and closes to a unit square. Longer paths raise the estimate above 1. A flat path reads 1.',
    calc: closes((x) => {
      const [lo, hi] = span(x)
      if (hi === lo) return 1
      const dx = 1 / (x.length - 1)
      let length = 0
      for (let i = 1; i < x.length; i++) {
        const dy = (x[i] - x[i - 1]) / (hi - lo)
        length += Math.sqrt(dx * dx + dy * dy)
      }
      return 1 + Math.log(length) / Math.log(2 * (x.length - 1))
    }),
  },
  {
    id: 'katz',
    name: 'Katz Fractal Dimension',
    alias: 'KFD',
    period: 48,
    min: 4,
    help: 'Compares path length with the farthest distance from the first close. One bar and one price point have equal weight, so price units matter. Straight paths read 1.',
    calc: closes((x) => {
      let length = 0,
        far = 0
      for (let i = 1; i < x.length; i++) {
        length += Math.sqrt(1 + (x[i] - x[i - 1]) ** 2)
        far = Math.max(far, i * i + (x[i] - x[0]) ** 2)
      }
      const steps = x.length - 1
      return ratio(Math.log(steps), Math.log((steps * Math.sqrt(far)) / length))
    }),
  },
  {
    id: 'petrosian',
    name: 'Petrosian Fractal Dimension',
    alias: 'PFD',
    period: 50,
    min: 4,
    help: 'Uses sign changes in consecutive close differences. Strict reversals increase the reading from 1. Unchanged closes break a pair.',
    calc: closes((x) => {
      let flips = 0
      for (let i = 2; i < x.length; i++) if ((x[i] - x[i - 1]) * (x[i - 1] - x[i - 2]) < 0) flips++
      const n = x.length
      return Math.log(n) / (Math.log(n) + Math.log(n / (n + 0.4 * flips)))
    }),
  },
  {
    id: 'box-dimension',
    name: 'Box-Counting Dimension',
    period: 128,
    min: 32,
    help: 'Fits the growth of occupied grid cells for time and close samples at 2, 4 and 8 cells per axis. A broad scatter fills more cells. Finite samples can understate dimension.',
    calc: closes((x) => {
      const [lo, hi] = span(x)
      const grid = new Uint8Array(64)
      return scaling(2, 8, (k) => {
        grid.fill(0)
        let count = 0
        for (let i = 0; i < x.length; i++) {
          const row = hi === lo ? 0 : Math.min(k - 1, Math.floor((k * (x[i] - lo)) / (hi - lo)))
          const cell = k * row + Math.floor((k * i) / x.length)
          if (!grid[cell]) count++
          grid[cell] = 1
        }
        return count
      })
    }),
  },
  {
    id: 'hurst-rs',
    name: 'Hurst Exponent',
    alias: 'Rescaled Range R/S',
    period: 128,
    min: 32,
    levels: [0.5],
    help: 'Log slope of mean rescaled ranges of close changes in complete blocks of 8, 16, 32 and larger powers of two. Skips constant blocks. Above 0.5 suggests persistence, with substantial short-sample bias.',
    calc: changes(rescaledRange),
  },
  {
    id: 'dfa',
    name: 'Detrended Fluctuation Analysis',
    alias: 'DFA-1',
    period: 128,
    min: 32,
    levels: [0.5],
    help: 'Scaling exponent of RMS close deviations from local straight lines. Uses complete blocks of 4, 8, 16 and larger powers of two with nonzero error. Independent increments have a large-sample reference near 0.5.',
    calc: closes(dfa),
  },
  {
    id: 'scaling-gap',
    name: 'Generalized Hurst Spread',
    alias: 'GHE multiscaling',
    period: 96,
    min: 32,
    levels: [0],
    help: 'H(1) minus H(3) from mean absolute and cubic-mean absolute price moves over 1, 2, 4 and 8 bars. Positive values indicate slower scaling of larger moves. Skips zero scales.',
    calc: closes((x) => {
      function exponent(q) {
        return scaling(1, 8, (k) => {
          let sum = 0
          for (let i = k; i < x.length; i++) {
            const d = Math.abs(x[i] - x[i - k])
            sum += q === 1 ? d : d * d * d
          }
          return (sum / (x.length - k)) ** (1 / q)
        })
      }
      return exponent(1) - exponent(3)
    }),
  },
  {
    id: 'variance-ratio',
    name: 'Lo–MacKinlay Variance Ratio',
    alias: 'VR',
    period: 80,
    min: 10,
    levels: [1],
    help: 'Compares overlapping five-bar price changes with five times one-bar variance, with finite-sample correction. Above 1 suggests persistence and below 1 suggests reversal. No significance test.',
    calc: changes((x) => {
      const ss = center(x),
        n = x.length
      let rolling = 0,
        total = 0
      for (let i = 0; i < n; i++) {
        rolling += x[i]
        if (i >= 5) rolling -= x[i - 5]
        if (i >= 4) total += rolling * rolling
      }
      return ratio(total * (n - 1), 5 * (n - 4) * (1 - 5 / n) * ss)
    }),
  },
]

function entropy(counts, n) {
  let bits = 0
  for (const c of counts) if (c) bits -= (c / n) * Math.log2(c / n)
  return bits
}

const symbol = (d) => 1 + Math.sign(d)

// Order four, earlier indices sort first on ties. The digits of the
// permutation code have respectively 4, 3 and 2 possible values.
function permutationEntropy(x) {
  const count = new Uint16Array(24)
  for (let i = 3; i < x.length; i++) {
    const a = x[i - 3],
      b = x[i - 2],
      c = x[i - 1],
      d = x[i]
    const code = 6 * ((a > b) + (a > c) + (a > d)) + 2 * ((b > c) + (b > d)) + (c > d)
    count[code]++
  }
  return entropy(count, x.length - 3) / Math.log2(24)
}

function sampleEntropy(x) {
  const n = x.length
  const tolerance = 0.2 * Math.sqrt(center(x) / n)
  let pairs = 0,
    triples = 0
  // Same start set for both counts. Self matches are excluded.
  for (let i = 0; i < n - 3; i++) {
    for (let j = i + 1; j < n - 2; j++) {
      if (Math.abs(x[i] - x[j]) > tolerance || Math.abs(x[i + 1] - x[j + 1]) > tolerance) continue
      pairs++
      if (Math.abs(x[i + 2] - x[j + 2]) <= tolerance) triples++
    }
  }
  return triples ? Math.log(pairs / triples) : NaN
}

function lzPhrases(x) {
  const trie = new Uint16Array(3 * (x.length + 1))
  let node = 0,
    phrases = 0
  for (const d of x) {
    const key = 3 * node + symbol(d)
    if (trie[key]) node = trie[key]
    else {
      trie[key] = ++phrases
      node = 0
    }
  }
  return phrases + (node ? 1 : 0)
}

function signInformation(x) {
  const a = [0, 0, 0],
    b = [0, 0, 0],
    joint = new Uint16Array(9)
  const n = x.length - 1
  for (let i = 1; i <= n; i++) {
    const p = symbol(x[i - 1]),
      q = symbol(x[i])
    a[p]++
    b[q]++
    joint[3 * p + q]++
  }
  return Math.max(0, entropy(a, n) + entropy(b, n) - entropy(joint, n))
}

function rangeTransfer(t, n) {
  if (t.i < n + 1) return NaN
  const a = [0, 0],
    ab = [0, 0, 0, 0],
    ac = new Uint16Array(6),
    abc = new Uint16Array(12)
  let bar = t.b(n + 1),
    last = bar.high - bar.low
  let expanded = 0,
    prior = 0
  for (let i = n; i >= 0; i--) {
    const next = t.b(i),
      width = next.high - next.low
    const direction = symbol(next.close - bar.close)
    const grows = +(width > last)
    if (!Number.isFinite(width + last + direction)) return NaN
    if (i < n) {
      // Previous direction and expansion state explain current expansion.
      a[expanded]++
      ab[2 * expanded + grows]++
      ac[3 * expanded + prior]++
      abc[6 * expanded + 2 * prior + grows]++
    }
    prior = direction
    expanded = grows
    last = width
    bar = next
  }
  return Math.max(0, entropy(ab, n) + entropy(ac, n) - entropy(a, n) - entropy(abc, n))
}

function distributionShift(x) {
  const n = Math.floor(x.length / 2)
  let energy = 0
  for (let i = 0; i < n; i++) energy += x[i] ** 2 + x[x.length - 1 - i] ** 2
  const rms = Math.sqrt(energy / (2 * n))
  const bin = (v) => (v < -rms ? 0 : v < 0 ? 1 : v === 0 ? 2 : v <= rms ? 3 : 4)
  const a = [0, 0, 0, 0, 0],
    b = [0, 0, 0, 0, 0],
    pool = [0, 0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const p = bin(x[i]),
      q = bin(x[x.length - 1 - i])
    a[p]++
    b[q]++
    pool[p]++
    pool[q]++
  }
  return Math.max(0, entropy(pool, 2 * n) - (entropy(a, n) + entropy(b, n)) / 2)
}

// Count diagonal strings of at least two matches. Each unordered pair is
// visited only once. Zero recurrence has zero matched diagonal points.
function recurrence(x) {
  const n = x.length
  const tolerance = 0.25 * Math.sqrt(center(x) / n)
  let hits = 0,
    diagonal = 0
  for (let d = 2; d < n; d++) {
    let streak = 0
    for (let j = d; j < n; j++) {
      if (Math.abs(x[j] - x[j - d]) <= tolerance) {
        hits++
        streak++
        if (streak === 2) diagonal += 2
        if (streak > 2) diagonal++
      } else streak = 0
    }
  }
  return [(200 * hits) / ((n - 1) * (n - 2)), hits ? (100 * diagonal) / hits : 0]
}

const information = [
  {
    id: 'sign-entropy',
    name: 'Directional Shannon Entropy',
    period: 40,
    min: 3,
    help: 'Uncertainty in bits of up, unchanged and down closes. Zero means one outcome. Equal frequencies give log₂(3) bits.',
    calc: changes((x) => {
      const bins = [0, 0, 0]
      for (const d of x) bins[symbol(d)]++
      return entropy(bins, x.length)
    }),
  },
  {
    id: 'permutation-entropy',
    name: 'Permutation Entropy',
    alias: 'Bandt–Pompe PE',
    period: 96,
    min: 8,
    help: 'Normalized entropy of overlapping four-close orderings. Earlier bars rank first on ties. Near 1 means many similarly frequent patterns.',
    calc: closes(permutationEntropy),
  },
  {
    id: 'dispersion-entropy',
    name: 'Dispersion Entropy',
    alias: 'DispEn',
    period: 96,
    min: 8,
    help: 'Maps close changes to three classes using normal tercile cutoffs at the mean ±0.431 standard deviations. Measures diversity of three-step words on a 0–1 scale.',
    calc: changes((x) => {
      const cut = 0.43072729929545756 * Math.sqrt(center(x) / x.length)
      const bins = new Uint16Array(27)
      let code = 0
      for (let i = 0; i < x.length; i++) {
        code = (code % 9) * 3 + (x[i] < -cut ? 0 : x[i] > cut ? 2 : 1)
        if (i >= 2) bins[code]++
      }
      return entropy(bins, x.length - 2) / Math.log2(27)
    }),
  },
  {
    id: 'sample-entropy',
    name: 'Sample Entropy',
    alias: 'SampEn',
    period: 48,
    min: 8,
    max: 96,
    help: 'Negative natural log of how often similar two-close sequences also match on a third close. Tolerance is 0.2 population standard deviations. Blank without a three-close match.',
    calc: closes(sampleEntropy),
  },
  {
    id: 'lempel-ziv',
    name: 'Lempel–Ziv Phrase Count',
    alias: 'LZ78 complexity',
    period: 64,
    min: 6,
    help: 'Parses up, flat and down steps into new dictionary phrases, counting any final incomplete phrase. More phrases at the same window length suggest less repetition.',
    calc: changes(lzPhrases),
  },
  {
    id: 'sign-information',
    name: 'Directional Mutual Information',
    alias: 'AMI',
    period: 64,
    min: 6,
    help: 'Shared information in bits between consecutive up, flat or down steps. Both reversals and continuations can raise it. Small samples tend to read high.',
    calc: changes(signInformation),
  },
  {
    id: 'range-transfer',
    name: 'Direction to Range Transfer Entropy',
    alias: 'TE',
    period: 80,
    min: 10,
    help: 'Information in bits from the previous close direction about whether high–low range grows, given previous range growth. Finite samples can read high. Does not establish causality.',
    calc: rangeTransfer,
  },
  {
    id: 'distribution-shift',
    name: 'Jensen–Shannon Regime Divergence',
    alias: 'JSD',
    period: 60,
    min: 8,
    help: 'Compares two equal halves of close changes using five bins split at zero and ±pooled RMS. Skips an odd middle step. Zero means matching frequencies, 1 means disjoint bins.',
    calc: changes(distributionShift),
  },
  {
    id: 'surprise',
    name: 'Directional Surprisal',
    alias: 'Self-information',
    period: 30,
    help: 'Rarity in bits of the latest up, flat or down close. Uses the preceding N changes and adds half an observation per outcome. Higher means less common.',
    calc(t, n) {
      if (t.i < n + 1) return NaN
      const now = Math.sign(t.b().close - t.b(1).close)
      if (!Number.isFinite(now)) return NaN
      let hits = 0
      for (let j = 1; j <= n; j++) {
        const d = Math.sign(t.b(j).close - t.b(j + 1).close)
        if (!Number.isFinite(d)) return NaN
        if (d === now) hits++
      }
      return Math.log2((n + 1.5) / (hits + 0.5))
    },
  },
  {
    id: 'recurrence',
    name: 'Recurrence Quantification',
    alias: 'RQA',
    period: 40,
    min: 6,
    max: 80,
    lines: ['Recurrence %', 'Determinism %'],
    help: 'Share of nonadjacent close pairs within 0.25 standard deviations, and share of matches in parallel sequences of at least two. Both read zero without matches.',
    calc: closes(recurrence),
  },
  {
    id: 'fisher-information',
    name: 'Discrete Fisher Information',
    period: 64,
    min: 8,
    help: 'Sum of squared differences between square roots of adjacent close frequencies in eight equal price bins. High values indicate abrupt changes in occupancy across prices. Flat windows read zero.',
    calc: closes((x) => {
      const [lo, hi] = span(x)
      if (hi === lo) return 0
      const counts = new Uint16Array(8)
      for (const v of x) counts[Math.min(7, Math.floor((8 * (v - lo)) / (hi - lo)))]++
      let total = 0
      for (let i = 1; i < 8; i++) total += (Math.sqrt(counts[i]) - Math.sqrt(counts[i - 1])) ** 2
      return total / x.length
    }),
  },
]

// Biased autocovariances with a common denominator for the Yule–Walker
// equations.
function acf(x, lags) {
  const ss = center(x)
  if (!(ss > 0)) return null
  const r = [1]
  for (let k = 1; k <= lags; k++) {
    let sum = 0
    for (let i = k; i < x.length; i++) sum += x[i] * x[i - k]
    r.push(sum / ss)
  }
  return r
}

function partial(x) {
  const r = acf(x, 4)
  if (!r) return NaN
  let coefficients = [0, r[1]]
  const result = []
  for (let k = 2; k <= 4; k++) {
    let top = r[k],
      bottom = 1
    for (let i = 1; i < k; i++) {
      top -= coefficients[i] * r[k - i]
      bottom -= coefficients[i] * r[i]
    }
    const last = ratio(top, bottom)
    const next = [0]
    for (let i = 1; i < k; i++) next.push(coefficients[i] - last * coefficients[k - i])
    next.push(last)
    coefficients = next
    result.push(last)
  }
  return result
}

// Inner products of double-centered absolute-distance matrices, without
// storing the matrices. Only row sums and the three raw products are needed.
function distanceCorrelation(x) {
  const m = x.length - 1
  const rowsA = new Float64Array(m),
    rowsB = new Float64Array(m)
  let aa = 0,
    bb = 0,
    ab = 0
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < i; j++) {
      const a = Math.abs(x[i] - x[j]),
        b = Math.abs(x[i + 1] - x[j + 1])
      rowsA[i] += a
      rowsA[j] += a
      rowsB[i] += b
      rowsB[j] += b
      aa += 2 * a * a
      bb += 2 * b * b
      ab += 2 * a * b
    }
  }
  let sumA = 0,
    sumB = 0
  for (let i = 0; i < m; i++) {
    const a = rowsA[i],
      b = rowsB[i]
    sumA += a
    sumB += b
    aa -= (2 * a * a) / m
    bb -= (2 * b * b) / m
    ab -= (2 * a * b) / m
  }
  aa += (sumA / m) ** 2
  bb += (sumB / m) ** 2
  ab += (sumA * sumB) / (m * m)
  if (!(aa > 0 && bb > 0)) return NaN
  return Math.sqrt(Math.min(1, Math.max(0, ab / Math.sqrt(aa * bb))))
}

function runsZ(x) {
  let up = 0,
    down = 0,
    runs = 0,
    last = 0
  for (const d of x) {
    if (!d) continue
    if (d > 0) up++
    else down++
    if (Math.sign(d) !== last) runs++
    last = Math.sign(d)
  }
  const n = up + down
  if (n < 3 || !up || !down) return NaN
  const m = (2 * up * down) / n
  return ratio(runs - 1 - m, Math.sqrt((m * (m - 1)) / (n - 1)))
}

// Average ranks preserve ties, with arbitrary zero-based origin.
function ranks(x) {
  const values = new Float64Array(x).sort()
  const rank = new Map()
  for (let start = 0, end; start < x.length; start = end) {
    end = start + 1
    while (end < x.length && values[end] === values[start]) end++
    rank.set(values[start], (start + end - 1) / 2)
  }
  for (let i = 0; i < x.length; i++) x[i] = rank.get(x[i])
  return x
}

function pettitt(x) {
  const r = ranks(x),
    n = x.length
  let running = 0,
    best = 0
  for (let i = 0; i < n - 1; i++) {
    running += 2 * r[i] - (n - 1)
    if (Math.abs(running) > Math.abs(best)) best = running
  }
  return best / Math.floor((n * n) / 4)
}

const dependence = [
  {
    id: 'acf',
    name: 'Price Change Autocorrelation',
    alias: 'ACF',
    period: 40,
    min: 4,
    levels: [0],
    help: 'Lag-one autocorrelation of demeaned point changes, using the full window sum of squares. Positive values indicate persistence, negatives indicate reversal.',
    calc: changes((x) => acf(x, 1)?.[1] ?? NaN),
  },
  {
    id: 'pacf',
    name: 'Partial Autocorrelation',
    alias: 'PACF',
    period: 64,
    min: 10,
    levels: [0],
    lines: ['Lag 2', 'Lag 3', 'Lag 4'],
    help: 'Yule–Walker partial autocorrelations of close changes. Each lag accounts for shorter lags. Positive suggests persistence after this adjustment.',
    calc: changes(partial),
  },
  {
    id: 'distance-correlation',
    name: 'Serial Distance Correlation',
    alias: 'dCor',
    period: 40,
    min: 6,
    max: 72,
    help: 'Distance correlation of adjacent close changes, from 0 to 1. Captures nonlinear dependence without indicating direction. Uses the biased sample estimator, which can read high in small windows.',
    calc: changes(distanceCorrelation),
  },
  {
    id: 'bicorrelation',
    name: 'Lagged Bicorrelation',
    period: 60,
    min: 6,
    levels: [0],
    help: 'Mean product of three consecutive standardized close changes. Large magnitudes suggest three-way dependence that pairwise correlations can miss.',
    calc: changes((x) => {
      const n = x.length,
        sd = Math.sqrt(center(x) / n)
      let total = 0
      for (let j = 2; j < n; j++) total += x[j - 2] * x[j - 1] * x[j]
      return ratio(total, (n - 2) * sd ** 3)
    }),
  },
  {
    id: 'time-asymmetry',
    name: 'Ramsey–Rothman Time Asymmetry',
    period: 60,
    min: 6,
    levels: [0],
    help: 'Mean of a²b − ab² for successive standardized close changes a and b. Reversing the sequence changes the sign. Large magnitudes suggest temporal asymmetry.',
    calc: changes((x) => {
      const n = x.length,
        sd = Math.sqrt(center(x) / n)
      let total = 0
      for (let i = 1; i < n; i++) total += x[i - 1] * x[i] * (x[i - 1] - x[i])
      return ratio(total, (n - 1) * sd ** 3)
    }),
  },
  {
    id: 'runs-test',
    name: 'Wald–Wolfowitz Runs Test',
    alias: 'Sign runs Z',
    period: 50,
    min: 4,
    levels: [0],
    help: 'Run-count Z-score for a random ordering of the observed up and down steps. Flat steps are removed. Positive means more runs, negative means longer streaks. No continuity correction.',
    calc: changes(runsZ),
  },
  {
    id: 'bartels',
    name: 'Bartels Rank Test',
    alias: 'Rank von Neumann ratio',
    period: 40,
    min: 4,
    levels: [2],
    help: 'Squared successive differences of close ranks divided by rank dispersion. Ties use average ranks. Random order has a reference of 2. Lower values suggest smooth movement.',
    calc: closes((x) => {
      const r = ranks(x),
        ss = center(r)
      let total = 0
      for (let i = 1; i < r.length; i++) total += (r[i] - r[i - 1]) ** 2
      return ratio(total, ss)
    }),
  },
  {
    id: 'cox-stuart',
    name: 'Cox–Stuart Trend Test',
    period: 40,
    min: 6,
    levels: [0],
    help: 'Pairs closes in the first half with the second, omitting an odd middle bar and tied pairs. Up minus down pairs divided by the square root of non-ties. Positive indicates a rise.',
    calc: closes((x) => {
      const half = Math.floor(x.length / 2)
      let count = 0,
        total = 0
      for (let i = 0; i < half; i++) {
        const s = Math.sign(x[x.length - half + i] - x[i])
        total += s
        if (s) count++
      }
      return ratio(total, Math.sqrt(count))
    }),
  },
  {
    id: 'pettitt',
    name: 'Pettitt Change Point',
    period: 60,
    min: 6,
    levels: [0],
    help: 'Strongest split in ranked price changes, scaled by the maximum possible rank contrast. Positive means larger earlier changes. Ties use average ranks. The earliest split wins a tie.',
    calc: changes(pettitt),
  },
  {
    id: 'cusum-bridge',
    name: 'Standardized CUSUM Bridge',
    period: 50,
    min: 4,
    levels: [0],
    help: 'Largest signed departure from the straight path between the first and last close over N moves, in units of root summed squared demeaned changes. Positive means price ran ahead of the path.',
    calc: changes((x) => {
      const norm = Math.sqrt(center(x))
      let path = 0,
        peak = 0
      for (const d of x) {
        path += d
        if (Math.abs(path) > Math.abs(peak)) peak = path
      }
      return ratio(peak, norm)
    }),
  },
  {
    id: 'homogeneity',
    name: 'Standard Normal Homogeneity Test',
    alias: 'SNHT Alexandersson',
    period: 60,
    min: 6,
    help: 'Largest weighted shift in mean close changes among all possible splits. Uses the full window population variance. Large values suggest a shift or an isolated extreme, especially near the ends.',
    calc: changes((x) => {
      const n = x.length,
        ss = center(x)
      let total = 0,
        best = 0
      for (let k = 1; k < n; k++) {
        total += x[k - 1]
        best = Math.max(best, (total * total) / (k * (n - k)))
      }
      return ratio(n * n * best, ss)
    }),
  },
]

// Window runs include truncated end runs unless stated otherwise.
// A flat step has zero sign and separates strict runs in both directions.
function scanRuns(x, visit) {
  let start = 0,
    move = 0
  for (let i = 0; i < x.length; i++) {
    if (!x[i]) continue
    if (!move) start = i
    move += x[i]
    if (i + 1 === x.length || Math.sign(x[i + 1]) !== Math.sign(move)) {
      visit(i + 1 - start, move, start, i)
      move = 0
    }
  }
}

function runHazard(x) {
  const atRisk = [0, 0, 0],
    ended = [0, 0, 0]
  let age = 0
  for (let i = 0; i < x.length - 1; i++) {
    if (!x[i]) {
      age = 0
      continue
    }
    age = i && x[i - 1] * x[i] > 0 ? age + 1 : 1
    const bucket = Math.min(age, 3) - 1
    atRisk[bucket]++
    if (x[i + 1] * x[i] <= 0) ended[bucket]++
  }
  if (!atRisk[0]) return NaN
  return ended.map((v, i) => (100 * (v + 0.5)) / (atRisk[i] + 1))
}

function runMemory(x) {
  let last = 0,
    count = 0,
    a = 0,
    b = 0,
    aa = 0,
    bb = 0,
    ab = 0
  scanRuns(x, (size, move, start) => {
    if (start > 0 && x[start - 1] && last) {
      count++
      a += last
      b += size
      aa += last * last
      bb += size * size
      ab += size * last
    }
    last = size
  })
  return ratio(count * ab - a * b, Math.sqrt((count * aa - a * a) * (count * bb - b * b)))
}

function liveLeg(t) {
  const d = t.b().close - t.b(1).close
  const old = t.prev('leg', 0)
  return t.put('leg', Number.isFinite(d) ? (old * d > 0 ? old + d : d) : NaN)
}

function burstiness(x) {
  let energy = 0
  for (const d of x) energy += d * d
  const cutoff = energy / x.length
  let last = -1,
    intervals = 0,
    sum = 0,
    ss = 0
  for (let i = 0; i < x.length; i++) {
    if (x[i] * x[i] <= cutoff) continue
    if (last !== -1) {
      intervals++
      sum += i - last
      ss += (i - last) ** 2
    }
    last = i
  }
  if (intervals < 2) return NaN
  const spread = Math.sqrt(intervals * ss - sum * sum)
  return (spread - sum) / (spread + sum)
}

const runs = [
  {
    id: 'longest-runs',
    name: 'Longest Price Streaks',
    period: 40,
    lines: ['Up bars', 'Down bars'],
    help: 'Longest uninterrupted runs of higher and lower closes inside N changes. A flat step breaks a streak. Both counts are positive or zero.',
    calc: changes((x) => {
      let up = 0,
        down = 0
      scanRuns(x, (length, move) => {
        if (move > 0) up = Math.max(up, length)
        else down = Math.max(down, length)
      })
      return [up, down]
    }),
  },
  {
    id: 'alternation',
    name: 'Alternating Close Streak',
    help: 'Consecutive strict direction flips through the latest close. Two opposite changes count as one flip. Flat or continuing moves reset the count.',
    calc(t) {
      const a = t.b().close - t.b(1).close,
        b = t.b(1).close - t.b(2).close
      const flips = a * b < 0 ? t.prev('count', 0) + 1 : 0
      t.put('count', flips)
      return Number.isFinite(a + b) ? flips : NaN
    },
  },
  {
    id: 'run-distance',
    name: 'Live Streak Distance',
    levels: [0],
    histogram: true,
    help: 'Signed point move since the current sequence of higher or lower closes began. A flat close resets it to zero. A turn starts a new move.',
    calc: liveLeg,
  },
  {
    id: 'run-giveback',
    name: 'Prior Streak Retracement',
    levels: [100],
    help: 'Current streak distance as a percentage of the immediately preceding opposite streak. Over 100 means a full retracement and more. A flat close clears the comparison.',
    calc(t) {
      const previous = t.prev('leg', 0),
        current = liveLeg(t)
      const reference = t.put(
        'prior',
        current && previous ? (current * previous < 0 ? Math.abs(previous) : t.prev('prior')) : NaN,
      )
      return ratio(100 * Math.abs(current), reference)
    },
  },
  {
    id: 'run-amplitude',
    name: 'Completed Run Amplitude',
    period: 48,
    min: 6,
    lines: ['Up points', 'Down points'],
    help: 'Mean size in points of rising and falling close runs with both boundaries observed inside the window. Flat steps break runs. Requires a completed run each way.',
    calc: changes((x) => {
      let up = 0,
        down = 0,
        nu = 0,
        nd = 0
      scanRuns(x, (_, move, start, end) => {
        if (start === 0 || end === x.length - 1) return
        if (move > 0) {
          up += move
          nu++
        } else {
          down -= move
          nd++
        }
      })
      return nu && nd ? [up / nu, down / nd] : NaN
    }),
  },
  {
    id: 'streak-rank',
    name: 'Live Streak Duration Rank',
    period: 60,
    min: 6,
    help: 'Percent of completed streaks shorter than the active one, with half credit for ties. Excludes runs touching the left edge. Flat closes or no eligible comparisons leave a gap.',
    calc: changes((x) => {
      let count = 0,
        score = 0,
        age = 0
      const d = x[x.length - 1]
      if (!d) return NaN
      for (let j = x.length - 1; j >= 0 && x[j] * d > 0; j--) age++
      scanRuns(x, (size, _, start, end) => {
        if (start > 0 && end < x.length - 1) {
          count++
          score += size < age ? 1 : size === age ? 0.5 : 0
        }
      })
      return ratio(100 * score, count)
    }),
  },
  {
    id: 'run-hazard',
    name: 'Streak Termination Rates',
    alias: 'Run hazard',
    period: 80,
    min: 8,
    lines: ['Age 1', 'Age 2', 'Age 3+'],
    help: 'Rate of flat or opposite next moves by streak age, in percent. Counts from the left edge. Adds half a stop and half a continuation per group. Blank if all groups are empty.',
    calc: changes(runHazard),
  },
  {
    id: 'run-memory',
    name: 'Successive Run Length Correlation',
    period: 60,
    min: 8,
    levels: [0],
    help: 'Pearson correlation of adjacent opposite streak lengths. Includes edge runs clipped to the window. A flat step breaks the pairing. Negative suggests long runs often neighbor short ones.',
    calc: changes(runMemory),
  },
  {
    id: 'run-dominance',
    name: 'Largest Run Share',
    period: 40,
    help: 'Largest absolute move in one strict closing streak as a percentage of total distance traveled. Includes runs clipped at the window edges. High values point to one dominant leg.',
    calc: changes((x) => {
      let largest = 0,
        total = 0
      scanRuns(x, (_, move) => {
        largest = Math.max(largest, Math.abs(move))
        total += Math.abs(move)
      })
      return ratio(100 * largest, total)
    }),
  },
  {
    id: 'streak-pace',
    name: 'Streak Acceleration Balance',
    levels: [0],
    help: 'Timing of movement within the live streak of at least two rising or falling steps. The distance-weighted average step position runs from −1 early to +1 late. Equal steps read zero.',
    calc(t) {
      const d = t.b().close - t.b(1).close
      const old = t.prev('pace', null)
      const same = old && d * old.d > 0
      const age = same ? old.age + 1 : 1
      const weight = (same ? old.weight : 0) + Math.abs(d)
      const moment = (same ? old.moment : 0) + age * Math.abs(d)
      t.put('pace', { d, age, weight, moment })
      return same ? ((2 * moment) / weight - age - 1) / (age - 1) : NaN
    },
  },
  {
    id: 'burstiness',
    name: 'Large Move Burstiness',
    period: 64,
    min: 8,
    levels: [0],
    help: 'Measures spacing between absolute close changes above the window RMS. Interval deviation minus mean, divided by their sum. Near −1 means regular spacing. Requires three events.',
    calc: changes(burstiness),
  },
]

// Two-state forward filter. A flat sign means no observation, but the
// hidden state can still switch. No smoothed or retrospective estimates.
function persistenceFilter(t, n) {
  const a = t.b().close - t.b(1).close,
    b = t.b(1).close - t.b(2).close
  const p = t.prev('posterior', 0.5)
  const prior = p + (1 - 2 * p) / n
  const likelihood = a * b > 0 ? 0.65 : a * b < 0 ? 0.35 : 0.5
  const posterior = (prior * likelihood) / (prior * likelihood + (1 - prior) * (1 - likelihood))
  t.put('posterior', posterior)
  return Number.isFinite(a + b) ? 100 * posterior : NaN
}

// Marginal likelihood for an ordered sequence under a uniform prior on
// the up probability. Accumulating each predictive factor avoids factorials.
function signBreak(x) {
  const half = Math.floor(x.length / 2)
  const up = [0, 0, 0],
    down = [0, 0, 0]
  let logBF = 0
  for (let i = 0; i < x.length; i++) {
    if (x[i] === 0 || (i >= half && i < x.length - half)) continue
    const group = i < half ? 0 : 1
    const count = x[i] > 0 ? up : down
    const local = (count[group] + 1) / (up[group] + down[group] + 2)
    const pooled = (count[2] + 1) / (up[2] + down[2] + 2)
    logBF += Math.log2(local / pooled)
    count[group]++
    count[2]++
  }
  return up[0] + down[0] && up[1] + down[1] ? logBF : NaN
}

function firstPassage(x) {
  let ss = 0
  for (const d of x) ss += d * d
  if (ss === 0) return NaN
  const barrier = 2 * Math.sqrt(ss / x.length)
  let up = 0,
    down = 0
  for (let i = 0; i <= x.length - 5; i++) {
    let distance = 0
    for (let j = i; j < i + 5; j++) {
      distance += x[j]
      if (distance >= barrier) {
        up++
        break
      }
      if (distance <= -barrier) {
        down++
        break
      }
    }
  }
  return [(100 * up) / (x.length - 4), (100 * down) / (x.length - 4)]
}

function directionChanges(x) {
  let energy = 0
  for (let i = 1; i < x.length; i++) energy += (x[i] - x[i - 1]) ** 2
  if (!energy) return 0
  const threshold = 2 * Math.sqrt(energy / (x.length - 1))
  let hi = x[0],
    lo = x[0],
    direction = 0,
    turns = 0
  for (let i = 1; i < x.length; i++) {
    hi = Math.max(hi, x[i])
    lo = Math.min(lo, x[i])
    const next =
      direction <= 0 && x[i] - lo >= threshold
        ? 1
        : direction >= 0 && hi - x[i] >= threshold
          ? -1
          : direction
    if (next !== direction) {
      if (direction) turns++
      hi = lo = x[i]
      direction = next
    }
  }
  return turns
}

const transitions = [
  {
    id: 'sign-odds',
    name: 'Sign Transition Log Odds',
    period: 60,
    min: 4,
    levels: [0],
    help: 'Natural log of (up-up × down-down) divided by (up-down × down-up) counts, adding 0.5 to each cell. Ignores pairs containing a flat. Positive favors persistence. Requires both starting signs.',
    calc: changes((x) => {
      let uu = 0,
        ud = 0,
        du = 0,
        dd = 0
      for (let i = 1; i < x.length; i++) {
        if (!x[i - 1] || !x[i]) continue
        if (x[i - 1] > 0) {
          if (x[i] > 0) uu++
          else ud++
        } else {
          if (x[i] > 0) du++
          else dd++
        }
      }
      return uu + ud && du + dd
        ? Math.log(((uu + 0.5) * (dd + 0.5)) / ((ud + 0.5) * (du + 0.5)))
        : NaN
    }),
  },
  {
    id: 'pair-outcomes',
    name: 'Two-Step Sign Transitions',
    alias: 'Second-order Markov',
    period: 80,
    min: 6,
    lines: ['Up %', 'Flat %', 'Down %'],
    help: 'Historical outcomes immediately after the current pair of close directions, including flats. Uses all overlapping matches with a known next step in the window. Blank without matches.',
    calc: changes((x) => {
      const n = x.length,
        a = Math.sign(x[n - 2]),
        b = Math.sign(x[n - 1])
      const count = [0, 0, 0]
      let matches = 0
      for (let i = 2; i < n; i++) {
        if (Math.sign(x[i - 2]) !== a || Math.sign(x[i - 1]) !== b) continue
        count[1 - Math.sign(x[i])]++
        matches++
      }
      return matches ? count.map((v) => (100 * v) / matches) : NaN
    }),
  },
  {
    id: 'persistence-filter',
    name: 'Hidden Markov Persistence Filter',
    alias: 'HMM',
    period: 20,
    min: 3,
    levels: [50],
    help: 'Model weight in percent for a persistent state. Assumes 65% versus 35% continuation, equal initial odds and a 1/N chance of switching per bar. Flat pairs skip the evidence update. Parameters are fixed.',
    calc: persistenceFilter,
  },
  {
    id: 'sign-skill',
    name: 'Sign Transition Brier Skill',
    alias: 'BSS',
    period: 60,
    min: 6,
    levels: [0],
    help: 'Scores up probabilities learned from earlier pairs in the window, grouped by the preceding sign. Starts each group with one up and one down. Skips pairs with flats. Positive beats a constant 50% forecast.',
    calc: changes((x) => {
      const up = [1, 1],
        observations = [2, 2]
      let errors = 0,
        count = 0
      for (let i = 1; i < x.length; i++) {
        if (!x[i - 1] || !x[i]) continue
        const group = +(x[i - 1] > 0),
          outcome = +(x[i] > 0)
        const estimate = up[group] / observations[group]
        errors += (estimate - outcome) ** 2
        up[group] += outcome
        observations[group]++
        count++
      }
      return 1 - 4 * ratio(errors, count)
    }),
  },
  {
    id: 'sign-break',
    name: 'Direction Shift Bayes Factor',
    period: 60,
    min: 6,
    levels: [0],
    help: 'Log₂ evidence for separate up probabilities in the two halves versus one shared rate. Assumes independent nonflat signs and uniform priors. Omits flats and an odd middle step. Positive favors a split.',
    calc: changes(signBreak),
  },
  {
    id: 'reversal-depth',
    name: 'Immediate Reversal Depth',
    period: 40,
    min: 4,
    help: 'On successive opposite moves, averages the percentage of the first close change erased by the second. Capped at 100 per pair. Blank without reversals.',
    calc: changes((x) => {
      let total = 0,
        pairs = 0
      for (let i = 1; i < x.length; i++)
        if (x[i - 1] * x[i] < 0) {
          total += Math.min(1, -x[i] / x[i - 1])
          pairs++
        }
      return ratio(100 * total, pairs)
    }),
  },
  {
    id: 'shock-response',
    name: 'Large Move Follow-Through',
    period: 60,
    min: 6,
    levels: [0],
    help: 'After absolute close changes above the window RMS, averages the next point move aligned with the shock direction. Negative means a fade on average. Only uses observed next steps.',
    calc: changes((x) => {
      let energy = 0,
        total = 0,
        count = 0
      for (const d of x) energy += d * d
      for (let i = 1; i < x.length; i++)
        if (x[i - 1] ** 2 > energy / x.length) {
          total += Math.sign(x[i - 1]) * x[i]
          count++
        }
      return ratio(total, count)
    }),
  },
  {
    id: 'double-flip',
    name: 'Double Reversal Rate',
    period: 40,
    min: 4,
    help: 'Percent of strict sign reversals that immediately reverse again. A flat third move counts as no second reversal. Excludes the latest pair until a third step is visible.',
    calc: changes((x) => {
      let flips = 0,
        doubles = 0
      for (let i = 2; i < x.length; i++)
        if (x[i - 2] * x[i - 1] < 0) {
          flips++
          if (x[i - 1] * x[i] < 0) doubles++
        }
      return ratio(100 * doubles, flips)
    }),
  },
  {
    id: 'extremogram',
    name: 'Absolute Move Extremogram',
    period: 80,
    min: 12,
    lines: ['Lag 1', 'Lag 2', 'Lag 3'],
    help: 'After an absolute change strictly above the window’s nearest-rank 80th percentile, how often does another exceedance occur one, two or three bars later? Percentages use starts with all three outcomes known.',
    calc: changes((x) => {
      const sorted = new Float64Array(x.length)
      for (let i = 0; i < x.length; i++) sorted[i] = Math.abs(x[i])
      sorted.sort()
      const cut = sorted[Math.ceil(x.length * 0.8) - 1]
      const hits = [0, 0, 0]
      let total = 0
      for (let i = 0; i < x.length - 3; i++)
        if (Math.abs(x[i]) > cut) {
          total++
          for (let j = 1; j <= 3; j++) if (Math.abs(x[i + j]) > cut) hits[j - 1]++
        }
      return total ? hits.map((v) => (100 * v) / total) : NaN
    }),
  },
  {
    id: 'round-trip',
    name: 'Three-Bar Round Trip Rate',
    period: 40,
    min: 6,
    help: 'Percent of nonflat steps that close back at or across the starting price within the next three bars. Counts overlapping events with a complete follow-up.',
    calc: closes((x) => {
      let trips = 0,
        count = 0
      for (let i = 1; i < x.length - 3; i++) {
        const d = x[i] - x[i - 1]
        if (!d) continue
        count++
        for (let j = 1; j <= 3; j++)
          if ((x[i + j] - x[i - 1]) * d <= 0) {
            trips++
            break
          }
      }
      return ratio(100 * trips, count)
    }),
  },
  {
    id: 'first-passage',
    name: 'Two-Sided First Passage',
    period: 60,
    min: 8,
    lines: ['Upper first %', 'Lower first %'],
    help: 'Percent of five-step paths first closing two window RMS moves above or below their start. Includes paths touching neither barrier in the denominator. Threshold estimated over the full window.',
    calc: changes(firstPassage),
  },
  {
    id: 'directional-changes',
    name: 'Directional Change Count',
    alias: 'DC events',
    period: 50,
    min: 6,
    help: 'Counts reversals of at least two window RMS close changes from the running extreme. The first threshold move sets the direction. Each new window recomputes the threshold.',
    calc: closes(directionChanges),
  },
]

// Unstandardized deviation from independent embedding probabilities.
// Use exactly the same observations for the two correlation integrals.
function bdsGap(x) {
  const n = x.length
  const tolerance = Math.sqrt(center(x) / n)
  let pairs = 0,
    both = 0
  for (let i = 0; i < n - 2; i++) {
    for (let j = i + 1; j < n - 1; j++) {
      if (Math.abs(x[i] - x[j]) > tolerance) continue
      pairs++
      if (Math.abs(x[i + 1] - x[j + 1]) <= tolerance) both++
    }
  }
  const total = ((n - 1) * (n - 2)) / 2
  return both / total - (pairs / total) ** 2
}

function hjorth(x) {
  const first = new Array(x.length - 1)
  const second = new Array(x.length - 2)
  for (let i = 1; i < x.length; i++) {
    first[i - 1] = x[i] - x[i - 1]
    if (i > 1) second[i - 2] = first[i - 1] - first[i - 2]
  }
  const v = center(x) / x.length,
    d = center(first) / first.length,
    dd = center(second) / second.length
  return ratio(Math.sqrt(v * dd), d)
}

// Lower bound of each tail gives a strictly increasing subsequence, so
// equal closes never extend either length.
function subsequence(x, sign) {
  const tails = []
  for (const price of x) {
    const value = price * sign
    let lo = 0,
      hi = tails.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (tails[m] < value) lo = m + 1
      else hi = m
    }
    tails[lo] = value
  }
  return tails.length
}

function repeatedWord(x) {
  for (let i = 0; i < x.length; i++) x[i] = Math.sign(x[i])
  let best = 0
  for (let d = 1; d < x.length - best; d++) {
    if (d <= best) continue
    let length = 0
    for (let j = d; j < x.length; j++) {
      length = x[j] === x[j - d] ? length + 1 : 0
      if (length > best) best = length
      if (length === d) break
    }
  }
  return best
}

// In a horizontal visibility graph both endpoints must strictly exceed
// all intervening prices. An equal-height node hides earlier equal nodes.
function visibility(x) {
  const stack = []
  let edges = 0
  for (const price of x) {
    while (stack.length && stack[stack.length - 1] < price) {
      stack.pop()
      edges++
    }
    if (stack.length) {
      edges++
      if (stack[stack.length - 1] === price) stack.pop()
    }
    stack.push(price)
  }
  return (2 * edges) / x.length
}

function integratedTime(x) {
  const ss = center(x)
  if (!ss) return NaN
  let tau = 1
  const limit = Math.min(12, Math.floor(x.length / 4))
  for (let k = 1; k <= limit; k++) {
    let sum = 0
    for (let i = k; i < x.length; i++) sum += x[i] * x[i - k]
    if (sum <= 0) break
    tau += (2 * sum) / ss
  }
  return tau
}

function editDistance(x) {
  const half = Math.floor(x.length / 2)
  const row = new Uint16Array(half + 1)
  const words = x.map(Math.sign)
  for (let j = 0; j <= half; j++) row[j] = j
  for (let i = 1; i <= half; i++) {
    let diagonal = i - 1
    row[0] = i
    for (let j = 1; j <= half; j++) {
      const saved = row[j]
      const cost = words[i - 1] === words[x.length - half + j - 1] ? 0 : 1
      row[j] = Math.min(saved + 1, row[j - 1] + 1, diagonal + cost)
      diagonal = saved
    }
  }
  return (100 * row[half]) / half
}

function reversalFano(x) {
  const blocks = Math.floor((x.length - 1) / 5)
  let sum = 0,
    ss = 0
  for (let i = x.length - 1; i >= 5; i -= 5) {
    let flips = 0
    for (let k = i; k > i - 5; k--) if (x[k] * x[k - 1] < 0) flips++
    sum += flips
    ss += flips * flips
  }
  return ratio(blocks * ss - sum * sum, blocks * sum)
}

const paths = [
  {
    id: 'bds-gap',
    name: 'BDS Correlation Integral Gap',
    period: 40,
    min: 6,
    max: 80,
    levels: [0],
    help: 'Two-step match frequency minus squared one-step frequency for close changes, using one population standard deviation as tolerance. Excludes self matches. Raw dependence measure without significance scaling.',
    calc: changes(bdsGap),
  },
  {
    id: 'occupation',
    name: 'Positive Occupation Time',
    alias: 'Arcsine law',
    period: 40,
    levels: [50],
    help: 'Percent of closes above the close N bars ago over the subsequent N bars. Ties count half. Long stays on one side also occur in random walks.',
    calc: changes((x) => {
      let sum = 0,
        above = 0
      for (const d of x) {
        sum += d
        above += sum > 0 ? 1 : sum === 0 ? 0.5 : 0
      }
      return (100 * above) / x.length
    }),
  },
  {
    id: 'last-crossing',
    name: 'Last Origin Crossing',
    period: 40,
    help: 'Bars since the close last touched or crossed the first close in the window. A gap across the level counts on the arrival bar. The first close seeds the clock.',
    calc: closes((x) => {
      const level = x[0]
      let last = 0
      for (let i = 1; i < x.length; i++) {
        if (x[i] === level || (x[i] - level) * (x[i - 1] - level) < 0) last = i
      }
      return x.length - 1 - last
    }),
  },
  {
    id: 'mean-crossings',
    name: 'Mean Crossing Count',
    period: 30,
    min: 3,
    help: 'Counts changes of side around the window’s fixed mean close. Closes exactly on the mean are skipped. More crossings suggest more back-and-forth movement.',
    calc: closes((x) => {
      center(x)
      let last = 0,
        count = 0
      for (const d of x) {
        if (!d) continue
        if (d * last < 0) count++
        last = d
      }
      return count
    }),
  },
  {
    id: 'hjorth',
    name: 'Hjorth Complexity',
    period: 40,
    min: 5,
    help: 'Mobility of close changes divided by mobility of closes. Mobility is the ratio of first-difference deviation to level deviation. Larger values indicate a wider mix of time scales.',
    calc: closes(hjorth),
  },
  {
    id: 'records',
    name: 'Closing Record Counts',
    period: 40,
    lines: ['New highs', 'New lows'],
    help: 'Counts strict new closing highs and lows as the window unfolds from its first close. The first close is a reference only. Repeated records on one side highlight sustained extension.',
    calc: closes((x) => {
      let hi = x[0],
        lo = x[0],
        up = 0,
        down = 0
      for (const v of x) {
        if (v > hi) {
          hi = v
          up++
        }
        if (v < lo) {
          lo = v
          down++
        }
      }
      return [up, down]
    }),
  },
  {
    id: 'subsequences',
    name: 'Longest Monotone Subsequences',
    alias: 'LIS LDS',
    period: 40,
    lines: ['Rising', 'Falling'],
    help: 'Longest strictly rising and falling chains of closes in chronological order. Intermediate bars may be skipped. Lengths count closes, including the first member.',
    calc: closes((x) => [subsequence(x, 1), subsequence(x, -1)]),
  },
  {
    id: 'repeat',
    name: 'Longest Repeated Sign Pattern',
    period: 48,
    min: 4,
    max: 96,
    help: 'Length in steps of the longest up, flat and down sequence appearing twice without overlap. Zero means no repeated symbol. Long readings can also result from a one-way trend.',
    calc: changes(repeatedWord),
  },
  {
    id: 'visibility',
    name: 'Horizontal Visibility Degree',
    alias: 'HVG',
    period: 40,
    min: 4,
    help: 'Average number of other closes visible from each bar over strictly lower intervening closes. Adjacent bars always connect. Higher values indicate more links across valleys.',
    calc: closes(visibility),
  },
  {
    id: 'integrated-time',
    name: 'Integrated Autocorrelation Time',
    alias: 'IAT',
    period: 64,
    min: 8,
    help: 'One plus twice the sum of initial positive autocorrelations of close changes. Stops before a nonpositive lag, up to 12 lags or N/4 if smaller. Higher values indicate longer positive memory.',
    calc: changes(integratedTime),
  },
  {
    id: 'edit-distance',
    name: 'Directional Edit Distance',
    alias: 'Levenshtein',
    period: 40,
    min: 6,
    max: 96,
    help: 'Fewest inserts, deletions and substitutions to turn the first half of close directions into the second, as a percent of half length. Treats flats as a third sign. Skips an odd middle step.',
    calc: changes(editDistance),
  },
  {
    id: 'reversal-fano',
    name: 'Reversal Fano Factor',
    period: 51,
    min: 11,
    help: 'Population variance divided by mean count of strict reversals in complete five-pair blocks from the latest bar. Flat pairs never reverse. Zero means equal positive counts. Blank without reversals.',
    calc: changes(reversalFano),
  },
]

export default [...geometry, ...information, ...dependence, ...runs, ...transitions, ...paths]
