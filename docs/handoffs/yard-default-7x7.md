# Base camp: the default yard grows to 7×7 in 2D (#4606, part 1)

Fleet job 6640, 2026-11-22. Built on the shared yard-upgrade model
(`yard-upgrade-model.md`).

## What changed

- **`BALANCE.yardRadiusByTier` is `[3, 3, 3, 4, 6]`**: 7×7 (49 cells) at
  tiers 0 to 2. Tiers 3 and 4 keep 9×9 and 13×13. A saved 5×5 yard regrows
  through `growHomeRooms`, every piece one cell right and down, which is the
  same ground (`home-growth.spec.ts` pins it).
- **Editor store and `HomeService.buildMine`** build the yard from
  `yardShape(tier, savedSize(saved yard))`. `savedSize` is new in
  `placement.ts`: it reads `w`/`h` off a raw saved room. The purchase path is
  untouched.
- **One cap rule, `roomSlotCap(tier, room)`** (`placement.ts`): the yard's
  cap is `exteriorSlotCap(tier, yard)` and every interior room's is the
  tier's. `validatePlacement` uses it when the context names no `cap`, so the
  editor (`slotsTotal`, `contextFor`), the load reconcile, seed bags, the
  `?debug` starter garden and the camp-flower seeding all agree. The garden
  roll's spread and weed caps (`garden.ts`) use it as well.
- **`plot.scene.ts`** and **`yard-camp-view.ts`** fall back to
  `yardShape(tier)`. `yardOrigin(door, tier, size)` keeps its signature.
- **Non-square yards**: every 2D reader (`base-ground`, `yard-set`,
  `plot-prop-colliders`, `camp-scenery`, `yard-camp-view`, the room scene's
  yard pane through `yard-ground.ts`) already read `w` and `h` apart. New
  13×9 specs prove it: `base-ground.spec.ts`, `yard-camp-view.spec.ts`,
  `yard-ground.spec.ts`.
- **Show homes** (`model-homes.ts`): Bidoof's and the boarded house's yards
  are 7×7, pieces shifted +1,+1.
- **Signs and road points off every yard size.** `src/testing/yard-sizes.ts`
  (`YARD_SWEEP`) lists each tier's default and every `YARD_PLOTS` row,
  offered or not. `friend-plot-reach.spec.ts` now holds every friend-plot
  sign and the arrival spot below it off all of them, not just tier 1.
  `terrain-station-reach.spec.ts` holds the spawn, the road home and the road
  sign off them. Moved to pass:

  | camp | moved |
  |---|---|
  | forest | friend sign 2 (344,264) → (352,264) |
  | cavestop | road sign (344,352) → (352,340) |
  | spring | road sign (320,344) → (396,276); friend signs 0 (280,304) → (304,296), 1 (232,336) → (248,312) |
  | garden | road sign (224,280) → (156,256); friend signs 0 (168,280) → (212,240), 1 (176,224) → (176,196), 2 (228,200) → (248,196) |

  Road signs move in `public/maps/<camp>.json` and the fixtures were
  re-emitted (`pnpm run emit:map-obstacles <camp>`). Each spot was picked by
  a brute-force search under every rule the reach, prompt, 3D scenery, 3D
  pool and pickup specs hold a sign to, keeping 4px clear of the 15×15 yard's
  edge.
- **New assertion** (`terrain-station-reach.spec.ts`): on every camp a 2×2
  solid outdoor piece (`well`) fits the 7×7 default with every cell round it
  reachable from the porch, the piece's `yardPieceBox` standing.
- **e2e**: `base-terrain`, `home-3d` and `garden-breeding` use 7×7 cells
  (shifted +1,+1, the same ground they asserted on before), and
  `home-friends`' stub host yard is 7×7. The e2e project typechecks. It was
  not run, since Playwright cannot run in a fleet job.

## Behavior (decided)

- **Tier 4 gets 16 outdoor slots, not 12.** Its 13×13 default holds the
  `wide` row, and the brief takes the cap from `exteriorSlotCap`. The
  previous handoff expected the 7×7 default to make no default hold a row,
  but tiers 3 and 4 kept their sizes. Tier 3's 9×9 holds `ring`, whose cap
  (8) equals the tier's, so only tier 4 changes. I kept this rather than
  "the tier's own size never raises the cap": the yard's size is the only
  record of a purchase, so that rule would drop a bought `wide` yard back to
  12 at a tier-4 upgrade, and the load reconcile would evict 4 pieces.
  `district-ground-surfaces.spec.ts` and `home-zone-water-geometry.spec.ts`
  now pin the yard caps 4/4/8/8/16.
- **No zone home grounds exist to sweep.** Since 2026-11-05 a base stands
  only on the seven camps (`map-kinds.ts`: friend areas carry old `house`
  points that no scene reads). The sweep covers the camps. The zone geometry
  specs still pass at 7×7.
- **Garden is a narrow yard.** Its path past the house is three cells wide
  (x 176 to 232, edged by 8px colliders), so no 2×2 piece there can have a
  fully walkable ring. `NARROW_YARDS` names it with that reason. It must
  still fit a 2×2 piece that cuts off no ground a walker reached before,
  and a guard test fails if the exception stops being needed.
- **Cavestop's slot order.** The friend-plots header says nearest the road
  sign first. Cavestop's road sign moved 12px east and slot 1 is now a
  little nearer it than slot 0. I left its friend signs where they stood
  rather than move two of them about 96px.
- **Spring's house stands full size.** Its road sign no longer stands just
  behind the house, so `fitHouseModel` no longer shrinks it.
  `plot-prop-colliders.spec.ts` now lists spring with forest.

## Checks run (from apps/pmd-online)

- `pnpm run test:dir` over `features/home`, `shared`, `core/services/save`
  and `core/scenes/district-kit`: 11,958 passed.
- `pnpm run typecheck`: all five projects pass.
- `pnpm run lint` with the eslint cache deleted: passes.
- `pnpm run test`: 1,572 files, 26,835 passed.
