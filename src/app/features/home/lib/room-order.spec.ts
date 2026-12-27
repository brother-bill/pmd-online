import { describe, expect, it } from 'vitest';

import { PACK_HOME_MOST } from '../view-3d/rooms/pack-home';
import { costOf, missingOf, putOn, withoutSpace } from './room-order';

describe('a room to buy whole', () => {
    it('takes what is missing, and a set more of what there is enough of', () => {
        expect([missingOf(4, 1), missingOf(4, 4), missingOf(4, 9)]).toEqual([3, 0, 0]);
        expect([putOn(4, 1), putOn(4, 4)]).toEqual([3, 4]);
        expect(costOf([{ count: 3, price: 50 }, { count: 1, price: 850 }])).toBe(1_000);
    });

    it('names the kinds past the last free place, in the list\'s order; a kind that is owned needs none', () => {
        const owned = Object.fromEntries(Array.from({ length: PACK_HOME_MOST.wares - 1 }, (_, index) => [`1/${index}`, 1]));
        expect([...withoutSpace(['3/a', '1/0', '3/b', '3/c'], owned)]).toEqual(['3/b', '3/c']);
        expect(withoutSpace(['3/a', '3/b'], {}).size).toBe(0);
    });
});
