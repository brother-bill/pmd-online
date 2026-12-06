# Per-folder unit test tasks

The unit suite, split into one turbo task per folder, so a change re-runs only
the folders whose inputs it touched. The whole-suite `pnpm run test` is
unchanged and stays the gate; this is the cheaper run beside it.

```bash
pnpm run test:folders                         # --check, then every folder task through turbo, one at a time
node scripts/turbo-run.mjs test:folder:features-home   # one folder, cached
pnpm run test:folder:features-home            # one folder, no cache (the command itself)
node scripts/test-folders/generate.mjs        # rewrite the tasks after the import graph moved
node scripts/test-folders/generate.mjs --check    # exit 1 when turbo.json or package.json is stale
node scripts/test-folders/generate.mjs --report   # each folder's closure, what it reads whole, why it is wide
node scripts/test-folders/measure.mjs --commits 50  # the numbers below
node --test scripts/test-folders/*.test.mjs   # the spec (`test:test-folders`, part of `pnpm run test`)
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

## Measured (2026-12-06)

MEASUREMENTS_PLACEHOLDER
