# Lint memory: one ESLint process per TypeScript program

The bump gate died in `lint (@singularity/pmd-online)` on 2026-11-23 with
"JavaScript heap out of memory": a cold `eslint .` peaked at 6.6 GB against
a 6 GiB heap.

## What held the memory

1. **Three TypeScript programs in one process.** typescript-eslint's project
   service builds one program per tsconfig a linted file belongs to and keeps
   it to the end. `eslint .` reached `tsconfig.editor.json` (4,056 files),
   `tsconfig.spec.json` (5,901, nearly a superset of the editor one) and
   `e2e/tsconfig.json` (2,260, through `@pmd-app/*`). Measured alone, cold:
   spec 4.93 GiB, editor 3.93 GiB, e2e 1.49 GiB.
2. **Every linted file's token nodes, kept for the whole run.**
   typescript-estree's `convertTokens` calls `node.getChildren()` on every
   node. TypeScript memoizes the result per SourceFile, and the program
   holds every SourceFile. In the spec program that came to ~0.8 GB of a
   3.9 GB live heap. A full `tsc` check of the same project builds twice the
   types (1.47M against 668K) in less memory.
3. **V8's heap growth.** With the live heap at ~3.1 GiB, V8 let the old
   generation reach ~4.5 GiB before each full GC.

## What changed

- `scripts/lint-eslint.mjs` is `pnpm run lint`'s ESLint step. It runs three
  sequential processes: `e2e`, `spec` (`src/**/*.spec.ts`,
  `src/**/*.test.ts`, root `*.ts`) and `app` (`eslint .` minus those two).
  tsserver still picks each file's project, so the parts only decide which
  files share a process. They share the content cache and
  `eslint-suppressions.json`. Arguments pass through to every part
  (`--no-cache`, `--fix`, `--prune-suppressions`), `{part}` in an argument is
  replaced with the part's name, and the exit status is the worst part's.
  `scripts/lint-eslint.test.mjs` holds the patterns to the tsconfigs.
- `eslint-rules/release-node-children-parser.mjs` wraps
  `@typescript-eslint/parser` for `**/*.ts`. It drops a file's node-children
  cache after its parse, and again at the next parse, through
  `ts.transferSourceFileChildren(file, {})`. It throws at config load if
  TypeScript stops exporting that internal.
- Each part runs with `--heap-growing-percent=10 --max-semi-space-size=32`
  (V8 flags, on the command line because NODE_OPTIONS refuses them). The heap
  allowance stays at 6 GiB as headroom.

## Measured (Python `getrusage` max RSS; `/usr/bin/time` is not installed on this box)

| run | peak RSS | wall |
|---|---|---|
| before: `eslint .`, cold | 6,314 MiB (6.62 GB) | 206s |
| three parts only, cold | 4,938 MiB | 164s |
| three parts + children release + V8 flags, cold | 3,859 MiB (4.05 GB) | 155s |
| `pnpm run lint`, warm | 299 MiB | 8.4s |

The spec part is the peak, at ~3.1 GiB live at exit. Spec part alone, with
the children release: no flags 4.73 GiB, growth 20% 4.01 GiB, growth 10%
3.75 GiB (107s), growth 10% with semi-space 32 3.81 GiB (94s).

## Same findings

- Whole tree, cold: the split run's JSON reports, compared with the old
  `eslint .`'s, list the same 3,592 files, each once, with identical
  `messages` and `suppressedMessages`. The one extra file is the new parser
  module.
- Seeded violations in an app file (with an inline template and styles), a
  spec, an e2e file, an SCSS file and an HTML template: the old config in one
  process and the new driver both gave the same 25 messages from 15 rules.
  These include `no-floating-promises`, `await-thenable`,
  `no-misused-promises`, `pmd/feature-order`, `pmd/no-global-phaser`,
  `pmd/no-raw-interactive`, `pmd/no-component-interaction-styles`,
  `ngx-ui/no-fixed-type` and the Angular template and a11y rules.
- No new ignores and no rule changes.

## Behavior (decided)

- I kept the split per program rather than moving all of `src/` onto one
  program. Every file is still typed by the program it was typed by before,
  so the findings cannot drift.
- I did not split the spec part further. Halving its files lowered the live
  heap only from 3.9 to 3.2 / 2.8 GiB, because most checker caches are shared
  types.
- A bare `pnpm exec eslint .` (the cache-free run AGENTS.md and CLAUDE.md
  describe) still works, but it builds all three programs in one process.
  The cache-free run that fits the budget is
  `node scripts/lint-eslint.mjs --no-cache`. I did not edit AGENTS.md or
  CLAUDE.md, as the brief asked; their lint bullets should name it.

## Not done here

- AGENTS.md/CLAUDE.md wording, out of scope for this job (see above).
- `pnpm run typecheck` and `pnpm run test` were not run: no `src/` or
  TypeScript file changed.
