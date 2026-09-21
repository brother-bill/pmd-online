/**
 * The run seed `e2e/tests/secondary-terrain.spec.ts` enters Tiny Woods on,
 * and the reason a number has to be pinned here at all.
 *
 * The e2e wants one floor that a Water type can wade into. Which floors those
 * are is a property of the SEED, and it always was — the spec used to walk up
 * to four floors hoping to meet one, which is a coin flip it lost on shard 4
 * of frontend-deploy run 35548849792 (and on 3 of 6 local runs before that).
 *
 * Why a starter floor is ever wet at all, since `BALANCE
 * .secondaryTerrainDensityByDL` opens with `{maxDL: 5, density: 0,
 * riverAttempts: [0]}` and Tiny Woods is DL 3: the river/lake pass is indeed
 * switched off down there, but it is not the only thing that lays secondary
 * terrain. `secondary_structures_budget` (2, and not DL-gated) puts pools
 * inside rooms, which is what `secondary-terrain.spec.ts`'s "dl=3 mean
 * shoreline > 0" has been measuring all along. Offline scan of 160 DL-3
 * floors (40 run seeds × their first four): 56 carry water — roughly a
 * third, and 5 of those 40 runs met none across all four floors. Four tries
 * was never "plenty", and the warp-until-adjacent half below it was a second
 * draw on top of the first.
 *
 * So the seed is pinned instead, and this is the floor it buys (offline, via
 * `DungeonGenerator.generateReachableFloor` with the scene's own arguments —
 * `floorSeedFrom(RUN_SEED, 1)`, `floorGenerationProps(3)`, first attempt, no
 * carve): 20 secondary tiles, every one of them reachable on foot from the
 * player spawn, the nearest ONE step away.
 *
 * `secondary-terrain.spec.ts` (the unit one, next to the generator) asserts
 * exactly that, so a balance or generator change that dries this floor out
 * goes red in two seconds with a message telling you to re-pick, instead of
 * as a five-minute e2e that looks like the flake it replaced.
 */
export const SECONDARY_TERRAIN_RUN_SEED = 20260905;

/** Tiny Woods' dungeon level — what makes the floor above the floor it is. */
export const SECONDARY_TERRAIN_RUN_DL = 3;
