/**
 * Run seeds the dungeon e2e specs enter on, and what each one buys.
 *
 * A probe that needs a PARTICULAR kind of floor — one with water in it, one
 * with room to pace up and down — used to hope for one and walk away red when
 * it didn't get one. These are the floors it gets instead, pinned through
 * `__pmdTestApi.pinNextRunSeed` so the entry around them is still the real
 * thing: the dungeon list, the party panel, the scene, the tileset.
 *
 * Every number below was measured by rebuilding the floor offline with the
 * SCENE's own arguments (`floorSeedFrom(seed, 1)`, `floorHasHiddenStairs`,
 * `floorGenerationProps(3)`) — and `e2e-floor-seeds.spec.ts`, next to the
 * generator, rebuilds them again on every unit run. A balance or generator
 * change that spoils one of these floors then goes red in two seconds naming
 * the fixture, rather than five minutes into a browser run where it looks
 * exactly like the flake it replaced.
 *
 * Re-picking one means scanning run seeds for a floor with the property the
 * spec needs. It does NOT mean handing the spec more floors to hunt through:
 * that is the counterfeit fix the flaky-test rule names.
 */

/** Tiny Woods' dungeon level — what makes these floors the floors they are. */
export const E2E_FLOOR_DL = 3;

/**
 * `e2e/tests/secondary-terrain.spec.ts` — a floor a Water type can wade into.
 * Floor 1: 20 secondary tiles, every one reachable on foot from the player
 * spawn, the nearest ONE step away.
 *
 * Why a starter floor is ever wet, given `BALANCE.secondaryTerrainDensityByDL`
 * opens with `{maxDL: 5, density: 0, riverAttempts: [0]}` and Tiny Woods is
 * DL 3: the river/lake pass really is off down there, but it is not the only
 * pass that lays secondary terrain. `secondary_structures_budget` (2, and not
 * DL-gated) puts pools inside rooms — which is what the generator's own
 * `secondary-terrain.spec.ts` has been measuring all along as "dl=3 mean
 * shoreline > 0".
 *
 * It is a MINORITY of floors, which is why that spec's old "walk up to four
 * floors, one will be wet" lost 3 of 6 local runs and all three attempts on
 * shard 4 of frontend-deploy run 35548849792. Offline scan of 160 DL-3 floors
 * (40 run seeds × their first four): 56 carry water, and 5 of those 40 runs
 * met none across all four.
 */
export const SECONDARY_TERRAIN_RUN_SEED = 20260905;

/**
 * `e2e/tests/turn-pacing-probe.spec.ts` — a floor with somewhere to pace.
 * Floor 1: six clear ground tiles east AND west of the spawn, stairs 13 tiles
 * away.
 *
 * That probe walks the leader right-right-right-right, left-left-left-left and
 * measures the ROUNDS the walk produces. It asked for seed 20260802 and never
 * got it, because the pin was inert (see `DungeonRunService.pinNextRunSeed`) —
 * which turned out to be lucky: on 20260802's floor the stairs sit ONE tile
 * east of the spawn, so the first press ends the measurement window and the
 * probe reports "the floor gave too small a window to measure". A pin that
 * works needs a floor worth pinning.
 *
 * `e2e/tests/dungeon-run.spec.ts` pins it too: its three-turn smoke needs an
 * open tile beside the spawn, which the six clear tiles each way guarantee.
 */
export const TURN_PACING_RUN_SEED = 20260987;

/** Presses the pacing probe spends walking one way before turning back. */
export const TURN_PACING_LEG = 4;

/**
 * `e2e/tests/kecleon-shop.spec.ts` — a floor with room for a stall and a way
 * off it. Floor 1: every tile within two of the spawn is clear ground.
 *
 * That spec lays a carpet on the eight tiles around the leader
 * (`forceKecleonShop(1)`), walks onto a ware and then steps OFF the carpet,
 * which is the step the shopkeeper answers. It entered on a fresh
 * `Math.random()` floor, and about one floor in sixteen put the spawn against
 * a wall: on 2026-10-13 the nearest ware was on the carpet's west edge with
 * rock beyond it, a wild Pokémon walked onto the tile the leader had just
 * left, and the spec failed with "the carpet has no open tile beside it to
 * step off onto". With two clear tiles every way, each carpet tile has open
 * ground on its outer side as well as the spawn tile behind it.
 *
 * The same run seed as the pacing floor, under its own name and its own
 * guard: the two specs need different things from it, and re-picking one
 * must not silently re-pick the other.
 */
export const KECLEON_SHOP_RUN_SEED = 20260987;

/** Clear tiles the stall spec needs every way from the spawn: carpet, then a way off it. */
export const KECLEON_SHOP_CLEAR_RADIUS = 2;
