import { describe, expect, it } from 'vitest';
import {
    defaultPpOfferIndex,
    emptiestMemberIndex,
    emptiestMoveIndex,
    ppRestoreOffers,
} from './pp-restore';

const DRY = { name: 'Ember', currentPp: 0, maxPp: 25 };

describe('ppRestoreOffers', () => {
    it('puts single-move items first, cheapest first, and Max Elixir last', () => {
        const offers = ppRestoreOffers(
            [
                { itemKey: 'max_elixir', count: 1 },
                { itemKey: 'elixir', count: 2 },
                { itemKey: 'oran_berry', count: 4 },
                { itemKey: 'leppa_berry', count: 3 },
            ],
            DRY,
        );
        expect(offers.map(offer => offer.itemKey)).toEqual(['leppa_berry', 'elixir', 'max_elixir']);
        expect(offers.map(offer => offer.amount)).toEqual([10, 10, 'all']);
        expect(offers.map(offer => offer.count)).toEqual([3, 2, 1]);
        expect(defaultPpOfferIndex(offers)).toBe(0);
    });

    it('lists an item once, with the clean count, however many stacks it has', () => {
        const offers = ppRestoreOffers(
            [
                { itemKey: 'elixir', count: 2 },
                { itemKey: 'elixir', count: 5, sticky: true },
                { itemKey: 'elixir', count: 1 },
            ],
            DRY,
        );
        expect(offers).toEqual([{ itemKey: 'elixir', count: 3, amount: 10, refusal: null }]);
    });

    it('lists a stack that is only sticky as refused, with the bag’s sticky reason', () => {
        const offers = ppRestoreOffers(
            [
                { itemKey: 'leppa_berry', count: 2, sticky: true },
                { itemKey: 'elixir', count: 1 },
            ],
            DRY,
        );
        expect(offers[0]).toEqual({
            itemKey: 'leppa_berry',
            count: 2,
            amount: 10,
            refusal: { key: 'story.bag.sticky.blocked', params: { item: 'Leppa Berry' } },
        });
        // The cursor skips the refused row for the first one it can spend
        expect(defaultPpOfferIndex(offers)).toBe(1);
    });

    it('offers nothing for a full move, and nothing from a bag without PP items', () => {
        expect(ppRestoreOffers([{ itemKey: 'elixir', count: 1 }], { ...DRY, currentPp: 25 })).toEqual([]);
        expect(ppRestoreOffers([{ itemKey: 'oran_berry', count: 1 }], DRY)).toEqual([]);
        expect(ppRestoreOffers([], DRY)).toEqual([]);
    });
});

describe('defaultPpOfferIndex', () => {
    it('opens on Max Elixir only when it is the only offer', () => {
        const alone = ppRestoreOffers([{ itemKey: 'max_elixir', count: 1 }], DRY);
        expect(defaultPpOfferIndex(alone)).toBe(0);
        const withLeppa = ppRestoreOffers(
            [{ itemKey: 'max_elixir', count: 1 }, { itemKey: 'leppa_berry', count: 1 }],
            DRY,
        );
        expect(withLeppa[defaultPpOfferIndex(withLeppa)].itemKey).toBe('leppa_berry');
    });

    it('falls back to Max Elixir when every single-move item is stuck, and to row 0 with nothing to spend', () => {
        const stuck = ppRestoreOffers(
            [{ itemKey: 'elixir', count: 1, sticky: true }, { itemKey: 'max_elixir', count: 1 }],
            DRY,
        );
        expect(stuck[defaultPpOfferIndex(stuck)].itemKey).toBe('max_elixir');
        const allStuck = ppRestoreOffers([{ itemKey: 'elixir', count: 1, sticky: true }], DRY);
        expect(defaultPpOfferIndex(allStuck)).toBe(0);
        expect(defaultPpOfferIndex([])).toBe(0);
    });
});

describe('emptiestMoveIndex', () => {
    it('picks the lowest share of PP left, not the lowest number', () => {
        expect(
            emptiestMoveIndex([
                { currentPp: 5, maxPp: 35 },
                { currentPp: 2, maxPp: 25 },
                { currentPp: 3, maxPp: 5 },
            ]),
        ).toBe(1);
    });

    it('skips full slots, and the earliest slot wins a tie', () => {
        expect(
            emptiestMoveIndex([
                { currentPp: 0, maxPp: 0 },
                { currentPp: 20, maxPp: 20 },
                { currentPp: 5, maxPp: 10 },
                { currentPp: 10, maxPp: 20 },
            ]),
        ).toBe(2);
    });

    it('stays on row 0 when nothing can be restored', () => {
        expect(emptiestMoveIndex([{ currentPp: 20, maxPp: 20 }, { currentPp: 5, maxPp: 5 }])).toBe(0);
        expect(emptiestMoveIndex([])).toBe(0);
    });
});

describe('emptiestMemberIndex', () => {
    it('picks the member whose emptiest move is the emptiest', () => {
        expect(
            emptiestMemberIndex([
                { moveSlots: [{ currentPp: 5, maxPp: 35 }] },
                { moveSlots: [{ currentPp: 35, maxPp: 35 }, { currentPp: 1, maxPp: 25 }] },
            ]),
        ).toBe(1);
    });

    it('keeps the leader on a tie and when nobody has anything to restore', () => {
        expect(
            emptiestMemberIndex([
                { moveSlots: [{ currentPp: 0, maxPp: 10 }] },
                { moveSlots: [{ currentPp: 0, maxPp: 25 }] },
            ]),
        ).toBe(0);
        expect(
            emptiestMemberIndex([
                { moveSlots: [{ currentPp: 10, maxPp: 10 }] },
                { moveSlots: [] },
                {},
            ]),
        ).toBe(0);
    });
});
