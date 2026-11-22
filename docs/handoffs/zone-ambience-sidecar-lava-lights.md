# pmd-online: zone ambience sidecar gains lava, lights, lamps and mood (parent #4613)

This is the shared contract the later zone-night tickets build on. It adds no
renderer. Every new sidecar field is optional, the parser stays strict, and all
twelve shipped sidecars (four friend areas, eight boss arenas) parse to exactly
what they say.

## What changed

| File | Change |
|---|---|
| `shared/lib/zone-ambience/zone-ambience-contract.ts` | New types `ZoneLavaRegion` (`pool` / `flowing` / `falling`, optional `glow`), `ZoneAmbienceLight`, `ZoneAmbienceLamp`, `ZoneMood` + `ZONE_MOODS`, `ZoneLightFlicker` + `ZONE_LIGHT_FLICKERS`, `ZoneAmbienceQuality`. `ZoneAmbienceSpec` gains `lava?`, `lights?`, `lamps?` and `mood?`. `ZoneAmbienceDependencies.quality?` and `zoneAmbienceQuality(deps)` (`full` when absent). The parser shares one region reader between water and lava, and reads lights and lamps |
| **new** `shared/lib/zone-ambience/zone-mood.ts` | `zoneMoodFor(row, spec?)`: the sidecar's mood, then its biome override, then the habitat tags by priority, then `temperate` |
| `shared/config/balance.config.ts` | `zoneAmbience.limits.maxLights` (24) and `maxLamps` (16) |
| `shared/lib/graphics/graphics-settings.ts` | `ambienceQualityOfPreset`: Low and software are `light`, everything else (Custom included) is `full` |
| `core/scenes/district-kit/ambience/district-ambience.ts` | `DistrictAmbience.spec()`: the parse this visit mounted from. Null before the parse, when it was invalid, and after `destroy` |
| `features/town/scenes/district/district.scene.ts` | `mountDistrictAmbience` supplies `quality`, read live from `GraphicsSettingsService.preset()` |
| `core/scenes/district-kit/district-plumbing.ts` | `DISTRICT_LIGHTING_DEPTHS.lightMap` (`stationLabel - 0.5`) and `.emissive` (`stationLabel - 0.25`) |
| `features/town/scenes/hub-world/square-v5-layout.ts` | `SQUARE_V5_LIGHT_MAP_DEPTH` is now defined as `DISTRICT_LIGHTING_DEPTHS.lightMap` (same value) |
| `docs/design/61-zone-ambience.md` | New section "Lava, lights, lamps and mood", the runtime pieces, and the updated limits |
| Specs | `zone-ambience-contract.spec.ts` (each field valid and invalid, unknown fields still reject, shared id spaces, lava counted in the region and vertex limits, light and lamp caps, every shipped sidecar round-trips `toStrictEqual` and key-sorted byte-equal), new `zone-mood.spec.ts`, `graphics-settings.spec.ts` (the quality mapping, and `GraphicsQuality` pinned equal to `ZoneAmbienceQuality`), `district-ambience.spec.ts` (`spec()`), new `district-ambience-quality.spec.ts` (the scene supplies quality live) |

## Behavior (decided)

- **The version stays 1.** Every addition is optional, so older sidecars keep
  meaning the same thing. A version 2 would not help an older client either,
  because it refuses an unknown version as surely as an unknown field.
- **`pool`'s `pulse` is an optional number of seconds per glow pulse.** `glow`
  is optional on every lava kind, in [0, 1]. Defaults for both belong to the
  lava renderer. Lava rejects `shoreFoam`, `opacity` and `spray`.
- **Id spaces:** water and lava share one, and lights and lamps share another.
  A region and a light may share a name.
- **Lights:** every field is required. `color` is `#rrggbb` and stays a string,
  so files round-trip unchanged. `strength` is in (0, 1]. `radius` is greater
  than 0 and at most `maxPaintingDimension`.
- **Lamps:** `sheet` must look like an objects-manifest key, `Name_Parts` plus
  an optional `.Suffix`. That accepts all 513 keys in the fixture and rejects
  paths. The foot and the lit point (foot + `lightOffset`) must both be on the
  painting.
- **Mood list:** temperate, forest, volcanic, arid, coastal, underwater, alpine,
  underground, eerie. `zoneMoodFor` reads the biome override before the tags,
  because the boss arenas carry only `arena`. Sky reads as alpine, and swamp and
  ruins as eerie.
- **Custom video settings count as `full`.** Only Low and the software row are
  `light`.
- **`ZoneAmbienceQuality` is declared in the contract**, not imported as
  `GraphicsQuality`. That import closed a type-only cycle (graphics settings →
  model registry → terrain registry → district descriptor → district ambience
  → contract) and pushed the cycle count over its ceiling. A spec pins the two
  types equal.

## Verification

- `pnpm run lint`: exit 0 (143 warnings, all pre-existing `no-fixed-type`).
  Import cycles are at the ceiling (111).
- `pnpm exec eslint . --no-cache --quiet`: exit 0.
- `pnpm run typecheck`: exit 0.
- `pnpm run test:dir` over zone-ambience, graphics, the district kit and the
  town scenes: all green.
- `pnpm run test`: exit 0, 1570 files, 26,857 passed and 17 skipped.
- No e2e was run: a fleet job cannot run Playwright, and nothing here changes
  what a player sees.
