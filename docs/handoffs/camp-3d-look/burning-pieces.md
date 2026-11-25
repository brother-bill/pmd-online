# 3D camps: every placed fire burns, and every flame stands on its wood

Two parts, the owner's finding first.

## 1. The owner's finding (2026-11-24): the Forest's flame stood off its wood

**The cause.** A fire was anchored on its model SLOT: the middle of the
piece's footprint, on the ground, plus `CAMP_3D_VFX.fire.baseLift`. That is
not where the wood is drawn:

- **While the piece's picture stands for its model** (a model miss, or the
  model still on its way; the `after-flame/` captures had `models: 0`), the
  picture is an upright card standing on the footprint's FRONT line and
  turned to the camera about its feet, with the logs drawn about a third of
  the way up it. The flame stood half a cell BEHIND that card and below its
  logs. From the pitched camera it rose off the pit's back rim, and to one
  side of it at every azimuth but square-on (the start camera is turned, so
  "behind and to the right"). Plainest by day, when the glow and bloom are
  weakest.
- **With the model standing**, the slot's middle is the model's middle, but
  the base sat on the ground inside the stone ring, so the front logs hid
  the flame's root and it read as standing behind the wood
  (`before-burning-pieces/camp-3d-forest-at-fire-day-near.jpg`).

**The fix** (`campFlameAnchor`, `camp-3d-piece-flames.ts`, in the effects
chunk). Each draw, every fire and small flame stands on what is drawn:

- on a **model**: its bounding box's middle, at the row's `lift` of its
  height (plus the row's `at` nudge);
- on a **picture**: the card's own pivot, which no camera turn moves, at the
  row's `picture` share of its height, and `pictureNear` (0.2) towards the
  lens in view space (a new `uNear` uniform on the flame), so the flame is
  in front of the card's back logs rather than inside them.

A `CampFire` is moved there whole: light, glow, flame, embers and smoke.
At Low and on the software row the chunk never loads, so the glow stays
where it stood before (no flame is drawn there anyway).

Specs (`camp-3d-props-fires.spec.ts`): the picture anchor sits on the
card's axis at its share up it and does not move at any of five azimuths;
projected through a pitched camera at each of those stops it lands on the
drawn logs' point to 1e-6, where the old anchor drifted more than half a
tongue's width off; the model anchor is the box's middle at `lift`, with no
nudge.

## 2. Every placed fire burns

- **`campfire` and `campfire_set` burn as `CampFire`**, as the explorer set
  does (`CAMP_3D_LIGHTS.campFirePieces` now names all three). Their light is
  the fire's own, and the pool light is skipped (`Camp3dLights.handOut`).
- **Torches, lanterns and the candle show a small flame**
  (`CAMP_3D_PIECE_FLAMES.rows`: `beach_tiki_torch` a torch's two tongues;
  `lantern_stone`, `lantern_paper`, `iron_lantern`, `guild_lantern`,
  `festival_lantern_stand` and `candle` a lantern's one). No point light of
  their own. Height and brightness breathe by `furnitureLightFlicker` on the
  piece's instance id and the same clock as the lamp pool's light, read and
  never written.
- **One instanced draw** for every small flame in the yard
  (`CampPieceFlames`, an `InstancedBufferGeometry` of two cards an
  instance; a lantern's flanking card has no width). The fragment shader is
  the campfire flame's own (`flameFragment`), its shape uniforms turned into
  per-instance varyings. `CAMP_3D_VFX.drawBudget.pieceFlames` is 1 at Full
  and 0 at Light.
- **Time** is the camp's step seconds. Reduced motion holds the clock at 0
  and the flicker at 1. Low and the software row draw no flame and fetch no
  chunk. The effects chunk is now also asked for when a flickering lamp
  stands with no fire.
- **No flame:** `spooky_cauldron`, `spooky_ghost_lamp`, and the indoor-only
  `fireplace`.
- **Chunk:** all the new code is in the effects chunk; the camp chunk grew
  112 B gzip (178,831 of 179,200; the cap is unchanged).
- `camp-3d-props.spec.ts` was not edited (another job holds it); the new
  specs are in `camp-3d-props-fires.spec.ts`. The scene spec's lit-yard
  light count now expects two fires (the placed campfire burns).

## Behavior (decided)

- A flame on a picture stands 0.2 units towards the lens (`pictureNear`).
  Inside the card's plane, the flame card (which leans back with the camera's
  pitch) went behind the picture's back logs.
- Small flames burn day and night, as the campfire does; their LIGHT still
  follows the hour through the pool.
- The table's `lift`, `at` and `picture` values are first guesses read off
  the models' and pictures' proportions. The lit captures at the start
  distance show the tiki torch's flame on its head and the three campfires
  on their wood, but a small flame is a few pixels at that distance. Each
  lantern's and the candle's row still wants a close look at High, and any
  correction is one number in `CAMP_3D_PIECE_FLAMES.rows`.

## Pictures (High, SwiftShader, frozen film clock)

`scripts/capture-camp-3d-look.cjs` gained `--near` (the nearest zoom),
`--at=fire` (the walker beside the camp's own campfire), `--turn=<n>` (the
camera turned n stops) and `--pictures` (every model file refused, so the
pieces stand as their pictures: the owner's case).

<!-- table:burning-pieces -->

| Shot | Before | After |
|---|---|---|
| Forest campfire, model, near, day | [before](before-burning-pieces/camp-3d-forest-at-fire-day-near.jpg) | [after](after-burning-pieces/camp-3d-forest-at-fire-day-near.jpg) |
| Forest campfire, picture, near, day | [the owner's](after-flame/camp-3d-forest-day-start.jpg) | [after](after-burning-pieces/camp-3d-forest-at-fire-pictures-day-near.jpg) |
| Forest, lit yard, day / golden / night | | [day](after-burning-pieces/camp-3d-forest-lit-day-start.jpg), [golden](after-burning-pieces/camp-3d-forest-lit-golden-start.jpg), [night](after-burning-pieces/camp-3d-forest-lit-night-start.jpg) |
| Spring, lit yard, day / golden / night | | [day](after-burning-pieces/camp-3d-spring-lit-day-start.jpg), [golden](after-burning-pieces/camp-3d-spring-lit-golden-start.jpg), [night](after-burning-pieces/camp-3d-spring-lit-night-start.jpg) |

Counts per shot are in `after-burning-pieces/counts.json`. The lit Forest
also has its own campfire, so it shows four fires (`fires=4`), and the
Spring three. Neither camp could place the stone, paper or iron lantern
(the tier-1 yard had no free cell left), so the tiki torch is the one small
flame these shots show. The lanterns' and the candle's flames are covered
by the unit specs only, and their table rows have not been checked by eye.

**For the owner: four fires at night wash the sand near-white.** The
`--lit` staging packs every piece onto the free cells nearest the leader,
so in the Forest the dressing's campfire and three placed ones stand within
three cells. Each has its own light at the night's `timeFactor` (2.2), and
together, with the bloom, they light the ground under them close to white
(`camp-3d-forest-lit-night-start.jpg`). One or two fires apart read as
before. If a cluster like that should stay warm, the lever is the fire's
night `timeFactor` or a cap on the fires' lights near one another; this
ticket leaves both alone.

## Checks

From `apps/pmd-online/`, on the branch merged with `origin/main`:

- `pnpm run lint`: 0 errors (the warnings are the existing `no-fixed-type`
  ones).
- `pnpm run typecheck`: clean.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: green, apart from
  5 s timeouts while two SwiftShader captures loaded the box. Each of those
  files passed when run again on a quiet box.
- `pnpm run test`: 1668 of 1673 files passed. The other 5 files failed only
  on `Test timed out in 5000ms`, with the captures running beside the suite:
  `colosseum-sim`, `terrain-station-reach`, `camp-3d-ground-cover`,
  `district-lane-reach` and `ui-scale.config`. Run again on their own, all
  394 of their tests passed.
- The camp chunk measures 178,831 B gzip against its 179,200 cap, and
  `camp-3d-chunk.spec.ts` passes.
