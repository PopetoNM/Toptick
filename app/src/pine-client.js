// The only bridge from chart data to Pine. Never pass the session, account,
// unrevealed feed, chart API, DOM objects, or executable code from a reply.
const pack = ({ time, open, high, low, close, volume }) => [time, open, high, low, close, volume]
const hex = /^#[\da-f]{6}([\da-f]{2})?$/i
export function parseStudy(json, count) {
  const result = JSON.parse(json)
  if (result?.error) throw Error(String(result.error).slice(0, 500))
  if (
    typeof result?.title !== 'string' ||
    typeof result.overlay !== 'boolean' ||
    !Array.isArray(result.inputs) ||
    result.inputs.length > 80 ||
    !Array.isArray(result.warnings) ||
    !Array.isArray(result.plots) ||
    !result.plots.length ||
    result.plots.length > 24 ||
    result.inputs.some((entry) => !/^in_\d+$/.test(entry.key) || typeof entry.title !== 'string') ||
    result.plots.some(
      (p) =>
        typeof p.title !== 'string' ||
        !hex.test(p.color) ||
        !Array.isArray(p.values) ||
        p.values.length !== count ||
        p.values.some((v) => v !== null && !Number.isFinite(v)) ||
        (p.colors &&
          (!Array.isArray(p.colors) ||
            p.colors.length !== count ||
            p.colors.some((c) => !hex.test(c)))),
    )
  )
    throw Error('The indicator returned invalid chart data.')
  return result
}
function nativeSend(message) {
  const pine = globalThis.webkit?.messageHandlers?.pine
  if (!pine) throw Error('Open Toptick to run Pine indicators.')
  return pine.postMessage(message)
}
export async function previewPine(source, inputs, { symbol, tf, now, rows }, send = nativeSend) {
  const id = crypto.randomUUID()
  const request = JSON.stringify({ source, inputs, symbol, tf, now, rows: rows.map(pack) })
  const count = rows.length
  try {
    return parseStudy(await send({ id, request }), count)
  } finally {
    await send({ id, close: true })
  }
}

// Only one in-flight request plus the latest desired chart state. We can
// discard intermediate screen frames because updateTail receives EVERY bar
// from the previous developing candle through the new end of the tape.
export function studyQueue(spec, symbol, paint, fail, send = nativeSend) {
  const id = crypto.randomUUID()
  let disposed = false,
    running = false,
    pending,
    last
  function stop() {
    if (disposed) return
    disposed = true
    pending = undefined
    try {
      send({ id, close: true }).catch(() => {})
    } catch {
      /* bridge unavailable */
    }
  }
  async function drain() {
    running = true
    try {
      while (!disposed && pending) {
        const { tf, now, rows } = pending
        pending = undefined
        // stream() can replace its last element or append while awaiting a
        // worker. The snapshot keeps matching values and timestamps together.
        const snapshot = rows.slice()
        const tail =
          last &&
          last.count > 1 &&
          snapshot[0] === last.first &&
          snapshot[last.count - 1]?.time === last.time
        const batch = tail ? snapshot.slice(last.count - 1) : snapshot
        const request = JSON.stringify({
          symbol,
          tf,
          now,
          rows: batch.map(pack),
          ...(tail ? { tail: true } : { source: spec.source, inputs: spec.inputs || {} }),
        })
        const json = await send({ id, request })
        if (disposed) return
        const result = parseStudy(json, snapshot.length)
        last = { count: snapshot.length, first: snapshot[0], time: snapshot.at(-1).time }
        paint(result, snapshot)
      }
    } catch (error) {
      if (!disposed) {
        stop()
        fail(error)
      }
    } finally {
      running = false
    }
  }
  return {
    update(rows, tf, now) {
      if (disposed) return
      pending = { rows, tf, now }
      if (!running) void drain()
    },
    stop,
  }
}
