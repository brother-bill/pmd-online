# Town-map texture budget (#3298): before and after

Ticket #3298, from the 2026-11-01 consolidation audit: the square loads the
v5 atlas, its painting, sheet manifests and townsfolk sheets on every entry.
Pokémon sheets are refcounted and evicted, but district paintings, object
sheets and the atlas were never removed, and there was no LRU or texture
budget.

## What changed

- `src/app/core/scenes/district/district-texture-budget.ts`: a per-registry
  ledger (a WeakMap on `scene.textures`) of the art each town map's latest
  visit claims. A map claims its painting by name (`queueDistrictAssets`,
  so the home room's yard claims the camp it draws) and its namespace by
  prefix: `<cacheKey>-`, `<cacheKey>:` and `district:<cacheKey>:`. On top of
  that, the square claims `HubWorldScene-` (every square layout, v5's atlas
  and v4's river), and the plot and the café claim `furniture-`.
- The sweep runs on scene **entry**, once the entering map is revealed
  (`DistrictScene.onCreate`, after the `reveal` mark). By then the map that
  was left has shut down. Past the budget, it evicts the oldest visit's art
  first, and the largest texture first within a visit.
- It never evicts:
  - anything a starting, running, paused or sleeping scene claims (the
    entering scene included);
  - anything any live scene's display list draws, including containers and
    tilemap tilesets, which covers cutscenes;
  - art no town map claims: Pokémon sheets (which have their own eviction),
    boot and title art.
- An evicted texture takes with it the global animations cut from it, so
  `anims.exists` never hands a later visit an animation over a destroyed
  texture. Every loader of this art checks `textures.exists` first, so a
  map that comes back fetches what it lost.
- Budget: `BALANCE.districtTextureBudget`: 24 MB on a phone (mobile UA or
  `UI_PHONE_LAYOUT_QUERY`), 48 MB otherwise.
- Readout (dev, e2e `debugHooks`, or an admin under `?debug`):
  `__pmdTestApi.textureBudget()` returns resident count and MB, town art
  after the last sweep, the budget, recent evictions and the ten largest
  textures. `textureBudget({ mb })` overrides the budget for a probe. Dev
  builds also log one `[Textures] …` line per sweep.
- Spec: `district-texture-budget.spec.ts` covers the eviction order, the
  "never evict" rules, the atlas surviving a round trip, the core loop never
  refetching on a phone, registry scoping, the device budget, and the
  animation removal.

## Method

- Dev server `:4201` (`ng serve`, dev build), with assets through the
  staging overlay `:8791`, so the square is v5 with its atlas. Headless
  Chromium (Playwright 1.60), 1280×720, one browser at a time.
- Boot: quiz done, the four square entry beats spent, Play.
- Walk: square → Guild Grounds (north) → square → Landing (south) →
  square → plot (west) → square. Each leg is the scene's own exit
  (`openDebugRoad` / `departTo`).
  - The core-loop runs walk that 3 times.
  - The "zones" runs walk it 2 times, then square ↔ six friend areas
    (`enterZone`: beau-plains, safari, crater, mystic-lake, echo-cave,
    shallow-beach), then the core loop once more.
- **Resident textures**: every Phaser texture except `__*` keys, sized
  width × height × 4 per source. This is an RGBA estimate of what the GPU
  holds; Phaser keeps no byte count of its own.
- **Load time**: `performance.now()` at the exit call, to the target's
  `pmd:<Scene>:reveal` mark.
- "Phone" runs use an iPhone UA, so the device budget (24 MB) applies.
- **Control** is the new code with eviction switched off
  (`textureBudget({ mb: 1e6 })`). "Before" is the code before this change.
  Times between separate runs are noisy, because the dev server and HTTP
  cache warm up. The first "before" run was the coldest of all. Compare a
  run against its own control.
- Probe: the scratchpad's `hub-budget/walk.cjs` (not committed).

## Numbers

### Core loop, 3 rounds

Medians in ms. "Cold" is round 0 and "warm" is rounds 1–2. Resident is at the end of the walk.

| run | budget | square warm | north cold / warm | south cold / warm | plot cold / warm | resident end (peak) |
|---|---|---|---|---|---|---|
| before (old code) | none | 2968 | 7643 / 3844 | 4243 / 1153 | 17729 / 51 | 350 tex, 57.5 MB (57.8) |
| after, desktop | 48 MB | 1239 | 2486 / 1557 | 1243 / 495 | 6878 / 66 | 356 tex, 58.9 MB (59.1) |
| control, phone UA | off | 1116 | 2430 / 1349 | 1866 / 426 | 7102 / 61 | 356 tex, 58.9 MB (60.4) |
| stress, phone UA | **16 MB** | 1187 | 2134 / 2427 | 1129 / 1491 | 6088 / **5694** | 355 tex, 52.9 MB (56.7) |

Town art the ledger tracks after a full loop is 21.3 MB:

| map | town art (MB) |
|---|---|
| square | ~11 (v5 atlas 2.87, painting 2.54, v4 river water 2.31 + 2.31 + 0.58 mask, plant-sway bake 0.89) |
| Guild Grounds | 2.4 |
| Landing | 3.9 (sea strip 2.77) |
| plot | 3.5 (263 furniture files, 2.4 MB) |

With the 24 MB or 48 MB budget the core loop evicts nothing, so its
residency and times match the control. The 16 MB stress row is why the
phone budget is not 16:

- 16 MB holds the square plus any one map, so every map is refetched on
  return.
- The plot's 263 furniture files make that 0.06 s → 5.7 s per plot entry,
  and the Guild Grounds and Landing double.
- It saves ~5 MB of resident art.

### Core loop + six friend areas, phone UA

| run | budget | resident after the six zones | town art after the six zones | evictions | final core-loop pass (north / south / plot ms) |
|---|---|---|---|---|---|
| control | off | 365 tex, 62.5 MB | 24.9 MB, still growing ~0.6 MB per zone | 0 | 1382 / 483 / 53 |
| after | 24 MB | 362 tex, 60.1 MB | 22.5 MB, capped | 1 by then, 5 by the end | 3164 / 553 / 1428 |

- Before this change, every friend area, region and interior a session
  enters stays resident. There are 452 zones in the registry, at ~0.6 MB a
  painting.
- With the budget, town art stops at the cap. The cost is LRU's: the core
  maps were walked before the zones, so they are the oldest art. The Guild
  Grounds' painting and the plot's painting were refetched once each.

### Plaza

The square is unchanged. Before and after screenshots of the plaza (desktop
and phone runs, and a budget-0 run where the square's own art was evicted and
reloaded on every return) show the same painting, buildings, lamps, river and
plants; only the walking NPCs and the clock differ. The Landing's sea strip,
evicted and re-entered under budget 0, rebuilds, and its animation plays again
(`district:DistrictSouthScene:Water@6`, playing, frame advancing).

## Findings beyond this ticket

- **Boot and title art is the biggest resident block, and nothing frees
  it.** It totals 18.8 MB: `titleScreenPoster` 7.9 MB, `bootGlow` 5.5 MB,
  `menuBackground` 3.5 MB and the two wordmarks 1.9 MB. It is larger than
  all town art put together. It is not town-map art, and the main menu can
  be returned to, so it is out of this budget's scope. It is the obvious
  next phone win.
- **The v5 square keeps v4's river.** The square loads
  `HubWorldScene-v4:anim:water`, `:baked:water` and `:mask:water` (5.2 MB).
  This was not checked further; the plaza must look identical.
- **The square's entry takes ~1.1–1.3 s warm on this box with nothing
  evicted by this budget.** The existing per-entry `unloadAllExcept`
  refetches its townsfolk sheets every time. This was not profiled further.

## Follow-up: the front door's art is released (2026-11-04)

The first finding above, done. Boot and title art no longer stays resident
for the session.

### What changed

- `src/app/core/boot/front-door-textures.ts` releases it in two groups, on
  this budget's own rules. It uses this file's helpers (`textureRows`,
  `sceneIsLive`, `texturesOnScreen`, `removeTexture`) and logs each release
  in its ledger, so `textureBudget().evictions` lists it with the scene
  that released it.
  - **Boot art** (`bootGlow`, `bootWordmark`, `bootWordmarkInline`, 7.4 MB)
    is drawn only by the preloader. It goes when the next scene enters (the
    intro, the title or the menu), once Boot and the preloader have shut
    down.
  - **Menu art** (`titleScreenPoster`, `menuBackground`, 11.4 MB) goes when
    the first scene past the front door enters, once the intro, the title
    and the menu have shut down.
- Same rules as the sweep: the release runs on scene entry
  (`BaseScene.create`, once the visit is built), never on shutdown. It never
  runs while an owning scene is starting, running, paused or asleep, and
  never while any live scene draws the texture. While either holds, the
  entering scene retries once a frame, for up to
  `BALANCE.frontDoorTextures.retryFrames` frames.
- Coming back reloads it before the first frame:
  - The title screen fetches its poster in `onPreload`.
  - The main menu fetches the painting this session picked
    (`frontDoorSource`, remembered by the preloader), not a new random one.
  - The return to the menu is under the scene curtain. In both cases the
    file usually comes from the HTTP cache.
- `sceneIsLive` now treats a scene that was added but never started
  (`INIT`) as not live. A `?title=0` load never starts the intro or the
  title, and they were holding the menu art.
- Readout: `textureBudget().frontDoorMb` is the front-door art still
  resident (0 once released).
- Specs: `front-door-textures.spec.ts` (plan, release, retry, give-up,
  ledger, per-registry painting memory), `main-menu-painting-reload.spec.ts`
  and `title-poster-reload.spec.ts`.

### Numbers

Dev server `:4201`, staging overlay `:8791` (v5 square), headless Chromium
at 1280×720, reduced motion, `?title=0`. The path was the main menu, then
Play into the square, then `showTitleScreen()`, then Enter to the menu,
then Play again. Resident means every texture except `__*`, RGBA estimate.

| stop | before: resident | before: front door | after: resident | after: front door |
|---|---|---|---|---|
| main menu (page load) | 6 tex, 18.81 MB | 18.81 | 3 tex, 11.43 MB | 11.43 (boot art released) |
| square | 75 tex, 51.27 MB | 18.81 | 70 tex, **32.46 MB** | **0** |
| title (returned to) | 21 tex, 30.79 MB | 18.81 | 17 tex, 19.89 MB | 7.91 (poster reloaded) |
| main menu (returned to) | 17 tex, 30.73 MB | 18.81 | 14 tex, 23.35 MB | 11.43 (painting reloaded) |
| square again | 74 tex, 51.25 MB | 18.81 | 69 tex, **32.44 MB** | **0** |

The square is 18.8 MB lighter on every visit. The menu and title screens
carry only their own art. The returned-to title screen is pixel-identical
to the old code's. The returned-to menu shows the same painting as on the
page load; the only differing pixels are the menu cursor's blink, and the
old code's run differs in the same place. Focus stays on Play, with the
ring.

### The v5 square's "v4 river": visible, kept

`HubWorldScene-v4:anim:water`, `:mask:water` and `:baked:water` are not
v4's art. They are the v5 contract's own `water` animation (`anims/water.png`
and `anims/water-mask.png`, rect 49,24 223×679, 4 frames at 240 ms). The
v5 square inherits `createSquareV4Extras`, which loads it under the old
`HubWorldScene-v4` key prefix. The scene draws `:baked:water` (the masked
bake) at depth 2.00001, visible, alpha 1.

A probe in the square without reduced motion took the river's screen area
three times, 350 ms apart:

- With the sprite shown, 250 px changed between frames.
- With the sprite hidden, nothing changed.
- 350 px differed between the shown and hidden frames.

The river visibly moves, so the animation stays.

Only `:baked:water` is drawn. The source strip (2.31 MB) and mask (0.58 MB)
are inputs to the bake and could be dropped after it. That would need
`AmbientAnimLayer.mount` to skip the load when the bake exists. Not done
here.
