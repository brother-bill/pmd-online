# 61 — Zone ambience implementation contract

Zone ambience augments the native painting with masked water animation and sparse
biome particles. It is cosmetic, local and service-free. It changes no collision,
movement, save data or multiplayer state. The app-local API is
`src/app/shared/lib/zone-ambience/zone-ambience-contract.ts`; all shared defaults and
resource caps live in `BALANCE.zoneAmbience`. This is implementation guidance.

## Sidecar schema (version 1)

Store authored JSON at `public/zone-ambience/<slug>.json`, served locally as
`zone-ambience/<slug>.json`. The file's `slug` must equal the selected zone's
registry slug. Neither the registry nor the zone manifest carries ambience data.
Version changes require a new parser branch; unknown versions fail closed.

```json
{
  "version": 1,
  "slug": "example-lake",
  "painting": { "width": 320, "height": 240 },
  "water": [
    {
      "id": "lake",
      "kind": "still",
      "outline": [{"x":20,"y":100},{"x":300,"y":100},{"x":300,"y":230},{"x":20,"y":230}],
      "holes": [[{"x":140,"y":130},{"x":170,"y":130},{"x":170,"y":160},{"x":140,"y":160}]],
      "shoreFoam": true
    },
    {
      "id": "inlet",
      "kind": "flowing",
      "outline": [{"x":20,"y":80},{"x":60,"y":80},{"x":60,"y":130},{"x":20,"y":130}],
      "direction": {"x":0,"y":1},
      "speed": 8
    },
    {
      "id": "waterfall",
      "kind": "falling",
      "outline": [{"x":20,"y":30},{"x":60,"y":30},{"x":60,"y":100},{"x":20,"y":100}],
      "height": 70,
      "footBand": [{"x":20,"y":90},{"x":60,"y":90},{"x":60,"y":100},{"x":20,"y":100}],
      "spray": true
    }
  ],
  "biome": "forest"
}
```

`painting` contains positive integer native image dimensions. `water` is required,
but may be empty for a biome-only sidecar. Each region has a unique, stable,
lowercase kebab-case `id`, a `kind`, a simple polygon `outline`, optional polygon
`holes`, and optional boolean `shoreFoam` (absent means off). Rings are open arrays
of `{x,y}`: do not repeat the first vertex. Either winding and fractional
coordinates are supported. Every ring has at least three vertices, nonzero area,
no duplicate adjacent vertices, no doubled-back edges and no self-intersections.

- `still` needs no additional data.
- `flowing` requires a finite nonzero `direction` vector and a finite positive
  `speed` in native pixels/second. Normalize the vector in the renderer: vector
  magnitude must not multiply authored speed. Divide components by their largest
  absolute component before computing the norm, so any finite nonzero vector
  remains normalizable without overflow or underflow.
- `falling` requires finite positive `height` in native pixels and a `footBand`
  polygon. Motion is always downward (+y); there is no falling direction field.
  The foot band is authored at the foot of the fall, wholly inside its water mask
  (outline boundaries permitted). Optional boolean `spray` defaults off.
  Height describes the fall's visual travel, not collision or an inferred image
  feature; it does not have to equal the outline's bounding-box height.

Holes are strictly inside the outline, mutually disjoint and non-nested. They
protect islands, banks and foreground objects. A foot band cannot cross, touch or
enclose a hole. The parser checks entire edges against concave outlines, not just
vertex containment. All polygon vertices must lie in `[0,width] × [0,height]`;
the right/bottom boundary is allowed but contains no sample beyond the image.

`biome` may be `forest`, `ice`, `desert`, `swamp`, `volcano`, `cave`, `plains`,
`beach`, `sky`, `relic`, or `false`. Absence asks the biome implementation to
infer from existing zone tags; `false` disables biome effects without disabling
water. An override selects the matching runtime biome effect; `sky` and `relic` allow explicit boss
painting selection without changing tag inference or the v1 format. Inference
uses the first matching tag in this fixed order: volcano, ice, swamp, forest,
desert, beach, cave, plains; no match means no particles. Defaults map those to embers, snow,
fireflies, leaves, dust, none, none, none respectively. Neither rates nor particle
counts are authored in JSON.

## Lava, lights, lamps and mood (version 1, optional)

Four optional root fields were added on 2026-11-22 (parent #4613). The version
stays **1**: each field is optional and absent means "none", so every sidecar
shipped before them (four friend areas, eight boss arenas) parses to exactly
what it says, which `zone-ambience-contract.spec.ts` asserts file by file. A
version 2 would buy nothing: a client older than these fields refuses an unknown
field and an unknown version alike. The parser stays strict, so a field it does
not name still rejects the whole file. Absent fields stay absent in the parse,
and a field authored as `[]` comes back as `[]`.

```json
{
  "version": 1,
  "slug": "example-crater",
  "painting": { "width": 320, "height": 240 },
  "water": [],
  "lava": [
    { "id": "caldera", "kind": "pool", "outline": [{"x":40,"y":120},{"x":160,"y":120},{"x":160,"y":200},{"x":40,"y":200}],
      "pulse": 2.5, "glow": 0.8 },
    { "id": "runnel", "kind": "flowing", "outline": [{"x":160,"y":150},{"x":300,"y":150},{"x":300,"y":170},{"x":160,"y":170}],
      "direction": {"x":1,"y":0}, "speed": 6 },
    { "id": "cascade", "kind": "falling", "outline": [{"x":200,"y":20},{"x":230,"y":20},{"x":230,"y":110},{"x":200,"y":110}],
      "height": 80, "footBand": [{"x":200,"y":100},{"x":230,"y":100},{"x":230,"y":110},{"x":200,"y":110}] }
  ],
  "lights": [
    { "id": "brazier", "x": 60, "y": 90, "radius": 40, "color": "#ff9a3c", "strength": 0.9, "flicker": "flame" }
  ],
  "lamps": [
    { "id": "gate-post", "sheet": "Garden_Lantern_Post.None", "x": 120, "y": 230,
      "lightOffset": {"x":0,"y":-28}, "radius": 48, "color": "#ffe0a0" }
  ],
  "mood": "volcanic"
}
```

- **`lava`** regions are validated exactly like water: the same `id` rule, simple
  open rings, holes strictly inside and disjoint, and the same foot-band rules
  for a fall. Water and lava share one id space, `maxRegions` counts both lists
  together, and `maxTotalVertices` counts every ring of both. Kinds:
  - `pool`: an optional `pulse`, the seconds one glow pulse takes (> 0).
  - `flowing`: `direction` and `speed`, as water's.
  - `falling`: `height` and `footBand`, as water's, with no `spray`.

  Every kind takes an optional `glow` in [0, 1]. `shoreFoam` and `opacity` are
  water's and reject on lava. When `pulse` or `glow` is absent the renderer
  picks a default; that default belongs to the lava ticket, not this contract.
- **`lights`** are glows painted into the art (a torch, a crystal, a lit window):
  `id`, `x`, `y` in painting px (inside `[0,width] × [0,height]`), `radius`
  (> 0, at most `maxPaintingDimension`), `color` as `#rrggbb`, `strength` in
  (0, 1] and `flicker`, one of `flame`, `steady` or `pulse`. Every field is
  required. At most `maxLights`.
- **`lamps`** are lamp PROPS the night stands on the painting: `id`, `sheet` (an
  objects-manifest key such as `Garden_Lantern_Post.None`, format-checked here
  as `Name_Parts` plus an optional `.Suffix`; whether the sheet exists is the
  renderer's question), the foot `x`/`y`, `lightOffset` from the foot to the
  light (up is negative y; the lit point must also be on the painting),
  `radius` and `color`. At most `maxLamps`. Lights and lamps share one id space.
  A light and a region may share an id.
- **`mood`** names the night's grade family: `temperate`, `forest`, `volcanic`,
  `arid`, `coastal`, `underwater`, `alpine`, `underground` or `eerie`. When it is
  absent, `zoneMoodFor(row, spec)` (`zone-mood.ts`) picks one: the sidecar's
  `biome` override if any (the boss arenas carry only the `arena` tag), then the
  row's habitat tags by priority (sea, volcano, cave, ice, mountain, sky,
  desert, badlands, swamp, ruins, beach, island, forest, then plains, pond,
  lake, river and camp as temperate), then `temperate`. The grades themselves
  belong to the night ticket.

Colors stay strings in the parse, so a file round-trips unchanged. The limits
are `BALANCE.zoneAmbience.limits.maxLights` (24) and `.maxLamps` (16); the
config is the source of truth, not these recorded values.

### Runtime pieces beside the sidecar

- `ZoneAmbienceDependencies.quality?: () => 'full' | 'light'`. Read it with
  `zoneAmbienceQuality(dependencies)`, which gives `full` when it is absent, so
  the boss-arena callers are unchanged. `DistrictScene.mountDistrictAmbience`
  supplies it live from `GraphicsSettingsService.preset()` through
  `ambienceQualityOfPreset`. Low and the software row are `light`. Medium, High,
  Ultra and Custom are `full`: Custom's rows are 3D levers, and tuning them
  does not ask the painting to thin out.
- `DistrictAmbience.spec()` returns the sidecar as parsed for this visit. It is
  null before the parse, when the parse failed, and after `destroy`. A map with
  no sidecar URL gets the empty spec its painting implies. The night and the
  lamps read this, never a second fetch.
- `DISTRICT_LIGHTING_DEPTHS.lightMap` (`stationLabel - 0.5`, the band
  `SQUARE_V5_LIGHT_MAP_DEPTH` already used, which is now defined as it) is over
  everything the world draws. `DISTRICT_LIGHTING_DEPTHS.emissive`
  (`stationLabel - 0.25`) is above the light map for what gives light (lava's
  glow, a lamp's flame), and still under the world's UI: signposts, prompts,
  names and bubbles.

### The zone night (`ZoneNight`, 2026-11-22)

A Friend Area visit (`ZoneScene.resolveDescriptor`) has `lighting: { lightMap:
true }`, so `TownLighting` darkens nothing there, and `ZoneNight`
(`features/town/scenes/zone/zone-night.ts`) draws the night as square v5 does:
one `LightMapLayer` the size of the painting at `DISTRICT_LIGHTING_DEPTHS.lightMap`.
Plot home grounds and story descriptors keep `zoneDescriptor`'s `lighting: {}`.

- **Ambient:** the mood's grade (`BALANCE.zoneNight.moods`: dawn, day, dusk and
  night per mood), eased on the town's own span by `zoneMoodAmbientAt`
  (`zone-mood.ts`), so a zone never runs ahead of the sky. `day` is white for
  every mood. `ZoneScene.outdoorLightingFrame()` returns the town frame with
  this ambient as its `tint`, so the ambience renderers see the mood frame.
- **Lights:** the sidecar's `lights`, plus one light per `lava` region
  (`zoneLavaLights`: centered on the outline's bounding box, its radius the box's
  half diagonal plus a reach beyond it). They are let in by the evening
  (`presentLights`).
- **Lava** outlines (minus their holes) are drawn full-bright after every light
  (`LightMapLayerOptions.fullBright`), so lava keeps its own color at night.
  Accepted: an actor standing in front of lava is full-bright with it, because
  the map has no depth per pixel.
- "Always daytime" gives the day ambient and no lights. Under reduced motion every
  light is steady. The redraw throttle is `BALANCE.lightMap.flickerRedrawMs`.
- `underground` and `underwater` follow the sky, muted: lighter, grayer nights.
- `ZoneScene.nightReport()` gives the mood, the ambient, each light's level,
  each lamp and the map's report.

### The placed lamps (`ZoneLamps`, 2026-11-22)

When the sidecar arrives with `lamps`, `ZoneNight` stands them up through
`ZoneScene.mountZoneLamps` (`features/town/scenes/zone/zone-lamps.ts`) and owns
them from then on.

- **Art:** each `sheet` resolves in the objects manifest through
  `objectSheetFor`, so `Campfire` finds `Campfire.Flip`. One load per sheet.
  The sprite's bottom edge sits on the foot (origin 0.5, 1), and it is y-sorted
  by the foot (`districtPropDepth`). Every lamp sheet the manifest carries is a
  single frame. The flicker is in the light.
- **A sheet the manifest lacks mounts nothing:** no sprite, no collider and no
  light. It is reported as an issue, which `ZoneScene.ambienceDiagnostics()`
  appends to the ambience's own. An atlas that will not load is the same once
  the load gives up, and its collider comes down. Never placeholder art.
- **Collider:** a foot inside none of the map's colliders is on walkable ground,
  and gets a footprint (`BALANCE.zoneNight.lamps.footprint`: a share of the
  frame's width, clamped, by 8 px, centered on the foot). It goes through
  `DistrictScene.addSolidRect`, before the art loads, as a point of interest's
  does. A foot already on a collider adds nothing. Decided in the renderer, not
  required of the author: a lamp put on open grass must still be solid.
  `district-physics.ts` only steps the world and has no colliders to add.
- **Light:** one `LampSchedule` on `BALANCE.lampLights`, the square's: staggered
  at dusk, a soft rise, a slow flame drift, out by day, steady under reduced
  motion, out under "Always daytime". Each drawn lamp adds two lights to the
  map at the schedule's level and reach: a head at `foot + lightOffset` (the
  sidecar's radius and color, `headStrength`) and a pool round the foot
  (`pool.radiusScale` of the radius, `pool.strength`). The evening lets them in
  (`presentLights`), as every other light. A lamp whose art has not arrived
  lights nothing yet.
- **Release:** the night destroys the lamps with itself (re-init, shutdown). The
  lamps also let go on the scene's own `shutdown` and `destroy`.

#### Shipped Friend Area nights: plains, badlands and desert (2026-11-22)

Nine sidecars (#1747), every Friend Area tagged `plains`, `badlands` or
`desert`. Each mood is the one its habitat tag already names, so writing it
down changes no grade. None sets `biome` or `lava`.

| Area | Mood | Water | Lights | Lamps |
|---|---|---|---|---|
| Beau Plains | temperate | the distant lake (1 still) | none | 2 `Garden_Lantern_Post`, a `Campfire_Set` |
| Sky Blue Plains | temperate | none | none | 2 `Lantern_Stone`, a `Campfire_Set` |
| Sacred Field | temperate | none | none | 2 `Lantern_Stone`, a `Campfire_Set` |
| Safari | temperate | none | none | an `Explorer_Campfire_Set`, 2 `Crafted_Iron_Lantern` |
| Wild Plains | temperate | none | none | a `Campfire_Set`, 2 `Garden_Lantern_Post` |
| Ravaged Field | arid | none | none | a `Campfire_Set`, 2 `Crafted_Iron_Lantern` |
| Magnetic Quarry | arid | none | none | 2 `Crafted_Iron_Lantern` at the quarry mouth |
| Thunder Meadow | arid | none | none | a `Campfire_Set`, 2 `Lantern_Stone` |
| Furnace Desert | arid | none | the sinkhole's glow (`pulse`) | an `Explorer_Campfire_Set`, a `Crafted_Iron_Lantern` |

`features/town/scenes/zone/friend-area-sidecars-plains.spec.ts` holds every
one to these rules. A later batch follows the same rules, in its own spec:

- **The painting is checked by SHA-256** against the tracked reference
  manifest (`docs/reference/zone-paintings/staging/feature/zone/manifest.json`;
  the paintings themselves left the repository on 2026-11-25),
  both in the spec and in the manifest's row, at the native size, which is
  also the sidecar's `painting` and the map's size.
- **The parse is strict and byte for byte:** the file parses to exactly
  itself (`toStrictEqual`), ends in a newline, and a wrong slug, a wrong
  size, a stray top-level field or a stray lamp field rejects it.
- **Flame offsets are measured per sheet** (the spec's `LAMP_ART` table: the
  centroid of the frame's bright warm pixels, off the CDN art). A lamp's
  `lightOffset` equals its sheet's row, and the head light lands inside the
  art's frame. Every sheet is in the objects manifest fixture, one frame
  each, and the art and the footprint stand wholly on the painting.
- **Clearances:** a lamp's art and its footprint stay 32 px or more from
  every exit rect (`EXIT_CLEARANCE`), and its footprint 32 px or more from
  the spawn (`SPAWN_CLEARANCE`). No footprint covers a station marker. A lamp
  that stands no footprint is measured with the one it would have, so being
  on collision is no way round these.
- **Reach is unchanged** for each of the roster's extreme bodies
  (`rosterBodies`): with the footprints standing, the spawn still floods to
  every cell it reached before (short of the footprints themselves), walks
  into every exit, and stands where it stood on every station.
- **A lamp that would wall ground off goes on the scenery's own collision
  instead.** A foot inside one of the map's colliders adds no footprint, so
  the lamp seals nothing. Magnetic Quarry's two lanterns and Ravaged Field's
  west lantern stand that way.
- **Every area lights its night:** at least one source, and every lamp and
  painted glow brightens the ground under it at midnight, on the mood's own
  ambient.
- **Water only where the painting has some.** Beau Plains' lake is a quiet
  `still` region (no foam), held inside the painted lake row by row, and is
  the only water on the nine.

### Caves, ruins and glacier sidecars (2026-11-22)

Ten Friend Areas ship a sidecar of mood, lights and lamps: the Caves (Echo,
Dragon, Boulder, Cryptic), the Ruins (Decrepit Lab, Power Plant), the Relics
(Ancient Ruins, both Aged Chambers) and the Glacier (Frigid Cavern).
`zone-ambience-caves-ruins-glacier.spec.ts` holds every one to its painting.

- **Mood:** `eerie` for the two Aged Chambers and Decrepit Lab, `underground`
  for the other seven. It is authored in every file, because the tags would
  pick otherwise for three of them: Power Plant and Ancient Ruins are tagged
  `ruins` (eerie), and Frigid Cavern is tagged `ice` (alpine).
- **Lights** sit on glows the art already paints: Echo Cave's ring and
  stalactite tips, Dragon Cave's skylight and emerald floor, Boulder Cave's
  yellow pools and crystal tips, Cryptic Cave's crystals and sparkles,
  Decrepit Lab's lightning tanks, red dome and screens, Power Plant's turbine
  ring, gauges and the cable's spark, Ancient Ruins' light shaft and sealed
  doors, the chambers' floor and wall glyphs, and Frigid Cavern's inlaid
  snowflake and painted glints. The spec checks that within half a light's
  radius the painting carries a pixel within 64 (RGB distance) of the light's
  color.
- **Lamps** are objects art the manifest carries (`Crystal_Lamp`,
  `Crafted_Iron_Lantern`, `Lantern_Stone`, `Tech_Lava_Lamp`,
  `Spooky_Candelabra`, `Spooky_Ghost_Lamp`), each whole on the painting with
  its lit point inside its own art. With every footprint `ZoneLamps` would
  stand up, each roster body still walks from the spawn into every exit, and
  no ground the spawn reached before is cut off. Decrepit Lab's two lava
  lamps stand on the benches, so they add no footprint.
- **Water and ice:** Echo Cave's four teal pools are `still` regions traced
  from the painting's two pool colors with `proposeWater`. Frigid Cavern's
  frozen disc is one `still` region at `opacity` 0.18, a faint sheen: the
  contract has no ice kind, and the disc is walkable floor. No other area of
  the ten paints water.
- No file sets `biome`, so particles stay what the tags infer (snow in
  Frigid Cavern, none elsewhere).
### Shipped: the mountains and sky (2026-11-22)

Mt. Deepgreen, Mt. Cleft, Mt. Moonview, Mt. Discipline, Darkness Ridge,
Rainbow Peak and Stratos Lookout carry sidecars with a `mood` (alpine, and
eerie for Darkness Ridge), two to four placed lamps each, the glows painted
into the art as `lights` (Mt. Moonview's moon and pine lights, Darkness
Ridge's hollows, clearing and crystals, Rainbow Peak's rainbows) and Rainbow
Peak's sea as two still regions. The other six paint no open water.
`zone-ambience-mountains-sky.spec.ts` holds them:

- each sidecar against its tracked painting (SHA-256 and native size), parsed
  strictly to exactly what the file says;
- each lamp's sheet in the objects manifest fixture, its `lightOffset` on the
  flame measured off the CDN art (the spec's `FLAME` table), its frame on the
  painting, its foot on or at the edge of walkable ground, and clear of the
  spawn, the exits, the stations and the other lamps;
- `ZoneLamps` mounting them with no issue and standing exactly the footprints
  the spec floods;
- every roster body's reach with those footprints as `extra`: no cell sealed
  off, every exit and station still reached;
- Rainbow Peak's sea: painted sea only, over 90% of it, all behind colliders.
### The beach and isle sidecars (2026-11-22)

Six Friend Areas ship a sidecar with water, lamps and a mood:

| Area | Mood | Water | Lamps |
|---|---|---|---|
| Shallow Beach | coastal | open sea (3 still, no foam), the surf on the sand (2 flowing landward, foam), three rock inlets (flowing, foam) | 2 tiki torches by the surf, 2 shell lamps by the huts |
| Ice Floe Beach | alpine | the sea between the floes (5 still, foam on every floe) | a campfire, 2 crystal lamps |
| Legendary Island | coastal | the horizon sea (2 still, no foam) and the cove under the bridge (2 still, foam); the crater is a lava `pool` | 3 stone lanterns: both shrines and the stair head |
| Southern Island | coastal | the open sea (5 still, no foam, its two offshore banks included) and the shallows ring (2 still, foam) | a tiki torch on the sandbar, a shell lamp and a tiki torch on the plateau |
| Final Island | coastal | none: the island floats over a transparent void, so `water` is `[]` | a campfire and 2 tiki torches at the path head |
| Enclosed Island | coastal | the open sea with the whirlpool's froth ring (2 still, no foam) and the whirlpool round the basalt (3 still, foam) | 2 shell lamps flanking the causeway, a tiki torch on the summit |

`zone-coast-real-zones.spec.ts` holds each one to its art: the painting's
SHA-256 and size, a strict parse equal to the file, the mood (also through
`zoneMoodFor`), water and lava owning only painted water and lava in that
painting's own palette (with the coverage it reaches), foam only on regions
whose whole shore meets painted ground, every region mounted by the real
`WaterRenderer` inside the visit budget, lamp sheets in the objects manifest
fixture, lamp feet and footprints on dry ground off every mask, and, for the
roster's largest, smallest and widest walkers, every station and the square exit
still reachable with the lamp footprints standing, each lamp in walking reach,
and no walkable cell over water or lava.

Rules these taught, for the next sidecar:

- **A water region's bounds are at most 254 px wide.** The renderer bakes 16
  frames side by side (`water.frameCount`, a 2 px gutter), and the strip must fit
  `maxAtlasDimension` (4096). A wider region is skipped with `Atlas limit: <id>`,
  so a sea wider than that is cut into strips that overlap by a few px.
- **At most eight regions per visit** (`maxTextures`, one texture per region).
  That pool is the sidecar's own atlases. A biome's mote, caustics or sheets
  and the lava glow come from a pool of their own (`maxDecorationTextures`,
  4), so eight regions and a biome always fit together. See "One visit's
  budget" below.
- **Foam where the whole shore is painted ground.** A seam between two regions is
  not a bank, so neighbors overlap rather than meet. A shallow bank out at sea
  foams nowhere. A region whose edge runs under a palm canopy (Shallow Beach's
  sea, Southern Island's deep sea) does not foam, or the foam would outline the
  leaves.
- **Read the painting, not the color.** On Legendary Island the sky and the cove
  are the same blue (0,159,247). The cove is the part under the bridge, where the
  bridge casts a shadow onto it.

They were traced offline from the decoded painting. A painted-water palette per
painting, with sparkles ringed by water folded in, was eroded by 2 px (4 px for
Southern Island's open sea). Its pixel-edge rings were then simplified with
Douglas-Peucker at a tolerance under that margin, with vertices on the painting's
edge pinned, so no simplified edge leaves painted water. Pieces over the vertex,
hole or atlas caps were split into strips.
### The sea Friend Areas (2026-11-22)

Six sidecars, held to their paintings by
`features/town/scenes/zone/zone-sea-ambience.spec.ts` (the painting's SHA-256
from the reference manifest, a strict parse, the water mask against the
painted water, lamp art in the objects manifest fixture, placement and reach).
None carries `biome`: the registry group still picks the `sea` effect, so the
bubbles and the caustics (drawn only over a sidecar's water) are unchanged.

| slug | mood | water | night light |
|---|---|---|---|
| treasure-sea | coastal | the open water round the wreck, three still regions, all on solid ground | two shell lamps on the sand |
| bountiful-sea | coastal | none: the lagoons are seabed in shade | two shell lamps at the foot of the middle house's stairs |
| serene-sea | coastal | none: the hollows are seabed | two shell lamps at the temple stairs, the two coral beds and two anemones |
| deep-sea-floor | underwater | none | the flower, ten star-flowers and six curls |
| deep-sea-current | underwater | none | the pedestal, the four painted lamps and both current bands |
| seafloor-cave | underwater | none | fifteen crystals |

A light sits on painted glow: the brightest pixel within 8 px of it is in its
painting's brightest 3%.

### The water Friend Areas at night (2026-11-22)

The seven pond, lake, river and marsh Friend Areas each carry a mood, lamps
and, where the painting has glows, lights. `zone-night-real-zones.spec.ts`
holds every one against its SHA-checked painting and its map's collision.

| Area | Mood | Water | Night light |
|---|---|---|---|
| Turtleshell Pond | temperate | unchanged (4 regions) | 3 `Garden_Lantern_Post`: the west bridge head, both sides of the sign |
| Waterfall Lake | forest | unchanged (8) | 2 `Lantern_Stone`, one on each ledge beside the falls |
| Rub-a-Dub River | temperate | unchanged (8) | 2 `Garden_Lantern_Post` on the south bank |
| Peanut Swamp | temperate | unchanged (7) | 7 cattail-tip lights (`pulse`), 2 `Lantern_Stone` on the meadow |
| Tadpole Pond | forest | new, 8 still regions | 2 `Garden_Lantern_Post` flanking the path in |
| Mystic Lake | underwater | new, 8 still regions | 20 glowing-orb lights (`pulse`), 2 `Crystal_Glow_Shroom` on the coral at the gate |
| Poison Swamp | eerie | new, 5 still pools | 5 faint pool glows (`pulse`), 4 `Crystal_Glow_Shroom` |

- Moods are authored, not left to the tags. Peanut Swamp is a bright meadow
  marsh, so it is temperate rather than its swamp tag's eerie. Mystic Lake's
  floor is the lake bed the walker crosses, so it is underwater.
- The three new sidecars were traced with `proposeWater` (`fitPx` with an
  equal erosion, enclosed specks under 80 px read as water, the lake split by
  `region` rects overlapping by 4 px), so they are conservative: about 72%
  (Tadpole), 73% (Mystic) and 92% (Poison) of the window's painted water, and
  no land beyond Tadpole's smallest lily specks (under 0.4%).
- Every lamp's base is off the water and at least 24 px from every station,
  and its art, footprint and lit point stay 8 px clear of every exit. With the
  footprints `ZoneLamps` stands up, the reach flood loses only the cells the
  footprints cover, for every roster body.

### Lava surfaces (`LavaRenderer`, 2026-11-22)

`DistrictAmbience` registers a `LavaRenderer` when the sidecar has `lava`, on the
visit's shared budget and the mount's one read of the painting (README:
`features/town/scenes/district/ambience/lava/README.md`).

- **Surfaces** are strips baked from the painting's own pixels inside each mask,
  as water's are: a `pool` pulses toward its own hottest painted color, a
  `flowing` region's crust slides along `direction` (two cross-faded copies, no
  seam), and a `falling` one slides down while its foot band churns. Frame 0 is
  the painting exactly. They sit in the painting's band (`DISTRICT_DEPTHS.below +
  1`), take no town tint, and the night's light map keeps them full-bright.
- **Halos** are one soft disc texture stretched over each region, ADD at
  `DISTRICT_LIGHTING_DEPTHS.emissive`. Their alpha follows the frame's
  `emissiveStrength` (0 by day) and a pulse or a flame flicker.
- **Defaults** for an absent `pulse` or `glow` are the night's:
  `BALANCE.zoneNight.lava.pulseSeconds` and `.glow`.
- **Reduced motion** holds frame 0 and a steady halo. **Light** quality bakes
  half the frames (6, not 12) and a quarter-size halo texture, and holds the
  halo steady. A live switch rebuilds the textures from a fresh read.
- **Budget:** two textures whatever the region count: the atlas (one row per
  region) from the authored pool, the halo from the decoration pool. Retained
  bytes are the two textures' area × 8.

### One visit's budget (`ZoneAmbienceBudget`, 2026-11-22)

Water, lava and the biome mount on ONE budget per visit, at the same time.
The biome reserves its mote at once, while the water and the lava still wait
on the painting's pixels. When the River group got fireflies (#1746), that
mote took the last of the eight textures, and Rub-a-Dub River's eighth region
(the east waterfall) stayed a still painting. Shallow Beach, Southern Island
and Waterfall Lake lost a region the same way. So authored content comes first,
whatever order the renderers mount in:

- **Two texture pools.** `maxTextures` (8) holds the authored atlases: a water
  region each, plus the lava strip. `maxDecorationTextures` (4) holds what is
  drawn over them: the biome's mote, caustics or weather sheets, and the lava
  glow. The largest decoration any group asks for is three (a volcano's sheet,
  embers and glow).
- **One byte budget** (`resourceBudgetBytes`, 32 MiB, unchanged). Before any
  renderer starts, `DistrictAmbience` claims the authored atlases' bytes
  (`waterAtlasClaim` + `lavaAtlasClaim`). The claim is read from the outlines
  alone and is an upper bound on what the atlases then take. Decoration can
  only spend what is left beside that claim. A refusal still leaves the
  painting and records `Visit resource budget: <what>`.
- **Particles** (spray, glints, motes, sheet sprites) share `maxParticles`
  (128). The most any shipped zone mounts is 88 (Rub-a-Dub River at night on
  Full).

`features/town/scenes/zone/zone-ambience-budget.spec.ts` holds every sidecar
in `public/zone-ambience/` to it. It mounts the real `DistrictAmbience` on the
decoded painting, with the zone's registry row and weather sheets, on Full by
day, Full at night and Light at night. Each one must be ready, with no issue
and every water and lava region on, inside every limit, and with its authored
atlases inside their claim. A new sidecar that would not fit fails there, not
in a browser. On 2026-11-22 the largest was Enclosed Island at 22.8 MiB, and
the most textures any zone held was 9.

### Moonlight on the water (`WaterRenderer` glints, 2026-11-22)

At night still and flowing water catches moonlight: sparse glints over the
water masks (`core/scenes/district-kit/ambience/water/water-glints.ts`, tuning
`BALANCE.zoneAmbience.water.glint`). The water shimmer underneath is unchanged
and is still graded dark by the light map or the town tint.

- **Placement** is read once from each region's own mask when the painting is
  read: about one glint per 700 px of water, at hashed spots (`hashString` of
  zone, region and `glint`, never the gameplay RNG), each kept only when its
  whole plus (two pixels each way) lies on that region's mask and on painted
  pixels, at least 10 px from the region's other glints. Falls get none (they
  have streaks and spray). 24 at most a renderer, taken evenly through the
  regions.
- **Drawing:** each glint is two bars (across and down) from Phaser's built-in
  `__WHITE` texture, ADD in a pale moon blue at
  `DISTRICT_LIGHTING_DEPTHS.emissive`, over the night's light map. They take no
  town tint and register no lighting.
- **Night only:** the sprites are made at the first frame whose
  `emissiveStrength` is above 0 (dusk), never by day, and their alpha is the
  glint's level × `opacity` × that strength, so they rise with the evening and
  are gone by morning. "Always daytime" gives none.
- **Twinkle:** each glint is lit for 30% of its own 2.6-4.8 s period, one
  sine hump stepped to 4 levels (arms 0-2 px). **Reduced motion** keeps the
  glints but holds each at its own steady level (at least 0.4), so nothing
  blinks. **Light** quality draws every third glint (8, not 24) in 2 steps with
  1 px arms, and a live switch remakes only the glint sprites.
- **Budget:** no texture and no bytes. Each glint is 2 sprites counted
  against the visit's `maxParticles` (128): 48 on Full, 16 on Light, from dusk.
  A refusal leaves the water running and records an issue.

### The forest sidecars (2026-11-22)

The nine forest Friend Areas (registry tag `forest`, kind `friend-area`) each
ship a sidecar: Healing, Mushroom, Transform, Secretive and Mist-Rise Forest,
Jungle, and Flyaway, Overgrown and Energetic Forest. Every one has `mood:
forest`, no `biome` (the tag already picks the leaves), two to four lamps, and
the glows painted into its art as `lights`. Healing Forest's four pools,
Jungle's root pool (in three reaches, to stay under 64 vertices a ring) and
Mist-Rise's two ponds are `still` water.

- **Water** is the painting's own water color window, cut away from every pixel
  a walker's body can cover (the arrival's flood, all three roster bodies),
  eroded by 1 px and simplified by 1.5–2 px, so the polygon stays on painted
  water.
- **Lamps** are art the objects manifest already carries: `Lantern_Stone`,
  `Lantern_Paper`, `Crystal_Glow_Shroom` (Mushroom and Secretive),
  `Cottage_Acorn_Lamp` (Transform and Energetic) and `Beach_Tiki_Torch`
  (Jungle). `lightOffset` is the flame's place in each sheet, measured off the
  art: Lantern_Stone (-1, -19), Lantern_Paper (0, -16), Crystal_Glow_Shroom
  (0, -14), Cottage_Acorn_Lamp (0, -10), Beach_Tiki_Torch (0, -36).
- **Placement** rules, which `forest-zone-ambience.spec.ts` holds every sidecar
  to: a foot within 16 px of ground the arrival walks on, never on water, at
  least 32 px from every station, exit and other lamp. The footprints the real
  `ZoneLamps` stands up seal no ground and change no station's or exit's
  approach, for every roster body.

## Parsing and coordinates

Use `parseZoneAmbienceSpec(unknown, expectedSlug, actualImageDimensions)` before
mounting anything. The optional image argument allows early validation before
image loading; mounting still requires validation against the loaded image's
native dimensions. A mismatch rejects the entire sidecar. All coordinates refer
to the original painting/world pixel plane, before camera zoom, CSS transforms,
UI magnification or device pixel ratio. Position ambience at the painting's world
origin; never multiply geometry or speed by `zoneZoom`.

`zone-ambience-presentation.ts` describes a runtime-only native-to-world mapping
for existing renderers and the boss backdrop. It adds no sidecar field, geometry
schema, rendering owner, resource budget or event clock. Omitted presentation is
identity: scale 1, origin (0,0), no clipping and no depth override, preserving
existing district output. `identityZoneAmbiencePresentation(depth?)` and
`nativeCoverZoneAmbiencePresentation(native, room, depth?)` return frozen
configuration, including copied/frozen origin and crop. Explicit optional depth
is carried unchanged (including zero); consumers retain their depth defaults
when absent. Inputs are positive finite painting/room dimensions in pixels.

The cover helper takes the existing room rectangle and computes
`s = max(1, ceil(max(room.width/native.width, room.height/native.height)))`,
`cropX = floor((native.width - room.width/s)/2)` and equivalently `cropY`.
Native crop extents are `room.width/s` and `room.height/s`; retain fractional
extents. `projectZoneAmbiencePoint` maps native (x,y) to
`(room.x + (x-cropX)*s, room.y + (y-cropY)*s)`. This projection includes no
camera zoom, UI scale or DPR.

`clipZoneAmbienceSprite` intersects a sprite's native top-left rectangle with
the presentation crop. Its `crop` result is relative to the source frame:
left/top intersection offsets and surviving width/height are divided by
`nativeScale` (positive native pixels per source-frame pixel, default 1).
This scale is independent of the cover scale. Empty or edge-only intersections
return `visible: false` and a zero crop. Apply the frame crop while keeping the
sprite's original projected position and scaling its native size by `s`; do not
move it to the intersection origin. With identity there is no clipping, including
for sprites extending beyond the painting.

The v1 unknown-fields policy is strict rejection at every object level, including
points and discriminated region fields, lights and lamps. Unknown kinds,
versions, moods, flickers, non-finite numbers, invalid geometry and duplicate ids
also reject the entire file. The
parser returns a fresh copy or `null`; it never returns partial success. The
current bounds are 32 regions (water and lava together), 64 vertices per polygon,
eight holes per region, 512 total vertices including holes and foot bands of both,
24 lights and 16 lamps. Painting dimensions are
capped at 4096 per axis and 4,194,304 pixels. The source of truth for limits is
`BALANCE.zoneAmbience.limits`, not these recorded values.

A missing file, failed request, malformed JSON, `null` parse result or mismatched
image leaves the original painting intact. Loading and parsing belong in the
consumer, not this pure contract. Do not hide, replace or partially animate the
painting during loading. Sidecar URLs use validated registry slugs; no user path
is accepted.

## Masks, precedence and rendering

`orderZoneWaterRegions` returns a new stable ordering: still first, then flowing,
then falling. Higher precedence owns an overlapping water pixel; equal kinds
use authored array order, with the later region winning. Build each region mask
as outline minus holes, then subtract higher-priority masks from lower-priority
masks before compositing. A hole excludes its own region; it does not erase
another region. Authors should repeat an object-protection hole in every region
covering that object. Foam, foot bands and spray must respect the effective mask
and protected holes. Foam is drawn inward from both exterior and hole shores;
never paint a bright contour over dry ground.

Water should use bounded, reusable frame atlases or masked texture overlays with
native-pixel sampling, subtle phase variation and lighting-composed tint. Keep
the underlying painting visible. Still water uses slow ripples; flowing water
advects phase along the normalized vector at authored speed; falls advect
vertically with a separate foot-band highlight and optional spray. Particle
emitters are bounded pools. Biomes use sparse presets rather than screen-filling
weather. The two implementations consume the existing balance section without
requiring another edit there: rates, wavelengths, amplitudes, opacities, frames,
shore width, spray/biome counts, lifetimes, size, velocity and gravity are already
centralized. Authored speed, flow vector, height and geometry remain region data.

Caps apply to the combined visit, not independently to every region or renderer:
at most eight textures, 128 particles and 32 MiB retained derived resources;
atlas dimensions/pixels are bounded separately. Charge retained CPU and GPU
copies at `retainedBytesPerPixel` and sum every atlas frame's storage. A whole
painting fitting the cap does not imply a multi-frame atlas fits it. Release
scratch canvases/readbacks after baking. If allocations would exceed a cap,
leave the native painting visible and record a diagnostic; never allocate first
and check afterward. No mandatory shader, render backend or Phaser object type
is part of the JSON schema.

## Shared renderer lifecycle

Water and biome factories receive `ZoneAmbienceDependencies`, plus their own
Phaser scene/resources outside the data shape. Dependencies are getters/callbacks:

- `isVisitValid()` fences asynchronous sidecar loads, atlas construction and
  mounting. Check after every await and before every mutation. A stale visit
  releases its resources and resolves readiness false.
- `reducedMotion()` reads the effective current preference, including game
  settings. Read during updates and resume; do not capture only its initial value.
- `lightingFrame()` reads the current composed outdoor lighting frame.
- Optional `registerLighting(target)` returns an existing lighting registration;
  destroy that registration with its associated object. Without registration,
  compose tint from the getter. Do not double-apply lighting or grade a previous
  frame's already-graded tint.

Both implement `ZoneAmbienceRenderer`: `ready` resolves a boolean without
rejecting, `update(deltaMs)`, `suspend()`, `resume()`, `destroy()`, and
`diagnostics()`. Readiness means resources have mounted for the current visit;
failure, destruction before mounting or stale work resolves false. Suspension
may occur during loading: a suspended renderer must not start animation when
loading completes. Already-resolved readiness remains settled after destruction.

Ignore negative/non-finite deltas; clamp positive deltas to
`BALANCE.zoneAmbience.maxDeltaMs`. Suspended renderers do no phase/particle work.
Resume only if the visit remains valid, without accumulating suspended elapsed
time. Reduced motion uses frame zero/static water accents and suppresses spray
and moving biome particles; switching it on removes existing moving particles.
Lighting may continue updating static accents. `destroy()` is idempotent,
cancels pending work, releases all owned objects/listeners/resources and lighting
registrations, and makes subsequent update/suspend/resume calls harmless.
Diagnostics returns a fresh snapshot and copied issues array, covering lifecycle
state, mounted region/particle/texture counts and retained bytes. Never expose
an emitter or mutable renderer collection through diagnostics.

### The shipped volcano sidecars (2026-11-22)

Volcanic Pit, Crater and Scorched Plains ship `lava`, `lights` and `mood:
volcanic` (`zone-volcano-lava.spec.ts` holds them to the paintings):

| Zone | Lava | Lights | Full atlas |
|---|---|---|---|
| Volcanic Pit | six `falling` falls (foot band = the splash), the sea as six `pool` strips (`pulse` 4, `glow` 0.6) | none: the sea lights every walkable point | 16.7 MB |
| Crater | fifteen small `pool` vents and pools. The red-hot rings are walkable ground, not lava | `rings` (pulse), one glow per edge pool | 0.7 MB |
| Scorched Plains | the eight molten stump tops, as `pool` | `plain-heat` (pulse), the two edge embers | 0.4 MB |

None ships a `flowing` region: none of the three paints a lava river. None ships
a lamp, since no reachable spot is dark. The rules the spec holds: masks own at least
97% of the painted molten pixels, and at most 3% of what they own is anything
else. At full night every point a walker reaches reads at least 0.3 luma under
the lava's and the sidecar's lights, and each authored light is needed for
that. The walk is the map's, and no reachable foot stands on a lava mask.

## Downstream authoring workflow

1. Select the existing zone slug and inspect its native painting dimensions.
   Work in those pixels in an image/polygon editor, regardless of in-game zoom.
2. Trace visible water into simple polygons. Assign stable region ids, protect
   islands/foreground art with holes, and add directional flow only where the
   painting supports it. Trace the waterfall foot band explicitly; choose foam
   and spray sparingly. Split complex polygons rather than exceeding the limits.
3. Save the versioned sidecar under the slug path. Run the shared parser with
   the image dimensions in the authoring validator. Treat any error as rejection
   of the whole asset; fix it rather than dropping a bad region.
4. Preview native-scale and zoomed rendering, overlaps, holes, lighting changes,
   live reduced-motion changes and resource diagnostics. Test rapid zone changes
   and leaving during load; no object from the previous visit may mount later.
5. Ship sidecars and consumer wiring in their respective leased lanes. No zone
   registry generation, shared wire-contract edit, migration or OpenAPI step is
   required. Renderer tests should cover visit invalidation, suspension during
   loading, allocation failure, copied diagnostics and repeated destruction.

## Lava palette proposal (`lava-proposal.ts`)

`proposeLava(slug, PixelBuffer, { palette, traces })` is lava's counterpart, and
pure like water's. Lava is painted in a few flat colors, so it reads EXACT
palette entries, not an HSL window. Each trace names a clip box, a kind and that
kind's fields, and optionally its own palette. Every 4-connected piece in the
clip becomes one region (`id`, `id-2`, … largest first), with rock islands cut
as holes. Specks under `minHolePx`, holes past the region cap and diagonal
pinches are filled, so the rings never touch themselves. `enclosedBy` fills
what the palette and those colors enclose, for a molten top whose heart shares
the ground's colors. Rings are simplified with Douglas-Peucker at the smallest
tolerance in `LAVA_TOLERANCES_PX` (from `minTolerancePx`) that fits the vertex
cap and parses. A fall's foot band is the outline below `footY`. What cannot be
traced is an issue, never a box. The three volcano traces are
`volcano-lava-traces.ts`, and the spec asserts that they reproduce the shipped
`lava` exactly.

## Color-mask proposal/export tool

The optional authoring helper is pure (`district/ambience/authoring/water-proposal.ts`):
`proposeWater(slug, PixelBuffer, options)` accepts native RGBA pixels from an
already-loaded painting or CORS canvas. It reuses `extractWaterMask`'s HSL
threshold, four-neighbor connectivity, minimum component area and erosion.
Pixel edges become open polygons with holes; bounding rectangles never become
water. Ring order and generated `water-1`, `water-2`, … ids are deterministic for
identical input/options. Assign meaningful stable ids before shipping.

This is a proposal/export tool, never production detection. It writes neither
files nor CDN data. The test API dynamically imports it only when
`isDevMode() || environment.debugHooks`; a production admin grant does not enable
it. The optimized e2e build needs no `?debug`. Preview uses one removable graphics
object, no atlases or particles; canvas readbacks are released immediately.
It adds no runtime water/biome budget or gameplay RNG stream.

1. Open the native zone art in an image editor and inspect its dimensions. Enter
   the corresponding playable zone with `await __pmdTestApi.enterZone(slug)`.
   The API reads the active zone's original loaded painting through a canvas,
   before lighting, camera zoom, CSS magnification or DPR. If CORS permission is
   missing or pixels cannot be read, it returns an issue and no proposal.
2. Tune the color window in the console. The values below are an illustrative
   starting window, not an automatic water classification:

   ```js
   const options = {
     mask: {
       hue: [180, 210], minSaturation: 0.8,
       minLightness: 0.3, maxLightness: 0.7,
       minRegionPx: 16, erode: 1
     },
     simplifyPx: 0.5
   };
   const result = await __pmdTestApi.proposeZoneWater(options, true);
   console.log(result);
   ```

   Hue endpoints are inclusive degrees (0–360); saturation/lightness are 0–1.
   Minimum component size is measured after integer erosion passes. Erosion
   removes the border too, matching the shared mask helper. Start with erosion
   zero when tracing reaches that run off the painting. There is no hue wrap;
   use separate passes for a window straddling 0°. Repeat the call to replace
   the preview. `await __pmdTestApi.clearZoneWaterPreview()` explicitly removes
   it; shutdown, restart, destruction and stale import completion also clean up.
3. Inspect `selectedPixels`, `componentCount`, `issues` and every outline/hole.
   Preview outlines are cyan and holes gold. Blue roofs, sky, statues or props
   sharing the selected palette can survive: discard those components manually.
   A minimum size rejects specks, not large non-water objects. White waterfall
   pixels have low saturation, so cyan selection misses them; dark water may
   fall below the lightness floor. Trace those reaches by hand or run another
   window and reconcile its results. Do not broaden a window blindly until it
   labels the whole scene water.
4. Trim polygons in native painting coordinates. Zero tolerance removes only
   collinear vertices; positive `simplifyPx` removes positive-turn corners inward
   (expanding protected holes), bounding displacement using the original edge
   vertices, so repeated removals cannot accumulate drift. The contract parser
   guards simplicity and containment. If simplified topology is invalid, the
   exact ring is tried; if neither fits the contract, that region is omitted
   with an issue. Touching holes/pinched boundaries need manual tracing. Split
   complex reaches or reduce detail deliberately; never export unresolved
   issues as a claim that every selected component was included.
   `fitPx` (2026-11-22) is the two-sided cut for a curved shore, which keeps
   most of its staircase corners under `simplifyPx`: Douglas-Peucker on every
   ring, kept only when every pixel center the fitted region covers is selected
   water in the UN-eroded window. Pair it with an erosion at least as large
   (`erode: 3, fitPx: 3`), which leaves the margin the fit cuts into. A fit
   that leaves the water or changes topology falls back to `simplifyPx`. Mind
   the visit's eight textures too: each water region bakes its own atlas, so
   a sidecar ships eight regions at most, each under ~250 px wide (16 frames
   must fit `maxAtlasDimension`). Split a big lake with the mask's `region`
   rect, and overlap neighboring rects by the erosion so no seam is left still.
5. Proposals default to `kind: "still"`. Classify flowing reaches with a nonzero
   direction vector and native-pixel speed; classify falls with explicit height
   and a hand-authored foot-band polygon. Keep the foot band inside the reach
   and away from every hole. Assign shore foam and spray deliberately. The color
   helper cannot infer direction, speed, height, foot bands or white fall edges.
6. Copy/export `JSON.stringify(result.proposal, null, 2)` from the console (browser
   DevTools `copy(...)` can copy it), edit the authored data, and save it manually
   as `public/zone-ambience/<slug>.json`. Validate the entire edited object with
   `parseZoneAmbienceSpec(data, slug, { width, height })` using the actual native
   art dimensions. A null parse means fix the asset before shipping; strict
   unknown-field, polygon, hole and total-vertex limits apply to the full file.
7. Compare native and zoomed views at day and night, overlap/shore/foot-band
   boundaries, and with reduced motion both enabled and changed during a visit.
   Inspect the combined water/biome resource diagnostics, and change zones while
   work is pending. Clear the debug preview before judging rendered ambience.

## Open items

- none (nothing left undone: an implementation contract; every sidecar group
  it describes shipped by 2026-11-22, and each new sidecar is held by the
  budget and real-zone specs named above)
