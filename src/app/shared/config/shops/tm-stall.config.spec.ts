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

    it('prices every disc at Explorers of Sky\'s Kecleon price, and sells it back for a tenth', () => {
        // Sky's own table (owner, 2026-12-12): TM01 to TM50 per move, 6,500
        // from TM51 up, 7,500 an HM; a disc Sky's shop never priced takes
        // the 6,500.
        const sky: Record<string, number> = {
            tm_focus_punch: 6000, tm_dragon_claw: 8000, tm_water_pulse: 7500, tm_calm_mind: 8000,
            tm_blizzard: 9000, tm_hyper_beam: 9000, tm_thunder: 9000, tm_fire_blast: 9000,
            tm_giga_drain: 7000, tm_solar_beam: 7000, tm_steel_wing: 7000, tm_earthquake: 6500,
            tm_psychic: 6000, tm_dig: 6500, tm_shock_wave: 7500, tm_aerial_ace: 7500,
            tm_stone_edge: 6500, tm_swords_dance: 6500, tm_dive: 6500,
            tm_surf: 7500, tm_fly: 7500, tm_defog: 7500, tm_rock_climb: 7500,
            tm_hail: 6500, tm_scald: 6500, tm_heat_wave: 6500,
        };
        for (const [id, price] of Object.entries(sky)) {
            expect(getItemDef(id)?.buyPrice, id).toBe(price);
        }
        const tms = Object.values(ITEM_REGISTRY).filter(item => item.category === 'tm');
        for (const item of tms) {
            expect([6000, 6500, 7000, 7500, 8000, 9000], item.id).toContain(item.buyPrice);
            expect(item.sellPrice, item.id).toBe(Math.round(item.buyPrice * BALANCE.tmSupply.sellShare));
        }
        expect(BALANCE.tmSupply.sellShare).toBe(0.1);
    });

    it('states a TM tier per disc, never reading it off the price', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            expect(item.tmTier !== undefined, item.id).toBe(item.category === 'tm');
        }
        // Sky's prices do not follow power: the 6,500 Earthquake is a
        // finisher, the 8,000 Dragon Claw a workhorse, the 8,000 Calm Mind a
        // status disc.
        expect(tmTier(getItemDef('tm_earthquake')!)).toBe(3);
        expect(tmTier(getItemDef('tm_dragon_claw')!)).toBe(2);
        expect(tmTier(getItemDef('tm_calm_mind')!)).toBe(1);
        expect(tmTier(getItemDef('tm_dig')!)).toBe(1);
        expect(tmTier(getItemDef('tm_rest')!)).toBe(1);
        expect(tmTier(getItemDef('tm_scald')!)).toBe(2);
        expect(tmTier(getItemDef('tm_return')!)).toBe(2);
        expect(tmTier(getItemDef('tm_earthquake')!)).toBe(3);
        expect(tmTier(getItemDef('tm_hyper_beam')!)).toBe(3);
        for (const tier of TM_TIERS) {
            expect(allTms().some(item => tmTier(item) === tier), `tier ${tier}`).toBe(true);
        }
    });

    it('never sells a disc below what the counter pays back for it, from its tier\'s first dungeon level', () => {
        for (const item of allTms()) {
            const tier = tmTier(item);
            const stall = dungeonBuyPrice(stallBasePrice[tier], minDungeonLevel[tier]);
            expect(stall, item.id).toBeGreaterThan(item.sellPrice);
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
