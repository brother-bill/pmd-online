# WaresStockService: today's Sudowoodo stock from api-time (#4598)

## What landed

- `src/app/features/town/services/wares-stock.service.ts`: `WaresStockService`, root-provided.
  - `load()` reads `GET /pmd/wares` through `PmdReadService`'s call form (the generated
    `PmdWaresService`), parsed by `WaresStockResponseSchema`. It resolves
    `{ state: 'open', stock }` or `{ state: 'closed', reason }`. Concurrent loads share one request.
  - `check(request)` posts `/pmd/wares/check` through `pmdCall` and resolves `'ok'`, a
    `WARES_ERROR_CODES` code, or `'unreachable'`.
  - Nothing runs at construction and no timers are armed. Nothing is rolled on the device: the
    spec reads the source and fails if it mentions `dailyShopStock`, `shop.config`,
    `waresStockForDayKey` or an RNG.
- `PmdReadService.read` (call form) takes a fourth argument, `{ public: true }`. Without it a
  signed-out read still sends nothing. With it a guest reads the route too. The cache still empties
  on every change of account.
- `src/testing/wares-stock.fixture.ts`: `waresStockFixture(dayKey, { season?, serverTime? })` builds
  an answer that passes the schema, with rows from `waresStockForDayKey`. `season` left out means the
  day's own season, `null` means none, and an id means that season's rows on any day.

## Behavior (decided)

- **Guests read the stock.** The contract marks both routes public ("guests play"), and
  `PmdReadService` sent nothing signed out, so I added the `public` option instead of going around
  the shared read budget.
- **Closed reasons:** `unreachable` means no answer came back (offline, a timeout, the shared
  backoff). `refused` means api-time answered with a status that is not ok (4xx, 5xx, 429).
  `malformed` means a 2xx body the schema refuses, OR a fresh answer from api-time whose
  `nextRotationAt` is already at or before `ServerClock.now()` (clock skew; it is never served and is
  dropped from the cache).
- **Staleness:** an answer is served only while `nextRotationAt > ServerClock.now()`. A cached answer
  that has rotated is invalidated and read again once. If that read fails, the counter is closed.
  Within the same game day, the last good answer from earlier is still served when api-time is down,
  because the stock does not change during a day.
- **check():** a request that fails `WaresPurchaseCheckRequestSchema` is never sent and comes back
  as `'unreachable'`. Anything else without a verdict also comes back as `'unreachable'`: a
  throttle, a 5xx, a refusal with no Wares code, or a 2xx body the schema refuses. A 409 code
  (`stale-day`, `price-mismatch`) drops the cached stock, so the next `load()` reads it again.

## Verification

- `pnpm run lint`, `pnpm run typecheck`: pass. `eslint --no-cache` on the changed files: pass.
- `pnpm run test:dir src/app/features/town/services src/app/core/services/pmd-read`: 274 passed.
- Full `pnpm run test`: 1569 files, 26757 passed, 17 skipped, exit 0.

## Next

- The next ticket's Wares dialog calls `load()` and `check()`, and shows a closed line per reason.
