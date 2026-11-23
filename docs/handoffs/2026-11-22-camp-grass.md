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

- The other camps: Cliff, Cave Stop, Canyon, Spring, Garden and Snow each
  have their own `grass.share` and bush palettes. Give them shrub kinds in
  their palettes (`cover.shrubs` > 0 plus per-biome shrub palettes) and
  tune their grass variants.
- The West Road and the other districts' 3D views, if and when they get
  3D ground.
- Whiscash Pond's lake shore (`lakeside-scene.ts`) uses its own foliage
  and could take the tuft variants.
- Wind: the tall wisps could sway more than the lawn (a per-variant
  sway multiplier in `grassMaterial`).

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
