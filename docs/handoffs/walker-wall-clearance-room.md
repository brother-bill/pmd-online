# Walker wall clearance: the room test reaches the room, and the room holds every size

The operator's run of `e2e/tests/walker-wall-clearance.spec.ts` on main
(2026-11-22, after #1686) failed its room test at line 86:
`__pmdTestApi.openPlotHouse()` stayed false for 60 s.

## Why `openPlotHouse` was false

`openPlotHouse` (`shell/test-api/test-api.service.ts`) calls
`openDebugInterior()` on the CURRENT scene, and only `PlotScene` (and
`HomeRoomScene`, which extends it) has that method. The fixture's warm
reset leaves every test standing in the square (`HubWorldScene`), so the
call returned `?? false` forever. There was a second problem behind the
first: a reset save is at tier 0, the tent, which has no room, so even
from the plot the call is false. Every other spec that enters the room
(`home-3d`, `home-back-room`, `furniture-anchoring`) first runs
`setHomeTier(1)` and `openPlot()`. The function exists under that name; no
camp purchase or story beat is needed.

## What changed

- **The spec** (`e2e/tests/walker-wall-clearance.spec.ts`): the room test
  now enters the house the way `home-3d.spec.ts` does. It runs
  `setHomeTier(1)` and `openPlot()`, waits for `PlotScene` with a walker,
  polls `openPlotHouse()` to true, and asserts `HomeRoomScene`.
- **The room** (`features/home/view-3d/home/`): a body wider than the
  floor is drawn one whole integer scale smaller, so it can never reach
  into both walls. `home3dRoomBodyWidth(shell)` gives the floor width
  between the side walls' faces, `wallClearance` inside each.
  `home3dScaleWithin` picks the largest whole scale that fits.
  `home3dUpdateWithin` (`Home3dScene.drawActor` calls it) redraws the
  billboard with the texel size at which its own `integerTexelScale`
  rounding lands exactly on that scale. Before this change, such a body
  stood centered and still overlapped both walls.
- **Unit coverage**: `home-3d-wall-clearance.spec.ts` (new) checks every
  room of every tier from `BALANCE.homeRoomsByTier`. It takes the 2D walk
  bounds' extreme feet and the roster's real frames from
  `sprite-frame-sizes.json`: the narrowest Walk (24 px), the widest
  Walk/Idle (0799, 120×88) and the widest frame of any animation (0384,
  176×184). It runs them through the real `PmdBillboard` and the room's
  stage camera at distances 2.5 to 14 on 480, 1080 and 1688 px buffers,
  with the camera centered and following. It also checks that without the
  cap, the widest frame does overlap the cabin's walls.

## The indoor rule, checked from code

- **Back wall (the top edge, not the feet):** at the top of the walk the
  feet stand exactly ON the wall's face (`sprite.y` is the 16 px feet
  box's top, held to row 1 by `roomWalkBounds`, so the anchor z equals
  `shell.wallZ`). The card sorts on an upright plane through the feet,
  nudged `PMD_BILLBOARD_DEPTH_NUDGE` (0.35) toward the camera, so every
  pixel up to the top edge sorts in front of the face, whatever the
  sprite's height. That margin is 0.290 to 0.311 world units at this
  camera, for every tier and size. The left and right walls do not
  occlude either: they lie wholly outside the faces, the camera stands
  between them, and the clamp keeps the drawn width inside.
- **Side walls (width, not feet):** `home3dActorInsideWalls` clamps by
  `drawnHalfWidths`, the opaque texels at the drawn scale. It was never a
  feet-only clamp. The cap above covers the one case the clamp could not
  hold.

Per tier (world units; one cell is 0.5; `wallClearance` 0.02):

| tier | room | side faces x | back face z | 2D feet x | width cap |
|---|---|---|---|---|---|
| 0 | tent | no room | | | |
| 1 | main 8×6 | ±2.0 | -1.0 | ±1.75 | 3.96 |
| 2 | main 12×8 | ±3.0 | -1.5 | ±2.75 | 5.96 |
| 3, 4 | main 12×8 | ±3.0 | -1.5 | ±2.75 | 5.96 |
| 3, 4 | back 8×6 | ±2.0 | -1.0 | ±1.75 | 3.96 |

Where the clamp puts the feet in 3D, at the starting zoom on a 1080 px
buffer, and the farthest zoom on a 480 px pane:

| body | 8-wide rooms | 12-wide rooms |
|---|---|---|
| 24 px Walk | ±1.614 (±1.701) | ±2.631 (±2.691) |
| 120 px Walk | ±0.209 (±0.592) | ±1.061 (±1.547) |
| 176 px attack frame | ±0.125, scale 7 → 5 (0, scale 1) | ±0.200 (±0.885) |

The body's outer edge then sits at ±1.980 (8 wide) or ±2.980 (12 wide).

## Behavior (decided)

- The cap is in the home room, not in `PmdBillboard`. The shared
  billboard is bundled into the camp's lazy chunk, which measured
  179,185 B gzip against a hard 175 KB (179,200 B) ceiling that
  `camp-3d-chunk.spec.ts` forbids raising. An in-class cap cost about
  47 B. The room-side redraw costs the camp chunk nothing, and only a
  body wider than the floor pays for the second `update`.
- A body is never drawn below 1 px a texel. Pixel art at a fractional
  scale would break D7. So the one remaining overlap is the 176-texel
  WHOLE attack frame in an 8-wide room, on a 480 px pane at the farthest
  zoom. There it is centered and reaches 0.035 world units (about 1.5
  screen px) past each face. The spec pins that this is the only such
  case. Real bodies are measured by opaque texels, which are narrower
  than whole frames, so in play it is likely never reached.
- The clamp reads last frame's reach. After a stop, the first frames can
  be a few hundredths off near a close camera, and they settle within a
  second, which is what the e2e probe reads after `leanInto`. The unit
  spec checks the settled state.

## Not verified here

Playwright cannot run in a fleet job. The operator runs
`cd e2e && npx playwright test tests/walker-wall-clearance.spec.ts` on
screen after merge.
