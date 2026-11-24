# Furniture model bounds and pivots (part of #4859, decorating)

## What landed

- `scripts/lib/glb-bounds.ts`: the GLB JSON reader and the bounds walk
  (node tree, TRS or matrix, each POSITION accessor's own min / max), moved
  out of `measure-house-models.ts`, plus `unionBoxes`, `ceil3` / `floor3`,
  `fileBytes` (CDN with a fresh `?v=`, or `--dir`) and `reportTable`.
  `scripts/tsconfig.json` includes `lib/*.ts`.
- `scripts/measure-house-models.ts` reads through it. Its per-tier lines are
  the same as before the move (diffed), and its table is byte for byte the
  same: `pnpm run measure:house-models` prints `no change`.
- `scripts/measure-furniture-models.ts`, `pnpm run measure:furniture-models`
  (`--write`, `--dir <dir>`). A furniture model is every `fitted` row
  (`roomShipped`, 121 rows) plus `yardModelId` of every furniture row
  `hasYardModel` passes. All three tiers of each are read, eight files at a
  time.
- `src/app/features/home/config/furniture-model-bounds.generated.ts`:
  `FURNITURE_MODEL_BOUNDS` (min and max xyz in FILE units, the union of the
  tiers, mins rounded down and maxes up to a thousandth) and
  `FURNITURE_MODEL_BOUNDS_MEASURED`, under an auto-generated header. Measured
  against the live CDN on 2026-11-24: 247 of 247 shipped models, 0 slots
  unshipped. Nothing imports it yet. The fit audit is its reader.
- `scripts/measure-furniture-models.spec.ts` (13 tests, node runner): builds
  a GLB in memory and checks the reader, the node transforms, the tier
  union, outward rounding, the model selection, the report note, the render
  and the no-change rule. No CDN.

## Merged with ASSET_BASE_URL (#1805)

`main` made every asset script read its tree through
`scripts/assets/asset-base.ts`, which conflicted with this branch's move of
the reader. The merge keeps the shared reader. `fileBytes(dir, base, path,
bust)` in `lib/glb-bounds.ts` takes the base as main's house script did, and
the file holds no host. Both measure scripts call
`assetBase({ script })` once, unless `--dir` is given, and say so in their
headers (`Env: ASSET_BASE_URL`). After the merge, both still print
`no change` against the default tree: 247 of 247 furniture models and every
house model.

## Behavior (decided)

- **A re-run that measures the same numbers leaves the file alone**, date
  included (`reportTable`). Without that, `--write` would restamp the date
  every run and "reports no change" would mean nothing. Both scripts now
  print `no change`, `would change` or `wrote`.
- **A model that fails to download is left out and the run exits 1.** The
  table is still written with the rest, and the failures are listed.
- **The report notes only what is unexpected.** Every `models:tiers` output
  is a unit cube centered on its pivot, so a base below the pivot is
  normal. A line is flagged only when the box's center is more than 0.01
  off the origin, or a side is longer than 1.01.

## Findings

- 246 of 247 are a unit cube centered on the pivot. The one that is not is
  `extra_crates`: 2.118 × 1.735 × 1.231, center at (0.039, 0.433, 0.001).
  Its row (`shipped('extra_crates', 0.24, 0.433)`) makes up for that with a
  0.24 scale. It is the one to check in the fit audit.

## Verification

- `pnpm run test:dir scripts/measure-furniture-models.spec.ts`: 13 of 13 pass.
- `pnpm run measure:house-models`: `no change`.
- `pnpm run measure:furniture-models`: `no change` after the `--write`.
- `pnpm run lint`: pass (the warnings it prints are in files this change
  does not touch).
- `pnpm run test:dir scripts`: 100 of 101 pass. The failure is
  `package-dir.spec.ts`, on `capture-camp-3d-look.cjs` (#1810) and
  `capture-furniture-material-audit.cjs` (#1804). Both are already on `main`
  and not part of this change.
- **`pnpm run typecheck`: FAILS, not because of this change.** The `app`,
  `editor` and `scripts` projects pass (this code lives in `scripts`). `spec`
  and `e2e` stop on `libs/contracts/src/http/registry.ts(4318,49)`
  TS2590 "Expression produces a union type that is too complex to
  represent". That is superproject code, and neither project includes
  `scripts/`. zod 4.6.7 and TypeScript 5.9.3 match the lockfile. The
  superproject checkout (`b938da507`) does not match the commit it records
  for this app.
- **`pnpm run test`: FAILS on the same TS2590**, in the Angular compile step
  before any spec runs, so the unit suite did not run here.
- Setting up the worktree first needed `pnpm --filter @singularity/http-contract
  run build`, `pnpm run generate:contracts` and the `pmd-capture` turbo build
  (all run from the superproject root).

## A stash mix-up while verifying (please read)

To check typecheck on a clean tree I ran `git stash -u` and then
`git stash pop`. The stash stack is shared by every worktree of this repo.
Between my push and my pop, another job's stash went on top, and the pop
took **job-6850's** changes (i18n packs, `home-editor.store`,
`layout-reconcile`, `placement.ts`). My own entry had been popped by someone
else in the meantime. Nothing was lost:

- job-6850's stash commit is pinned as local branch
  `rescue/job-6850-stash-96b54b9c` (`git stash apply 96b54b9c` restores it).
  It was taken back out of this worktree and is not in this branch.
- Mine was recovered from its commit (`8326e92d`, also pinned as
  `rescue/job-6848-stash-8326e92d`) and committed.
- job-6850's worktree may now hold this job's files instead of its own.
