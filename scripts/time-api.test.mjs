import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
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


const pagesSource = await readFile(new URL('../src/utils/pagesTime.ts', import.meta.url), 'utf8')
const pagesJs = ts.transpileModule(pagesSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { readPagesDate, estimatePagesTime, nextProbeDelay, edgeSample, selectEdgeTime, requestWindow, akamaiSample, chooseTime } = await import(`data:text/javascript;base64,${Buffer.from(pagesJs).toString('base64')}`)

test('GitHub Pages Date is a UTC timestamp with whole-second precision', () => {
  assert.equal(readPagesDate(new Date(workerEpoch).toUTCString()), workerEpoch)
  assert.throws(() => readPagesDate(null))
  assert.throws(() => readPagesDate('invalid'))
})

test('brackets a second rollover with request send and receive bounds', () => {
  const before = { dateMs: workerEpoch, sent: 940, received: 970 }
  const after = { dateMs: workerEpoch + 1000, sent: 1020, received: 1060 }
  const estimate = estimatePagesTime([before, after])
  assert.equal(estimate.offset, workerEpoch + 2.5)
  assert.equal(estimate.width, 85)
  assert.equal(estimatePagesTime([before, { ...after, dateMs: before.dateMs }]).crossed, false)
  assert.equal(estimatePagesTime([before, { ...after, dateMs: workerEpoch + 2000 }]), null)
  assert.equal(estimatePagesTime([after, before]), null)
})

test('adaptive probes narrow a symmetric 4 ms path to under 1 ms', () => {
  const offset = workerEpoch + 176.375
  const samples = []
  let sent = 0
  for (let i = 0; i < 14; i++) {
    const dateMs = Math.floor((offset + sent + 2) / 1000) * 1000
    samples.push({ dateMs, sent, received: sent + 4 })
    const estimate = estimatePagesTime(samples)
    if (estimate.width <= 1 && estimate.crossed) {
      assert.ok(Math.abs(estimate.offset - offset) <= 0.5)
      return
    }
    sent += 4 + nextProbeDelay(estimate, sent + 4)
  }
  assert.fail('did not converge')
})

test('inconsistent midpoint samples fall back to the full send and receive bounds', () => {
  const estimate = estimatePagesTime([
    { dateMs: workerEpoch, sent: 991, received: 1003 },
    { dateMs: workerEpoch + 2000, sent: 1992, received: 1998 },
  ])
  assert.equal(estimate.symmetric, false)
  assert.equal(estimate.width, 7)
})

test('uses Date seconds even when Fastly rounds S up, and subtracts server processing', () => {
  const sample = { dateMs: workerEpoch, sent: 200, received: 214 }
  const seconds = workerEpoch / 1000
  for (const epoch of [seconds, seconds + 1]) {
    const value = edgeSample(sample, `S${epoch}.771250,VS0,VE4`)
    assert.deepEqual(value, { offset: workerEpoch + 566.25, delay: 10 })
  }
})

test('rejects ambiguous boundaries, impossible timings, outdated and missing headers', () => {
  const sample = { dateMs: workerEpoch, sent: 100, received: 120 }
  const sec = workerEpoch / 1000
  for (const header of [null, '', 'broken', `S${sec}.001000,VS0,VE0`, `S${sec}.982000,VS0,VE10`,
    `S${sec}.400000,VS0,VE21`, `S${sec - 2}.200000,VS0,VE0`, `S${sec + 1}.100000,VS0,VE0`]) {
    assert.equal(edgeSample(sample, header), null)
  }
})

test('median of the fastest three tolerates outliers and rejects a split with no consensus', () => {
  const samples = [{ delay: 100, offset: 200 }, { delay: 4, offset: 101 },
    { delay: 3, offset: 100 }, { delay: 5, offset: 90 }, { delay: 50, offset: 130 }]
  assert.deepEqual(selectEdgeTime(samples), { minRtt: 3, spread: 11, offset: 100 })
  assert.equal(selectEdgeTime(samples.slice(0, 2)), null)
  assert.equal(selectEdgeTime(samples.map((value, i) => ({ ...value, offset: i * 1000 }))), null)
})

test('uses network timing when available and falls back if the browser hides or delays it', () => {
  assert.deepEqual(requestWindow(10, 30, { requestStart: 13, responseStart: 20 }), { sent: 13, received: 20 })
  for (const entry of [undefined, { requestStart: 0, responseStart: 0 }, { requestStart: 12, responseStart: 39 }]) {
    assert.deepEqual(requestWindow(10, 30, entry), { sent: 10, received: 30 })
  }
})

test('Akamai milliseconds parse exactly and reject malformed or delayed samples', () => {
  assert.deepEqual(akamaiSample(`${workerEpoch / 1000}.011\n`, 100, 106), { offset: workerEpoch - 92, delay: 6 })
  for (const body of ['', '1797926946.11', '<html>', '0000000000.000']) assert.equal(akamaiSample(body, 100, 106), null)
  assert.equal(akamaiSample(`${workerEpoch / 1000}.011`, 100, 650), null)
})

test('dual sources choose the fastest on agreement and continue when one is unavailable', () => {
  const pages = { offset: workerEpoch, minRtt: 5, spread: 0.4 }
  const akamai = { offset: workerEpoch + 1.5, minRtt: 4, spread: 0.8 }
  assert.equal(chooseTime(pages, akamai).source, 'akamai')
  assert.equal(chooseTime(pages, akamai).difference, 1.5)
  assert.equal(chooseTime(pages, { ...akamai, minRtt: 5 }).source, 'pages')
  assert.equal(chooseTime(pages, null).source, 'pages')
  assert.equal(chooseTime(null, akamai).source, 'akamai')
  assert.equal(chooseTime(null, null), null)
})

test('dual sources flag conflicts and use the previous stable offset to resolve them', () => {
  const pages = { offset: workerEpoch, minRtt: 6, spread: 0.4 }
  const akamai = { offset: workerEpoch + 60, minRtt: 2, spread: 0.3 }
  assert.equal(chooseTime(pages, akamai).conflict, true)
  assert.equal(chooseTime(pages, akamai).source, 'pages')
  assert.equal(chooseTime(pages, akamai, workerEpoch + 58).source, 'akamai')
  assert.equal(chooseTime(pages, akamai, workerEpoch + 30), null)
})
