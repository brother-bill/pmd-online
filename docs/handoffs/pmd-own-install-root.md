# pmd-online is its own install root (epic 74)

pmd-online now installs from its own root, in both layouts: a clone of its own
(`git clone --recurse-submodules`) and `apps/pmd-online` inside singularity.
It has its own `pnpm-workspace.yaml` and `pnpm-lock.yaml`. The shared libraries
are nested submodules, `libs/kit` at a68bf64 and `libs/pmd-shared` at a04b431
(singularity main's pins), read from source. Singularity's workspace negates it.

Two commits, one per repository, which land together:

- **pmd-online** (this one): the install root, the submodules, the path
  changes, the README and this note.
- **singularity**: `!apps/pmd-online` in `pnpm-workspace.yaml`, the root
  lockfile without pmd-online's importer, turbo.json without
  `@singularity/pmd-online#build`, three new rows in
  `scripts/config-copies/check-copies.mjs`, the flip paragraph in
  `deploy/github/README.md`, and the pointer to this commit.

**Merge order: pmd-online first.** The singularity commit records this
pmd-online commit, and the pointer must name a commit that is on pmd-online's
`main`. Land singularity right after it. In between, nothing breaks: singularity
main still records the old pmd-online, which has no `pnpm-workspace.yaml`, so
every tool there stays in workspace mode.

## What changed

| Area | Was | Now |
|---|---|---|
| Install | a member of singularity's workspace | `pnpm-workspace.yaml` (packages `.` plus the eight libraries it compiles, not ngx-sky), its own lockfile, `frozenLockfile: true` |
| Library source | `../../libs/...` (`baseUrl: "../../"`) | `libs/<group>/<lib>/src/...` with `baseUrl: "."`: the same strings in both layouts (e2e and scripts use `baseUrl: ".."`) |
| e2e and pmd-capture | read `dist/` (needed a pmd-capture build, guarded by `check:libraries:e2e`) | read from source (`@singularity/pmd-capture` and `/automation` paths in `e2e/tsconfig.json`) |
| Freshness guards | `check:libraries`, `:e2e` and `:scripts` before most scripts | gone: nothing reads a library's dist |
| Build output | `../../dist/apps/pmd-online*` (singularity's dist) | `dist/apps/pmd-online*`, under this root (operator note 2: the name is kept) |
| Toolchain | singularity's root devDependencies | its own: Angular CLI, build, compiler-cli and language-service 21.2.x, typescript 5.9.3, vitest 4 and coverage-v8, jsdom, eslint 9, @eslint/js, typescript-eslint 8.47.0, angular-eslint 20.6.0, eslint-config-prettier, @playwright/test, playwright, pngjs, http-server, tslib, @types/node, prettier, yaml, ng-packagr; `packageManager: pnpm@11.5.1`, `engines.node: ^22.23.3` |
| Probe scripts | `require(path.resolve(…, '../../node_modules/.pnpm/playwright@1.60.0/…'))` | `require('playwright')`, `require('pngjs')` (except `probe-3d-look.cjs`, below) |
| ESLint library boundary | `../../scripts/eslint/library-boundary.mjs` | the copy at `scripts/eslint/library-boundary.mjs` |

The lockfile was seeded from singularity's, so every package pmd-online's
importer resolves has the version singularity's lockfile gave it, Angular
21.2.25 with the build at 21.2.13 included. I compared all of them, and the
only differences are the `link:` paths and the two new devDependencies,
playwright and pngjs.

## Behavior (decided)

- **Overrides: every one of singularity's that reaches this graph.** These
  are the #3563 Angular build pin (with `@angular-devkit/build-angular`, which
  ngx-ui's Storybook devDependency pulls in), the zod singleton and its
  `publicHoistPattern`, `rxdb>firebase: '-'`, `rxdb>ajv` and `ws@^8`. The
  security floors that reach it through the CLI and Storybook are in too:
  lodash, path-to-regexp, proxy-addr, fast-uri and `undici@^6`. Without the
  path-to-regexp floor, express 4 resolved 0.1.13 here, where singularity
  forces 8.4.2. Every `allowBuilds` entry is `false`, as in singularity.
- **The catalog has the 15 entries the libraries and the app name**, each the
  same as singularity's. `lib-pin-parity.mjs` reports "15 shared entries, 15
  agree".
- **`zod` is a declared dependency now** (`catalog:`). `src` imports it, and
  it used to arrive through singularity's root hoist.
- **The nested libraries build in this root.** The site e2e job
  (`build-sites-site.yml`) runs `pnpm -C apps/pmd-online --filter './libs/**'
  run --if-present build`, and the bump gate runs pmd-capture's build. Those
  build scripts reach `../../../scripts/library-build-receipt.mjs` (and
  `check-library-freshness.mjs`), which is pmd-online's `scripts/` here, and
  the kit's `tsconfig.angular.json` extends `../../tsconfig.base.json`. So
  this repository carries byte copies of the two scripts, registered in
  singularity's config-copies table, and a `tsconfig.base.json` of its own.
  That file has the same options as singularity's and only the paths of the
  libraries mounted here. ng-packagr and yaml are devDependencies for those
  builds. All eight libraries built. Nothing in the app reads their output.
- **`lib` is `es2022` for every project** (was `es2020`; the target was
  already es2022). pmd-capture's source uses `new Error(message, { cause })`.
  The e2e project needs it, and `e2e/helpers/fixture-lifecycle.ts`, which
  the spec project compiles too, then needs `override` on its `cause`
  property in every project at once. All five projects typecheck clean with
  it.
- **`serve` and `extract-i18n` use `@angular/build`'s builders**
  (`@angular/build:dev-server` and `:extract-i18n`), not
  `@angular-devkit/build-angular`'s. build-angular is not a dependency here,
  and the application builder's dev server is the same one either way.
- **ESLint ignores `libs/**`, vitest.dir excludes it, the spelling guard
  skips the root `libs/`, and prettier ignores it.** `ng test` only discovers
  specs under `src/`, its source root.
- **The library-resolution test now pins the layout:** no project resolves
  outside this root or through `..`, e2e reads capture's source, no script
  runs a freshness guard or climbs above the root, angular.json's outputs,
  the toolchain, the workspace packages and overrides, and `.gitmodules`. The
  turbo.json assertion is gone.
- **`engines.node` is `^22.23.3`**: `.nvmrc`'s version as the floor, within
  Node 22.

## Files under src/ and e2e/tests/ that need a change I could not make

Operator note 2 keeps `src/**` and `e2e/tests/**` out of this lane, so these
are left as they are:

- **`src/environments/environment.spec.ts:123`** pins angular.json's
  community `fileReplacements` key to
  `'../../libs/kit/ngx-utils/src/lib/crash-report/sentry-sdk.ts'`. I left
  angular.json's two community entries (`community`, `community-e2e`) on that
  string so the suite stays green. In the own root, though, the build reads
  `libs/kit/ngx-utils/...` inside this directory, so the replacement no longer
  matches, and the community builds bundle the real Sentry SDK chunk. It is
  inert, since `sentryDsn` is empty there. In a clone of its own the
  `replace` path does not exist, which Angular accepts without a word. The fix
  is one commit across both files: `libs/kit/ngx-utils/src/lib/crash-report/sentry-sdk.ts`
  (no `../../`) in angular.json's two entries and in the spec's `sdk`
  constant.
- **`src/app/shared/config/ui-scale.config.spec.ts:1012`** reads
  `'../../libs/kit/ngx-ui/src/lib/styles/components/_game-menu.scss'` from
  the app root. Inside singularity that is singularity's own libs/kit, at the
  same commit, so it passes. In a clone of its own it does not exist, and
  that spec fails. It should read `libs/kit/ngx-ui/...`.
- **`scripts/probe-3d-look.cjs:63-64`**, owned by a running job, still
  requires Playwright and pngjs through
  `../../node_modules/.pnpm/…`. That is singularity's store, which still
  holds both, so it runs inside singularity and fails in a clone of its own.
  It needs the same fix as the others: `require('playwright')` and
  `require('pngjs')`.

## Not done

- **The `../../scripts/fleet-e2e-bundle.mjs` mentions** in a few probe
  headers stay. That is singularity's fleet tooling, which only exists where
  fleet jobs run, and it already handles the own root.
- **`CLAUDE.md` and `AGENTS.md` still describe the superproject layout**, for
  example "tsc resolves `@singularity/pmd-contracts` from source (`paths` to
  `libs/pmd-contracts/src`)" and the line about pmd-capture's dist being read
  by e2e. Both files are the owner's.

## Verified

On the fleet box (4 CPUs, an 8 GiB cgroup), 2026-11-26.

In singularity, at the root:

- `pnpm install --frozen-lockfile`: pass, with the root lockfile regenerated
  without pmd-online. The regeneration ran over every member's manifest:
  api-time and the brobot apps are placeholders in a fleet worktree, so a
  plain `pnpm install` there would have pruned them too. Its diff against
  the old lockfile is pmd-online's importer and the 80 packages only it used,
  and nothing else. Every other importer, the overrides and the catalog are
  byte-identical.
- `node scripts/pmd-online-layout.mjs mode`: `own-root`. `... install`: pass.
- `node scripts/lib-pin-parity.mjs`: pass. Both pins are equal, and the
  catalog has 15 shared entries, all 15 in agreement.
- `pnpm run test:bump-gate` (103 tests), `test:fast-lane` (179),
  `test:staged-workflows` (12), `test:config-copies`, `check:staged-workflows`,
  `registry:check` ("6 sites, 4 APIs, 6 releases", with
  `build.own_root.output` unchanged) and `check:docs`: all pass.
- `node scripts/config-copies/check-copies.mjs --strict`: ok for
  apps/pmd-online, with the three new copies.

In apps/pmd-online:

- `pnpm install --frozen-lockfile`: pass.
- `pnpm run lint` from a cold cache (eslint, the spelling guard, import
  cycles and 172 rule and script tests): pass.
- `pnpm run typecheck`, all five projects, cold: pass.
- `pnpm run build`: pass, with boot-js (262 files, 11,246 KB of the 11,776 KB
  cap), no-eval and notice-packages, into `dist/apps/pmd-online/browser`.
- `pnpm run e2e:build`: pass, into `dist/apps/pmd-online-e2e`.
- `cd e2e && npx playwright test tests/dungeon-run.spec.ts
  tests/persistence.spec.ts tests/chat-own-name.spec.ts`: 3 passed (54s),
  through the fleet guard. The e2e project reads pmd-capture from source.
- `pnpm --filter './libs/**' run --if-present build`, the site e2e job's
  library step: all eight built.
- `node --test scripts/library-resolution.test.mjs`: 28 pass.
- The guest check: `pnpm dev` with nothing behind `/api`, booted to the
  square with Playwright. It reached `HubWorldScene` with no error on screen.
  `GET /api/auth/current-user`, `/api/pmd/population` and `/api/pmd/daily`
  got the dev server's `index.html` (200), and `POST /api/pmd/installs` and
  `/api/pmd/presence/heartbeat` got 404. The console logged one 404 line.
  The README says that.
- `pnpm run test`: pass. 1687 files, 31,640 tests passed and 17 skipped, in
  759s on one worker (the memory cap's figure), with the library-resolution,
  e2e-config, ng-test, boot-js and no-eval script tests first. That is the
  command singularity's `test:pmd` runs in the own root
  (`pnpm -C apps/pmd-online run test`, which the layout's dry run printed), so
  it stands for that check. It was not run a second time from the root.
- `pnpm run build:pmd-online` from singularity's root: pass, through
  `pmd-online-layout.mjs task build`, with all three post-build guards.
- In an empty directory outside singularity (`/fleet-e2e/…`, with no
  `node_modules` above it): `git clone --recurse-submodules` of this branch,
  `corepack pnpm install --frozen-lockfile` and `corepack pnpm run build`
  passed, and the guards gave the same figures. That directory has been
  removed.
- `pnpm run lint:spelling` after this note: pass.

One box incident, for the record. The first standalone clone went into
`/tmp`, a 2 GB tmpfs here, and filled it while a unit run was going. That run
was thrown away. The figures above come from a clean rerun.
