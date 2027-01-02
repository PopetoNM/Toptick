// Fixed seed and distinct IDs so a saved practice replay can never be reopened
// against the user's live archives (or their old bundled source IDs).
const day = 86400
export const practiceStart = Date.UTC(2026, 10, 30) / 1000 / day
export const practice = (id) => /^(?:pair|MNQ|MES)-demo-1$/.test(id)
const count = 8 * 3600
export function addPractice(index) {
  for (const name of ['MNQ', 'MES']) {
    const days = {}
    for (let d = practiceStart; d < practiceStart + 5; d++) {
      const t = d * day + 8 * 3600
      days[d] = [t, t + count - 1, count]
    }
    index[name + '-demo-1'] ??= {
      days,
      first: days[practiceStart][0],
      cursor: days[practiceStart + 4][1],
      rows: count * 5,
    }
  }
}
export function generatePractice(id, days, step = 1) {
  if (
    !practice(id) ||
    ![1, 60].includes(step) ||
    days.some((d) => !Number.isInteger(d) || d < practiceStart || d >= practiceStart + 5)
  )
    throw Error('Unknown practice history.')
  const out = new Int32Array(((days.length * count) / step) * 6)
  let n = 0
  for (const d of days) {
    let seed = 0x50325 + d
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const nq = id.startsWith('MNQ')
    let value = nq ? 2000000 : 500000
    for (let i = 0; i < count; i++) {
      const shared = random() - 0.5,
        n1 = random() - 0.5,
        n2 = random() - 0.5
      const diff = (shared + (nq ? n1 : n2) * 0.7) * (nq ? 5 : 1.6)
      const close = value + 25 * Math.round(diff)
      const high = Math.max(close, value) + (random() < 0.12 ? 25 : 0)
      const low = Math.min(close, value) - (random() < 0.12 ? 25 : 0)
      const volume = 1 + Math.floor(random() * 32)
      if (i % step === 0) {
        out[n++] = d * day + 8 * 3600 + i
        out[n++] = value
        out[n++] = high
        out[n++] = low
        out[n++] = close
        out[n++] = volume
      } else {
        out[n - 4] = Math.max(out[n - 4], high)
        out[n - 3] = Math.min(out[n - 3], low)
        out[n - 2] = close
        out[n - 1] += volume
      }
      value = close
    }
  }
  return out
}
