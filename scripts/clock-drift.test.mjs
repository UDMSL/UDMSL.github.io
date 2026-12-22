import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/utils/clockDrift.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } })
const { anchorAt, readAnchor } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
const origin = 1_800_000_000_000
const interval = 300_000

test('learns both signs of clock drift during a long exam despite frequent manual retries', () => {
  for (const ppm of [-40, 25]) {
    const actual = mono => origin + mono * (1 + ppm / 1_000_000)
    let anchor = null
    for (let mono = 0; mono <= 12 * interval; mono += 60_000) {
      anchor = anchorAt(actual(mono) - mono, mono, anchor)
      assert.equal(readAnchor(anchor, mono), actual(mono))
    }
    const later = 13 * interval
    assert.ok(Math.abs(readAnchor(anchor, later) - actual(later)) < 0.1)
  }
})

test('a rapid retry does not extrapolate milliseconds of jitter into minutes of error', () => {
  const first = anchorAt(origin, 0, null)
  const retry = anchorAt(origin + 3, 500, first)
  assert.equal(readAnchor(retry, interval), origin + 3 + interval)
})

test('resets rate after a suspension, a time jump, or a backwards monotonic reading', () => {
  const before = anchorAt(origin + 12, interval, anchorAt(origin, 0, null))
  assert.ok(readAnchor(before, 2 * interval) > origin + 12 + 2 * interval)
  for (const [offset, mono] of [[origin + 13, 5 * interval], [origin + 60_000, interval + 10], [origin, 100]]) {
    const reset = anchorAt(offset, mono, before)
    assert.equal(readAnchor(reset, mono + interval), offset + mono + interval)
  }
})
