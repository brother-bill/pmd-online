# Biome particles for every Friend Area group (parent #4613, item 3)

## What changed

- `biome-selection.ts`: every Rescue Team group except Boss arenas now
  selects an effect. Four new internal effects (`badlands`, `mountain`,
  `isle`, plus content for the existing `beach`) and one new mote kind,
  `sand`. The new effects belong to `BiomeEffect` only, not to the
  sidecar's `ZoneAmbienceBiome`, so no sidecar and no boss arena can
  select them.

  | Group | Effect | Draws |
  |---|---|---|
  | Badlands | `badlands` | sand-colored grit on the wind |
  | Eastern Lakes, Northern Lakes, River | `plains` | fireflies from dusk, as on the ponds |
  | Mountain Range | `mountain` | `Clouds_Overhead.1` drifting across |
  | Marsh | `swamp` | fireflies from dusk |
  | Beach | `beach` | sand on the shore wind |
  | Northern, Southern, Western and Southwest Isles | `isle` | `Petal_Blizzard.1` by day, fireflies from dusk |
  | Boss arenas | `null` | only what the sidecar names (unchanged) |

  `BIOME_SLUGS` holds one exception: Ice Floe Beach is a frozen shore, so
  it gets `ice` (`Snow.16`) instead of blown sand.
- `biome-renderer.ts`:
  - Fireflies are gated on `LightingFrame.emissiveStrength`, not
    `nightStrength`, so they come out at the dusk keyframe (dusk 1,
    night 0) along with the evening's lamps and water glints.
  - Embers and fireflies (`EMISSIVE_MOTES`) draw at
    `DISTRICT_LIGHTING_DEPTHS.emissive`, over the night's light map. Every
    other member stays at `DISTRICT_DEPTHS.animLayer`, under it. A
    presentation's depth (the boss arena's -0.5) still wins for every
    member, and a new `glowDepth` option overrides the emissive band as
    lava's does.
  - On Light (`quality() === 'light'`), one mote in
    `BALANCE.zoneAmbience.biome.lightMoteStride` (2) draws and no sheet
    overlay draws. It is read live on every frame. A visit mounted on Light
    fetches no sheet at all, then fetches it once if the setting moves to
    Full.
  - The drift per effect is a table (`MOTION`). Every effect that had no
    row of its own (cave, relic, sea, sky, plains, swamp) keeps the swamp
    drift it had before.
- `balance.config.ts`: `lightMoteStride`, `sandColour`, and drift rows for
  `beach` (it was an unused `'none'` row), `badlands`, `mountain` and
  `isle`.

## Behavior (decided)

- Light means half the motes and no sheets, decided as the brief allowed.
  Hidden motes stay allocated, so moving the setting is instant both ways.
  Sheets are not downloaded on Light, which is the saving a weak device
  needs. Surfaces (sea caustics, the glowing cave's pulse) are not
  particles and stay on Light.
- Embers stay visible by day, as before. Only fireflies are nocturnal.
- Mountains get clouds, not snow: most of the range is green (Mt.
  Deepgreen, Rainbow Peak). Badlands get grit, not `Sandstorm.1`, which
  would bury a painting that is not a desert. Lakes and the river reuse
  the ponds' `plains` effect, because their water already gets glints.
- Boss arenas are unchanged: their group stays `null`, and the four
  selections their sidecars use (volcano, sky, cave, relic) are pinned
  byte for byte in `biome-selection.spec.ts`. The arena passes a
  presentation depth, so its embers stay at -0.5.

## Verification

- `pnpm run test:dir src/app/core/scenes/district-kit/ambience`: 141
  passed, including the new selection specs (every registry group and
  zone, the real sheet keys, the boss selections) and renderer specs
  (the dusk gate, emissive and under-map depths, the presentation and
  glow depths, Light halving live, deferred sheet fetch, teardown during
  a late fetch, reduced motion on Light, sand color).
- `test:dir` over `features/town/scenes/zone`, `features/dungeon`,
  `shell/test-api` and `balance.config.spec.ts`: 4649 passed.
- `pnpm run lint` (0 errors; the 143 warnings were already there),
  `pnpm run typecheck` and `pnpm run lint:spelling`: passed.
- Full `pnpm run test`: 1607 files, 27791 passed, 17 skipped, exit 0.
- Not run: Playwright (a fleet job cannot run it). Nothing was checked on
  screen.
