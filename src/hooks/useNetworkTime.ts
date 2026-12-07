import { useCallback, useEffect, useRef, useState } from 'react'
import { TIME_API_URL, TIME_API_TIMEOUT_MS, parseTimeApi, compensateTimeSample, type TimeSample } from '../utils/timeApi'

import { WORKER_TIME_API_URL, WORKER_TIME_TIMEOUT_MS, parseWorkerTime, compensateWorkerSample } from '../utils/workerTime'

const source = WORKER_TIME_API_URL ? 'Cloudflare Worker' : 'TimeAPI.io'

type SyncState = { status: 'syncing' | 'synced' | 'holdover' | 'error'; roundTripMs?: number; message?: string }
const MAX_HOLDOVER_MS = 15 * 60 * 1000

export const useNetworkTime = () => {
  const anchor = useRef<TimeSample | null>(null)
  const [state, setState] = useState<SyncState>({ status: 'syncing' })
  const [retry, setRetry] = useState(0)
  const resync = useCallback(() => setRetry((value) => value + 1), [])
  const now = useCallback(() => {
    const current = anchor.current
    if (!current) return null
    const elapsed = performance.now() - current.monoMs
    if (elapsed > MAX_HOLDOVER_MS || elapsed < 0) return null
    return current.serverTimeMs + elapsed
  }, [])

  useEffect(() => {
    let cancelled = false
    let busy = false
    let controller: AbortController | undefined
    const sync = async () => {
      if (busy || cancelled) return
      busy = true
      setState((previous) => ({ ...previous, status: 'syncing' }))
      let best: TimeSample | null = null
      // Prefer the shortest of three round trips to reduce TLS/queueing bias.
      for (let index = 0; index < 3 && !cancelled; index++) {
        controller = new AbortController()
        const timeout = window.setTimeout(() => controller?.abort(), WORKER_TIME_API_URL ? WORKER_TIME_TIMEOUT_MS : TIME_API_TIMEOUT_MS)
        const sent = performance.now()
        try {
          const response = await fetch(WORKER_TIME_API_URL || TIME_API_URL, { cache: 'no-store', signal: controller.signal })
          if (!response.ok || response.headers.get('age') && Number(response.headers.get('age')) > 0) throw new Error('Unavailable or cached time')
          const data = await response.json()
          const received = performance.now()
          if (cancelled) return
          const sample = WORKER_TIME_API_URL
            ? compensateWorkerSample(parseWorkerTime(data), sent, received)
            : compensateTimeSample(parseTimeApi(data), sent, received)
          if (!best || (sample.networkDelayMs ?? sample.roundTripMs) < (best.networkDelayMs ?? best.roundTripMs)) {
            best = sample
            // Start immediately; later samples may improve the same anchor.
            anchor.current = sample
            setState({ status: 'synced', roundTripMs: sample.roundTripMs })
          }
        } catch {
          // Retain a valid sample from this batch or the last successful sync.
        } finally { clearTimeout(timeout) }
      }
      if (!cancelled && !best) {
        const usable = now() !== null
        setState({ status: usable ? 'holdover' : 'error', message: usable
          ? `${source} 재동기화 실패 · 마지막 동기화 시각으로 진행 중 (최대 15분)`
          : `${source} 연결 실패 · 재동기화를 눌러 주세요.` })
      }
      busy = false
    }
    const onVisible = () => { if (!document.hidden) void sync() }
    void sync()
    const timer = window.setInterval(() => { if (!document.hidden) void sync() }, 60000)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      cancelled = true
      controller?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [retry, now])

  return { now, state, resync, source }
}
