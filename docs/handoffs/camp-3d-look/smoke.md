# 3D camps: a thin smoke column over each campfire

A campfire's smoke was 16 soft point puffs at a tenth of an alpha, which
barely read. This ticket replaces that layer with a thin smoke column that
drifts with the camp's wind and takes the light by time of day, at the same
draw count. The column is reusable, and the chimney tickets stand it on a
stack. **Not for auto-land: the owner judges the pictures.**

## What changed

- **`CampSmokeColumn`** (`view-3d/camp/camp-3d-smoke.ts`, in the effects
  chunk beside `camp-3d-vfx.ts` and `camp-3d-flame.ts`, never the camp
  chunk; `camp-3d-chunk.spec.ts` holds that). One mesh, so one draw: a
  ribbon of 28 rows up the column. The vertex shader places each row's
  center in the column's own frame, takes it into view space and opens the
  two corners across the ribbon's tangent there, so the ribbon faces the
  lens at every camera stop and follows the column wherever the wind bends
  it.
  - **Shape:** narrow at the source (half-width 2% of the height), widening
    as it rises (12% at the top), fading in just over the source and
    thinning away to nothing at the top.
  - **Edge:** value noise that climbs the column at the smoke's own rise
    (0.5 units a second) eats the edge, harder the higher it goes, and a
    second octave wanders it, so the column frays into wisps instead of a
    smooth cone. A third octave clumps its density along its length.
  - **Wind:** the top leans down the lawn's wind direction
    (`CAMP_3D.blades.wind.dir`, the way the blades bend) by the gust every
    plant shares, read through `campWindGust` (`CAMP_3D.wind.gust`) where
    the column stands. The foot takes the gust of now and the top the gust
    of the moment its smoke left the fire (the height over the rise), so a
    gust bends the column from the bottom up. It also wanders a little side
    to side as it climbs.
  - **Light:** `setTimeOfDay` mixes three rows: gray-white by day, warm at
    golden hour, cool and faint at night. The fire lights the column's
    lowest third orange after dusk (none by day, 0.3 at golden hour, all of
    it at night).
  - **A kind and a height.** `new CampSmokeColumn({ kind, height, seed,
    time })`, where `kind` is a row of `CAMP_3D_VFX.smoke.kinds` (only
    `campfire` today) and `height` is in world units. A chimney adds its own
    row, with `footGlow` 0 since no fire lights it, and calls `setTimeOfDay`
    and `step` itself.
- **`CampFire` hands it the light and the wind.** `CampFireParticles`
  gained `setTimeOfDay(blend)` and `step(seconds)`. The fire keeps its blend
  and hands it over when the chunk lands and on every change. `CampFire.step`
  hands over the same seconds its clock uniform holds (0 while motion is
  held).
- **Time comes only from `step`.** The column climbs on the fire's clock
  uniform and reads the gust at `step`'s seconds, so the frozen capture
  clock freezes it. `camp-3d-vfx.spec.ts` checks that the shaders read no
  wall clock.
- **Reduced motion draws no smoke**, and Low and the software row draw none
  (no chunk is fetched there): both unchanged from the puffs.
- **The embers' shader lost its smoke branch** (`uMode`). The embers are
  unchanged.
- The numbers are `CAMP_3D_VFX.smoke` (the kinds, the per-time color,
  opacity and foot) and `CAMP_3D_VFX.fire.smoke` (the fire's kind, height
  4 and lift 0.75 before the fire's `scale` of 0.6: a column 2.4 units tall
  that leaves 0.45 over the flames' base, inside the flame's upper half).

## Draw budget

Unchanged: `CAMP_3D_VFX.drawBudget.full` is still `{ main: 3, shadow: 0,
ao: 0 }` (the flame, the embers and the smoke), Light is still none, and
`CampFire.drawCalls` is still 4 with motion, 2 under reduced motion and 1 on
Low. The column carries `userData.castsNoShadow` and stays out of the AO
pass with the fire's other layers.

## Pictures (High, SwiftShader, motion on, the frozen film clock)

The befores are today's `main` (11ef3874d), taken for this ticket with
the same script, build settings and film times, in `before-smoke/`. The
afters are in `after-smoke/`. Each shot is 1920×1080 at the camera's start
distance.

<!-- table:smoke -->

| Shot | Before | After | Fires drawn |
|---|---|---|---|
| Forest, day (built-in campfire) | [before](before-smoke/camp-3d-forest-day-start.jpg) | [after](after-smoke/camp-3d-forest-day-start.jpg) | 1 / 1 |
| Forest, golden hour | [before](before-smoke/camp-3d-forest-golden-start.jpg) | [after](after-smoke/camp-3d-forest-golden-start.jpg) | 1 / 1 |
| Forest, night | [before](before-smoke/camp-3d-forest-night-start.jpg) | [after](after-smoke/camp-3d-forest-night-start.jpg) | 1 / 1 |
| Spring, lit yard, day | [before](before-smoke/camp-3d-spring-lit-day-start.jpg) | [after](after-smoke/camp-3d-spring-lit-day-start.jpg) | 1 / 1 |
| Spring, lit yard, golden hour | [before](before-smoke/camp-3d-spring-lit-golden-start.jpg) | [after](after-smoke/camp-3d-spring-lit-golden-start.jpg) | 1 / 1 |
| Spring, lit yard, night | [before](before-smoke/camp-3d-spring-lit-night-start.jpg) | [after](after-smoke/camp-3d-spring-lit-night-start.jpg) | 1 / 1 |

[`after-smoke/forest-crops-before-after.jpg`](after-smoke/forest-crops-before-after.jpg)
puts the Forest's fire side by side, before on the left and after on the
right, at day, golden hour and night (the top left 640×560 of each shot).
Each shot's counts (grass, foliage, models, pieces, fires, film time) are in
`before-smoke/counts.json` and `after-smoke/counts.json`.

**What the Forest shows.** Before, the puffs were barely there: a faint
gray haze a little over the flame. After, a thin column rises from the
flame past the tent's roof, leaning down the wind and fraying as it climbs.
By day it is gray-white over the tent. At golden hour it is warmer. At night
it is fainter and blue-gray, with its foot warm over the fire.

**The before Forest run loaded no models** (`models: 0` in its counts),
so its tent and fire ring stand as their flat cards. That run's model
fetches never landed under SwiftShader on a loaded box, and the after run's
did (`models: 4`). It is not this change: the smoke draws the same either
way. For a before with the models in, the flame ticket's
[`after-flame/`](after-flame/) set is `main` with the same puffs, before the
scale standard (#4878).

**The Spring's lit yard does not show its fire or its smoke at the start
camera.** As in the flame ticket, the one fire that burns there (`fires=1`)
stands behind the house from this camera, and none of its smoke shows over
the house's roof in these shots. The paper and iron lanterns could not be placed (no free
cell). The Forest's built-in campfire is the in-game shot of the smoke.

### Close-ups from a harness (not the camp's scene)

[`after-smoke/harness-day-golden-night.jpg`](after-smoke/harness-day-golden-night.jpg)
is the game's own `CampFire` with its effects chunk (light, glow, flame,
embers and the new smoke) on a plain ground with cone trees and a ring of
cylinder logs, under ACES at each time's exposure (1.0, 1.12, 1.25), with no
bloom, rendered by SwiftShader in headless Chromium. The top row is the
camp's start distance (8.5) at day, golden hour and night. The rows under it
are 4 units away, three frames each (3, 6 and 9 seconds): day, golden hour,
night. They show the column fraying, wandering and bending as the gust
changes. The ground, the trees and the logs are stand-ins, and the
harness's night is darker than the camp's.

## Behavior (decided)

- **A view-facing ribbon, not particles or crossed cards.** One ribbon
  keeps the draw count and reads as one column. Points cannot make a
  continuous column at this count, and crossed cards go edge-on at some
  camera stops.
- **The drift's direction is the lawn's wind** (`CAMP_3D.blades.wind.dir`).
  The shared gust (`CAMP_3D.wind.gust`) is a strength with no direction
  (the foliage shader sways about its rest), so the smoke goes the way the
  blades bend, at the gust's strength.
- **Alpha-blended, never added**: smoke dims what is behind it.
- **The flame stands in front of its smoke.** The column draws at render
  order 5, before the fire's glow (6) and the flame (7), as the puffs did.

## Checks

From `apps/pmd-online/`: `pnpm run lint`, `pnpm run typecheck`, `pnpm run
test:dir src/app/features/home/view-3d/camp` and `pnpm run test`. Results
are in the job's handoff summary.
