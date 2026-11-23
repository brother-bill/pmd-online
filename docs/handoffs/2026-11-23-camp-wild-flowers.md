# 3D camp foliage: wild flowers from the bloom models, softer ferns and bushes (Forest)

Owner, 2026-11-23, on the Forest camp's red star flowers and spiky fronds
(`pmd-preview-2026-11-23/img/g-after-a.png`): "the flowers in the preview
image, not sure if most foliage looks like this, but they are ugly and too
jagged. we have so many kinds of flowers with 3d models, surely we can have
better foliage to go along with our grass". Earlier the same day: "grass and
foliage should be the priority" (the bar: spacejack/terra).

Scope: the Forest camp (`src/app/features/home/view-3d/camp/`). Not
auto-land: the operator screenshots it on High for the owner (list below).

## Step 1: wild flowers are the shipped bloom models

The procedural 6-petal star heads on a stem are gone from the Forest. Its
wild flowers are now the flower beds' own Tripo blooms (`flower_<species>_bloom`,
shipped 2026-11-18), loaded through the scene's `PmdModelLibrary` and drawn
instanced.

| What | Where |
|---|---|
| Kinds per camp | `CampBiome.cover.wildFlowers` (`config/camp-biome.config.ts`): meadow kinds and water kinds, each with its colors and weight |
| Numbers | `CAMP_3D.wildFlowers` (`config/camp-3d.config.ts`), its comment the rules |
| Scatter, draws, fit | `view-3d/camp/camp-3d-wild-flowers.ts`, a lazy chunk of its own (`Camp3dScene.loadWildFlowers`) |
| Host in the camp chunk | `view-3d/camp/camp-3d-wild-flower-host.ts` (`CampLazyWildFlowers`, `campWildFlowersShown`) |
| Per-load tier | `PmdModelLibrary.load(id, placeholder, tier?)` |
| Field wind | `stylize(..., { wind: 'field' })` in `camp-3d-materials.ts`; the noise moved to `camp-noise-glsl.ts` |

- **Forest kinds:** daisy (white, yellow; weight 3), poppy (red, orange; 2),
  windflower (white, purple, blue; 2) and bellflower (blue, purple; 2) in the
  meadows. Lotus (pink, white) floats only in the pond's shallows. That makes
  five kinds.
- **Drifts** (reworked after the operator's review, below). 26 colonies of
  2 to 4 drifts each, mixed kinds side by side within 2 units of the
  colony's seed. A drift is 2 to 5 plants of ONE species and one color, 0.7
  units across, plants at least 0.28 apart. 65% of the colonies are seeded
  in the camp, the rest up to 6 units off its edge, where the blade lawn is
  thick. They keep to the lawn's meadows: in the open a colony is kept 30%
  of the time, in a meadow's heart every time. Every plant stands on the
  lawn's own ground (`grassGround`) clear of every keep-out: the yard's grid
  (the house stands inside it), the paths' dirt, each way off, Sudowoodo's
  stall, and the standing scenery's circles (`setKeepOut`). It also stays
  1.4 units off every walk-up and arrival point, sign and slot sign
  (`campFlowerKeepOut`), and out of the lawn's tall wisps. Lotus
  grows in 3 drifts of 2 to 4 where the pond's floor lies 0.06 to 0.4 under
  the surface. The seed is the camp's own (`camp-3d-wild-flowers:<terrain>`),
  so the trees, bushes, ferns and rocks stand exactly where they did
  (`camp-3d-foliage.spec.ts` compares every matrix).
- **Size.** A meadow bloom's top stands 0.44 to 0.58 units over its foot,
  and at least 0.08 over the tallest blade the lawn grows where it stands
  (`lawnTopAt`). A lotus is 0.32 to 0.44 across.
- **Color.** Each color is `FLOWER_COLOUR_TINT` on the model's white
  `petals` material. Each plant's petals are turned by up to ±0.015 hue and
  lit by ±8%. Its stem takes ±7% lightness.
- **Draws.** Each model is taken apart once when it lands, into one geometry
  per material of the file (`wildFlowerParts`). Every mesh is baked in by its
  node (the heads at their pivots), the foot is at the origin, and the plant
  is scaled to one unit tall. That gives two `InstancedMesh` draws a kind
  (petals, and stem with the heads' centers) instead of one per mesh (the
  daisy has seven meshes). Materials are Lambert over the file's own texture,
  with the foliage's wind, rim and camera fade. None casts a shadow, and the
  AO pass sees none.
- **Wind.** The blade lawn's field wind (value noise scrolling along
  `blades.wind.dir`), at 0.45 of its bend, weighted 0 at the foot to 1 at the
  top. The lotus rides still. Reduce Motion (`uWind` 0) holds them still.

### Model tier and triangles

Every bloom is fetched at its PHONE tier on every preset. At camp zoom a
bloom is a few dozen pixels tall, and the desktop tier (daisy 4,516
triangles, high 13,512) reads no better. Phone tiers, measured off the CDN on
2026-11-23 (every primitive's index count over three):

| Kind | Phone | Desktop | High |
|---|---|---|---|
| daisy | 1,345 | 4,516 | 13,512 |
| poppy | 1,198 | | |
| windflower | 1,380 | | |
| bellflower | 1,197 | | |
| lotus | 1,263 | | |

All seventeen phone tiers are in `camp-3d-wild-flowers.spec.ts`
(`PHONE_TRIANGLES`; lavender 3,154, mum 2,131 and cosmos 1,935 are the heavy
ones). I parsed the five Forest files with three's GLTFLoader and ran them
through `wildFlowerParts`. Each gave two parts, the petals flagged, and the
same triangle counts.

### Per preset, the real Forest camp

Measured on `public/maps/heightmaps/forest.png` with the map's ways off and
the stall, for a new player's yard: 64 drifts and 227 plants (poppy 62,
bellflower 60, daisy 57, windflower 39, lotus 9), 103 of them inside the
camp. Before the review it was 39 drifts and 192 plants.

| Preset | Before: heads | Before: triangles (28 a head) | Before: draws | After: plants | After: triangles | After: draws | Cap |
|---|---|---|---|---|---|---|---|
| software | 174 | 4,872 | 2 | 0 | 0 | 0 | 0 |
| low | 696 | 19,488 | 2 | 0 | 0 | 0 | 0 |
| medium | 1,044 | 29,232 | 2 | 129 | 162,987 | 10 | 180,000 |
| high | 1,479 | 41,412 | 2 | 191 | 241,239 | 10 | 255,000 |
| ultra | 1,741 | 48,748 | 2 | 227 | 287,948 | 10 | 300,000 |

- Low and the software row draw none and fetch nothing. Neither the chunk
  nor a model is asked for until a setting shows them (from
  `grass.fromDensity`, 0.5).
- A setting keeps its density's share of the DRIFTS, whole
  (`keptAtShare`). Medium's drifts are a subset of High's.
- The cap is `CAMP_3D.wildFlowers.triangleBudget` (300,000) times the
  density, counted off the files that actually landed. A heavier re-export is
  still held to it by dropping whole drifts (spec: three times the
  triangles).
- A kind whose file misses draws nothing. No stand-in is drawn.

## Step 2: softer ferns and bushes

| Plant | Before | After |
|---|---|---|
| Fern | 7 fronds of single spiky triangles, 126 triangles | 7 arching fronds, 6 pairs of rounded leaflets each and one at the tip, every leaflet a blunt five-point lobe; 273 triangles |
| Bush (3 variants) | 440 / 330 / 440 triangles, 30 cards a clump, pointed-leaf cutout | 408 / 306 / 408, 22 cards a clump, smaller and lying close on fuller cores, ROUND-leaf cutout |
| Shrubs (upright / spreading / flowering) | 432 / 612 / 540 | 408 / 588 / 510 |

- **Rounded masses** (`BUSH_CANOPY` in `camp-3d-foliage-geometry.ts`):
  cores at 0.9 of a clump's radius, less lumpy, and normals pulled hard
  (0.78) toward the canopy's heart. The color runs from dark at the heart to
  light at the rim (×0.66 to ×1.08) and darkens to ×0.5 under its foot's
  0.32 units. Ferns lean their normals out from the crown and up, run dark
  at the heart to light at the tips, and are darkest at the foot. The oaks
  and conifers keep their exact geometry.
- **Per-instance tint** (`coverTint`, `CAMP_3D.cover.tint`): each bush,
  hedge bush, shrub and fern is warmer or cooler (±8%, red and blue
  opposite) and lighter or darker (±10%). The tints come from a stream of
  their own (`camp-3d-cover-tint:<terrain>`), so nothing moves.
- **Soft contact** (`CAMP_3D.cover.contact`): one `ContactShadows` blob
  under every bush, shrub and fern drawn. It is ONE instanced draw, from
  `grass.fromDensity` up (none on Low or the software row), at alpha 0.34,
  ×0.55 where the sun casts. It is 2.3 of a bush's reach and 1.3 of a fern's
  wide. It is see-through, so it sits beside the foliage group, never in it.
- **Wind:** the lawn's field wind for the ferns (0.6 of the blades' bend
  on a tip weight of 0.3) and for the bushes and shrubs (0.45 on 0.25). The
  trees keep their own sway. Reduce Motion holds all of it still.
- These geometry and material changes reach every camp's bushes, shrubs and
  ferns, since the builders are shared. Each camp keeps its own palettes.

### Ferns per preset, the real Forest

| Preset | Ferns | Before (126) | After (273) |
|---|---|---|---|
| software | 36 | 4,536 | 9,828 |
| low | 147 | 18,522 | 40,131 |
| medium | 252 | 31,752 | 68,796 |
| high | 357 | 44,982 | 97,461 |
| ultra | 420 | 52,920 | 114,660 |

Bushes, shrubs and ferns together, the same plants per preset (probe on the
real Forest; the counts did not change, only the geometry):

| Preset | Bushes + shrubs before / after | With ferns before / after | Contacts |
|---|---|---|---|
| software | 18,638 / 17,448 | 23,174 / 27,276 | 0 |
| low | 79,716 / 74,640 | 98,238 / 114,771 | 0 |
| medium | 94,790 / 88,746 | 126,542 / 157,542 | 465 |
| high | 135,308 / 126,678 | 180,290 / 224,139 | 661 |
| ultra | 160,312 / 150,096 | 213,232 / 264,756 | 780 |

On Low and the software row the whole job costs less than before. On Low
the cover gains 16,533 triangles and the flower heads take 19,488 away, a net
of −2,955 triangles and −2 draws. On the software row the cover gains 4,102
and the heads take 4,872 away, a net of −770 triangles and −2 draws.

## Draw budgets (re-recorded, held exactly by `camp-3d-scene.spec.ts`)

| | Before | After |
|---|---|---|
| `drawBudget.full` | main 78 (main's, with #1776's under-layer), shadow 44, AO 18 | main 77 (−2 heads and stems, +1 contacts), shadow 44, AO 18 |
| `drawBudget.light` | main 76, shadow 0, AO 0 | main 74 (−2 heads and stems), shadow 0, AO 0 |
| `wildFlowerDrawBudget` (new, on top once the models stand) | | full main 10 (two a kind), shadow 0, AO 0; light 0 |
| `worldCalls` | 42 | 53 (+10 wild flowers at `maxKinds` 5, +1 contacts) |

So the Forest's Full main pass with every bloom standing is 87 (main's 78
before this branch), and Light is 74 (was 76).

## Camp chunk

`camp-3d-chunk.spec.ts`: 176,300 B gzip before, 178,250 B after the merge
with #1776 and the review's changes. That is 950 B under the 175 KB ceiling,
still inside the same 5 KB step, so
`maxGzipBytes` is unchanged. The wild flowers' scatter and draws are their own
chunk. The spec now holds `camp-3d-wild-flowers.ts` out of the camp chunk.
The next addition to the camp chunk needs a lazy split or a re-recorded
ceiling.

## Behavior (decided)

- **Merge by material, not one draw per mesh.** The brief said one
  `InstancedMesh` per model mesh. A daisy is seven meshes (stem, three
  petals, three centers) but two materials, so baking each material's meshes
  into one geometry gives the same picture in two draws instead of seven
  (10 for the Forest instead of 22).
- **Phone tier on every preset**, through a new optional `tier` argument to
  `PmdModelLibrary.load`. The files stay alive across a tier switch, because
  the scene adds the wild flowers' models to `releaseUnused`'s standing list.
- **Lambert, not the file's Standard material.** This matches every other
  plant in the camp, picks up the foliage's wind, rim and fade, and costs
  less a fragment. The texture and color are the file's own.
- **Low and software: none.** This is the "fewer or none" the brief allows,
  the same rule as the grass. They also fetch nothing.
- **The Forest only, for now.** It is first, as with the blade lawn. Every
  other camp keeps its procedural heads until the Forest's look is approved.
  A camp's switch is then one `wildFlowers` row (proposals below). The
  Forest's head patches still draw their numbers from the cover's stream, so
  its ferns, bushes and rocks did not move.
- **Procedural ferns and bushes, not the shipped models.** `scenery_fern`,
  `scenery_bush_round`, `scenery_bush_leafy`, `scenery_flower_bush`, `hedge`,
  `plant_leafy` and `cottage_fern` are 1,199 to 2,416 triangles at their
  phone tier. They are fixed-color textures, where every camp's bushes and
  shrubs wear its own palettes (the Snow's frost, the Canyon's sage). Low and
  the software row draw the cover too, so a model would be a fetch and a
  per-camp mismatch there. The Forest's authored scenery already stands those
  models at its own spots.
- **Contacts from Medium up only**, so Low and the software row gain no
  draw. Their bushes still darken at the foot in the geometry itself.
- **Field wind for the procedural heads too.** The `plants` material is
  shared, so the other camps' heads bend in the lawn's wind now. The
  now-unused `CAMP_3D.wind.plants` is gone.
- **Clearing the lawn (review):** I used two of the operator's three
  options together. Each bloom is measured against the lawn at its own foot
  (raised over it if it must be), and flower clumps are kept out of the
  tall-wisp patches. So the long grass keeps its look and no bloom grows
  giant. I didn't raise the smallest blooms across the board: the yard's
  planted beds stand 0.36 tall, and a 0.6 wild bloom would tower over them.
- **Station keep-out (review):** a circle of 1.4 units, not the whole
  walk-up radius (56 px, 1.75 units). That radius round all twelve Forest
  points would empty most of the lawn the camera opens on. 1.4 clears a
  sign, the walker's body at the arrival spot and a bloom, with a margin.
- **Slot signs from the map, not from the sign the source stands.** Every
  friend-plot slot's point is in `campStations` whether or not its sign is
  up yet, so the walk and the docked editor grow the same flowers.
- **Colonies (review):** 26 colonies of 2 to 4 drifts of 2 to 5 plants, 65%
  in the camp, kept to the lawn's meadows. These are the most that fit the
  cap at Ultra: 287,948 of 300,000 triangles.

## Operator review of #1778 (2026-11-23), fixed on this branch

1. **Merged origin/main** (#1776: the denser blade lawn, blades on six
   camps, the under-layer). Conflicts were resolved by keeping both sides:
   - `drawBudget`: main's Full 78, minus 2 and plus 1 here, gives Full main
     77. Light is 74.
   - `camp-biome.config.ts`: main's `grass: { share: 1, blades: {} }` and
     this branch's `wildFlowers` row.
   - The `worldCalls` prose and the chunk spec's header name both changes.
2. **Blooms clear the lawn where they stand.** #1776 made
   `BLADE_MAX_HEIGHT` the blade height byte's cap (0.96: the tallest range,
   meadow, tall-wisp patch, biome lift and seed stalk multiplied together),
   not a height any lawn grows. So instead of loosening that number:
   - The lawn's height field is its own module, `camp-3d-lawn-height.ts`
     (`lawnNoiseAt`, `lawnLush`, `lawnPatch`, `lawnTopAt`). The blades now
     read it too, with the same formulas, so the lawn did not change
     (`camp-3d-cover.spec.ts` still pins every camp's blade counts).
   - A bloom's top stands at least `clearance` (0.08) over `lawnTopAt`
     where it grows. No flower grows where the lawn's tall-wisp weight
     passes 0.5: flowers grow in the open lawn, not in the long grass. So no
     bloom needed raising on the Forest, and the tallest is still 0.58.
   - Spec: every real blade of the Forest's Ultra lawn within 0.4 units of
     a bloom stands under it, seed stalks aside (a stalk is meant to stand
     up). That is 43,060 blades, and the closest comes 0.024 under.
3. **No flowers on signs or at the arrival spot.**
   - `PlotFacts.stations` (`campStations`, both the outdoor plot's and the
     room scene's facts) carries every walk-up point of the map (its
     stations but the house), every friend-plot slot's sign, and the arrival
     spot.
   - `campFlowerKeepOut` keeps flowers 1.4 units off each of those, the road
     sign and the stall, and that far past each way off's trigger. 1.4 is
     the crossroads sign's half-width (0.88), half a bloom and a margin.
   - On the Forest that is 12 circles. The spec checks every plant against
     each point, the arrival spot (350, 304) among them.
4. **Denser, clustered meadow:** colonies of mixed drifts (see Drifts
   above), most of them in the camp the camera opens on. That makes 64
   drifts and 227 plants (was 39 and 192), within the 300,000-triangle cap
   at every preset.

## For the operator: what to capture (High)

1. Forest camp, golden hour, High, the default camera on the leader at the
   arrival spot by the road sign: the meadow's colonies over the blade lawn,
   and the road sign and the three plot-sale signs standing clear.
2. The same at day and at night: the time-of-day tint on petals and leaves.
3. Close in (zoom to the stage camera's nearest) on one drift of each kind:
   daisy, poppy, windflower, bellflower.
4. The west pond with the lotus in its shallows.
5. A bush cluster and ferns off the camp's edge (north and east banks): the
   rounded masses, the contact under each, and the fern fronds.
6. A short clip in the wind, then the same with Reduce Motion on (still).
7. Medium (fewer drifts, contacts on) and Low (no flowers, no contacts) from
   the same spot, for the cost comparison.

`__pmdTestApi.camp3d` counts now carry `wildFlowers` (plants drawn) and
`foliage.contacts`.

## Models for the operator to make (Tripo), not faked here

- **A wild fern clump for scattering**, about 300 triangles at the phone
  tier, with neutral green leaves the vertex or instance color can tint.
  `scenery_fern` (1,322) is an authored piece, too heavy for 420 instances.
- **A wild grass seed head / meadow plume** (a few stalks with seed heads,
  under 200 triangles) to break the blade lawn's top line in the meadows.
- **Low ground flowers** (clover, buttercup or speedwell clumps, under 300
  triangles), white or tintable petals, for the lawn between the drifts.
- **A small tintable bush** (under 500 triangles, neutral leaves), if the
  procedural one still reads too lumpy on the owner's capture.

## Follow-ups (not done)

- Other camps' rows, once the Forest is approved (three to five kinds each,
  colors from each species' own):
  - Garden: tulip, rose, pansy, hyacinth.
  - Spring: hyacinth, windflower, orchid, with lotus in the pool.
  - Cliff: gracidea, daisy, poppy.
  - Cave Stop: bellflower, windflower, lily.
  - Canyon: sunflower, poppy, daisy.
  - Snow: none (it grows no flowers).
- The scatter's counts are the first numbers that fit the cap. The owner may
  want more or fewer colonies (`CAMP_3D.wildFlowers.colonies`) after the
  capture.

## Verification

After the review (this push):

- Merged origin/main. `pnpm run typecheck` (all five projects): pass.
  `pnpm run lint`: pass (its warnings are the existing fixed-type ones, none
  in this branch's files).
- `pnpm run test:dir` over `features/home` and `shared/lib/three`: every
  spec passes. Run alone, `features/home/view-3d/camp` plus the plot scene's
  two specs: every spec passes. In one parallel run, two of
  `camp-3d-cover.spec.ts`'s "grows the same cover" cases (Spring, Garden)
  went just past vitest's default 5 s. Each builds a second 200,000-blade
  camp, 1.4 to 3.2 s alone. They pass alone and in the folder run, so that
  is load, not a changed result.
- `pnpm run test` (full suite, one worker): 1,629 files, 28,992 tests
  passed, 17 skipped.
- e2e: not run. No e2e spec was added or changed.
- `git push`: refused again (read-only token, HTTP 403). The runner
  publishes the branch.

Before the review:

- `pnpm run typecheck` (all five projects): pass.
- `pnpm run lint`: pass. `eslint --no-cache` over the 21 importers of
  `pmd-model-library.ts` and the new files: pass. `pnpm run lint:spelling`:
  pass.
- `pnpm run test:dir` over `features/home/view-3d/camp`,
  `shared/lib/three` and `features/fishing`: every spec passes.
- `pnpm run test` (full suite, one worker, memory-limited box): 1,629 files,
  28,977 tests passed, 17 skipped. Its first run stopped at the build on a
  type error in the new spec's mocks (`tsc` had run before that spec
  existed); fixed in `2b71d0eb7`, then the whole suite passed.
- e2e: not run. No e2e spec was added or changed, and a fleet job may run
  only specs it wrote or touched.
- `git push`: refused (the container's token is read-only, HTTP 403). The
  runner publishes the branch and the pull request.
