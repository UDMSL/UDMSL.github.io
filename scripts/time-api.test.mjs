import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/utils/timeApi.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } })
const { TIME_API_TIMEOUT_MS, parseTimeApi, compensateTimeSample } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
const workerSource = await readFile(new URL('../src/utils/workerTime.ts', import.meta.url), 'utf8')
const workerJs = ts.transpileModule(workerSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { WORKER_TIME_TIMEOUT_MS, parseWorkerTime, compensateWorkerSample } = await import(`data:text/javascript;base64,${Buffer.from(workerJs).toString('base64')}`)
const workerEpoch = Date.UTC(2026, 11, 7, 8, 0, 0)
const workerData = { source: 'cloudflare-worker', timeZone: 'UTC', receivedTimeMs: workerEpoch, sentTimeMs: workerEpoch }
const data = { year: 2026, month: 10, day: 23, hour: 7, minute: 30, seconds: 37, milliSeconds: 669, dateTime: '2026-10-23T07:30:37.6695197', timeZone: 'UTC' }

test('offsetless UTC and submillisecond decimals parse independently of device timezone', () => {
  assert.equal(parseTimeApi(data), Date.UTC(2026, 9, 23, 7, 30, 37, 669))
  assert.equal(parseTimeApi({ ...data, dateTime: '2026-10-23T07:30:37', milliSeconds: 0 }), Date.UTC(2026, 9, 23, 7, 30, 37))
})
test('rejects mismatched timezone, missing fields, impossible dates and invalid timestamps', () => {
  for (const invalid of [null, {}, { ...data, timeZone: 'Asia/Seoul' }, { ...data, dateTime: data.dateTime + 'Z' },
    { ...data, day: 24 }, { ...data, dateTime: '2026-02-30T07:30:37.669', month: 2, day: 30 },
    { ...data, dateTime: '1900-10-23T07:30:37.669', year: 1900 }, { ...data, milliSeconds: undefined }]) {
    assert.throws(() => parseTimeApi(invalid))
  }
})
test('half RTT correction stays anchored to monotonic receive time', () => {
  const epoch = parseTimeApi(data)
  const sample = compensateTimeSample(epoch, 1000, 1310)
  assert.deepEqual(sample, { serverTimeMs: epoch + 155, monoMs: 1310, roundTripMs: 310 })
  assert.equal(sample.serverTimeMs + (2310 - sample.monoMs), epoch + 1155)
  for (const received of [999, 1000 + TIME_API_TIMEOUT_MS + 1, NaN, Infinity]) assert.throws(() => compensateTimeSample(epoch, 1000, received))
})

const hookSource = await readFile(new URL('../src/hooks/useNetworkTime.ts', import.meta.url), 'utf8')
const hookJs = ts.transpileModule(hookSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const createHook = new Function('useCallback', 'useEffect', 'useRef', 'useState', 'TIME_API_URL', 'TIME_API_TIMEOUT_MS', 'parseTimeApi', 'compensateTimeSample', 'WORKER_TIME_API_URL', 'WORKER_TIME_TIMEOUT_MS', 'parseWorkerTime', 'compensateWorkerSample', 'window', 'document', 'performance', 'fetch',
  hookJs.replace(/^import .*$/gm, '').replace('export const useNetworkTime', 'const useNetworkTime') + '\nreturn useNetworkTime')
const harness = (responses, worker = false) => {
  let mono = 1000
  let effect
  const automaticTriggers = []
  let stateIndex = 0
  const states = []
  const queue = [...responses]
  const timeouts = []
  const requests = []
  const hook = createHook((fn) => fn, (fn) => { effect = fn }, (value) => ({ current: value }), (initial) => {
    const index = stateIndex++
    states[index] = initial
    return [initial, (next) => { states[index] = typeof next === 'function' ? next(states[index]) : next }]
  }, 'https://timeapi.io/test', TIME_API_TIMEOUT_MS, parseTimeApi, compensateTimeSample,
  worker ? 'https://clock.example/api/time' : '', WORKER_TIME_TIMEOUT_MS, parseWorkerTime, compensateWorkerSample,
  { setTimeout: (_fn, delay) => { timeouts.push(delay); return 0 }, setInterval: () => { automaticTriggers.push("interval"); return 0 }, addEventListener: (name) => automaticTriggers.push(name), removeEventListener() {} },
  { hidden: false, addEventListener: (name) => automaticTriggers.push(name), removeEventListener() {} }, { now: () => mono }, async (url) => {
    requests.push(url)
    const response = queue.shift()
    if (response?.wait) await response.wait
    mono += response?.duration || 10
    if (!response || response.error) throw new Error('offline')
    return { ok: response.ok ?? true, headers: new Map(response.age ? [['age', String(response.age)]] : []), json: async () => response.data || (worker ? workerData : data) }
  })()
  const cleanup = effect()
  return { hook, timeouts, requests, state: () => states[0], advance: (ms) => { mono += ms }, automaticTriggers, cleanup }
}

test('initial sync makes exactly three requests, registers no automatic resync and keeps running beyond 15 minutes', async () => {
  const clock = harness([{ duration: 1000 }, { duration: 300 }, { duration: 500 }], true)
  await setImmediate()
  assert.equal(clock.state().status, 'synced')
  assert.equal(clock.state().roundTripMs, 300)
  assert.equal(clock.requests.length, 3)
  assert.deepEqual(clock.automaticTriggers, [])
  const initial = clock.hook.now()
  clock.advance(24 * 60 * 60000)
  assert.equal(clock.hook.now(), initial + 24 * 60 * 60000)
  assert.equal(clock.requests.length, 3)
  clock.cleanup()
})
test('initial outage never substitutes device time; cancelled requests cannot publish a sample', async () => {
  const offline = harness([])
  await setImmediate()
  assert.equal(offline.state().status, 'error')
  assert.equal(offline.hook.now(), null)
  offline.cleanup()
  const cancelled = harness([{ duration: 300 }])
  cancelled.cleanup()
  await setImmediate()
  assert.equal(cancelled.hook.now(), null)
})


test('accepts TimeAPI responses slower than five seconds within the request timeout', async () => {
  const clock = harness([{ duration: 8200 }, { duration: 6000 }, { duration: 7000 }])
  await setImmediate()
  try {
    assert.equal(clock.state().status, 'synced')
    assert.equal(clock.state().roundTripMs, 6000)
    assert.ok(clock.hook.now() !== null)
    assert.equal(clock.timeouts[0], 15000)
  } finally { clock.cleanup() }
})

test('starts from the first valid sample without waiting for the remaining requests', async () => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  const clock = harness([{ duration: 300 }, { wait: pending, duration: 500 }, { duration: 400 }])
  await setImmediate()
  try {
    assert.equal(clock.state().status, 'synced')
    assert.ok(clock.hook.now() !== null)
  } finally { clock.cleanup(); release(); await setImmediate() }
})


test('Worker timestamps are validated independently of the device clock', () => {
  assert.deepEqual(parseWorkerTime(workerData), { receivedTimeMs: workerEpoch, sentTimeMs: workerEpoch })
  for (const invalid of [null, {}, { ...workerData, source: 'other' }, { ...workerData, timeZone: 'Asia/Seoul' },
    { ...workerData, receivedTimeMs: '123' }, { ...workerData, sentTimeMs: workerEpoch - 1 },
    { ...workerData, sentTimeMs: workerEpoch + 3001 }, { ...workerData, receivedTimeMs: NaN },
    { ...workerData, receivedTimeMs: 0 }, { ...workerData, sentTimeMs: Date.UTC(2101, 0, 1) }]) assert.throws(() => parseWorkerTime(invalid))
})

test('Worker delay correction removes server processing before taking half the network RTT', () => {
  const timestamps = parseWorkerTime({ ...workerData, sentTimeMs: workerEpoch + 20 })
  assert.deepEqual(compensateWorkerSample(timestamps, 1000, 1120), {
    serverTimeMs: workerEpoch + 70, monoMs: 1120, roundTripMs: 120, networkDelayMs: 100,
  })
  for (const received of [999, 1010, 4001, Infinity, NaN]) assert.throws(() => compensateWorkerSample(timestamps, 1000, received))
})

test('Worker hook uses the configured endpoint, fast timeout and lowest network-delay sample', async () => {
  const clock = harness([
    { duration: 800, data: { ...workerData, sentTimeMs: workerEpoch + 700 } },
    { duration: 200 }, { duration: 300 },
  ], true)
  await setImmediate()
  try {
    assert.equal(clock.hook.source, 'Cloudflare Worker')
    assert.equal(clock.state().status, 'synced')
    assert.equal(clock.state().roundTripMs, 800)
    assert.ok(clock.requests.every(url => url === 'https://clock.example/api/time'))
    assert.equal(clock.timeouts[0], 3000)
    assert.equal(clock.hook.now(), workerEpoch + 1250)
  } finally { clock.cleanup() }
})

test('Worker failures and cached samples never silently use TimeAPI or the device clock', async () => {
  const clock = harness([{ ok: false }, { age: 10 }, { data: { ...workerData, source: 'other' } }], true)
  await setImmediate()
  try {
    assert.equal(clock.state().status, 'error')
    assert.equal(clock.hook.now(), null)
    assert.ok(clock.requests.every(url => url === 'https://clock.example/api/time'))
  } finally { clock.cleanup() }
})
