# The blue line above the Kecleon stall — 2026-10-13

Owner, 2026-10-13: "in the hub world, this blue vertical line that appears
above the green kecleon shop, it sort of blinks every few seconds, not sure if
broken animation or some scaling issue."

It was a scaling issue, in the river shimmer's texture.

## Cause

`mountPaintedWater` bakes the 12 shimmer frames into one canvas strip, frame
after frame with no space between them. The square's water mask covers world
x 47–271 (the river north of the bridge reaches x 47, south of it x 271), so
every frame is 225 px wide and its sprite's right edge is world x 272 — the
stall's west wall, not the 80 px clear the brief assumed.

At a zoom × render scale that is not a whole number, the device pixel just
past a sprite's right edge is still drawn, and it samples the next frame's
first column. That column is world x 47, which is river from row 1 to row 197.
So a cyan column stood at x≈271 from the top of the map down to y≈197, just
above the stall's back wall and left of the green Kecleon (x 280). Frame 11 is
the last in the strip and has nothing to its right, so the line vanished on one
frame of every 2 s shimmer cycle. That gap was the blink.

## Reproduction (e2e build, headless Chromium)

The same CDP screencast was used every time, standing at the square's spawn
for 8–12 s. The detector looked for thin vertical cyan runs, then read the
pixel column itself.

| Viewport | Device px / world px | Line |
| --- | --- | --- |
| 1280×720 @1, 1920×1080 @1, 1536×864 @1.25, 1280×720 @1.5 | 2, 3, 3, 3 | none |
| 1440×900 @1.5 | letterboxed | none |
| 390×844 @3 (phone) | 1.5 | none |
| **1366×768 @1** | **2.134** | **x 580 (world 271.8), 51 rows, on 11 of 12 frames** |

The colour deltas at screen x 580 against x 579 were grass (127,186,121) →
(128,196,139) and brick (76,68,58) → (76,77,75). Software GL draws the stray
column faint. On a GPU it can be stronger, but where it lands is the same.
Hour 21 (warm grade) changed nothing.

Captures, from the same frame index of the same cycle:

- `2026-10-13-kecleon-line-before-stall.png` / `…-after-stall.png`: the
  stall at 3×. The line is at crop x≈300, from the top down to the stall.
- `2026-10-13-kecleon-line-before.png` / `…-after.png`: screen x 540–640 at
  6×. The line is at crop x 240.

After the fix, 0 tinted rows at x 580 on all 92 captured frames. The river
still animates (river pixels change frame to frame, as before).

## Fix

`packWaterStrip` (`district-painted-water.ts`) lays the frames out with a
`WATER_STRIP_GUTTER_PX` (2) transparent gutter between each pair, so an
overshooting sample finds nothing. It lives in `mountPaintedWater`, so every
painted-water district gets it. Today that is only the square.

`district-painted-water.spec.ts` pins it. Frames whose first column is
water on a row where their last column is bank are packed, and the spec
asserts that every texel one gutter (at least one texel) past either edge of
every frame is transparent or off the canvas. With the gutter set to 0 the spec
fails ("expected [0, null] to include 255").

## Behaviour (decided)

- A transparent gutter, not an edge-extruded one: a sample past the sprite's
  edge is outside the river, so it should show the painting under it.
- The shimmer itself (per-cell phase, mask, erosion) is unchanged. The brief's
  candidates 2 (the `kecleon` lighting pool) and 3 (flower strips) were ruled
  out by the captures: the line was there at day, with the pool at alpha 0.

## Not covered

Any atlas packed edge to edge can overshoot the same way. The only other
hand-built one is `pokemon-accessory-rig.ts`, whose accessory cells are stacked
vertically with no gap. A stray row there would come from the next accessory's
top row. It is not touched here: it is a different map, a different report, and
nobody has seen it. Sprite sheets from the CDN are outside this fix.
