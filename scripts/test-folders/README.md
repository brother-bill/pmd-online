# Per-folder unit test tasks

The unit suite, split into one turbo task per folder, so a change re-runs only
the folders whose inputs it touched. The whole-suite `pnpm run test` stays
the gate and does not go through turbo (#2422 took the turbo runner out of
the gate path after the bump gate's unit run ran out of memory under it).
`test:folders` is the only caller of turbo here, and `turbo.json` holds
nothing but these tasks.

```bash
pnpm run test:folders                         # --check, then every folder task through turbo, one at a time
node scripts/turbo-run.mjs test:folder:features-home   # one folder, cached
pnpm run test:folder:features-home            # one folder, no cache (the command itself)
node scripts/test-folders/generate.mjs        # rewrite the tasks after the import graph moved
node scripts/test-folders/generate.mjs --check    # exit 1 when turbo.json or package.json is stale
node scripts/test-folders/generate.mjs --report   # each folder's closure, what it reads whole, why it is wide
node scripts/test-folders/measure.mjs --commits 50  # the numbers below
node --test scripts/test-folders/*.test.mjs   # the spec (`test:test-folders`; not part of `pnpm run test`)
```

## The folders

Each child of `src/app/features/`, `src/app/core/` and `src/app/shared/` that
holds a spec, plus `scripts/`. A folder with no spec gets no task
(`core/dialogs`, `shared/enums`, `shared/events` and `shared/types` today).

- A `src` folder's script is `ng test --watch=false
  --include='<folder>/**/*.spec.ts'`, a directory glob (a single file's
  `--include` misleads the compiler; see the app's CLAUDE.md). It runs through
  `scripts/ng-test.mjs` with the same 6 GiB heap as `pnpm run test`, because
  that wrapper is `ng test` with the spec program's compilation released
  before bundling, which keeps one run inside an 8 GiB box.
- `scripts` is every `scripts/**/*.spec.ts` on Node's test runner, as
  `test:dir scripts` runs them.

The 73 specs outside those folders (`src/app/shell/`, `src/testing/`, the
`src/` and `src/app/` roots, `src/environments/`) have no folder task. The
full suite runs them.

## The inputs

`graph.mjs` walks each folder's transitive closure from its spec files and
`generate.mjs` writes it into `turbo.json` as that task's `inputs`, between
the `BEGIN test-folders` and `END test-folders` comments. The header of
`graph.mjs` lists what it follows. In short:

- imports of every kind, resolved by TypeScript over the folder's tsconfig
  (`tsconfig.spec.json`; `scripts/tsconfig.json` for `scripts`), so tsconfig
  `paths` lead into the libraries' source under `libs/`;
  `vi.mock`/`vi.importActual` paths; `new URL(…, import.meta.url)`; JSON and
  asset imports;
- `templateUrl`, `styleUrl(s)` and Sass `@use`/`@forward`/`@import`, inline
  styles included;
- files read at run time with `node:fs`: a file that imports a Node builtin (or
  imports a helper that does) has its string literals tried as paths. A
  directory is read whole when the file lists directories (`readdirSync`,
  `appSourceFiles`, esbuild), when the literal is a template or glob prefix,
  or when no other literal of the file points inside it (otherwise it is a
  `join` base). A file read as text is an input, but its own imports are not;
- the run's configuration in every task: angular.json's test target (runner
  config, providers file, setup files, each with its closure), the tsconfigs,
  `package.json`, the lockfile, `patches/**`, every `src/**/*.d.ts`, and the
  folder's own `**/*.spec.ts` glob, so a new spec changes the hash before
  anyone regenerates.

A computed `import()` widens its folder to `src/**` (and `scripts/**` for the
scripts folder), as does an import, mock path or Sass rule that resolves to
nothing. `EXTERNAL_DYNAMIC_IMPORTS` exempts a file whose computed imports only
load installed packages, by count: today `src/testing/installed-trystero.ts`,
which every multiplayer transport spec reaches.

## Freshness

`generate.mjs --check` rebuilds the graph and compares the result to
`turbo.json` and `package.json`, and `test:folders` runs it first, so stale
inputs stop the run instead of replaying an old result. It takes about 8
seconds. Any change that moves a closure (a new import, a new file reached, a
file removed) needs `node scripts/test-folders/generate.mjs` and the two files
committed. Nothing else runs `--check` (not `lint`, not `test`), so `main` can
go stale between regenerations; `test:folders` then refuses to start.

## What a cache hit does not promise

- **The whole-program type check.** `ng test --include` still type-checks
  and compiles the WHOLE spec program. Measured on 2026-12-06: a type error
  planted in `features/wiki/wiki.content.ts` failed the two-spec
  `shared-class` folder, whose closure does not hold that file. A folder's
  inputs are what its specs load, so a type error in a file outside a
  closure can leave that folder's cached pass standing. It fails every folder
  whose closure does hold the file, and `pnpm run typecheck` and the full
  suite catch it wherever it is.
- **Runtime reads the literals do not name.** A path built only from values in
  another module (a production config's asset path joined at run time) is not
  seen. The heuristic errs wide (a directory literal reads the whole
  directory), and the full suite is the gate.

## Memory

`test:folders` runs one task at a time (`--concurrency=1`): each `ng test`
compiles the whole spec program, so two side by side would need twice the
build's peak.

Measured on 2026-12-07 over one cold run of all 23 folders, `pnpm run
test:folders` under GNU `time -v`, on the development box (4-CPU quota, 8 GiB
cgroup, default `VITEST_MAX_WORKERS`, which came to 1), on main at
`7988889b2` plus this change:

- **Maximum resident set size: 6,930,144 kB (6.61 GiB).** That is `time`'s
  `ru_maxrss` over the tree, the largest single process, which is an `ng test`.
- The whole tree, sampled every 2 seconds (the Rss of every process under the
  run, summed): 6.83 GiB at its peak, 6.78 GiB as PSS + SwapPss, in
  `features-dev-tools`. Turbo itself and the pnpm and node wrappers above it
  add little; the rest is that one `ng test`.
- 23 of 23 folders passed in 1h05m58s. The re-run hit all 23 in 3 seconds.
- One folder alone, `pnpm run test:folder:features-colosseum` (no turbo):
  6,689,952 kB (6.38 GiB) maximum, 6.39 GiB tree Rss, 3m11s.

So a folder costs what the whole suite's build costs: it is the same
`ng test` with fewer specs, under the same 6 GiB heap (`scripts/ng-test.mjs`).
On a runner where `pnpm run test` fits, one folder at a time fits; where it
does not, this does not either.

The gate's own step, `pnpm run test`, does not change at all: its command is
main's, byte for byte, and this folder's node spec is not chained into it
(`test:test-folders` is opt-in, like `test:folders`). The only things the gate
sees are `turbo` as a devDependency and the root no longer listed under
`pnpm-workspace.yaml`'s `packages` (pnpm includes it either way).

With `NODE_OPTIONS=--max-old-space-size=4096`, `pnpm run test` failed on main
and on this change alike before a test ran: the spec program's compile no
longer fits in a 4 GiB heap, and the build stopped with "The expression evaluated to a falsy value:
(compilation)", the worker-out-of-heap message the app's CLAUDE.md describes.
That is the gate's unit step under a 4 GiB heap, turbo or not.

## One leaf file

Measured on 2026-12-07 with the cache full: a comment appended to
`src/app/features/rhythm/lib/rhythm-nudge.ts` (imported only inside
`features/rhythm`) and `turbo run <every folder> --dry=json` missed 15
folders, exactly the 15 whose inputs hold that file: `features-rhythm` and the
14 that read all of `src` (below). The other 8 hit.

## Measured (2026-12-06)

`node scripts/test-folders/measure.mjs --commits 50 --from origin/main`, over
main's last 50 first-parent commits (`e88e35d4d` back to `9d68c34ad`, which
include #2419's turbo runner and its revert), each commit's plan built at that
commit:

- **23 folders.** Median closure 1,168 files (1,197 with the run's own config
  and setup files), from 5 (`core-components`) to 2,323 (`features-town`).
- **Hit rate 23.5%.** Per commit, 17.6 of 23 folders re-ran on average
  (median 19.5). 5 commits re-ran none (e2e or docs only), 23 re-ran all.
- The generated block changed in 7 of the 50 commits. Turbo hashes all of
  `turbo.json` into every task, so each of those re-ran every folder.
- Directory-level inputs (every file beside one in a closure), which change
  the block less often (3 commits), did worse: 17.4%.
- The static inputs the graph was meant to beat (the folder, `shared/`,
  `core/`, `src/testing/`, `libs/` and the config) scored **34.7%**.

Why the graph does not beat the static split here:

1. **Fourteen folders read all of `src`.** Their specs scan the source tree
   (`appSourceFiles`, an esbuild bundle of a lazy chunk, a whole-app search
   for importers), so any `src` edit re-runs them: `core-scenes`,
   `core-services`, `colosseum`, `dev-tools`, `dungeon`, `fishing`, `home`,
   `settings`, `story`, `town`, `scripts`, `shared-components`,
   `shared-config` and `shared-lib`. Every feature source file is in at least
   those 14 closures.
2. **The graph is dense.** `party-session.service`, the combat resolver, the
   registries and `balance.config` sit in 18 to 23 closures, and the setup
   files every `ng` folder carries reach the story campaigns and
   `balance.config`.
3. **Each folder pays a whole-program build.** `ng test --include` compiles
   every spec, about two minutes before the first test, so a cold
   `test:folders` took 76m50s against the whole suite's single build. A
   commit that re-runs 18 folders costs far more than one `pnpm run test`.

What would move it: putting the whole-tree scanners in a folder of their own
(`src/testing/` or the shell) would take most of reason 1 away, and the same
graph on the current tree then simulates to about 29% (estimated on today's
plan, not per commit). Reasons 2 and 3 are the app's shape and the builder's.

| folder | specs | closure (files) | reads all of `src` |
|---|---:|---:|---|
| `core-boot` | 6 | 489 | |
| `core-components` | 1 | 5 | |
| `core-scenes` | 33 | 749 | yes |
| `core-services` | 152 | 1,622 | yes |
| `features-colosseum` | 44 | 1,214 | yes |
| `features-dev-tools` | 45 | 1,697 | yes |
| `features-dungeon` | 476 | 2,130 | yes |
| `features-fishing` | 28 | 1,168 | yes |
| `features-home` | 242 | 1,865 | yes |
| `features-multiplayer` | 145 | 1,483 | |
| `features-restaurant` | 90 | 1,470 | |
| `features-rhythm` | 31 | 1,094 | |
| `features-settings` | 18 | 1,136 | yes |
| `features-story` | 73 | 1,434 | yes |
| `features-town` | 238 | 2,323 | yes |
| `features-wiki` | 23 | 1,146 | |
| `scripts` | 42 | 1,127 | yes |
| `shared-class` | 2 | 55 | |
| `shared-components` | 61 | 1,264 | yes |
| `shared-config` | 62 | 840 | yes |
| `shared-directives` | 2 | 274 | |
| `shared-lib` | 254 | 1,372 | yes |
| `shared-providers` | 3 | 297 | |
