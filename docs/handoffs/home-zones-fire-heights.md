# Volcano and mountain friend-area homes — #2613 batch 6

Two of the five friend areas move from `pending` to `offered` in
`src/app/shared/config/home-zones/fire-heights.ts`: Crater and Mt. Moonview.
Each has a native map (`public/maps/zone-<slug>.json`), an emitted obstacle
fixture (`src/testing/fixtures/zone-<slug>-obstacles.json`), its painted-hazard
witnesses in `src/app/core/scenes/plot/home-zones-fire-heights.witness.spec.ts`,
and three friend-plot signs in `FRIEND_PLOT_SIGNS`.

Volcanic Pit, Rainbow Peak and Stratos Lookout stay `pending`. On their painted
ground none of them holds the house, its tier-one yard and the signs (see
"The three that do not fit"). Moving a friend area to `excluded` is the owner's
call, because the owner rule wants every friend area, so it waits on the owner.
None of their maps is committed: a `zone-*.json` with a `house` point is held to
the acceptance list the moment it lands.

Base: `09f31dd22` (`origin/main`, after the plains and badlands batch).

## Native sources

All five paintings are the tracked references under
`docs/reference/zone-paintings/staging/feature/zone/`, used at their native
size. No painting, dimension or CDN key changed.

| slug | native px | map grid | SHA-256 |
|---|---|---|---|
| crater | 456×312 | 8 | `c40915baba5ab00d585274a137b3e5474e36c2a9954993a8ca8daee5c4ce5207` |
| mt-moonview | 480×336 | 8 | `e69fdc4b6d0c8106b257d95998ccdea1f7dbdc329a16a77a0ebc36181e512fb1` |
| volcanic-pit | 480×312 | — | `ea5effdcd3af002038078b32491360cc46b975709c432476c0a004ce050b5242` |
| rainbow-peak | 456×312 | — | `747a2ea66d1e6654c43a335568a8a9c32a519d3b796fb501dd6f4d08a3303509` |
| stratos-lookout | 320×312 | — | `e973b274b6caac7a3d0274a5457a9ebaae8de9091a6cb5ad0421a0108039fab3` |

## Collision: seed, then review

Each map was seeded with `pnpm run author:zone-collision <slug> --painting
docs/reference/zone-paintings/staging/feature/zone/<slug>.png --hsl …`. The
reviewed result was written back through the same tool with `--mask`, a
hand-edited copy of the seed's walkable mask. The seed was never taken as
ground truth. The HSL values below are the seed as re-run on this branch for
the record. The committed maps are the reviewed masks.

| slug | HSL seed | seed rects | final rects | what the review changed |
|---|---|---|---|---|
| crater | `5,20,0.6,0.05,0.45` | 171 | 77 | The seed kept the dark crater floor and broke the red-hot rings into single cells wherever their texture left an 8px cell. The rings are now whole, walkable ground. The glowing vent at the heart, the vent under the north rim, both side lava pools, the two southern lava spills, every boulder and the spires on the crater wall are solid. |
| mt-moonview | `120,180,0.6,0.35,0.8` | 79 | 58 | The seed read the terraces and the meadow as ground but lost the three stone slabs (the stone table's ring, the slab mid-slope and the one by the road). Those slabs are given back, apart from the standing stones and the stone table. The hollow in the hilltop and its lip, the cliff edge above the dark range, both slopes, every pine and the night sky are solid. |

`docs/handoffs/home-zones-fire-heights-<slug>-collision.png` shows each
reviewed map over its painting:
- red is solid, blue the road home, yellow the tier-one yard, magenta the
  house's solid base, and the white outline the house's 112px art;
- the white dot is the door, orange the road sign, green the spawn and light
  blue the three plot signs.

## Behaviour (decided)

- **Stations.** Every map has `spawn`, `house` and `sign` and nothing else.
  Lava is not water: Crater's vent, pools and spills are solid and there is
  no `pond`, so both rows are `water: false`. The witness spec asserts that
  for every offered row.
- **The road home.** `hub` and `square` share one rect on the east side. The
  spawn sits west of it on the same line, so holding Right walks into it.
  - Crater's road is the crater floor's own exit at the painting's east edge,
    `(448,152,8,32)`.
  - Mt. Moonview's east edge is the slope down to the dark range. Its road is
    the last ground east of the stone slab by the road, `(368,248,8,32)`, an
    internal strip before the slope, as at Magnetic Quarry.
- **The house.** Each door has its 5×5 tier-one yard on reachable ground below
  it, and the house's art stays on the canvas.
  - Crater's house stands on the west floor with its back to the crater wall.
  - Mt. Moonview's stands on the lower terrace. Its roof covers the bottom of
    the hollow, which reads as scenery behind the house, as Magnetic Quarry's
    roof already does.
- **Friend-plot signs.** Three per map, picked under the rules
  `friend-plot-reach.spec.ts` holds. Each is clear of the house art. Slot 0
  is nearest the road sign.

| slug | spawn | door | sign | road (`hub` = `square`) | plot signs |
|---|---|---|---|---|---|
| crater | (424,168) | (120,200) | (184,224) | (448,152,8,32) | (344,176) (288,176) (240,216) |
| mt-moonview | (352,256) | (236,288) | (296,232) | (368,248,8,32) | (296,176) (176,120) (168,208) |

Fixtures were emitted from the maps with `pnpm run emit:map-obstacles
zone-<slug>`, never by hand.

## The three that do not fit

The painted ground of each was cut by hand as an honest mask. A throwaway
probe (not committed) then asked the questions `home-map-acceptance.spec.ts`
and `friend-plot-reach.spec.ts` ask, with the same helpers:
- `houseArtBox` / `houseSolidBox`;
- `blockedYardCells` and `validatePlacement` for four tier-one flowers, for
  the tent and the house, with each of the roster's three extreme bodies;
- `mapReach` from the porch with the house base as a wall;
- the friend-sign rules (reachable, an arrival cell below, outside the
  tier-one yard, 56px apart from each other, from the door and from the road
  sign), plus not hidden behind the house art.

The probe tried every door on a 4px grid with the house's and tent's solid base
on painted ground. The `overhang` run drops that one condition, so the base
may hang over lava or cloud. It shows what a pass would cost.

`docs/handoffs/home-zones-fire-heights-<slug>-painted-ground.png` shows each
mask (red is everything outside it).

| slug | painted ground | doors with the base on it | best tier-one yard | signs placeable (road sign + 3 plot signs) | with the base overhanging |
|---|---|---|---|---|---|
| volcanic-pit | the stone disc (≈112px across) and its causeway (≈40px wide). The rest is a lava sea: each lavafall lands in a splash ring. | 39 | 4/4 | 1/4 | passes, with the house over the lava ring and the road sign out on the lava |
| rainbow-peak | the summit plaza (≈100×46px), the stairs and the path (≈27px wide). The rest is a sea of cloud. | 3 | 1/4 | 0/4 | still fails: best yard 3/4 |
| stratos-lookout | the cloud walkway (≈48px wide, 72px at its head). The rest is cloud bank and sky. | 0 | 0/4 | 0/4 | passes, with the house 32px wider than the walkway on both sides and the road sign in the sky |

- Volcanic Pit: the house fits on the disc, but its 112px art then covers
  the whole disc, and the causeway takes only one sign.
- Rainbow Peak: the plaza is narrower than the house base plus the yard.
- Stratos Lookout: the house base (80px) is wider than the walkway. The
  ticket's rule that the walkway is never widened beyond the painted cloud
  decides it.

## Validation

All from `apps/pmd-online/`.

- `home-map-acceptance.spec.ts` passes for Crater and Mt. Moonview, for the
  tent and the house, with each of the roster's three extreme bodies. No map
  is in `CORE_GAPS`.
- `home-zones-fire-heights.witness.spec.ts`: 96 tests. Lava, vents, cliff
  edges, slopes, stones and sky are held solid, and the ground beside them
  walkable, for every roster body.
- `pnpm run test:dir` over `src/app/core/scenes/plot`,
  `src/app/core/scenes/zone`, `src/app/shared/config`,
  `src/app/shared/components`, `src/app/core/services/home`,
  `src/app/features`, `src/testing` and `src/app/i18n-keys.spec.ts`: 295
  files, 6,845 tests, all green.
- `pnpm run lint`: green.
- `pnpm run typecheck` (with `NODE_OPTIONS=--max-old-space-size=4096`): green.
- Full `pnpm run test` (once, at the end): 1,003 files, 16,651 tests, all green.
- No e2e added.

## Captures

The `e2e` build was served locally (`http-server` on 4201) and driven with
Playwright through `@singularity/pmd-capture/automation`'s `bootToHub`. Each
capture:
1. sets tier 1 (the house) and marks `square.plot` and `home.arrival`;
2. calls `pickTerrain`, then `openPlot`;
3. waits for `plotBase().houseDrawn` and the camera fade to finish;
4. sets the hour with `__pmdLighting.setHour` (12 by day, 0 by night) and
   waits 30 frames.

Viewport 1280×720.

| file | what |
|---|---|
| `home-zones-fire-heights-<slug>-day.png` | each zone at noon on arrival: house, road sign, three plot signs, the walker on the spawn by the east road |
| `home-zones-fire-heights-crater-night.png` | Crater at midnight: the house's windows lit, the painting graded |
| `home-zones-fire-heights-<slug>-collision.png` | the reviewed collision over the painting (see above) |
| `home-zones-fire-heights-<slug>-painted-ground.png` | the painted-ground mask of each zone that does not fit |
