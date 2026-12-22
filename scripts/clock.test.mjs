import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/utils/clock.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext },
})
const { clockTime, nextEndTime, remainingTime, secondOrbitAngle } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)

test('midnight and noon use correct 12-hour and 24-hour formats', () => {
  const midnight = new Date(2026, 9, 21, 0, 0, 0, 0)
  const noon = new Date(2026, 9, 21, 12, 0, 0, 0)
  assert.equal(clockTime(midnight, false).digital, '12:00:00')
  assert.equal(clockTime(midnight, false).period, 'AM')
  assert.equal(clockTime(midnight, true).digital, '00:00:00')
  assert.equal(clockTime(noon, false).digital, '12:00:00')
  assert.equal(clockTime(noon, false).period, 'PM')
})

test('displays whole seconds and converts afternoon hours', () => {
  const time = clockTime(new Date(2026, 9, 21, 23, 5, 9, 7), false)
  assert.equal(time.digital, '11:05:09')
  assert.equal('milliseconds' in time, false)
  assert.equal(time.period, 'PM')
  assert.equal(clockTime(new Date(2026, 9, 21, 23, 59, 59, 999), true).digital, '23:59:59')
})

test('hour illumination and minute progress agree with fractional digital time', () => {
  const time = clockTime(new Date(2026, 9, 21, 3, 30, 30, 500), true)
  assert.equal(time.hour, 3)
  assert.ok(Math.abs(time.minuteProgress - (30 + 30.5 / 60)) < 1e-9)
  assert.equal(clockTime(new Date(2026, 9, 21, 0), true).hour, 12)
  assert.equal(clockTime(new Date(2026, 9, 21, 23), true).hour, 11)
})

test('recomputes from wall time after pauses and date rollover', () => {
  const before = clockTime(new Date(2026, 9, 21, 23, 59, 59, 999), true)
  const after = clockTime(new Date(2026, 9, 22, 0, 0, 0, 0), true)
  assert.equal(before.digital, '23:59:59')
  assert.equal(after.digital, '00:00:00')
  assert.equal(after.hour, 12)
  assert.equal(after.minuteProgress, 0)
})

test('second marker advances, overshoots and settles within each second', () => {
  const at = (milliseconds) => secondOrbitAngle(new Date(2026, 9, 21, 12, 0, 10, milliseconds))
  assert.equal(at(0), 54)
  assert.ok(Math.abs(at(220) - (60 + 0.8 / 3)) < 1e-9)
  assert.ok(Math.abs(at(380) - (60 - 0.3 / 3)) < 1e-9)
  assert.ok(Math.abs(at(500) - (60 + 0.1 / 3)) < 1e-9)
  assert.equal(at(640), 60)
  assert.equal(at(999), 60)
})

test('second marker crosses twelve clockwise and skips wobble for reduced motion', () => {
  assert.equal(secondOrbitAngle(new Date(2026, 9, 21, 12, 0, 59, 999)), 354)
  assert.equal(secondOrbitAngle(new Date(2026, 9, 21, 12, 1, 0, 0)), -6)
  assert.equal(secondOrbitAngle(new Date(2026, 9, 21, 12, 1, 0, 820)), 0)
  assert.equal(secondOrbitAngle(new Date(2026, 9, 21, 12, 0, 10, 0), true), 60)
})

const lightSource = await readFile(new URL('../src/utils/perceptualMinuteLight.ts', import.meta.url), 'utf8')
const lightJs = ts.transpileModule(lightSource, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { computePerceptualMinuteStyle, minuteTickState, MINUTE_PEAK_STYLE, projectorMinuteStyle, projectorFillPath, PROJECTOR_TICKS } = await import(`data:text/javascript;base64,${Buffer.from(lightJs).toString('base64')}`)

test('the next minute is highlighted and becomes completed at the minute boundary', () => {
  assert.equal(minuteTickState(19, 19), 'done')
  assert.equal(minuteTickState(19, 20), 'active')
  assert.equal(minuteTickState(19, 21), 'idle')
  assert.equal(minuteTickState(20, 20), 'done')
  assert.equal(minuteTickState(59, 0), 'active')
  assert.equal(minuteTickState(0, 0), 'idle')
  assert.equal(minuteTickState(0, 1), 'active')
})

test('the minute light ramps in lightness and width with a late halo and end headroom', () => {
  const start = computePerceptualMinuteStyle(0, false)
  const middle = computePerceptualMinuteStyle(30, false)
  const end = computePerceptualMinuteStyle(59, false)
  assert.ok(start.lightness < middle.lightness && middle.lightness < end.lightness)
  assert.ok(start.width < middle.width && middle.width < end.width)
  assert.equal(start.haloOpacity, 0)
  assert.ok(middle.haloOpacity > 0 && middle.haloOpacity < end.haloOpacity)
  assert.equal(end.lightness, 1)
  assert.equal(end.color, '#ffffff')
  assert.deepEqual(end, MINUTE_PEAK_STYLE)
  assert.deepEqual(computePerceptualMinuteStyle(59.999, true), end)
  assert.ok(computePerceptualMinuteStyle(45.045, true).lightness > computePerceptualMinuteStyle(45.045, false).lightness)
})

test('countdown uses the next occurrence of a local end time and stops at zero', () => {
  const now = new Date(2026, 11, 9, 23, 59, 58, 250).getTime()
  const end = nextEndTime(now, '00:00')
  assert.equal(end, new Date(2026, 11, 10).getTime())
  assert.equal(remainingTime(now, end), '-00:00:02')
  assert.equal(remainingTime(end - 1, end), '-00:00:01')
  assert.equal(remainingTime(end, end), '-00:00:00')
  assert.equal(remainingTime(end + 1000, end), '-00:00:00')
  assert.equal(nextEndTime(now, '27:99'), null)
})

test('projector fills the whole minute and eases the handoff over 1.3 seconds', () => {
  assert.equal(projectorMinuteStyle(0).fill, 0)
  assert.equal(projectorMinuteStyle(30).fill, 0.5)
  assert.equal(projectorMinuteStyle(60).fill, 1)
  assert.equal(projectorMinuteStyle(0, 0).transition, 0)
  assert.equal(projectorMinuteStyle(2, 0.65).transition, 0.5)
  assert.equal(projectorMinuteStyle(2, 1.3).transition, 1)
  assert.equal(projectorMinuteStyle(0).transition, 1)
  assert.equal(PROJECTOR_TICKS['projector-dark'].active, '#ffd052')
  assert.equal(PROJECTOR_TICKS['projector-light'].active, '#c3202b')
})

test('projector fill starts empty, is flat at halfway and leaves a visible gap near the end', () => {
  const path = seconds => projectorFillPath(17, 37, 5, projectorMinuteStyle(seconds).fill)
  const boundary = seconds => path(seconds).split('Q ')[1].split(' ').slice(1, 4).map(Number)
  assert.equal(path(0), '')
  assert.deepEqual(boundary(30), [27, 197.5, 27])
  const [earlyControl, , earlyEdge] = boundary(15)
  assert.ok(earlyControl >= 17 && earlyControl < earlyEdge)
  const [lateControl, , lateEdge] = boundary(55)
  assert.ok(lateControl > lateEdge && lateControl < 37)
  assert.deepEqual(boundary(60), [37, 197.5, 37])
})

test('projector fill compensates rounded caps and meniscus curvature so visible area tracks time linearly', () => {
  const measureClippedArea = (start, end, width, edge, ctrl, slices = 1000) => {
    const r = width / 2
    const bend = ctrl - edge
    let filled = 0
    let total = 0
    for (let i = 0; i < slices; i++) {
      const u = (i + 0.5) / slices
      const cap = Math.sqrt(1 - u * u)
      const top = start + r * (1 - cap)
      const bottom = end - r + r * cap
      const y = edge + 0.5 * bend * (1 - u * u)
      total += bottom - top
      if (y > top) filled += Math.min(bottom, y) - top
    }
    return filled / total
  }
  const inspect = seconds => {
    const { fill, width } = projectorMinuteStyle(seconds)
    const start = 17 - width / 2
    const end = 34 + width / 2
    const path = projectorFillPath(start, end, width, fill)
    const [ctrl, , edge] = path.split('Q ')[1].split(' ').slice(1, 4).map(Number)
    return { start, end, ctrl, edge, apex: 0.5 * (edge + ctrl), area: measureClippedArea(start, end, width, edge, ctrl) }
  }

  for (const seconds of [3, 6, 10, 15, 20, 30, 40, 45, 50, 54, 57, 59]) {
    const { area } = inspect(seconds)
    assert.ok(Math.abs(area - seconds / 60) < 0.002, `expected ${seconds}s area near ${seconds / 60}, got ${area}`)
  }

  assert.ok(inspect(6).ctrl < inspect(6).edge)
  assert.ok(inspect(15).ctrl < inspect(15).edge)
  assert.equal(inspect(30).ctrl, inspect(30).edge)
  assert.ok(inspect(45).ctrl > inspect(45).edge)
  assert.ok(inspect(55).ctrl > inspect(55).edge)
  for (const seconds of [58, 59]) {
    const { end, apex } = inspect(seconds)
    assert.ok(end - apex > 0.5, `expected visible center tip gap at ${seconds}s, got ${end - apex}`)
  }
})
