import { describe, expect, it } from 'vitest';
import { MAX_EXCLUSIVE_BAG_ENTRIES } from '../../../shared/lib/items/exclusive-bag-set';
import { parseExclusiveBagSet } from './parse';

/**
 * A player's exclusive set (doc 88 §3, doc 91 §6): item names, an egg item
 * with the roster id it is bound to. Labels and a bound, refused whole on
 * anything malformed, as every party payload is.
 */
describe('parseExclusiveBagSet', () => {
    it('reads names, and an egg item with its roster id', () => {
        const set = [{ item: 'white_silk' }, { item: 'thundershard', rosterId: 'pichu-egg-1' }];
        expect(parseExclusiveBagSet(set)).toEqual(set);
        expect(parseExclusiveBagSet([])).toEqual([]);
    });

    it('drops fields it does not know', () => {
        expect(parseExclusiveBagSet([{ item: 'thundershard', rosterId: 'p', qty: 9 }])).toEqual([
            { item: 'thundershard', rosterId: 'p' },
        ]);
    });

    it('refuses the set on a malformed entry', () => {
        for (const bad of [
            [{}],
            [{ item: '' }],
            [{ item: 7 }],
            [{ item: 'x'.repeat(10_000) }],
            [{ item: 'thundershard', rosterId: '' }],
            [{ item: 'thundershard', rosterId: null }],
            [{ item: 'thundershard', rosterId: 42 }],
            ['thundershard'],
            [[{ item: 'thundershard' }]],
        ]) {
            expect(parseExclusiveBagSet(bad), JSON.stringify(bad).slice(0, 80)).toBeNull();
        }
    });

    it('refuses what is not a list, and a list past the bound', () => {
        expect(parseExclusiveBagSet({ item: 'thundershard' })).toBeNull();
        expect(parseExclusiveBagSet(null)).toBeNull();
        const full = Array.from({ length: MAX_EXCLUSIVE_BAG_ENTRIES }, (_, i) => ({ item: `item_${i}` }));
        expect(parseExclusiveBagSet(full)).toHaveLength(MAX_EXCLUSIVE_BAG_ENTRIES);
        expect(parseExclusiveBagSet([...full, { item: 'one_more' }])).toBeNull();
    });
});
