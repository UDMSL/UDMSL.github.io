import { useCallback, useEffect, useRef, useState } from 'react'
import { anchorAt, readAnchor, type ClockAnchor } from '../utils/clockDrift'
import {
  akamaiSample, chooseTime, edgeSample, estimatePagesTime, nextProbeDelay,
  readPagesDate, requestWindow, selectEdgeTime, updateTimingBias,
  type EdgeSample, type PagesTimeSample, type TimeSource,
} from '../utils/pagesTime'

const pagesName = import.meta.env.DEV ? '로컬 개발 서버' : 'GitHub Pages'
const sourceNames = { pages: pagesName, akamai: 'Akamai' }
const RESYNC_MS = 5 * 60_000
const MAX_PROBES = 16
const PRECISE_PROBES = 5

type SyncState =
  | { status: 'syncing' }
  | { status: 'synced'; source: TimeSource; details: string }
  | { status: 'holdover' | 'error'; message: string }

async function probe(source: TimeSource, signal: AbortSignal) {
  const url = source === 'pages'
    ? new URL(import.meta.env.BASE_URL, window.location.href)
    : new URL('https://time.akamai.com/?ms')
  url.searchParams.set('clock', crypto.randomUUID())
  const sent = performance.now()
  const response = await fetch(url, {
    method: source === 'pages' ? 'HEAD' : 'GET',
    cache: 'no-store',
    credentials: 'omit',
    signal,
    redirect: 'error',
  })
  const received = performance.now()
  if (!response.ok) throw new Error('Time probe failed')
  const body = source === 'akamai' ? await response.text() : null
  // A HEAD response can finish before its resource timing entry is queued.
  await new Promise(resolve => window.setTimeout(resolve, 0))
  const entry = performance.getEntriesByName(url.href, 'resource')[0] as PerformanceResourceTiming | undefined
  const timing = requestWindow(sent, received, entry)
  if (source === 'akamai') {
    const precise = akamaiSample(body ?? '', timing.sent, timing.received)
    if (!precise) throw new Error('Invalid Akamai time')
    return { sample: null, precise }
  }
  const sample = { dateMs: readPagesDate(response.headers.get('date')), ...timing }
  return { sample, precise: edgeSample(sample, response.headers.get('x-timer')) }
}

export const useNetworkTime = () => {
  const anchor = useRef<ClockAnchor | null>(null)
  const provisionalOffset = useRef<number | null>(null)
  const calibration = useRef<{ source: TimeSource; anchor: ClockAnchor } | null>(null)
  const [state, setState] = useState<SyncState>({ status: 'syncing' })
  const [retry, setRetry] = useState(0)
  const resync = useCallback(() => setRetry(value => value + 1), [])
  const now = useCallback(() => {
    const mono = performance.now()
    if (anchor.current) return readAnchor(anchor.current, mono)
    return provisionalOffset.current === null ? null : mono + provisionalOffset.current
  }, [])

  useEffect(() => {
    const lifetime = new AbortController()
    const { signal } = lifetime
    let nextSync: number | undefined

    const sleep = (delay: number) => new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const timer = window.setTimeout(finish, delay)
      signal.addEventListener('abort', finish, { once: true })
    })

    const measure = (source: TimeSource) =>
      probe(source, AbortSignal.any([signal, AbortSignal.timeout(2000)]))

    const sync = async () => {
      if (signal.aborted) return
      setState({ status: 'syncing' })
      const deadline = performance.now() + 13_000
      const samples: PagesTimeSample[] = []

      const burst = async (source: TimeSource) => {
        const precise: EdgeSample[] = []
        for (let i = 0; i < PRECISE_PROBES && !signal.aborted; i++) {
          try {
            const reading = await measure(source)
            if (signal.aborted) break
            if (reading.sample) samples.push(reading.sample)
            if (reading.precise) precise.push(reading.precise)
            if (!anchor.current && provisionalOffset.current === null) {
              const sample = reading.sample
              provisionalOffset.current = reading.precise?.offset ??
                (sample ? sample.dateMs + 500 - (sample.sent + sample.received) / 2 : null)
            }
          } catch {
            // Stop waiting on a blocked source. Keep any samples already collected.
            break
          }
          if (i + 1 < PRECISE_PROBES) await sleep(150)
        }
        return selectEdgeTime(precise)
      }

      const [pages, akamai] = await Promise.all([burst('pages'), burst('akamai')])
      if (signal.aborted) return
      const mono = performance.now()
      const previous = calibration.current
      const expected = previous && mono - previous.anchor.monoMs <= 12 * 60_000
        ? readAnchor(previous.anchor, mono) - mono
        : undefined
      const chosen = chooseTime(pages, akamai, expected)
      if (chosen) {
        const stable = !chosen.conflict && chosen.spread <= 5 && chosen.minRtt <= 50
        anchor.current = anchorAt(chosen.offset, mono,
          stable && previous?.source === chosen.source ? previous.anchor : null)
        calibration.current = stable ? { source: chosen.source, anchor: anchor.current } : previous
        const comparison = chosen.difference === null ? '단일 소스' :
          `소스 간 차이 ${chosen.difference.toFixed(2)} ms${chosen.conflict ? ' · 시각 불일치' : ''}`
        setState({ status: 'synced', source: chosen.source,
          details: `${chosen.source === 'pages' ? 'X-Timer' : '밀리초 응답'} · 최소 왕복 지연 ${chosen.minRtt.toFixed(1)} ms · ${comparison}` })
      } else if (pages && akamai && anchor.current) {
        setState({ status: 'holdover', message: '두 시간 소스가 직전 동기화 시각과 다릅니다 · 마지막 동기화 시각으로 진행 중' })
      } else {
        // Coarse same-origin fallback if neither precise source is usable.
        let estimate = estimatePagesTime(samples)
        let bias = 0
        for (let i = PRECISE_PROBES; i < MAX_PROBES && estimate && !signal.aborted; i++) {
          if (estimate.crossed && (estimate.width <= 1 || !estimate.symmetric)) break
          const scheduled = performance.now()
          const delay = nextProbeDelay(estimate, scheduled, bias)
          if (scheduled + delay >= deadline) break
          const target = scheduled + delay + estimate.minRtt / 2 + bias
          await sleep(delay)
          if (signal.aborted) return
          try {
            const { sample } = await measure('pages')
            if (!sample) break
            bias = updateTimingBias(bias, target, sample)
            samples.push(sample)
            estimate = estimatePagesTime(samples)
          } catch {
            break
          }
        }
        if (signal.aborted) return
        if (estimate?.crossed) {
          anchor.current = anchorAt(estimate.offset, performance.now(), null)
          setState({ status: 'synced', source: 'pages', details: `Date · 초 경계 추정 폭 ${estimate.width.toFixed(2)} ms` })
        } else {
          setState(anchor.current
            ? { status: 'holdover', message: '재동기화 실패 · 마지막 동기화 시각으로 진행 중' }
            : { status: 'error', message: '서버 시각을 확인하지 못했습니다 · 재동기화를 눌러 주세요.' })
        }
      }
      provisionalOffset.current = null
      nextSync = window.setTimeout(syncWhenVisible, RESYNC_MS)
    }

    function syncWhenVisible() {
      if (document.hidden) nextSync = window.setTimeout(syncWhenVisible, RESYNC_MS)
      else void sync()
    }

    void sync()
    return () => {
      lifetime.abort()
      provisionalOffset.current = null
      clearTimeout(nextSync)
    }
  }, [retry])

  const source = state.status === 'synced' ? sourceNames[state.source] : `${pagesName} / Akamai`
  return { now, state, resync, source }
}
