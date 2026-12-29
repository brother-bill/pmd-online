# 17 — Weather & backdrop overlays (bg/) + status icons (icon/)

_Provenance: **written by the owner** (2026-07-17, `ffa468c`). Automated jobs have since edited it in place as each part shipped._

**Status: WEATHER OVERLAYS SHIPPED 2026-09-14 (A3), moved onto the shared
sheet loader the same day (A7). Status icons (`icon/`) SHIPPED 2026-09-14 (A2, #84)** —
`STATUS_META[type].icon` (`turn-system/status-engine.ts:103`, e.g. `Burn.None`
at `:211`), arrows and aggro markers in `dungeon/badges/status-badge-icons.ts`,
drawn by `status-badge-rig.ts:311`; `status-badge-icons.spec.ts` holds every key
against the manifest.
Designed 2026-07-17; the overlay half of this doc is now live and the
sections below are marked per-part. What shipped:

- Seven skies, each with its own full-screen layer: `WEATHER_OVERLAYS`
  (`features/dungeon/config/weather-overlays.config.ts`) names the art,
  `WeatherOverlayLayer` (`features/dungeon/lib/weather/weather-overlay.ts`)
  mounts it as a camera-fixed `TileSprite` at depth 2000 — above entities
  (10) and effects (10.5), below thrown items (10 000) and the DOM HUD.
  Alpha, crossfade length and the fog vignette are `BALANCE` knobs.
- **One loading path** (A7, 2026-09-14): `bg/` is a first-class sheet
  category, so the backdrops come through `SheetLoaderService` exactly like
  `icon/objects/beam`. See "How a backdrop loads" below — A3 shipped a
  second path (load the PNG by filename, slice it at load time) because
  `bg/manifest.json` 404'd; the manifest is live and that path is gone.
- Rain, which has no `bg/` art at all, is **drawn** (2026-11-10). It
  shipped on this doc's own fallback, the `particle/Rain.None` sheet tiled
  like a backdrop. But that sheet is ONE drop's landing (a streak, then
  four frames of splash in a 16×16 cell), so tiled it showed as a
  wallpaper of synchronized splashes, and it rose (next bullet). The owner
  reported it from Back Lanes 2F. Now each drop is its own streak in a
  `RainField` (`weather/rain-field.ts`, pure, stepped by the spec), drawn
  with one `Graphics`: short slanted streaks falling down and a little to
  the right, near drops longer, faster and brighter than far ones, and a
  quarter of landings leaving a flat ring. The count follows the canvas
  area (`RainProfile.density`), capped at `maxDrops` (140): one object and
  one redraw a frame. Before/after: `records/handoffs/weather-rain-*.png`.
- **A spec's `velocity` is what the player sees** (2026-11-10): canvas px
  per second, `+y` down. Until then the layer ADDED the drift to
  `tilePosition`, which names the art under the sprite's corner, so every
  sky moved opposite to its config: rain, hail and snow rose. It also
  divided by the tile scale (`2 / zoom`) instead of the art's pixel scale,
  so every sky ran `zoom` times too fast (5× at the default zoom, 10×
  zoomed in). `screenDrift()` is the sum now, and
  `weather-overlay.spec.ts` drives every sky for a second and reads its
  on-screen shift back.
- Weather changes crossfade over `BALANCE.weatherCrossfadeMs` (800ms) in
  both directions; a floor's opening sky fades in behind the floor's own
  fade-in, and `resetForNewFloor` nulling the weather fades it out.
- Reduced motion (`prefers-reduced-motion`): a tiled overlay still shows,
  and its drift and frame cycling stop. Rain falls in a calm variant
  (`RainProfile.reducedMotion`): 40% of the drops at 35% of the speed,
  shorter streaks, no splashes. It does not freeze, because a still sheet
  of streaks reads as scratches on the floor, not weather.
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

## Audit, 2026-11-10

Every sky checked against its art and in a headless Tiny Woods floor
(1280×720, zoom 5). "Before" is the shipped layer, with the sign and speed
bugs above applying to every row.

| Sky | Before | After |
|---|---|---|
| rain | `Rain.None` tiled: ~1,000 splash cells in step, rising at 5× speed | drawn streaks falling down-right, parallax, a few rings |
| hail | `Blizzard.1` 24px cell at 2×: a fine wallpaper of `/` streaks, rising up-right across their own slant at 5× | driven down-left ALONG the streaks, tiled at 4× (`pixelScale`) |
| snow | the strip's own fall (2 art px a frame) canceled by a sheet scrolling UP 5× faster: flakes hung and shimmered | the strip falls, the sheet adds a slight wind |
| sandstorm | blew right-to-left at 600 px/s | left to right at 120 px/s |
| sunny | haze slid left at 70 px/s | right at 14 px/s, as configured |
| cloudy | shadows drifted up-left at 5× | down-right at 10 px/s |
| fog | crept up-left at 5× | creeps down-right at 6 px/s, vignette unchanged |

## Why

The M5 weather engine was fully mechanical but invisible: `WeatherType`
ticked turns, modified damage, and expired — with zero visual feedback. The
PMDO weather/backdrop overlays sat uploaded and unused at
`https://assets.tahatime.com/bg/<Name>.<frames>.png`. That gap is closed
for weather, and for `icon/` since A2 (2026-09-14, #84 — see Status above).

## Assets available (25, all on CDN under `bg/`)

Manifest key format `<Name>.<frameCount>` — frame count 1 = static image,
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
| rain | **no bg asset**: drawn (`RainField`). `particle/Rain.None` is one drop's landing, not a tile |
| room moves (future) | `Magic_Room.1`, `Trick_Room.1`, `Wonder_Room.1`, `Inverse.11`, `Distortion.11`, `Psychic.11` |
| move backdrops (future) | `Leaf_Storm.1`, `Petal_Blizzard.1`, `Silver_Wind.1`, `Ominous_Wind.1`, `Cosmic_Power.1` |
| scene dressing (future) | `Clouds_Overhead.1`, `Cloudy_Sky.1`, `Pre_Battle.4`, `Refresh.1`, `White.1` |

## How a backdrop loads (A7, 2026-09-14)

There is **one** path, and it is not this feature's. Every scene already
queues `bg/manifest.json` through `SheetLoaderService.preloadManifests`
alongside `icon`, `objects` and `beam`; `ensureWeatherTexture` asks that
loader for the spec's key and gets back a namespaced atlas texture
(`sheet:bg:Snow.16`) plus the row's frame names
(`Snow.16_000_000.png` …), which the layer cycles with `setFrame`. A
one-frame backdrop is the same call with one frame in the list.

Nothing in the game types a bg filename, frame width or frame count any
more: the key's own suffix is the count, and the atlas JSON is what states
it. Rain loads nothing: it is drawn.

_What this replaced._ A3 shipped while `bg/manifest.json` 404'd, so it
fetched `bg/<Name>.<K>.png` by its documented filename, measured the loaded
image, and `addSpriteSheet`'d it into K slices of `width / K` under a
`bg:<key>` texture key — a second loading path beside A1's, with its own
404 handling, its own frame-id scheme (numeric indices) and its own
`:src` staging key. All of it is deleted; the loader's 404-tolerance and
`DungeonLoaderService`'s "another key's failure is not ours" guard stay,
because both are correct on their own (see the last section).

## Design (as built)

No `BgOverlayLoaderService`: `SheetLoaderService` is that service, for all
four categories. The work splits three ways:

- `features/dungeon/config/weather-overlays.config.ts` — one `WeatherOverlaySpec` per
  weather: source prefix, manifest key, fps, blend mode, drift, tint.
  Alphas are NOT here; they are `BALANCE.weatherOverlayAlpha`, because alpha
  is what decides whether the floor is still readable through the weather.
- `features/dungeon/lib/weather/weather-overlay.ts` — `WeatherOverlayLayer`
  (mount / crossfade / drift / frame-cycle / destroy) plus
  `ensureWeatherTexture`, the ~15 lines that pick a loader and hand back a
  key + frames. Both are Phaser-only and take their scene through a deps
  object, so the unit spec drives them with a plain double.
- `dungeon.scene.ts` — builds the layer once per visit and **polls** the
  store's `currentWeather()` signal in `update`. A Phaser scene is not an
  injection context, so an `effect()` would need `runInInjectionContext`
  plumbing to do what a signal read does for free.

Details worth keeping:

- Depth 2000, `scrollFactor(0)`, sized at twice the viewport and pinned to
  the camera center — the zoom's fixed point, which is how the graypatch
  wash already covers the screen at any zoom.
- Scale is **screen-relative**: the dungeon camera runs at zoom 5 (wheel to
  10), so a 16px raindrop in world space would land 80px tall. The tile
  scale is re-derived from the live zoom, and only when it changes —
  `setTileScale` rebuilds the fill pattern.
- The drift is divided by the art's pixel scale (canvas px per art px, the
  same at every zoom), so the wind keeps the same speed on screen as the
  player zooms. A sheet whose cell is too small to tile at the shared
  scale of 2 sets its own `pixelScale`: hail's 24px Blizzard cell
  repeated every 48 canvas px and read as wallpaper, so it tiles at 4.
- Fog's vignette is a canvas radial gradient (`weather:vignette`), sized to
  the exact visible area. It is the *only* darkness in this feature:
  per-tile dimming remains the parked darkness work.
- A load that lands after the sky moved on is dropped (generation counter);
  art that 404s leaves the floor bare and never throws into a running turn.
- **A `TileSprite` is not findable by texture key.** Phaser gives every one
  of them its own canvas texture under a fresh UUID and keeps the art on
  `displayTexture`, so `sceneSprites('sheet:bg:')` came back empty over a
  screen that plainly had fog on it. The layer therefore names itself
  (`weather:<key>`), and the scene census (`__pmdTestApi.sceneSprites` /
  `sceneTextures`) now matches texture key OR `displayTexture` OR name, and
  reports the art rather than the UUID.
- A `TileSprite` has no animation component, so the overlay cycles frames
  itself off the scene delta. That is why `SheetLoaderService.frameNames`
  exists beside `createAnimations`: the animation the loader registers for a
  backdrop is never played by this feature.
- Multiplayer: weather is peer-consistent seeded state; the overlay is pure
  presentation, no protocol changes.

## Weather mechanics (EoS), as implemented

| Weather | Effect | Where |
|---|---|---|
| sunny | Fire up / Water down (mainline field) | `pmd-damage.ts` → `@smogon/calc` |
| rain | Water up / Fire down (mainline field) | same |
| sandstorm | 1 HP chip every 7th turn, just under the flat regen, which is all whoever it hurts heals at (#5509, `BALANCE.stormHealing`); Rock/Ground/Steel immune | `weather-rules.ts` + `turn-engine` |
| hail | same chip; Ice immune | same |
| snow | same chip as hail, Ice immune (see the header note) | same |
| cloudy | every non-Normal move ×0.75 | `pmdWeatherScalar` |
| fog | Electric moves ×0.5; enemy sight halved; edges darkened | `pmdWeatherScalar`, `weatherSightRange`, the vignette |

Fog's sight cut is enemies only — halving an ALLY's range too would nerf
the player's own party for a floor flavor they did not pick. `snow` is
deliberately NOT mapped onto the calc's gen-9 `Snow` field: that hands every
Ice defender +50% Def, which is mainline, not EoS.

Theme pools (`dungeon-registry.ts`) were widened to roll the two new skies:
`ice → hail|snow`, `sky/spooky/mountain` picked up `cloudy`.

## Status icons (`icon/`, 109 files, uploaded 2026-07-16 — in use since A2, 2026-09-14)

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
- [x] Rain has a visual even without a bg asset (drawn, 2026-11-10).
- [x] Unit: `weather-overlay.spec.ts` (a layer per weather in a fake scene,
      crossfade, stale-load guard, reduced motion, plus `ensureWeatherTexture`
      against a real `SheetLoaderService` and the real `bg/manifest.json` —
      the check that every `WEATHER_OVERLAYS` key exists),
      `sheet-loader.service.spec.ts`'s bg block, `weather-rules.spec.ts`,
      the fog-sight block in `enemy-ai.spec.ts`, the fog/cloudy/snow cases
      in `pmd-damage.spec.ts`.
- [x] `pnpm validate:content` HEADs `bg/manifest.json` and every file it
      lists, and fails on a `WEATHER_OVERLAYS` key the manifest lacks.
- [x] e2e: `weather-overlay.spec.ts` forces each sky through
      `__pmdTestApi.setWeather` and reads the layer back off `sceneSprites`.
- [x] Status badges render for at least burn/sleep/confuse/freeze (the
      `icon/` half — shipped 2026-09-14, A2 #84: `status-engine.ts:180,211,232,243`,
      `status-badge-rig.ts:311`, `status-badge-icons.spec.ts`).

### Knobs

`BALANCE.weatherOverlayAlpha` (per weather), `fogVignetteAlpha`,
`weatherCrossfadeMs`, `fogSightScalar`, `fogElectricScalar`,
`cloudyNonNormalScalar`. Art, blend and drift: `WEATHER_OVERLAYS`.

### Debug

`__pmdTestApi.setWeather('fog')` / `clearWeather()` in a live run, then
`__pmdTestApi.sceneSprites('weather:')` for the layer's render state (by
NAME — see the TileSprite note above; `sceneSprites('sheet:bg:Fog.1')` also
works now that the census reads `displayTexture`).

### One thing A3 fixed on the way past

`DungeonLoaderService.load` rejected on the shared Phaser loader's FIRST
`loaderror`, whoever it belonged to. `bg/manifest.json` 404'd at the time
(A1 preloads all four sheet categories; bg had no manifest until A7), and
when it drained in the same batch as the tileset the dungeon threw "Tileset
not found: TinyWoods" and the floor stayed black. It now only fails on its
own two files — the idiom `SheetLoaderService` already used, and the reason
that guard is kept even though the 404 that exposed it is gone: the next
un-uploaded category will do the same thing.

## Open items

- none (idea, not approved: the asset table marks them "future") The room
  move backdrops (`Magic_Room.1`, `Trick_Room.1`, `Wonder_Room.1`,
  `Inverse.11`, `Distortion.11`, `Psychic.11`) and the move backdrops not
  used yet. Some of the move and dressing sheets already serve the town's
  biome ambience (`biome-selection.ts`).
- none (idea, "if it is ever wanted") Snow's visibility half, hung off the
  `weatherSightRange` seam fog uses; snow ships with hail's chip only.
