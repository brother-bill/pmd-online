import { describe, expect, it } from 'vitest';
import { BALANCE } from '../balance.config';
import { ITEM_REGISTRY, getItemDef } from '../item-registry';
import { hash32 } from '../../lib/util/rng';
import { EVOLUTION_STALL_DUNGEONS, evolutionStallBand, floorStallStock } from './evolution-stall.config';
import { dungeonBuyPrice, dungeonShopStock } from './kecleon-shop.config';
import { TM_TIERS, allTms, isTmStall, tmStallPool, tmStallStock, tmTier } from './tm-stall.config';

/**
 * TM stalls (2026-12-10, epic #84): the "dungeons by level" source of TMs.
 * What a player is promised: no disc before its tier's dungeon level, a
 * shelf every peer reads alike, and the evolution stalls untouched.
 */
describe('TM stalls (tm-stall.config.ts)', () => {
    const { minDungeonLevel, stallShare, stallStockSize, stallBasePrice } = BALANCE.tmSupply;
    const seeds = Array.from({ length: 4000 }, (_, i) => hash32(0x7a11 + i));

    it('reads a TM tier off its counter price', () => {
        expect(tmTier(getItemDef('tm_dig')!)).toBe(1);
        expect(tmTier(getItemDef('tm_rest')!)).toBe(1);
        expect(tmTier(getItemDef('tm_heat_wave')!)).toBe(2);
        expect(tmTier(getItemDef('tm_return')!)).toBe(2);
        expect(tmTier(getItemDef('tm_earthquake')!)).toBe(3);
        expect(tmTier(getItemDef('tm_hyper_beam')!)).toBe(3);
        for (const tier of TM_TIERS) {
            expect(allTms().some(item => tmTier(item) === tier), `tier ${tier}`).toBe(true);
        }
    });

    it('opens each tier at its own depth and never earlier', () => {
        expect(tmStallPool(minDungeonLevel[1] - 1)).toEqual([]);
        const tiersAt = (dl: number) => new Set(tmStallPool(dl).map(id => tmTier(ITEM_REGISTRY[id])));
        expect([...tiersAt(minDungeonLevel[1])]).toEqual([1]);
        expect([...tiersAt(minDungeonLevel[2])].sort()).toEqual([1, 2]);
        expect([...tiersAt(minDungeonLevel[3])].sort()).toEqual([1, 2, 3]);
        expect(tmStallPool(100)).toHaveLength(allTms().length);
        expect(minDungeonLevel[1]).toBeLessThan(minDungeonLevel[2]);
        expect(minDungeonLevel[2]).toBeLessThan(minDungeonLevel[3]);
    });

    it('rolls a TM stall on stallShare of an expedition\'s stalls, and on no other run or shallow dungeon', () => {
        const rolled = seeds.filter(seed => isTmStall('mt-steel', seed, 30)).length;
        // 4,000 seeds: ±0.035 is about five standard errors.
        expect(Math.abs(rolled / seeds.length - stallShare)).toBeLessThan(0.035);
        expect(seeds.some(seed => isTmStall(null, seed, 30))).toBe(false);
        expect(seeds.some(seed => isTmStall('tiny-woods', seed, minDungeonLevel[1] - 1))).toBe(false);
    });

    it('lays 2–4 distinct discs of the open tiers, priced from the tier with the depth markup', () => {
        for (const dl of [minDungeonLevel[1], minDungeonLevel[2], 60]) {
            const pool = new Set(tmStallPool(dl));
            for (const seed of seeds.slice(0, 500)) {
                const stock = tmStallStock(seed, dl);
                expect(stock.length).toBeGreaterThanOrEqual(stallStockSize.min);
                expect(stock.length).toBeLessThanOrEqual(stallStockSize.max);
                expect(new Set(stock.map(row => row.itemKey)).size).toBe(stock.length);
                for (const row of stock) {
                    expect(pool.has(row.itemKey), `${row.itemKey} at DL ${dl}`).toBe(true);
                    expect(row.count).toBe(1);
                    const tier = tmTier(ITEM_REGISTRY[row.itemKey]);
                    expect(row.buyPrice).toBe(dungeonBuyPrice(stallBasePrice[tier], dl));
                }
                // Pure in its inputs: every peer reads the same shelf.
                expect(tmStallStock(seed, dl)).toEqual(stock);
            }
        }
    });

    it('floorStallStock: the evolution roll first, then the TM roll, else the ordinary shelf unchanged', () => {
        const evolutionDungeon = Object.keys(EVOLUTION_STALL_DUNGEONS)[0];
        let tmStalls = 0;
        for (const seed of seeds) {
            const result = floorStallStock(seed, 30, evolutionDungeon);
            if (evolutionStallBand(evolutionDungeon, seed)) {
                expect(result.band).not.toBeNull();
                expect(result.tm).toBe(false);
            } else if (isTmStall(evolutionDungeon, seed, 30)) {
                tmStalls++;
                expect(result).toEqual({ band: null, tm: true, stock: tmStallStock(seed, 30) });
            } else {
                expect(result).toEqual({ band: null, tm: false, stock: dungeonShopStock(seed, 30) });
            }
        }
        expect(tmStalls).toBeGreaterThan(0);
        // A run that is not an expedition always lays the ordinary shelf.
        for (const seed of seeds.slice(0, 200)) {
            expect(floorStallStock(seed, 30, null)).toEqual({ band: null, tm: false, stock: dungeonShopStock(seed, 30) });
        }
    });

    it('the ordinary shelf still never carries a TM', () => {
        for (const seed of seeds.slice(0, 500)) {
            for (const row of dungeonShopStock(seed, 60)) {
                expect(ITEM_REGISTRY[row.itemKey].category, row.itemKey).not.toBe('tm');
            }
        }
    });
});
