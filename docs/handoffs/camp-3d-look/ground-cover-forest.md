# 3D camps: shader ground cover with the blade lawn (Forest, part of #4818)

**Not for auto-land: the owner approves the look.** The pictures are
SwiftShader on the fleet box, not a GPU (see the review's index,
[README.md](README.md)), so frame time is unmeasured.

Owner, #4818: "we should have more shader like foliage to go with the
grass". Clover rosettes, small fern fronds, wildflower specks and leaf
litter, built the way the blade lawn is
(`view-3d/camp/camp-3d-blade-grass.ts`, `../2026-11-22-camp-grass.md`) and
drawn on the blades' own patched Lambert, so the lawn and its ground cover
read as one surface.

## Pictures

<!-- table:after -->

| Shot | Before (main, #1810) | After |
|---|---|---|
| Day, start distance | [before](before/camp-3d-forest-day-start.jpg) | not taken (`ground-cover-forest/camp-3d-forest-day-start.jpg`) |
| Golden hour, start distance | [before](before/camp-3d-forest-golden-start.jpg) | not taken (`ground-cover-forest/camp-3d-forest-golden-start.jpg`) |
| Day, farthest zoom | not taken before | not taken (`ground-cover-forest/camp-3d-forest-day-far.jpg`) |
| Golden hour, farthest zoom | not taken before | not taken (`ground-cover-forest/camp-3d-forest-golden-far.jpg`) |

**Not taken: no "after" picture exists yet.** The one capture run
(`node scripts/capture-camp-3d-look.cjs http://localhost:4201
docs/handoffs/camp-3d-look/ground-cover-forest forest --far`, 2026-11-24,
SwiftShader, the branch's e2e build) booted, opened the Forest and settled
in 7.5 minutes (blades 244,800, foliage as before, no wild flower after
120 s). Its first screenshot (day, start) then timed out at 300 s, and the
run ended with no file. No console or shader error was logged.

That is the failure the review's index records for the Garden on `main`
(its screenshot timed out at 300 s on both tries, cause not found), but the
Forest's start shots on `main` took seconds, so the cover may be what tips
the Forest over under SwiftShader: two more draws, 198,000 more triangles at
Ultra (168,300 at High) and a fragment `discard` on every card. A fleet job
may not retry it (the runner allows no second browser run). To take them:

- On a GPU: `node scripts/capture-camp-3d-look.cjs <baseUrl> docs/handoffs/camp-3d-look/ground-cover-forest forest --far --gpu`.
- Or on SwiftShader at Medium, which draws 70% of High's cover: set
  `pmd:graphics` to `{ "v": 1, "mode": "medium" }` in the script's `INIT`
  for the run.

If the GPU shots also stall, that is a cost bug in the cover to fix before it
lands: drop `tall.count` and `low.count`, or the `discard`.

## What it is

- `view-3d/camp/camp-3d-ground-cover.ts`, a lazy chunk of its own
  (12,991 B raw, 5,169 B gzip in the e2e build):
  - `CampGroundCover`: two `Mesh`es on `InstancedBufferGeometry`s of leaf
    cards (`coverCards`), one material, in the lawn's group:
    - `camp-3d-ground-cover:low`: three cards of three rows, 12 triangles
      an instance. An instance is a clover rosette (three heart leaves atop
      a short stalk) or one to three fallen leaves.
    - `camp-3d-ground-cover:tall`: five cards of four rows, 30 triangles.
      An instance is a fern (three to five fronds that rise and arch over)
      or a wildflower speck (a thin stem turned to the camera and four
      petals of white, yellow or blue).
  - Each instance is the blades' five attributes (`aRoot`, `aShape`,
    `aColour`, `aGround`, `aKind`), and `aKind.x` picks the kind. The
    outline (a heart, a pointed leaf, a frond's pinnae, a round petal) is
    cut in the fragment shader.
  - `CampCoveredLawn`: the blades and the cover together, as the scene's
    lawn holder takes them. The blades stay `CampBladeGrass`, with their
    own meshes, count and triangles.
- `view-3d/camp/camp-3d-field-shader.ts`: the blades' patched Lambert,
  shared (`patchFieldShader`: both faces lit by the plant's own normal, and
  the sun's back-light through it). The blades' program is unchanged string
  for string, and the cover's is the same program with its own plants, so
  three's lights, fog, shadow map, the time of day's light, the back-light,
  the field wind (`CAMP_3D.blades.wind`, times `uWind`, which Reduce Motion
  sets to 0) and the blades' distance fade (`CAMP_3D.blades.fade`) are the
  same.
- `view-3d/camp/camp-3d-blade-grass.ts`: `campLawn`, the scene's lawn
  loader's one call (the blades, and the cover beside them where the camp's
  row is on), and `CampBladeGround.sample`, the grid's reading at a point.
- `config/camp-ground-cover.config.ts`: every number and the per-camp rows
  (`CAMP_GROUND_COVER_ROWS`, keyed by camp id). Only the Forest's row is
  on.

### Where it grows

Off the lawn's own ground reading (`CampBladeGround`: its color, normal,
edge and noises, and the drawn ground mesh's heights), within the lawn's
reach, clear of every keep-out (the yard, each way off, the stall). The
wood (`CampWoodField`) is the tree bank and the ground past 0.6 off the
camp's edge, where the trees stand, read every 0.5 and blurred over 1.5:
0 deep in the lawn, about a half at its edge.

- Clover: on grass ground in the lawn's shorter patches, out of the wood.
- Specks: on grass ground in the meadows, sparse, out of the wood.
- Ferns: on grass ground toward the wood's edge.
- Litter: on the tree bank and at its edge, no further than 2.5 off the
  camp.

Seeded from the camp in streams of its own
(`camp-3d-ground-cover:<draw>:<camp>`), never the gameplay RNG, so no blade
moved.

### Per preset, the real Forest camp (new player's yard)

From `camp-3d-ground-cover.spec.ts`, which pins it. Before: none of it.

| Preset | Low draw (clover / litter) | Tall draw (ferns / specks) | Triangles | Cap (200,000 x density) | Draws |
|---|---|---|---|---|---|
| software | 0 | 0 | 0 | 0 | 0 |
| low | 0 | 0 | 0 | 0 | 0 |
| medium | 6,000 (3,934 / 2,066) | 1,560 (1,242 / 318) | 118,800 | 120,000 | 2 |
| high | 8,500 (5,509 / 2,991) | 2,210 (1,746 / 464) | 168,300 | 170,000 | 2 |
| ultra | 10,000 (6,445 / 3,555) | 2,600 (2,072 / 528) | 198,000 | 200,000 | 2 |

The scatter takes about 0.2 s on this box at Medium and tens of
milliseconds more for each denser setting. Low and the software row take
nothing: they scatter nothing, read no wood, and never fetch the chunk.

Its own triangle budget is paid from the wild flowers', which #4824 cut
from 300,000 to 10,000 (`CAMP_3D.wildFlowers.triangleBudget`).

### Draw budget

`groundCoverDrawBudget` (its own config): +2 main at Full, none in the
shadow map, none in GTAO, nothing at Light. `camp-3d-scene.spec.ts` adds it
to `CAMP_3D.drawBudget` in the Forest's case. `CAMP_3D.worldCalls` is
unchanged.

## Every lever

All in `CAMP_GROUND_COVER` (`config/camp-ground-cover.config.ts`) unless
named.

| Lever | Now | What it moves |
|---|---|---|
| `CAMP_GROUND_COVER_ROWS.<camp>.on` | Forest only | Which camps grow it. A row that is off fetches nothing. |
| `fromDensity` | 0.5 | The lowest foliage density that draws any (Medium up). |
| `triangleBudget` | 200,000 | Its own triangle cap at Ultra, times the density at each setting. |
| `low.count`, `tall.count` | 10,000, 2,600 | Plants of each draw at Ultra. Triangles: 12 and 30 each. |
| `low.leaves/rows`, `tall.leaves/rows` | 3/3, 5/4 | The cards an instance has, and their rows. |
| `falloff.from/to` | 1, 6 | How far off the camp's edge it thins out to none. |
| `wood.from/step/reach` | 0.6, 0.5, 1.5 | Where the wood starts off the camp, its grid, its blur. |
| `sink` | 0.005 | How far a root sits under the drawn ground. |
| `clover.share/floor/patch` | 1, 0.25, 0.15 to -0.15 | How likely a point takes clover, the share it keeps out of short patches, and the lawn's patch noise it fills in over. |
| `clover.size/lift` | 0.035+0.03, 0.025+0.035 | Leaf length, stalk height. |
| `clover.tint/jitter/sway` | (0.86, 1.06, 0.92), 0.18, 0.25 | Color over the ground's grass, lightness spread, wind weight. |
| `litter.share/edge/offCamp` | 0.05, 0.3 to 0.62, 2.5 | How likely, over the wood field's range, how far off the camp. |
| `litter.size/colours/ground/jitter/sway` | 0.05+0.05, five browns, 0.25, 0.2, 0.08 | Leaf size, browns, how much of the ground's color, spread, wind. |
| `fern.share/band` | 0.5, rise 0.12 to 0.38, fall 0.7 to 0.92 | How likely, and the wood field's band ferns grow in. |
| `fern.size/tint/jitter/sway` | 0.14+0.16, (0.78, 0.98, 0.8), 0.16, 0.9 | Frond length, color, spread, wind. |
| `speck.share` | 0.35 | How likely a meadow point takes a speck (times the meadow's lushness). |
| `speck.size/lift/heads/jitter/sway` | 0.012+0.012, 0.09+0.12, white/yellow/blue, 0.12, 1.2 | Petal size, stem height, head colors, spread, wind. |
| `GROUND_COVER_MAX_SIZE/LIFT` | 0.32, 0.22 | What a size or lift byte's 255 is; raise with a bigger range. |
| Shared with the blades: `CAMP_3D.blades.wind`, `.fade`, `.back` | | The field wind, the distance fade, the back-light. |
| In the shader (`camp-3d-ground-cover.ts`) | | Each kind's rise, arch, curl, width and outline; `WIND_HEIGHT` 0.3. |

## Behavior (decided)

- The cover rides in the lawn's holder (`CampLazyLawn`): the blades' chunk
  answers the scene's lawn loader with `campLawn`, which asks for the
  cover's chunk where the camp's row is on and wraps both in
  `CampCoveredLawn`. So it loads with the lawn, never at Low or on the
  software row, and on a camp whose row is off nobody asks for it. A cover
  chunk that fails to arrive leaves the bare lawn.
- Its two meshes are children of the lawn's group (`camp-3d-grass`), beside
  the blades. They are not in `CampBladeGrass.meshes` or
  `CampBladeGrass.triangles`, and `Camp3dCounts.grass` stays the blades'
  count.
- `Camp3dCounts.groundCover` is optional: absent until the lawn lands, on a
  camp whose row is off and on one with no grass. That was forced by the
  camp chunk's gzip ceiling (below).
- The shared shader pieces moved to `camp-3d-field-shader.ts` instead of
  staying exported from `camp-3d-blade-grass.ts`: the blades' chunk asks for
  the cover's, and the cover importing the blades' module back would be an
  import cycle (`scripts/check-import-cycles.mjs` counts dynamic imports,
  and type imports against its ceiling of 111 files). For the same reason
  the ground sample type (`CampGroundSample`) lives in
  `camp-3d-lawn-height.ts`, and the cover reads the lawn and its ground
  through narrow interfaces of its own (`CampCoveredGrass`,
  `CampCoverGround`), which `CampBladeGrass` and `CampBladeGround` meet by
  their shape.
- "Where the lawn's patches are short" is read as the lawn's own shorter
  patches. The blades' short patches (`lawnPatch().short`) hardly reach the
  Forest camp's walked lawn, whose patch noise runs about -0.2 to 0.4, so
  clover keyed on them grew 180 plants at Ultra, almost all in the wood's
  edge.
- Litter lies on the tree bank too, which is not grass ground (the brief
  put it under the bank). Every other kind stands on grass ground.

## The camp chunk is at its ceiling

The brief expected about 2.3 KB of room in the camp chunk. `main`
(a3413afa9, and 0cc0fac5d after #4824 too) measured 179,187 B gzip against the 179,200 B ceiling
(`CAMP_3D.maxGzipBytes`, held at 175 KB at most by `camp-3d-chunk.spec.ts`):
13 B of room. A second lazy holder, a scene loader method and a numeric
count cost 194 B. What ships is the smallest wiring found, with the cover
decided in the blades' lazy chunk, which leaves 179,197 B: 3 B under.
To get there, `CampLazyLawn` lost its one-caller `land` method (inlined)
and a null check that could not fire.

The next ticket that adds a byte to the camp chunk will hit the ceiling.
Something eager has to go lazy first: the Snow's snowfall
(`camp-3d-snowfall.ts`, 2.7 KB raw) or the Cliff's cloud sea
(`camp-3d-clouds.ts`, 1 KB) are per-biome and the obvious candidates.

## Verification

From `apps/pmd-online/`, on the branch merged with `origin/main` (0cc0fac5d):

- `pnpm run test:dir src/app/features/home/view-3d src/app/shared/lib/three/shader-pow-base.spec.ts`:
  83 files, 1,615 tests green, the new `camp-3d-ground-cover.spec.ts` (19)
  and the chunk cap included.
- `pnpm run typecheck`: all five projects clean.
- `pnpm run lint` on a cold ESLint cache: exit 0, 0 errors, 142 warnings,
  none in a file this work touched; import cycles none at run time, 111
  type-only (the ceiling). `pnpm run lint:spelling` clean after this page.
- `pnpm run test` (the full unit suite, once): 1,655 files, 29,367 passed,
  17 skipped, exit 0.
- `node ../../scripts/fleet-e2e-bundle.mjs pmd-online` built (before the
  merge), with the ground cover its own chunk: 12,991 B raw, 5,169 B gzip,
  none of the blades' program in it.
- No e2e: left to CI.
- The capture run (above) wrote no picture: its first screenshot timed out.
  Two SwiftShader runs drew the camp with the cover's chunk landed and logged
  no shader error, which is weak evidence that its program compiles. The
  pictures are the real check, and they are still owed.
