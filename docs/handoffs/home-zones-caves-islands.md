# Cave and island friend-area homes — #2613 batch 6

Six friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/caves-islands.ts`: Echo Cave, Cryptic
Cave, Legendary Island, Southern Island, Final Island and Enclosed Island.
Each has a native map (`public/maps/zone-<slug>.json`), an emitted obstacle
fixture (`src/testing/fixtures/zone-<slug>-obstacles.json`), its
painted-hazard witnesses in
`src/app/core/scenes/plot/home-zones-caves-islands.witness.spec.ts`, and
three friend-plot signs in `FRIEND_PLOT_SIGNS`. None was excluded.

Base: `09f31dd22` (`origin/main` at authoring time, with the plains and
badlands batch, #1025).

## Native sources

All six paintings are the tracked references under
`docs/reference/zone-paintings/staging/feature/zone/`, used at their native
size. No painting, dimension or CDN key changed.

| slug | native px | map grid | SHA-256 |
|---|---|---|---|
| echo-cave | 504×360 | 8 | `fe4d86244c8e7b096c45ecd88ee536d726f5b1102490bbb7bb01505bdf94beb7` |
| cryptic-cave | 360×312 | 8 | `e2f6bf2695e2b29d60659d25b842559e31feb31dd2c8e9d22565ca7357f6c594` |
| legendary-island | 478×261 | 1 | `95cd78339717a6273745bf29f097e2e9e8300854068ada84ed237f2177f677e8` |
| southern-island | 480×336 | 8 | `735ae12fa84c5cc9b711ed3dab75c2f8a39a89c8d237ca2c46a241ca1583c2ec` |
| final-island | 450×312 | 1 | `d26dce93a63f7a398be0a0564dd2a52e210ef7ae9c59f9cfd84012519b4beb82` |
| enclosed-island | 368×312 | 8 | `c6aa441effe0b84a1a40144823c6af7c77024f9c636e9c9cd8c55186feca0491` |

Legendary Island (478×261) and Final Island (450×312) are kept exact: the
author tool writes a 1px Tiled grid for them, and collision stays on 8px
cells, with the last column or row clipped to the canvas.

## Collision: seed, then review

Each map was seeded with `pnpm run author:zone-collision <slug> --painting
docs/reference/zone-paintings/staging/feature/zone/<slug>.png --hsl …`, and
the reviewed result was written back through the same tool with `--mask`
(a hand-edited copy of the seed's walkable mask). The seed was never taken
as ground truth: on four of the six the review started from "all solid" and
gave back only the ground the painting shows.

| slug | HSL seed | seed rects | final rects | what the review changed |
|---|---|---|---|---|
| echo-cave | `45,100,0.25,0.4,0.9` | 89 | 55 | The seed lost the floor's darker outer band and both stepped ledges where the side arms come down to the floor; both were given back, with the arms' lower lip, so a body fits along them. The raised dais and its stairs are ground. The two foreground mounds, both crevices with their teal pools, the pools under the arms and the whole stalactite wall are solid. |
| cryptic-cave | `40,140,0,0.45,0.75` | 40 | 16 | The black between the crystals is a chasm, so the seed's grey crystal faces went. What is left is the grey walkway, the pedestal platform at its head and the pale slab at its foot. |
| legendary-island | `60,100,0.5,0.4,0.6` | 20 | 30 | The seed held only the east meadow. Given back by hand: the west ledge below the small shrine, the tile bridge (outline included, so a body fits on it) and the cross's south tiles over the water. Both shrines, the volcano, the summit and its plaza (a cliff cuts it off from the cross) and the sea are solid. |
| southern-island | `40,110,0.4,0.35,0.95` | 59 | 34 | The seed read the dirt cliffs as ground. Now the ground is the plateau grass, the two grass steps down its front (with the lower step's lip) and the beach. The standing and fallen columns, every bush, the boulder, the beach rock, the sandbar and all water are solid. |
| final-island | `70,90,0.45,0.45,0.6` | 66 | 39 | Filled the grass tufts the seed lost, and gave back the path south through its tall-grass bands. The stone dais, the spires, the rim, the floating islets and the void are solid. |
| enclosed-island | `200,220,0.1,0.7,0.9` | 51 | 17 | The ground is the plateau top and the stone walkway south. Every pillar top around the plateau is a separate height, so they are all solid, and so are the whirlpool and the ice ring. |

`docs/handoffs/home-zones-caves-islands-<slug>-collision.png` is each
reviewed map over its painting: red is solid, blue the road home, yellow the
tier-one yard, and magenta the house's solid base. The white dot is the door,
orange the road sign, green the spawn, cyan the pond and purple the three
friend-plot signs.

## Behaviour (decided)

- **Where the house stands.** Three paintings had no open ground big enough
  that would leave the centrepiece in view:
  - On **Final Island** the house stands on the central stone dais. The dais
    is under the house art, and the door faces the path south.
  - On **Cryptic Cave** it stands on the crystal pedestal at the head of the
    walkway. The yard is the walkway's top.
  - On **Legendary Island** it stands on the west ledge, beside the small
    shrine, with its back to the rock. Both shrines and the summit stay in
    view.

  The other three stand on open ground:
  - Echo Cave: the west side of the floor, facing the glowing ring.
  - Southern Island: the back of the plateau. The art covers the bushes
    behind it and the head of the fallen column.
  - Enclosed Island: the plateau top. The art covers the crags behind it.
- **Pond.** The islands carry sea, but only **Southern Island** has a
  standable shore, its beach, and that is the only pond (`water: true`). The
  witness spec names the water it faces. There is no pond on the other
  islands:
  - Legendary Island's water is under the bridge, not beside a shore.
  - Enclosed Island's plateau and walkway drop as cliffs into the whirlpool.
  - Final Island floats in a void.

  The caves' crevice pools are not standable.
- **The road home.** `hub` and `square` share one rect, east of the spawn on
  the same line, so holding Right walks into it. Every one is an internal
  strip before solid scenery, as on Magnetic Quarry:
  - Echo Cave: the east arm, before the rock wall.
  - Cryptic Cave: the east end of the slab at the walkway's foot.
  - Legendary Island: the meadow's east edge.
  - Southern Island: the plateau's last grass before the boulder and the
    agave.
  - Final Island: the meadow's east rim.
  - Enclosed Island: the plateau's east edge, before the pillars.
- **Friend-plot signs.** Every sign passes all the rules
  `friend-plot-reach.spec.ts` holds. The plains batch also kept two more
  rules that the spec does not hold:
  - the sign's 40×40 art clear of every collider;
  - the sign clear of tier 3's art and outside the tier-2 yard.

  Only Echo Cave and Final Island keep both of those. The other four are too
  narrow, so:
  - **Legendary Island** and **Enclosed Island** keep the post's 16×16 foot
    clear. The sign art overlaps the cliff or rock behind it.
  - **Cryptic Cave** and **Southern Island** keep an 8×8 foot on ground.
    There, signs stand in front of crystals and foliage.
  - One sign each on Southern Island and Enclosed Island stands inside the
    tier-2 yard. The spec allows that on the tightest maps.
  - Tier 3's hut is still `awaitingArt`.
  - No sign stands behind the shipped house's 112×112 art.

  On each map a throwaway probe searched for a set that passed the spec.
  Slot 0 is the sign nearest the road sign.

| slug | spawn | door | sign | pond | road (`hub` = `square`) | plot signs |
|---|---|---|---|---|---|---|
| echo-cave | (412,248) | (168,240) | (344,296) | — | (424,232,8,40) | (336,208) (256,200) (248,320) |
| cryptic-cave | (176,292) | (188,112) | (216,296) | — | (216,280,8,32) | (184,224) (160,276) (188,168) |
| legendary-island | (456,180) | (128,160) | (48,176) | — | (470,168,8,40) | (240,180) (376,152) (432,168) |
| southern-island | (302,160) | (248,136) | (312,120) | (120,236) | (312,144,8,32) | (284,180) (228,192) (184,228) |
| final-island | (316,96) | (208,112) | (264,152) | — | (328,80,8,40) | (208,168) (292,100) (124,84) |
| enclosed-island | (222,136) | (176,112) | (236,104) | — | (232,128,4,32) | (198,164) (186,219) (198,274) |

Fixtures were emitted from the maps with `pnpm run emit:map-obstacles
zone-<slug>`, never by hand.

## Legendary Island and Articuno

Articuno's own Rescue Team row is `legendary-island`. Before this batch, Legendary Island
was not a home, so `starterTerrainFor('Articuno')` returned nothing. Now
that it is offered, the unchanged owner rule (the partner's own row first)
returns `'legendary-island'`. Two specs pinned the old answer and now pin
this one:

- `starter-home.config.spec.ts` ("puts Articuno on its own RT row …");
- `home-deeds.service.spec.ts` (Articuno joins the real-grant table).

Articuno is not a quiz partner, so no shipped team changes. The stale
"an Ice partner's Frigid Cavern, today" comment in `starter-home.config.ts`
is gone, and doc 22's note no longer cites Legendary Island as unsupported.

## Validation

All from `apps/pmd-online/`.

- `home-map-acceptance.spec.ts` passes for all six, for the tent and the
  house and for each of the roster's three extreme bodies. No map is in
  `CORE_GAPS`.
- `terrain-station-reach.spec.ts` and `friend-plot-reach.spec.ts` pass for
  all six.
- `home-zones-caves-islands.witness.spec.ts` passes.
- `pnpm run test:dir` over `src/app/core/scenes/plot` (2,348 tests),
  `src/app/shared/config` + `src/app/core/services/home` (1,545), and
  `src/app/core/scenes/zone`, `src/app/shared/components`,
  `src/app/features`, `src/testing` + `src/app/i18n-keys.spec.ts` (3,226):
  all green.
- `pnpm run lint`: green.
- `pnpm run typecheck`: green with `NODE_OPTIONS=--max-old-space-size=4096`.
- Full `pnpm run test` (once, at the end): 1,003 files, 16,929 tests, all
  green.
- No e2e added. `native-home-zones.spec.ts`'s sweep still lists the twenty
  core zones only.

## Captures

The `e2e` build (`pnpm run e2e:build`) was served locally on 4201 and driven
with Playwright through `@singularity/pmd-capture/automation`'s `bootToHub`.
Each capture boots to the square, sets tier 1 (the house), calls
`pickTerrain`, then `openPlot`, and waits for `plotBase().houseDrawn`.
`__pmdLighting.setHour` sets the hour: 12 by day, 0 by night. Viewport
1280×720. `plotBase()` reported each zone as its own terrain with the house
standing, and Southern Island alone with `water: true`.

| file | what |
|---|---|
| `home-zones-caves-islands-<slug>-day.png` | each zone at noon on arrival: house, road sign, three plot signs, the walker on the spawn by the road home |
| `home-zones-caves-islands-southern-island-night.png` | Southern Island at midnight: the house's windows lit, the painting graded |
| `home-zones-caves-islands-<slug>-collision.png` | the reviewed collision over the painting (see above) |

On the two narrow paintings, Cryptic Cave (360px) and Enclosed Island
(368px), the 1280px view shows a black band on the right where the painting
ends. That is how the plot camera frames any painting narrower than the
view. This batch does not change it.
