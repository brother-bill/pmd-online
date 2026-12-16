import { afterEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { DungeonStateManager, FLOOR_ITEM_REROLL_SALT } from './dungeon-state';
import type { FloorItemPool } from './dungeon-state';
import { BALANCE } from '../../../shared/config/balance.config';
import { POKE_MONEY_ITEM_ID, getItemDef } from '../../../shared/config/item-registry';
import type { Tile } from '../../../shared/lib/floor-generator';
import {
    NEUTRAL_LOOT_KEY,
    TREASURE_SUBPOOL,
    floorLootKey,
    floorLootPool,
    lookalikeShare,
    lookalikesFor,
} from '../../../shared/lib/items/floor-loot-pool';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import type { FloorLootKey } from '../../../shared/lib/items/floor-loot-pool';
import { mixSeed, resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';

/**
 * What one floor item tile spends off the gameplay stream
 * (`DungeonStateManager.rollFloorItem`, generator v16,
 * docs/audit/loot-pool-sources.md §8): a Poké pile spends ONE draw before
 * its amount; an item spends THREE (pile?, treasure?, which entry) before
 * its count. The order is part of the floor promise (`floor-purity.spec.ts`),
 * so a fourth draw, or a treasure check after the pool pick, fails here by
 * name rather than only as a moved hash. On a floor a `LOOKALIKE_LOOT` row
 * covers (generator v19) an item spends FOUR: the lookalike check sits
 * between the treasure check and the pick, and only there.
 */

/** One open floor tile flagged `f_item`, in a 1 × 1 grid. */
function oneItemTile(): Tile[][] {
    return [[{ terrain_flags: { terrain_type: 1 }, spawn_or_visibility_flags: { f_item: true } } as unknown as Tile]];
}

/** A gameplay stream that plays `values` in order and counts the draws. */
function scripted(values: readonly number[]): { draws: () => number } {
    let i = 0;
    setGameplayRng(() => {
        if (i >= values.length) throw new Error(`draw ${i + 1}: the script has only ${values.length}`);
        return values[i++];
    });
    return { draws: () => i };
}

/** The one item `processGenerationResult` rolls onto a one-tile floor under `key`. */
function rollOne(key: FloorLootKey): { itemKey: string; count: number } {
    const state = new DungeonStateManager();
    state.setMoneyLevel(10);
    state.processGenerationResult(oneItemTile(), key);
    const [item] = state.getItemLocations();
    return { itemKey: item.itemKey, count: item.count };
}

/** The draw that lands on `index` of a pool of `length`. */
const at = (index: number, length: number) => (index + 0.5) / length;

const NOT_A_PILE = 0.99;
const NOT_TREASURE = 0.99;
const TREASURE = 0;

describe('a floor item tile, draw by draw (generator v16)', () => {
    afterEach(() => resetGameplayRng());

    it('spends one draw on a Poké pile before its amount', () => {
        const stream = scripted([BALANCE.moneyPileChance / 2, 0.5]);
        expect(rollOne(NEUTRAL_LOOT_KEY).itemKey).toBe(POKE_MONEY_ITEM_ID);
        // The pile check, then the amount: nothing in between.
        expect(stream.draws()).toBe(2);
    });

    it('spends three draws on a treasure row, and the third picks from TREASURE_SUBPOOL', () => {
        const last = TREASURE_SUBPOOL.length - 1;
        const stream = scripted([NOT_A_PILE, TREASURE, at(last, TREASURE_SUBPOOL.length)]);
        const item = rollOne(NEUTRAL_LOOT_KEY);
        expect(item.itemKey).toBe(TREASURE_SUBPOOL[last]);
        // A Key or a box is never a handful, so no count draw follows.
        expect(item.count).toBe(1);
        expect(stream.draws()).toBe(3);
    });

    it('spends three draws on a pool item before its count roll', () => {
        const pool = floorLootPool(NEUTRAL_LOOT_KEY);
        const throwable = pool.findIndex(id => getItemDef(id)?.category === 'throwable');
        expect(throwable).toBeGreaterThanOrEqual(0);
        const stream = scripted([NOT_A_PILE, NOT_TREASURE, at(throwable, pool.length), 0.99]);
        const item = rollOne(NEUTRAL_LOOT_KEY);
        expect(item.itemKey).toBe(pool[throwable]);
        // The fourth draw is the handful: 3 + floor(0.99 × 3).
        expect(item.count).toBe(5);
        expect(stream.draws()).toBe(4);

        const plain = pool.findIndex(id => getItemDef(id)?.category !== 'throwable');
        const again = scripted([NOT_A_PILE, NOT_TREASURE, at(plain, pool.length)]);
        expect(rollOne(NEUTRAL_LOOT_KEY)).toEqual({ itemKey: pool[plain], count: 1 });
        expect(again.draws()).toBe(3);
    });

    it('treats treasureShare as the second draw’s threshold', () => {
        const share = BALANCE.floorLoot.treasureShare;
        scripted([NOT_A_PILE, share * 0.999, 0]);
        expect(TREASURE_SUBPOOL).toContain(rollOne(NEUTRAL_LOOT_KEY).itemKey);
        scripted([NOT_A_PILE, share, 0]);
        expect(rollOne(NEUTRAL_LOOT_KEY).itemKey).toBe(floorLootPool(NEUTRAL_LOOT_KEY)[0]);
    });

    it("draws the third from the key's pool, so the same draws differ by theme", () => {
        const orchard: FloorLootKey = { theme: 'orchard', band: 'late', dungeonId: null, floor: 1 };
        const highland: FloorLootKey = { theme: 'highland', band: 'late', dungeonId: null, floor: 1 };
        const differs = [0.1, 0.3, 0.5, 0.7, 0.9].some(third => {
            scripted([NOT_A_PILE, NOT_TREASURE, third, 0]);
            const a = rollOne(orchard).itemKey;
            scripted([NOT_A_PILE, NOT_TREASURE, third, 0]);
            const b = rollOne(highland).itemKey;
            expect(a).toBe(floorLootPool(orchard)[Math.floor(third * floorLootPool(orchard).length)]);
            expect(b).toBe(floorLootPool(highland)[Math.floor(third * floorLootPool(highland).length)]);
            return a !== b;
        });
        expect(differs).toBe(true);
    });
});

/** Surrounded Sea B1F's key: an EoS namesake floor with lookalikes on it. */
function namesakeKey(): FloorLootKey {
    const def = getDungeonById('surrounded-sea')!;
    return floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: 12, floor: 1 });
}

describe('a floor item tile on a lookalike floor (generator v19, #6643)', () => {
    afterEach(() => resetGameplayRng());

    it('has lookalikes on Surrounded Sea B1F and none on the neutral key', () => {
        expect(lookalikesFor(namesakeKey()).length).toBeGreaterThan(0);
        expect(lookalikeShare(NEUTRAL_LOOT_KEY)).toBe(0);
    });

    it('spends four draws on a lookalike: pile?, treasure?, lookalike?, which one', () => {
        const key = namesakeKey();
        const share = lookalikeShare(key);
        const first = lookalikesFor(key)[0];
        expect(getItemDef(first.itemId)?.category).not.toBe('throwable');
        const stream = scripted([NOT_A_PILE, NOT_TREASURE, share * 0.5, 0]);
        expect(rollOne(key)).toEqual({ itemKey: first.itemId, count: 1 });
        expect(stream.draws()).toBe(4);
    });

    it('spends four draws on a pool item there, the lookalike check missed', () => {
        const key = namesakeKey();
        const share = lookalikeShare(key);
        const pool = floorLootPool(key);
        const plain = pool.findIndex(id => getItemDef(id)?.category !== 'throwable');
        const stream = scripted([NOT_A_PILE, NOT_TREASURE, share, at(plain, pool.length)]);
        expect(rollOne(key)).toEqual({ itemKey: pool[plain], count: 1 });
        expect(stream.draws()).toBe(4);
    });

    it('spends no lookalike draw on a pile or a treasure, even there', () => {
        const key = namesakeKey();
        const pile = scripted([BALANCE.moneyPileChance / 2, 0.5]);
        expect(rollOne(key).itemKey).toBe(POKE_MONEY_ITEM_ID);
        expect(pile.draws()).toBe(2);
        const treasure = scripted([NOT_A_PILE, TREASURE, 0]);
        expect(TREASURE_SUBPOOL).toContain(rollOne(key).itemKey);
        expect(treasure.draws()).toBe(3);
    });

    it('lays them at about their EoS odds over many tiles, and a reroll keeps each lookalike tile one', () => {
        const key = namesakeKey();
        const WIDTH = 40000;
        const state = builtRow(WIDTH, key);
        const pools = poolsOf(state, WIDTH);
        const items = itemsOf(state);
        const expected = lookalikesFor(key).reduce((sum, row) => sum + row.tileOdds, 0);
        const lookalikeTiles = pools.filter(pool => pool === 'lookalike').length;
        // Binomial at ~3%: 3 standard deviations is about 0.26 percentage points.
        expect(Math.abs(lookalikeTiles / WIDTH - expected)).toBeLessThan(0.003);
        const ids = new Set(lookalikesFor(key).map(row => row.itemId));
        pools.forEach((pool, x) => {
            if (pool === 'lookalike') expect(ids.has(items[x]), items[x]).toBe(true);
            else expect(ids.has(items[x]), items[x]).toBe(false);
        });
        state.rerollFloorItems(0xabcdef, key);
        const rerolled = itemsOf(state);
        pools.forEach((pool, x) => {
            if (pool === 'lookalike') expect(ids.has(rerolled[x]), rerolled[x]).toBe(true);
        });
    });
});

/** A row of `width` open floor tiles, every one flagged `f_item`. */
function itemRow(width: number): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles.push([
            { terrain_flags: { terrain_type: 1 }, spawn_or_visibility_flags: { f_item: true } } as unknown as Tile,
        ]);
    }
    return tiles;
}

/** A floor of `width` item tiles built off one fixed gameplay stream. */
function builtRow(width: number, key: FloorLootKey = NEUTRAL_LOOT_KEY): DungeonStateManager {
    setGameplayRng(mulberry32(0x0b5e55));
    const state = new DungeonStateManager();
    state.setMoneyLevel(30);
    state.processGenerationResult(itemRow(width), key);
    return state;
}

function poolsOf(state: DungeonStateManager, width: number): (FloorItemPool | undefined)[] {
    return Array.from({ length: width }, (_, x) => state.itemPoolAt(x, 0));
}

function itemsOf(state: DungeonStateManager): string[] {
    return state
        .getItemLocations()
        .sort((a, b) => a.x - b.x || a.y - b.y)
        .map(item => item.itemKey);
}

describe('rerollFloorItems keeps each tile’s pool and rolls the item in it (owner 2026-12-12)', () => {
    afterEach(() => resetGameplayRng());

    const WIDTH = 400;

    it('records the pool each tile drew from at floor build', () => {
        const state = builtRow(WIDTH);
        const pools = poolsOf(state, WIDTH);
        const items = itemsOf(state);
        pools.forEach((pool, x) => {
            if (pool === 'money') expect(items[x]).toBe(POKE_MONEY_ITEM_ID);
            else if (pool === 'treasure') expect(TREASURE_SUBPOOL).toContain(items[x]);
            else expect(floorLootPool(NEUTRAL_LOOT_KEY)).toContain(items[x]);
        });
        // Wide enough that the row holds every kind of pool.
        expect(new Set(pools)).toEqual(new Set<FloorItemPool>(['money', 'treasure', 'floor']));
    });

    it('rolls the item inside the seed’s pool off the salted stream, in scan order', () => {
        const key: FloorLootKey = { theme: 'cavern', band: 'deep', dungeonId: null, floor: 7 };
        const state = builtRow(WIDTH);
        const pools = poolsOf(state, WIDTH);
        const contentsSeed = 0x1234567;
        expect(state.rerollFloorItems(contentsSeed, key)).toBe(WIDTH);
        expect(state.lootKey()).toBe(key);
        // The pools did not move.
        expect(poolsOf(state, WIDTH)).toEqual(pools);

        // Replayed off the same salted stream: no pile or treasure check,
        // only (a pile) the amount, or (an item) the pick and a count draw
        // for a throwable.
        const rng = mulberry32(mixSeed(contentsSeed, FLOOR_ITEM_REROLL_SALT));
        const expected = pools.map(pool => {
            if (pool === 'money') {
                rng();
                return POKE_MONEY_ITEM_ID;
            }
            const from = pool === 'treasure' ? TREASURE_SUBPOOL : floorLootPool(key);
            const itemKey = from[Math.floor(rng() * from.length)];
            if (getItemDef(itemKey)?.category === 'throwable') rng();
            return itemKey;
        });
        expect(itemsOf(state)).toEqual(expected);
    });

    it('gives two salts the same pools and different items', () => {
        const a = builtRow(WIDTH);
        a.rerollFloorItems(0x1111, NEUTRAL_LOOT_KEY);
        const b = builtRow(WIDTH);
        b.rerollFloorItems(0x2222, NEUTRAL_LOOT_KEY);
        expect(poolsOf(a, WIDTH)).toEqual(poolsOf(b, WIDTH));
        const itemsA = itemsOf(a);
        const itemsB = itemsOf(b);
        expect(itemsA).not.toEqual(itemsB);
        // Every pile stayed a pile and every treasure a treasure.
        poolsOf(a, WIDTH).forEach((pool, x) => {
            if (pool === 'money') expect([itemsA[x], itemsB[x]]).toEqual([POKE_MONEY_ITEM_ID, POKE_MONEY_ITEM_ID]);
            if (pool === 'treasure') {
                expect(TREASURE_SUBPOOL).toContain(itemsA[x]);
                expect(TREASURE_SUBPOOL).toContain(itemsB[x]);
            }
        });
    });
});
