# Retire the one-off asset scripts and the moved asset-pipeline helper

Replaces ticket #4761, narrowed to what was safe to remove on 2026-11-25. The
asset pipeline now lives in the separate pmd-asset-tools repository.

## What changed

- Deleted `scripts/splitSprites/` (the legacy character splitter). Nothing
  imported or ran it. The two docs that cited it, `docs/sprite-asset-authoring.md`
  (a table row) and `docs/pokemon-accessories.md` (now says it was retired),
  no longer link to it. So does `scripts/README.md`.
- Deleted `scripts/audit-sprite-coverage.ts`. `audit:sprites` is now
  `sync-sprite-coverage.ts --dry-run`: the same HEAD sweep with the same
  retries, printing the present count and the missing set, and writing
  nothing. `sync-sprite-coverage.ts` became a module (`parseArgs`,
  `findMissing`, `renderCoverageFile`, `run`) behind an is-main guard.
  `scripts/sync-sprite-coverage.spec.ts` covers the flag, the rewrite, unknown
  arguments, and a check that the committed `sprite-coverage.ts` is
  byte-identical to what the generator writes for its own set.
- Deleted `scripts/audit-rank-badges.ts` and `audit:rank-badges`. Every tier
  has had art since 2026-11-18, and `audit:items` HEAD-checks the images.
  `rank.config.ts`, `docs/design/04-team-rank.md`, `audit-story-backdrops.ts`'s
  header and `scripts/README.md` no longer name it.
- Deleted `docs/reference/asset-pipeline/` (`repo_relative.py`, its test and
  README), which moved to pmd-asset-tools as `pipeline/bin/repo_relative.py`.
  Nothing in the app imported it, and no package script ran its test.
  `docs/README.md`'s `reference/` row now names pmd-asset-tools instead.
  The TypeScript twin, `scripts/assets/repo-relative.ts`, stays because the
  game's own attribution generator uses it.
- `asset-base.spec.ts`'s fake script name now names `sync-sprite-coverage`.
- Out of scope, but it blocked the acceptance run: `test:dir scripts` was
  already red on `main`. `package-dir.spec.ts` flagged four capture scripts
  (`capture-camp-3d-look`, `capture-friend-plot-menu`,
  `capture-furniture-material-audit`, `capture-model-scale-room`) that
  required `libs/pmd-capture/dist` by path. They now require
  `@singularity/pmd-capture/automation` like every other capture script.

Kept, as the ticket says: `scripts/square_v5_atlas.py` and its test,
`pack:square-v5-atlas`, the zone-paintings and explorers-backgrounds code under
`docs/reference/`, and `docs/reference/restaurant-art/`.

## Behavior (decided)

- `--dry-run` is the only flag, and any other argument is refused, so a typo
  cannot fall through to a rewrite.
- A dry run prints the same two lines a sync prints (count, then the list),
  then says the file was left alone.

## Verification

From `apps/pmd-online/`: `pnpm run lint`, `pnpm run typecheck`,
`pnpm run test:dir scripts` (112 passed), `pnpm run test:dir
src/app/shared/config` (1960 passed, 2 skipped), `pnpm run lint:spelling`,
`pnpm run test`. The ticket's grep for the four removed paths finds only
`docs/handoffs/2026-11-24-asset-base-url.md` and
`docs/archive/handoffs/2026-10-13-release-blockers.md`.

The superproject's `guidelines/platform/open-source/pmd-online-tree-audit.md`
still lists `docs/reference/asset-pipeline/README.md` in its point-in-time
table. It sits outside this repository and was left alone.
