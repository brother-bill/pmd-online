# 3D camps: the 3D-first shrub layout on the five other camps (#4818)

The previous ticket ([shrub-layout](shrub-layout.md)) laid the Forest's and
the Garden's bushes and shrubs out as natural clumps for the 3D view. This
one takes the same layout to the Cliff, the Cave Stop, the Canyon, the
Spring and the Snow, one commit a camp, each camp's own `clumps` row in
`camp-biome.config.ts`. The Forest and the Garden are unchanged: their cover
hashes and every count hold. **Not for auto-land:** the owner looks first.

## Each camp's row

| Camp | Clumps (at most), plants each | Seeds at | Kept off | Ferns and rocks thinned |
|---|---|---|---|---|
| Cliff | 7, 2 to 3, plants at 0.8 size and 0.6 height | the pines, the rocks, the ridge's bank, a little rim | the drop (the lens's side, 6 units) | only in the lane (it has none there) |
| Cave Stop | 30, 2 to 6 | the ring's inner edge (most), its boulders, a little rim; within 6 units of the camp | the walls and rim on the camera's side (10 units, the ring itself included) | lane 30% ferns, 40% rocks; elsewhere 70% and 80% |
| Canyon | 14, 2 to 4 | the red rocks, the river's banks (`shore`), a little bank; never the wood's trees | the river and its bed, the lens's side (6 units) | only in the lane |
| Spring | 38, 2 to 6 | the pool's edge (`shore`) and the ledge behind it, the banks' edges, a few trees, rocks and rim | the water, the lens's side (5 units) | lane 35% ferns, 60% rocks; elsewhere 80% ferns |
| Snow | 14, 2 to 4 | the drifts (the camp's bank), the slopes just off it, the snow-capped rocks; never the far wood | the field (nothing grows on walked ground), the lens's side (8 units) | rocks: lane 60%, elsewhere 90% |

## What changed in the layout

`camp-3d-foliage.ts` is untouched. `camp-3d-clumps.ts` (the crowns' lazy
chunk, not the camp chunk) gained what three of the camps needed, each part
optional and inert for a row without it, so the Forest's and the Garden's
draws are the same draws:

- **`anchors.shore`, the water's edge.** A shore seed looks up to 24 times
  for a wet point round the camp (a river is a thin strip: random points
  seldom land in it), then walks out of it in up to 8 random directions to
  the first dry ground. It stands 0.3 to 1.7 units past that, and takes the
  first such point that fits. "Wet" is a pool, the pond or a river's bed
  (`pondField < 1` or `riverCutAt > 0`). The Canyon and the Spring use it.
- **Never in a river.** Every clump plant's whole footprint keeps off a
  river's bed (`riverCutAt === 0`), past the camp too, where the river runs
  on with no pool tile over it. Pools and the pond were already kept off
  (`groundOk`).
- **`size` and `height`**, the row's factors on every plant's scale and on
  its height over its width: the Cliff's small, squat plants (0.8 and 0.6).
  They multiply after the draws, so they move nothing else.
- `ClumpLayout.world` now also reads `pondField` and `riverCutAt`, which
  `CampFoliage` already passes (the full `CampWorld`).

The same rules hold as before: a plant only on wild ground (off the camp,
or on its bank), off the dirt, the water and every keep-out, out of the
lens's lane, nothing on the ground the walker reaches (the biome spec's
footprint check), and the clumps ordered nearest the camp first.

## Counts per preset, before and after

A new player's yard, the camp's own keep-outs, from `CampFoliage.counts()`.
Draws are the foliage group's visible meshes. Every preset of every camp
draws no more than before, in every column.

**Cliff**

| Preset | Draws | Bushes | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 7 → 7 | 0 → 0 | 0 → 0 | 0 → 0 | 6 → 6 | 0 → 0 |
| low | 17 → 16 | 7 → 2 | 0 → 0 | 3 → 3 | 29 → 29 | 0 → 0 |
| medium | 20 → 19 | 10 → 2 | 18 → 4 | 6 → 6 | 29 → 29 | 34 → 12 |
| high | 20 → 19 | 13 → 3 | 24 → 7 | 8 → 8 | 29 → 29 | 45 → 18 |
| ultra | 20 → 20 | 17 → 6 | 30 → 10 | 10 → 10 | 29 → 29 | 57 → 26 |

**Cave Stop**

| Preset | Draws | Bushes | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 10 → 10 | 16 → 6 | 0 → 0 | 45 → 29 | 102 → 80 | 0 → 0 |
| low | 14 → 14 | 68 → 28 | 0 → 0 | 182 → 118 | 413 → 328 | 0 → 0 |
| medium | 17 → 17 | 81 → 33 | 40 → 17 | 312 → 203 | 413 → 328 | 433 → 253 |
| high | 17 → 17 | 115 → 47 | 58 → 24 | 442 → 288 | 413 → 328 | 615 → 359 |
| ultra | 17 → 17 | 137 → 57 | 70 → 30 | 520 → 339 | 413 → 328 | 727 → 426 |

**Canyon**

| Preset | Draws | Bushes | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 10 → 7 | 6 → 0 | 0 → 0 | 0 → 0 | 16 → 16 | 0 → 0 |
| low | 17 → 17 | 29 → 5 | 0 → 0 | 3 → 3 | 69 → 68 | 0 → 0 |
| medium | 20 → 20 | 34 → 5 | 29 → 11 | 6 → 6 | 69 → 68 | 69 → 22 |
| high | 20 → 20 | 48 → 8 | 41 → 16 | 8 → 8 | 69 → 68 | 97 → 32 |
| ultra | 20 → 20 | 59 → 11 | 50 → 20 | 10 → 10 | 69 → 68 | 119 → 41 |

**Spring**

| Preset | Draws | Bushes | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 12 → 12 | 17 → 7 | 0 → 0 | 36 → 28 | 21 → 20 | 0 → 0 |
| low | 20 → 20 | 73 → 36 | 0 → 0 | 147 → 112 | 89 → 86 | 0 → 0 |
| medium | 23 → 23 | 86 → 43 | 53 → 39 | 252 → 192 | 89 → 86 | 391 → 274 |
| high | 23 → 23 | 122 → 61 | 75 → 55 | 357 → 272 | 89 → 86 | 554 → 388 |
| ultra | 23 → 23 | 146 → 73 | 90 → 66 | 420 → 320 | 89 → 86 | 656 → 459 |

**Snow**

| Preset | Draws | Bushes | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 11 → 9 | 6 → 1 | 0 → 0 | 0 → 0 | 38 → 34 | 0 → 0 |
| low | 19 → 19 | 27 → 10 | 0 → 0 | 0 → 0 | 159 → 142 | 0 → 0 |
| medium | 22 → 22 | 32 → 13 | 29 → 7 | 0 → 0 | 159 → 142 | 61 → 20 |
| high | 22 → 22 | 47 → 17 | 41 → 10 | 0 → 0 | 159 → 142 | 88 → 27 |
| ultra | 22 → 22 | 56 → 22 | 50 → 13 | 0 → 0 | 159 → 142 | 106 → 35 |

(`camp-3d-cover.spec.ts` builds its camps with fewer keep-outs, so its shrub
rows read, Medium, High and Ultra: Cliff 7, 10, 13; Cave Stop 17, 24, 30;
Canyon 11, 16, 20; Spring 36, 52, 62; Snow 7, 10, 13. Grass plus shrubs
stays within each camp's old lawn, as that spec holds.)

## Behavior (decided)

- **The Spring's pool: the ledge, not the rim of the water.** The pool sits
  in a thin band of walked ground, with a bank only half a unit to two
  units wide on its sides, so a plant's whole footprint seldom fits beside
  the water there. The shore seeds walk out to the ledge behind the pool
  and the side banks' edges instead, and a clump there starts at two
  plants, so a pair fits the pool's upper corners by the boulders (a
  separate commit after the Spring's: three never fit there). It seeds 38
  clumps to stay lush, 139 bushes and shrubs at Ultra from 236. I left the
  rule (no plant over walked ground) as it is, not loosened for the pool.
- **The Canyon's river banks are mostly off the camp.** Inside the camp the
  river's banks are walked ground (no plant), and the wood's bank south of
  the east reach is in the lens's lane. The clumps by the river stand on
  its banks west of the camp, where it runs on, and on the strip of bank
  north of the west reach: 9 of its 31 plants at Ultra stand within 2.5
  units of the water, none in it.
- **The Canyon is the sparsest camp** (31 plants at Ultra, from 109), on
  "sparse dry clumps". On Low and the software row its bushes nearly vanish
  (5 and 0). The rocks carry the floor there, as on the painting.
- **The Cave Stop's lane covers the ring.** The clumps' `viewClear` (10)
  reads from the camp's edge inward too, so the ring's walls on the
  camera's side stay bare of plants. That is "its walls kept off the lens".
- **The Cliff's plants are smaller and squat** through the row's `size` and
  `height`, not a new build. No lean was added for the wind: a lean would
  need a per-plant tilt the draws do not carry.
- **The Cliff's ferns and rocks are not thinned:** its lane, the drop, holds
  none, and it has few. The clumps spec now wants fewer ferns and rocks in
  all only where a row thins ground that has any.
- **Grass is untouched** on every camp. The ticket's budget (grass plus
  shrubs within the old lawn) holds with fewer shrubs.

## Specs

- `camp-3d-clumps.spec.ts`: the per-camp checks (fewer bushes and shrubs
  than 70% of before, no lone clump plant, the lane thinned and nothing
  moved, Low and the software row no heavier in draws, bushes, shrubs, ferns
  or rocks) now run on all seven camps, with each camp's before row taken on
  this branch's base. New: no bush or shrub on any camp stands in water or a
  river's bed. New units: the shore anchor seeds just onto the dry and
  never in the water, and a shore weight with no water seeds nothing there.
  The row's `size` and `height` scale every plant.
- `camp-3d-biome.spec.ts`: the footprint check (nothing within half a
  walker's sprite of the reached ground) and the lens check, both already
  run on every camp, pass on the five new layouts. The cover hashes are
  re-recorded for the five camps, one per commit, on purpose.
- `camp-3d-cover.spec.ts`: the shrub counts re-recorded for the five camps.

## Pictures (High, SwiftShader)

The start shot at day and golden hour for each camp, on a new player's yard.
The before shots are the latest set of the same shot on each camp
([ground-cover-camps](ground-cover-camps.md) for four camps, and
[shrub-builds](shrub-builds.md) for the Snow, which that set skipped).

| Camp | Before (day, golden) | After (day, golden) | Foliage at High in the shot, after (ferns, bushes, shrubs, rocks) |
|---|---|---|---|
| Cliff | [day](ground-cover-camps/camp-3d-cliff-day-start.jpg), [golden](ground-cover-camps/camp-3d-cliff-golden-start.jpg) | [day](shrub-layout-camps/camp-3d-cliff-day-start.jpg), [golden](shrub-layout-camps/camp-3d-cliff-golden-start.jpg) | 8, 5, 8, 29 |
| Cave Stop | [day](ground-cover-camps/camp-3d-cavestop-day-start.jpg), [golden](ground-cover-camps/camp-3d-cavestop-golden-start.jpg) | [day](shrub-layout-camps/camp-3d-cavestop-day-start.jpg), [golden](shrub-layout-camps/camp-3d-cavestop-golden-start.jpg) | 279, 42, 21, 320 |
| Canyon | [day](ground-cover-camps/camp-3d-canyon-day-start.jpg), [golden](ground-cover-camps/camp-3d-canyon-golden-start.jpg) | [day](shrub-layout-camps/camp-3d-canyon-day-start.jpg), [golden](shrub-layout-camps/camp-3d-canyon-golden-start.jpg) | 8, 8, 14, 67 |
| Spring | [day](ground-cover-camps/camp-3d-spring-day-start.jpg), [golden](ground-cover-camps/camp-3d-spring-golden-start.jpg) | [day](shrub-layout-camps/camp-3d-spring-day-start.jpg), [golden](shrub-layout-camps/camp-3d-spring-golden-start.jpg) | 267, 67, 53, 86 |
| Snow | [day](shrub-builds/camp-3d-snow-day-start.jpg), [golden](shrub-builds/camp-3d-snow-golden-start.jpg) | [day](shrub-layout-camps/camp-3d-snow-day-start.jpg), [golden](shrub-layout-camps/camp-3d-snow-golden-start.jpg) | 0, 17, 9, 139 |

What to look at:

- **Cliff, day**: a few small, squat clumps on the ridge beyond the trail
  (top of the frame), and nothing between the ledge's lip and the lens.
- **Cave Stop, day**: shade clumps against the ring at both top corners,
  beside the cave mouth's rock, and the ring's camera-side wall bare.
- **Snow, day**: the field bare round the dais and the snow lumps. Its
  clumps are on the drifts and slopes, outside this frame.

**The start shot does not frame most clumps.** Since #1849 the camp opens
on a close shot of the leader and the home's front. On the Canyon, the
Spring and the Snow every clump stands outside that frame: on the river's
banks, on the ledge behind the pool and the side banks, and on the drifts.
On the Cliff only the ridge's are in it. The counts column says how many
stand in the camp, not in the frame. A `--far` set (the farthest zoom, as
[shrub-layout](shrub-layout.md) took for the Forest and the Garden) is the
one to judge the layout by. The ticket asked for these ten, so I did not
take it.

Other things in the shots that are not this ticket's:

- **No wild flowers in any shot but the Cliff's.** The capture waits 120 s
  for the flowers' lazy chunk, and on the loaded box (three SwiftShader
  browsers at once) it missed that wait every time ("no wild flowers after
  120s" in the log). Nothing here touches the flowers' placement, and
  `camp-3d-wild-flowers.spec.ts` (each camp's singles) passes.
- **Scenery models load only in part** (the `models` field in
  `counts.json`): the script does not wait for them. The first run drew the
  Canyon and the Snow with no models at all (the tent as its 2D sprite), so
  those two and the Spring were taken again, one camp a call. In the
  retakes the tent and the Canyon's rocks and dead trees stand. The Snow's
  firewood is still its sprite. The ground-cover set had the same gap (its
  Cliff drew 0 models).

The script printed the counts above for each shot (`shrub-layout-camps/counts.json`).

## How these were taken

`scripts/capture-camp-3d-look.cjs`, as in the [README](README.md#how-to-take-them),
from this branch's e2e build (`node ../../scripts/fleet-e2e-bundle.mjs
pmd-online`, then `pnpm run e2e:serve`), `--no-night`,
`CAMP_LOOK_WAIT_MS=1500000`, on the fleet box. The Cliff and the Cave Stop
come from a call of three camps (about 55 minutes). The Canyon, the Spring
and the Snow come from three one-camp calls run at once (12 to 30 minutes
each) on a rebuilt bundle, after the Spring's follow-up commit. The calls
wrote to separate folders, and their `counts.json` files were merged. These
are SwiftShader pictures. Take a GPU set (`--gpu`) before judging leaf
edges.

## Verification

From `apps/pmd-online/`, on this branch:

- `pnpm run test:dir src/app/features/home/view-3d/camp` was green after
  each camp's commit (the Cliff, the Cave Stop, the Canyon, the Spring and
  the Snow). After the Spring's follow-up commit, the three specs it moves
  (biome, clumps, cover) passed at once. The whole folder ran beside the
  three capture browsers, at a load average of 18 on 4 CPUs, and three
  heavy specs (ground cover, two scene tiers) timed out at 5 s. Those three
  were not this change. On the quiet box after the captures the folder is
  green: 45 files, 1,148 tests. The chunk spec is green at the unchanged
  175 KB cap. The camp chunk measured 176,337 B before the work, and the
  clump code rides the crowns' chunk.
- `pnpm run typecheck` passes (run again at the end).
- `pnpm run lint` passes. `eslint src/app/features/home --no-cache` passes
  too (exported types changed). It needs the 6 GiB heap
  (`NODE_OPTIONS=--max-old-space-size=6144`): under Node's default it died
  out of memory.
- `pnpm run test`, the full suite, once at the end on a quiet box: 1,674
  files and 31,524 tests passed, 17 skipped. The script specs passed too.
- The capture runs produced the 10 pictures in `shrub-layout-camps/`.
- `pnpm run lint:spelling` passes with this note.
- No e2e spec was changed or run.
