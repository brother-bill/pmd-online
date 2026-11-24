# pmd-online drops `@singularity/contracts` and lints against its return

Epic 74, after `pmd-route-core-shared.md`, `pmd-route-multiplayer-wiki-settings.md`,
`pmd-route-town-dungeon-home.md` and `pmd-route-minecraft-link.md`. Every
api-time call already went through route definitions (`pmdRoute`,
`PmdAuthApi`). This ticket removes what was left of the generated client.

## What changed

- `package.json`: no `@singularity/contracts` dependency. The superproject's
  `pnpm-lock.yaml` loses the matching three lines under the
  `apps/pmd-online` importer. That edit was made by hand: this checkout has
  only pmd-online's submodule initialized, and a plain `pnpm install`
  dropped the api-time and brobot importers. Do not regenerate it here.
- `tsconfig.json`, `e2e/tsconfig.json`, `scripts/tsconfig.json`: every
  `@singularity/contracts` and `@singularity/contracts/*` path is gone
  (`tsconfig.app/spec/editor.json` carry none and inherit the root's).
  `scripts/ts-extension-resolver.mjs` no longer maps the four contracts
  entries. `vitest.dir.config.ts` reads its aliases from `tsconfig.json`, so it
  follows on its own.
- `app.config.ts` and `src/testing/test-providers.ts`: no `provideApi`.
  TestBed's default providers are HttpClient over the testing backend, nothing
  more.
- Testing fakes: `fake-auth-session.ts` types its user as auth-contract's
  `UserPublic` and its stand-in as `PmdAuthApi`'s methods.
  `fake-pmd-save.ts` takes the routes it answers from pmd-contracts' `pmdSave`
  route definitions, not literal paths.
- `eslint.config.mjs`: `no-restricted-imports` refuses `@singularity/contracts`
  and `@singularity/contracts/*` in every linted file, type imports included.
  It restates the shared library-boundary patterns, because flat config
  replaces a rule's options. `eslint-rules/config.test.mjs` pins both of those
  (runs in `pnpm run lint`).
- `scripts/library-resolution.test.mjs` asserts that no project (`tsconfig.json`,
  app, spec, editor, e2e, scripts) has an alias named `@singularity/contracts`
  or pointing into `libs/contracts`. It also asserts that `package.json` does
  not depend on it and the script resolver does not map it.
- `THIRD_PARTY_NOTICES.md` names the workspace libraries the build compiles
  now (pmd-contracts, auth-contract and http-contract in place of contracts),
  and `credits.generated.ts` was regenerated from it.
- Comments that still said a new call goes through the generated `Pmd*Service`
  now name the route definitions (`pmd-request.ts`, the adoption spec, specs'
  headers).

## Behavior (decided)

- The restriction covers specs, e2e and the linted scripts too. There is no
  allowed use left anywhere in the app.
- The fakes keep their loose answer types where specs hand them partial
  bodies (`currentUser`, the refresh answer). Only the user and the routes
  are typed from the contracts.

## Verification

- `node ../../scripts/check-library-freshness.mjs --consumer apps/pmd-online --tsconfig tsconfig.app.json`:
  passed on this checkout, which has no `libs/contracts/generated`. The e2e
  and scripts variants passed too. It first needed
  `pnpm exec turbo run build --filter=@singularity/pmd-contracts --filter=@singularity/pmd-capture`
  from the root (stale `dist` from an older build). That build did not build
  contracts.
- From the root: `pnpm install --frozen-lockfile`: passed.
- `pnpm run lint`: passed, with `node_modules/.cache/eslint` deleted first.
- `pnpm run typecheck`: passed, all five projects.
- `pnpm run test` (once, the full suite): passed, 1663 files, 30,202 tests
  (17 skipped), one worker (memory-limited box).
- `pnpm run e2e:build`: passed.
- No e2e spec was changed, so none was run.
