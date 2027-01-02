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
 * Floor 1: five clear ground tiles east AND west of the spawn, stairs 16 tiles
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
 * open tile beside the spawn, which the clear tiles each way guarantee.
 *
 * Re-picked 2026-12-04 (was 20260987) when the first dungeons stopped laying
 * traps and Monster Houses (`BALANCE.floorHazardsByDL`): the generator draws
 * fewer numbers there, so every DL-3 floor moved. The first run seed from the
 * old one whose floor 1 has four or more clear tiles each way and the stairs
 * more than eight away.
 */
export const TURN_PACING_RUN_SEED = 20261057;

/** Presses the pacing probe spends walking one way before turning back. */
export const TURN_PACING_LEG = 4;

/**
 * `e2e/tests/party-floors.spec.ts` and `late-run-number-party.spec.ts`: a
 * party's first floors with no Kecleon shop on any of them.
 *
 * Both specs said their floors had none, and both had one: 20261229 laid a
 * shop on floor 1 and 20261230 on floor 2. Neither spec uses it, and it is the
 * dearest thing a floor can wait for. The keeper's sprite is asked for after
 * the whole spawn table's (`prewarmSpawnPool`, 16 species of ~40 files), on
 * the same loader, and the floor is not shown until he has arrived. So two
 * pages loaded up to ~1,500 files each before the test could start, and on a
 * busy computer that ran out the 90 s (2027-01-01). Without a shop the warm-up
 * loads behind the shown floor, as it is meant to: ~800 files a page, and
 * about 9 s from setting out to the floor instead of 17 (two CPUs).
 */
export const PARTY_FLOORS_DUNGEON = 'northwind-field';
export const PARTY_FLOORS_RUN_SEED = 20261225;
/** The floors those specs reach: 1 to this one. */
export const PARTY_FLOORS_REACHED = 3;
