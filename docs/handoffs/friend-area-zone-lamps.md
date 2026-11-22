# pmd-online: Friend Area placed lamps from sidecars, lit at dusk (parent #4613, item 2)

"Placed lamps/lanterns/campfires where an area has none", with real art only.
Each sidecar `lamps` row is now a prop on the painting. It is lit at dusk and
adds its light to the zone night's light map.

## What changed

| File | Change |
|---|---|
| **new** `features/town/scenes/zone/zone-lamps.ts` | `ZoneLamps` draws each lamp's sprite from the objects sheets: one load per sheet, origin (0.5, 1) on the foot, y-sorted by `districtPropDepth(foot y)`, registered with `registerDistrictArt`. A foot on walkable ground gets a footprint collider. One `LampSchedule` on `BALANCE.lampLights`. `lights()` gives each drawn lamp's head and pool. It also has `issues()` and `report()`, and `destroy` runs on its owner's call and on the scene's `shutdown`/`destroy`. Also adds `zoneLampLights`, `zoneLampFootprint` and `colliderCovers` |
| `features/town/scenes/zone/zone-night.ts` | `ZoneNightOptions.mountLamps`, called once when the sidecar arrives with lamps. Each frame it steps the lamps (dusk 0 under "Always daytime") and adds their lights after the sidecar's own. Adds `ZoneNightReport.lamps` and `lampIssues()`, and the lamps are destroyed with the night |
| `features/town/scenes/zone/zone.scene.ts` | Injects `SheetLoaderService` (`lampSheets`), preloads the `objects` manifest and adds `mountZoneLamps`. The `ambienceDiagnostics()` override appends lamp issues |
| `features/town/scenes/district/district.scene.ts` | `addSolidRect` returns the collider it stood up (or undefined), so a lamp can take its collider down again |
| `features/town/scenes/district/district-props.ts` | `objectSheetFor` takes `Pick<SheetLoaderService, 'exists'>` |
| `shared/config/balance.config.ts` | `zoneNight.lamps`: `headStrength`, `pool` (`radiusScale`, `strength`) and `footprint` (`widthShare`, `minWidth`, `maxWidth`, `height`) |
| `docs/design/61-zone-ambience.md` | New section "The placed lamps" |
| Specs | New `zone-lamps.spec.ts` (art, schedule, light-map contribution, collider, missing sheet, release). `zone-night.spec.ts` has the night's lamp hook (stand-in lamps), and `zone-scene-night.spec.ts` the scene wiring and diagnostics |
| `features/home/ui/planting-timelapse/*` | **Unrelated fix that unblocks the suite:** `main` did not typecheck. #1717's time-lapse read `WATERING.glintParticle`, which #1727 removed. It reads `WATERING.sparkleParticle` now, and its spec was updated to match |

## Behavior (decided)

- **Collider: decided in the renderer, through `DistrictScene.addSolidRect`, not
  required of the sidecar.** `district-physics.ts` only steps the arcade world
  and has no collider API. A foot inside none of `map.colliders` (rect or
  circle, edges included) is walkable and gets a footprint:
  `widthShare` 0.5 of the frame width, clamped to 8..24 px, by 8 px, centered
  on the foot (like the Guild Grounds' 16×8 posts). A foot that is already on a
  collider adds nothing. The footprint goes up synchronously, before the art
  loads, the rule points of interest follow.
- **Missing sheet:** if the manifest does not have it (resolved by
  `objectSheetFor`, so `Campfire` finds `Campfire.Flip`), the lamp gets no
  sprite, no collider and no light. The issue reads `Lamp sheet missing from
  the objects manifest: <sheet> (<id>)`. An atlas that will not load gets
  `Lamp sheet unavailable: <sheet>`, and its collider is destroyed. No
  placeholder art.
- **Light:** two map lights a lamp, both at the schedule's level and reach. The
  head is at `foot + lightOffset` with the sidecar radius and color at strength
  0.92 (the square lamps' `lightMap.lampStrength`). The pool is centered on the
  foot at 0.6 of the radius and strength 0.6. A lamp lights nothing until its
  sprite is drawn.
- **No additive head glow sprite.** `LampLightLayer`'s glow is always
  `BALANCE.lampLights.colour` (warm), which is wrong for a crystal. The flame's
  look is all in the map, as the task says ("the flicker is in the light").
- **Schedule:** the square's `BALANCE.lampLights`, unchanged. Lamps come on
  staggered at a seeded dusk threshold, rise softly, drift, fade out over
  `fadeOutMs`, and are steady (level 1, no rise) under reduced motion.
  "Always daytime" steps them at dusk 0, so they are out.
- Every lamp row has a schedule row, mounted or not, so a lamp's moment in the
  evening depends only on its own id.

## Verification

- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0 (143 existing `no-fixed-type` warnings).
  `pnpm exec eslint . --no-cache --quiet` (6 GiB heap; at the default heap it
  died with SIGABRT): exit 0.
- `pnpm run test:dir src/app/features/town/scenes/zone`: 14 files, 118 tests
  green.
- `pnpm run test`: exit 0. 1603 files: 27,674 passed, 17 skipped.
- One finding from the first full run: `zone-night.spec.ts`'s earcut spy is
  bound by whichever spec first loads `LightMapLayer`'s chunk. Importing
  `ZoneLamps` at run time there moved that chunk and failed its lava test. So
  that spec uses a stand-in, and `zone-lamps.spec.ts` never mounts a
  `LightMapLayer`. It checks light-map contribution through `lightMapAt`, which
  is what `LightMapLayer.sample` returns.
- No e2e: a fleet job cannot run Playwright. No shipped sidecar has `lamps` yet.
