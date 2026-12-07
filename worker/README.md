# Cloudflare 시간 API

작은 Worker 하나가 요청 시점의 UTC 시각을 직접 반환합니다. 외부 API 요청, DB, KV, Durable Objects, 스케줄러, 브라우저 렌더링은 사용하지 않습니다. 무료 Workers 플랜의 기본 한도 안에서 동작하도록 구성합니다.

## API

GET /api/time returns JSON with source=cloudflare-worker, timeZone=UTC, receivedTimeMs and sentTimeMs (Unix milliseconds). Every response disables caching. Browser access is restricted to https://udmsl.github.io and the local development origins on port 5174. GET without Origin is allowed for diagnostics. Unsupported methods and paths are rejected.

## Time correction

The browser records monotonic send/receive times. It computes networkDelay = browser RTT - (sentTimeMs - receivedTimeMs), then anchors serverTimeMs = sentTimeMs + networkDelay/2 at browser receive time. It starts from the first valid response and prefers the shortest networkDelay from three samples. It synchronizes only on page entry (three samples) or explicit manual resynchronization. There are no periodic, visibility or network-recovery requests. The clock continues from the last successful monotonic anchor without a 15-minute expiry. Failed synchronization never silently uses the device wall clock.

The correction assumes approximately symmetric network delays. Worker Date.now() is the last I/O timestamp and may remain frozen during handler execution; the two fields must not be interpreted as high-resolution CPU measurements. Source clock error, event queueing, path asymmetry, rendering delays and background suspension remain. Worker clock is not a certified KRISS/NTP time source.

## Wrangler

- Install: npm install --save-dev wrangler
- Authenticate: npx wrangler login
- Local API: npx wrangler dev --config worker/wrangler.jsonc --port 8787
- Validate bundle: npx wrangler deploy --config worker/wrangler.jsonc --dry-run
- Deploy: npx wrangler deploy --config worker/wrangler.jsonc

OAuth credentials stay outside the repository. A Cloudflare account and authorized login are needed for actual deployment. Use the emitted workers.dev URL; never put an API token in frontend code.

## Client configuration

Set VITE_TIME_WORKER_URL to the full deployed /api/time endpoint in .env.production. Local testing uses .env.development.local and http://127.0.0.1:8787/api/time. A configured Worker is the exclusive source: a failure does not silently switch to TimeAPI or device time. Without the setting, the existing TimeAPI configuration remains available for rollback.

## Deployed endpoint

https://udms-time-api.twinboy.workers.dev/api/time

## Initial measurement (2026-12-07, one client/network)

Worker upload: 1.32 KiB, gzip 0.62 KiB; JSON payload: 105 bytes. Ten sequential HTTPS requests: minimum 140.1 ms, median 148.1 ms, maximum 628.6 ms. The first connection was the slowest; the remaining nine measured 140.1–176.8 ms. CORS returned the configured website origin, and cache headers were no-store.

One KRISS NTP query (3.55 ms RTT) was used as the reference, advanced with performance.now(). The compensated Worker estimate differed by +227.9 ms on the initial connection and by -5.2 to +12.6 ms over the remaining nine samples. Cloudflare NTP was also reachable (2.73 ms RTT). These are initial observations, not an accuracy guarantee, long-term study or certificate. Repeat checks from actual classroom networks when accuracy is important.
