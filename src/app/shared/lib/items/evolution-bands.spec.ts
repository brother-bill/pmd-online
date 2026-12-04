import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { EVOLUTION_BANDS } from '../../config/evolution-band.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { depositBoxPrizes } from './deposit-box';
import { evolutionItemsInBand } from './evolution-bands';

/**
 * Evolution items by rarity band (owner ruling 2026-12-04, #5498).
 *
 * The bands are Explorers of Sky's own lists (`docs/faq/evolution.txt`
 * §4.3), so they are pinned here by name: an item that drifts into another
 * band changes how rare it is everywhere at once (stall, box and notice).
 */
describe('evolution bands (item-registry)', () => {
    it('gives every evolution item exactly one band, and nothing else a band', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (item.evolutionItem) expect(EVOLUTION_BANDS, item.id).toContain(item.evolutionBand);
            else expect(item.evolutionBand, item.id).toBeUndefined();
        }
    });

    it("puts EoS's Common Evolution Shop list in the common band", () => {
        expect(evolutionItemsInBand('common')).toEqual([
            'fire_stone', 'kings_rock', 'leaf_stone', 'link_cable', 'metal_coat',
            'moon_stone', 'sun_stone', 'thunderstone', 'water_stone',
        ]);
    });

    it("puts EoS's Special Evolution Shop list in the special band (no Upgrade or Dubious Disc here)", () => {
        expect(evolutionItemsInBand('special')).toEqual([
            'coronet_rock', 'dawn_stone', 'deepseascale', 'deepseatooth', 'dragon_scale', 'dusk_stone',
            'electrizer', 'frozen_rock', 'magmarizer', 'mossy_rock', 'oval_stone', 'protector',
            'razor_claw', 'razor_fang', 'reaper_cloth', 'shiny_stone',
        ]);
    });

    it('keeps the three EoS never sold as the treasure band', () => {
        expect(evolutionItemsInBand('treasure')).toEqual(['beauty_scarf', 'lunar_ribbon', 'sun_ribbon']);
    });

    it('splits the tier-2 deposit box pool, every item in exactly one band', () => {
        const banded = EVOLUTION_BANDS.flatMap(band => evolutionItemsInBand(band));
        expect(banded).toHaveLength(28);
        expect(new Set(banded).size).toBe(banded.length);
        expect([...banded].sort((a, b) => a.localeCompare(b))).toEqual(depositBoxPrizes(2));
    });
});

describe('BALANCE.evolutionItems', () => {
    const tuning = BALANCE.evolutionItems;

    it('gives the box the ~51% / 45% / 4% band split its comment states', () => {
        const mass = EVOLUTION_BANDS.map(band => evolutionItemsInBand(band).length * tuning.boxWeight[band]);
        const total = mass.reduce((sum, m) => sum + m, 0);
        const [common, special, treasure] = mass.map(m => m / total);
        expect(common).toBeCloseTo(0.51, 2);
        expect(special).toBeCloseTo(0.45, 2);
        expect(treasure).toBeCloseTo(0.04, 2);
        // Commonest band first, and each common item worth more draws than each special one.
        expect(tuning.boxWeight.common).toBeGreaterThan(tuning.boxWeight.special);
        expect(tuning.boxWeight.special).toBeGreaterThan(tuning.boxWeight.treasure);
    });

    it('keeps the stall and notice numbers in range', () => {
        expect(tuning.stallShare).toBeGreaterThan(0);
        expect(tuning.stallShare).toBeLessThanOrEqual(1);
        expect(tuning.stallStockSize.min).toBeGreaterThanOrEqual(1);
        expect(tuning.stallStockSize.max).toBeGreaterThanOrEqual(tuning.stallStockSize.min);
        // A stall never shows more than its band holds.
        expect(tuning.stallStockSize.max).toBeLessThanOrEqual(evolutionItemsInBand('common').length);
        expect(tuning.stallBasePrice.special).toBeGreaterThan(tuning.stallBasePrice.common);
        expect(tuning.boardTreasureChance).toBeGreaterThan(0);
        expect(tuning.boardTreasureChance).toBeLessThan(1);
        expect(tuning.boardTreasureMinDifficulty).toBe(5);
    });
});
