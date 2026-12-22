const pad = (value: number) => String(value).padStart(2, '0')

export const clockTime = (date: Date, use24Hour: boolean) => {
  const hours = date.getHours()
  const seconds = date.getSeconds() + date.getMilliseconds() / 1000
  const minutes = date.getMinutes() + seconds / 60
  return {
    digital: `${pad(use24Hour ? hours : hours % 12 || 12)}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    period: hours < 12 ? 'AM' : 'PM',
    hour: hours % 12 || 12,
    minuteProgress: minutes,
  }
}

// Advance once per wall-clock second, overshoot slightly, then settle.
// Computing from wall time also avoids drift after a suspended browser tab.
export const secondOrbitAngle = (date: Date, reducedMotion = false): number => {
  const target = date.getSeconds() * 6
  const elapsed = date.getMilliseconds() / 1000
  if (reducedMotion || elapsed >= 0.64) return target
  const stops = [[0, -6], [0.22, 0.8 / 3], [0.38, -0.3 / 3], [0.5, 0.1 / 3], [0.64, 0]]
  const end = stops.findIndex(([time]) => time > elapsed)
  const [startTime, startOffset] = stops[end - 1]
  const [endTime, endOffset] = stops[end]
  const progress = (elapsed - startTime) / (endTime - startTime)
  const eased = progress * progress * (3 - 2 * progress)
  return target + startOffset + (endOffset - startOffset) * eased
}

// The 12 o'clock dash completes the ring during minute 59.
export const minuteLightOpacity = (progress: number, index: number): number => {
  const targetMinute = index === 0 ? 60 : index
  const elapsed = progress - (targetMinute - 1)
  if (elapsed >= 1) return 1
  const fraction = Math.max(0, Math.min(1, elapsed * (60 / 59)))
  return 0.8 * Math.expm1(2 * fraction) / Math.expm1(2)
}

export function nextEndTime(now: number, time: string): number | null {
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) return null
  const [hours, minutes] = time.split(':').map(Number)
  const end = new Date(now)
  end.setHours(hours, minutes, 0, 0)
  if (end.getTime() < now) end.setDate(end.getDate() + 1)
  return end.getTime()
}

export function remainingTime(now: number, end: number): string {
  const seconds = Math.max(0, Math.ceil((end - now) / 1000))
  return `-${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`
}
