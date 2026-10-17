# Ruins friend-area homes — #2613, ruins batch

Five friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/ruins.ts`: Ancient Ruins, Aged Chamber AN,
Aged Chamber O?, Decrepit Lab and Power Plant. Each has its map
(`public/maps/zone-<slug>.json`), its obstacle fixture
(`src/testing/fixtures/zone-<slug>-obstacles.json`), its row, three
friend-plot sign points (`FRIEND_PLOT_SIGNS`) and its painted-hazard
witnesses (`src/app/core/scenes/plot/home-zones-ruins.witness.spec.ts`). The
names and blurbs were already in en/es/ja. `PLOT_LIGHTING`'s rows are derived
from the five rows, with no openings.

## The five maps

All five paintings are 480×312, unchanged, and their hashes match
`zone-manifest.json`. All five are interiors, so the road home (`hub` and
`square`, one rect) is the last reachable strip on the east side of the
chamber floor, with solid scenery right behind it. It is not a gap in the
canvas edge.

| Zone | Door (`house`) | `sign` | `spawn` | Road home | Colliders |
|---|---|---|---|---|---|
| ancient-ruins | (240,272), on the plaza | (336,272) | (408,184) | (424,176,8,32), east brick walk | 22 |
| aged-chamber-an | (168,272), lower floor, west of the central stair | (304,272) | (424,200) | (440,200,8,32), east side floor | 17 |
| aged-chamber-o | the same as AN | (304,272) | (424,200) | (440,200,8,32) | 17 |
| decrepit-lab | (104,240), west tiles | (368,240) | (424,200) | (440,192,8,32), east tiles by the pillar | 12 |
| power-plant | (240,272), turbine hall floor | (160,192) | (336,168) | (352,160,8,32), the strip by the north-east generator | 8 |

Captures, taken from the e2e build through `@singularity/pmd-capture`'s
`bootToHub` and then `pickTerrain` → `openPlot` with the tier-1 house standing,
at `__pmdLighting.setHour(12)`:

- day: `home-zones-ruins-<slug>-day.png` for each of the five;
- night: `home-zones-ruins-aged-chamber-o-night.png` (hour 0). The painting
  darkens and the house windows light, as on the core homes;
- collision review: `home-zones-ruins-<slug>-collision.png`. Colliders are red,
  the house art box and solid base cyan, the tent base magenta, the tier-1 yard
  white, the road home green, and the spawn, door and sign are dots.

Each plot reported `{ house: 'house', houseDrawn: true }` with the painting
mounted at scale 1.

## How collision was authored

Each map was seeded with `pnpm run author:zone-collision <slug> --painting
docs/reference/zone-paintings/staging/feature/zone/<slug>.png --mask <mask>`.
The mask was a hand-drawn walkable mask (white rectangles over the floor read
off the painting at native size), not an HSL seed, because none of these
floors is one colour family: lit and shadowed tiles, glyphs and stains
would have split them. The seed was then reviewed against the gridded painting
and the reach flood, and re-cut until the review passed. The fixtures were
emitted with `pnpm run emit:map-obstacles zone-<slug>`, never edited.

The walkable rectangles (x0,y0 to x1,y1, native px) are kept here, so a re-cut
starts from them. Ancient Ruins, both Aged Chambers and the lab are
mirror-symmetric about x=240, so their west half is listed and mirrored:

- **ancient-ruins**:
  - Walkable: the ledge (96,88)–(384,128); the plaza (176,168)–(304,312).
    West, mirrored: the brick walk (48,64)–(96,256), the north-west corner
    (48,64)–(128,96), the south-west floor (80,256)–(176,288), the plaza's
    light margin (152,208)–(176,288), and the light stone beside the gate
    (96,208)–(112,256).
  - Solid: vine clumps over the ledge's lip at y120–128 (x128–152, 176–200,
    280–304, 328–352). West, mirrored: a rock (88,64)–(104,80), the pillar
    shadow (112,64)–(128,80), and the vine at (112,280)–(128,288).
- **aged-chamber-an / -o**:
  - Walkable: the dais (136,112)–(344,200); the central stair
    (224,200)–(256,264). West, mirrored: (48,144)–(80,200), (32,200)–(128,240),
    and the lower floor (48,240)–(240,312).
  - Solid: the stair's shadowed side wall (208,240)–(224,264) and a dark corner
    (48,296)–(64,312).
  - One mask serves both chambers. The two paintings differ only inside
    (128,35)–(352,216), the glyph's colour and shape.
- **decrepit-lab**:
  - Walkable: the concrete between the desk and the machine (136,120)–(344,152).
    West, mirrored: (64,128)–(176,160), (32,160)–(160,256),
    (160,160)–(176,184), (80,256)–(176,312) and (176,280)–(240,312).
- **power-plant**:
  - Walkable: (120,104)–(176,152), (304,120)–(360,152) and the hall
    (120,152)–(360,312).
  - Solid: the south-west barrel (120,248)–(144,288) and the south-east barrels
    (336,248)–(360,312).

## Behaviour (decided)

- **The diagonal side stairs are solid.** Ancient Ruins' two stairs and the
  Aged Chambers' two side stairs run diagonally at about 35°. On an 8px
  conservative grid they leave a band 16–24px tall, which a 16px body cannot
  pass in the 4-way flood. Each of those chambers is still one connected floor
  without them: Ancient Ruins through its brick walks and the south floors, and
  the Aged Chambers through the straight central stair, which is 32px wide. The
  stairs are witnessed as solid.
- **Floor chips are floor.** The small dark marks in the Aged Chambers' tiles
  (about 10px each, e.g. (398–406, 219–229)) are chipped tiles, not holes. As
  colliders they were invisible snags, and the one beside the road home broke
  the straight-road check. They are walkable, and one is witnessed as open.
- **Cables on the Power Plant floor are walkable.** They lie flat. The barrels,
  the gauge panel, the turbine and all four generators are solid.
- **Light-stone edges count as floor.** The brick walks of Ancient Ruins end in
  a light stone lip (x 424–432 in the east). That lip is floor. Without it the
  east walk is 40px wide, too narrow for the straight-road check (spawn 16px
  west standable, road to the exit, solid just past it).
- **Where the house stands.** The house goes on the largest floor that holds
  its porch inside the canvas. A door below y≈278 puts PlotScene's indoor
  return off the 312px canvas, so every door here is at y≤272. On Ancient Ruins
  and the Power Plant the house stands mid-floor under the facade or turbine.
  In the Aged Chambers it stands west of the central stair, so the glyph stays
  in view. In the lab it stands on the west tiles, clear of the red machine.
  The roof overhangs wall art in places, as allowed on Magnetic Quarry. All
  five hold the tent, the house and a full tier-1 yard. No checkpoint was
  needed and nothing was excluded.
- **Friend-plot signs** were picked by a search over the real reach flood. It
  used the rules `friend-plot-reach.spec.ts` checks, plus three of its own:
  the sign's art clear of the house art, at least 32px from the spawn, and not
  on a stair. Slot 0 is nearest the road sign.

## No ponds

None of these paintings has open water. The only water-like art is the Decrepit
Lab's two blue tanks (north-west and north-east). They are sealed glass
cylinders behind a metal rim, not standing water you could fish or walk up
to, so they are solid scenery and there is no `pond`. All five rows have
`water: false`.

## Lighting follow-ups (not seeded here)

The rows are derived with no openings, as the brief asks. These paintings have
real emitters that a later lighting pass could seed:

- **Aged Chamber AN**: the green glyph on the dais and on the altar slab
  (centre ≈ (240,152) and (240,64)).
- **Aged Chamber O?**: the purple glyph, at the same positions.
- **Decrepit Lab**: the red machine's dome highlight (≈ (240,160)), the two
  floor lamps below the desk (≈ (207,110), (272,110)) and the two electric
  blue tanks (≈ (32,80), (448,80)).
- **Power Plant**: the gauge panel's two orange dials (≈ (338,88), (350,88)).
- **Ancient Ruins**: nothing that emits. The purple gates are painted
  ironwork.

## Tooling fixed on the way

- `pnpm run test:dir scripts` failed to load `author-zone-collision.spec.ts`,
  because the spec reaches `dungeon-object-types.ts`'s enum through the
  district map reader and `--experimental-strip-types` refuses enums. That
  branch of `test:dir` now uses `--experimental-transform-types`: 30 tests
  pass, where strip-only fails the spec before it runs.
- Two fixes this batch also needed were landed on `main` by the plains batch
  (#1025) before this PR rebased: `author:zone-collision` running with
  `--experimental-transform-types`, and `friend-plot-reach.spec.ts` reading
  fixtures through `terrainObstacles(id)` instead of a hand-kept
  `Record<TerrainId, …>`. The rebase took `main`'s versions.

## Verification

Re-run after rebasing onto `main` at ea1ba3563 (with the plains/badlands
#1025 and sea #1031 batches), from `apps/pmd-online`:

- `pnpm run test:dir`, all green:
  - `src/app/core/scenes/plot`: 36 files, 2752 tests, including
    `home-map-acceptance`, the witnesses, `terrain-station-reach`,
    `terrain-descriptor`, `friend-plot-reach` and `plot-lighting`;
  - `src/app/shared/config`: 1108 tests;
  - `src/app/core/scenes/district`: 749 tests;
  - `src/app/core/scenes/zone`: 67 tests;
  - `src/app/core/services/home`: 447 tests;
  - the terrain picker: 261 tests;
  - `debug-menu`: 14 tests;
  - `i18n-keys`: 21 tests;
  - `scripts`: 30 tests.
- `pnpm exec eslint . --no-cache`: clean.
- `pnpm run validate:story-keys`: clean.
- `pnpm run typecheck`: clean, but run with
  `NODE_OPTIONS=--max-old-space-size=4096`. On the fleet box Node's default
  heap is 2 GiB, and `tsconfig.spec.json` needs about 2.9 GB
  (`--extendedDiagnostics`). The bare script aborts with exit 134 before it
  reports anything. That is the box, not this change; `pnpm run test`
  already carries the same 4 GiB allowance.
- `pnpm run test`, run once before the rebase: 1001 of 1002 files and 16,492
  of 16,493 tests passed. The one failure was `tutorial-floor.spec.ts`'s
  50-seed plan hitting the 5s timeout under full-suite load. That spec is in
  `shared/lib/dungeon/tutorial`, which this batch does not touch, and it
  passes alone in 1.4s.
- No e2e was added. `native-home-zones.spec.ts` keeps its hard-coded twenty
  zones.
