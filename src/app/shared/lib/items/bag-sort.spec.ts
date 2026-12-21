import { ITEM_REGISTRY, type ItemCategoryId } from '../../config/item-registry';
import { slotsUsed, type ItemStack } from './item-stacking';
import { BAG_SORT_CATEGORY_ORDER, BAG_SORT_CATEGORY_RANK, isBagSorted, sortBagRows } from './bag-sort';

type Stack = ItemStack;

const byKey = (row: Stack): string => row.itemKey;

/** Every registry id of one category, in registry order. */
function idsOf(category: ItemCategoryId): string[] {
    return Object.values(ITEM_REGISTRY)
        .filter(def => def.category === category)
        .map(def => def.id);
}

describe('sortBagRows (doc 85 §9 Q1: Sort)', () => {
    it('ranks every category once, in the EoS order the owner picked', () => {
        expect(BAG_SORT_CATEGORY_ORDER).toEqual([
            'food', 'berry', 'seed', 'drink', 'orb', 'throwable', 'held',
            'tm', 'key', 'box', 'material', 'tool', 'furniture',
            // EoS's bag never holds an Egg (doc 91 §8); it sorts after the rest.
            'egg',
            // Carried, never used (doc 88 §3): last of all.
            'exclusive',
        ]);
        const ranks = Object.values(BAG_SORT_CATEGORY_RANK);
        expect(new Set(ranks).size).toBe(ranks.length);
        // Total over the registry: no shipped item falls outside the table
        for (const def of Object.values(ITEM_REGISTRY)) {
            expect(BAG_SORT_CATEGORY_RANK[def.category], def.id).toBeTypeOf('number');
        }
    });

    it('orders a shuffled bag by category', () => {
        const present = BAG_SORT_CATEGORY_ORDER.filter(category => idsOf(category).length > 0);
        expect(present.length).toBeGreaterThan(8);
        const bag: Stack[] = [...present].reverse().map(category => ({ itemKey: idsOf(category)[0], count: 1 }));
        const sorted = sortBagRows(bag, byKey);
        expect(sorted.map(row => ITEM_REGISTRY[row.itemKey].category)).toEqual(present);
    });

    it('orders one category by registry order', () => {
        const berries = idsOf('berry').slice(0, 4);
        expect(berries.length).toBe(4);
        const bag: Stack[] = [...berries].reverse().map(itemKey => ({ itemKey, count: 2 }));
        expect(sortBagRows(bag, byKey).map(byKey)).toEqual(berries);
    });

    it('keeps two stacks of one item in their order, flags and counts untouched', () => {
        const [berry] = idsOf('berry');
        const [food] = idsOf('food');
        const stuck: Stack = { itemKey: berry, count: 21, sticky: true };
        const full: Stack = { itemKey: berry, count: 99 };
        const apple: Stack = { itemKey: food, count: 1 };
        const bag = [stuck, full, apple];
        const sorted = sortBagRows(bag, byKey);
        expect(sorted).toEqual([apple, stuck, full]);
        // The same objects: nothing was copied, merged or rewritten
        expect(sorted[1]).toBe(stuck);
        expect(sorted[2]).toBe(full);
        expect(stuck).toEqual({ itemKey: berry, count: 21, sticky: true });
    });

    it('changes order only: same rows, same slots, input untouched', () => {
        const ids = [idsOf('tool')[0], idsOf('orb')[0], idsOf('food')[0], idsOf('seed')[0]];
        const bag: Stack[] = ids.map((itemKey, at) => ({ itemKey, count: at + 1 }));
        const before = [...bag];
        const sorted = sortBagRows(bag, byKey);
        expect(bag).toEqual(before);
        expect(sorted).toHaveLength(bag.length);
        expect(new Set(sorted)).toEqual(new Set(bag));
        expect(slotsUsed(sorted)).toBe(slotsUsed(bag));
    });

    it('puts ids the registry does not know last, in their own order', () => {
        const bag: Stack[] = [
            { itemKey: 'zz_unknown_b', count: 1 },
            { itemKey: idsOf('orb')[0], count: 1 },
            { itemKey: 'aa_unknown_a', count: 1 },
            { itemKey: idsOf('food')[0], count: 1 },
        ];
        expect(sortBagRows(bag, byKey).map(byKey)).toEqual([
            idsOf('food')[0], idsOf('orb')[0], 'zz_unknown_b', 'aa_unknown_a',
        ]);
    });

    it('is idempotent, and isBagSorted says when there is nothing to do', () => {
        const bag: Stack[] = [{ itemKey: idsOf('orb')[0], count: 1 }, { itemKey: idsOf('food')[0], count: 1 }];
        expect(isBagSorted(bag, byKey)).toBe(false);
        const once = sortBagRows(bag, byKey);
        expect(isBagSorted(once, byKey)).toBe(true);
        expect(sortBagRows(once, byKey)).toEqual(once);
        expect(isBagSorted([], byKey)).toBe(true);
    });

    it('takes the saved bag shape too (itemId rows)', () => {
        const rows = [{ itemId: idsOf('tm')[0], qty: 1, stickyQty: 0 }, { itemId: idsOf('berry')[0], qty: 5, stickyQty: 2 }];
        expect(sortBagRows(rows, row => row.itemId)).toEqual([rows[1], rows[0]]);
    });
});
