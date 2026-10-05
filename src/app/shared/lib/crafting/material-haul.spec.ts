import { clearMoney } from '../../../core/scenes/dungeon/expedition-settlement';
import { BALANCE } from '../../config/balance.config';
import {
    DUNGEON_REGISTRY,
    MAX_DUNGEON_FLOORS,
    dungeonLevel,
    type ThemeTag,
} from '../../config/dungeon-registry';
import { getItemDef } from '../../config/item-registry';
import { gameplayRng, seedGameplayRng } from '../dungeon/rng';
import {
    HAUL_SEED_SALT,
    haulFor,
    haulGrantId,
    haulPool,
    haulRolls,
} from './material-haul';

const HAUL = BALANCE.crafting.haul;
const TAGS = Object.keys(HAUL.table) as ThemeTag[];

function totalQty(haul: { qty: number }[]): number {
    return haul.reduce((sum, entry) => sum + entry.qty, 0);
}

describe('material haul (doc 53 §2.1)', () => {
    it('is a pure function of (themeTags, floorsCleared, runSeed)', () => {
        for (let seed = 0; seed < 50; seed++) {
            expect(haulFor(['cave', 'rock'], 12, seed)).toEqual(haulFor(['cave', 'rock'], 12, seed));
        }
        // …and the seed matters: fifty runs of one dungeon do not all pay the same.
        const distinct = new Set(
            Array.from({ length: 50 }, (_, seed) => JSON.stringify(haulFor(['cave'], 12, seed))),
        );
        expect(distinct.size).toBeGreaterThan(1);
    });

    it('never touches gameplayRng — the floor and combat stream', () => {
        seedGameplayRng(0x5eed);
        const expected = [gameplayRng(), gameplayRng(), gameplayRng()];
        seedGameplayRng(0x5eed);
        for (let seed = 0; seed < 20; seed++) haulFor(['forest', 'mountain'], 20, seed);
        expect([gameplayRng(), gameplayRng(), gameplayRng()]).toEqual(expected);
    });

    it('keys its stream away from every floor seed of the run', () => {
        // `floorSeedFrom(runSeed, floor)` is `mixSeed(runSeed, floor)`; the
        // haul's `n` must never be a floor number.
        expect(HAUL_SEED_SALT).toBeGreaterThan(MAX_DUNGEON_FLOORS);
    });

    it('spends a fixed two draws a roll, so more floors only ADD rolls', () => {
        // The stream is a prefix: the first rolls of a long clear are the
        // whole haul of a short one, so each material can only grow.
        for (let seed = 0; seed < 50; seed++) {
            const short = haulFor(['cave'], 5, seed);
            const long = haulFor(['cave'], 25, seed);
            for (const entry of short) {
                const after = long.find(e => e.itemId === entry.itemId);
                expect(after?.qty ?? 0, `${seed}:${entry.itemId}`).toBeGreaterThanOrEqual(entry.qty);
            }
            expect(totalQty(long)).toBeGreaterThan(totalQty(short));
        }
    });

    it('pays rolls × qty within the configured bounds, from the dungeon pool only', () => {
        for (const def of DUNGEON_REGISTRY) {
            const rolls = haulRolls(def.floors);
            const pool = new Set(haulPool(def.themeTags).map(entry => entry.itemId));
            for (let seed = 0; seed < 10; seed++) {
                const haul = haulFor(def.themeTags, def.floors, seed);
                const qty = totalQty(haul);
                expect(qty, def.id).toBeGreaterThanOrEqual(rolls * HAUL.qtyMin);
                expect(qty, def.id).toBeLessThanOrEqual(rolls * HAUL.qtyMax);
                expect(haul.length, def.id).toBeLessThanOrEqual(rolls);
                for (const entry of haul) expect(pool.has(entry.itemId), entry.itemId).toBe(true);
                // Merged: one row per material.
                expect(new Set(haul.map(entry => entry.itemId)).size).toBe(haul.length);
            }
        }
    });

    it('adds a roll every few floors, capped', () => {
        expect(haulRolls(0)).toBe(HAUL.rollsBase);
        expect(haulRolls(HAUL.floorsPerExtraRoll - 1)).toBe(HAUL.rollsBase);
        expect(haulRolls(HAUL.floorsPerExtraRoll)).toBe(HAUL.rollsBase + 1);
        expect(haulRolls(MAX_DUNGEON_FLOORS)).toBe(HAUL.rollsMax);
        expect(haulRolls(-3)).toBe(HAUL.rollsBase);
    });

    it('unions tags with the higher weight winning, whatever order they are listed in', () => {
        const pool = haulPool(['ice', 'cave']);
        expect(pool).toEqual(haulPool(['cave', 'ice']));
        expect(pool.find(entry => entry.itemId === 'crystal_shard')?.weight).toBe(HAUL.weight.rare);
        expect(pool.find(entry => entry.itemId === 'twigs')?.weight).toBe(HAUL.weight.common);
        // `twigs` is uncommon in jungle but common in forest: common wins.
        expect(haulPool(['jungle', 'forest']).find(e => e.itemId === 'twigs')?.weight).toBe(
            HAUL.weight.common,
        );
        expect(haulFor([], 10, 1)).toEqual([]);
    });

    it('themes every ThemeTag, with registry materials only', () => {
        for (const tag of TAGS) {
            expect(haulPool([tag]).length, tag).toBeGreaterThan(0);
            for (const { itemId } of haulPool([tag])) {
                expect(getItemDef(itemId)?.category, `${tag}:${itemId}`).toBe('material');
            }
        }
        // Every registry dungeon hauls something.
        for (const def of DUNGEON_REGISTRY) {
            expect(haulPool(def.themeTags).length, def.id).toBeGreaterThan(0);
        }
    });

    it('is worth crafting, never more than the clear itself pays (doc 53 §7)', () => {
        const meanQty = (HAUL.qtyMin + HAUL.qtyMax) / 2;
        for (const def of DUNGEON_REGISTRY) {
            const pool = haulPool(def.themeTags);
            const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
            const meanSell =
                pool.reduce((sum, entry) => sum + entry.weight * getItemDef(entry.itemId)!.sellPrice, 0) /
                total;
            const expected = haulRolls(def.floors) * meanQty * meanSell;
            expect(expected, def.id).toBeLessThan(clearMoney(dungeonLevel(def.index)));
        }
    });

    it('mints one grant id per material per run', () => {
        expect(haulGrantId('tiny-woods', 1234, 'wood')).toBe('haul:tiny-woods:1234:wood');
    });
});
