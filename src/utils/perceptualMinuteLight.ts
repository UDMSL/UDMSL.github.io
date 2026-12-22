export const MINUTE_IDLE_COLOR = '#27272b'
export const MINUTE_IDLE_WIDTH = 1.65

function srgb8(linear: number) {
  const value = Math.max(0, Math.min(1, linear))
  const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055
  return Math.round(encoded * 255)
}

function minuteColor(lightness: number, chroma: number, hue = 255) {
  const angle = hue * Math.PI / 180
  const a = chroma * Math.cos(angle)
  const b = chroma * Math.sin(angle)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return `rgb(${srgb8(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}, ${srgb8(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)}, ${srgb8(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)})`
}

export function minuteTickState(minute: number, index: number) {
  if (index === (minute + 1) % 60) return 'active'
  return index > 0 && index <= minute ? 'done' : 'idle'
}

export function computePerceptualMinuteStyle(seconds: number, pulseEnabled: boolean) {
  const bounded = Math.max(0, Math.min(59, seconds))
  const whole = Math.floor(bounded)
  const fraction = bounded - whole
  const attack = Math.min(1, fraction / 0.24)
  const fastStep = attack * attack * (3 - 2 * attack)
  const progress = (pulseEnabled ? whole + 0.75 * fastStep + 0.25 * fraction : bounded) / 59
  const phase = fraction / 0.09
  const pulse = pulseEnabled ? (0.005 + 0.010 * progress ** 2) * phase * Math.exp(1 - phase) : 0
  const lightness = Math.min(1, 0.38 + 0.62 * progress ** 1.22 + pulse)
  const chroma = 0.012 * (1 - progress) ** 1.35
  const halo = Math.max(0, (progress - 0.45) / 0.55) ** 2.2
  return {
    color: lightness === 1 ? '#ffffff' : minuteColor(lightness, chroma),
    lightness,
    width: Math.min(2.85, 1.75 + 1.10 * progress ** 1.15 + pulse * 2.2),
    haloOpacity: Math.min(0.44, halo * (0.44 + pulse * 2)),
    haloWidth: 3.2 + 2.4 * halo,
  }
}

export const MINUTE_PEAK_STYLE = computePerceptualMinuteStyle(59, false)

export const CLOCK_MODE_LABELS = {
  display: '디스플레이',
  'projector-dark': '프로젝터 다크',
  'projector-light': '프로젝터 라이트',
}
export type ClockMode = keyof typeof CLOCK_MODE_LABELS

export const PROJECTOR_TICKS = {
  'projector-dark': { idle: '#636672', done: '#ffffff', active: '#ffd052', idleWidth: 2.5, doneWidth: 3.5 },
  'projector-light': { idle: '#828894', done: '#09090b', active: '#c3202b', idleWidth: 2.6, doneWidth: 3.6 },
}

export function projectorMinuteStyle(seconds: number, handoffSeconds = 1.3) {
  const fill = Math.max(0, Math.min(1, seconds / 60))
  const phase = Math.max(0, Math.min(1, handoffSeconds / 1.3))
  const transition = phase * phase * (3 - 2 * phase)
  return { fill, transition, width: 3.8 + 1.4 * fill ** 1.1 }
}

export function pillFilledFraction(start: number, end: number, width: number, edge: number, bend: number) {
  const span = end - start
  if (span <= 0) return 1
  const radius = Math.max(0, Math.min(width / 2, span / 2))
  const total = span - 2 * radius + (Math.PI / 2) * radius
  if (total <= 0) return 1
  const slices = 32
  let filled = 0
  for (let i = 0; i < slices; i++) {
    const u = (i + 0.5) / slices
    const cap = Math.sqrt(1 - u * u)
    const top = start + radius * (1 - cap)
    const bottom = end - radius + radius * cap
    const y = edge + 0.5 * bend * (1 - u * u)
    if (y > top) filled += Math.min(bottom, y) - top
  }
  return filled / slices / total
}

// Solve the side anchor so the visible pill-clipped area equals `fill` while
// the inner meniscus transitions smoothly from concave to flat to convex.
export function projectorFillPath(start: number, end: number, width: number, fill: number) {
  if (!(fill > 0) || end <= start || width <= 0) return ''
  const left = 200 - width / 2
  const right = 200 + width / 2
  if (fill >= 1) return `M ${left} ${start} H ${right} V ${end} Q 200 ${end} ${left} ${end} Z`
  if (fill === 0.5) {
    const mid = (start + end) / 2
    return `M ${left} ${start} H ${right} V ${mid} Q 200 ${mid} ${left} ${mid} Z`
  }
  const delta = 2 * fill - 1
  const bend = delta * (1 - delta * delta) * 1.65 * Math.min(width, (end - start) * 0.3)
  let lo = start - Math.max(0, bend)
  let hi = end - Math.min(0, bend)
  for (let i = 0; i < 28; i++) {
    const mid = 0.5 * (lo + hi)
    if (pillFilledFraction(start, end, width, mid, bend) < fill) lo = mid
    else hi = mid
  }
  const edge = 0.5 * (lo + hi)
  return `M ${left} ${start} H ${right} V ${edge} Q 200 ${edge + bend} ${left} ${edge} Z`
}
