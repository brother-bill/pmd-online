# Plains and badlands friend-area homes — #2613 batch 5

Five friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/plains-badlands.ts`: Sacred Field, Wild
Plains, Ravaged Field, Thunder Meadow and Furnace Desert. Each has a native
map (`public/maps/zone-<slug>.json`), an emitted obstacle fixture
(`src/testing/fixtures/zone-<slug>-obstacles.json`), its painted-hazard
witnesses in `src/app/core/scenes/plot/home-zones-plains-badlands.witness.spec.ts`,
and three friend-plot signs in `FRIEND_PLOT_SIGNS`. None was excluded.

Base: `7d8ae9ce0` (`origin/main` at authoring time).

## Native sources

All five paintings are the tracked references under
`docs/reference/zone-paintings/staging/feature/zone/`, used at their native
size. No painting, dimension or CDN key changed.

| slug | native px | map grid | SHA-256 |
|---|---|---|---|
| sacred-field | 480×312 | 8 | `e20ddc24f77da9f05ace5c4030feb7551cb1e3fb3423abb92745f59535bce526` |
| wild-plains | 456×336 | 8 | `731956e382ca372e52f839cfba1e632d2c11121f04a8754dfdecb9979e212c1f` |
| ravaged-field | 480×312 | 8 | `0270d20b391dbd6ba227c5b337816c5ed04ead174071c746568f980ddef66d7d` |
| thunder-meadow | 455×335 | 1 | `e952fd7406f5fa5c3168f48480fdf87ea8ae246b6e7ae813171a2061d2d0da72` |
| furnace-desert | 457×336 | 1 | `67464b8585f2a3bb364e0fc68386cd36aafc4bb5aadffc6c70b80a819504f330` |

Thunder Meadow (455×335) and Furnace Desert (457×336) are kept exact: the
author tool writes a 1px Tiled grid for them, and collision stays on the
8px cells, with the last column or row clipped to the canvas.

## Collision: seed, then review

Each map was seeded with `pnpm run author:zone-collision <slug> --painting
docs/reference/zone-paintings/staging/feature/zone/<slug>.png --hsl …`, and
the reviewed result was written back through the same tool with `--mask`
(a hand-edited copy of the seed's walkable mask). The seed was never taken
as ground truth.

| slug | HSL seed | seed rects | final rects | what the review changed |
|---|---|---|---|---|
| sacred-field | `100,170,0.25,0.1,0.85` | 55 | 48 | Blocked the grass fringe on the horizon (y < 72). The seed already held every stone of the ring, the tall rock, both side cliffs and the three foreground boulders. |
| wild-plains | `40,140,0.3,0.25,0.85` | 36 | 11 | The seed took the green hills and their tree line for meadow: everything above y 112 is now solid, plus the tree clumps at both ends. The rock heap is solid. |
| ravaged-field | `80,150,0.3,0.2,0.8` | 127 | 95 | The dusty track is the same yellow as the rock shelves, so the seed lost all of it. The track, the sand pocket off its upper right and the four bare patches in the grass were given back by hand. The cracked boulder at its foot, both stumps, both dead trees, the rocks and every shelf and shelf face are solid. |
| thunder-meadow | `40,75,0.4,0.35,0.9` | 90 | 12 | The seed read the mesa pillar TOPS as grass and the darker grass bands as scenery. Now the plateau is ground, and solid scenery is the storm sky, the pillars, the crack across the north path, both blue boulders, the dead tree, the side cliffs and the two foreground cliff mounds. |
| furnace-desert | `35,60,0.55,0.45,0.95` | 54 | 48 | Added the sky and haze line (y < 96). The glowing sinkhole and the small ripple pit behind it are quicksand, so they are solid. So are the sandfall landings inside each rock wall. The seed already held the walls, the spires and the foreground boulders. |

`docs/handoffs/home-zones-plains-badlands-<slug>-collision.png` is each
reviewed map over its painting: red is solid, blue the road home, yellow the
tier-one yard, and magenta the house's solid base. The white dot is the door,
orange the road sign and green the spawn.

`author:zone-collision` itself failed on `main` before this batch: under
`--experimental-strip-types` it reaches a TypeScript `enum`
(`dungeon-object-types.ts`) through `district-map.ts` and dies with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. The script now runs with
`--experimental-transform-types` (the Magnetic Quarry handoff ran it that way
by hand).

## Behaviour (decided)

- **Stations.** Every map has `spawn`, `house` and `sign` and nothing else.
  None of these paintings shows water, so there is no `pond` anywhere and
  every row is `water: false`. Furnace Desert's sinkhole is quicksand, not
  a pond.
- **The road home.** `hub` and `square` share one rect on the east side, and
  the spawn sits west of it on the same line, so holding Right walks into it.
  - Sacred Field, Wild Plains and Furnace Desert open onto the painting's own
    east edge.
  - Thunder Meadow's east rim is a mesa pillar over cliff tufts, with a 20px
    gap between them behind the east boulder that no body fits through. Its
    road is the plateau's last ground before the tufts, `(424,224,8,40)`.
  - Ravaged Field's east side is rock shelves, and the one grass band that
    reaches the edge runs under a dead tree's trunk. Its road is the last
    grass before the shelves, south-east of the track, `(352,240,8,40)`.
  - Both follow Magnetic Quarry's precedent: an internal strip before the
    wall, not a tunnel through it.
- **The house.** Each door has its 5×5 tier-one yard on reachable ground
  below it, and the house's art stays on the canvas. Where the art overlaps
  painted scenery, it is scenery BEHIND the house, as Magnetic Quarry's roof
  already does: the Thunder Meadow mesas, the Furnace Desert west wall, and
  the grass above the top of Ravaged Field's track.
- **Friend-plot signs.** Three per map, picked by a throwaway probe under the
  rules `friend-plot-reach.spec.ts` holds, plus two that spec does not:
  - the 40×40 sign art clear of every collider (no post on a boulder or a
    tree base);
  - clear of the largest house art (tier 3's 128×144) and outside the tier-2
    yard.

  Slot 0 is nearest the road sign.
- `friend-plot-reach.spec.ts` now reads fixtures by id through
  `terrainObstacles()` (`src/testing/home-zone-maps.ts`), like the four specs
  #1018 converted. It had kept its own 27-import table, so every batch would
  have had to edit it.

| slug | spawn | door | sign | road (`hub` = `square`) | plot signs |
|---|---|---|---|---|---|
| sacred-field | (416,196) | (100,224) | (176,248) | (472,176,8,40) | (184,192) (236,220) (288,244) |
| wild-plains | (408,228) | (112,232) | (176,256) | (448,208,8,40) | (136,296) (216,296) (196,180) |
| ravaged-field | (328,256) | (240,152) | (296,208) | (352,240,8,40) | (296,264) (204,228) (172,276) |
| thunder-meadow | (392,240) | (136,224) | (72,248) | (424,224,8,40) | (212,300) (284,248) (308,196) |
| furnace-desert | (416,252) | (136,240) | (200,248) | (448,232,9,40) | (256,244) (224,300) (284,192) |

Fixtures were emitted from the maps with `pnpm run emit:map-obstacles
zone-<slug>`, never by hand.

## Validation

All from `apps/pmd-online/`.

- `home-map-acceptance.spec.ts` passes for all five, for the tent and the
  house and for each of the roster's three extreme bodies. It checks native
  size, fixture parity, stations, the road home from the spawn, distinct
  prompts, the porch below the door, and four tier-one flowers. No map is in
  `CORE_GAPS`.
- `home-zones-plains-badlands.witness.spec.ts`: 135 tests.
- `pnpm run test:dir` over `src/app/core/scenes/plot`,
  `src/app/core/scenes/zone`, `src/app/shared/config`,
  `src/app/shared/components`, `src/app/core/services/home`,
  `src/app/features`, `src/testing` and `src/app/i18n-keys.spec.ts`: 294
  files, 6,646 tests, all green.
- `pnpm run lint`: green.
- `pnpm run typecheck`: green with `NODE_OPTIONS=--max-old-space-size=4096`.
  The default heap died at 2 GiB before diagnostics, as the Sky Blue Plains
  handoff also found.
- Full `pnpm run test` (once, at the end): 1,002 files, all green.
- No e2e added. `native-home-zones.spec.ts`'s sweep still lists the twenty
  core zones only.

## Captures

The `e2e` build was served locally and driven with Playwright through
`@singularity/pmd-capture/automation`. Each capture boots to the square,
sets tier 1 (the house), calls `pickTerrain`, then `openPlot`, and waits for
`plotBase().houseDrawn`. `__pmdLighting.setHour` sets the hour: 12 by day,
0 by night. Viewport 1280×720.

| file | what |
|---|---|
| `home-zones-plains-badlands-<slug>-day.png` | each zone at noon on arrival: house, road sign, three plot signs, the walker on the spawn by the east road |
| `home-zones-plains-badlands-thunder-meadow-night.png` | Thunder Meadow at midnight: the house's windows lit, the painting graded |
| `home-zones-plains-badlands-<slug>-collision.png` | the reviewed collision over the painting (see above) |
