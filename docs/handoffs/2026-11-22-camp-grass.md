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
