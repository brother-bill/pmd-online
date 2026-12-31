import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import { afterSplit, grantDestination, landedAt, planGrants, splitGrant, storageShortfall, type GrantSpace } from './grant-space';

/** How a delivery divides when the bag has no slot left for all of it (doc 104 §7). */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const STACK = BALANCE.itemStackCap;

/** A bag with one slot for Reviver Seeds. */
const space = (held: number, over: Partial<GrantSpace> = {}): GrantSpace => ({
    bag: held > 0 ? [{ itemId: SEED, qty: held }] : [],
    bagCap: 1,
    storage: [],
    storageCaps: { kangaskhan: 5, home: 5, materials: 5, exclusive: 5 },
    ...over,
});
/** Kangaskhan at its limit, with a partial Reviver Seed stack that has room for `room` more. */
const nearlyFull = (room: number): Partial<GrantSpace> => ({
    storage: [{ itemId: 'tm_dig', qty: 4 }, { itemId: SEED, qty: STACK - room }],
});

describe('splitGrant with bag limits on', () => {
    useBagLimits(true);

    it.each([
        { name: 'under a stack', held: 0, qty: LIMIT - 1, split: { toBag: LIMIT - 1, toStorage: 0, owed: 0 } },
        { name: 'exactly a stack', held: 4, qty: LIMIT - 4, split: { toBag: LIMIT - 4, toStorage: 0, owed: 0 } },
        { name: 'past the last slot', held: 0, qty: LIMIT + 5, split: { toBag: LIMIT, toStorage: 5, owed: 0 } },
        { name: 'onto a full stack', held: LIMIT, qty: 3, split: { toBag: 0, toStorage: 3, owed: 0 } },
        { name: 'onto a bag over its slots', held: LIMIT + 20, qty: 3, split: { toBag: 0, toStorage: 3, owed: 0 } },
    ])('$name', ({ held, qty, split }) => {
        expect(splitGrant(space(held), SEED, qty)).toEqual(split);
    });

    it('opens another stack while a slot is free', () => {
        expect(splitGrant(space(LIMIT, { bagCap: 3 }), SEED, 2 * LIMIT)).toEqual({ toBag: 2 * LIMIT, toStorage: 0, owed: 0 });
        expect(splitGrant(space(LIMIT, { bagCap: 3 }), SEED, 25)).toEqual({ toBag: 2 * LIMIT, toStorage: 5, owed: 0 });
    });

    it('owes only what storage has no room for', () => {
        const tight = space(0, nearlyFull(2));
        expect(splitGrant(tight, SEED, LIMIT + 5)).toEqual({ toBag: LIMIT, toStorage: 2, owed: 3 });
        expect(grantDestination(tight, SEED, LIMIT + 5)).toBeNull();
        expect(grantDestination(tight, SEED, LIMIT + 2)).toBe('storage');
        expect(grantDestination(tight, SEED, LIMIT)).toBe('bag');
    });

    it('fills the free slots with copies that do not stack, and stores the rest', () => {
        const oneSlot = space(0);
        expect(splitGrant(oneSlot, 'power_band', 3)).toEqual({ toBag: 1, toStorage: 2, owed: 0 });
    });

    it('asks home storage first for what lives there, unless told the bag', () => {
        const shelf = space(0, { storage: [{ itemId: 'iron_ore', qty: 5 * STACK - 4 }] });
        expect(splitGrant(shelf, 'iron_ore', 10)).toEqual({ toBag: 6, toStorage: 4, owed: 0 });
        expect(splitGrant(shelf, 'iron_ore', 10, 'bag')).toEqual({ toBag: 10, toStorage: 0, owed: 0 });
    });

    it('always has a place for the Egg: its tab is never full', () => {
        const full = space(0, { bagCap: 0, storage: [{ itemId: 'tm_dig', qty: 5 }] });
        expect(landedAt(splitGrant(full, EGG_ITEM_ID, 1))).toBe('storage');
    });

    it('plans a haul with each part counted against what came before', () => {
        const items = [{ itemId: SEED, qty: LIMIT }, { itemId: SEED, qty: 2 }, { itemId: SEED, qty: 1 }];
        expect(planGrants(space(0, nearlyFull(2)), items)).toEqual(['bag', 'storage', null]);
        expect(storageShortfall(space(0, nearlyFull(2)), items)).toEqual({ kangaskhan: 1, home: 0, materials: 0, exclusive: 0 });
    });

    it('leaves the space each part took', () => {
        const start = space(3);
        const after = afterSplit(start, SEED, splitGrant(start, SEED, LIMIT));
        expect(after.bag).toEqual([{ itemId: SEED, qty: LIMIT }]);
        expect(after.storage).toEqual([{ itemId: SEED, qty: 3 }]);
    });
});

describe('splitGrant with bag limits off', () => {
    useBagLimits(false);

    it('goes whole to one place or nowhere', () => {
        expect(splitGrant(space(0), SEED, LIMIT + 5)).toEqual({ toBag: LIMIT + 5, toStorage: 0, owed: 0 });
        const noSlot = space(0, { bag: [{ itemId: 'tm_dig', qty: 1 }] });
        expect(splitGrant(noSlot, SEED, 120)).toEqual({ toBag: 0, toStorage: 120, owed: 0 });
        const nowhere = space(0, { bag: [{ itemId: 'tm_dig', qty: 1 }], ...nearlyFull(2) });
        expect(splitGrant(nowhere, SEED, 3)).toEqual({ toBag: 0, toStorage: 0, owed: 3 });
    });
});
