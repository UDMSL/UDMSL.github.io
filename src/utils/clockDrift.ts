export type ClockAnchor = {
  offset: number
  monoMs: number
  rateError: number
  baseline: { offset: number; monoMs: number }
}

const MIN_BASELINE_MS = 4 * 60_000
const RESET_GAP_MS = 12 * 60_000
const MAX_RATE_ERROR = 100 / 1_000_000

// Calibrate performance.now() against successive network observations. A
// missing sync or a discontinuity can look like oscillator drift after sleep.
export function anchorAt(offset: number, monoMs: number, previous: ClockAnchor | null): ClockAnchor {
  const observation = { offset, monoMs }
  const gap = previous ? monoMs - previous.monoMs : 0
  if (!previous || gap <= 0 || gap > RESET_GAP_MS ||
    Math.abs(offset - previous.offset) > gap * MAX_RATE_ERROR + 5) {
    return { ...observation, rateError: 0, baseline: observation }
  }

  const elapsed = monoMs - previous.baseline.monoMs
  if (elapsed < MIN_BASELINE_MS) return { ...previous, ...observation }

  const measured = (offset - previous.baseline.offset) / elapsed
  if (Math.abs(measured) > MAX_RATE_ERROR) {
    return { ...observation, rateError: 0, baseline: observation }
  }

  // Average consecutive rates so one noisy observation largely cancels on
  // the next sync. Short manual retries do not restart the baseline.
  const rateError = (previous.rateError + measured) / 2
  return { ...observation, rateError, baseline: observation }
}

export function readAnchor(anchor: ClockAnchor, monoMs: number): number {
  return monoMs + anchor.offset + (monoMs - anchor.monoMs) * anchor.rateError
}
