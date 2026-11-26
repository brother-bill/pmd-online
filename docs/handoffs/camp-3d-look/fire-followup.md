# 3D camp fires, the follow-up: a cluster stays warm at night, and the small flames by eye

Follow-up to [burning-pieces.md](burning-pieces.md) (#4865, PR 1877). Two
parts.

## 1. A cluster of fires stays warm at night

**The finding.** `--lit` packs every fire onto the free cells nearest the
leader. In the Forest the dressing's campfire and three placed ones stand
within three cells. Each has its own point light at the night's
`timeFactor` (2.2), and together, with the bloom, they lit the sand under
them close to white
([before](fire-followup/before/camp-3d-forest-lit-night-start.jpg)).

**The fix** (`campFireCrowd`, `camp-3d-fire-host.ts`, the camp chunk,
since the fire's light is the camp chunk's). Each draw, after the effects
chunk has moved every fire onto its wood:

- each fire counts itself and every fire within `CAMP_3D_VFX.fire.crowd.radius`
  (2 world units, four cells), each weighted from 1 at its own spot down to
  0 at the radius: its `crowd`;
- its light is `min(factor, cap × night factor / crowd)`, so no fire's light
  times its crowd passes `crowd.cap` (1.5) fires at the night's factor.

What does not change:

- **One fire**, at any hour (its crowd is 1).
- **Two fires two cells or more apart**, even at night (their crowd is 1.5
  or less, which is the cap).
- **Any cluster by day and at golden hour.** The cap is on the light, not
  on the count. A factor of 0.6 or 1 against the night's 2.2 is only capped
  past a crowd of 5.5 or 3.3, which the lit yard does not reach.

The packed four come down from about 2.7 night fires' worth of light on
each fire's ground to 1.5. The glow sprites are untouched.

**By eye** (the same `--lit --night` capture, High, SwiftShader, after
the change). Before, the sand round the four fires was a white disc
reaching to the house's step, and the fires' own flames washed out inside
it. After, the pool is warm orange, fading out at the sand's edge, and the
three campfires' flames and the torch read as flames again. The torches by
the house, the house and the forest are as they were.

The camp chunk grew 90 B gzip, from 176,337 B to 176,427 B,
against the unchanged 179,200 cap (`CAMP_3D.maxGzipBytes`),
and `camp-3d-chunk.spec.ts` passes.

Specs: `camp-3d-fire-crowd.spec.ts` covers one fire at every hour, two
apart at 2, 3, 6 and 12 cells, the packed four at night (held to the cap,
still above one fire's worth), the same four by day and at golden hour,
and the weight at half the radius. `camp-3d-props-fires.spec.ts` covers the
props' own fires: four packed campfires dim at night and burn as before by
day, and two far apart burn as before.

## 2. The small flames' rows, by eye

**The capture flag.** `scripts/capture-camp-3d-look.cjs` gained
`--piece=<id>[,<id>...]`. It stages one named piece per visit the way
`--lit` stages its yard (the 2D editor, the free cell nearest the leader,
a reload into 3D), then stands the walker a cell west of it, so `--near`
frames it. The candle brings a driftwood table to stand on
(`PIECE_STAGES`). Files carry `-piece-<id>`.

**What the stone lantern showed** (`--piece=lantern_stone --near --time=day`,
High, SwiftShader:
[before](fire-followup/before/camp-3d-forest-piece-lantern_stone-day-near.jpg)).
The flame stands in the lantern's drawn window at the right height
(`picture` 0.5 is the window's sill). It also stood 11 to 17 px (of 1080)
to the right of the window's middle. That offset came from `pictureNear`
(0.2): a flame pushed towards the lens projects further from the middle of
the screen, and this lantern stood right of it. The campfire's 0.2 was
sized for a flame 0.6 tall.

**The fix.** A row may carry its own `near`, and every lantern row and the
candle take their flame's height. That is twice what the card needs. A
lens-facing card leans back by the camera's elevation (about 30 degrees,
`CAMP_3D.camera.pitch` 1.04 rad from straight down), so its tip stands
half its height behind its base. The side shift drops to under half
(about 5 to 8 px at the nearest zoom). `camp-3d-props-fires.spec.ts` holds
each lantern row's `near` under the campfire's and above that lean.

**The model case cannot be seen in the game today.** No lantern, the
candle or the tiki torch is in the CDN's `models/manifest.json`, so the
library tries each tier with a HEAD first. The capture's debug run saw the
HEAD for `lantern_stone.desktop.glb` succeed and the GET land, and the
yard's model count rose. In the captured shot, though, the stone lantern
still stood as its picture. Every row's `lift` / `at` (the model case) is
therefore still the first guess from #4865.

## Not done, and why

- **Each lantern's and the candle's row was not checked by eye except the
  stone lantern's picture.** One SwiftShader shot at the nearest zoom took
  17 minutes on this box (boot and staging 2, the light 1, the screenshot 4,
  the zoom and settle the rest), and the job had 75 minutes. Twelve shots
  (six pieces, model and picture) are about three and a half hours. The
  flag is in place. The run is:

  ```bash
  node ../../scripts/fleet-e2e-bundle.mjs pmd-online && pnpm run e2e:serve &
  CAMP_LOOK_WAIT_MS=1500000 node scripts/capture-camp-3d-look.cjs http://localhost:4201 <out> forest \
    --piece=lantern_stone,lantern_paper,iron_lantern,guild_lantern,festival_lantern_stand,candle --near --time=day
  # and again with --pictures
  ```

  Any correction is one number in `CAMP_3D_PIECE_FLAMES.rows`.
- **Why the stone lantern's model did not stand in the capture** was not
  found (see above). It could be the model arriving after the shot's frames
  were frozen, or a fit refusal. The next look should read
  `camp3d.state().counts.models` beside the shot.

## Behavior (decided)

- The cap is on summed LIGHT (a fire's factor times its crowd), not on a
  count of fires, so the hour decides when it bites: at night only, for any
  cluster the yard can hold today.
- Cap 1.5 night fires, radius four cells. Two fires side by side dim a
  little at night (to 86%), and two cells apart not at all.
- Only the point lights are capped. The glow sprites and the flames are
  untouched.

## Pictures

<!-- table:fire-followup -->

| Shot | Before | After |
|---|---|---|
| Forest, lit yard (four fires), night | [before](fire-followup/before/camp-3d-forest-lit-night-start.jpg) | [after](fire-followup/after/camp-3d-forest-lit-night-start.jpg) |
| Stone lantern, picture, near, day | [before](fire-followup/before/camp-3d-forest-piece-lantern_stone-day-near.jpg) | not taken (its row is unchanged; see "Not done") |
| Stone lantern, model, near, day | [before](fire-followup/before/camp-3d-forest-piece-lantern_stone-model-day-near.jpg) (no flame) | [after](fire-followup/after/camp-3d-forest-piece-lantern_stone-model-day-near.jpg) (the flame in the window, on its sill, a few px right of its middle) |

## Checks

From `apps/pmd-online/`:

- `pnpm run typecheck`: clean.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: 46 files, 1126
  tests, all green on a quiet box. While a SwiftShader capture ran beside
  it, two untouched specs (`camp-3d-ground-cover`, `camp-3d-scene`) timed
  out at 5 s, on a different test each run. Both passed on their own and
  in the quiet full run.
- The full `pnpm run test` was not run in this job.
- eslint (`--no-cache`) on the changed files: 0 errors.
- `pnpm run lint:spelling`: clean.

## 3. The lantern and candle rows by eye (the lantern rows ticket, 2026-11-25)

**What the stone lantern's model showed** (`--piece=lantern_stone --near
--time=day`, High, SwiftShader, the row as #4911 left it:
[before](fire-followup/before/camp-3d-forest-piece-lantern_stone-model-day-near.jpg)).
The model stands in the capture now (`models` 8 beside the shot). Its
flame did not show at all. Every lantern model is a solid Tripo mesh with
its window, glass or paper painted on, and the row stood the flame at the
lamp's middle, inside the stone, where the depth test hid it.

**How the rows were found.** One in-game shot costs about 26 minutes here
and the job had 75, so the rows were measured off the art and then
previewed offline:

- each model's `desktop` GLB rendered front and side with a line every 10%
  of its height (the window, the glass and the wick read straight off it);
- each picture's sprite (`objects/<key>.png`) blown up pixel by pixel, the
  card spanning the whole image (the stone lantern's window sill came out
  at 0.5, the share #4911 found by eye, which is the check on the method);
- a three.js preview of each model at its registry height, the camp's
  pitch (1.04) and the three camera stops (-0.4, 0, 0.4), with the small
  flame's own card math (`mv += (x, y, near)` in view space) and the depth
  test, so a flame inside the mesh disappears there as it does in the
  game. The old stone row reproduced the in-game miss exactly; every new
  row shows its flame in the window, the glass or on the wick at all
  three stops.

**The fix.**

- On a MODEL, a row's `near` now applies too (`campFlameAnchor` returns
  `row.near ?? 0`), and each lantern's `at` z stands the base on the lamp's
  front face. The campfire rows carry no `near`, so they are unchanged.
- A row may carry `pictureAt`: a share of the card's width, along the card
  (its own +x, so it turns with the card), for a lamp drawn off the
  picture's middle.

| Row | Model `lift`, `at` | Picture, `pictureAt` | What it is |
|---|---|---|---|
| `lantern_stone` | 0.5 → 0.52, [0, 0] → [0, 0.3] | 0.5 | the window's sill, on the window's face |
| `lantern_paper` | 0.4 → 0.46, [0, 0] → [0, 0.45] | 0.4 → 0.42 | the glow's core, on the paper's front |
| `iron_lantern` | 0.3 → 0.31, [0, 0] → [0.17, 0.38] | 0.3 → 0.26, 0.15 | the lantern hangs right of the post |
| `guild_lantern` | 0.65 → 0.52, [0, 0] → [0, 0.35] | 0.65 → 0.5 | the face panel's lower half, not its top trim |
| `festival_lantern_stand` | 0.45 → 0.44, [0, 0] → [-0.18, 0.36] | 0.45 → 0.4, -0.19 | the lantern hangs left of the post |
| `candle` | 0.85 → 0.71, [0, 0] → [-0.11, 0] | 0.75 → 0.74, -0.1 | the wick, left of the dish's handle |

With `at` [0, 0] the iron lantern's and the festival stand's flames stood
in the air between the post and the lamp on both the model and the
picture, and the candle's floated in the middle of the model's painted
flame, above the wick.

Specs (`camp-3d-props-fires.spec.ts`): the model anchor takes the row's
`near`, a `pictureAt` row moves along the card at a turned camera stop
too, and every lantern row stands on its front face (z 0.3 to 0.5), the
candle on its open wick.

## Not done in this job, and why

- **Only one piece was checked in the game after the change**: the stone
  lantern's model, where the flame now stands in the window on its sill.
  A picture shot of the stone lantern was started and stopped to make
  room for it (its picture row is unchanged since #4911). Every other row is from the art
  and the offline preview. The run for the rest is the one above, one
  piece at a time, model and `--pictures`.
- The preview is not the game's light or post: it shows where the flame
  stands against the mesh, not how it reads at night or with bloom.

## Behavior (decided), the lantern rows

- A lantern's flame on its model stands on the lamp's front face, in front
  of the painted window, rather than inside the mesh. At the side camera
  stops (0.4 rad) it is still over the window in the preview.
- The model takes the row's `near` as the picture does, rather than a
  second number per row.
- The guild lantern has no wick drawn, only a lit face panel: its flame
  stands at the panel's lower half on both the model and the picture.

## Checks (the lantern rows)

From `apps/pmd-online/`:

- `pnpm run typecheck`: exit 0.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: 46 files, 1160
  tests, all green.
- `eslint --no-cache` on the four changed files: 0 problems.
- `pnpm run lint:spelling`: clean.
- The full `pnpm run test` was not run in this job.
- `CAMP_3D.maxGzipBytes` is unchanged. The change is in the effects chunk
  (`camp-3d-piece-flames.ts`) and the config it reads, and
  `camp-3d-chunk.spec.ts` passed in the camp run above.
