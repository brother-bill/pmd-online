# 3D camps: the shared systems against the models (#4819)

Parent #4819, the camp-wide fidelity pass, on the Forest as the reference.
It brings the ground's near detail, the blade grass and the ground cover's
tufts, the foliage palette and rim, and the sky and fog in step with the
yard and scenery models. The numbers are the material audit's
(`docs/review/3d-look/model-materials.md` and `.json`). Each biome's own
rows (`camp-biome.config.ts`) are the next ticket's. The design record is
doc 67 §14.11.

**Not for auto-land: the owner approves the pictures** ("Pictures", below).
They are SwiftShader pictures from the fleet box, not a GPU.

## What changed

- **The ground's near detail** (`camp-3d-ground.ts`,
  `CAMP_3D.groundDetail`). The audit puts the ground's color at 4 samples
  a unit beside models at 360 px a unit and up, so the models stood crisp
  on a ground that went soft a few px from the lens. A third grain octave,
  the grit, at 22 cells a unit (6 to 9 px a cell at the start distance),
  now runs on every tier: Low and the software row, which grow no lawn,
  see the most of it. It fades out wherever a cell falls under `gritPx` (3)
  px, so it never shimmers. Bare ground raises a few lighter pebbles where
  it peaks. The grain now moves the color's saturation about the vertex
  blend's (`chroma`), as a painted texture's does, not only its
  brightness.
- **The Forest's tree palettes** (`OAK_PALETTES`, `CONIFER_PALETTES`) and
  **the fern** (`fern()`). Measured the audit's way (mean sRGB luminance,
  mean HSV saturation, the leaf cutout's gray in), the canopies were
  lighter and grayer than every leafy model in the Forest
  (`scenery_conifer_a`, `_conifer_c`, `_pine_small`, `_bush_round`,
  `_bush_leafy`, `_fern`, `_grass_clump`, `_flower_bush`: luminance 0.22 to
  0.39, saturation 0.49 to 0.86).

  | plant | luminance before → after | saturation before → after |
  |---|---|---|
  | oaks (4) | 0.36–0.44 → 0.29–0.35 | 0.50–0.59 → 0.60–0.70 |
  | conifers (4) | 0.38–0.47 → 0.29–0.36 | 0.44–0.53 → 0.58–0.72 |
  | fern | 0.59 → 0.35 | 0.42 → 0.66 |
  | bushes (3), shrubs (3) | 0.28–0.37, unchanged | 0.54–0.63, unchanged |

  Each hex is the old one with its chroma about its luminance raised (oaks
  × 1.22, conifers × 1.42) and its value lowered (× 0.80, × 0.76), so every
  hue and each palette's dark-to-light order stay.
  `camp-3d-foliage-albedo.spec.ts` reads the audit's JSON, takes the band
  from those eight models, and holds every canopy, bush, shrub and fern
  inside it (it fails on the old palettes: oak 0 at 0.426).
- **The blades' shading** (`CAMP_3D.blades`: `rootSat` 0.6 → 0.85,
  `rootDark` 0.78 → 0.74, `tipLight` 1.35 → 1.2, `tipWarm`'s blue 0.82 →
  0.72). The root's graying and the tip's wash took a blade's mean
  saturation to 0.49–0.52, under both the ground grass it grows from
  (0.61–0.65) and the grass models (`scenery_grass_clump` 0.75). Now
  0.63–0.66, at the same luminance (± 0.02). The ground cover's clover and
  ferns take the ground's grass, which is unchanged.
- **The foliage rim** (`camp-3d-materials.ts`'s `RIM_FRAGMENT`,
  `CAMP_3D.look.rimFront`). It was light added on every silhouette whatever
  side the key stood on, and in shade: the night's blue conifers glowed,
  and no model beside a tree shows anything like it. It is now a back
  light, as the blades' is: whole with the sun or moon behind the plant
  from the lens, `rimFront` (0.4) of it in front, and dimmed by the share
  of the key the shadow map lets through. At the camp's camera that is
  about 0.7 of the old rim at golden hour (the low sun behind the wood),
  0.45 by day and 0.4 under the moon. The lake sets its rim to black, so
  its tufts are untouched.
- **`scripts/capture-camp-3d-look.cjs`** gained `--preset=<high|low|auto>`
  (`auto` is the software row under SwiftShader) and `--size=WxH`.

## Behavior (decided)

- **The ground's luminance is kept.** The ticket names the audit's density
  and saturation numbers, and no model is ground. The ground's grasses
  already sit in the models' saturation band (0.65 and 0.61), so they keep
  their colors. A first pass that raised them to 0.71 and 0.69 made the
  bright band where the lawn thins into the yard's dirt more lime, and was
  taken back. What darkens the yard pieces against the ground is doc 79's
  rank 1 (the toe) and the furniture albedo (#4820), not this pass.
- **The trees move in luminance as well as saturation,** because they have
  twins among the models: a procedural conifer stands beside
  `scenery_conifer_a`, and in the farthest zoom it read as a lime cone
  beside a dark green one.
- **Sky and fog: measured, not changed.** The camera's pitch keeps the
  horizon out of every framing, start and farthest zoom, so the sky reaches
  the picture only in the pond's reflection. The fog starts at
  `min(26, draw × 0.42)` times the hour's `near`: 26 units at High, 18.9 at
  Low and the software row (16 at their golden hour). From the farthest
  zoom the north bank's hero models stand about 24 units off, so the fog
  reaches them only on Low and the software row, and there it fogs the
  models and the procedural plants through the same chunk. There is no gap
  to close against the models; their colors are the biome rows' and
  `camp-3d-atmosphere.config.ts`'s, for the next ticket.
- **The bushes and shrubs keep theirs:** #4818's look review already put
  them in the band.

## Cost

- No draw call, program or pass was added: `drawBudget` and
  `camp-3d-scene.spec.ts` are unchanged and green.
- The ground's fragment takes one more value-noise tap near the lens, on
  every tier. The foliage rim takes a dot product and a divide.
- `camp-3d-chunk.spec.ts` is green: the camp's chunk stays under its 175 KB
  cap, which was not raised.

## Pictures

The Forest, a new player's yard, the camera's start distance, 1280×720
under SwiftShader on the fleet box (4 CPUs, heavily loaded: 8 to 20
minutes a shot). Before is `main` at d376e5d58, after is this branch, each
an e2e build served apart (`--preset`, `--size`, the frozen film clock, so
the wind and the fire stand at the same instant in both). Each pair is
before on the left, after on the right, in [`fidelity/`](fidelity/).

| preset | day | night |
|---|---|---|
| High | ![High, day](fidelity/camp-3d-forest-day-start-before-after.jpg) | ![High, night](fidelity/camp-3d-forest-night-start-before-after.jpg) |
| Low | ![Low, day](fidelity/camp-3d-forest-low-day-start-before-after.jpg) | not taken |
| software row | not taken | not taken |

**Not taken, by the owner's direction (2026-11-26: stop capturing; a
software-rendered pair costs about 30 minutes and the look is not to be
judged by screenshot sweeps):** the Low night pair, the software row at
day and night, and every golden-hour and far shot. A "before" software-row
day shot was taken but has no "after" to pair with, so it is not
committed. The Low and Medium benches were not run either: the box was
shared by two capture runs and the unit suite throughout, so a frame rate
taken there would not be a reading. No draw, program or pass was added
(Cost, above), so the benches owe nothing new beyond the ground's one
noise tap; a GPU bench is still owed.

What to look at:

- **The yard's dirt** carries grit and a varied color under the models,
  where it was a smooth wash. The pebbles lift the dirt a little; their
  share (`groundDetail.grit.pebbles`, 0.09, halved at review from 0.18) is the lever if a GPU set reads
  them as too bright.
- **On Low** (and the software row), which grow no lawn, the grass
  ground itself now carries the grit, where it was one flat green.
- **The lawn** is greener and less washed at the tips.
- **The trees**: the procedural conifer at the top left sits darker,
  beside the dark model conifers, where it read lime.
- **At night** the moonlit conifers no longer glow at every edge (the
  rim), and the dirt round the fire reads grayer under the moon.

Retake on a GPU:

```bash
node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> forest --gpu --time=day
node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> forest --gpu --time=night
node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> forest --gpu --preset=low --time=day
```


## Checks

- `pnpm run test:dir src/app/features/home/view-3d/camp`: 49 files, 1,180
  tests, green.
- `pnpm run lint` and `pnpm run typecheck`: green. `pnpm run lint:spelling`
  after this note: green.
- `pnpm run test`, once: 1,679 of 1,690 files green. The other 11 failed on
  25 tests, each at Vitest's 5 s timeout (6 to 12 s), while two
  SwiftShader capture runs shared the box. Run alone straight after with
  `pnpm run test:dir`, all 11 files pass (1,091 tests). None asserted
  anything this branch changed.
- e2e: not run here (owner, 2026-11-26). The fleet guard runs
  `camp-3d-default.spec.ts` and `base-camps.spec.ts`.
