import { describe, expect, it } from 'vitest';
import { heldTakeRefusal, heldTakeRefusalLogLine, type HeldTakeRequest } from './held-item-take';

/** Take's one rule (ticket #3111), shared by the engine, the queue and the menu. */
describe('heldTakeRefusal', () => {
    const request = (over: Partial<HeldTakeRequest> = {}): HeldTakeRequest => ({
        heldItem: 'power_band',
        sticky: false,
        bagHasRoom: true,
        ...over,
    });

    it('lets a clean held item come back into a bag with room', () => {
        expect(heldTakeRefusal(request())).toBeNull();
    });

    it('refuses empty hands, whatever else is true', () => {
        expect(heldTakeRefusal(request({ heldItem: null }))).toBe('nothing-held');
        expect(heldTakeRefusal(request({ heldItem: undefined, sticky: true, bagHasRoom: false }))).toBe(
            'nothing-held',
        );
    });

    it('refuses a stuck item before it asks about the bag', () => {
        expect(heldTakeRefusal(request({ sticky: true }))).toBe('stuck');
        expect(heldTakeRefusal(request({ sticky: true, bagHasRoom: false }))).toBe('stuck');
    });

    it('refuses when the bag has no room for it', () => {
        expect(heldTakeRefusal(request({ bagHasRoom: false }))).toBe('bag-full');
    });

    it('tells an item at its bag limit from a full bag, where making room would help', () => {
        expect(heldTakeRefusal(request({ bagHasRoom: false, atLimit: true }))).toBe('at-limit');
        expect(heldTakeRefusal(request({ sticky: true, bagHasRoom: false, atLimit: true }))).toBe('stuck');
    });
});

describe('heldTakeRefusalLogLine', () => {
    const ctx = { name: 'Pikachu', heldItem: 'power_band', used: 16, max: 16 };

    it('names the holder for empty hands', () => {
        expect(heldTakeRefusalLogLine('nothing-held', { ...ctx, heldItem: null })).toEqual({
            key: 'dungeon.log.item.take-nothing',
            params: { name: 'Pikachu' },
        });
    });

    it('says what Give says about a stuck item', () => {
        expect(heldTakeRefusalLogLine('stuck', ctx)).toEqual({
            key: 'dungeon.log.item.stuck-held',
            params: { item: 'Power Band', name: 'Pikachu' },
        });
    });

    it('names the item, the holder and the bag count when the bag is full', () => {
        expect(heldTakeRefusalLogLine('bag-full', ctx)).toEqual({
            key: 'dungeon.log.item.take-bag-full',
            params: { item: 'Power Band', name: 'Pikachu', used: 16, max: 16 },
        });
    });

    it("names the item's own limit, not the bag's slots", () => {
        expect(heldTakeRefusalLogLine('at-limit', { ...ctx, heldItem: 'reviver_seed' })).toEqual({
            key: 'dungeon.log.item.take-at-limit',
            params: { item: 'Reviver Seed', name: 'Pikachu', max: 10 },
        });
    });
});
