import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import {
    afterPlacing,
    grantDestination,
    planGrants,
    storageShortfall,
    storageUsed,
    type GrantSpace,
} from './grant-space';

/**
 * Grant routing against the two storage limits (doc 57): the bag first, as
 * before, then the item's OWN storage limit. A full Kangaskhan never turns
 * away a chair, a full home never turns away a berry, and what each limit
 * is short by is counted in that limit's unit.
 */
describe('grant space — routing per storage limit (doc 57)', () => {
    const STACK = BALANCE.itemStackCap;
    /** A piece of furniture: not stackable, so every piece is one stack. */
    const CHAIR = Object.values(ITEM_REGISTRY).find(d => d.category === 'furniture' && !d.stackable)!.id;

    /** A bag with no free slot (16 rank-1 slots of filler). */
    const FULL_BAG = Array.from({ length: 16 }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 }));

    function space(storage: GrantSpace['storage'], caps = { kangaskhan: 10, home: 3 }): GrantSpace {
        return { bag: FULL_BAG, bagCap: FULL_BAG.length, storage, storageCaps: caps };
    }

    describe('grantDestination', () => {
        it('still puts the bag first while it has room', () => {
            const roomy = { ...space([]), bagCap: FULL_BAG.length + 1 };
            expect(grantDestination(roomy, CHAIR, 1)).toBe('bag');
            expect(grantDestination(roomy, 'oran_berry', 1)).toBe('bag');
        });

        it('sends a chair to home storage when Kangaskhan is full', () => {
            const full = space([{ itemId: 'oran_berry', qty: 10 }]);
            expect(grantDestination(full, CHAIR, 1)).toBe('storage');
            expect(grantDestination(full, 'reviver_seed', 1)).toBeNull();
        });

        it('turns a chair away when home storage is full, and still takes a berry', () => {
            const full = space([{ itemId: CHAIR, qty: 3 }]);
            expect(grantDestination(full, CHAIR, 1)).toBeNull();
            expect(grantDestination(full, 'oran_berry', 10)).toBe('storage');
            expect(grantDestination(full, 'oran_berry', 11)).toBeNull();
        });

        it('charges Gravelerocks by the stack: a partial stack has room at the limit', () => {
            const full = space([
                { itemId: 'oran_berry', qty: 9 },
                { itemId: 'gravelerock', qty: 22 },
            ]);
            expect(storageUsed(full, 'kangaskhan')).toBe(10);
            expect(grantDestination(full, 'gravelerock', STACK - 22)).toBe('storage');
            expect(grantDestination(full, 'gravelerock', STACK - 21)).toBeNull();
        });

        it('ignores the locked bin: waiting copies take no room', () => {
            const waiting = space([{ itemId: 'oran_berry', qty: 0, lockedQty: 50 }]);
            expect(grantDestination(waiting, 'oran_berry', 10)).toBe('storage');
        });
    });

    describe('afterPlacing', () => {
        it('merges into the storage row it lands on', () => {
            const placed = afterPlacing(space([{ itemId: 'wood', qty: 50 }]), 'wood', 60, 'storage');
            expect(placed.storage).toEqual([{ itemId: 'wood', qty: 110 }]);
            expect(storageUsed(placed, 'home')).toBe(2);
        });
    });

    describe('planGrants', () => {
        it('plans each limit on its own, cumulatively', () => {
            const plan = planGrants(space([{ itemId: CHAIR, qty: 2 }], { kangaskhan: 1, home: 3 }), [
                { itemId: CHAIR, qty: 1 },
                { itemId: CHAIR, qty: 1 },
                { itemId: 'oran_berry', qty: 1 },
                { itemId: 'reviver_seed', qty: 1 },
                { itemId: 'wood', qty: 5 },
            ]);
            expect(plan).toEqual(['storage', null, 'storage', null, null]);
        });
    });

    describe('storageShortfall', () => {
        it('names each limit\'s shortfall in its own unit, and 0 for a limit nothing needs', () => {
            const full = space([
                { itemId: 'oran_berry', qty: 10 },
                { itemId: CHAIR, qty: 3 },
            ]);
            expect(storageShortfall(full, [{ itemId: 'reviver_seed', qty: 4 }])).toEqual({
                kangaskhan: 4,
                home: 0,
            });
            // 150 Wood is two stacks over a full home
            expect(storageShortfall(full, [{ itemId: 'wood', qty: STACK + 51 }])).toEqual({
                kangaskhan: 0,
                home: 2,
            });
            expect(
                storageShortfall(full, [
                    { itemId: 'reviver_seed', qty: 1 },
                    { itemId: CHAIR, qty: 1 },
                ]),
            ).toEqual({ kangaskhan: 1, home: 1 });
        });

        it('counts what the plan already placed in storage', () => {
            // Room for 2 berries: the first arrival takes it, so the second
            // (homeless) one needs 3 freed, not 1.
            const roomy = space([{ itemId: 'oran_berry', qty: 8 }]);
            expect(
                storageShortfall(roomy, [
                    { itemId: 'pecha_berry', qty: 2 },
                    { itemId: 'reviver_seed', qty: 3 },
                ]),
            ).toEqual({ kangaskhan: 3, home: 0 });
        });

        it('is nothing once the batch fits', () => {
            expect(storageShortfall(space([]), [{ itemId: CHAIR, qty: 3 }])).toEqual({ kangaskhan: 0, home: 0 });
        });
    });
});
