# Handoff: the community build (fully offline)

Epic 74 preparation. Nothing was made public and no repository setting changed.

## What landed

- `ng build --configuration community` (`pnpm run build:community`) with
  `environment.community.ts`: `apiBaseUrl`, `googleClientId`, `sentryDsn`,
  `sentryTunnel` and `worldUrl` empty, `assetBaseUrl: '/assets-local'`, no
  service worker. The folder `apps/pmd-online/assets-local/` (gitignored) is
  copied in as `/assets-local` when present. `ng serve --configuration
  community` works too.
- `community-e2e` (the same plus `debugHooks`) for the e2e spec, built by
  `pnpm run e2e:build:community` (`scripts/e2e-build.mjs --community`).
- Both community configurations replace ngx-utils' `sentry-sdk.ts` with
  `src/environments/sentry-sdk.community.ts`, so no Sentry code is bundled
  (checked on the build output; the e2e build still has it).
- One switch, `apiConfigured()` / `ONLINE_FEATURES`
  (`shared/lib/http/online-features.ts`). With no server, every API URL is
  under `NO_API_BASE` and is refused before the network: `pmdApiFetch` rejects,
  `pmdCall` answers `offline` without sending, and `offlineBuildInterceptor`
  (first in the chain) refuses HttpClient requests. The availability monitor
  is never started, and the health monitor watches a base nothing requests.
- Not started offline: the auth session (`PmdAuthService.startOffline`, a guest
  for good), the install id, the presence heartbeat, the population poll.
- What the player sees, all through `online_unavailable.*` (en, es, ja):
  - no Account row on the main menu;
  - the sign-in dialog, Settings' account section, the issue report dialog,
    the Wares stall, Storage's traveling pane, the register note, the wiki's
    discussion, the rescue board and the raid panel show the notice;
  - Settings has no sign-in method, Twitch or Minecraft rows;
  - the Trade Post, gift mailbox, home visits, party, party status and world
    roster dialogs are marked `static onlineOnly`, and `DialogService.open`
    opens `OnlineUnavailableDialogComponent` in their place.
- `e2e/tests/community-build.spec.ts` plus `e2e/helpers/community-build.ts`.
  The worker builds the community bundle when it is missing or older than the
  e2e build, and serves it on 4202. `/assets-local` comes from the asset
  mirror (fetched by the Node process, never the page). The browser resolves
  only localhost. The spec walks main menu → real quiz → partner → beach cold
  open → "Let's go." → first floor → one turn → reload (the save is kept) →
  Settings notice. It asserts no request or WebSocket tried to leave, no page
  error, and no console error besides CDN 404s.

## Behavior (decided)

- The spec uses a `community-e2e` build (community plus test hooks), the way
  the `e2e` build is dev plus test hooks. `environment.spec.ts` pins that it
  differs only in `debugHooks`.
- Parties and Zosma are off in the community build too: parties pair over
  public Nostr relays, which is a request leaving the machine.
- Issue reports are gated on `ONLINE_FEATURES`, not on the DSN, so the dev
  build behaves as before.
- The shipped CDN lacks `ui/type-icons.png` (a 404 in every build). The spec
  allows 404s under `/assets-local` only.

## Verification

- `pnpm run typecheck` passed. `pnpm run test:dir src` passed: 1634 files,
  29104 tests. Lint is clean: eslint, spelling, import cycles at 111 (the
  ceiling). Both community builds were built; the community bundle has no
  Sentry code.
- **The e2e spec was NOT run under Playwright's test runner.** This runner
  refuses every run (`FLEET_E2E_STATE_DIR` is unset, so it predates the
  allowance). The same journey was driven step by step against the
  community-e2e build with a Playwright library probe. It reached the floor
  and a reload, and found zero outbound requests and zero page errors.
  The probe did not use the resolver flag.
- `pnpm run test` (the full AOT run) was not run in this job; `test:dir src` was.

## Follow-ups (FLEET_TICKET proposals)

- Superproject `deploy/github/`: have the nightly e2e job run
  `pnpm run e2e:build:community` after "Build pmd-online for e2e", so the spec
  does not spend about a minute building inside a part.

## Follow-up: the spec now loads under Playwright (PR 1786 review)

- On the merged tree the spec did not load: Playwright transpiles the e2e
  tree to CommonJS, and the helper used `import.meta.url`
  ("exports is not defined in ES module scope", then "No tests found").
  It also imported `e2e-build.mjs`, whose top-level `await` a `require`
  cannot load.
- The fix:
  - The helper's paths come from `__dirname`.
  - The server is a child process, `node scripts/e2e-serve.mjs --community`
    (port 4202, the community-e2e build).
  - The two `.d.mts` files are gone.
  - With no build on disk, `e2e-serve.mjs` now names the right build command.
- Proved here:
  - `pnpm exec playwright test --config=e2e/playwright.config.ts
    e2e/tests/community-build.spec.ts --list` lists the test. Before the fix
    the same command printed the reported error and "No tests found".
  - The e2e typecheck and `pnpm run test:e2e-config` (21 tests) pass.
  - `e2e-serve.mjs --community` started over a fresh community-e2e build,
    served the index (200) and refused a POST (405).
- The spec itself was still not run here. This runner refuses Playwright
  test runs; the operator runs it after the push.

## Follow-up: asset fetches in Node (PR 1786, second review)

- Under `PMD_E2E_ASSETS=live` the spec failed 3 runs of 3 on
  `route.fetch: read ECONNRESET`. `route.fetch` goes out through the browser
  context, and that browser resolves nothing but localhost.
- Every `/assets-local` file is now fetched by the test process with Node's
  own `fetch` (`e2e/helpers/node-asset-fetch.ts`), then answered with
  `route.fulfill` (status, headers, body). This covers both the live
  branch and the mirror's CDN fetch.
- A file it cannot get is recorded, and the test fails with a message
  naming the files and the step. Closing an already-closed context is no
  longer an error.
- `src/testing/node-asset-fetch.spec.ts` (8 tests) drives the helper
  against a real HTTP server on 127.0.0.1.
- Verified here:
  - typecheck, lint and the full unit suite (1636 files, 29126 tests) pass;
  - the spec lists under `--list`.
- The spec itself was still not run (this runner refuses Playwright runs).

## Follow-up: a robust asset fetch (PR 1786, third review)

- The spec passed once in three (49 s, zero outbound requests). The two red
  runs could not fetch 4 and 10 ordinary files: `fetch failed`,
  `terminated`, timeouts. Every request fired its own fetch at once, with
  no retry.
- `e2e/helpers/node-asset-fetch.ts` now has two parts:
  - `AssetFetchQueue`: at most 8 fetches in flight, a shared fetch for
    duplicate URLs, 30 s an attempt, and 3 retries with backoff (0.5 s,
    1.5 s, 4 s). It retries on a network error, a timeout, a 5xx, a 429 or
    a 408, and never on a 404 or other 4xx. A file waiting to retry gives
    its slot back.
  - `CommunityAssetSource`: reads the regular mirror's disk copy first
    (`PMD_E2E_ASSET_CACHE` or `~/.cache/pmd-online-e2e-assets`) and writes
    every 200 back, so a second run fetches nothing it already has. A 404
    is passed through and remembered. A Range is answered as a 206, and a
    HEAD has no body.
  - A file still failing after its retries keeps the clear error, now with
    every attempt listed.
- Behavior (decided): the disk copy is used under `PMD_E2E_ASSETS=live`
  too, and is not revalidated. This spec's subject is the community build,
  not the CDN's freshness. The rest of the suite's mirror and live modes
  are unchanged.
- `src/testing/node-asset-fetch.spec.ts` (16 tests) drives the queue and
  the source with a fake fetch and a recorded sleep: the concurrency bound,
  retries and backoff, the 404 rule, giving up, the slot given back, the
  second run from disk, Range and HEAD. One test runs against a real HTTP
  server.
- Verified here:
  - typecheck, lint and the full unit suite (1636 files, 29134 tests) pass;
  - the spec lists under `--list`.
- The spec itself was not run here (this runner refuses Playwright runs).
