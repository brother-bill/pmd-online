# pmd-online: cutscene actors in the square's night

Owner report, 2026-11-06: during cutscenes the Pokémon were lit as if it were
daytime at dusk or night, so they looked pasted on.

## Cause

The town's evening reaches a Pokémon two ways:

- **The grade**: a tint `TownLighting` writes on every body registered with
  it. `PMDAnimationDriver.initSprites` registers every body, so a
  `CutsceneStage` actor is already graded the same as a townsfolk in the
  districts, the plot and the beach.
- **The square's light map** (v5): a MULTIPLY render texture that the night
  and the lamps are drawn into. It lights whatever is drawn under its depth.
  It sat at depth 40, which is exactly where the square's cutscenes pin their
  cast (40 to 42). When two things share a depth, the display list decides,
  and a cast spawned after the night drew over it.

## Fix

`SQUARE_V5_LIGHT_MAP_DEPTH` is now `stationLabel - 0.5` (49.5), the top of the
world band. It draws over every standing thing, including a pinned cast, and
under the signposts, prompts and names. The Jirachi Week star glint carries
its own light, so it is lifted over the map. `worldLightOn` (in
`light-map-layer.ts`) resolves the light a world sprite is drawn under: its
tint times the light map where the map covers it.
`src/app/shared/lib/lighting/cutscene-actor-lighting.spec.ts` holds a stage actor equal to a live NPC at
18:00, 19:30 and 22:00, on both kinds of map.

## Captures

These are e2e builds with the hour pinned (`__pmdLighting.setHour`), during
the Team Alakazam intro on the square (a real cutscene started with
`markCleared('tiny-woods')`). The townsfolk in frame are Gardevoir, Medicham
and the shopkeepers. The cast is Alakazam, Charizard and Tyranitar, at the
right edge.

| | |
|---|---|
| `before-night-2100.png` | 21:00, before: Charizard and Tyranitar are daytime-bright |
| `after-night-2100.png` | 21:00, after: the cast is in the same night as the townsfolk |
| `after-dusk-1930.png` | 19:30, after: dusk, the same |
