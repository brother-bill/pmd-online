# Lake and shore friend-area homes — #2613 batch 7

Two of the five friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/lakes-shores.ts`: **Shallow Beach** and
**Ice Floe Beach**. Each has a native map (`public/maps/zone-<slug>.json`), an
emitted obstacle fixture (`src/testing/fixtures/zone-<slug>-obstacles.json`),
a pond on painted water, its witnesses in
`src/app/core/scenes/plot/home-zones-lakes-shores.witness.spec.ts`, and three
friend-plot signs in `FRIEND_PLOT_SIGNS`.

**Waterfall Lake, Mystic Lake and Tadpole Pond are `excluded`.** None of
them paints enough ground to hold a home without breaking a rule of the
brief. The owner chose to exclude them on 2026-10-17 (#1037), and the reason
is recorded beside each in `lakes-shores.ts`. See "Not offered" below.

Base: `591eaab78`.

## Native sources

The paintings are the tracked references under
`docs/reference/zone-paintings/staging/feature/zone/`, used at native size.
No painting, dimension or CDN key changed.

| slug | native px | map grid | SHA-256 |
|---|---|---|---|
| shallow-beach | 552×288 | 8 | `3d6711e8ca9c0c847fd304b1f058cc41c1d7583eac76f660a40418df8aa7fc9c` |
| ice-floe-beach | 425×288 | 1 | `c8f57bd264da6842f55363fb72d99ef4a98d2f00610494cd5b0848bf7406f28b` |

Ice Floe Beach (425 wide) keeps its exact width: the author tool writes a
1px Tiled grid, and collision stays on the 8px cells, with the last column
clipped to the canvas.

## Collision: seed, then review

Each map was seeded with `pnpm run author:zone-collision <slug> --painting
docs/reference/zone-paintings/staging/feature/zone/<slug>.png --hsl …` and the
reviewed mask written back through the same tool with `--mask`. Water is
always solid: every walkable 8px cell was checked to hold no pixel of the
painting's water colour (the `paintedWater` rule each witness row carries).

- **Shallow Beach** (57 rects). The beach is walkable down to the dry sand
  above the surf's first pale band. The sea, all four pineapple huts, the
  dark rocks on the sand, the cliffs and the palms are solid, and so is the
  sand cut off behind the huts. The sprout in the middle of the beach is
  solid. The one beside the arrival is left walkable like the ferns,
  because it stands in the only gap between the arrival and the beach (a
  dark rock closes the other side).
- **Ice Floe Beach** (34 rects). The home floe and the berg's lower ledge
  are ground, joined where they touch. The open sea, every floe with water
  all round it, the floe's raised west spur and the berg's face are solid.

`docs/handoffs/home-zones-lakes-shores-<slug>-collision.png` is the reviewed
collision over the painting at 2×: red is solid, the white dot the door,
orange the road sign, cyan the pond, green the spawn, and the blue dots the
road home.

## Behaviour (decided)

- **Stations.** Each map has `spawn`, `house`, `sign` and `pond`, and both
  rows are `water: true`. The pond point is painted water that a walker
  looks out over from the shore (the surf on Shallow Beach, the open sea
  east of the floe on Ice Floe Beach). The witness spec holds the point to
  the painting's water colour, inside a collider, with a standable spot
  where the prompt names it.
- **The road home.** `hub` and `square` share one rect on the east side, as
  the forest and plains batches and Rub-a-Dub River do. ZoneScene routes
  every exit to the square anyway; the witness spec pins the two rects
  equal.
  - Shallow Beach: the painting's east edge beside the right-hand hut,
    `(544,136,8,32)`. The spawn moved from the draft's `(528,116)`, a pocket
    beside the hut too narrow for the default body to step west, to
    `(532,148)` on open sand.
  - Ice Floe Beach: the end of the berg's ledge before its wall,
    `(352,72,8,24)` (an internal strip, the Magnetic Quarry precedent). The
    spawn moved from `(336,84)` to `(336,76)`: at y 84 the default body
    clipped the ledge's lip one step west.
- **The house.** Each door has its tier-one yard on reachable ground, and
  the art stays on the canvas. Where the roof overlaps painting it is
  scenery BEHIND the house: a dark rock on Shallow Beach, and the sea and
  the berg's foot behind the floe on Ice Floe Beach.

| slug | spawn | door | sign | pond | road (`hub` = `square`) | plot signs |
|---|---|---|---|---|---|---|
| shallow-beach | (532,148) | (272,168) | (344,176) | (216,232) | (544,136,8,32) | (416,152) (176,144) (112,128) |
| ice-floe-beach | (336,76) | (200,184) | (144,192) | (312,176) | (352,72,8,24) | (300,56) (216,88) (236,240) |

Fixtures were emitted with `pnpm run emit:map-obstacles zone-<slug>`, never by
hand.

## Not offered: excluded by the owner

The brief asks for a checkpoint with the owner before excluding a painting
that cannot hold the house, the tent and a tier-one yard. The owner's answer
(2026-10-17) was to exclude all three. #1037 moved them from `pending` to
`excluded`, and their maps were never authored. These are the facts that call
was made on.

The house is 112×112 art with its feet on the door, so the door must be at
y ≥ 112. Its solid base is 80×32. Its porch is one 16px cell below the door,
and its tier-one yard is 5×5 cells of 16px around the door. A home also
needs six prompt targets, each at least `walkUpPromptRadiusPx` (56px) from
the others: the door, the sign, the pond and three friend-plot signs, each
with ground one cell below it.

- **Waterfall Lake** (456×312). Its only painted ground is the two cliff-top
  meadows either side of the fall. The map's 32 colliders leave
  4,128 px walkable, all inside x 0–127, y 16–75 (the west meadow). Both
  meadows end above y 76. Below them is lake and tree canopy down to the
  bottom corners, whose grass is a sliver between trees. A door at
  y ≥ 112 stands in the lake. A door on a meadow puts the house's art (and
  the tent's, which needs y ≥ 80) off the top of the canvas.
- **Mystic Lake** (481×336). It paints no ground at all. The lake, its
  darker outer band (the same hue, 187–191°, and the same wave strokes) and
  the deep water above are all water. The rest is coral islands and kelp.
- **Tadpole Pond** (504×336). The only ground a walker can reach is the
  south grass band and the path off the south edge. The arch round the top
  pond and the two upper side bands are ground, but water surrounds them.
  Two pairs of tree stumps cut the south band, so the reachable part is
  roughly x 176–328 by y 288–336. That holds the house at the head of the
  path, its porch and four yard cells. It cannot hold six prompt targets
  56px apart, with every friend-plot sign outside the tier-one yard.
  The big lily pads float on open water.

Rub-a-Dub River gets its house over water with authored timber decks
(`Ground Surfaces`, `wood-deck`). It is a core map in `CORE_GAPS`. The brief
rules that out here: water cells are always solid, and Waterfall Lake's
`public/zone-ambience/waterfall-lake.json` regions must own no walkable pixel.

So none of the Waterfall Lake conversion the brief described was done, and the exclusion keeps it that way:
- `zone-water-real-zones.spec.ts` still pins `['spawn']` / `['square']`;
- `e2e/tests/zone-ambience-proof.spec.ts` still walks west (`ArrowLeft`);
- doc 61 §3 is unchanged;
- `public/zone-ambience/waterfall-lake.json` is untouched.

`src/app/core/services/test-api/zone-water-observation.spec.ts` reads only
sprite names and the painting's size, never a station or an exit, so it does
not move whichever way the call goes. Confirmed by reading it.

## Validation

All from `apps/pmd-online/`.

- `home-map-acceptance.spec.ts` passes for both maps, for the tent and the
  house and for each of the roster's three extreme bodies. No map is in
  `CORE_GAPS`.
- `terrain-station-reach.spec.ts` passes for both. The draft failed its
  "walk west into camp" step on both spawns; that is why they moved.
- `home-zones-lakes-shores.witness.spec.ts`, `friend-plot-reach.spec.ts`
  and the rest of `src/app/core/scenes/plot`: 34 files, 1,670 tests, green.
- The wider `test:dir` set, lint, typecheck and the full `pnpm run test`:
  see the job report.
- No e2e added or changed. A fleet job cannot run Playwright
  (`config/fleet-e2e-guard.mjs`), and `zone-ambience-proof` is unchanged.

## Captures

The `e2e` build was served locally and driven with Playwright through
`@singularity/pmd-capture/automation`. Each capture boots to the square,
calls `setHomeTier(1)` (the house) and `pickTerrain`, then `enterPlot`, and
waits for `plotBase().houseDrawn`. `__pmdLighting.setHour` sets the hour:
12 by day, 0 by night. Viewport 1280×720.

| file | what |
|---|---|
| `home-zones-lakes-shores-<slug>-day.png` | each zone at noon on arrival: house, road sign, three plot signs, the walker on the spawn by the east road |
| `home-zones-lakes-shores-shallow-beach-night.png` | Shallow Beach at midnight: the house's windows lit, the painting graded |
| `home-zones-lakes-shores-<slug>-collision.png` | the reviewed collision over the painting (see above) |
