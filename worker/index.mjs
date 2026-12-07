const allowedOrigins = new Set([
  'https://udmsl.github.io',
  'http://127.0.0.1:5174',
  'http://localhost:5174',
])

export default {
  fetch(request) {
    const receivedTimeMs = Date.now()
    const origin = request.headers.get('Origin')
    const headers = {
      'Cache-Control': 'no-store, max-age=0',
      'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Expose-Headers': 'Age',
      ...(origin && allowedOrigins.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    }
    if (origin && !allowedOrigins.has(origin)) return new Response('Origin not allowed', { status: 403, headers })
    if (new URL(request.url).pathname !== '/api/time') return new Response('Not found', { status: 404, headers })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      ...headers, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400',
    } })
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { ...headers, 'Allow': 'GET, OPTIONS' } })
    // Workers freeze Date.now() between I/O events; do no upstream work here.
    return Response.json({ source: 'cloudflare-worker', timeZone: 'UTC', receivedTimeMs, sentTimeMs: Date.now() }, { headers })
  },
}
