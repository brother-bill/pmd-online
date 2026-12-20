# 78 — A 3D ground for the home zones, derived from their maps

**Declined by the owner on 2026-11-20.** Bases stay on the seven camps, and
none of ZG-1 to ZG-13 was filed. The owner's answer to this plan's gate: "No.
Bases stay on the seven camps; stop the zone 3D work." The body below is kept
as the record of what was planned and priced; nothing in it is to be built.

Written as a plan, docs only (automated job 6406, 2026-11-20, planning ticket
#4417). The request: give every home zone (`HOME_ZONE_IDS`, 51 grounds) a 3D ground
without hand-authoring 51 scenes. The owner said on 2026-11-19 that 3D should
be the view for all base building, with 2D only as a last resort. This doc
reads how the seven camps are built (doc 67) and designs one path that derives
a zone's 3D ground from its committed map and painting. It also prices the
path and splits it into tickets (§8).

Paths are relative to `src/app/` unless they start with `public/`, `scripts/`
or `docs/`.

## §0 Read this first: no base stands on a home zone today

The ticket says "a base can also stand on a home zone". That stopped being
true on 2026-11-05:

- Doc 65's header records the owner's call: "A Friend Area is a home for your
  Pokémon, not ground for your base. The base stands only on the seven camps,
  which have a 3D view (doc 67)." Doc 22's 2026-11-05 note says the same.
- `BaseTerrainId` is `CampId`, and `HomeTerrainService.options()` is `CAMPS`.
  `sanitizeBaseTerrain` moves an old save that names a zone to its
  `nearestCamp`, and the plot offers one free Change of Ground
  (`isStaleBaseTerrain`, `PlotScene.maybeOfferNewGround`). A visitor is
  clamped the same way, so nobody visits a base on a zone either.
- A plot stands on a zone only through the developer map preview
  (`HomeTerrainService.def()` reads `MapPreviewStateService.terrain()`).
- The parity audit's row "about 51 home-zone grounds have none"
  (`records/handoffs/2026-11-18-3d-parity-audit.md`, gap 1) counted the zones
  that have maps. No player reaches them.

So **every base a player can build on already has 3D.** What is left of the
owner's 2026-11-19 goal is the lost-context and no-WebGL fallback, which this
doc does not cover.

The plan below still stands, because the reason given on 2026-11-05 was that
"the zones have no 3D view", and this plan removes that reason. Its tickets
make 3D work on a zone in the map preview, batch by batch. Whether zones then
come back to Change of Ground is the owner's call, and it reverses 2026-11-05.

The owner answered on 2026-11-20: no. Zones do not come back to Change of
Ground, and the plan below was not taken up. The finding above stands as
written.
The gate is at the end of the planning report. No ticket here re-offers a
zone.

## §1 What a camp's 3D ground is built from (doc 67, as built)

| Piece | Source | Per camp |
|---|---|---|
| Height | `public/maps/heightmaps/<camp>.png`, 8 px a texel, first pass by `scripts/author-camp-heightmap.ts` (clearing rise, edge band raised as a bank, largest yard flat), then edited by hand | an authored PNG |
| World around it | `campWorld()` (`camp-world.ts`): fbm hills, a rim, a path, a west pond, pools, a river or a drop from the biome | biome row |
| Ground paint | `buildCampGround()` (`camp-3d-ground.ts`): one vertex-colored mesh, grass, dirt, rock, sand and mud, grain in the shader. **The painting is not used.** Step 3's painting drape (`camp-terrain.ts`, #1241) was deleted for this look in #1250. | biome row |
| Trees, cover, grass | `CampFoliage`, `CampBladeGrass`: instanced, on the bank and off the camp | biome row |
| Water | `CampPond` over `world.waters`: the west pond and painting-px pools with a level | biome row and a basin dug in the PNG |
| Scenery | `CAMP_SCENERY` (`features/home/config/camp-scenery.config.ts`), 33 shipped models (`scenery_*`), stand-in rocks on `solid` boxes | an authored list and models |
| Light | `CampLook` from the biome's `look` rows, blended on the town clock | biome row |
| Solid house | `PLOT_PROP_COLLIDER_TERRAINS` and reach specs flooded with the house's boxes | a list entry |

A camp therefore cost one biome row (`CAMP_BIOMES`, about 100 lines), a
hand-edited heightmap, a scenery list with its own models, the per-camp specs
and three review passes (doc 67 §14.9). The seven camps are 795 lines of
biome config and 292 lines of scenery config. Doing that 51 more times is
what the ticket wants to avoid.

## §2 What a home zone already has

Read from `public/maps/zone-<slug>.json` and the row batches in
`shared/config/home-zone-rows/`:

- **One painting.** Every one of the 57 zone maps has exactly one image layer,
  `Below Player` (`feature/zone/<slug>.png` on the CDN). **No zone map has an
  above layer**, so the ticket's "the above-layer as standing cut-outs or
  omitted" has nothing to act on. The native paintings are pinned by hash in
  `docs/reference/zone-paintings/staging/feature/zone/manifest.json`, and
  served from the CDN; they are not in this repository (epic 74). A script
  reads them through `src/testing/zone-pixels/zone-art.ts`, which caches
  each one under the gitignored `local-assets/zone-art/`.
- **Collision.** An `obstacles` object layer of rects on the 8 px grid
  (`author:zone-collision`'s seed, reviewed by hand), frozen per zone in
  `src/testing/fixtures/zone-<slug>-obstacles.json`.
- **Stations and exits.** `spawn`, `house`, `sign`, `pond` (only where the row
  says `water`), and the `hub`/`square` road. Friend-plot signs have zone rows
  already (`FRIEND_PLOT_SIGNS`).
- **Water** is not marked as data except Rub-a-Dub River's `Ground Surfaces`
  timber decks. Water is always solid. The lake and shore witnesses already
  read painted water by color (`isWaterPixel` with a per-zone `WaterMaskSpec`,
  `home-zones-lakes-shores.witness.spec.ts`).
- **Light.** `PLOT_LIGHTING`'s zone rows are generic (`homeZoneLighting(row)`).
  There is no per-zone light, so "lighting from the zone row" can only mean
  the zone registry's habitat tag.
- **Sizes.** 360–552 × 240–360 px: 45–69 × 30–45 texels, smaller than every
  camp but the Cave Stop.

## §3 The design: the camp kit plus a painted floor

One rule decides the look. **Where the walker walks, show the zone's own
painting. Where it cannot walk, use the camp kit's 3D world.** The painting
keeps each zone recognizable, because Healing Forest must not look like the
Forest camp. The 3D kit hides what a flat drape did badly: painted trees and
walls lying flat on a slope. The owner turned down the full drape on
2026-11-02 for the procedural slice. This design drapes only the floor, which
has no height to fake.

### 3.1 Every 8 px cell is one of four kinds (offline, `derive:zone-ground`)

A new script, `scripts/derive-zone-ground.ts`, reads the map and the pinned
painting and sorts every 8 px cell:

| Kind | Rule | Height (heightmap) | Drawn as |
|---|---|---|---|
| `walk` | not inside a collider | the camp pass's clearing (gentle rise, ripples), the yard flat | the painting |
| `water` | solid, and most of its pixels are water by the zone's color rule | dug a basin below the floor | `CampPond` over a pool |
| `bank` | solid, joined to the map's border (`edgeBand`), not water | raised as the camp pass's bank (or a wall, §3.4) | the biome's ground, foliage and rocks |
| `prop` | solid, inside the clearing, not water | **floor height**, as the camp pass already keeps interior colliders | a prop block (§3.3) |

The script writes two small files per zone. They sit beside the camps'
heightmaps, in the folder the map readers already skip:

- `public/maps/heightmaps/<slug>.png`. This is the camp format. It comes from
  `authorCampHeightmap` with water cells excluded from the bank and dug a
  basin. `campHeightmapUrl(slug)` and `CAMP_3D_HEIGHTFIELD` already load it
  unchanged.
- `public/maps/heightmaps/<slug>.ground.json`, the zone's **ground sheet**.
  It holds:
  - the style (§3.4);
  - the cell kinds, as run-length rows;
  - the pools (painting-px rect and level, the biome's `pools` shape, one per
    water component);
  - the prop blocks (collider rect and the painting's mean color under it);
  - a palette sampled from the painting: the mean colors of the `walk` cells
    and of the `bank` cells' inner edge, so the biome's ground meets the
    painting without a seam.

Unlike a camp's PNG, a zone's PNG is **derived, not authored**. The script
always rewrites it, and a spec fails when the committed files differ from the
derivation (a drift guard). A zone whose PNG somebody edits by hand sets
`handEdited` in its row, and then the guard skips that file. Each zone is one
data row (§3.5), most of them empty.

### 3.2 The painted floor (run time)

`CampWorld` gains an optional paint layer. When it is present, the ground
shader makes one more texture read inside the camp's rectangle. It reads the
painting (sRGB, nearest for magnification, mipmapped for minification) and a
paint mask, a `cols × rows` R8 `DataTexture` from the sheet's `walk` and
`prop` cells, bilinear so the edge is soft. It then mixes the painting over
the biome's paint by that mask. Outside the camp, and on a camp, nothing
changes. A spec holds the camps' ground identical, the way the biome table's
spec held the Forest identical (doc 67 §14.1).

- The grain and bump stay off under the painting, so the painting's pixels
  stay crisp and a fragment there does fewer noise reads than the camp's.
- The painting has its own shading baked in. `CampLook` lights it as the
  ground, so it is lit twice. A `paintingExposure` per style lifts it back,
  and the pilot tunes it at day, golden and night.
- The painting already loaded for Phaser (`PlotFacts.painting.image`) is
  fetched again through `PmdAssetTextures`. That is the same URL, so the HTTP
  cache serves it. The largest home painting is 552 × 360, under 1 MB on the
  GPU.

### 3.3 Prop blocks instead of scenery models

An interior collider is a rock, a stump, a statue or a machine on the
painting. Doc 67 §5.2 forbids invisible walls, and a flat painted rock that
stops the walker reads like one in 3D. So each `prop` rect becomes a **block**:

- one merged geometry for the zone, one draw call;
- exactly the collider's footprint, so there is no overhang and nothing
  invisible;
- a height from its narrow side (clamped, per style);
- a top textured with the painting's own pixels over that rect;
- sides in the sampled mean color, darkened toward the foot.

The walker stands on the heightfield, which is flat there, so no walk-slope
rule changes. A row can name a rect `tree` (the biome stands one of its
procedural trees on it, the way a stand-in rock stands on a `solid` box),
`rock` (a stand-in rock) or `flat` (no block: a painted puddle or a rug).
Blocks are the default because they are always the right size.

### 3.4 Four styles, picked by habitat tag

The world around a zone is the **nearest camp's biome** (`nearestCamp(slug)`,
the same table the save migration uses). The sheet's palette, pools and
style override parts of it. The style says how `bank` cells read:

| Style | Tags | Bank | Foliage | Light and world |
|---|---|---|---|---|
| `bank` | forest, plains, badlands, desert, volcano, mountain, pond, lake, river, swamp | the camp pass's bank | the biome's trees and cover on the bank and outside | the biome's `look`; no west pond (zone water is pools) |
| `shore` | beach, island | as `bank` | as `bank` | water that meets the map's border carries on past it: the world outside sinks under one outer sea surface (`CampWorld`'s outer sea) instead of rising into hills |
| `wall` | cave, ruins, ice | 2–3× the bank's rise over one or two texels, painted the biome's rock | no trees, rocks only | a dim row (low hemisphere, near fog), rim high on every side but the camera's |
| `underwater` | sea | low rises, rock and coral colors | no trees or grass, rocks only | a blue-green fog row, no sky dome, no water surface, no snowfall |

`derived biome = style row ∘ nearest camp's CampBiome ∘ sheet (palette, pools)`.
It is a pure function, `zoneBiome(slug, sheet)`, kept apart from
`CAMP_BIOMES`, so no camp row changes.

### 3.5 One data row per zone

`shared/config/zone-3d/`, one module per batch (the #2613 pattern, so batches
never edit a shared file). Each module has a `ZONE_3D_ROWS` entry per zone:

```ts
{ id: 'healing-forest' }                                   // every default
{ id: 'rub-a-dub-river', style: 'shore', props: { '232,144': 'flat' } }
{ id: 'shallow-beach', water: { hue: [195, 220], minSaturation: 0.6, minLightness: 0.2, maxLightness: 0.5 } }
```

The optional fields:

- `style`: overrides the tag's style;
- `water`: the color rule, otherwise the style's default window;
- `props`: rect kinds keyed by `x,y`;
- `handEdited`: skips the drift guard;
- `paintingExposure`.

`ZONE_3D_GROUNDS` (the ids) joins `CAMP_3D_TERRAINS` in `isCamp3dTerrain`.
Specs that are about the seven camps keep reading `CAMP_3D_TERRAINS`, and the
zone specs read `ZONE_3D_GROUNDS`. A zone in `ZONE_3D_GROUNDS` also gets
solid house boxes, because a house the 3D view stands has to be solid in both
views (doc 67 §5). `hasPlotPropColliders` reads that list too.

## §4 What it looks like

From the fixed-pitch stage camera, a zone reads as a diorama. Its own painted
floor lies flat and crisp under the walker, with paths, flowers and paving
exactly as in 2D. Around it rises a real 3D bank of the nearest camp's trees,
or a rock wall in a cave, or rock and coral under the sea. Painted rocks and
statues in the clearing stand up as low blocks with their own art on top.
Water sits below the floor as the camps' animated surface. Outside the map,
the nearest camp's hills and rim carry on, so the ground never ends at an
edge. Light follows the town clock as the camps' does.

What it does not do: a painted tree in the clearing is a block unless its row
says `tree`. Tall painted structures (the Power Plant's machines, the ruins'
pillars) are blocks of the clamped height, not their true height. The sea
zones are the riskiest look (§6).

## §5 Cost

**Art: none.** No model, no texture and no hand-painted heightmap. The
painting, collision and stations already exist. Optional later passes
(per-style hero scenery: stalagmites, coral, kelp) are not part of this plan.

**Per zone, after the shared tickets:**

| Item | Cost |
|---|---|
| Derivation | `pnpm run derive:zone-ground <slug>`, under a second; two files, about 2 KB of PNG and 2–6 KB of JSON |
| Row | one line; a few zones need a water rule or prop kinds |
| Specs | none written per zone: the sweep specs run `describe.each(ZONE_3D_GROUNDS)` |
| Review | doc 67 §14.9's bars: day, golden, night, a turn, zoomed out, Low and the software row, beside the 2D zone, three passes. This is most of the cost, about 10–20 minutes of agent time a zone through the dev map preview |
| Shipped bytes per visit | the two files (the painting is cached) |
| Repo | about 0.4 MB for all 51 |

**Per batch:** each batch fails its sweep specs on the zones whose derived
ground breaks a rule. Expect the fix to be a row (a water rule, a prop kind,
`flat`), or at worst `handEdited`.

## §6 Which zones first, and the batches

The pilot is two zones that cover the common case and water:
**Wild Plains** (`bank`, nearest camp the Forest, no water) and **Healing
Forest** (`bank`, the Forest, a pond: pools, basins, `CampPond`). Sacred Field
is not in the pilot because specs use it as "a ground off the pilot" (doc 67
§14.8, item 8). Its batch moves those specs to another zone.

| Batch | Style | Zones | Count |
|---|---|---|---|
| pilot | bank | wild-plains, healing-forest | 2 |
| forests | bank | mushroom-forest, secretive-forest, jungle, mist-rise-forest, energetic-forest, overgrown-forest, transform-forest, flyaway-forest | 8 |
| plains | bank | sacred-field, beau-plains, sky-blue-plains, safari, ravaged-field, thunder-meadow, magnetic-quarry, furnace-desert, scorched-plains | 9 |
| heights | bank | crater, mt-moonview, mt-cleft, mt-discipline, mt-deepgreen, darkness-ridge | 6 |
| shores | bank / shore | turtleshell-pond, rub-a-dub-river, peanut-swamp, poison-swamp, shallow-beach, ice-floe-beach, southern-island, legendary-island, final-island, enclosed-island | 10 |
| caves | wall | echo-cave, dragon-cave, boulder-cave, cryptic-cave, frigid-cavern | 5 |
| ruins | wall | ancient-ruins, aged-chamber-an, aged-chamber-o, decrepit-lab, power-plant | 5 |
| sea | underwater | treasure-sea, deep-sea-floor, bountiful-sea, serene-sea, deep-sea-current, seafloor-cave | 6 |

51 in all. The order runs from most likely to pass to least likely: open
ground, then water, then walls, then the sea. The caves batch owns the
`wall` style's tuning, and the sea batch owns `underwater`'s. **A zone that
cannot meet the bars after its review stays 2D**: its row leaves
`ZONE_3D_GROUNDS`, which is the owner's "2D as a last resort", and the batch's
handoff names it. The sea zones and Rub-a-Dub River's decks are the likely
ones.

## §7 Performance on Low and the software row

The numbers to meet are doc 67 §9's: 15 fps on the software row, and Auto's
45 fps watchdog elsewhere.

- **Ground**: one mesh and one draw, the same as a camp. A zone has fewer
  vertices than the Forest (60 × 42 texels against 63 × 69). It adds one
  texture read and one mask read a fragment, and drops the noise reads under
  the painting.
- **Prop blocks**: +1 draw for the whole zone, a few hundred triangles.
- **Foliage, cover, grass**: the nearest camp's instanced draws at Low's
  density (0.35) on a smaller bank, so fewer instances than that camp's. The
  `wall` and `underwater` styles draw no trees at all.
- **Water**: one `CampPond` per pool, as the Spring. A zone with many small
  water components merges them into one pool rect per connected group.
- **Textures**: the painting (under 1 MB) and the mask (under 3 KB).
- **Budget**: `CAMP_3D.drawBudget` holds. The pilot adds a zone row to the
  draw-budget spec, and each batch's sweep checks it per zone.

The expectation is the nearest camp's frame rate or better, but it has to be
measured. Automated jobs cannot run Playwright, so the bench (`camp3d.bench` at
960 × 540 on SwiftShader, doc 67 §14.9) is read through the `verify` skill's
headless drive, or by the operator. Each batch's handoff records it for its
slowest zone.

## §8 Tickets (not filed)

**None of these was filed.** The owner declined the plan on 2026-11-20 before
any ticket was opened; the table is kept as the record of how it would have
split.

| # | Ticket | Depends on | Touches (summary) |
|---|---|---|---|
| ZG-1 | Derivation script, zone-3d rows, ground-sheet contract | — | `scripts/derive-zone-ground.ts`, `scripts/author-camp-heightmap.ts`, `shared/config/zone-3d/**`, `zone-ground-sheet.ts` |
| ZG-2 | Painted floor in the camp ground | — | `camp-world.ts`, `camp-3d-ground.ts` |
| ZG-3 | Prop blocks | — | `view-3d/camp/zone-prop-blocks.ts` (new) |
| ZG-4 | Derived biome and the four styles | ZG-1 | `features/home/config/zone-biome.ts` and `zone-style/**` (new) |
| ZG-5 | Wire a zone into the 3D view | ZG-1–4 | `camp-3d-scene.ts`, `camp-3d-view.component.ts`, `camp-3d-pilot.config.ts` |
| ZG-6 | Pilot: Wild Plains and Healing Forest, sweep specs | ZG-5 | two zones' artifacts, `zone-3d/pilot.ts`, the zone sweep specs |
| ZG-7…ZG-13 | One batch each (§6) | ZG-6 | that batch's module and artifacts only |

ZG-1, ZG-2 and ZG-3 run in parallel, and ZG-4 runs beside ZG-2 and ZG-3.
After the pilot, the forests, plains, heights, shores, caves and sea batches
run in parallel. Each owns its own row module and its own zones' files. Only
caves edits the `wall` style's file, and only sea edits `underwater`'s. Ruins
waits on caves, because caves tunes the `wall` style it stands on.

ZG-2 also carries the `shore` style's outer sea, because that is a
`CampWorld` change and ZG-2 owns `camp-world.ts`.

## §9 Not covered here

- The lost-context and no-WebGL fallback to 2D on the camps (audit gap 1's
  other half).
- Friend-area visits as places (`enterZone` is dev-only, and
  `ZoneAccessService.canVisit` has no caller yet). A zone visit is a
  `ZoneScene`, not a `PlotScene`, and the camp's 3D view attaches only to the
  plot.
- Ground pickups on zones (`CAMP_PICKUPS` has no zone rows, which is fine).
- Re-offering zones at Change of Ground (§0; the owner's call).

## §10 Open items

- none (declined by the owner on 2026-11-20, never filed) ZG-1 to ZG-13,
  the 3D ground for the 51 home zones (§6, §8). Nothing in this plan is to
  be built.
- none (outside this plan, not approved here) the lost-context and
  no-WebGL fallback to 2D on the camps, the other half of the parity
  audit's gap 1 (§0, §9).
