# The Minecraft account link calls api-time from route definitions (`pmdRoute`)

Epic 74, after `pmd-route-core-shared.md`, `pmd-route-multiplayer-wiki-settings.md`
and `pmd-route-town-dungeon-home.md`. This was the last feature on the
generated private client. The `/minecraft/account-link` routes and schemas
moved into `@singularity/pmd-contracts` in singularity #1782
(`minecraftAccountLink`, `MinecraftAccountLink*`).

## What changed

- `core/services/minecraft-link/minecraft-link.store.ts` injects `HttpClient`
  instead of `MinecraftAccountLinkService`. Each of its five calls is now
  `pmdRouteSend(this.http, minecraftAccountLink.<route>, input)`, handed to
  the same `pmdCall` as before (`MINECRAFT_LINK.requestTimeoutMs`,
  `session: this.auth`). The start and confirm bodies are the route's `body`.
- `minecraft-link-parse.ts` takes its types from `@singularity/pmd-contracts`
  and says why it is still hand-written (below).
- `minecraft-link.store.spec.ts` already faked api-time at HttpClient
  (`answerPmdApiAsSent`). The read's header check now expects no headers at
  all: the generated client added `Accept: application/json`, and
  `callRoute` does not, as with every service migrated before it. A new case
  pins the single session renewal after a 401 and the resend that follows,
  with credentials.
- `git grep @singularity/contracts -- src/app` now lists only `app.config.ts`
  (`provideApi`, left for the drop-contracts ticket #4802) and
  `shared/lib/credits/credits.generated.ts` (credits text).

## Behavior (decided)

- The answers are still read by the hand-written readers, not by
  pmd-contracts' zod schemas. The schemas are `strictObject`s, so an answer
  with a field the app does not know would be refused whole and the row would
  show "can't check". The readers keep the named fields and drop the rest,
  which `minecraft-link-parse.spec.ts` pins ("keeps only the fields the
  contract names"). This also follows `pmdRoute`'s rule: the route describes
  what api-time sends, and the caller's reader decides what it accepts. The old
  reason (keeping `@singularity/contracts`' runtime barrel out of the bundle)
  no longer applies, and the comment now says so.
- The requests are unchanged on the wire: the same URLs under `apiBase()`
  (`/api`), methods, JSON bodies and credentials. The one difference is the
  missing `Accept` header, as above.

## Verification

- A fresh worktree first needed `pnpm run generate:contracts` and
  `pnpm exec turbo run build --filter=@singularity/pmd-contracts --filter=@singularity/pmd-capture`
  from the superproject root.
- `pnpm run typecheck`: pass, all five projects.
- `pnpm run lint`: pass, exit 0. The cache was cold, so this was effectively
  a `--no-cache` run.
- `node scripts/ng-test.mjs --watch=false --include='src/app/core/**/*.spec.ts'`
  (6 GiB heap): 148 files, 2144 tests passed.
- `pnpm run test:dir src/app/core/services/minecraft-link src/app/features/settings/ui/dialog/audio-settings-dialog`:
  8 files, 110 passed. This includes `minecraft-link-row.component.spec.ts`,
  the row that provides the store.
- `pnpm run e2e:build`: pass (the real AOT build).
- The full `pnpm run test` was not run. Only `core/` changed, and the core
  AOT run above is this ticket's acceptance. No e2e spec was changed.
- `pnpm run lint:spelling`: pass, run after this note was written.
