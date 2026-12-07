import type { TimeSample } from './timeApi'

export const WORKER_TIME_API_URL = import.meta.env?.VITE_TIME_WORKER_URL || ''
export const WORKER_TIME_TIMEOUT_MS = 3000
export type WorkerTime = { receivedTimeMs: number; sentTimeMs: number }

export const parseWorkerTime = (data: unknown): WorkerTime => {
  if (!data || typeof data !== 'object') throw new Error('Invalid Worker time response')
  const value = data as Record<string, unknown>
  const received = value.receivedTimeMs
  const sent = value.sentTimeMs
  if (value.source !== 'cloudflare-worker' || value.timeZone !== 'UTC' ||
    typeof received !== 'number' || typeof sent !== 'number' ||
    !Number.isSafeInteger(received) || !Number.isSafeInteger(sent) ||
    received < Date.UTC(2020, 0, 1) || sent >= Date.UTC(2101, 0, 1) ||
    sent < received || sent - received > WORKER_TIME_TIMEOUT_MS) throw new Error('Invalid Worker UTC timestamps')
  return { receivedTimeMs: received, sentTimeMs: sent }
}

export const compensateWorkerSample = (time: WorkerTime, sent: number, received: number): TimeSample => {
  const roundTripMs = received - sent
  const serverProcessingMs = time.sentTimeMs - time.receivedTimeMs
  const networkDelayMs = roundTripMs - serverProcessingMs
  if (!Number.isFinite(sent) || !Number.isFinite(received) || !Number.isFinite(roundTripMs) ||
    !Number.isSafeInteger(time.receivedTimeMs) || !Number.isSafeInteger(time.sentTimeMs) ||
    roundTripMs < 0 || roundTripMs > WORKER_TIME_TIMEOUT_MS || serverProcessingMs < 0 || networkDelayMs < 0) {
    throw new Error('Worker response too slow or invalid')
  }
  // Assumes symmetric paths; Worker timestamps do not measure fine CPU time.
  return { serverTimeMs: time.sentTimeMs + networkDelayMs / 2, monoMs: received, roundTripMs, networkDelayMs }
}
