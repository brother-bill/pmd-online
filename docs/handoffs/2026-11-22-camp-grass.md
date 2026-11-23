# Camp 3D grass and shrubs: Forest camp (supersedes #4614)

Owner, 2026-11-21: "if we can make better grass (more abundant without
dropping frames), make it better looking, and more variance in the
shrubbery, the base camps/forests would look a lot better."

Scope: the 3D base camp on the Forest terrain
(`src/app/features/home/view-3d/camp/`). Built in small committed steps.

## Step 1: what draws grass and shrubs today (before)

### Files

| What | File | Draws |
|---|---|---|
| Grass tufts | `view-3d/camp/camp-3d-grass.ts` (`CampGrass`, `scatterCampGrass`) | ONE `InstancedMesh` (`camp-3d-grass`) of one tuft shape |
| Tuft shape | `view-3d/camp/camp-3d-foliage-geometry.ts` (`grassTuft(9)`) | 12 blades x 4 segments = 96 triangles a tuft |
| Grass material | `view-3d/camp/camp-3d-materials.ts` (`grassMaterial`) | Lambert, vertex colors, wind sway |
| Shrubs (bushes) | `view-3d/camp/camp-3d-foliage.ts` (`CampFoliage`, `bush:0..2`) | one `InstancedMesh` per bush variant, three variants (`BUSH_PALETTES`, `bush(11 + v)`) |
| Ferns, flowers, rocks | `view-3d/camp/camp-3d-foliage.ts` | ferns one draw, flower heads + stems two, rocks four |
| Numbers | `config/camp-3d.config.ts` (`CAMP_3D.grass`, `CAMP_3D.cover`) | `grass.tufts` 18,000, `cover.bushes` 240 |
| Presets | `shared/config/graphics.config.ts` (`GRAPHICS.presets`) | `foliageDensity`, `coverShare` |

### Grass today

- Scattered once at full density from a seed hashed from the camp's terrain
  id (`mulberry32(hashString('camp-3d-grass:<terrain>'))`), on grass ground
  only (`grassGround`: off the yard's dirt and the path, out of the pond,
  off the tree bank, above any drop), within `CAMP_3D.grass.reach` (34)
  of the camp's center. The Forest grows `biome.grass.share` 1 of
  `grass.tufts`.
- A setting draws the first `floor(scattered x foliageDensity)` tufts, and
  none below `CAMP_3D.grass.fromDensity` (0.5).
- Every tuft is the same shape; per instance it varies only in turn, scale
  (0.8..1.5), stretch (0.8..1.3) and the ground's own grass color
  (`world.grassColour`, x 1.05).

| Preset | `foliageDensity` | Grass tufts drawn | Triangles (96 a tuft) | Draws |
|---|---|---|---|---|
| software | 0.35 | 0 | 0 | 0 |
| low | 0.35 | 0 | 0 | 0 |
| medium | 0.6 | 10,800 | 1.04M | 1 |
| high | 0.85 | 15,300 | 1.47M | 1 |
| ultra | 1 | 18,000 | 1.73M | 1 |

(18,000 scattered on the real Forest camp: `CAMP_3D.grass`'s own comment
records High's 15,300 on 2026-11-02.)

### Shrubs today

- `cover.bushes` 240 candidate points from `CampFoliage`'s cover scatter
  (`mulberry32(77)`, one stream for flowers, ferns, bushes and rocks), on
  wild ground only (off the camp's edge, or on its tree bank), never in the
  camera's view lane, and inside the camp only where the bush's footprint
  stays on the bank. Each takes one of three variants at random.
- A setting draws `floor(placed x max(bushFloor 0.5, foliageDensity) x coverShare)`
  of each variant.

| Preset | Share of placed bushes drawn | Bush variants | Draws |
|---|---|---|---|
| software | 0.5 x 0.25 = 0.125 | 3 | 3 (each cast into no shadow map: software has none) |
| low | 0.5 | 3 | 3 |
| medium | 0.6 | 3 | 3 |
| high | 0.85 | 3 | 3 |
| ultra | 1 | 3 | 3 |

All three bush variants are the same build (`bush()`: 3 or 4 leaf-card
clumps) in three greens, so they read as one shrub in three colors.

### Constraints carried into the next steps

- `camp-3d-scene.spec.ts` holds the draw budget EXACTLY
  (`CAMP_3D.drawBudget`, `CAMP_3D.worldCalls`), so a new instanced draw
  re-records those numbers on purpose.
- `camp-3d-chunk.spec.ts`: the camp chunk was 174,082 B gzip on
  2026-11-22 against a 175 KB ceiling (5,118 B of room).
- Low and software must not draw more than they do today: no grass at all.

## Step 2: denser grass, three tuft variants (after)

- `CampGrass` is now a group (`camp-3d-grass`) of one `InstancedMesh` per
  variant (`camp-3d-grass:lawn`, `:clump`, `:tall`), all on the one grass
  material. The shapes are `CAMP_3D.grass.variants`, built by
  `grassTuft(seed, shape)`, and `SLICE_TUFT` keeps the old 96-triangle
  tuft byte for byte.
  - lawn: 9 blades x 3 segments, 54 triangles, half of the scatter.
  - clump: 14 short broad blades x 2 segments, 56 triangles.
  - tall: 7 long leaning wisps x 4 segments, 56 triangles, grown in the
    patches of their own noise (up to twice their 0.2 share inside a
    patch, none in the open).
- `CAMP_3D.grass.tufts` 18,000 to 30,000. No variant costs more than 56
  triangles, so 30,000 tufts stay under `triangleBudget` (18,000 x 96,
  the old Ultra lawn) at every preset: denser, but no more geometry.
- Per tuft, from the camp's seeded stream: variant, turn, scale, stretch
  (with a +/-15% height jitter and taller in the wisps' patches), hue
  shift (+/-0.02 turns) and lightness (+/-8%) over the ground's own grass
  color.
- Keep-outs (`campCoverKeepOut`): the yard's grid, each way off's trigger
  (the gate) and Sudowoodo's stall box, each 6 painting px wider. The
  scene computes them once and hands them to the grass and the shrubs.

### Grass per preset, the real Forest camp (new player's yard)

Measured by building `CampGrass` on `public/maps/heightmaps/forest.png`
with the map's ways off and the stall (the probe behind
`camp-3d-forest-cover.spec.ts`).

| Preset | Before: tufts | Before: triangles | After: tufts (lawn/clump/tall) | After: triangles | Draws before / after |
|---|---|---|---|---|---|
| software | 0 | 0 | 0 | 0 | 0 / 0 |
| low | 0 | 0 | 0 | 0 | 0 / 0 |
| medium | 10,800 | 1,036,800 | 17,999 (8,913/5,666/3,420) | 990,118 | 1 / 3 |
| high | 15,300 | 1,468,800 | 25,498 (12,626/8,027/4,845) | 1,402,636 | 1 / 3 |
| ultra | 18,000 | 1,728,000 | 30,000 (14,855/9,444/5,701) | 1,650,290 | 1 / 3 |

So the lawn has about 1.67x the tufts at every preset that draws grass,
with 4-5% fewer triangles. It costs two more draws at Medium and up, and
nothing at Low or software.

## Step 3: three more shrubs (after)

- `shrub(kind, seed)` in `camp-3d-foliage-geometry.ts`, procedural, on
  the same leaf-card canopy as `bush()`:
  - upright: four narrowing stacked clumps, about 1.3 tall.
  - spreading: a ring of small low clumps round a crown, about 1.6
    across.
  - flowering: a round bush whose top takes a pale pink blossom.
- Only the Forest grows them (`cover.shrubs` 120 in its biome row,
  `CAMP_3D.cover.shrubs` 0 for every other camp, so no other camp gains a
  draw).
- They come from their own stream, seeded from the camp
  (`camp-3d-shrubs:<terrain>`), so the bushes, ferns, flowers and rocks
  stay where they were. Each one is placed only where its whole
  footprint (radius x scale, each way) is on the bushes' ground (wild
  ground, off dirt and paths, out of the pond and the camera's lane) and
  outside every keep-out.
- They are drawn as extra bush variants: the same share by setting, the
  same camera bounds and fade, and the scenery keep-out circles.
- On the real Forest camp the shrubs show 14 / 60 / 71 / 101 / 120
  (software / low / medium / high / ultra). The bushes are unchanged:
  28 / 119 / 142 / 203 / 240, before and after.

### Draw budget (re-recorded, `CAMP_3D.drawBudget`, held exactly)

| Pass | Full before | Full after | Light before | Light after |
|---|---|---|---|---|
| main | 74 | 79 (+2 grass, +3 shrubs) | 73 | 76 (+3 shrubs) |
| shadow | 41 | 44 (+3 shrubs) | 0 | 0 |
| AO | 18 | 18 | 0 | 0 |

`CAMP_3D.worldCalls` 37 to 42.

### Chunk

`camp-3d-chunk.spec.ts`: 174,082 B before, 175,318 B after, gzip
(+1,236 B). That is 3,882 B under the 175 KB ceiling, so no lazy split
was needed.

## Step 4: the other six camps (2026-11-23)

Owner: "need to assess other places too." Every camp already had the
three tuft variants from step 2 (the variants are `CAMP_3D`'s), each at
its own `grass.share` and the Forest's mix. Only the Forest grew shrubs.

### The levers (one commit, no camp changed)

- `CampBiomeGrass` (`camp-biome.config.ts`): `share` as before, plus
  `mix` (the lawn, clump and tall parts of the scatter, tall still grown
  in its patches), `height` (a factor on every tuft's height) and
  `tint` (lean the ground's grass color toward a hex by an amount).
  Height and tint cost nothing; only the mix moves triangles, and only
  by the 2 triangles a clump or wisp costs over a lawn tuft. Absent, the
  Forest's: the Forest's scatter is the same tuft for tuft
  (`camp-3d-grass.spec.ts` holds it).
- `forest.palettes.shrubs` (`CampBiomeShrubPalettes`): a camp's own
  colors for the three shrub kinds, the flowering one's light its
  blossom. `shrub(kind, seed, pal)` takes it.
- `cover.shrubsFrom`: the shrubs show only from this foliage density up.
  Every camp but the Forest sets `CAMP_3D.grass.fromDensity` (0.5), so
  Low (0.35) and the software row draw exactly what they did. The Forest
  keeps its shrubs on every row, as step 3 shipped them.
- `camp-3d-cover.spec.ts` (was `camp-3d-forest-cover.spec.ts`): every
  3D camp at full size, on its own heightmap, map exits and stall. Per
  camp it pins the tufts per variant and the shrubs per preset (the
  table below). It holds Low and software to no grass and no more shrubs
  or draws than before. It caps grass plus shrub triangles from Medium
  up at the camp's old lawn (its old share of 18,000 tufts of 96
  triangles, times the setting's density). It checks the keep-outs (no
  tuft or shrub in the yard, a way off or the stall) and that a second
  build is identical.

### Per camp

| Camp | `grass.share` | Mix (lawn/clump/tall) | Height | Tint | Shrubs | Shrub palette |
|---|---|---|---|---|---|---|
| Cliff | 0.5 (as before) | 0.5/0.2/0.3 | 1 | none | 30 | juniper, heather in purple bloom, yellow gorse |
| Cave Stop | 0.7 (as before) | 0.45/0.4/0.15 | 0.9 | none | 70 | dark yew, moss mound, white flower |
| Canyon | 0.45 to 0.3 | 0.2/0.45/0.35 | 0.95 | straw `0xd8c27a`, 0.35 | 50 | gray-green sage, olive saltbush, yellow rabbitbrush |
| Spring | 0.85 (as before) | 0.4/0.3/0.3 | 1.12 | none | 90 | dark teal upright, blue-green mound, pale lilac bloom |
| Garden | 1 (as before) | 0.55/0.3/0.15 | 1.06 | none | 100 | clipped boxwood, blue hydrangea, pink azalea |
| Snow | 0 (as before) | none | none | none | 50 | frosted juniper, frosted heath, red winterberry |

Measured by the probe behind `camp-3d-cover.spec.ts` (each camp's real
heightmap, map exits and stall, a new player's yard). "Before" is the
tree at #1766. "Cap" is the camp's old lawn. The Snow grew none, so its
cap is the Forest's lawn, the budget every camp shares. The Forest is
unchanged (step 2 and 3's tables).

#### Cliff

| Preset | Tufts before (lawn/clump/tall) | Tufts after | Triangles before (grass + shrubs) | Triangles after | Cap (old lawn) | Shrubs before / after | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| low | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| medium | 8,998 (4474/2760/1764) | 8,998 (4474/2094/2430) | 494,940 | 504,120 | 518,400 | 0 / 18 | 3 / 6 |
| high | 12,748 (6339/3910/2499) | 12,749 (6339/2967/3443) | 701,210 | 713,506 | 734,400 | 0 / 24 | 3 / 6 |
| ultra | 15,000 (7458/4601/2941) | 15,000 (7458/3491/4051) | 825,084 | 840,384 | 864,000 | 0 / 30 | 3 / 6 |

#### Cave Stop

| Preset | Tufts before (lawn/clump/tall) | Tufts after | Triangles before (grass + shrubs) | Triangles after | Cap (old lawn) | Shrubs before / after | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| low | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| medium | 12,599 (6335/3787/2477) | 12,599 (5701/5049/1849) | 692,874 | 714,302 | 725,760 | 0 / 40 | 3 / 6 |
| high | 17,849 (8975/5365/3509) | 17,848 (8077/7152/2619) | 981,594 | 1,012,710 | 1,028,160 | 0 / 58 | 3 / 6 |
| ultra | 21,000 (10559/6312/4129) | 21,000 (9503/8415/3082) | 1,154,882 | 1,192,418 | 1,209,600 | 0 / 70 | 3 / 6 |

#### Canyon

| Preset | Tufts before (lawn/clump/tall) | Tufts after | Triangles before (grass + shrubs) | Triangles after | Cap (old lawn) | Shrubs before / after | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| low | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| medium | 8,098 (4080/2388/1630) | 5,399 (1132/2389/1878) | 445,328 | 315,632 | 466,560 | 0 / 29 | 3 / 6 |
| high | 11,473 (5780/3383/2310) | 7,648 (1604/3384/2660) | 630,928 | 447,040 | 660,960 | 0 / 41 | 3 / 6 |
| ultra | 13,500 (6801/3981/2718) | 9,000 (1888/3982/3130) | 742,398 | 526,936 | 777,600 | 0 / 50 | 3 / 6 |

#### Spring

| Preset | Tufts before (lawn/clump/tall) | Tufts after | Triangles before (grass + shrubs) | Triangles after | Cap (old lawn) | Shrubs before / after | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| low | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| medium | 15,299 (7626/4708/2965) | 15,298 (6075/4779/4444) | 841,492 | 872,654 | 881,280 | 0 / 53 | 3 / 6 |
| high | 21,673 (10804/6669/4200) | 21,674 (8607/6771/6296) | 1,192,080 | 1,236,238 | 1,248,480 | 0 / 75 | 3 / 6 |
| ultra | 25,500 (12711/7847/4942) | 25,500 (10126/7966/7408) | 1,402,578 | 1,455,448 | 1,468,800 | 0 / 90 | 3 / 6 |

#### Garden

| Preset | Tufts before (lawn/clump/tall) | Tufts after | Triangles before (grass + shrubs) | Triangles after | Cap (old lawn) | Shrubs before / after | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| low | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| medium | 17,998 (8923/5639/3436) | 17,999 (9843/5541/2615) | 990,042 | 1,018,714 | 1,036,800 | 0 / 59 | 3 / 6 |
| high | 25,499 (12642/7989/4868) | 25,499 (13945/7849/3705) | 1,402,660 | 1,443,434 | 1,468,800 | 0 / 84 | 3 / 6 |
| ultra | 30,000 (14873/9399/5728) | 30,000 (16406/9235/4359) | 1,650,254 | 1,698,848 | 1,728,000 | 0 / 100 | 3 / 6 |

#### Snow

| Preset | Tufts before (lawn/clump/tall) | Tufts after | Triangles before (grass + shrubs) | Triangles after | Cap (old lawn) | Shrubs before / after | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| low | 0 (0/0/0) | 0 (0/0/0) | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| medium | 0 (0/0/0) | 0 (0/0/0) | 0 | 15,120 | 1,036,800 | 0 / 29 | 0 / 3 |
| high | 0 (0/0/0) | 0 (0/0/0) | 0 | 21,348 | 1,468,800 | 0 / 41 | 0 / 3 |
| ultra | 0 (0/0/0) | 0 (0/0/0) | 0 | 26,100 | 1,728,000 | 0 / 50 | 0 / 3 |

Every camp gains its three shrub draws at Medium, High and Ultra (main
and shadow). At Low and on the software row nothing changes: no grass,
no shrubs, no new draw. The Canyon draws fewer triangles than before at
every preset.

## Step 5: wind per tuft variant

- `CAMP_3D.grass.variants` carries a `sway` weight: lawn 1, clump 0.7,
  tall 1.8. `grassTuft` bakes it into the blades' `sway` attribute, so
  the three variants keep one grass material (one program) and the tall
  wisps move 1.8 times as far as the lawn. `SLICE_TUFT` has none: its
  weight stays the slice's.
- Reduce Motion is unchanged and holds all of them: the shader's wind is
  `sway × uAmp × uWind × gust`, and the scene sets `uWind` 0.

## Step 6: Whiscash Pond's near bank

The lake had no procedural grass, only 18 `scenery_grass_clump` model
pieces. It now grows the camp's three tufts too:

- `lakeGrass` (`lake-layout.ts`, three-free): 4,500 tufts from its own
  seed (`sceneryScatterSeed` + 5), 1.2 to 16 units back from the
  waterline and 36 either side of the jetty. Each stands only where the
  land is at height 0.42 or more (the land shader's grass starts at
  0.32), off the jetty's foot, clear of every standing piece and every
  sight line. Each tuft is the camp's at `campToLake` scale. Nothing
  else on the shore moved (the spec checks `lakeLayout()` is unchanged).
- `LakesideGrass` (`lakeside-grass.ts`): one instanced draw per variant
  on the camp's `grassMaterial`, with uniforms of its own. It runs on the
  lake's clock, its rim is black (the lake's ground has none), Reduce
  Motion sets `uWind` 0, and each tuft takes the land texture's grass
  mean, darkened inland as the land is.
- Drawn like the camp's grass: from `CAMP_3D.grass.fromDensity` up, the
  density's share of each variant, none at Low or on the software row.

| Preset | Tufts (lawn/clump/tall) | Triangles | Draws |
|---|---|---|---|
| software | 0 | 0 | 0 |
| low | 0 | 0 | 0 |
| medium | 2,698 (1184/817/697) | 148,720 | 3 |
| high | 3,823 (1677/1158/988) | 210,734 | 3 |
| ultra | 4,500 (1974/1363/1163) | 248,052 | 3 |

Before: none of it. `FISHING_3D.grass.triangleBudget` (4,500 x 56) caps
it, and the scatter costs about 0.1 s once, when the lake is built.

### Chunks

- Camp: `camp-3d-chunk.spec.ts` measures 175,476 B gzip (+158 B over
  step 3), under the 175 KB ceiling.
- Lake: `lakeside-chunk.spec.ts` green. That spec counts only the
  lake's own folder and the three lib, so the camp's tuft builder and
  grass material it now imports are not in its number.

## Behavior (decided)

- Low and software draw no grass, as before. The denser lawn is paid for
  with cheaper tufts, not more triangles.
- "The same seeded scatter" for the shrubs means the grass's kind: seeded
  from the camp's terrain id, never the gameplay RNG. It is a stream of
  its own, so adding the shrubs moved nothing else.
- The shrubs follow the bushes' ground rule (never on the walked camp
  except its tree bank). The camp's walkable ground keeps only grass and
  flowers, which you walk through.
- The keep-outs are rects (the yard, each exit trigger, the stall box)
  plus 6 px. The house stands in the yard, and the road sign and slot
  signs are on the walked camp, where no shrub grows, so they need no
  keep-out of their own.
- Grass keeps growing on the walked camp, now clear of the stall and the
  gates.
- (2026-11-23) The Snow keeps bare snow: no grass on the field, as doc 67
  §14.5 paints it (the brief allowed "frosted short tufts or none"). Its
  winter shrubs carry the variety, on the drifts and mountainsides only.
- (2026-11-23) "Within the existing triangle budget per camp" is read
  strictly: grass plus shrubs within each camp's own old lawn, not just
  the Forest's 1.73M every camp shares. So the Spring's and the Garden's
  "lush" is taller tufts and a richer mix, not more tufts. The Snow had
  no lawn, so its shrubs are held to the shared budget.
- (2026-11-23) The new camps' shrubs show from Medium up (`shrubsFrom`),
  so Low and software draw what they did. The Forest keeps its step 3
  shrubs on every row.
- (2026-11-23) The per-variant sway is a weight baked into each tuft's
  geometry, not a uniform: one material and one shader program for all
  three variants, and Reduce Motion's `uWind` still stills them.
- (2026-11-23) The lake reuses the camp's tuft builder and grass
  material (fishing may import home under `pmd/feature-order`) rather
  than a copy.

## Art the operator could add (optional, none placeholder here)

- PixelLab: a 256 x 256 grass-blade alpha card sheet (four blade shapes,
  straight and bent) to replace flat-colored blades with textured ones.
  This only helps once the grass material samples a map.
- Tripo: three low-poly shrubs under 1.5k triangles each (a berry bush, a
  flowering azalea, a boxwood mound) as `shipped` rows in
  `MODEL_REGISTRY`, standing in for the procedural shrubs.
- PixelLab: a small flower-blossom card (pink and white) for the
  flowering shrub's top cards.

## Follow-ups (not built here)

- Done 2026-11-23: the other six camps (step 4), the wind per variant
  (step 5), and the lake's near bank (step 6).
- The West Road and the other districts' 3D views, if and when they get
  3D ground.
- An in-browser look at each camp on High (as the Forest got,
  `p5-camp3d-high-b.png`): a fleet job cannot run the browser, so the
  palettes and mixes above are untested by eye. If a camp's shrubs read
  wrong, the fix is one row in `camp-biome.config.ts` and its row in
  `camp-3d-cover.spec.ts`.
- The lake's tufts are vertex-colored, not pixel-textured like its land.
  If they look too smooth beside the land's texels, the next step is a
  pixel ramp map on their material.

## Verification

- `pnpm run test:dir src/app/features/home`: 205 files green (the new
  `camp-3d-shrubs.spec.ts` and `camp-3d-forest-cover.spec.ts` included).
- Typecheck: all five projects clean. Cold on this box, the spec project
  needed a 6 GiB heap: the script's 4 GiB died with exit 134, so I ran
  each `tsc -p` by hand with `--max-old-space-size=6144`.
- `pnpm run lint`: exit 0, with only the warnings that were already there.
- `pnpm run test` (the full unit suite, once at the end): 1,623 files,
  28,799 passed, 17 skipped, exit 0.
- No e2e run: a fleet job cannot run Playwright (`fleet-e2e-guard`).
- The push and the PR are the runner's job: the container's token is
  read-only (`git push` answered 403).

### Verification, steps 4 to 6 (2026-11-23)

- `pnpm run test:dir src/app/features/home`: 205 files green, the
  per-terrain `camp-3d-cover.spec.ts` included (7 camps x 5 checks).
  `pnpm run test:dir src/app/features/fishing`: 25 files green, the new
  `lakeside-grass.spec.ts` included.
- `pnpm run typecheck`: all five projects clean.
- `pnpm run lint` on a cold eslint cache: exit 0, 0 errors, 143 warnings,
  none in a file this work touched. `pnpm run lint:spelling` clean after
  this note.
- `pnpm run test` (the full unit suite, once at the end): 1,625 files,
  28,855 passed, 17 skipped, exit 0.
- No e2e run and no look in a browser: a fleet job cannot run
  Playwright (`fleet-e2e-guard`).
- One commit per camp (Cliff, Cave Stop, Canyon, Spring, Garden, Snow),
  each after its own green camp specs, then the wind, the lake, the
  config comments and the chunk spec. `git push` answered 403 after every
  commit (the container's token is read-only), so the runner publishes
  the branch.


## Blade grass: the look target and the plan (2026-11-23, Forest camp)

Owner, 2026-11-23, on the Forest camp's High preset
(`p5-camp3d-high-b.png`): "as for the grass, I simply don't like the way
it looks at all. Is this the only way grass can look like with three.js?
... grass and foliage should be the priority", pointing at
spacejack/terra (MIT) as the example.

### What is wrong with the tufts

Every tuft is 54 to 56 hard-edged, flat vertex-colored triangles under
Lambert. On the smooth lit ground they read as dark spiky shards dotted
over a lawn, not as a field: no thin single blades, no root-to-tip shading,
nothing joining a blade to the ground's own color, and one wind for all.

### The look target

A field of single thin blades that melts into the ground:

- one thin, tapered, curved blade (not a tuft), many times over;
- dark, slightly desaturated at the root, the ground's own color there, so
  the base vanishes into the terrain; bright and a little warm at the tip;
- each blade a little different in hue, lightness, height, lean and curve;
- lit as the ground is (normals mostly up), with a little translucency:
  a blade with the sun behind it glows;
- wind as noise scrolling across the field: gusts you can watch travel,
  bending the tips more than the roots;
- meadows and thin patches (density clumped by noise), shorter blades
  toward a path, the yard or a keep-out, and a fade into the ground's
  color with distance from the camera, so there is no line where it stops.

### The plan (terra's idea, our code)

terra's source was read for the idea only; nothing is copied.

1. `camp-3d-blade-grass.ts`: `scatterCampBlades` (seeded from the camp
   like the tufts, on `grassGround`, clear of `campCoverKeepOut`) and
   `CampBladeGrass`, ONE draw: a `Mesh` on an `InstancedBufferGeometry`
   whose base is one blade strip (a few segments and a pointed tip, a
   handful of triangles), with per-instance attributes (position and turn;
   width, height, lean and curve; the blade's color and the ground's).
2. Its material is a `MeshLambertMaterial` with `onBeforeCompile`, so
   three's lights, fog, shadow map and the time-of-day tint stay three's:
   the vertex shader builds the blade from the strip and the instance
   (taper, curve, lean, turn), bends it with scrolling value noise times
   `uWind` (Reduce Motion's 0 holds it still) and shrinks it with distance;
   the fragment shades root to tip, mixes the root into the ground's color
   and the far blades into the ground, and adds the back-light.
3. Presets: Low and software draw no grass, as today. Medium, High and
   Ultra draw a share of the scatter, tens of thousands of blades on High,
   held under the old lawn's triangles (`CAMP_3D.grass.triangleBudget`)
   and the draw budget (one draw where the tufts were three).
4. The Forest drops its tufts for the blades; the other six camps keep
   their tufts until the owner approves the look.
5. Specs: blades per preset, keep-outs, determinism, Reduce Motion, the
   draw budget and the chunk's gzip cap (the shader goes in a lazy chunk if
   it does not fit).

A fleet job renders with software GL, where no grass draws, so the look is
unproven until the operator screenshots it (the list goes at the end of
this note).

## Blade grass: built (2026-11-23, Forest camp only)

**Not for auto-land: the owner approves the look.** No GPU here, so frame
time is unmeasured; the pictures below came from SwiftShader (see "How it
was looked at").

### What it is

- `view-3d/camp/camp-3d-blade-grass.ts` (a lazy chunk of its own):
  - `CampBladeScatter`: the camp's seeded stream of blades.
  - `CampBladeGrass`: ONE `Mesh` on an `InstancedBufferGeometry`. The base
    is one blade strip of 4 rows and a pointed tip, 9 vertices and 7
    triangles. Each blade is four instanced attributes: root and turn
    (floats); width, height, lean and curve (bytes); the blade's color and
    the ground's (bytes, with the ground's normal in their fourth).
- The material is three's Lambert, patched by `onBeforeCompile`
  (`patchBladeShader`), so the sun, sky, fog, shadow map and time-of-day
  tint are three's own:
  - **Vertex.** It builds the blade from its strip and attributes: a taper
    to the tip, lean plus curve along its face, its turn. The wind is value
    noise (the ground's own `campGroundNoise`) scrolling along
    `wind.dir` at `wind.speed`. The gust squared bends the tip down wind by
    up to `wind.bend` of the blade's height, as t², plus a small flutter,
    all times `uWind`. The normal is the ground's at the root, leaning to
    the face turned toward the camera up the blade, so a blade is lit as the
    ground beside it is. A blade past the leader by `fade.from` to
    `fade.to` (5 to 15 units) shrinks to nothing.
  - **Fragment.** The root is the ground's own color. The lower blade is
    darkened (`rootDark` 0.78) and desaturated (`rootSat`), and the tip is
    lit (`tipLight` 1.35) and warmed (`tipWarm`). Each blade gets ±2.5%
    warm/cool and ±15% lightness. The edges are a little darker than the
    midrib (`rib`): the procedural blade texture, so no art is needed. A
    far blade takes the ground's color.
  - **Back-light.** The sun (or moon) behind a blade lights it through,
    at the tip most (`back` 0.7). It reads three's last `directLight` after
    the light loop, with the shadow map already applied, so a blade in a
    tree's shadow does not glow. A spec holds that against three's chunk.
- **Where blades grow.** The scatter covers the camp and `falloff.to` (10)
  units round it, full to 2 units off the camp. A pitched camera at most 14
  off its leader never sees past that, and the fade gets there first.
  - Density is clumped by `meadow` noise: meadows are dense and up to 35%
    taller, thin patches keep `floor` 0.22 of the density.
  - Each blade's ground (color, normal, edge) is read off a 0.25-unit grid.
    Its root height comes from the drawn ground mesh's own lines and
    triangles (`campGroundMeshHeight`, checked against a raycast), so no
    blade floats where the coarse mesh cuts under the smooth field.
  - The exact `grassGround` test runs only in a grid cell with a closed
    corner. On the real Forest camp the cover spec checks every blade
    against it.
  - A blade near a path, the pond or a keep-out is shorter, so the lawn
    thins into the dirt.
- **Scatter on demand.** A setting scatters only what it draws. Low and the
  software row scatter nothing, build no grid and never fetch the chunk. A
  denser setting carries the same stream on and uploads only the new range.
- **The Forest.** `campBiome('forest').grass.blades` is true, and the scene
  builds the lawn its biome asks for (`CampLazyLawn` over
  `Camp3dScene.loadBladeGrass`). The Forest's tufts are gone. The other six
  camps keep their tufts.

### Per preset, the real Forest camp (new player's yard)

Before is the tufts at #1768 (step 2's table). After is
`camp-3d-cover.spec.ts`'s Forest row.

| Preset | Before: tufts | Before: triangles | Before: vertices | After: blades | After: triangles | After: vertices | Draws before / after |
|---|---|---|---|---|---|---|---|
| software | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 |
| low | 0 | 0 | 0 | 0 | 0 | 0 | 0 / 0 |
| medium | 17,999 | 990,118 | 1,357,080 | 138,000 | 966,000 | 1,242,000 | 3 / 1 |
| high | 25,498 | 1,402,636 | 1,922,490 | 195,500 | 1,368,500 | 1,759,500 | 3 / 1 |
| ultra | 30,000 | 1,650,290 | 2,261,926 | 230,000 | 1,610,000 | 2,070,000 | 3 / 1 |

Every preset draws fewer triangles and fewer vertices than before. Grass
plus the Forest's shrubs stays within the old lawn at Medium, High and
Ultra (the cover spec's cap: that is why the scatter is 230,000, not
240,000).

The new vertex shader does more per vertex than the tufts' wind: one value
noise, a sine, a square root and a normalize. So the GPU cost per vertex is
higher, and the frame time is not measured.

Build time on this box (Node): the scatter takes 210 / 265 / 300 ms at
Medium / High / Ultra, against the tufts' ~130 ms at every preset. Low and
software take 0.

### Draw budget (`CAMP_3D.drawBudget`, held exactly on the Forest's case)

| Pass | Full before | Full after | Light before | Light after |
|---|---|---|---|---|
| main | 79 | 77 (one blade draw where three tuft draws were) | 76 | 76 |
| shadow | 44 | 44 | 0 | 0 |
| AO | 18 | 18 | 0 | 0 |

`worldCalls` stays 42: the other camps still draw three tuft variants.

### Chunk

The blades in the camp chunk measured 179,405 B gzip, 205 B over the
175 KB ceiling. So they are their own lazy chunk: 10,360 B raw and 4,408 B
gzip in the e2e build. The camp chunk is now 176,300 B, +293 B over `main`'s
176,007 B (the 175,476 B on record was stale) for the lazy lawn and the
scene's choice of lawn. `camp-3d-chunk.spec.ts` holds the blades out of it.

### How it was looked at

A throwaway harness (in `/tmp`, not committed) rendered the real Forest
camp with the camp's own pieces: its heightmap and map, `buildCampGround`,
`CampFoliage`, `CampLook`'s light and fog, ACES, PCF shadows. It used the
High preset in headless Chromium on SwiftShader (WebGL2), 960 x 540.

- It caught a real bug the unit specs could not. A Lambert geometry with no
  `normal` attribute is flat-shaded by three, which drops the normal
  varying, and the fragment shader failed to compile. The strip now carries
  an unused normal, and a spec holds it.
- Tufts at distance 6: dark spiky shards on a flat lawn, as the owner said.
  Blades: a dense, soft field lit like the ground, meadow patches visible,
  bright tips and darker lower blades.
- Golden hour: the back-light lifts the tips facing into the sun, and tree
  shadows fall across the blades.
- Night: the moon's blue.
- At distance 14 the lawn fades into the ground under the trees with no
  line.
- Wind: about 7% of pixels change over 0.6 s. With `uWind` 0 and the clock
  running, no pixel changes.

None of that is a GPU, the post chain (AO, bloom), the props or the real
camera. It is a check that the shader compiles and draws, not the owner's
look.

### What the operator should screenshot (on a real GPU)

Settings → Video, the Forest camp (a new player's yard is fine), 3D:

1. **High**, noon: the camera at its start distance (6) and at its
   farthest zoom (14). Then turned to each azimuth stop (left and right),
   standing by the yard and by Sudowoodo's stall.
2. **High**, night (dusk past 21:00 on the town clock): the same two
   distances.
3. **High**, golden hour (16:00 to 19:00), facing into the sun: the
   back-light.
4. **Medium** and **Ultra**, noon, start distance: density and frame rate
   (Dev tools' FPS readout, if on).
5. **Low**: no grass at all, as before.
6. Reduce Motion on: the blades hold still.
7. A short clip at noon: the gusts should be seen crossing the field.

If the look needs tuning, it is all in `CAMP_3D.blades`:
- denser or sparser: `count`, `falloff`, `meadow`;
- taller: `height`, `meadowHeight`;
- brighter or darker: `tipLight`, `rootDark`, `jitter`;
- warmer tips: `tipWarm`;
- the glow: `back`;
- the gusts: `wind`;
- where it fades: `fade`.

### Behavior (decided)

- The Forest only, as the brief said. The other six camps keep their tufts
  (and their rows in `camp-3d-cover.spec.ts`) until the owner approves the
  look. `CampBiomeGrass.blades` is the switch per camp.
- One static, seeded scatter over the camp and round it, rather than
  terra's patch that follows the camera. It keeps the keep-outs, the
  ground's color and the root height exact on the CPU, and testable. It
  costs blades where the camera is not looking, so the density falls off
  with distance from the camp.
- Four rows a blade (7 triangles), not three: 230,000 blades fit the old
  lawn's triangles and vertices at every preset with the Forest's shrubs
  counted in.
- The blade colors are stored as bytes of each linear channel's square
  root (the shader squares them back), not sRGB: no `Math.pow` per blade
  (it was the scatter's second-hottest line), and the darks keep their
  steps.
- The blades are their own lazy chunk, fetched only by a setting that draws
  grass. The scene's `grassSettled()` is what a spec awaits.
- No blade texture was needed: the midrib, the taper and the root-to-tip
  shading are procedural. Nothing is listed for PixelLab.
- If a Custom setting coarsens the ground (`groundStepScale`), the blades
  keep the mesh they were built on until the camp is entered again. That
  setting is the software row's, which draws no grass.

### Verification (blade grass)

- `pnpm run test:dir src/app/features/home`: 205 files, 6,234 passed,
  15 skipped. This includes the new `camp-3d-blade-grass.spec.ts`,
  `camp-3d-cover.spec.ts`'s Forest row of blades, `camp-3d-scene.spec.ts`'s
  lazy-lawn and draw-budget cases, and `camp-3d-chunk.spec.ts`.
- `pnpm run typecheck`: all five projects clean.
- `pnpm run lint`: exit 0, 0 errors, the 143 warnings that were already
  there, none in these files.
- `pnpm run test`, the full unit suite. The first run had one failure, and
  it was mine: `shader-pow-base.spec.ts` refused the blade taper's
  `pow(1.0 - bgT, 0.6)`, a base the guard cannot prove non-negative
  (Direct3D makes a negative one NaN). It is clamped now. The second run,
  on the final tree, passed: 1,628 files, 28,930 passed, 17 skipped,
  exit 0.
- `node ../../scripts/fleet-e2e-bundle.mjs pmd-online`: the e2e build
  passes, and the blades come out as their own chunk.
- e2e: **NOT RUN.** The guard refused `home-3d.spec.ts -g "walks the
  Forest camp in 3D"`: "this fleet runner predates the named-spec
  allowance (FLEET_E2E_STATE_DIR is unset)". It would only have shown the
  software row, which draws no grass.
- `git push` answered 403 (the container's token is read-only), so the
  runner publishes the branch and opens the pull request.

## Blade grass on every camp (2026-11-23, after the owner's approval)

The owner approved the Forest's blades and asked for them on the other six
camps ("I approve", on "Approve the Forest camp's new blade grass ...?
Then roll it to the other six camps"). One commit per camp, then the tuft
lawn came out.

### What changed

- A camp's own `height` and `tint` (`CampBladeLook`, from its
  `CampBiomeGrass` row):
  - `height` is a uniform on the blade material, so the scatter is the same
    blade for blade and every camp shares one shader program.
  - `tint` leans each blade's own color from the ground's grass toward the
    hex. The root keeps the ground's color, so the base still melts in.
  - The Forest has neither, and its blades are unchanged byte for byte.
- The tufts' `mix` has no blade counterpart. Each camp keeps its `share`,
  `height` and `tint`:

| Camp | `share` | `height` | `tint` | Blades medium / high / ultra |
|---|---|---|---|---|
| Forest | 1 | 1 | none | 138,000 / 195,500 / 230,000 |
| Cliff | 0.5 | 1 | none | 69,000 / 97,750 / 115,000 |
| Cave Stop | 0.7 | 0.9 | none | 96,600 / 136,850 / 161,000 |
| Canyon | 0.3 | 0.95 | straw `0xd8c27a`, 0.35 | 41,400 / 58,650 / 69,000 |
| Spring | 0.85 | 1.12 | none | 117,300 / 166,175 / 195,500 |
| Garden | 1 | 1.06 | none | 138,000 / 195,500 / 230,000 |
| Snow | 0 | none | none | 0 / 0 / 0 (never fetches the chunk) |

Low and the software row draw no grass on any camp, as before.

- The tuft lawn is gone:
  - Removed `CampGrass`, `scatterCampGrass`, the biome's `blades` switch
    and `mix`, and `CAMP_3D.grass.tufts` and `jitter`.
  - The lake's near bank still grows its tufts (`lakeside-grass.ts`), so
    `grassTuft`, `grassMaterial` and `CAMP_3D.grass.variants` stay for it.
  - `CampLazyLawn` takes a null loader for a camp with no grass.
- **A real bug the rollout caught.** `camp-3d-cover.spec.ts` now holds
  every blade of every real camp to the whole `grassGround` rule. That
  found 38 blades on the Spring's pool shore, and 4 on the Garden and 7 on
  the Canyon on specks of tree bank one heightmap texel across: the grid's
  corner test had let them slip between its nodes.
  - Grass ground is now two parts. The dirt's costly test
    (`grassOffDirt`) still runs only in a grid cell with a closed corner
    (a strip of dirt is wider than a cell's diagonal). The pond, pool, bank
    and drop tests (`grassGroundBesideDirt`) run for every blade.
  - Every camp still reaches its share.

### Cost per camp, grass and shrubs together

Triangles before are the tufts plus the shrubs (step 4's "after" columns,
and the Forest's step 2 row plus its shrubs). Vertices are the grass's
alone: tufts are 72 / 84 / 70 a tuft (lawn / clump / tall), and a blade
is 9.

| Camp | Triangles before (medium / high / ultra) | Triangles after | Grass vertices before | Grass vertices after |
|---|---|---|---|---|
| Forest | 1,027,378 / 1,455,664 / 1,713,362 | 1,003,260 / 1,421,528 / 1,673,072 | 1,357,080 / 1,922,490 / 2,261,926 | 1,242,000 / 1,759,500 / 2,070,000 |
| Cliff | 504,120 / 713,506 / 840,384 | 492,180 / 696,490 / 820,300 | 668,124 / 946,646 / 1,113,790 | 621,000 / 879,750 / 1,035,000 |
| Cave Stop | 714,302 / 1,012,710 / 1,192,418 | 696,360 / 987,326 / 1,162,424 | 964,018 / 1,365,642 / 1,606,816 | 869,400 / 1,231,650 / 1,449,000 |
| Canyon | 315,632 / 447,040 / 526,936 | 305,352 / 432,510 / 509,712 | 413,640 / 585,944 / 689,524 | 372,600 / 527,850 / 621,000 |
| Spring | 872,654 / 1,236,238 / 1,455,448 | 849,216 / 1,202,933 / 1,416,200 | 1,149,916 / 1,629,188 / 1,916,776 | 1,055,700 / 1,495,575 / 1,759,500 |
| Garden | 1,018,714 / 1,443,434 / 1,698,848 | 996,456 / 1,411,880 / 1,661,660 | 1,357,190 / 1,922,706 / 2,262,102 | 1,242,000 / 1,759,500 / 2,070,000 |
| Snow | 15,120 / 21,348 / 26,100 | 15,120 / 21,348 / 26,100 | 0 | 0 |

Every camp draws fewer of both at every preset. The cover spec caps each
camp at its own old lawn.

Building the lawn on this box (vitest, Node): 190 to 370 ms per camp and
preset, the Forest's Ultra the most. The full per-blade pond and bank
tests cost about 15 to 25% over the Forest-only figure above. Frame time
is still unmeasured (no GPU).

### Draw budget and chunk

- Every camp's lawn is one draw now, so `CAMP_3D.worldCalls` goes from 42
  to 40. `drawBudget` (the Forest's case) stays at 77 / 44 / 18 at Full.
- The camp chunk is 175,185 B gzip (−1,115 B with the tuft lawn gone).
  The blades' own chunk is 4,594 B gzip alone (+186 B for the height and
  tint). Even now they would not fit back in the camp chunk under its
  ceiling, so they stay lazy.

### Looked at

The same SwiftShader harness, rebuilt in `/tmp` (not committed), rendered
the other six camps at High, noon and night, distance 8, from each real
heightmap and map, all with no shader error:
- **Canyon.** Sparse straw-tinted blades on its dry ground, none in the
  river cut.
- **Spring.** Lush, taller blades that stop at the pool's shore, none in
  the water.
- **Cliff.** Bright, a little pale.
- **Snow.** Bare, as before.

Not a GPU, the post chain or the real camera.

### What the operator should screenshot

For each camp (Cliff, Cave Stop, Canyon, Spring, Garden; the Snow should
show none):
- High at noon and at night, at zoom 6 and 14;
- the Spring by its pool, the Canyon along its river, the Cliff at its
  ledge.

If a camp reads wrong, its fix is one `grass` row in
`camp-biome.config.ts` (`share`, `height`, `tint`) and its row in
`camp-3d-cover.spec.ts`.

### Behavior (decided, the rollout)

- "Roll it to the other six camps" includes the Snow. It grows no grass
  (share 0), as before, and the lazy lawn never fetches the blades' chunk
  for it.
- The tufts' `mix` is dropped rather than mapped onto the blades: a blade
  lawn has one shape. Each camp keeps the `height` and `tint` it was given
  in step 4, so no camp was retuned without being looked at.
- The tuft lawn is removed once no camp grows it (the brief's step 4).
  The lake's tufts stay: they are the lake's own look, not the camp's.

### Verification (the rollout)

- `pnpm run test:dir src/app/features/home`: 205 files, 6,235 passed,
  15 skipped. `pnpm run test:dir src/app/features/fishing`: 24 files,
  251 passed.
- `pnpm run typecheck`: all five projects clean.
- `pnpm run lint`: exit 0, 0 errors, the 143 warnings that were already
  there. Also `eslint src/app/features/home src/app/features/fishing
  --no-cache`, for the changed exported types: clean.
- `pnpm run test`, the full unit suite on the final tree: 1,628 files,
  28,931 passed, 17 skipped, exit 0.
- e2e: NOT RUN. The guard refuses named specs on this runner too
  (`FLEET_E2E_STATE_DIR` is unset), and Auto's software row draws no grass
  there anyway.
