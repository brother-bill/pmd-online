# Handoff: every asset script reads one ASSET_BASE_URL

## What landed

- **`scripts/assets/asset-base.ts`**, the one helper. `assetBase()` reads
  `ASSET_BASE_URL`, trims trailing slashes and falls back to today's
  default, `https://assets.tahatime.com`. On stderr, before the script's
  own output, it prints one line naming the tree and where the choice came
  from:
  `[audit-item-assets] asset tree: http://localhost:8788 (from ASSET_BASE_URL)`.
  It also exports `resolveAssetBase` (no print), `describeAssetBase` and
  `DEFAULT_ASSET_BASE`. Spec: `scripts/assets/asset-base.spec.ts` (5 tests,
  run by `test:dir scripts` and `test:asset-attribution`).
- **Switched to it, 26 scripts:**
  - Already read the variable through a private copy (18):
    `audit-furniture-projection`, `audit-item-assets`, `audit-move-vfx`,
    `audit-placeholder-art`, `audit-rank-badges`, `audit-sleep-animations`,
    `audit-sprite-atlases`, `audit-sprite-coverage`,
    `audit-story-backdrops`, `emit-sprite-frames`,
    `emit-sprite-pose-bodies`, `gate-thumbs`, `generate-portrait-forms`,
    `measure-sprite-load`, `survey-home-surfaces`, `sync-sprite-coverage`,
    `validate-boot-assets` and `validate-dungeon-registry`.
  - Hard-coded the CDN (8): `emit-sheet-manifest`, `render-zone-collision`,
    `repaint-zone-collision`, `measure-flower-models`,
    `measure-house-models` and `derive-model-tiers`, plus
    `generate-asset-attribution` and `verify-spritecollab-bytes`. The last
    two describe our own CDN, and their headers now say so.
- **`measure-sprite-load` can reach a plain-http tree.** It measured bytes
  with `node:https`'s `get`, which cannot fetch `http://localhost:8788`, so
  it now picks `node:http` for an `http:` URL.
- **`scripts/README.md`** has a new section, "Pointing scripts at a local
  asset folder", and the Validators intro mentions the variable.

## Behavior (decided)

- The brief's "every listed script" came with no list, so the list is
  every TypeScript script under `scripts/` that fetches the asset tree at
  run time (the 26 above). The browser captures (`capture-home-3d-perspective.cjs`,
  `capture-house-v2.cjs`) and `title-film/lib.mjs` are out of scope. They
  are not generators or audits, and they reach the CDN through the game in
  a browser (route patterns on the CDN's own URL), so the README points at
  the game's `?assets=` override for them instead.
- The tree line goes to **stderr**, so stdout stays the script's own
  output for anything that pipes it.
- A script whose `--dir` or `--paintings` flag skips the tree
  (`measure-flower-models`, `measure-house-models` and the two
  zone-collision scripts) asks for the base only on a run that reads the
  tree, so a local-files run prints no tree line. `gate-thumbs`,
  `survey-home-surfaces` and `audit-furniture-projection` keep their
  module-level read and print the line even with `--from`. The README says
  only that those flags read local files.
- `derive-model-tiers` builds its URL lazily, because
  `derive-model-tiers.spec.ts` imports the file and a module-level read
  would print inside the spec. It also builds the URL outside its
  try/catch, so a malformed `ASSET_BASE_URL` fails the run rather than
  reading as "no live manifest".
- `render-zone-collision` is imported by `repaint-zone-collision`, so it
  also reads the base inside `run()` and never at module level.
- An empty or whitespace `ASSET_BASE_URL` means unset. Anything but an
  http or https URL is refused with an error naming the variable (for
  example `localhost:8788` with no scheme).
- `survey-home-surfaces` writes "the live CDN" into its survey only when
  the tree is the default and "the asset tree" otherwise, so a re-run
  against the CDN keeps the committed survey text unchanged.
- Messages inside the audits still say "on the CDN". The tree line above
  them names the tree actually read, so I left their wording alone.

## The demo: two audits against a served folder of synthetic files

`pmd-assets` is not in this checkout or on npm, so I served the folder
with the workspace's `http-server` on port 8788 with CORS on, the shape of
server the README describes (`-s -c-1 --cors`). The folder held
three 1×1 item PNGs (`item/Gummi_Gold_2.None.png`, `item/Gummi_Gold.None.png`,
`item/Money_Yellow.None.png`), an empty `objects/manifest.json`, and
`sprites/<id>/manifest.json` (`{"synthetic":true}`) for every dex number
1–1025 except 132, 201 and 999.

`ASSET_BASE_URL=http://localhost:8788/ pnpm run audit:items`
(trailing slash on purpose; Node's experimental-feature warnings trimmed):

```
$ pnpm run check:libraries:scripts && node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/audit-item-assets.ts
$ node ../../scripts/check-library-freshness.mjs --consumer apps/pmd-online --tsconfig scripts/tsconfig.json
Shared-library freshness checks passed.
[audit-item-assets] asset tree: http://localhost:8788 (from ASSET_BASE_URL)
✗ icon/manifest.json lists 0 sheet(s), expected at least 100
[ELIFECYCLE] Command failed with exit code 1.
```

It HEAD-checked every item texture against the folder (about 95 s,
because each miss is retried) and then stopped at its sheet-floor check,
which exits before the missing-item list prints. That is the audit's
existing order, not a change here.

`ASSET_BASE_URL=http://localhost:8788 pnpm run audit:sprites` shows hits
and misses together:

```
$ node --experimental-strip-types scripts/audit-sprite-coverage.ts
[audit-sprite-coverage] asset tree: http://localhost:8788 (from ASSET_BASE_URL)
1022/1025 sprites present; missing 3:
132, 201, 999
```

`ASSET_BASE_URL=localhost:8788 pnpm run audit:sprites` is refused before
any request:
`Error: ASSET_BASE_URL must be an http or https URL, not localhost: ("localhost:8788")`.

## Verified

From `apps/pmd-online`, in this worktree (`generate:contracts` and the
contracts / pmd-capture builds were run first, because it was fresh):
`pnpm run lint`, `pnpm run typecheck`, `pnpm run test:dir scripts` (74
tests, the 5 new ones included) and `pnpm run lint:spelling` after this
note was written all pass.

`pnpm run test`: 1642 of 1643 files and 29,217 of 29,218 tests passed. The
one failure was a 5 s timeout (5.5 s) in
`src/app/features/town/scenes/zone/zone-ambience-budget.spec.ts`
("rub-a-dub-river mounts every authored region with nothing dropped"). The
run was on one worker, capped by memory (8 GiB cgroup), and took 710 s. That spec
imports nothing under `scripts/`, and this change touches nothing outside
`scripts/` and `docs/`. Re-run alone (`pnpm run test:dir
src/app/features/town/scenes/zone/zone-ambience-budget.spec.ts`), all 66
of its tests pass.

## Not done

- The `capture-*` scripts and the title film still name the CDN directly
  (see above).
- Nothing was run against the live CDN, so the default path's output was
  not re-measured. It reads the same URL as before.

## Merge with main (#1801, #1802)

`origin/main` was merged into this branch (a merge, no rebase). The one
conflict was `scripts/validate-dungeon-registry.ts`'s imports: main now
imports `DEFAULT_BOARD_DUNGEONS` from `@singularity/pmd-contracts` rather
than a relative path into the superproject, and this branch added the
`assetBase` import. Both were kept. No script that main changed carries a
new hard-coded CDN constant or a private `ASSET_BASE_URL` copy.

After the merge, from `apps/pmd-online`: `pnpm run lint` (0 errors; its
142 warnings are all in files this branch does not touch),
`pnpm run typecheck`, `pnpm run test:dir scripts` (81 tests),
`pnpm run lint:spelling` and `pnpm run test` (1643 of 1643 files,
29,218 tests, 17 skipped) all pass. The zone-ambience timeout from the
first run did not recur. `SKIP_CDN=1 ASSET_BASE_URL=http://localhost:8788`
on the merged `validate-dungeon-registry.ts` prints the tree line and
passes.
