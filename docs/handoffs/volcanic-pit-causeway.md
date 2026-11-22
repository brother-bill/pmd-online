# Volcanic Pit: the walker climbs the causeway onto the dais

Operator run 2026-11-22 (`e2e/tests/friend-area-collision.spec.ts:49`, after #1680): the walker
stopped at y 272 below the causeway instead of climbing onto Groudon's dais.

## What was blocking it

- **The spec's aim, not the causeway.** The causeway is 32px of gray stone between two rows of the
  dais's cream spikes: open from x 224 to 256 between y 248 and 272, and the spike cells either side
  (x 208 to 224 and x 256 to 272) are spikes in the painting (spike pixels reach x 216 to 219 and
  x 260 to 263). The walker's 16x16 feet box (x-8 to x+8, y to y+16) therefore fits only from
  x 232 to 248. `walkTo` calls a leg arrived within 20px, so the walk to "the foot of the causeway"
  from the east (x 376) stopped about 15px east of the line. The box then sat over the east spike
  cell, whose bottom edge is y 272, so the walker never climbed.
- **The dais itself had four closed cells.** Its glowing red seams (`800818`, `900000`, four specks
  of 8 to 26 px, under the eye and at the heart) were not among the dais region's colors, so each
  one closed an 8px cell in the middle of the stone: (232-256, 128-136), (264-280, 144-152) and
  (232-248, 160-168). A walker climbing on x 240 would have stopped at y 168.

## What changed

- `scripts/repaint-zone-collision.ts`: the Volcanic Pit dais region floods `800818` and `900000`
  too. Those two colors are painted nowhere else in the picture (checked pixel by pixel), so nothing
  outside the dais opens. `pnpm run repaint:zone-collision -- volcanic-pit` reproduced #1680's map
  byte for byte before the change. After it, the map is 37 rectangles (was 40).
- `public/maps/zone-volcanic-pit.json`: re-cut by that recipe. No open cell holds a lava color
  (every open pixel is one of the rock, causeway or dais colors; checked against the painting).
- `docs/review/friend-area-collision/volcanic-pit.png`: re-rendered; README row and note updated.
- `friend-area-collision.spec.ts` (unit): three dais-seam ground witnesses and one between the
  causeway's spikes, and a `Volcanic Pit: the causeway climbs onto the dais` block that pins the
  walkable x column at each y the browser walk uses, the climb up x 240 to the rim (y 96), and that
  a walker a box off the line stops at y 272. Five of these fail on the old map.
- `e2e/tests/friend-area-collision.spec.ts`: the walk to the causeway's foot arrives within 6px
  (`CAUSEWAY_AIM_PX`) and asserts it is within 8px of x 240. The climb must reach the dais's north
  rim (y under 120). Then the walker walks to the dais's heart (240, 150) before the west and north
  leans. West parks at x 192 (200 at the narrower top), north at y 136 (120).

## Walkable column of x (walker x, feet box x-8..x+8, y..y+16)

| walker y | open x through x 240 | why |
|---|---|---|
| 272 | 112 to 368 | the box is on the floor below the spikes |
| 271 to 233 | 232 to 248 | the box overlaps the causeway's 32px between the spikes |
| 240 | 232 to 248 | same |
| 232 | 184 to 296 | above the spikes, the rock either side of the causeway |
| 200 | 200 to 280 | the dais's foot |
| 168, 150 | 192 to 288 | across the dais |

## Behavior (decided)

- **The spikes beside the causeway stay solid.** They are painted there, and the cell grid already
  gives the causeway its whole 32px of stone. Pixel-tight spike colliders would widen the column by
  about 4px a side, but `authorMap` cuts whole 8px cells for every map, so the walk squares up
  instead.
- **The seams are dais, not lava.** They are a few px of dark red inside the gray stone, in colors
  the lava sea never uses, so they open with the dais.

## Verification

- `pnpm run lint`, `pnpm run typecheck`: pass.
- `pnpm run test:dir src/app/features/home/lib/camps src/app/shell/test-api/time-of-day-observation.spec.ts`:
  695 passed.
- Full `pnpm run test`: 1570 files, 26789 passed, 17 skipped, exit 0.
- Playwright cannot run in a fleet job. The operator runs `friend-area-collision.spec.ts` on screen.
