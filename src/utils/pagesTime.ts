export type PagesTimeSample = { dateMs: number; sent: number; received: number }

export const readPagesDate = (header: string | null): number => {
  const dateMs = header ? Date.parse(header) : NaN
  if (!Number.isFinite(dateMs) || dateMs < Date.UTC(2020, 0) || dateMs >= Date.UTC(2101, 0) || new Date(dateMs).toUTCString() !== header) {
    throw new Error('Invalid HTTP Date')
  }
  return dateMs
}

// Each HTTP Date covers one second. Keep both the full send/receive bounds
// and a narrower model that assumes equal outbound and inbound delays.
export function estimatePagesTime(samples: PagesTimeSample[]) {
  if (!samples.length) return null
  let lower = -Infinity
  let upper = Infinity
  let midpointLower = -Infinity
  let midpointUpper = Infinity
  let previousDate = -Infinity
  for (const { dateMs, sent, received } of samples) {
    if (dateMs < previousDate || received < sent) return null
    previousDate = dateMs
    const midpoint = (sent + received) / 2
    lower = Math.max(lower, dateMs - received)
    upper = Math.min(upper, dateMs + 1000 - sent)
    midpointLower = Math.max(midpointLower, dateMs - midpoint)
    midpointUpper = Math.min(midpointUpper, dateMs + 1000 - midpoint)
  }
  if (upper <= lower) return null
  const symmetric = midpointUpper > midpointLower
  const offset = symmetric ? (midpointLower + midpointUpper) / 2 : (lower + upper) / 2
  return {
    offset,
    width: symmetric ? midpointUpper - midpointLower : upper - lower,
    symmetric,
    crossed: previousDate > samples[0].dateMs,
    minRtt: Math.min(...samples.map(sample => sample.received - sample.sent)),
  }
}

// Aim the next request midpoint at the predicted tick. Each side of that
// tick selects one half of the remaining offset interval.
export function nextProbeDelay(estimate: NonNullable<ReturnType<typeof estimatePagesTime>>, now: number, timingBias = 0) {
  const arrival = now + estimate.offset + estimate.minRtt / 2 + timingBias
  const delay = Math.ceil(arrival / 1000) * 1000 - arrival
  // Skip a tick too close to schedule reliably.
  return delay < 8 ? delay + 1000 : delay
}

// Measure accumulated timer lateness and transit variation against the target.
export function updateTimingBias(bias: number, target: number, sample: PagesTimeSample) {
  const error = (sample.sent + sample.received) / 2 - target
  return Math.max(-5, Math.min(12, bias + Math.max(-2, Math.min(2, error * 0.6))))
}

export type EdgeSample = { offset: number; delay: number }

export function edgeSample(sample: PagesTimeSample, timer: string | null): EdgeSample | null {
  const match = /^S(\d{10})\.(\d{6}),VS0,VE(\d+)$/.exec(timer ?? '')
  if (!match) return null
  const { dateMs, sent, received } = sample
  const seconds = Number(match[1]) * 1000
  const fraction = Number(match[2]) / 1000
  const processing = Number(match[3])
  const delay = received - sent - processing

  // Some Pages edges round the whole seconds in S up while retaining the
  // original fraction. Use Date for the second, away from either boundary.
  const roundedUp = seconds === dateMs + 1000 && fraction >= 500
  if (seconds !== dateMs && !roundedUp) return null
  if (fraction < 10 || fraction + processing >= 990 ||
      !Number.isFinite(delay) || delay < 0 || delay > 500) return null

  return { offset: dateMs + fraction + (processing - sent - received) / 2, delay }
}

export function selectEdgeTime(samples: EdgeSample[]) {
  if (samples.length < 3) return null
  const fastest = [...samples].sort((a, b) => a.delay - b.delay).slice(0, 3)
  const [lo, median, hi] = fastest.map(sample => sample.offset).sort((a, b) => a - b)
  // Require at least two consistent readings even if the fastest one is bad.
  if (Math.min(median - lo, hi - median) > 2 + fastest[2].delay / 2) return null
  return { offset: median, minRtt: fastest[0].delay, spread: hi - lo }
}

export function requestWindow(sent: number, received: number, entry?: PerformanceResourceTiming) {
  if (entry && entry.requestStart >= sent && entry.responseStart > entry.requestStart &&
      entry.responseStart <= received) {
    return { sent: entry.requestStart, received: entry.responseStart }
  }
  return { sent, received }
}

export function akamaiSample(body: string, sent: number, received: number): EdgeSample | null {
  const match = /^(\d{10})\.(\d{3})$/.exec(body.trim())
  if (!match) return null
  const epoch = Number(match[1]) * 1000 + Number(match[2])
  const delay = received - sent
  if (epoch < Date.UTC(2020, 0) || epoch >= Date.UTC(2101, 0) ||
      !Number.isFinite(delay) || delay < 0 || delay > 500) return null
  return { offset: epoch - (sent + received) / 2, delay }
}

export type TimeSource = 'pages' | 'akamai'
type PreciseTime = NonNullable<ReturnType<typeof selectEdgeTime>>

export function chooseTime(pages: PreciseTime | null, akamai: PreciseTime | null, expected?: number) {
  if (!pages && !akamai) return null
  const difference = pages && akamai ? Math.abs(pages.offset - akamai.offset) : null
  const conflict = difference !== null && difference > 25
  let source: TimeSource = pages ? 'pages' : 'akamai'
  if (pages && akamai) {
    if (conflict) {
      const pagesNear = expected !== undefined && Math.abs(pages.offset - expected) <= 25
      const akamaiNear = expected !== undefined && Math.abs(akamai.offset - expected) <= 25
      if (akamaiNear && !pagesNear) source = 'akamai'
      if (!pagesNear && !akamaiNear && expected !== undefined) return null
      if (expected === undefined && pages.spread > 25 && akamai.spread <= 25) source = 'akamai'
    } else if (akamai.minRtt < pages.minRtt) {
      source = 'akamai'
    }
  }
  const estimate = source === 'pages' ? pages : akamai
  return estimate && { ...estimate, source, difference, conflict }
}
