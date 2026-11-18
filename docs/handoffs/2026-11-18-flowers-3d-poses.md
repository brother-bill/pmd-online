# Flowers in 3D: per-species poses, visitor water at boot, stamped manifests

Follow-ups 1 to 3 from `2026-11-18-flowers-v2-in-play.md`. During the job
the operator re-exported all 17 bloom models with a new tree. Everything
below is measured from that export (phone tier, fetched with a fresh `?v=`,
daisy at 115404 bytes), not from the first handoff's numbers.

## What landed

| Item | File | What |
|---|---|---|
| 1 | `features/home/view-3d/camp/camp-3d-flower.ts` | The new tree. A root holds `stem` (`pad` on the lotus) and one or more head nodes, `head`, `head_2`, `head_3` and so on. Each holds `petals` and optionally a `center` in the `stem`/`pad` material. `poseFlowerHead` now poses EVERY node matching `FLOWER_HEAD_NODE` (`/^head(_\d+)?$/`), each about its own pivot. Tinting is still by material name, so a center is never tinted. The top doc comment describes this tree. |
| 1 | `features/home/config/flower-pose.config.ts` (new) | One pose row per species: `wiltDegrees`, `budScale`, `budLift`, and optional `budLiftByHead`. The defaults are the old values: 35 degrees, 15 for the cluster species, and a 0.4 bud. A row lists only what differs. `CAMP_3D.flowerPose` is gone. Bellflower joined the cluster list: its pivots are at the top of each bell, as the operator asked. |
| 1 | `features/home/lib/flower-pose-fit.ts` (new) | The rule, as pure numbers. At a wilt, no vertex of any head goes below y = 0 or outside the 1x1 cell (\|x\|, \|z\| <= 0.5 in file units, which the library halves to one cell). An upright bud sits on its stem's tip: its bottom is not above the tip and at least half of it stands above. A hanging bud stays within 0.1 of its stem (`FLOWER_HANG_REACH`). |
| 1 | `scripts/measure-flower-models.ts` (new), `pnpm run measure:flower-models` | Reads each phone GLB with its own parser (no three.js, no CDN in specs). Per head it stores the pivot, the x range, the (y, z) convex hull rounded outward, the stem tip within 0.08 of the pivot, and the gap to the nearest stem vertex. It prints each row's faults, a suggested pose, and the file's own faults. `-- --write` rewrites the table, `-- --dir <path>` reads local files. |
| 1 | `features/home/config/flower-model-bounds.generated.ts` (new) | The one table to refresh after a re-export: run `pnpm run measure:flower-models -- --write`, then apply the poses it prints. |
| 1 | `features/home/config/flower-pose.config.spec.ts` (new), `camp-3d-flower.spec.ts` | Every species' row holds the rule over the stored numbers. Each bounds row names the file the camp loads at phone tier, and a per-head lift names only heads the file has. The pose specs cover several heads, per-head lifts, a center moving with its head and staying untinted, and a `headdress` node left alone. |
| 2 | `features/home/services/garden.service.ts`, `app.component.ts` | The constructor's hand-off is now `GardenService.startVisitorWater()`, called in `AppComponent` right after `homeVisits.installHost()`. Specs: the garden spec starts it explicitly, and `app.component.spec.ts` asserts the boot calls it once. Production build: the boot closure is unchanged at 11,317 KB (one more chunk file, under the 11,776 KB cap). |
| 3 | `core/services/build-version/build-version.service.ts` (`withBuildStamp`), `sheet-loader.service.ts`, `model-prefetch.service.ts`, `build-stamped-translate-loader.ts` | Neither manifest carried a version: `SheetLoaderService.preloadManifests` asked for a bare `objects/manifest.json` (and `icon`, `bg`, `beam`), and so did `ModelPrefetchService.manifest` for `models/manifest.json`. The CDN serves both with `max-age=3600, stale-while-revalidate=86400`. Both now ask under `version.json`'s version, the stamp the language packs already used (`?v=<version>`). The pack URL goes through the same helper, and a dev build's URL stays bare. |

## The poses chosen (file units; 0.1 is 0.05 world units)

| Species | Wilt | Bud lift | Why |
|---|---|---|---|
| daisy | 15 | head 0.18, head_2 0.13, head_3 0.21 | Forward-facing heads: the stalk meets the head at the middle of the disc, above the pivot at the base of the petals. Without a lift the bud sits below the stalk's end and the stalk pokes out above it. |
| pansy | 15 | head 0.3, head_2 0.24, head_3 0.12, head_4 0.35 | Same, with low pivots (about 0.19) under tall faces. |
| cosmos | 15 | head 0.13, head_2 0.05, head_3 0.06 | Same. |
| gracidea | 15 | head 0.27 (head_2 0) | Same, one head. |
| poppy | 31 | 0.21 | At 35 the head reaches z 0.526, past the cell's front edge. |
| lily | 34 | 0.31 | At 35 the petals reach z 0.506. The petals hang below the receptacle, which is still in the stem mesh (see below). |
| sunflower | 28 | 0 | At 35 the disc reaches z 0.585. |
| hyacinth | 35 | 0.3 | The stem runs up the spike, to 0.844. |
| hibiscus, orchid, lotus | 35 | 0.07, 0.07, 0.05 | The stem tip stands a little into the head. |
| rose | 35 | -0.01 | The pivot sits 0.014 over the stem's tip. |
| tulip, windflower, lavender, mum, bellflower | defaults | 0 | Already fit. |

I checked these by eye too. A small software rasterizer rendered every
listed species at bloom, bud and wilt, front and side. The lifted buds sit
on the ends of their stalks, and the eased wilts stay inside the cell
lines. That renderer was a throwaway in `/tmp` and is not committed.

## Files that still need fixing (for the operator's next re-export)

"Pivot below the base" is the head-local lowest point of its petals and
center above the pivot. "Stem inside the head" counts stem vertices within
60% of the head's reach of the pivot, from a quarter of the head's height
up to its top. Some of that is the stalk meeting a forward-facing disc,
which is natural. The rows marked "fix" are the clear defects.

- **Lily (fix):** 144 of the stem's 439 vertices stand inside the head, up
  to y = 1.019 with the pivot at 0.609. Near the axis the stalk stops at
  about 0.68, and a separate piece sits at y = 0.80 to 1.02 (the
  receptacle). At bloom the petals hide it. At a bud or a wilt it stays
  put, with a gap under it. It belongs in the head's `center`. The 0.31
  bud lift exists to cover it.
- **Hyacinth (fix, or confirm):** 169 of 444 stem vertices stand inside
  the spike, up to 0.844 (pivot 0.434, 0.022 below the lowest floret). The
  spike's axis is the stem, so a bud leaves it bare unless it is lifted
  0.3.
- **Cosmos `head` (fix):** the pivot is 0.119 below the base of its petals,
  and 79 stem vertices stand inside it, up to 0.748.
- **Pansy `head_4` and `head` (fix):** the pivots are 0.078 and 0.044 below
  the base of their petals. `head_4` has 80 stem vertices inside, up to
  0.644.
- **Daisy `head` (fix):** the pivot is 0.064 below the base of its petals.
- **Bellflower:** `head` hangs 0.09 from its nearest stem vertex, the
  widest gap of the three, but it reads as attached in a render. `head_2`'s
  pivot is 0.03 above the top of its bell. Both are small.
- **Smaller stem pieces inside a head:** poppy (23, up to 0.914; the stalk
  meets the back of the head, 0.21 from the pivot), hibiscus (16), orchid
  (11), lotus (11), gracidea `head` (36, up to 0.709). These are most
  likely the stalk entering the head; nothing is visible at bloom.
- **Clean:** tulip, rose, sunflower, mum, windflower and lavender have
  nothing flagged. Every node and material name is as the operator
  described. Every center uses `stem` (`pad` on the lotus), and every
  petals mesh uses `petals`.

## Behavior (decided)

- **The rule is measured on the phone tier only.** That is the tier the
  brief named, and the one a phone always loads. The desktop and high
  tiers derive from the same masters, so their pivots match.
- **A bud's lift can be per head** (`budLiftByHead`). One species lift
  could not satisfy every head of a pansy or a daisy, whose stalks end at
  different heights.
- **A wilt stays per species, not per head.** No species needed a per-head
  angle.
- **The bud rule's "stem tip"** is the highest stem vertex within 0.08 of
  the pivot across the ground. A leaf passing that close counts as stem.
  I checked the lifted species by eye, and none of them was a leaf.
- **The stamp is read when the fetch starts, without waiting for
  `version.json`.** The language-pack loader holds bootstrap for it (up to
  `buildStampCapMs`), so by the Preloader and by any 3D view it has
  answered. If it has not, the URL stays bare, as before.
- **The sheet loader's other manifests (`icon`, `bg`, `beam`) take the
  stamp too.** It is one call for all four. Other per-file manifests
  (sprites, portraits, particles) were not changed: they were outside this
  item.

## Checks

- `pnpm run lint`: exit 0, run on a cold eslint cache (a fresh worktree),
  so no stale verdicts. The American spelling check passes, including this
  file.
- `pnpm run typecheck`: all five projects, exit 0. The script is in the
  scripts project.
- `pnpm run test`: 1466 files and 26649 tests passed (17 skipped), exit 0.
- `pnpm run build`: exit 0, and the boot JS cap passes (numbers above).
- e2e was not run (owner rule). No i18n keys were added.
