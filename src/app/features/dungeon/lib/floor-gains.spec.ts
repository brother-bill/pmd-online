import { describe, expect, it } from 'vitest';

import { carriedItemCounts, dropFloorGains, type ItemHolder } from './floor-gains';

/**
 * Save & leave leaves the floor's gains behind (owner ruling 2026-12-09/10):
 * the parked bag is the one the team arrived with, less what it used.
 */
describe('floor gains (Save & leave)', () => {
    const noHolders: ItemHolder[] = [];

    it('counts the bag and every held slot together', () => {
        expect(carriedItemCounts(
            [{ itemKey: 'oran_berry', count: 2 }, { itemKey: 'apple', count: 1 }, { itemKey: 'oran_berry', count: 3, sticky: true }],
            [{ rosterId: 'a', heldItem: 'oran_berry' }, { rosterId: 'b', heldItem: null }],
        )).toEqual({ oran_berry: 6, apple: 1 });
    });

    it('drops nothing before any floor has started', () => {
        const bag = [{ itemKey: 'oran_berry', count: 2 }];
        const drop = dropFloorGains(null, bag, noHolders);
        expect(drop.inventory).toEqual(bag);
        expect(drop.inventory[0]).not.toBe(bag[0]);
        expect(drop.leftBehind).toEqual([]);
        expect(drop.emptyHeldOf).toEqual([]);
    });

    it('leaves a picked-up or bought item behind and keeps what the team arrived with', () => {
        const arrival = { oran_berry: 2 };
        const drop = dropFloorGains(arrival, [
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'blast_seed', count: 1 },
            { itemKey: 'oran_berry', count: 1 },
        ], noHolders);
        expect(drop.inventory).toEqual([{ itemKey: 'oran_berry', count: 2 }]);
        expect(drop.leftBehind).toEqual([
            { itemKey: 'oran_berry', count: 1 },
            { itemKey: 'blast_seed', count: 1 },
        ]);
    });

    it('keeps what was used up: an item spent on the floor never comes back', () => {
        // Arrived with 3, ate 2, picked up 1: 2 now, so nothing is a gain and
        // the eaten ones stay eaten.
        const drop = dropFloorGains({ apple: 3 }, [{ itemKey: 'apple', count: 2 }], noHolders);
        expect(drop.inventory).toEqual([{ itemKey: 'apple', count: 2 }]);
        expect(drop.leftBehind).toEqual([]);
    });

    it('takes a gain off the newest stack first and keeps the sticky flag of what stays', () => {
        const drop = dropFloorGains({ oran_berry: 3 }, [
            { itemKey: 'oran_berry', count: 3, sticky: true },
            { itemKey: 'oran_berry', count: 2 },
        ], noHolders);
        expect(drop.inventory).toEqual([{ itemKey: 'oran_berry', count: 3, sticky: true }]);
    });

    it('a found item handed to a teammate to hold is still a gain, and its slot empties', () => {
        const holders: ItemHolder[] = [
            { rosterId: 'leader', heldItem: 'power_band' },
            { rosterId: 'ally', heldItem: 'silk_scarf' },
        ];
        // The leader came in holding the Band; the Scarf was found here.
        const drop = dropFloorGains({ power_band: 1 }, [], holders);
        expect(drop.emptyHeldOf).toEqual(['ally']);
        expect(drop.leftBehind).toEqual([{ itemKey: 'silk_scarf', count: 1 }]);
    });

    it('a gain comes out of the bag before a held slot', () => {
        // Arrived with one Oran in the bag, gave it to the ally, found another.
        const drop = dropFloorGains(
            { oran_berry: 1 },
            [{ itemKey: 'oran_berry', count: 1 }],
            [{ rosterId: 'ally', heldItem: 'oran_berry' }],
        );
        expect(drop.inventory).toEqual([]);
        expect(drop.emptyHeldOf).toEqual([]);
    });

    it('a swap keeps the old held item and drops the found one', () => {
        // Came in holding the Band; found a Scarf and swapped it on, so the
        // Band went to the bag.
        const drop = dropFloorGains(
            { power_band: 1 },
            [{ itemKey: 'power_band', count: 1 }],
            [{ rosterId: 'leader', heldItem: 'silk_scarf' }],
        );
        expect(drop.inventory).toEqual([{ itemKey: 'power_band', count: 1 }]);
        expect(drop.emptyHeldOf).toEqual(['leader']);
    });

    it('is idempotent: a parked bag has no gains left to drop', () => {
        const arrival = { oran_berry: 1 };
        const once = dropFloorGains(arrival, [{ itemKey: 'oran_berry', count: 4 }, { itemKey: 'apple', count: 1 }], noHolders);
        const twice = dropFloorGains(arrival, once.inventory, noHolders);
        expect(twice.inventory).toEqual(once.inventory);
        expect(twice.leftBehind).toEqual([]);
    });
});
