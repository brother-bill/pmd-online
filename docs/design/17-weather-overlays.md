# 17 — Weather & backdrop overlays (bg/) + status icons (icon/)

**Status: WEATHER OVERLAYS SHIPPED 2026-09-14 (A3). Status icons (`icon/`)
still unbuilt.** Designed 2026-07-17; the overlay half of this doc is now
live and the sections below are marked per-part. What shipped:

- Seven skies, each with its own full-screen layer: `WEATHER_OVERLAYS`
  (`shared/config/weather-overlays.config.ts`) names the art,
  `WeatherOverlayLayer` (`shared/lib/dungeon/weather/weather-overlay.ts`)
  mounts it as a camera-fixed `TileSprite` at depth 2000 — above entities
  (10) and effects (10.5), below thrown items (10 000) and the DOM HUD.
  Alpha, crossfade length and the fog vignette are `BALANCE` knobs.
- `bg/` has **no manifest** on the CDN (`bg/manifest.json` 404s; every PNG
  this doc lists is a 200), so A1's `SheetLoaderService` stages nothing for
  it. The overlays are loaded by their documented `<Name>.<K>.png`
  filenames, and a K-frame strip is sliced at load time into K frames of
  `width / K` — the frame COUNT comes off the filename, the geometry is
  measured, nothing is typed twice.
- Rain, which has no `bg/` art at all, uses this doc's own fallback: the
  `particle/Rain.None` sheet (5 frames, 16×16), tiled the same way.
- Weather changes crossfade over `BALANCE.weatherCrossfadeMs` (800ms) in
  both directions; a floor's opening sky fades in behind the floor's own
  fade-in, and `resetForNewFloor` nulling the weather fades it out.
- Reduced motion (`prefers-reduced-motion`): the overlay still shows, the
  drift and the frame cycling stop.
- Mechanics that came with it: **fog** halves enemy sight
  (`weatherSightRange`) and darkens the screen edges, and weakens Electric
  moves ×0.5; **cloudy** and **snow** joined `WeatherType` — cloudy weakens
  every non-Normal move ×0.75, snow chips like hail with Ice immune.

Snow vs Hail, since the ticket asked: EoS does **not** treat them as the
same weather. Hail is the one that chips non-Ice types each turn; Snow is
the visibility one. They are kept as separate `WeatherType`s for that
reason. Snow ships with hail's chip (as specified), which makes the two
mechanically identical *today*; the visibility half would hang off the same
`weatherSightRange` seam fog already uses, if it is ever wanted.

## Why

The M5 weather engine was fully mechanical but invisible: `WeatherType`
ticked turns, modified damage, and expired — with zero visual feedback. The
PMDO weather/backdrop overlays sat uploaded and unused at
`https://assets.tahatime.com/bg/<Name>.<frames>.png`. That gap is closed
for weather; `icon/` is still waiting.

## Assets available (25, all on CDN under `bg/`)

Filename format `<Name>.<frameCount>.png` — frame count 1 = static image,
>1 = animation frames. **Stacking axis: horizontal**, confirmed at
implementation time against the files themselves (`Snow.16` is 512×32,
`Distortion.11` 352×32, both 32px slices; source `PMDODump/RawAsset/BG/`).
The art is small and tiles — a 120×32 `Sandstorm` is a repeating cell, not
a screen-sized picture.

| Weather / effect | Asset candidates |
|---|---|
| fog | **`Fog.1` (shipped)**, `Fog_2.1`, `Haze.1` |
| sandstorm | **`Sandstorm.1` (shipped)** |
| hail | **`Blizzard.1` (shipped)**, `Snow.16` (16-frame animation) |
| snow | **`Snow.16` (shipped)** — the 16-frame strip |
| cloudy | **`Clouds_Overhead.1` (shipped)**, `Cloudy_Sky.1` |
| sunny | `Dawn.1`, `Sky.1`, **`Heat_Wave.1` (shipped)** |
| rain | **no bg asset** — shipped on the `particle/Rain.None` sheet |
| room moves (future) | `Magic_Room.1`, `Trick_Room.1`, `Wonder_Room.1`, `Inverse.11`, `Distortion.11`, `Psychic.11` |
| move backdrops (future) | `Leaf_Storm.1`, `Petal_Blizzard.1`, `Silver_Wind.1`, `Ominous_Wind.1`, `Cosmic_Power.1` |
| scene dressing (future) | `Clouds_Overhead.1`, `Cloudy_Sky.1`, `Pre_Battle.4`, `Refresh.1`, `White.1` |

## Design (as built)

No `BgOverlayLoaderService` in the end — a service was more machinery than
the job needed once `bg/` turned out to have no manifest to hold. The work
splits three ways:

- `shared/config/weather-overlays.config.ts` — one `WeatherOverlaySpec` per
  weather: source prefix, name, frame count, fps, blend mode, drift, tint.
  Alphas are NOT here; they are `BALANCE.weatherOverlayAlpha`, because alpha
  is what decides whether the floor is still readable through the weather.
- `shared/lib/dungeon/weather/weather-overlay.ts` — `WeatherOverlayLayer`
  (mount / crossfade / drift / frame-cycle / destroy) plus
  `ensureWeatherTexture`, the load-and-slice half. Both are Phaser-only and
  take their scene through a deps object, so the unit spec drives them with
  a plain double.
- `dungeon.scene.ts` — builds the layer once per visit and **polls** the
  store's `currentWeather()` signal in `update`. A Phaser scene is not an
  injection context, so an `effect()` would need `runInInjectionContext`
  plumbing to do what a signal read does for free.

Details worth keeping:

- Depth 2000, `scrollFactor(0)`, sized at twice the viewport and pinned to
  the camera centre — the zoom's fixed point, which is how the graypatch
  wash already covers the screen at any zoom.
- Scale is **screen-relative**: the dungeon camera runs at zoom 5 (wheel to
  10), so a 16px raindrop in world space would land 80px tall. The tile
  scale is re-derived from the live zoom, and only when it changes —
  `setTileScale` rebuilds the fill pattern.
- The drift is divided by that tile scale, so the wind keeps the same speed
  on screen as the player zooms.
- Fog's vignette is a canvas radial gradient (`weather:vignette`), sized to
  the exact visible area. It is the *only* darkness in this feature:
  per-tile dimming remains the parked darkness work.
- A load that lands after the sky moved on is dropped (generation counter);
  art that 404s leaves the floor bare and never throws into a running turn.
- **A `TileSprite` is not findable by texture key.** Phaser gives every one
  of them its own canvas texture under a fresh UUID and keeps the art on
  `displayTexture`, so `sceneSprites('bg:')` came back empty over a screen
  that plainly had fog on it. The layer therefore names itself
  (`weather:<key>`), and the scene census (`__pmdTestApi.sceneSprites` /
  `sceneTextures`) now matches texture key OR `displayTexture` OR name, and
  reports the art rather than the UUID.
- Multiplayer: weather is peer-consistent seeded state; the overlay is pure
  presentation, no protocol changes.

## Weather mechanics (EoS), as implemented

| Weather | Effect | Where |
|---|---|---|
| sunny | Fire up / Water down (mainline field) | `pmd-damage.ts` → `@smogon/calc` |
| rain | Water up / Fire down (mainline field) | same |
| sandstorm | 1 HP chip every 3rd turn; Rock/Ground/Steel immune | `weather-rules.ts` + `turn-engine` |
| hail | 1 HP chip every 3rd turn; Ice immune | same |
| snow | same chip as hail, Ice immune (see the header note) | same |
| cloudy | every non-Normal move ×0.75 | `pmdWeatherScalar` |
| fog | Electric moves ×0.5; enemy sight halved; edges darkened | `pmdWeatherScalar`, `weatherSightRange`, the vignette |

Fog's sight cut is enemies only — halving an ALLY's range too would nerf
the player's own party for a floor flavour they did not pick. `snow` is
deliberately NOT mapped onto the calc's gen-9 `Snow` field: that hands every
Ice defender +50% Def, which is mainline, not EoS.

Theme pools (`dungeon-registry.ts`) were widened to roll the two new skies:
`ice → hail|snow`, `sky/spooky/mountain` picked up `cloudy`.

## Status icons (`icon/`, 109 files, uploaded 2026-07-16, still unused)

`icon/<Name>_<Color>.None.png` — arrows, status glyphs (Burn/Sleep/Confuse/
Freeze/Yawn), Exclaim/Question bubbles, Shield/Sword/Skull/X markers.
Natural first uses:
- status-condition badge above afflicted Pokémon (turn-system statuses
  already exist — doc 07); e.g. `Burn.None`, `Sleep.None`, `Confuse.None`
- stat-stage change popups (`Arrow_Up_Red`, `Arrow_Down_Blue`, …)
- AI/aggro indicators (`Exclaim_*`, `Question_*`)

Same loader pattern; icons are tiny static PNGs, can be bulk-preloaded in the
dungeon scene's `preload`.

## Definition of done

- [x] Fog/sandstorm/hail/snow/cloudy/sunny weather visibly overlays the
      dungeon within a frame of `setWeather`, fades on expiry, survives
      floor transition resets (`resetForNewFloor` nulls it; the poll fades).
- [x] Rain has a visual (particle-based) even without a bg asset.
- [x] Unit: `weather-overlay.spec.ts` (a layer per weather in a fake scene,
      crossfade, stale-load guard, reduced motion), `weather-rules.spec.ts`,
      the fog-sight block in `enemy-ai.spec.ts`, the fog/cloudy/snow cases
      in `pmd-damage.spec.ts`.
- [x] e2e: `weather-overlay.spec.ts` forces each sky through
      `__pmdTestApi.setWeather` and reads the layer back off `sceneSprites`.
- [ ] Status badges render for at least burn/sleep/confuse/freeze (the
      `icon/` half — not started).

### Knobs

`BALANCE.weatherOverlayAlpha` (per weather), `fogVignetteAlpha`,
`weatherCrossfadeMs`, `fogSightScalar`, `fogElectricScalar`,
`cloudyNonNormalScalar`. Art, blend and drift: `WEATHER_OVERLAYS`.

### Debug

`__pmdTestApi.setWeather('fog')` / `clearWeather()` in a live run, then
`__pmdTestApi.sceneSprites('weather:')` for the layer's render state (by
NAME — see the TileSprite note above; `sceneSprites('bg:Fog.1')` also works
now that the census reads `displayTexture`).

### One thing this ticket fixed on the way past

`DungeonLoaderService.load` rejected on the shared Phaser loader's FIRST
`loaderror`, whoever it belonged to. `bg/manifest.json` is a permanent 404
(A1 preloads all four sheet categories; there is no bg manifest), and when
it drained in the same batch as the tileset the dungeon threw "Tileset not
found: TinyWoods" and the floor stayed black. It now only fails on its own
two files — the idiom `SheetLoaderService` already used.
