# pmd-online stops importing superproject config (epic 74)

pmd-online no longer imports anything from singularity's `config/` or
`scripts/`, and it no longer extends the root tsconfig. It reads no root
dotfiles either. Each of those now has a copy inside this repository, and a
singularity check fails when a copy drifts from the original.

Two commits, one per repository, which land together:

- **pmd-online** (this one): the copies, the inlined tsconfig, the new
  import paths and this note.
- **singularity**: the guard change, its test, the drift check
  (`scripts/config-copies/`), two root scripts and a section in
  `config/README.md`.

## What moved

| was | now |
|---|---|
| `vitest.config.ts`, `vitest.dir.config.ts`: `../../config/test-workers.mjs` | `./config/test-workers.mjs` (+ `.d.mts`) |
| `e2e/{playwright,network,camp-3d-bench,party-connectivity}.config.ts`: `../../../config/fleet-e2e-guard.mjs` | `../config/fleet-e2e-guard.mjs` (+ `.d.mts`) |
| `vitest.dir.config.ts` read the root `tsconfig.base.json` paths | reads this app's `tsconfig.json` paths, resolved against its `baseUrl` |
| `tsconfig.json` extended `../../tsconfig.angular.json` | compiler and Angular options inlined; `baseUrl` stays `../../` and the paths are unchanged |
| `test:coverage` ran `../../scripts/test-coverage-or-skip.sh` | `scripts/test-coverage-or-skip.sh` |
| Angular, nvm and npm found the root `.browserslistrc`, `.nvmrc`, `.npmrc` | the copies here, found first |

Every copy is byte for byte the same as singularity's, at the same path.

## Behavior (decided)

- **The guard allows a run when no superproject is above it.** It used to
  refuse a fleet job's run when `config/fleet-e2e-run.mjs` was not above the
  working directory. It now looks for the superproject first, and allows the
  run when there is none: in a standalone pmd-online checkout there is no
  supervisor and no machine lock to enforce the rule with. Inside singularity
  nothing changed. A bare run, a fourth spec, `--ui` and an old runner are all
  still refused. The singularity tests cover both cases: the new "allows a run
  with no superproject above it" case, and the existing per-config refusals
  for all four pmd-online configs, which now import the copy. The change was
  made in the original, so the copy is still identical.
- **The vitest.dir aliases come from `tsconfig.json`, not `tsconfig.spec.json`.**
  `tsconfig.json` holds the paths and the `baseUrl`, and the spec project
  inherits them unchanged. Root paths that this app's tsconfig never had
  (`pmd-capture`, `ngx-sky`, `ngx-ui/testing`, the `contracts/transaction-*`
  family) are no longer aliased. No spec, and no source of the libraries it
  aliases, imports any of them.
- **The inlined tsconfig is the same config.** `tsc --showConfig` for the app,
  spec, editor, e2e and scripts projects matches the old one, apart from key
  order. One exception: the spec project's inherited `exclude`
  (`../../node_modules`, `../../tmp`) became tsc's default. Its file list is
  identical.
- **The drift check follows the gitleaks pattern.** It is read-only, and exits
  1 on drift only with `--strict`. The difference is its root test, which also
  asserts that every checked-out submodule's copies match. That test is what
  fails on drift.

## Not done

- **`CLAUDE.md` still names the superproject paths** (`config/test-workers.mjs`
  in the unit-suite worker bullet, `config/fleet-e2e-guard.mjs` in the fleet e2e
  bullet). It is the owner's file, so it was left alone. The text would now
  read "this app's copy of".
- **The check is not in CI yet.** `pnpm run test:config-copies` exists at the
  root, but no workflow runs it. Wiring it in means editing `verify.yml` in
  `.github/workflows/` and in `deploy/github/`.
- **The fleet e2e run was NOT RUN.** This runner predates the named-spec
  allowance (`FLEET_E2E_STATE_DIR` is unset). `cd e2e && npx playwright test
  tests/chat-own-name.spec.ts` was refused at config load with that message.
  The stack trace shows the copy at `config/fleet-e2e-guard.mjs` loading and
  finding singularity above it, so the copy enforces the same rules as the
  original. `node ../../scripts/fleet-e2e-bundle.mjs pmd-online` (the e2e
  build) passed.

## Verified

From `apps/pmd-online`:

- `pnpm run lint`: pass.
- `pnpm run typecheck`: pass, all five projects. A fresh worktree first
  needed `pnpm run generate:contracts` and the pmd-capture build.
- `pnpm run test:dir src/testing`: 15 files, 197 tests. It printed
  `[vitest.config] 3 worker(s): …`.
- `vitest.config.ts` loaded on its own and printed its `[vitest.config]` line.
- `pnpm run test:e2e-config`: 21 tests, pass.

From the root:

- `pnpm run test:config-copies`: 6 tests, pass. A byte planted in a copy fails
  it, and `check:config-copies` then exits 1.
- `pnpm run test:fleet-e2e-guard`: 70 tests, pass.
- `pnpm run test:test-workers`: 43 tests, pass.
