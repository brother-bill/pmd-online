# Sea friend-area homes — #2613

Six friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/sea.ts`: Treasure Sea, Deep Sea Floor,
Bountiful Sea, Serene Sea, Deep Sea Current and Seafloor Cave. Each one has:

- a native map (`public/maps/zone-<slug>.json`);
- an emitted obstacle fixture (`src/testing/fixtures/zone-<slug>-obstacles.json`);
- its painted-hazard witnesses in `src/app/core/scenes/plot/home-zones-sea.witness.spec.ts`;
- three friend-plot signs in `FRIEND_PLOT_SIGNS`.

None was excluded. Seafloor Cave (glowing) stays in `excluded` (see below).

Base: `09f31dd22` (`origin/main` at authoring time).

## Native sources

All six paintings are the tracked references under
`docs/reference/zone-paintings/staging/feature/zone/`, used at their native
size. No painting, dimension or CDN key changed.

| slug | native px | map grid | SHA-256 |
|---|---|---|---|
| treasure-sea | 480×312 | 8 | `2e1a4ef3e66853db9a43ca0ee86a5a5c2184576381f34ca535583abb5f556261` |
| deep-sea-floor | 480×335 | 1 | `1cb22488a2f97d02709f8f83f6cd3d5ee7a95d567b8c3894f0ee21fb62e350bb` |
| bountiful-sea | 456×240 | 8 | `5c094a7080f14c57beb71ea7483a4d23e322ffeca5ebf77e5d99502231a7acaf` |
| serene-sea | 528×360 | 8 | `09ac6d65a91442e7ba51864b7d7252c732ec4ac75993e5bee33afe6bc43e1b7d` |
| deep-sea-current | 456×312 | 8 | `99cb341bc76ce42cd40274ab629c7a0d9db0a026bcb60249a586afddead522cf` |
| seafloor-cave | 360×336 | 8 | `99ff39437993e75698695920525391b7f0d2d4c8d18daf54e5ec6b7632bdc5e8` |

Deep Sea Floor (480×335) is kept exact. The author tool writes a 1px Tiled
grid for it, and collision stays on the 8px cells, with the last row clipped
to the canvas.

## Collision: seed, then review

Each map was seeded with `pnpm run author:zone-collision <slug> --painting
docs/reference/zone-paintings/staging/feature/zone/<slug>.png --hsl …`. The
reviewed result was written back through the same tool with `--mask`, a
hand-built walkable mask. The seed was never taken as ground truth.

**These paintings are seabeds.** The original game walks on them, so the
seabed is ground. Open water beyond the floor, coral, rock, wrecks, ruins
and crystal are solid.

The review also tidied every mask at cell level:

- a free 8px cell walled on three sides was closed;
- only the region reachable as one piece was kept, so no sealed pocket of
  "ground" is left inside scenery.

| slug | HSL seed | seed rects | final rects | what the review changed |
|---|---|---|---|---|
| treasure-sea | `175,200,0.6,0.55,0.9` | 116 | 43 | The seed took the open water above the seabed (the same cyan as the sand's edge) for ground. Ground is now the pale sand and the wreck's shadow on it, including the dithered band between them that the seed lost. The hull, the hole in it, the planks, both barrels, the anchor and every coral clump are solid. |
| deep-sea-floor | `210,222,0.9,0.2,0.45` | 98 | 65 | The seed was close. The glowing flower and its reflection are now one solid ellipse rather than a ragged edge, and the stray pebble cells are tidied. The rings of light round the flower are ground. Solid: the four rock lumps and the sea-plant tufts. |
| bountiful-sea | `130,170,0.3,0.55,0.8` | 28 | 34 | The seed lost nearly all the floor: the spiral fossil inlaid in it is pale and speckled. The floor was drawn by hand, and so were both lagoons, which are the seabed in shade, not water. Solid: the three shell houses, the rock piles, both south slabs and the four round boulders at the floor's edge. |
| serene-sea | `195,210,0.8,0.22,0.36` | 248 | 129 | The seed made every pebble solid, which speckled the floor with single blocked cells. Pebbles smaller than 60px (and under 12px across) are seabed now. The larger rocks, the fallen columns, the temple stairs and pillars, the four coral mounds, both coral beds and both anemones stay solid. The dark hollows are seabed. |
| deep-sea-current | `200,215,0.85,0.25,0.4` | 89 | 60 | The seed broke the floor into pieces along the current lines. Ground is now the whole oval floor, current lines and the light ribbon below the pedestal included: they are currents painted on the floor. Solid: the pedestal and its neck, the four lamps, and everything outside the oval (the dark water and the corner glow bands). |
| seafloor-cave | `305,330,0.9,0.15,0.32` | 59 | 12 | The seed read the brick floor and the crystal walls as the same magenta. The floor was drawn by hand: the dark chamber, the seal, the blue brick fan and the crimson brick floor. Solid: the two crystal walls, the crystal crown, and the small crystal on each side of the floor. |

`docs/handoffs/home-zones-sea-<slug>-collision.png` is each reviewed map
over its painting. Red is solid, blue is the road home, yellow is the tier-one
yard, magenta is the house's solid base, and the white outline is the house's
art. The white dot is the door, orange is the road sign, green is the spawn
and cyan are the three friend-plot signs.

## Deep Sea Current holds a home

This was the known risk. It does hold one: the oval floor is about 400×250px
of open ground once the pedestal and the lamps are solid. The house, the
tent and the tier-one yard pass `home-map-acceptance.spec.ts` for all three
roster bodies, so there was nothing to checkpoint.

## Behaviour (decided)

- **No pond on a seabed** (decided in the ticket). Every map has `spawn`,
  `house` and `sign` and nothing else, and every row is `water: false`.
  These paintings have no water surface for Whiscash's pier: the whole
  painting is under the sea, and its floor is the ground. The picker's
  pond-elsewhere line already tells the player.
- **The road home.** `hub` and `square` share one rect on the east side. The
  spawn sits west of it on the same line, so holding Right walks into it.
  - Deep Sea Floor opens onto the painting's own east edge.
  - The other five follow Magnetic Quarry's precedent: an internal strip
    before the wall, not a tunnel through it.

    | slug | where the strip is |
    |---|---|
    | Treasure Sea | Its east edge opens between two corals, but the gap is 20px and a 16px body cannot hold the line through it (`terrain-station-reach.spec.ts`). The strip is the last sand before the gap, `(448,168,8,32)`. |
    | Bountiful Sea | The east end of the east lagoon, before the rock. |
    | Serene Sea | Its east side is a pocket sealed off by a fallen column, so the strip is the open seabed's last ground before that column, `(392,120,8,24)`. |
    | Deep Sea Current | The oval's east rim. |
    | Seafloor Cave | The brick floor's east wall, by the spawn at the foot of the corridor. |
- **The house.** Each door has its 5×5 tier-one yard on reachable ground
  below it, and the house's art stays on the canvas. Where the art overlaps
  painted scenery, that scenery is BEHIND the house, as Magnetic Quarry's
  roof already is:
  - the wreck's planks and hull side on Treasure Sea;
  - the west rock pile on Bountiful Sea;
  - the dark hollow on Serene Sea;
  - the south-west lamp and the pedestal's neck on Deep Sea Current;
  - the seal on Seafloor Cave.
- **Seafloor Cave's house covers the seal.** Of every layout that fits the
  floor, only one leaves room for three friend-plot signs outside the largest
  house and the tier-two yard: the house high, in front of the seal, with
  everything else on the brick floor below. With the house lower, the signs
  would have to stand inside the tier-three art or on the crystal walls.
  The floor is 152px wide.
- **Friend-plot signs.** Three per map, picked by a throwaway probe under the
  rules `friend-plot-reach.spec.ts` holds, plus the two the plains batch
  added:
  - the 40×40 sign art is clear of every collider;
  - the sign is clear of the largest house art (tier 3's 128×144) and
    outside the tier-2 yard.

  Slot 0 is nearest the road sign.

| slug | spawn | door | sign | road (`hub` = `square`) | plot signs |
|---|---|---|---|---|---|
| treasure-sea | (416,176) | (240,208) | (312,232) | (448,168,8,32) | (368,232) (368,176) (420,204) |
| deep-sea-floor | (440,192) | (112,232) | (176,256) | (472,176,8,40) | (232,256) (288,256) (316,204) |
| bountiful-sea | (392,148) | (88,152) | (164,176) | (424,144,8,24) | (220,176) (276,176) (248,124) |
| serene-sea | (360,124) | (192,208) | (244,232) | (392,120,8,24) | (300,244) (308,300) (380,272) |
| deep-sea-current | (392,184) | (160,272) | (232,276) | (424,176,8,32) | (288,276) (288,220) (340,248) |
| seafloor-cave | (216,312) | (180,184) | (228,276) | (248,304,8,32) | (184,240) (132,264) (176,300) |

Fixtures were emitted from the maps with `pnpm run emit:map-obstacles
zone-<slug>`, never by hand.

## Seafloor Cave (glowing): still excluded

`seafloor-cave-glowing` stays in `SEA.excluded`, because it has the same
`placeId` as `seafloor-cave` and is an alternate painting of that friend
area. It was not authored, because the owner has not asked for it.

If they do, the geometry carries over. The two paintings differ in 2,770
pixels (2.3%), and every one of them is on the authored floor: the glowing
lines of the seal and the brick fan. No differing pixel falls inside a
collider, and the crystal walls are pixel-identical. Seafloor Cave's
reviewed map can therefore be reused as it stands, with only the image path
changed and a fresh `emit:map-obstacles`, and the slug moved to `offered`.

## Validation

All from `apps/pmd-online/`.

- `home-map-acceptance.spec.ts` passes for all six:
  - for the tent and the house, and for each of the roster's three extreme
    bodies;
  - it checks native size, fixture parity, stations, the road home from the
    spawn, distinct prompts, the porch below the door, and four tier-one
    flowers.

  No map is in `CORE_GAPS`.
- `terrain-station-reach.spec.ts` and `friend-plot-reach.spec.ts` pass for
  all six.
- `home-zones-sea.witness.spec.ts`: 172 tests.
- `pnpm run test:dir` over these paths: 295 files, 7,125 tests, all green.
  - `src/app/core/scenes/plot`
  - `src/app/core/scenes/zone`
  - `src/app/shared/config`
  - `src/app/shared/components`
  - `src/app/core/services/home`
  - `src/app/features`
  - `src/testing`
  - `src/app/i18n-keys.spec.ts`
- `pnpm run lint`: green.
- `pnpm run typecheck`: green with `NODE_OPTIONS=--max-old-space-size=4096`.
- Full `pnpm run test`, once at the end: 1,003 files, 16,935 tests, all green.
- No e2e added.

## Captures

The `e2e` build was served locally and driven with Playwright through
`@singularity/pmd-capture/automation`. Each capture:

1. boots to the square;
2. sets tier 1 (the house);
3. calls `pickTerrain`, then `openPlot`;
4. waits for `plotBase().houseDrawn`.

`__pmdLighting.setHour` sets the hour: 12 by day, 0 by night. The viewport
is 1280×720.

| file | what |
|---|---|
| `home-zones-sea-<slug>-day.png` | each zone at noon on arrival: the house, the road sign, three plot signs, and the walker on the spawn by the east road |
| `home-zones-sea-deep-sea-current-night.png` | Deep Sea Current at midnight: the house's windows lit, the painting graded |
| `home-zones-sea-<slug>-collision.png` | the reviewed collision over the painting (see above) |
