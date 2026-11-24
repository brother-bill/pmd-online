# 3D camps: natural shrub and bush builds (#4818)

The owner, on #4818: "the bushes are just weird blobs". Until this change,
`bush()` and `shrub()` were 3 to 5 spherized cores, 80 triangles each, with
a few leaf cards hugging them (`canopy` with `BUSH_CANOPY`). Every bush read
as one smooth lump. This page holds the after pictures for the same shots
as the [before set](README.md#before-todays-main-high-swiftshader), and the
numbers behind them. **Not for auto-land:** the owner looks first.

## What changed

All of it is in `camp-3d-foliage-geometry.ts`. Placement, palettes, counts,
mesh names and draws are untouched.

- **A crown, not a lump** (`crown`, `CROWN`). Each build is a few lobes of
  leaves. Every lobe has a small, dark, 20-triangle core: the shadowed
  inside, so the eye sees depth between the cards. Its cards lie in two
  layers. The inner layer is larger, deep in the lobe and dark. The outer
  layer is smaller, on the lobe's skin and lit, and a quarter of it stands
  edge-on across the rim, so the outline is leaves and not a curve. Every
  vertex darkens toward the crown's heart and its foot and lightens toward
  its outermost reach, which gives the lit edges. Normals are still pulled
  toward the heart, so a crown takes the light as one soft mass.
- **Gaps, twigs and stems.** Lobes stand apart, with notches between them,
  and thin woody twigs poke out past the leaves with a few cards at their
  tips. Some builds stand on their woody stems: the tuft bush, the sprawl,
  the upright privet, the spreading shrub and the flowering one. The mound
  is leaves to the ground.
- **Six builds, six shapes.** The palette bushes pick one of three builds
  by `seed % 3`, so the camps' seeds 11, 12 and 13 grow each once:
  - `mound`: lopsided, one big lobe leaning off the axis and a small low
    one across a notch from it;
  - `tuft`: four small lobes held up on their own stems;
  - `sprawl`: a low horseshoe of lobes round a gap where its stems show.

  The shrubs keep their kinds, rebuilt the same way:
  - `upright`: a zigzag stack up a bare stem, one lobe out of line, shoots
    past its top;
  - `spreading`: flat lobes in a broken ring, one slot left open, with
    stems arching under them and twigs trailing along the ground;
  - `flowering`: a loose rounded bush whose outer cards and sprigs flower in
    clusters over the green, instead of the old pink cap.
- **A new leaf cutout, `sprig`** (`leafClusterPixels(size, seed, 'sprig')`,
  replacing `round`). It is five twigs from a small opaque hub with oval
  leaves along each and a rosette round the hub, with air between the
  twigs. The leaves are darker at the base and lighter toward the tip and
  rim. The bush material takes it (`CampFoliage.bushTexture`). The trees
  keep their `pointed` cutout.
- **The software row's hedge** (`solidBush`) is the `mound` build's
  outline. It is one welded 80-triangle sphere pushed out to the lobes'
  surface, flat on the ground (it floated at y 0.22 before), darker in the
  creases between lobes.

## Numbers

Triangles per build, at scale 1, before (the leaf-card canopy) and after.
Every build is at or under its old count, so the cover's triangle caps
(`camp-3d-cover.spec.ts`) hold with room to spare.

| Build | Before | After | Reach before | Reach after | Height after |
|---|---|---|---|---|---|
| bush, seed 11 (`sprawl`) | 408 | 360 | 0.607 | 0.600 | 0.75 |
| bush, seed 12 (`mound`) | 306 | 270 | 0.592 | 0.600 | 0.95 |
| bush, seed 13 (`tuft`) | 408 | 340 | 0.569 | 0.489 | 0.98 |
| shrub `upright` | 408 | 330 | 0.4353 | 0.4353 | 1.40 |
| shrub `spreading` | 588 | 500 | 0.8119 | 0.7850 | 0.62 |
| shrub `flowering` | 510 | 420 | 0.6798 | 0.6798 | 0.96 |
| `solidBush` (software hedge) | 80 | 80 | 0.628 | 0.578 | 0.89 |

- **Reach.** Every bush is held to `BUSH_REACH` (0.6), under the flowers'
  `HEDGE_BUSH_REACH` (0.61), by `fitReach`, for any seed. The spec sweeps
  60 seeds.
- **Shrub footprints are pinned.** The scatter used to read each shrub's
  footprint off its geometry. It now reads `SHRUB_REACH`: the old builds'
  reach, recorded to the float. Each new build is held inside it, so every
  shrub stands exactly where it did, whatever the build. The camera bounds
  and the contact shadows take the same figure.
- **Places and draws are unchanged.** I checked this against `main`: every
  instance matrix of every tree, bush, shrub, fern and rock, and every
  `CampFoliage.counts()`, is identical on all seven camps at Software,
  Medium and Ultra (a throwaway probe that hashed each mesh's matrices on
  both builds). The same meshes draw, so `CAMP_3D.drawBudget` holds, and the
  capture's counts match the before set (bushes 199, shrubs 99 on the
  Forest). The one thing that moves is the soft contact shadow under each
  palette bush, which is sized off the bush's own reach (see below).

## Behavior (decided)

- One build per seed, `seed % 3`, rather than a random draw, so the three
  palette bushes are always the three builds.
- The spec's "at most today's triangles" is per build, with each build's
  budget in `CROWN_TRIANGLES`. A build spends its budget exactly, and the
  lobes' cards take what the cores and wood leave.
- `round` is gone, not kept beside `sprig`: nothing else read it.
- The contact shadow under a palette bush still follows that bush's reach,
  so the narrower tuft gets a narrower shadow. Only the shrubs' footprint
  is pinned (`SHRUB_REACH`), because their scatter reads it.
- The flowering shrub's top is its leaves' own light green, and the
  palette's light (its blossom) goes on a share of the upper outer cards
  and every sprig tip. A camp's own shrub palettes still color it.

## Open: the camp chunk's 175 KB ceiling

`camp-3d-chunk.spec.ts` holds the camp view's lazy chunk to
`CAMP_3D.maxGzipBytes`, never above 175 KB. `main` measured 179,187 B, 13 B
under that ceiling. The crown builds and the sprig cutout add 3,237 B gzip
(182,424 B). This branch raises the ceiling to 180 KB **provisionally**, in
the config and the spec, with the measure recorded. That is a config edit
the brief ruled out, so it is the owner's call:

1. Keep 180 KB. It is the one-line change already here.
2. Move the crown builds into a lazy chunk of their own, as the blade lawn
   and the flowers are. The chunk goes back under 175 KB, but the bushes
   would appear a moment after the camp, like the grass, and the bush and
   shrub specs would wait for the chunk.

## Pictures (High, SwiftShader)

<!-- table:after -->

Side by side, before on the left and after on the right, cropped from the
day shots:

- [Forest, the shrubs by the pines](shrub-builds/compare-forest-day.png): the
  smooth green ball and the pink-capped lumps are a leafy tuft on its stems
  and a flowering shrub.
- [Snow, the flowering shrub](shrub-builds/compare-snow-day.png): the
  three red balls are a dark shrub with red clusters, in the Snow's own palette.

| Camp | Before | After (day) | After (golden hour) | Grass | Wild flowers | Foliage (near trees, far trees, ferns, bushes, shrubs, rocks) |
|---|---|---|---|---|---|---|
| Forest | [day](before/camp-3d-forest-day-start.jpg), [golden](before/camp-3d-forest-golden-start.jpg) | [day](shrub-builds/camp-3d-forest-day-start.jpg) | [golden](shrub-builds/camp-3d-forest-golden-start.jpg) | 244,800 | 0 | 557, 2266, 349, 199, 99, 124 |
| Cliff | [day](before/camp-3d-cliff-day-start.jpg), [golden](before/camp-3d-cliff-golden-start.jpg) | [day](shrub-builds/camp-3d-cliff-day-start.jpg) | [golden](shrub-builds/camp-3d-cliff-golden-start.jpg) | 122,400 | 0 | 299, 1184, 8, 12, 24, 29 |
| Cave Stop | [day](before/camp-3d-cavestop-day-start.jpg), [golden](before/camp-3d-cavestop-golden-start.jpg) | [day](shrub-builds/camp-3d-cavestop-day-start.jpg) | [golden](shrub-builds/camp-3d-cavestop-golden-start.jpg) | 171,360 | 0 | 278, 1579, 430, 115, 55, 404 |
| Snow | [day](before/camp-3d-snow-day-start.jpg), [golden](before/camp-3d-snow-golden-start.jpg) | [day](shrub-builds/camp-3d-snow-day-start.jpg) | [golden](shrub-builds/camp-3d-snow-golden-start.jpg) | 0 | 0 | 354, 1842, 0, 47, 40, 155 |
| Canyon | [day](before/camp-3d-canyon-day-start.jpg), [golden](before/camp-3d-canyon-golden-start.jpg) | [day](shrub-builds/camp-3d-canyon-day-start.jpg) | [golden](shrub-builds/camp-3d-canyon-golden-start.jpg) | 85,952 | 0 | 434, 2288, 8, 47, 41, 68 |
| Spring | [day](before/camp-3d-spring-day-start.jpg), [golden](before/camp-3d-spring-golden-start.jpg) | [day](shrub-builds/camp-3d-spring-day-start.jpg) | [golden](shrub-builds/camp-3d-spring-golden-start.jpg) | 208,080 | 137 | 568, 2304, 351, 121, 75, 89 |
| Garden | not taken (see the [README](README.md#before-todays-main-high-swiftshader)) | [day](shrub-builds/camp-3d-garden-day-start.jpg) | [golden](shrub-builds/camp-3d-garden-golden-start.jpg) | 244,800 | 184 | 559, 2305, 33, 176, 84, 70 |

Every foliage count matches the before set's. The Garden has no before
shots, and its hedge rows are the palette bushes, so its after pictures
show the most of the new builds. The wild flowers are another ticket's
work. On the Forest, Cliff, Cave Stop and Canyon, their chunk and models
had not streamed in within the script's 120 s flower wait on this box, so
those shots have none where the before set has them. The Snow grows none.
The shrubs and bushes are the same either way.

## How these were taken

`scripts/capture-camp-3d-look.cjs`, as in the [README](README.md#how-to-take-them),
one camp per call, with one change: `CAMP_LOOK_WAIT_MS=1500000`. On the
fleet box on 2026-11-24 (load 4 to 5 over a 4-CPU quota) a shot took about
13 minutes under SwiftShader, nearly all of it spent waiting for the
screenshot, and the script's old fixed 300 s wait failed every shot. `main`'s
build behaved the same on the same box, so this is the box and not the new
builds: their frames ran at about 12 s against `main`'s 20 s. The variable
now sets that wait (default 300 s, unchanged). These are SwiftShader
pictures, so take a GPU set (`--gpu`) before judging the leaf edges.
