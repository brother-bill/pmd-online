import { describe, expect, it } from 'vitest';

import { ITEM_REGISTRY } from '../../../../../shared/config/item-registry';
import { isJuiceBarItem } from '../../../../dungeon/services/stat-item-feed/stat-item-feed';
import { JUICE_BAR_ITEMS, feedsByTheHandful, isGummi, juiceBarPiles } from './juice-bar.model';

/**
 * What the bar blends (owner 2026-12-12, #6337: Gummi feeding moved here
 * from Chansey's register). Every Gummi the register fed is on the menu,
 * so no copy a save holds is stranded with nowhere to be fed.
 */
describe('juice bar menu', () => {
    it('blends every Gummi (iq-gain) and every vitamin and raising seed, and nothing else', () => {
        const gummis = Object.values(ITEM_REGISTRY)
            .filter(def => def.effect.kind === 'iq-gain')
            .map(def => def.id);
        expect(gummis.length).toBeGreaterThan(18);
        for (const id of gummis) expect(JUICE_BAR_ITEMS).toContain(id);
        expect(JUICE_BAR_ITEMS).toEqual(Object.keys(ITEM_REGISTRY).filter(id => isGummi(id) || isJuiceBarItem(id)));
        expect(JUICE_BAR_ITEMS).not.toContain('oran_berry');
        expect(JUICE_BAR_ITEMS).not.toContain('doom_seed');
    });

    it('feeds a Gummi by the handful, as the register did', () => {
        expect(feedsByTheHandful('grass_gummi')).toBe(true);
        expect(feedsByTheHandful('rainbow_gummi')).toBe(true);
        expect(feedsByTheHandful('joy_seed')).toBe(false);
    });

    it('lists a Gummi pile from the bag, storage and the locked bin, stuck bag copies left out', () => {
        const piles = juiceBarPiles(
            [{ itemId: 'nectar', qty: 3, stickyQty: 3 }, { itemId: 'fire_gummi', qty: 2, stickyQty: 1 }],
            [{ itemId: 'fire_gummi', qty: 4, lockedQty: 5 }],
        );
        expect(piles).toEqual([
            { itemId: 'fire_gummi', source: 'bag', count: 1 },
            { itemId: 'fire_gummi', source: 'storage', count: 4 },
            { itemId: 'fire_gummi', source: 'storageLocked', count: 5 },
        ]);
    });
});
