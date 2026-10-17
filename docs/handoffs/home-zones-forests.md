# Forest friend-area homes — #2613 steps 2 and 3

Five friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/forests.ts`: **healing-forest,
mushroom-forest, secretive-forest, jungle, mist-rise-forest**. Each has a map
at the painting's native size, an emitted obstacle fixture, a row, three
friend-plot signs (`FRIEND_PLOT_SIGNS`) and painted-hazard witnesses in
`src/app/core/scenes/plot/home-zones-forests.witness.spec.ts`. The en/es/ja
names and blurbs were already in place (ticket 2). No painting was changed or
stretched, and none needed excluding: all five hold the house, the tier-zero
tent and a tier-one yard on real ground.

This follows `home-fallback-magnetic-quarry.md`, held for every map by
`home-map-acceptance.spec.ts`.

## How each map was made

1. **Seed.** `pnpm run author:zone-collision <slug> --painting
   docs/reference/zone-paintings/staging/feature/zone/<slug>.png --hsl …`.
   The seed is a starting point only, not ground truth. The HSL seeds caught
   either the brightest grass alone (Healing Forest: 40 rects, half the
   clearing missing) or nearly the whole canvas (Secretive Forest: 93 rects,
   with the boughs counted as ground).
2. **Review.** I hand-authored the walkable ground on the 8px grid, with the
   painting open at 4–8× and coordinate-labelled. Painted props stay solid as
   explicit rectangles. Water edges were measured pixel by pixel where the
   grid was ambiguous (Mist-Rise's ponds). No whole-canvas walkable mask was
   used, and no ground was invented.
3. **Write.** The reviewed mask went back through the same tool
   (`--mask`). Stations and exits were kept, and the `--overlay` SVG was
   written with **Before = the HSL seed** and **After = the reviewed mask**.
4. **Fixture.** `pnpm run emit:map-obstacles zone-<slug>`, never by hand.

Every map has `Below Player`, `obstacles`, `Stations` (`spawn`, `house`,
`sign`, plus `pond` on the three with water) and `Exits`, where `hub` and
`square` are the same rect on the east strip. That rect gives a ZoneScene
visit its road out, as on Rub-a-Dub River.

| zone | size | seed (HSL → rects) | final colliders | water |
|---|---|---|---|---|
| healing-forest | 480×336 | `90,140,0.4,0.4,0.8` → 40 | 27 | yes |
| mushroom-forest | 456×336 | `150,190,0.3,0.5,0.9` → 63 | 31 | no |
| secretive-forest | 456×312 | `180,215,0.8,0.25,0.6` → 93 | 18 | no |
| jungle | 456×336 | `110,140,0.6,0.2,0.4` → 71 | 19 | yes |
| mist-rise-forest | 456×312 | `140,165,0.5,0.4,0.6` → 74 | 28 | yes |

All five painting SHA-256s match `zone-manifest.json`.

**One rule shaped every door:** the reach flood (`station-reach.ts`) samples
the 16px body on a 2px grid at odd centres. A gap between the house's solid
base and a painted edge therefore has to be at least ~18px, not 16. An indoor
return whose body ends exactly on a collider edge also fails by 1px. Several
doors sit at a y that is not a multiple of 8 (244, 246, 260) for that reason.

## Per zone

### Healing Forest — `healing-forest`

- Door `(240,216)`, sign `(320,208)`, arrival `(336,196)`, hub/square
  `(352,192,8,24)`, pond `(160,280)` (west pool).
- Friend-plot signs `(288,160)`, `(192,160)`, `(240,296)`.
- **Why there.** The clearing is a cross: a wide band at y 160–216, two
  narrow strips running south between the pools. With the door any lower, the
  house's solid base left 16px gaps at the pool banks, and the porch and yard
  were cut off. At y 216 the house stands under the great tree, and its roof
  covers the root fan (the canopy and pools stay in view).
- The arrival y is pinned to 196 because the east wing is only three 8px rows
  tall.
- **Hazards.** The root fan / trunk, both pools and their bank rock (the
  banks run diagonally from x 176 / 304 at y 224 to x 200 / 280 at y 296), the
  canopy ring, and the bushes beyond the road home.

### Mushroom Forest — `mushroom-forest`

- Door `(144,244)`, sign `(336,216)`, arrival `(368,240)`, hub/square
  `(384,240,8,24)`. No pond: the painting has no water.
- Friend-plot signs `(296,260)`, `(288,168)`, `(224,264)`.
- **Why there.** The fallen log sits in the middle of the glade, so the house
  takes the west half and the road home leaves east. The door is at 244, not
  248, because the porch body at 248 grazes the red mushroom at
  (120–144, 280–304) by 1px.
- **Hazards.** The fallen log `(184–264, 192–232)`, the giant mushroom and its
  ring of small caps (none of it is ground above y 152), the eight small
  mushrooms of the south ring (each its own rect), and the blue and purple
  edge mushrooms.
- Signs were moved twice after captures. A first plot sign at (224,156)
  crowded the small caps, and one at (160,176) hid behind the roof. The road
  sign moved from (328,240) to (336,216) so that three plot signs fit on open
  glade.

### Secretive Forest — `secretive-forest`

- Door `(136,224)`, sign `(360,216)`, arrival `(384,192)`, hub/square
  `(400,184,8,32)`. No pond.
- Friend-plot signs `(280,216)`, `(248,272)`, `(216,216)`.
- **Why there.** The three stumps hold the centre, and the house stands west
  of them on the widest band of the clearing (y 176–224). The roof is clear of
  the stumps.
- The house does seal a small west pocket (x 40–96, y 176–224) from the
  arrival. It is still painted ground, and the yard is unaffected.
- **Hazards.** The stumps `(192–272, 120–176)`, the two glowing stumps and
  their roots (SW/SE), the purple undergrowth along the south, the boughs and
  side webs west/east, and the web-hung canopy north of y 72.

### Jungle — `jungle`

- Door `(228,260)`, sign `(408,184)`, arrival `(424,164)`, hub/square
  `(440,152,8,32)`, pond `(152,160)` (the root pool's south-west edge).
- Friend-plot signs `(296,216)`, `(96,208)`, `(48,156)`.
- **Why there.** The open lawn runs south of the root pool, between the
  fern banks. The house is centred, facing the great tree. Its roof edges
  overlap the two tall leaf plants slightly.
- The door is at 260, not 264, because the porch body must end above the
  broad leaves along the south edge (y≈291).
- **Hazards.** The root pool and the great tree / roots in it, the two tall
  leaf plants `(168–192 / 264–288, 144–192)`, the two fern clumps, the bushes
  either side of the pool, the palms and the red flowers / fern banks in the
  south corners.
- The plot-2 sign first stood at (228,184), behind the roof, and was moved to
  the west lawn.

### Mist-Rise Forest — `mist-rise-forest`

- Door `(228,246)`, sign `(408,208)`, arrival `(424,188)`, hub/square
  `(440,176,8,32)`, pond `(120,248)` (west pond).
- Friend-plot signs `(360,152)`, `(104,152)`, `(56,188)`.
- **Why there.** The two ponds nearly meet below the great stump: only
  ~88px of meadow at y 264–276 (measured per pixel row). The side meadows are
  80px deep, too shallow for a house plus its porch. The house therefore
  stands centre-front. Its roof covers the stump's root fan, and the trunk
  rises behind it.
- The door is at 246 so that the porch body clears the tip of the mist mound
  at (220–235, y≥282).
- **Hazards.** The great stump `(152–304, 168–200)` and its root mass
  `(176–296, 200–216)`, both ponds (cyan included, traced per row) and their
  flower islands, the two cut stumps, the two glowing mounds, and the mist
  mound on the south edge.

## Behaviour (decided)

- **Islands and side pockets stay solid** wherever reaching them would mean
  crossing painted water. Mist-Rise's flower islands are the case in point.
- **The roof may cover rear scenery** (Healing's root fan, Jungle's pool edge,
  Mist-Rise's root fan), as Magnetic Quarry's handoff allows. The solid base
  and doorway row stand on ground in every case.
- `friend-plot-reach.spec.ts` reading fixtures through `terrainObstacles()`,
  and `author:zone-collision` running with `--experimental-transform-types`,
  were both needed here too, and the plains batch (#1025) landed the same two
  changes on main first. The rebase keeps main's versions, so this batch only
  adds its three `FRIEND_PLOT_SIGNS` points per zone.
- `docs/design/22-home-building.md`'s batch table moves `forests.ts` to
  Offered, as the plains and sea batches did.

## Files

- Maps: `public/maps/zone-<slug>.json`.
- Fixtures: `src/testing/fixtures/zone-<slug>-obstacles.json`.
- Rows: `home-zones/forests.ts`. Plot signs: `shared/config/friend-plots.ts`.
- Witnesses: `core/scenes/plot/home-zones-forests.witness.spec.ts`. Each zone
  has 6 hazards, each inside a collider and neither standable nor walkable
  for all three roster bodies, plus 3–4 ground probes that stay standable
  with the tent and with the house.
- `home-zones-forests/`:
  - `<slug>.svg`: the `--overlay` (Before = HSL seed, After = reviewed mask).
  - `<slug>-review.png`: the colliders tinted red, with these overlays:

    | colour | marks |
    |---|---|
    | yellow box | house art |
    | orange box | house solid |
    | white box | tent art |
    | cyan box | tier-1 yard |
    | magenta | hub |
    | blue dot | arrival |
    | pink dot | sign |
    | cyan dot | pond |
    | white dots | plot signs |

  - `<slug>-day.jpg`: in-game captures, each zone as a tier-1 home by day
    (`pickTerrain` + `setHomeTier(1)` + `openPlot`, then `setHour(12)`).
  - `healing-forest-night.jpg`: the same at `setHour(0)`.

## Verification

- `pnpm run test:dir` passed on:
  - `src/app/core/scenes/plot`: 1934 tests, including `home-map-acceptance`,
    `terrain-descriptor`, `terrain-station-reach`, `plot-lighting`
    (midnight), `friend-plot-reach` and the witness spec.
  - `src/app/core/scenes/district`, `src/app/shared/config`,
    `src/app/core/services/home`, `src/app/core/scenes/zone` and
    `src/app/i18n-keys.spec.ts`: 2359 tests.
- `pnpm run lint` passed, and so did `pnpm exec eslint . --no-cache` (the
  exported `HomeZoneId` union grew).
- `pnpm run typecheck` passed with `NODE_OPTIONS=--max-old-space-size=4096`.
  On this box it runs out of heap without that, on the unmodified tree too.
- Captures came from the e2e build (`pnpm run e2e:build`), served locally and
  driven by an ad-hoc Playwright script through `@singularity/pmd-capture`'s
  `bootToHub`.
- `pnpm run test` (the full unit suite, run once at the end, after the
  rebase onto main with the plains and sea batches): see the PR body.
- No e2e spec was added or changed. The `native-home-zones` sweep stays at its
  20.
