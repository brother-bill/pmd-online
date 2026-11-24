# Town, dungeon and home services call api-time from route definitions (`pmdRoute`)

Epic 74 (ticket 4739's plan), after `pmd-route-core-shared.md`. These
services no longer import the generated client
(`@singularity/contracts/angular`). They call api-time through pmd-contracts'
route definitions, using `pmdRoute` / `pmdRouteSend`
(`shared/lib/http/pmd-route.ts`).

## What changed

- Town:
  - `MarketService` (was `PmdMarketService`) now uses `pmdMarket`: every
    board, stall, vault, import and parcel route.
  - `WaresStockService` (was `PmdWaresService`) now uses `pmdWares`.
  - `market-save-isolation.spec.ts` now checks that only `MarketService`
    holds the `pmdMarket` route definitions. It used to check the generated
    client.
- Dungeon:
  - `RescueService` and `RescueThanksService` (were `PmdRescueService`) now
    use `pmdRescue`.
  - `RaidScheduleService` (was `PmdDailyService`) now uses
    `pmdDaily.pmdGetRaid`.
- Home:
  - `HomeService` and `FriendPlotsService` (were `PmdHomeService`) now use
    `pmdHome`.
  - `visited-tent.spec.ts`, `visited-hero-house.spec.ts` and
    `home-visit.sim.spec.ts` build `HomeService` on a bare `Injector`. They
    stubbed `PmdHomeService` and now stub `HttpClient`, which `HomeService`
    injects instead (nothing is sent there).
  - Some spec comments named the generated client or `PmdHomeService`.
    They now name the route definitions and `apiBase()` (`/api`). This
    covers the market, vault-withdrawal, rescue-thanks, raid, home,
    friend-plots, plot-mode and home-visit dialog specs, plus the
    `homeApiTimeoutMs` doc in `balance.config.ts`.
- Not changed: the refusal handling, timeouts, sessions, idempotency-key
  reuse and read-cache keys. Every call goes through the same
  `pmdCall` / `PmdReadService.read` path as before. Only its `send` is new.

## Behavior (decided)

- Path and query parameters are passed in their wire form (`String(id)`,
  `limit: String(pageSize)`), as `CallRouteInput` types them (`intParam`'s
  input is a string). They go out on the wire exactly as before.
- Every `Idempotency-Key` write passes the key as the route's declared
  header, through `pmdRouteSend`'s `headers`. These are the market writes
  and the plot deed purchase. The key's lifetime has not changed.
- `MarketService.post` now types `send`'s body as the output of the request
  schema it checked. Before, it was cast to a generated model. The checked
  value is still the only body that can be sent.
- `HomeService.publishNow` still casts the snapshot, now to
  `z.input<typeof PmdHomeUpload>` from pmd-contracts. `RoomLayout.id` is a
  plain `string`, but the contract narrows room ids to its literals.
  api-time validates the body against the real union, as before.
- `RescueThanksService` drops the old enum cast on the gift. The contract's
  `RescueThanksGift` is assignable to the route's body as it is.

## Not done

- `features/multiplayer/services/player-profile.service.ts` still injects
  `PmdHomeService`. It is outside this ticket's three features.
- `src/testing/test-providers.ts` still provides `provideApi(...)`. That is
  left for pmd-drop-contracts, as the previous handoff says.

## Verification

- A fresh worktree first needed `pnpm run generate:contracts` and
  `pnpm exec turbo run build --filter=@singularity/pmd-contracts --filter=@singularity/pmd-capture`
  from the superproject root.
- `pnpm run typecheck`: pass, all five projects.
- `pnpm run lint`: pass, exit 0. Only warnings that were already there
  remain, and none of them is in a changed file. The cache was cold, so
  this was effectively a `--no-cache` run.
- `pnpm run test:dir src/app/features/town`: 190 files, 3945 passed.
- `pnpm run test:dir src/app/features/dungeon`: 336 files, 4397 passed.
- `pnpm run test:dir src/app/features/home`: 212 files, 6413 passed and 15
  skipped.
- `pnpm run e2e:build`: pass (the real AOT build). No Playwright: a fleet
  job may not run the suite, and no e2e spec was changed.
- `pnpm run lint:spelling`: pass, run after this note was written.
