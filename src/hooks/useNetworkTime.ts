import { useCallback, useEffect, useRef, useState } from 'react'
import { anchorAt, readAnchor, type ClockAnchor } from '../utils/clockDrift'
import {
  edgeSample, estimatePagesTime, nextProbeDelay, readPagesDate, requestWindow,
  selectEdgeTime, updateTimingBias, type PagesTimeSample,
} from '../utils/pagesTime'

const source = import.meta.env.DEV ? '로컬 개발 서버' : 'GitHub Pages'
const RESYNC_MS = 5 * 60_000
const BURST_MS = 13_000
const MAX_PROBES = 16
const EDGE_PROBES = 5

type SyncState =
  | { status: 'syncing' }
  | { status: 'synced'; details: string }
  | { status: 'holdover' | 'error'; message: string }

async function probe(signal: AbortSignal) {
  const url = new URL(import.meta.env.BASE_URL, window.location.href)
  url.searchParams.set('clock', crypto.randomUUID())
  const sent = performance.now()
  const response = await fetch(url, { method: 'HEAD', cache: 'no-store', signal, redirect: 'error' })
  const received = performance.now()
  if (!response.ok) throw new Error('Time probe failed')
  const dateMs = readPagesDate(response.headers.get('date'))
  // A HEAD response can finish before its resource timing entry is queued.
  await new Promise(resolve => window.setTimeout(resolve, 0))
  const entry = performance.getEntriesByName(url.href, 'resource')[0] as PerformanceResourceTiming | undefined
  const sample = { dateMs, ...requestWindow(sent, received, entry) }
  return { sample, edge: edgeSample(sample, response.headers.get('x-timer')) }
}

export const useNetworkTime = () => {
  const anchor = useRef<ClockAnchor | null>(null)
  const provisionalOffset = useRef<number | null>(null)
  const calibration = useRef<ClockAnchor | null>(null)
  const [state, setState] = useState<SyncState>({ status: 'syncing' })
  const [retry, setRetry] = useState(0)
  const resync = useCallback(() => setRetry(value => value + 1), [])
  const now = useCallback(() => {
    const mono = performance.now()
    if (anchor.current) return readAnchor(anchor.current, mono)
    return provisionalOffset.current === null ? null : mono + provisionalOffset.current
  }, [])

  useEffect(() => {
    let cancelled = false
    let controller: AbortController | undefined
    let nextSync: number | undefined
    let wake: (() => void) | undefined
    let delayTimer: number | undefined

    const sync = async () => {
      if (cancelled) return
      const samples: PagesTimeSample[] = []
      const edges = []
      let timingBias = 0
      let target: number | undefined
      const deadline = performance.now() + BURST_MS
      setState({ status: 'syncing' })
      for (let i = 0; i < MAX_PROBES && !cancelled; i++) {
        const remaining = deadline - performance.now()
        if (remaining <= 0) break
        controller = new AbortController()
        const timeout = window.setTimeout(() => controller?.abort(), Math.min(remaining, 3000))
        try {
          const { sample, edge } = await probe(controller.signal)
          if (cancelled) return
          samples.push(sample)
          if (edge) edges.push(edge)
          if (target !== undefined) timingBias = updateTimingBias(timingBias, target, sample)
          if (!anchor.current && samples.length === 1) {
            provisionalOffset.current = edge?.offset ?? sample.dateMs + 500 - (sample.sent + sample.received) / 2
          }
        } catch {
          if (cancelled) return
          if (i >= EDGE_PROBES - 1 || i >= 1 && !samples.length) break
          continue
        } finally {
          clearTimeout(timeout)
        }

        if (i + 1 === MAX_PROBES) break
        let delay = 150
        if (i + 1 >= EDGE_PROBES) {
          if (selectEdgeTime(edges)) break
          const estimate = estimatePagesTime(samples)
          if (!estimate || (estimate.crossed && (estimate.width <= 1 || !estimate.symmetric))) break
          const scheduled = performance.now()
          delay = nextProbeDelay(estimate, scheduled, timingBias)
          target = scheduled + delay + estimate.minRtt / 2 + timingBias
        }
        if (performance.now() + delay >= deadline) break
        await new Promise<void>(resolve => {
          wake = resolve
          delayTimer = window.setTimeout(resolve, delay)
        })
        wake = undefined
      }
      if (cancelled) return
      provisionalOffset.current = null
      const precise = selectEdgeTime(edges)
      const fallback = estimatePagesTime(samples)
      const mono = performance.now()
      if (precise) {
        const stable = precise.spread <= 5 && precise.minRtt <= 50
        anchor.current = anchorAt(precise.offset, mono, stable ? calibration.current : null)
        calibration.current = stable ? anchor.current : null
        setState({ status: 'synced', details: `X-Timer · 최소 왕복 지연 ${precise.minRtt.toFixed(1)} ms · 표본 간 차이 ${precise.spread.toFixed(2)} ms` })
      } else if (fallback?.crossed) {
        calibration.current = null
        anchor.current = anchorAt(fallback.offset, mono, null)
        setState({ status: 'synced', details: `Date · 초 경계 추정 폭 ${fallback.width.toFixed(2)} ms${fallback.symmetric ? ' (송수신 지연 동일 가정)' : ''}` })
      } else {
        setState(anchor.current
          ? { status: 'holdover', message: `${source} 재동기화 실패 · 마지막 동기화 시각으로 진행 중` }
          : { status: 'error', message: `${source} 시각을 확인하지 못했습니다 · 재동기화를 눌러 주세요.` })
      }
      nextSync = window.setTimeout(syncWhenVisible, RESYNC_MS)
    }

    function syncWhenVisible() {
      if (document.hidden) nextSync = window.setTimeout(syncWhenVisible, RESYNC_MS)
      else void sync()
    }

    void sync()
    return () => {
      cancelled = true
      provisionalOffset.current = null
      clearTimeout(nextSync)
      clearTimeout(delayTimer)
      wake?.()
      controller?.abort()
    }
  }, [retry])

  return { now, state, resync, source }
}
