import assert from 'node:assert/strict'
import test from 'node:test'
import worker from '../worker/index.mjs'
const request = (path='/api/time', options={}) => new Request(`https://udms-time-api.example${path}`, options)

test('Worker returns fresh, millisecond UTC timestamps with no caching', async()=>{
  const first = worker.fetch(request())
  assert.equal(first.status,200)
  assert.equal(first.headers.get('cache-control'),'no-store, max-age=0')
  assert.match(first.headers.get('content-type'),/application\/json/)
  const data=await first.json()
  assert.equal(data.source,'cloudflare-worker')
  assert.equal(data.timeZone,'UTC')
  assert.ok(Number.isSafeInteger(data.receivedTimeMs))
  assert.ok(data.sentTimeMs>=data.receivedTimeMs)
  const original=Date.now
  let timestamp=Date.UTC(2026,11,7)
  Date.now=()=>timestamp++
  try{
    const a=await worker.fetch(request()).json()
    const b=await worker.fetch(request()).json()
    assert.ok(b.receivedTimeMs>a.sentTimeMs)
  }finally{Date.now=original}
})
test('Worker allows only configured browser origins and supports preflight',()=>{
  for(const origin of ['https://udmsl.github.io','http://127.0.0.1:5174','http://localhost:5174']) {
    const response=worker.fetch(request('/api/time',{headers:{Origin:origin}}))
    assert.equal(response.status,200)
    assert.equal(response.headers.get('access-control-allow-origin'),origin)
  }
  const denied=worker.fetch(request('/api/time',{headers:{Origin:'https://example.com'}}))
  assert.equal(denied.status,403)
  assert.equal(denied.headers.get('access-control-allow-origin'),null)
  assert.equal(worker.fetch(request('/api/time',{method:'OPTIONS',headers:{Origin:'https://udmsl.github.io'}})).status,204)
})
test('Worker rejects unknown paths and mutations',()=>{
  assert.equal(worker.fetch(request('/')).status,404)
  const response=worker.fetch(request('/api/time',{method:'POST'}))
  assert.equal(response.status,405)
  assert.equal(response.headers.get('allow'),'GET, OPTIONS')
})
