import { type CSSProperties, memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AlignLeft, AlignRight, Expand, Minimize, Eye, EyeOff } from 'lucide-react'
import { clockTime, nextEndTime, remainingTime, secondOrbitAngle } from '../utils/clock'
import {
  computePerceptualMinuteStyle, minuteTickState, MINUTE_IDLE_COLOR,
  MINUTE_IDLE_WIDTH, MINUTE_PEAK_STYLE, CLOCK_MODE_LABELS,
  PROJECTOR_TICKS, projectorMinuteStyle, projectorFillPath, type ClockMode,
} from '../utils/perceptualMinuteLight'
import './ExamClock.css'
import { useNetworkTime } from '../hooks/useNetworkTime'
import { fitMemoFontSize } from '../utils/memo'

const STORAGE_KEY = 'udms-exam-clock-preview-v1'
type Settings = { note: string; side: 'left' | 'right'; use24Hour: boolean; animateSeconds: boolean; endTime: number | null; mode: ClockMode }

const readSettings = (): Settings => {
  const defaults: Settings = { note: '', side: 'left', use24Hour: true, animateSeconds: true, endTime: null, mode: 'display' }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return {
      note: typeof saved.note === 'string' ? saved.note : defaults.note,
      side: saved.side === 'right' ? 'right' : 'left',
      use24Hour: typeof saved.use24Hour === 'boolean' ? saved.use24Hour : true,
      mode: saved.mode === 'projector-light' || saved.mode === 'projector-dark' ? saved.mode : 'display',
      endTime: Number.isFinite(saved.endTime) && saved.endTime > 0 ? saved.endTime : null,
      animateSeconds: typeof saved.animateSeconds === 'boolean' ? saved.animateSeconds : true,
    }
  } catch { return defaults }
}

const LightHourClock = memo(({ use24Hour, animateSeconds, endTime, mode, now }: { use24Hour: boolean; animateSeconds: boolean; endTime: number | null; mode: ClockMode; now: () => number | null }) => {
  const lightsRef = useRef<SVGGElement>(null)
  const hoursRef = useRef<SVGGElement>(null)
  const glowId = useId()
  const wickClipId = useId()
  const projectorClipRef = useRef<SVGRectElement>(null)
  const completedHalosRef = useRef<SVGGElement>(null)
  const minuteHaloRef = useRef<SVGLineElement>(null)
  const projectorWickRef = useRef<SVGPathElement>(null)
  const projectorTrackRef = useRef<SVGLineElement>(null)
  const projector = mode === 'display' ? null : PROJECTOR_TICKS[mode]
  const idleColor = projector?.idle ?? MINUTE_IDLE_COLOR
  const idleWidth = projector?.idleWidth ?? MINUTE_IDLE_WIDTH
  const digitalRef = useRef<HTMLSpanElement>(null)
  const secondRef = useRef<SVGGElement>(null)
  const periodRef = useRef<HTMLSpanElement>(null)
  const remainingRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let frame = 0
    let previousDigital = ''
    let previousHour = -1
    let previousMinute = -1
    let previousMinuteKey: number | undefined
    let handoffStart: number | undefined
    let outgoingTick: SVGLineElement | undefined
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const lights = lightsRef.current?.querySelectorAll('line')
    const completedHalos = completedHalosRef.current?.querySelectorAll('line')
    const hours = hoursRef.current?.querySelectorAll('text')
    const update = () => {
      const serverNow = now()
      if (serverNow === null) {
        if (digitalRef.current) digitalRef.current.textContent = '--:--:--'
        if (remainingRef.current) remainingRef.current.textContent = ''
        previousDigital = ''
        previousHour = -1
        if (previousMinute !== -1) {
          lights?.forEach(light => {
            light.removeAttribute('visibility')
            light.setAttribute('y2', Number(light.dataset.index) % 5 === 0 ? '30' : '27')
            light.setAttribute('stroke', idleColor)
            light.setAttribute('stroke-width', String(idleWidth))
          })
          completedHalos?.forEach(halo => halo.setAttribute('visibility', 'hidden'))
          hours?.forEach(hour => hour.setAttribute('data-active', 'false'))
          outgoingTick = undefined
          previousMinuteKey = undefined
          handoffStart = undefined
          previousMinute = -1
        }
        minuteHaloRef.current?.setAttribute('opacity', '0')
        projectorTrackRef.current?.setAttribute('visibility', 'hidden')
        projectorWickRef.current?.setAttribute('visibility', 'hidden')
        secondRef.current?.setAttribute('visibility', 'hidden')
        frame = requestAnimationFrame(update)
        return
      }
      const currentDate = new Date(serverNow)
      const time = clockTime(currentDate, use24Hour)
      const minute = currentDate.getMinutes()
      const minuteKey = Math.floor(serverNow / 60_000)
      const active = (minute + 1) % 60
      const motion = !reducedMotion.matches
      secondRef.current?.setAttribute('visibility', 'visible')
      // The explicit user control takes precedence over the system motion setting.
      secondRef.current?.setAttribute('transform', `rotate(${secondOrbitAngle(currentDate, !animateSeconds)} 200 200)`)
      const halo = minuteHaloRef.current
      if (minuteKey !== previousMinuteKey) {
        lights?.forEach((light, index) => {
          const done = minuteTickState(minute, index) === 'done'
          light.setAttribute('y2', index % 5 === 0 ? '30' : '27')
          light.setAttribute('stroke', done ? (projector?.done ?? MINUTE_PEAK_STYLE.color) : idleColor)
          light.setAttribute('stroke-width', String(done ? (projector?.doneWidth ?? MINUTE_PEAK_STYLE.width) : idleWidth))
          completedHalos?.[index]?.setAttribute('visibility', done ? 'visible' : 'hidden')
        })
        const angle = `rotate(${active * 6} 200 200)`
        halo?.setAttribute('y2', active % 5 === 0 ? '30' : '27')
        halo?.setAttribute('transform', angle)
        const track = projectorTrackRef.current
        if (track && projector) {
          lights?.[active]?.setAttribute('visibility', 'hidden')
          lights?.forEach((light, index) => {
            if (index !== active) light.removeAttribute('visibility')
          })
          const nextMinute = previousMinuteKey !== undefined && minuteKey === previousMinuteKey + 1
          handoffStart = nextMinute ? performance.now() : undefined
          outgoingTick = handoffStart !== undefined ? lights?.[minute] : undefined
          track.setAttribute('transform', angle)
          track.setAttribute('visibility', 'visible')
          projectorWickRef.current?.setAttribute('transform', angle)
          projectorWickRef.current?.setAttribute('visibility', 'visible')
        }
        previousMinute = minute
        previousMinuteKey = minuteKey
      }
      const seconds = currentDate.getSeconds() + currentDate.getMilliseconds() / 1000
      if (!projector) {
        const style = computePerceptualMinuteStyle(seconds, motion)
        lights?.[active]?.setAttribute('stroke', style.color)
        lights?.[active]?.setAttribute('stroke-width', style.width.toFixed(2))
        halo?.setAttribute('stroke', style.color)
        halo?.setAttribute('stroke-width', style.haloWidth.toFixed(2))
        halo?.setAttribute('opacity', style.haloOpacity.toFixed(3))
      } else {
        const palette = projector
        const handoffSeconds = handoffStart !== undefined ? (performance.now() - handoffStart) / 1000 : undefined
        const { fill, transition, width } = projectorMinuteStyle(seconds, handoffSeconds)
        const track = projectorTrackRef.current
        const wick = projectorWickRef.current
        const baseEnd = active % 5 === 0 ? 30 : 27
        const trackEnd = baseEnd + 7 * transition
        const progressColor = transition === 1 ? palette.active :
          `color-mix(in oklab, ${palette.idle}, ${palette.active} ${transition * 100}%)`
        track?.setAttribute('y2', String(trackEnd))
        const trackWidth = palette.idleWidth + (width - palette.idleWidth) * transition
        track?.setAttribute('stroke-width', String(trackWidth))
        wick?.setAttribute('fill', progressColor)
        const cap = trackWidth / 2
        const outerStart = 17 - cap
        const outerEnd = trackEnd + cap
        const clip = projectorClipRef.current
        clip?.setAttribute('x', String(200 - cap))
        clip?.setAttribute('y', String(outerStart))
        clip?.setAttribute('width', String(trackWidth))
        clip?.setAttribute('height', String(outerEnd - outerStart))
        clip?.setAttribute('rx', String(cap))
        wick?.setAttribute('d', projectorFillPath(outerStart, outerEnd, trackWidth, fill))
        wick?.setAttribute('visibility', fill > 0 ? 'visible' : 'hidden')
        if (outgoingTick) {
          const end = minute % 5 === 0 ? 30 : 27
          const finalColor = minute === 0 ? palette.idle : palette.done
          const finalWidth = minute === 0 ? palette.idleWidth : palette.doneWidth
          outgoingTick.setAttribute('y2', String(end + 7 * (1 - transition)))
          outgoingTick.setAttribute('stroke-width', String(5.2 + (finalWidth - 5.2) * transition))
          outgoingTick.setAttribute('stroke', transition === 1 ? finalColor :
            `color-mix(in oklab, ${palette.active}, ${finalColor} ${transition * 100}%)`)
          if (transition === 1) {
            outgoingTick = undefined
            handoffStart = undefined
          }
        }
      }
      if (time.hour !== previousHour) {
        hours?.forEach((hour, index) => hour.setAttribute('data-active', String(time.hour === index + 1)))
        previousHour = time.hour
      }
      if (digitalRef.current && time.digital !== previousDigital) {
        digitalRef.current.textContent = time.digital
        previousDigital = time.digital
      }
      if (periodRef.current && periodRef.current.textContent !== time.period) periodRef.current.textContent = time.period
      if (remainingRef.current && endTime !== null) {
        const remaining = remainingTime(serverNow, endTime)
        if (remainingRef.current.textContent !== remaining) remainingRef.current.textContent = remaining
      }
      frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [use24Hour, animateSeconds, endTime, mode, now, projector, idleColor, idleWidth])

  return (
    <div className="exam-clock-face" role="img" aria-label="현재 시의 숫자가 빛나고 분의 빛이 시계 방향으로 채워지는 시계. 바깥쪽 작은 원이 매초 이동하며 중앙에 시·분·초를 표시합니다.">
      <svg viewBox="0 0 400 400" aria-hidden="true">
        {!projector && <defs>
          <filter id={glowId} filterUnits="userSpaceOnUse" x="185" y="2" width="30" height="44"
            colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="1.7" />
          </filter>
        </defs>}
        <circle cx="200" cy="200" r="195" fill="var(--clock-bg)" stroke="var(--clock-ring, #333333)" strokeWidth="1" />
        <circle cx="200" cy="200" r="191" fill="none" stroke="var(--clock-inner-ring, #181818)" />
        {!projector && <>
        <g ref={completedHalosRef} aria-hidden="true">
          {Array.from({ length: 60 }, (_, i) => (
            <line key={i} x1="200" y1="17" x2="200" y2={i % 5 === 0 ? 30 : 27}
              transform={`rotate(${i * 6} 200 200)`} stroke={MINUTE_PEAK_STYLE.color}
              strokeWidth={MINUTE_PEAK_STYLE.haloWidth.toFixed(2)} opacity={MINUTE_PEAK_STYLE.haloOpacity.toFixed(3)}
              strokeLinecap="round" visibility="hidden" filter={`url(#${glowId})`} />
          ))}
        </g>
        <line ref={minuteHaloRef} x1="200" y1="17" x2="200" y2="30" stroke={MINUTE_IDLE_COLOR}
          strokeLinecap="round" opacity="0" filter={`url(#${glowId})`} />
        </>}
        <g ref={lightsRef}>
          {Array.from({ length: 60 }, (_, i) => (
            <line key={i} data-index={i} x1="200" y1="17" x2="200" y2={i % 5 === 0 ? 30 : 27}
              transform={`rotate(${i * 6} 200 200)`} stroke={idleColor} strokeWidth={idleWidth} strokeLinecap="round" />
          ))}
        </g>
        {projector && <>
          <defs><clipPath id={wickClipId}><rect ref={projectorClipRef} /></clipPath></defs>
          <line ref={projectorTrackRef} x1="200" y1="17" x2="200" y2="34" stroke={projector.idle}
            strokeWidth="5.2" strokeLinecap="round" visibility="hidden" />
          <path ref={projectorWickRef} clipPath={`url(#${wickClipId})`} visibility="hidden" />
        </>}
        <g ref={hoursRef} className="exam-clock-hour-numbers">
          {Array.from({ length: 12 }, (_, i) => {
            const hour = i + 1
            const angle = hour * Math.PI / 6
            return <text key={hour} x={200 + 139 * Math.sin(angle)} y={200 - 139 * Math.cos(angle)}
              dominantBaseline="central" textAnchor="middle" fontSize="30" fontFamily="system-ui, sans-serif" fontWeight="500">{hour}</text>
          })}
        </g>
        <g ref={secondRef} className="exam-clock-second-orbit">
          <circle cx="200" cy="-7" r={projector ? 4.2 : 3.2} fill="var(--clock-second, #ffffff)" />
        </g>
      </svg>
      <div className="exam-clock-digital" aria-hidden="true">
        {!use24Hour && <span className="exam-clock-period" ref={periodRef} />}
        <div className="exam-clock-time"><span ref={digitalRef} /></div>
        {endTime !== null && <span className="exam-clock-remaining" ref={remainingRef} />}
      </div>
    </div>
  )
})

const ExamClock = ({ preview = false }: { preview?: boolean }) => {
  const [settings, setSettings] = useState(readSettings)
  const [endInput, setEndInput] = useState(() => settings.endTime === null ? '' : clockTime(new Date(settings.endTime), true).digital.slice(0, 5))
  const networkTime = useNetworkTime()
  const applyEndTime = () => {
    const now = networkTime.now()
    if (now === null) {
      setNotice('시각 동기화 후 종료 시각을 설정해 주세요.')
      return
    }
    const endTime = nextEndTime(now, endInput)
    if (endTime !== null) {
      setSettings(current => ({ ...current, endTime }))
      setNotice('')
    }
  }
  const [focused, setFocused] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [notice, setNotice] = useState('')
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const noteAreaRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)) }
      catch { setNotice('이 브라우저에서는 메모를 저장할 수 없습니다. 새로고침 전에 복사해 주세요.') }
    }, 250)
    return () => clearTimeout(timer)
  }, [settings])

  useLayoutEffect(() => {
    const note = noteRef.current
    const area = noteAreaRef.current
    const context = document.createElement('canvas').getContext('2d')
    if (!note || !area || !context) return
    let cancelled = false
    let lastDimensions = ''
    const fit = () => {
      // Measure a fixed editor area, never the textarea whose font we change.
      // This breaks the resize -> font -> scrollbar -> resize feedback loop.
      const width = area.clientWidth - 8
      const height = area.clientHeight - 8
      if (cancelled || width <= 0 || height <= 0) return
      const dimensions = `${width}:${height}`
      if (dimensions === lastDimensions) return
      lastDimensions = dimensions
      const style = getComputedStyle(note)
      context.font = `${style.fontWeight} 100px ${style.fontFamily}`
      const fontSize = `${fitMemoFontSize(settings.note || note.placeholder, width, height,
        (line) => context.measureText(line).width)}px`
      if (note.style.fontSize !== fontSize) note.style.fontSize = fontSize
      note.scrollTop = 0
      note.scrollLeft = 0
    }
    const onFonts = () => { lastDimensions = ''; fit() }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(area)
    void document.fonts.ready.then(onFonts)
    document.fonts.addEventListener('loadingdone', onFonts)
    return () => {
      cancelled = true
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', onFonts)
    }
  }, [settings.note])

  useEffect(() => {
    const fullscreenMedia = window.matchMedia('(display-mode: fullscreen)')
    // F11 belongs to the browser and does not always set fullscreenElement.
    // Also observe viewport geometry for browsers without display-mode support.
    const syncFullscreen = () => setFullscreen(
      Boolean(document.fullscreenElement) || fullscreenMedia.matches || (
        window.innerHeight >= window.screen.height - 2 &&
        window.innerWidth >= window.screen.width - 2
      ),
    )
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFocused(false)
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      }
      if (event.key === 'F11') {
        if (document.fullscreenElement) {
          event.preventDefault()
          void document.exitFullscreen().catch(() => {})
        } else if (!fullscreenMedia.matches &&
          !(window.innerHeight >= window.screen.height - 2 && window.innerWidth >= window.screen.width - 2) &&
          typeof document.documentElement.requestFullscreen === 'function') {
          event.preventDefault()
          void document.documentElement.requestFullscreen().catch(() => {
            setNotice('전체 화면을 사용할 수 없습니다. 브라우저의 전체 화면 기능을 사용해 주세요.')
          })
        }
      }
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    window.addEventListener('resize', syncFullscreen)
    fullscreenMedia.addEventListener('change', syncFullscreen)
    document.addEventListener('keydown', onKey)
    syncFullscreen()
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen)
      window.removeEventListener('resize', syncFullscreen)
      fullscreenMedia.removeEventListener('change', syncFullscreen)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const [leftWidth, setLeftWidth] = useState(50)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const drag = useRef({ left: 0, width: 0, handle: 0, percent: 50, frame: 0 })
  useEffect(() => {
    const pending = drag.current
    return () => cancelAnimationFrame(pending.frame)
  }, [])
  const resizeSplit = (percent: number) => setLeftWidth(Math.min(75, Math.max(25, percent)))

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { setNotice('전체 화면을 사용할 수 없습니다. 브라우저의 전체 화면 기능을 사용해 주세요.') }
  }

  return (
    <section aria-label="시험 시계" data-clock-mode={settings.mode} className={`exam-clock-page ${focused || fullscreen ? 'is-focused' : ''} ${fullscreen ? 'is-fullscreen' : ''}`}>
      <header className="exam-clock-toolbar">
        <div className="exam-clock-brand"><span className="exam-clock-status" /><h1>시험 시계</h1>{preview && <span className="exam-clock-preview-label">PREVIEW</span>}</div>
        <div className="exam-clock-controls">
          <label className="exam-clock-mode">
            화면 모드
            <select value={settings.mode ?? 'display'} onChange={event => {
              const mode = event.currentTarget.value as ClockMode
              setSettings(current => ({ ...current, mode }))
            }}>
              {Object.entries(CLOCK_MODE_LABELS).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
            </select>
          </label>
          <span className="exam-clock-source">{networkTime.source}</span>
          <button className="exam-clock-motion-button" onClick={networkTime.resync} disabled={networkTime.state.status === 'syncing'}>재동기화</button>
          <div className="exam-clock-toggle" role="group" aria-label="디지털 시계 시간 형식">
            <button aria-pressed={!settings.use24Hour} onClick={() => setSettings({ ...settings, use24Hour: false })}>12H</button>
            <button aria-pressed={settings.use24Hour} onClick={() => setSettings({ ...settings, use24Hour: true })}>24H</button>
          </div>
          <div className="exam-clock-toggle" role="group" aria-label="시계 위치">
            <button aria-label="시계 왼쪽 정렬" title="시계 왼쪽" aria-pressed={settings.side === 'left'} onClick={() => setSettings({ ...settings, side: 'left' })}><AlignLeft size={17} /></button>
            <button aria-label="시계 오른쪽 정렬" title="시계 오른쪽" aria-pressed={settings.side === 'right'} onClick={() => setSettings({ ...settings, side: 'right' })}><AlignRight size={17} /></button>
          </div>
          <form className="exam-clock-end-controls" onSubmit={(event) => { event.preventDefault(); applyEndTime() }}>
            <label>종료 시각 <input type="time" value={endInput} required onChange={(event) => setEndInput(event.target.value)} /></label>
            <button className="exam-clock-motion-button" type="submit">설정</button>
            {settings.endTime !== null && <button className="exam-clock-motion-button" type="button" onClick={() => {
              setSettings(current => ({ ...current, endTime: null }))
              setEndInput('')
            }}>해제</button>}
          </form>
          <button className="exam-clock-motion-button" aria-pressed={settings.animateSeconds} onClick={() => setSettings({ ...settings, animateSeconds: !settings.animateSeconds })}>초 반동 {settings.animateSeconds ? 'ON' : 'OFF'}</button>
          <button className="exam-clock-icon-button" aria-label={fullscreen ? '전체 화면 종료' : '전체 화면'} title="전체 화면" onClick={toggleFullscreen}>{fullscreen ? <Minimize size={18} /> : <Expand size={18} />}</button>
          <button className="exam-clock-icon-button" aria-label="집중 모드" title="집중 모드 · Esc로 해제" onClick={() => setFocused(true)}><EyeOff size={18} /></button>
        </div>
      </header>
      {focused && !fullscreen && <button className="exam-clock-restore" onClick={() => setFocused(false)} aria-label="설정 표시"><Eye size={18} /> 설정 표시</button>}
      <div ref={workspaceRef} className={`exam-clock-workspace clock-on-${settings.side}`}
        style={{ '--left-share': `${leftWidth}fr`, '--right-share': `${100 - leftWidth}fr` } as CSSProperties}>
        <div className="exam-clock-divider" role="separator" aria-label="시계와 메모 너비 조절"
          aria-orientation="vertical" tabIndex={0} aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(leftWidth)}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return
            const bounds = workspaceRef.current?.getBoundingClientRect()
            if (!bounds) return
            const handle = event.currentTarget.offsetWidth
            if (bounds.width <= handle) return
            Object.assign(drag.current, { left: bounds.left, width: bounds.width - handle, handle })
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
            const pending = drag.current
            pending.percent = (event.clientX - pending.left - pending.handle / 2) / pending.width * 100
            if (pending.frame) return
            pending.frame = requestAnimationFrame(() => {
              pending.frame = 0
              resizeSplit(pending.percent)
            })
          }}
          onKeyDown={(event) => {
            const adjustments = { ArrowLeft: leftWidth - 2, ArrowRight: leftWidth + 2, Home: 25, End: 75 }
            if (!Object.prototype.hasOwnProperty.call(adjustments, event.key)) return
            event.preventDefault()
            resizeSplit(adjustments[event.key as keyof typeof adjustments])
          }} />
        <section className="exam-clock-panel" aria-label="시계"><LightHourClock key={settings.mode} mode={settings.mode} use24Hour={settings.use24Hour} animateSeconds={settings.animateSeconds} endTime={settings.endTime} now={networkTime.now} /></section>
        <section className="exam-clock-notes" aria-label="시험 안내 메모">
          <label htmlFor="exam-note" className="exam-clock-note-label">MEMO</label>
          <div ref={noteAreaRef} className="exam-clock-note-editor">
            <textarea id="exam-note" ref={noteRef} wrap="off" value={settings.note} onChange={(event) => setSettings({ ...settings, note: event.target.value })}
              placeholder={'시험 안내를\n입력하세요.'} spellCheck={false} aria-label="시험 안내 메모. 입력량에 따라 글자 크기가 자동 조절됩니다." />
          </div>
        </section>
      </div>
      <footer className="exam-clock-footer" aria-live="polite"><span>
        {networkTime.state.status === 'syncing' ? `${networkTime.source} 동기화 중…` :
          networkTime.state.status === 'synced' ? `${networkTime.source} 기준 · 동기화 완료 · ${networkTime.state.details}` : networkTime.state.message}
      </span></footer>
      {(networkTime.state.status === 'error' || networkTime.state.status === 'holdover') &&
        <div className="exam-clock-sync-warning" role="status">{networkTime.state.message}</div>}
      {notice && <div className="exam-clock-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="알림 닫기">×</button></div>}
    </section>
  )
}

export default ExamClock
