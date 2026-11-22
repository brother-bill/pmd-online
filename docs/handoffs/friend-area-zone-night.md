# pmd-online: Friend Area night as a graded light map per mood (parent #4613, item 2)

Owner: "Volcanic pit is really dark in a faded lazy artistic way and doesn't
feel like its nighttime." The cause was the zone descriptor's `lighting: {}`:
the town tint plus a darkened copy of the painting. A zone visit now draws its
night the square v5 way: a light map whose ambient is the area's mood grade.

## What changed

| File | Change |
|---|---|
| `features/town/scenes/zone/zone.scene.ts` | `resolveDescriptor` adds `lighting: { lightMap: true }`. Adds `zoneMood()`, an `outdoorLightingFrame()` override (the town frame with the mood ambient as its tint), `mountZoneNight()` (after the ambience mounts), and `nightReport()`. The night is released on re-init and shutdown |
| **new** `features/town/scenes/zone/zone-night.ts` | `ZoneNight`: a `LightMapLayer` sized to the painting at `DISTRICT_LIGHTING_DEPTHS.lightMap`. It reads `DistrictAmbience.spec()` each frame until the sidecar arrives, then adds the sidecar lights and lava lights and rebuilds the map with the lava cut in. Also adds `zoneSidecarLights`, `zoneLavaLights`, `zoneLavaRegions` and `zoneLightLevel` |
| `shared/lib/lighting/light-map.ts` | `LightMapRegion`, `lightMapRegionCovers` (even-odd, holes excluded) |
| `shared/lib/lighting/light-map-layer.ts` | `fullBright` option: one white Graphics cut by Phaser's earcut around holes, drawn after every stamp. `sample()` returns white there. `LightMapReport.fullBright` |
| `shared/lib/zone-ambience/zone-mood.ts` | `zoneMoodGrade`, `zoneGradeOfPhase`, `zoneMoodAmbientAt` (eased on `lightingSpanAtMinute`) |
| `shared/config/balance.config.ts` | `zoneNight`: per mood grades, `phaseGrades`, lava light tuning, sidecar pulse tuning |
| `features/town/scenes/district/district.scene.ts` | `lightingClock` is protected, and `mountDistrictAmbience` returns the ambience it mounted |
| `docs/design/61-zone-ambience.md` | New section "The zone night" |
| Specs | new `zone-night.spec.ts` (day is the identity, night is dark and hue-led, lava full-bright with its island not, draw order, lava light geometry, reduced motion steady, Always daytime, late sidecar, redraws over a simulated minute, lifecycle), new `zone-scene-night.spec.ts` (descriptor, mood frame, sidecar mood, night mount and release), `zone-mood.spec.ts` (luminance and saturation bounds, keyframes exact, eased on the town span, cyclic), and the `zone-ambience-lifecycle.spec.ts` harness stubs `mountZoneNight` |

## Behavior (decided)

- **Day is white for every mood.** The painting by day is shown as painted, and
  the map hides (idle) by day.
- **Phase mapping:** the town's `morning` and `evening` keyframes count as day in
  a zone. `dawn` is the blue hour, a little lighter than night. So a zone stays
  at day until 16:00 and then eases to dusk by 19:00 and night by 21:00, on
  exactly the town's minutes.
- **Underground and underwater follow the sky, muted.** Their night luma is
  0.35 to 0.6, above every open-sky night, with saturation of 0.2 or more. No
  sky reaches them and their paintings are already dark, but the hour still
  shows.
- **Open-sky nights:** luma 0.12 to 0.32, HSV saturation 0.4 or more, and at
  most 0.6 of dusk's luma. Temperate is moonlit blue, volcanic is red-black.
- **The mood frame keeps the town's dusk and night strength.** Only `tint` is the
  mood's, so lamps, fireflies and light presence keep the town clock.
- **Lava light:** each light is centered on the region's bounding box. Its
  radius is the half diagonal plus min(`maxReach`, `reachScale` x half diagonal
  + `reachPad`). Its strength is the region's `glow` or 0.8. A pool pulses on
  its `pulse` (default 2.4 s); a flow or a fall drifts like a flame.
- **Lava is full-bright and drawn last**, so no light's pool tints it. Its holes
  (islands) are not full-bright. Accepted and recorded: an actor in front of
  lava is held full-bright with it, because the map has no depth per pixel.
  The `flat` fallback renderer draws no lava cut.
- **Before the sidecar arrives**, the night already stands with the tag mood and
  no lights. When the sidecar arrives, its lights and lava join, and its mood or
  biome override takes over.
- **Always daytime:** white ambient, no lights. **Reduced motion:** every light
  at level 1 (times the evening's presence).
- No test-API hook was added. `ZoneScene.nightReport()` is for the proof ticket.
- No shipped sidecar has `lava` or `lights` yet. Until one does, a volcanic
  area's night is the red-black grade alone.

## Verification

- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0 (143 pre-existing `no-fixed-type` warnings; cycles at
  the ceiling of 111). `pnpm exec eslint . --no-cache --quiet`: exit 0.
- `pnpm run test:dir` over zone-ambience, the zone scenes and shared lighting:
  28 files, 462 tests green.
- `pnpm run test`: exit 0, 1598 files, 27,597 passed and 17 skipped.
- No e2e: a fleet job cannot run Playwright.
