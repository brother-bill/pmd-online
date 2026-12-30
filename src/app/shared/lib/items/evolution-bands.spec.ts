import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { EVOLUTION_BANDS } from '../../config/evolution-band.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { depositBoxPrizes } from './deposit-box';
import { evolutionItemsInBand, itemsInBand } from './evolution-bands';

/**
 * Evolution items by rarity band (owner ruling 2026-12-04, #5498).
 *
 * The bands are Explorers of Sky's own lists (`docs/faq/evolution.txt`
 * §4.3), so they are pinned here by name: an item that drifts into another
 * band changes how rare it is everywhere at once (stall, box and notice).
 */
describe('evolution bands (item-registry)', () => {
    it('gives every evolution item exactly one band, and nothing else a band but the Mirror Ribbon (doc 111)', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (item.evolutionItem) expect(EVOLUTION_BANDS, item.id).toContain(item.evolutionBand);
            else expect(item.evolutionBand, item.id).toBe(item.genderItem ? 'special' : undefined);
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
        const banded = EVOLUTION_BANDS.flatMap(band => itemsInBand(band));
        // 28 evolution items, and the Mirror Ribbon among the special ones.
        expect(banded).toHaveLength(29);
        expect(new Set(banded).size).toBe(banded.length);
        expect([...banded].sort((a, b) => a.localeCompare(b))).toEqual(depositBoxPrizes(2));
    });
});

describe('BALANCE.evolutionItems', () => {
    const tuning = BALANCE.evolutionItems;

    it('gives every tier-2 box its bands, and every band a box', () => {
        expect(Object.keys(tuning.tier2BoxBands).sort((a, b) => a.localeCompare(b))).toEqual([
            'box_deluxe',
            'box_pretty',
            'box_shiny',
        ]);
        expect(new Set(Object.values(tuning.tier2BoxBands).flat())).toEqual(new Set(EVOLUTION_BANDS));
        // Only the Deluxe Box can hold a ribbon-type item.
        expect(tuning.tier2BoxBands.box_deluxe).toContain('treasure');
        expect(tuning.tier2BoxBands.box_pretty).not.toContain('treasure');
        expect(tuning.tier2BoxBands.box_shiny).not.toContain('treasure');
    });

    it('ramps the tier-2 box toward the rarer boxes with depth, never ruling one out', () => {
        const { shallowLevel, deepLevel, shallow, deep } = tuning.tier2BoxByDepth;
        expect(deepLevel).toBeGreaterThan(shallowLevel);
        for (const weights of [shallow, deep]) {
            for (const w of Object.values(weights)) expect(w).toBeGreaterThan(0);
        }
        // `shallow` and `deep` are each their own literal type, so the
        // parameter takes the shape both share rather than either one.
        const share = (w: Readonly<Record<keyof typeof shallow, number>>, box: keyof typeof shallow) =>
            w[box] / (w.box_pretty + w.box_shiny + w.box_deluxe);
        expect(share(deep, 'box_deluxe')).toBeGreaterThan(share(shallow, 'box_deluxe'));
        expect(share(deep, 'box_shiny')).toBeGreaterThan(share(shallow, 'box_shiny'));
        expect(share(deep, 'box_pretty')).toBeLessThan(share(shallow, 'box_pretty'));
        // The ribbon odds the comment states: Deluxe share x 3 treasure of its 20 items.
        const deluxeItems = tuning.tier2BoxBands.box_deluxe.reduce((n, band) => n + itemsInBand(band).length, 0);
        const ribbons = evolutionItemsInBand('treasure').length / deluxeItems;
        expect(share(shallow, 'box_deluxe') * ribbons).toBeCloseTo(0.0075, 4);
        expect(share(deep, 'box_deluxe') * ribbons).toBeCloseTo(0.045, 3);
    });

    it('keeps the stall and notice numbers in range', () => {
        expect(tuning.stallShare).toBeGreaterThan(0);
        expect(tuning.stallShare).toBeLessThanOrEqual(1);
        expect(tuning.stallStockSize.min).toBeGreaterThanOrEqual(1);
        expect(tuning.stallStockSize.max).toBeGreaterThanOrEqual(tuning.stallStockSize.min);
        // A stall never shows more than its band holds.
        expect(tuning.stallStockSize.max).toBeLessThanOrEqual(evolutionItemsInBand('common').length);
        // EoS's one price for every evolution item (owner, 2026-12-04).
        expect(tuning.stallBasePrice).toEqual({ common: 1000, special: 1000 });
        expect(tuning.boardTreasureChance).toBeGreaterThan(0);
        expect(tuning.boardTreasureChance).toBeLessThan(1);
        expect(tuning.boardTreasureMinDifficulty).toBe(5);
    });
});
