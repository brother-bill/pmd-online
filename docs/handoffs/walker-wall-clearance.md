# 3D base: the walker never clips into the house, outside or in

Fleet job 6612, 2026-11-22. Owner playtest 2026-11-21: in the 3D camp the
walker walked through the door into the house before the prompt, and
indoors part of the sprite went through the top wall, "regardless of
pokemon size".

## The causes

1. **Outside, the model stood half in front of its door.** Every structure
   model is a unit cube centered on its origin (`models:tiers`), and the camp
   stood that center on the door point. The plain house's front wall was
   about 47 px (three cells) south of the doorway. The 2D body, which stops on
   the door's band, was inside it.
2. **Inside and out, the billboard sorted flat.** A billboard's whole card has
   one depth, the view plane's at its feet. The view plane leans back with the
   camera's pitch, so a tall sprite's head sorted as if it stood a body's
   height behind its feet. A wall behind the feet (the room's back wall, the
   house's front) then covered the head.
3. **Side walls.** The 2D body is 16 px for every species, so a wide sprite on
   the edge column was drawn half inside the left (or low right) wall.

## What changed

- **Measured footprints.** `scripts/measure-house-models.ts`
  (`pnpm run measure:house-models -- --write`) reads every structure model's
  three tiers off the CDN and writes
  `features/home/config/house-model-bounds.generated.ts`: half extents in x and
  z, the widest tier. `features/home/lib/house-model-footprint.ts` turns them
  into 2D px (`houseModelFootprintPx`) and a world setback
  (`houseModelSetbackWorld`).
- **Front on the door line.** The camp (`Camp3dProps`) and the room's yard pane
  (`Home3dRoom.askHouse`) stand the model's origin `setback` behind the door, so
  its front face is on the line the 2D art's feet stand on. The setbacks ride
  the facts (`Home3dYardHouse.modelSetbacks`), so the 3D chunks carry no table.
- **The collider is the model's ground.** `houseColliderBoxes` returns one box,
  the model's width on its middle column, from the door line back by its depth.
  There is no door-gap band, so the walker stops on the doorstep, where the
  door's prompt fires. The plot asks the model the camp will stand
  (`camp3dHouseModelId`, the owner's own structure first). A structure with no
  measured model keeps the old foot box.
- **Fitted to tight camps.** On the Garden (one 88 px path past the house) and
  Spring (the road sign just behind the house), a full-size model cuts a route.
  `fitHouseModel` picks the largest of `BALANCE.plotPropColliders.houseFitScales`
  (1 down to 0.6) that keeps every route open, reading the map and its own
  walk-ups but never the yard or pickups. The plot memoizes it per camp,
  structure and door (`PlotScene.fittedHouse`). The camp's view stands the
  model at that `modelScale`. Forest and the wide camps stay at 1.
- **Upright depth.** `BILLBOARD_VERTEX`'s `uUpright` (opt-in,
  `BillboardView.upright`, `PMD_BILLBOARD_SET_FRONT`): each corner's depth is
  where its sight line meets an upright plane through the nudged feet facing
  the set's front, taken only where that is nearer. The bottom keeps the flat
  depth, and no pixel is farther than before. Whatever stands behind the feet
  can't cover the sprite, and whatever stands in front still does. The room
  and the camp opt in; the lake does not. A CPU twin for specs is
  `pmd-billboard-depth-twin.ts`.
- **Side walls.** `PmdSpriteSheets` reads each animation's widest opaque reach
  either side of the feet (`opaqueHalfWidths`, `opaqueHalfTexels`).
  `home3dActorInsideWalls` draws an actor's feet just far enough in that its
  whole drawn body stays `HOME_3D.wallClearance` inside both side walls, and
  its contact shadow follows. A body wider than the room stands in its middle.
  A seated actor keeps its seat.
- **Probes.** `__pmdTestApi.home3d.walkerClearance()` and
  `__pmdTestApi.camp3d.walkerClearance()` hand over raw geometry: walls or the
  house's box, and each body's feet, reach, depth z and upright flag.
  `e2e/helpers/wall-clearance.ts` judges it.
- **Chunk budgets.** The fix paid for itself: full-line GLSL comments in the
  chunk's shader strings (billboard, water, particles, outline, snowfall,
  ground, light column) moved to JS comments beside their strings. Both
  budgets hold unchanged (camp 175 KB, home 164 KB).

## Behavior (decided)

- The collider follows the model, never the other way round. Where the full
  model would cut a route, the model is drawn smaller rather than walked
  through.
- The old foot box with its door gap stays only as the fallback for a
  structure with no measured model (none today).
- The side-wall clamp is draw-side only. The 2D body stays 16 px for every
  species, so 2D play and routes don't change. A large Pokémon near a side
  wall is drawn up to its half width inward of its body.
- A seated actor is never moved off its seat by the clamp.
- The room's yard pane stands the model at full size (its scene's map is the
  room, not the camp), with the same front-on-the-door-line setback.

## Verification

- Unit specs added or updated: `plot-prop-colliders.spec.ts` (the model ground,
  the fit on every pilot camp, a full yard on every camp with every structure),
  `pmd-billboard.spec.ts` (upright depth against a wall for small, medium and
  largest bodies at every azimuth stop and distance, and the flat card shown
  to fail), `pmd-billboard-math.spec.ts` (`opaqueHalfWidths`),
  `home-3d-actors.spec.ts` (the clamp), `camp-3d-props.spec.ts`,
  `home-3d-lot.spec.ts`, `plot.scene.spec.ts`, `camp-pickups.config.spec.ts`.
  The reach harness (`campSolidBoxes`) now floods with each structure at its
  fitted size.
- `e2e/tests/walker-wall-clearance.spec.ts` (new) could not be run here:
  Playwright is refused in fleet jobs. For the same reason no screenshots are
  attached; `docs/review/walker-wall-clearance/README.md` says how to take
  them.

## Follow-ups

- Screenshots at 2560x1440 and 390x844 from a live-CDN e2e run.
- The camp chunk is within a few hundred bytes of its 175 KB ceiling again.
  The view's test probe is test-only code shipped in the chunk, and would be
  the next thing to move out.
