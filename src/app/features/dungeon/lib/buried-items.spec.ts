import { afterEach, describe, expect, it } from 'vitest';
import { DungeonStateManager } from './dungeon-state';
import { moneyPileCenter } from './money-curve';
import { DungeonGenerator } from './dungeon-generator/dungeon-generator';
import type { Tile } from '../../../shared/lib/floor-generator';
import {
    floorSeedFrom,
    gameplayRng,
    gameplaySeedForFloor,
    resetGameplayRng,
    seedGameplayRng,
} from '../../../shared/lib/util/rng';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    buriedItemDensityFor,
    dungeonLevel,
    getDungeonById,
} from '../../../shared/config/dungeon-registry';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import {
    BURIED_LOOT_TABLE,
    BURIED_LOOT_TOTAL_WEIGHT,
} from '../../../shared/config/buried-loot.config';
import { POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { canBreakWall } from './wall-break/wall-break';

/**
 * Items buried in a floor's walls (`DungeonStateManager.buryItems`): how
 * many a floor holds, what they are, that they stay out of every floor-item
 * reader, and that rolling them moves nothing else on the floor.
 */

const WALL = 0;

function dungeon(id: string): DungeonDef {
    const def = getDungeonById(id);
    if (!def) throw new Error(`no dungeon ${id}`);
    return def;
}

/** The scene's regular seeded floor build, minus Phaser: tiles, then state. */
function buildFloor(def: DungeonDef, floorSeed: number) {
    const dl = dungeonLevel(def.index);
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        dungeonLevel: dl,
        dungeon: def,
    });
    const tiles = result.generationSteps[result.generationSteps.length - 1].dungeon_data.list_tiles;
    const roll = (bury: boolean) => {
        seedGameplayRng(gameplaySeedForFloor(floorSeed));
        const state = new DungeonStateManager();
        state.setTrapSalt(floorSeed);
        state.setMoneyLevel(dl);
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        const buried = bury ? state.buryItems(tiles, floorSeed) : 0;
        // What the floor's stream has left for the enemy roster.
        const next = Array.from({ length: 8 }, () => gameplayRng());
        return { state, buried, next };
    };
    return { tiles, roll };
}

const SEEDS = Array.from({ length: 24 }, (_, i) => floorSeedFrom(0xb0b1ed, i + 1));

describe('buried items', () => {
    afterEach(() => resetGameplayRng());

    it('a Buried Relic floor buries clearly more than a Tiny Woods floor', () => {
        const relic = dungeon('buried-relic');
        const woods = dungeon('tiny-woods');
        // The registry override is what is under test, so pin it first.
        expect(relic.buriedItemDensity).toBeGreaterThan(BALANCE.buriedItemDensity);
        expect(woods.buriedItemDensity).toBeUndefined();
        expect(buriedItemDensityFor(woods)).toBe(BALANCE.buriedItemDensity);

        const mean = (def: DungeonDef) => {
            let total = 0;
            for (const seed of SEEDS) {
                const { roll } = buildFloor(def, seed);
                const { buried } = roll(true);
                // PIGO's RandRange(n - 2, n + 2) is half-open.
                expect(buried).toBeLessThanOrEqual(buriedItemDensityFor(def) + 2);
                total += buried;
            }
            return total / SEEDS.length;
        };
        const woodsMean = mean(woods);
        const relicMean = mean(relic);
        // An ordinary floor: about one to five.
        expect(woodsMean).toBeGreaterThanOrEqual(1);
        expect(woodsMean).toBeLessThanOrEqual(5);
        expect(relicMean).toBeGreaterThan(woodsMean * 2);
        expect(relicMean - woodsMean).toBeGreaterThan(5);
    });

    it('buries one item per flagged wall that can be opened, and never turns a wall into a floor item', () => {
        for (const def of [dungeon('tiny-woods'), dungeon('buried-relic'), dungeon('sky-tower')]) {
            for (const seed of SEEDS.slice(0, 8)) {
                const { tiles, roll } = buildFloor(def, seed);
                const { state, buried } = roll(true);
                const flaggedWalls: string[] = [];
                for (let x = 0; x < tiles.length; x++) {
                    for (let y = 0; y < tiles[x].length; y++) {
                        const tile = tiles[x][y];
                        if (tile.terrain_flags.terrain_type !== WALL) continue;
                        expect(state.getTileStateAt(x, y)?.hasItem).toBeUndefined();
                        if (tile.spawn_or_visibility_flags.f_item && canBreakWall(tiles, { x, y })) {
                            flaggedWalls.push(`${x},${y}`);
                        }
                    }
                }
                const locations = state.getBuriedItemLocations();
                expect(locations.map(l => `${l.x},${l.y}`)).toEqual(flaggedWalls);
                expect(buried).toBe(flaggedWalls.length);
                for (const item of state.getItemLocations()) {
                    expect(tiles[item.x][item.y].terrain_flags.terrain_type).not.toBe(WALL);
                }
                for (const loc of locations) {
                    expect(state.hasBuriedItemAt(loc.x, loc.y)).toBe(true);
                    expect(loc.count).toBeGreaterThanOrEqual(1);
                }
            }
        }
    });

    it('leaves the floor items, money piles and gameplay stream byte-identical', () => {
        for (const def of [dungeon('tiny-woods'), dungeon('buried-relic')]) {
            for (const seed of SEEDS.slice(0, 8)) {
                const { roll } = buildFloor(def, seed);
                const without = roll(false);
                const withBuried = roll(true);
                expect(withBuried.buried).toBeGreaterThan(0);
                expect(JSON.stringify(withBuried.state.getItemLocations())).toBe(
                    JSON.stringify(without.state.getItemLocations()),
                );
                expect(withBuried.next).toEqual(without.next);
            }
        }
    });

    it('every peer derives the same buried items from the floor seed alone', () => {
        const def = dungeon('buried-relic');
        const seed = SEEDS[3];
        const { tiles, roll } = buildFloor(def, seed);
        const first = roll(true).state.getBuriedItemLocations();

        // A second client with a burnt gameplay stream.
        seedGameplayRng(12345);
        for (let i = 0; i < 50; i++) gameplayRng();
        const peer = new DungeonStateManager();
        peer.setMoneyLevel(dungeonLevel(def.index));
        peer.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        peer.buryItems(tiles, seed);
        expect(peer.getBuriedItemLocations()).toEqual(first);

        // Another floor seed is another set of buried items.
        const other = new DungeonStateManager();
        other.setMoneyLevel(dungeonLevel(def.index));
        other.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        other.buryItems(tiles, seed + 1);
        expect(other.getBuriedItemLocations()).not.toEqual(first);
    });

    it("rolls follow the buried table's shares", () => {
        // A block of flagged walls, buried under several floor seeds.
        const size = 60;
        const tiles: Tile[][] = Array.from({ length: size }, () =>
            Array.from(
                { length: size },
                () =>
                    ({
                        terrain_flags: { terrain_type: WALL },
                        spawn_or_visibility_flags: { f_item: true },
                    }) as unknown as Tile,
            ),
        );
        const counts = new Map<string, number>();
        let total = 0;
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const state = new DungeonStateManager();
            state.setMoneyLevel(10);
            state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
            state.buryItems(tiles, seed);
            for (const item of state.getBuriedItemLocations()) {
                counts.set(item.itemKey, (counts.get(item.itemKey) ?? 0) + 1);
                total++;
                if (item.itemKey === POKE_MONEY_ITEM_ID) {
                    // The money-pile curve at DL 10, on the buried stream.
                    const base = moneyPileCenter(10);
                    expect(item.count).toBeGreaterThanOrEqual(
                        Math.max(BALANCE.moneyPileMin, Math.floor(base * (1 - BALANCE.moneyPileVariance))),
                    );
                    expect(item.count).toBeLessThanOrEqual(
                        Math.ceil(base * (1 + BALANCE.moneyPileVariance)),
                    );
                } else {
                    expect(item.count).toBe(1);
                }
            }
        }
        // The border ring is rock nothing opens, so it holds none.
        expect(total).toBe(6 * (size - 2) * (size - 2));
        const tableIds = new Set(BURIED_LOOT_TABLE.map(row => row.itemId));
        for (const key of counts.keys()) expect(tableIds.has(key)).toBe(true);
        for (const row of BURIED_LOOT_TABLE) {
            const p = row.weight / BURIED_LOOT_TOTAL_WEIGHT;
            const observed = (counts.get(row.itemId) ?? 0) / total;
            // Five standard errors: a real skew fails, sampling noise does not.
            const tolerance = 5 * Math.sqrt((p * (1 - p)) / total);
            expect(Math.abs(observed - p)).toBeLessThanOrEqual(tolerance);
        }
    });
});

describe('buried items lie only in walls something can open (generator 20)', () => {
    afterEach(() => resetGameplayRng());

    // Player report 2026-12-10: X-Ray Specs showed loot in the floor's
    // border, which no dig, Rock Smash or wall-walker can open.
    const DUNGEONS = ['tiny-woods', 'buried-relic', 'sky-tower', 'surrounded-sea'].map(dungeon);
    const MANY = Array.from({ length: 40 }, (_, i) => floorSeedFrom(0x5eb0de, i + 1));

    /**
     * Generator 19's placement, read through today's `buryItems`: the same
     * flagged walls one ring further in, with nothing marked impassable or
     * unbreakable, so every one of them is a wall that can be opened. Walls
     * nobody flagged spend no draws, so the stream meets the flagged walls
     * in the same order and every roll is the one 19 made.
     */
    function buriedByV19(tiles: Tile[][], seed: number, dl: number) {
        const width = tiles.length + 2;
        const height = tiles[0].length + 2;
        const padded: Tile[][] = Array.from({ length: width }, (_, x) =>
            Array.from({ length: height }, (_, y) => {
                const inner = tiles[x - 1]?.[y - 1];
                return {
                    terrain_flags: { terrain_type: inner?.terrain_flags.terrain_type ?? WALL },
                    spawn_or_visibility_flags: { f_item: inner?.spawn_or_visibility_flags.f_item ?? false },
                } as unknown as Tile;
            }),
        );
        const state = new DungeonStateManager();
        state.setMoneyLevel(dl);
        state.buryItems(padded, seed);
        return state.getBuriedItemLocations().map(l => ({ ...l, x: l.x - 1, y: l.y - 1 }));
    }

    it('never buries an item on the border or in rock nothing can break, over many seeds', () => {
        let flaggedShut = 0;
        for (const def of DUNGEONS) {
            for (const seed of MANY) {
                const { tiles, roll } = buildFloor(def, seed);
                const { state } = roll(true);
                for (const loc of state.getBuriedItemLocations()) {
                    expect(loc.x).toBeGreaterThan(0);
                    expect(loc.y).toBeGreaterThan(0);
                    expect(loc.x).toBeLessThan(tiles.length - 1);
                    expect(loc.y).toBeLessThan(tiles[0].length - 1);
                    expect(canBreakWall(tiles, loc), `${def.id} ${seed} ${loc.x},${loc.y}`).toBe(true);
                }
                for (let x = 0; x < tiles.length; x++) {
                    for (let y = 0; y < tiles[x].length; y++) {
                        const tile = tiles[x][y];
                        if (tile.terrain_flags.terrain_type !== WALL || !tile.spawn_or_visibility_flags.f_item) continue;
                        if (!canBreakWall(tiles, { x, y })) flaggedShut++;
                    }
                }
            }
        }
        // The case is real: the generator does flag such rock, so the sweep
        // above is not passing over floors that never had one.
        expect(flaggedShut).toBeGreaterThan(0);
    });

    it("keeps every item generator 19 buried in a wall that can be opened, and drops only the rest", () => {
        let dropped = 0;
        for (const def of DUNGEONS) {
            const dl = dungeonLevel(def.index);
            for (const seed of MANY.slice(0, 20)) {
                const { tiles, roll } = buildFloor(def, seed);
                const now = roll(true).state.getBuriedItemLocations();
                const v19 = buriedByV19(tiles, seed, dl);
                const kept = v19.filter(loc => canBreakWall(tiles, loc));
                dropped += v19.length - kept.length;
                expect(now).toEqual(kept);
            }
        }
        expect(dropped).toBeGreaterThan(0);
    });
});

describe('buried item API', () => {
    /** A 3×3 block of rock whose middle wall, inside the border, is flagged. */
    function oneWall(): { state: DungeonStateManager; x: number; y: number } {
        const tiles = Array.from({ length: 3 }, (_, x) =>
            Array.from(
                { length: 3 },
                (_, y) =>
                    ({
                        terrain_flags: { terrain_type: WALL },
                        spawn_or_visibility_flags: { f_item: x === 1 && y === 1 },
                    }) as unknown as Tile,
            ),
        );
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        expect(state.buryItems(tiles, 42)).toBe(1);
        return { state, x: 1, y: 1 };
    }

    it('digs a buried item out into an ordinary floor item', () => {
        const { state, x, y } = oneWall();
        const buried = state.getBuriedItemAt(x, y);
        expect(buried).toBeDefined();
        expect(state.getItemLocations()).toEqual([]);

        expect(state.digOutBuriedItem(x, y)).toEqual(buried);
        expect(state.hasBuriedItemAt(x, y)).toBe(false);
        expect(state.getBuriedItemLocations()).toEqual([]);
        expect(state.getItemLocations()).toEqual([{ x, y, ...buried! }]);
        expect(state.digOutBuriedItem(x, y)).toBeNull();
        expect(state.getChanges().map(c => c.location)).toContain(`${x},${y}`);
    });

    it('takes a buried item without breaking the wall, and restores it', () => {
        const { state, x, y } = oneWall();
        const buried = state.getBuriedItemAt(x, y)!;
        expect(state.takeBuriedItem(x, y)).toEqual(buried);
        expect(state.hasBuriedItemAt(x, y)).toBe(false);
        expect(state.getItemLocations()).toEqual([]);
        expect(state.takeBuriedItem(x, y)).toBeNull();

        state.restoreBuriedItem(x, y, buried);
        expect(state.getBuriedItemAt(x, y)).toEqual(buried);
    });

    it('a party claim retires the floor item first, then the buried one', () => {
        const { state, x, y } = oneWall();
        // A teammate's Ghost took it out of the rock: the claim retires it here.
        expect(state.retireClaimedItem(x, y)).toBe(true);
        expect(state.hasBuriedItemAt(x, y)).toBe(false);
        expect(state.retireClaimedItem(x, y)).toBe(false);

        // A floor item on the tile is what a claim there is about.
        const other = oneWall();
        other.state.setItemAt(other.x, other.y, 'apple', 1);
        expect(other.state.retireClaimedItem(other.x, other.y)).toBe(true);
        expect(other.state.hasBuriedItemAt(other.x, other.y)).toBe(true);
    });

    it('a rollback of a dig puts the dug-out item back into the wall', () => {
        const { state, x, y } = oneWall();
        const dug = state.digOutBuriedItem(x, y)!;
        state.restoreBuriedItem(x, y, dug);
        expect(state.getItemLocations()).toEqual([]);
        expect(state.getBuriedItemAt(x, y)).toEqual(dug);
    });

    it('hands out copies, so a caller cannot edit the buried state', () => {
        const { state, x, y } = oneWall();
        const copy = state.getBuriedItemAt(x, y)!;
        copy.count = 999;
        expect(state.getBuriedItemAt(x, y)!.count).not.toBe(999);
    });

    it('clearFloorItems leaves buried items alone', () => {
        const { state, x, y } = oneWall();
        state.clearFloorItems();
        expect(state.hasBuriedItemAt(x, y)).toBe(true);
    });
});
