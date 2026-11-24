# core/ and shared/ call api-time from route definitions (`pmdRoute`)

Epic 74 (ticket 4739's plan). core/ and shared/ no longer import the
generated client (`@singularity/contracts/angular`) or the
`@singularity/contracts` root. The one exception is the Minecraft account link
(below).

## What changed

- `shared/lib/http/pmd-route.ts`:
  - `pmdRoute(route, input, { http, ...pmdCall options })` is `pmdCall` with
    its `send` built from ngx-utils' `callRoute`, so the results, refusals,
    timeout and single session renewal are pmdCall's, unchanged.
  - `pmdRouteSend(http, route, input, request?)` is that `send`, for callers
    that pass one on themselves (`PmdReadService.read`, registry's `write`,
    gifts' and transfers' shared handlers).
  - `baseUrl` defaults to `apiBase()`.
  - Spec: `pmd-route.spec.ts`.
- Migrated to pmd-contracts' routes: `SyncService` (`pmdSave`, `pmdDaily`),
  `UnlockLedgerService`, `RegistryService` (`pmdRegister`), `GiftService`,
  `BrobotTransferService`, `MinecraftTransferService` (`pmdTransfer`) and
  `PlayerAliasService` (`pmdHome`). The casts to generated models are gone.
  The zod input types are accepted as they are.
- Auth: `core/services/auth/pmd-auth-api.ts` (`PmdAuthApi`) holds the three
  routes the session drives (current-user, refresh, logout), taken from
  `@singularity/auth-contract` and sent through `callRoute`.
  `PmdAuthService.sessionEndpoints` and `start` take it instead of the
  generated `AuthService`. Its types (and `sign-in-dialog`'s) now come from
  auth-contract.
- `provideApi(...)` moved out of `providePmdAuth()` into `app.config.ts`.
  Feature services still use the generated client.
- Specs and fakes:
  - `src/testing/fake-pmd-save.ts` now answers `/api/pmd/save` and
    `/api/pmd/unlocks` as an `HttpBackend`, with the same `SaveApiServer`
    contract, instead of standing in for `PmdSaveService`.
  - `fake-auth-session.ts` stands in for `PmdAuthApi`. Its dead `idToken`
    stub is gone: ngx-auth's sign-in has not used the generated client since
    it moved to `callRoute`.
  - The rest of `src/testing/**` (`test-providers.ts`'s `provideApi`) is
    left for pmd-drop-contracts.

## Behavior (decided)

- Every `pmdRoute` request is sent `withCredentials: true`, as the generated
  client's were (and as `pmdApiFetch` sends `credentials: 'include'`). It
  does not rely on `authInterceptor` alone. Three specs that pin credentials
  without the interceptor would otherwise fail, and so would any build path
  without it.
- `callRoute` ignores a route's declared request headers. Seven routes
  declare `Idempotency-Key`: the acquisition run and slot, and the transfer
  writes. So `pmdRoute` takes `headers`, typed from the route's `headers`
  slot (required where the route declares one), and adds them by wrapping
  `HttpClient.request`. Once `callRoute` takes headers, narrow the wrapper
  to the credentials.
- No `package.json` dependency was added for `@singularity/auth-contract`.
  It resolves through the tsconfig paths from #1807, and adding it would
  stale the superproject's lockfile.

## Not done

- `core/services/minecraft-link/minecraft-link.store.ts` and
  `minecraft-link-parse.ts` still use `MinecraftAccountLinkService` and the
  `MinecraftAccountLink*` types. The `/minecraft/account-link` routes exist
  only in `libs/contracts/src/http/minecraft-account-link/`, not in
  pmd-contracts or auth-contract. They need a library change first.
- `shared/lib/credits/credits.generated.ts` names `@singularity/contracts`
  only in credits text.

## Proposed follow-ups

- FLEET_TICKET: move the `/minecraft/account-link` route definitions and
  schemas into pmd-contracts (re-exported by contracts' registry so
  api-time's document is unchanged), then migrate the minecraft-link store.
- FLEET_TICKET: ngx-utils `callRoute` should send a route's declared request
  headers (http-contract's `routeRequest` too), so `pmdRoute` can drop its
  header wrapper.

## Verification

- `pnpm run typecheck`: pass (all five projects).
- `pnpm run lint`: pass, exit 0. The first run was on a cold cache, which
  amounts to a `--no-cache` pass. Only the existing warnings remain.
- `pnpm run test:dir src/app/shared`: 303 files, 5991 passed.
- `pnpm run test:dir src/app/core`: 148 files, 2142 passed.
- `ng test --include='src/app/core/**/*.spec.ts'` with a 6 GiB heap:
  148 files, 2142 passed.
- `pnpm run test` (full suite): 1655 of 1656 files passed, and 29366
  tests passed, 1 failed and 17 were skipped. The one failure is
  `features/dungeon/lib/tutorial/tutorial-floor.spec.ts`, "reproduces a
  complete, reachable plan for 50 seeds". It hit the 5s test timeout under
  full-suite load (3 workers on 4 CPUs). It is CPU-bound dungeon generation
  with no HTTP. Run alone it passes (`test:dir`, 12/12), and this change
  does not touch it.
