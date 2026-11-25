# 3D camps: a 3D-first shrub layout and natural Garden hedges (#4818)

The owner, on the Garden: "the bush placement is so odd ... the way they
are straight lined like this is so weird. its also cluttered ... we dont
need 2D view for some of these areas". This ticket lays out the Forest's
and the Garden's bushes and shrubs for the 3D view first. The 2D view is a
last-resort fallback and need not match it. The other five camps are
untouched (their cover hashes in `camp-3d-biome.spec.ts` are unchanged) and
are the next ticket. **Not for auto-land:** the owner looks first.

## What changed

- **Clumps, not a scatter** (`camp-3d-clumps.ts`, `campClumps`). A camp
  whose biome row has `cover.clumps` (`CampBiomeClumps`: the Forest and the
  Garden) no longer scatters its bushes and shrubs. It seeds clumps
  instead. Each seed is at a tree's foot, beside a rock, on the bank's inner
  edge or just off the camp's rim, weighted by the row's `anchors`, within
  `within` of the camp's edge, and at least `gap` from every other seed, so
  there is open ground between clumps. Round each seed, 2 to 6 plants (the
  Garden 2 to 5): a big lead plant on the seed and smaller ones within
  `radius`, overlapping but never on top of one another. Each plant is a
  palette bush, or a shrub `shrubShare` of the time. No constant spacing,
  no rows, nothing of the painting's tile grid.
- **The same rules hold.** A clump plant stands only where its whole
  footprint (its reach at its scale, each way) is on wild ground (off the
  camp, or on its bank), off the dirt and the water, out of every keep-out
  (the yard's grid, the ways off, the stall), and out of the lens's lane:
  off the camp's edge on the camera's side within `clumps.viewClear`. The
  biome spec's footprint check (nothing within half a walker's sprite of
  the ground the walker reaches) now checks the shrubs too, not only the
  rocks and bushes. The lens test checks the shrubs too.
- **A stream of their own.** The clumps draw from `camp-3d-clumps:<camp>`.
  The cover stream still spends the old bushes' draws, so every fern and
  rock stands exactly where it stood. The ferns and scattered rocks are
  then only **thinned** (`clumps.thin`), picked evenly by place order
  (`keptAtShare`), never moved. In the lens's lane (the camera's side,
  within 10 units of the edge) the Forest keeps 30% of its ferns and 50% of
  its rocks, and 75% and 85% elsewhere. The Garden keeps 40% and 60% in the
  lane and all of them elsewhere (it has few). The pond's ring and the
  stand-in rocks are never thinned.
- **Natural hedges** (`camp-3d-hedge.ts`, `hedgePlants`). Each Garden hedge
  row stays on its wall line, because the rows ARE the path's 2D walls
  (`garden.json`'s obstacles). Each row is now overlapping palette bushes of
  all three builds, of varied width (0.85 to 1.6 of the row's scale) and
  height (0.75 to 1.35 of the width), unbroken from its first point to its
  last. No plant reaches nearer the path than the old row's bush did on the
  line. A bigger plant stands back by the difference, plus a small wander,
  into the meadow (`CampBiomeHedge.meadow` names that side). Where a line
  turns toward the path, a plant is shrunk to clear the other segments. The
  step between plants is a random share of their two leafy cores, so they
  always overlap.
- **Specimen shrubs in the meadows** (`CampBiomeHedge.specimens`): five
  single shrubs (two azaleas, a boxwood, two hydrangeas) on the meadows
  behind the side hedges, shown with the shrubs from Medium up.
- **Hedges on every setting**, as before: leaf cards from Low up, the
  software row's solid mounds (`hedge-solid`) on it. The camp scene is
  untouched. `CampBiomeHedge` is still the wall-line authoring (its
  `spacing` field is gone: the hedge sets its own steps).
- **The wild flowers keep off the hedges and the specimens.**
  `campFlowerKeepOut` keeps off each hedge row's whole depth (`HEDGE_DEPTH`,
  1.53 of the row's scale off its line), which every hedge plant stands
  inside, and off each specimen's reach.

## The camp chunk

`camp-3d-chunk.spec.ts` holds the camp view's lazy chunk to 175 KB gzip.
`main` measured 178,362 B (838 B under). With the layout code in the chunk
it measured 179,650 B. So `campClumps` and `hedgePlants` go in the crowns'
lazy chunk (`CAMP_CROWNS.clumps`, `CAMP_CROWNS.hedges`), beside the builds
they lay out, which the view already loads before it builds the camp. The
flowers' keep-out uses the hedge's depth band instead of its plants, so the
camp chunk does not need `hedgePlants`. The chunk spec passed at the
unchanged 175 KB budget on that branch.

**Landed on today's `main` (2026-11-25, job 6978).** `main` had grown to
178,719 B by then, and the merged tree measured 179,448 B, 248 B over the
179,200 B cap. `camp-3d.config.ts` was left alone (another job holds it,
and the cap is not raised). Three more pieces left the camp chunk:

- `campFlowerKeepOut` moved to the wild flowers' own chunk
  (`camp-3d-wild-flowers.ts`). The scene calls it as
  `chunk.campFlowerKeepOut(...)` once that chunk lands, and that chunk is
  the only reader of the circles. The hedge's depth band and the specimens'
  circles came with it.
- `hedgeSpecimens` moved into `camp-3d-hedge.ts`.
- The clump site's assembly moved into `layoutClumps` (`camp-3d-clumps.ts`,
  now `CAMP_CROWNS.clumps`). That covers the stream seed, the kinds, the
  trees' `within` filter, the footprint test and the bush/shrub split with
  the specimens first. `CampFoliage` passes it the camp, the reaches, the
  anchors and two ground rules (`open`, `inLane`), and stands what it
  returns. The plants, their order and every draw are unchanged, so the
  cover hash and the captures still hold.

The layout's types (`ClumpAnchor`, `ClumpLayout`, `ClumpsLaid`,
`CoverStand`, `HedgeSpecimen`) sit beside `CampCrowns` in
`camp-3d-foliage-geometry.ts`, so no new type cycle forms. The chunk now
measures 178,969 B, 231 B under the cap and above the 5 KB floor.
`camp-3d-chunk.spec.ts` asserts that `camp-3d-clumps.ts`, `camp-3d-hedge.ts`
and `camp-3d-crowns.ts` stay out of the camp chunk.

## Counts per preset, before and after

A new player's yard (no tier, no pieces), the camp's own keep-outs, from
`CampFoliage.counts()`. Bushes include the Garden's hedge plants (95 after,
128 before) and, on the software row, its solid mounds. Draws are the
foliage group's visible meshes: no more on any preset, and the same mesh
names.

**Forest**

| Preset | Draws | Bushes | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 19 → 19 | 28 → 10 | 14 → 5 | 36 → 26 | 39 → 35 | 0 → 0 |
| low | 35 → 35 | 119 → 44 | 60 → 26 | 147 → 104 | 124 → 104 | 0 → 0 |
| medium | 35 → 35 | 142 → 52 | 71 → 31 | 252 → 178 | 124 → 104 | 465 → 261 |
| high | 35 → 35 | 203 → 75 | 101 → 43 | 357 → 253 | 124 → 104 | 661 → 371 |
| ultra | 35 → 35 | 240 → 90 | 120 → 52 | 420 → 298 | 124 → 104 | 780 → 440 |

**Garden**

| Preset | Draws | Bushes (hedges in) | Shrubs | Ferns | Rocks | Contacts |
|---|---|---|---|---|---|---|
| software | 12 → 11 | 134 → 95 | 0 → 0 | 3 → 3 | 17 → 15 | 0 → 0 |
| low | 17 → 17 | 156 → 108 | 0 → 0 | 14 → 13 | 70 → 68 | 0 → 0 |
| medium | 20 → 20 | 161 → 111 | 59 → 29 | 24 → 22 | 70 → 68 | 244 → 162 |
| high | 20 → 20 | 176 → 119 | 84 → 41 | 34 → 32 | 70 → 68 | 294 → 192 |
| ultra | 20 → 20 | 186 → 126 | 100 → 49 | 40 → 38 | 70 → 68 | 326 → 213 |

(`camp-3d-cover.spec.ts` builds its camps with fewer keep-outs, so its
shrub row reads Forest 5, 27, 32, 45, 55 and Garden 0, 0, 20, 28, 35.)

## Behavior (decided)

- **A camp opts in.** The clump layout is a biome row (`cover.clumps`),
  only on the Forest and the Garden, so the five other camps stand exactly
  as they did and their next ticket is a row each.
- **The ferns and rocks are thinned, not re-scattered**, so the ones that
  stay are the ones the owner has already seen. Thinning reads the lane by
  place order, not a draw.
- **The Forest's lane is new.** Its `cover.viewClear` stays 0 for the
  rocks' scatter (raising it would move every rock), and its clumps get a
  lane of their own (`clumps.viewClear`, 5 units). The Garden's is 6, the
  same as its rocks'.
- **The clumps' order is nearest the camp first**, so a setting that draws
  a share of a kind keeps the clumps you see and drops the far ones.
- **The hedge mixes the three palette bushes only**, no shrub kinds,
  because the Garden's shrubs show from Medium up, and a wall must draw on
  Low and the software row.
- **The specimens are authored**, five points on the meadows, rather than
  scattered: "a few specimen shrubs, not more rows". They sit on the
  hedge's authoring so the flowers' keep-out reads them with no scene
  change.
- **A clump that keeps fewer than its minimum of plants is dropped whole**,
  so no single bush is left standing on its own.
- **The Forest's spec that wanted "more shrubbery"** (shrubs above a quarter
  of the bushes' count) now wants an eighth, with every kind still there:
  the owner's newer word on #4818 is that the camps are cluttered.

## Specs

- `camp-3d-clumps.spec.ts` (new): clumps of `min` to `max` plants, each
  fitting its ground, nearest the camp first; plants round the lead within
  its radius, overlapping but apart; seeds `gap` apart; kinds and sizes
  mixed; deterministic. On the real Forest and Garden: fewer bushes and
  shrubs than 70% of before, no lone clump plant, the lane's ferns and
  rocks thinned to the row's share (none moved), and Low and the software
  row no heavier than before in draws, bushes, shrubs, ferns or rocks.
- `camp-3d-biome.spec.ts`: every hedge wall line covered from end to end
  (sampled every 0.02 units, each point inside a plant's leafy core); the
  hedge natural (three kinds, width ratio over 1.5, height ratio over 1.4,
  uneven steps, every plant inside its row's depth and no nearer the path
  than the front bush); the specimens shown from Medium up and not on Low;
  shrubs added to the footprint and lens checks. The cover hashes are
  re-recorded for the Forest and the Garden only, on purpose.
- `camp-3d-cover.spec.ts`: the shrub counts re-recorded for the two camps;
  grass plus shrubs within the old lawn still holds.

## Pictures (High, SwiftShader)

The before shots are [shrub-builds](shrub-builds.md)' (today's `main` with
the new bush builds, the same shot and preset). No before set has far
shots, so the far pictures have no before beside them.

| Camp | Before (day, golden) | After, start | After, far | Foliage at High in the shot, before → after (ferns, bushes, shrubs, rocks) |
|---|---|---|---|---|
| Garden | [day](shrub-builds/camp-3d-garden-day-start.jpg), [golden](shrub-builds/camp-3d-garden-golden-start.jpg) | [day](shrub-layout/camp-3d-garden-day-start.jpg), [golden](shrub-layout/camp-3d-garden-golden-start.jpg), [night](shrub-layout/camp-3d-garden-night-start.jpg) | [day](shrub-layout/camp-3d-garden-day-far.jpg), [golden](shrub-layout/camp-3d-garden-golden-far.jpg), [night](shrub-layout/camp-3d-garden-night-far.jpg) | 33 → 32, 176 → 119, 84 → 41, 70 → 69 |
| Forest | [day](shrub-builds/camp-3d-forest-day-start.jpg), [golden](shrub-builds/camp-3d-forest-golden-start.jpg) | [day](shrub-layout/camp-3d-forest-day-start.jpg), [golden](shrub-layout/camp-3d-forest-golden-start.jpg), [night](shrub-layout/camp-3d-forest-night-start.jpg) | [day](shrub-layout/camp-3d-forest-day-far.jpg), [golden](shrub-layout/camp-3d-forest-golden-far.jpg), [night](shrub-layout/camp-3d-forest-night-far.jpg) | 349 → 249, 199 → 68, 99 → 40, 124 → 104 |

What to look at:

- **Garden, day far**: both side hedges run unbroken from the plateau's
  front to the road, lumpy and uneven along their tops and backs, with no
  beads in a row. The specimens stand alone in the meadows: the azalea
  (pink) and the boxwood on the left, the hydrangeas (blue) on both sides.
  The wood's edge has a few clumps, and lawn between them.
- **Garden, day start**: the same hedges up close, the front edge on the
  wall line where the path's 2D wall is.
- **Forest, day far**: the open lawn round the camp and the bank, the
  clumps at the trees' feet and by the rocks, and fewer ferns in front of
  the lens.

The script printed the counts above for each shot (`shrub-layout/counts.json`).
The Garden's wild flowers are six singles, as on `main` today. Its before
shots predate that change, so their flower drifts are not this ticket's.

## How these were taken

`scripts/capture-camp-3d-look.cjs`, as in the [README](README.md#how-to-take-them),
one call per camp (the two at once, in separate folders, then merged),
`--far`, `CAMP_LOOK_WAIT_MS=1500000`, on the fleet box, from this branch's
e2e build. Each call shot all three times at both distances, about 68
minutes a camp, most of it the screenshots.
These are SwiftShader pictures. Take a GPU set (`--gpu`) before judging
leaf edges.

## Verification

From `apps/pmd-online/`, on this branch:

- `pnpm run test:dir src/app/features/home/view-3d/camp`: 46 files, 1,056
  tests, green (the chunk spec included, at the unchanged 175 KB budget).
- `pnpm run typecheck` and `pnpm run lint` pass. The import-cycle check is
  at its ceiling of 111 type-only files, unchanged.
- `pnpm run test`, the full suite: 1,666 files, 30,494 tests passed, 17
  skipped. A first run beside the two capture browsers timed out 20 tests
  in 9 files (5 s each, the box out of memory headroom). Those 9 files
  passed alone, and the full suite passed on the quiet box after.
- `pnpm run lint:spelling` passes with this note.
- No e2e spec was changed or run.

### Verification on today's `main` (job 6978)

From `apps/pmd-online/`, on the merged tree with the chunk work:

- `pnpm run test:dir src/app/features/home/view-3d/camp`: 44 files, 1,110
  tests, green. That includes the chunk spec at 178,969 B under the
  unchanged 175 KB cap, and the biome, clumps, cover and wild flowers
  specs.
- `pnpm run typecheck` passes. `pnpm run lint` passes, and so does
  `eslint src/app/features/home --no-cache` (exported types changed).
- `pnpm run test`, the full suite: 1,672 files passed and 1 failed, with
  31,482 tests passed, 1 failed and 17 skipped. The failure was
  `src/testing/restaurant-sync.spec.ts`'s host-leaves test, which timed
  out at 5 s under the full run's load. It passes alone (20 of 20), and
  nothing here touches it.
- No captures retaken: the plants, their order and the draws are the same,
  so the pictures above still show this tree.
- `pnpm run lint:spelling` passes with this note.
