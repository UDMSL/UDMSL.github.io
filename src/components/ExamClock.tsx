import { type CSSProperties, memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AlignLeft, AlignRight, Expand, Minimize, Eye, EyeOff } from 'lucide-react'
import { clockTime, minuteLightOpacity, nextEndTime, remainingTime, secondOrbitAngle } from '../utils/clock'
import './ExamClock.css'
import { useNetworkTime } from '../hooks/useNetworkTime'
import { fitMemoFontSize } from '../utils/memo'

const STORAGE_KEY = 'udms-exam-clock-preview-v1'
type Settings = { note: string; side: 'left' | 'right'; use24Hour: boolean; animateSeconds: boolean; endTime: number | null }

const readSettings = (): Settings => {
  const defaults: Settings = { note: '', side: 'left', use24Hour: true, animateSeconds: true, endTime: null }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return {
      note: typeof saved.note === 'string' ? saved.note : defaults.note,
      side: saved.side === 'right' ? 'right' : 'left',
      use24Hour: typeof saved.use24Hour === 'boolean' ? saved.use24Hour : true,
      endTime: Number.isFinite(saved.endTime) && saved.endTime > 0 ? saved.endTime : null,
      animateSeconds: typeof saved.animateSeconds === 'boolean' ? saved.animateSeconds : true,
    }
  } catch { return defaults }
}

const LightHourClock = memo(({ use24Hour, animateSeconds, endTime, now }: { use24Hour: boolean; animateSeconds: boolean; endTime: number | null; now: () => number | null }) => {
  const lightsRef = useRef<SVGGElement>(null)
  const hoursRef = useRef<SVGGElement>(null)
  const glowId = useId()
  const digitalRef = useRef<HTMLSpanElement>(null)
  const secondRef = useRef<SVGGElement>(null)
  const periodRef = useRef<HTMLSpanElement>(null)
  const remainingRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let frame = 0
    let previousDigital = ''
    let previousHour = -1
    const lights = lightsRef.current?.querySelectorAll('line')
    const hours = hoursRef.current?.querySelectorAll('text')
    const update = () => {
      const serverNow = now()
      if (serverNow === null) {
        if (digitalRef.current) digitalRef.current.textContent = '--:--:--'
        if (remainingRef.current) remainingRef.current.textContent = ''
        previousDigital = ''
        previousHour = -1
        lights?.forEach((light) => light.setAttribute('opacity', '0'))
        hours?.forEach((hour) => hour.setAttribute('data-active', 'false'))
        secondRef.current?.setAttribute('visibility', 'hidden')
        frame = requestAnimationFrame(update)
        return
      }
      const currentDate = new Date(serverNow)
      const time = clockTime(currentDate, use24Hour)
      secondRef.current?.setAttribute('visibility', 'visible')
      // The explicit user control takes precedence over the system motion setting.
      secondRef.current?.setAttribute('transform', `rotate(${secondOrbitAngle(currentDate, !animateSeconds)} 200 200)`)
      lights?.forEach((light, index) => {
        light.setAttribute('opacity', String(minuteLightOpacity(time.minuteProgress, index)))
      })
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
  }, [use24Hour, animateSeconds, endTime, now])

  return (
    <div className="exam-clock-face" role="img" aria-label="현재 시의 숫자가 빛나고 분의 빛이 시계 방향으로 채워지는 시계. 바깥쪽 작은 원이 매초 이동하며 중앙에 시·분·초를 표시합니다.">
      <svg viewBox="0 0 400 400" aria-hidden="true">
        <defs>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="0.8" />
            <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <circle cx="200" cy="200" r="195" fill="#000000" stroke="#333333" strokeWidth="1" />
        <circle cx="200" cy="200" r="191" fill="none" stroke="#181818" />
        {Array.from({ length: 60 }, (_, i) => (
          <line key={i} x1="200" y1="17" x2="200" y2={i % 5 === 0 ? 30 : 27}
            transform={`rotate(${i * 6} 200 200)`} stroke="#484848" strokeWidth="1.7" strokeLinecap="round" />
        ))}
        <g ref={lightsRef} filter={`url(#${glowId})`}>
          {Array.from({ length: 60 }, (_, i) => (
            <line key={i} x1="200" y1="17" x2="200" y2={i % 5 === 0 ? 30 : 27}
              transform={`rotate(${i * 6} 200 200)`} stroke="#ffffff" opacity="0" strokeWidth="2.5" strokeLinecap="round" />
          ))}
        </g>
        <g ref={hoursRef} className="exam-clock-hour-numbers">
          {Array.from({ length: 12 }, (_, i) => {
            const hour = i + 1
            const angle = hour * Math.PI / 6
            return <text key={hour} x={200 + 139 * Math.sin(angle)} y={200 - 139 * Math.cos(angle)}
              dominantBaseline="central" textAnchor="middle" fontSize="30" fontFamily="system-ui, sans-serif" fontWeight="500">{hour}</text>
          })}
        </g>
        <g ref={secondRef} className="exam-clock-second-orbit">
          <circle cx="200" cy="-7" r="3.2" fill="#ffffff" />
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
    if (endTime !== null) setSettings(current => ({ ...current, endTime }))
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
    <section aria-label="시험 시계" className={`exam-clock-page ${focused || fullscreen ? 'is-focused' : ''} ${fullscreen ? 'is-fullscreen' : ''}`}>
      <header className="exam-clock-toolbar">
        <div className="exam-clock-brand"><span className="exam-clock-status" /><h1>시험 시계</h1>{preview && <span className="exam-clock-preview-label">PREVIEW</span>}</div>
        <div className="exam-clock-controls">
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
        <section className="exam-clock-panel" aria-label="시계"><LightHourClock use24Hour={settings.use24Hour} animateSeconds={settings.animateSeconds} endTime={settings.endTime} now={networkTime.now} /></section>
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
