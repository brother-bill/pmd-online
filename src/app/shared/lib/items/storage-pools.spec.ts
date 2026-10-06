import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import {
    countsByStack,
    homeStorageCap,
    planPoolDeposit,
    poolUsage,
    storageCost,
    storagePoolFor,
    storageRoomFor,
} from './storage-pools';

/**
 * The two storage limits (doc 57): which one an item counts toward, what a
 * row of it costs there, and how much more of it fits.
 */
describe('storage pools (doc 57)', () => {
    const CAP = BALANCE.itemStackCap;
    const firstOf = (category: string): string => {
        const def = Object.values(ITEM_REGISTRY).find(d => d.category === category);
        if (!def) throw new Error(`no ${category} item in the registry`);
        return def.id;
    };
    const FURNITURE = firstOf('furniture');
    const BOX = firstOf('box');

    describe('storagePoolFor', () => {
        it('files furniture, materials and tools under home', () => {
            expect(storagePoolFor(FURNITURE)).toBe('home');
            expect(storagePoolFor('wood')).toBe('home');
            expect(storagePoolFor('needle')).toBe('home');
            expect(storagePoolFor('watering_can')).toBe('home');
        });

        it('files everything else under Kangaskhan, boxes and evolution items included', () => {
            for (const id of ['oran_berry', 'reviver_seed', 'power_band', 'tm_dig', 'gravelerock', 'fire_stone', BOX]) {
                expect(storagePoolFor(id), id).toBe('kangaskhan');
            }
        });
    });

    describe('storageCost', () => {
        it('counts 22 Gravelerocks as one stack and 100 as two', () => {
            expect(countsByStack('gravelerock')).toBe(true);
            expect(storageCost('gravelerock', 22)).toBe(1);
            expect(storageCost('gravelerock', 100)).toBe(2);
        });

        it('counts every stackable throwable by the stack', () => {
            for (const id of ['geo_pebble', 'iron_thorn', 'silver_spike', 'golden_thorn']) {
                expect(storageCost(id, CAP), id).toBe(1);
                expect(storageCost(id, CAP + 1), id).toBe(2);
            }
        });

        it('counts berries, seeds, held items and TMs per copy', () => {
            expect(storageCost('oran_berry', 22)).toBe(22);
            expect(storageCost('reviver_seed', 100)).toBe(100);
            expect(storageCost('power_band', 3)).toBe(3);
            expect(storageCost('tm_dig', 2)).toBe(2);
            expect(storageCost(BOX, 4)).toBe(4);
        });

        it('counts home items in stacks: a pile of up to 99 is one, a piece is one', () => {
            expect(storageCost('wood', 99)).toBe(1);
            expect(storageCost('wood', 100)).toBe(2);
            expect(storageCost(FURNITURE, 3)).toBe(3);
            expect(storageCost('needle', 1)).toBe(1);
        });

        it('costs nothing for no copies', () => {
            expect(storageCost('gravelerock', 0)).toBe(0);
            expect(storageCost('oran_berry', 0)).toBe(0);
        });
    });

    describe('poolUsage', () => {
        const rows = [
            { itemId: 'oran_berry', qty: 10, lockedQty: 50 },
            { itemId: 'gravelerock', qty: 120 },
            { itemId: 'wood', qty: 150, lockedQty: 400 },
            { itemId: FURNITURE, qty: 2 },
        ];

        it('sums each pool in its own unit and leaves locked copies out', () => {
            expect(poolUsage(rows, 'kangaskhan')).toBe(10 + 2);
            expect(poolUsage(rows, 'home')).toBe(2 + 2);
        });

        it('lays the stacks out from the item total, not row by row', () => {
            const split = [
                { itemId: 'wood', qty: 30 },
                { itemId: 'wood', qty: 30 },
            ];
            expect(poolUsage(split, 'home')).toBe(1);
        });
    });

    describe('homeStorageCap', () => {
        it('reads the campsite for no home, then the tier table', () => {
            expect(homeStorageCap(undefined)).toBe(500);
            expect(homeStorageCap(-1)).toBe(500);
            expect(homeStorageCap(0)).toBe(500);
            expect(homeStorageCap(2)).toBe(1000);
            expect(homeStorageCap(3)).toBe(2000);
            expect(homeStorageCap(4)).toBe(2000);
        });
    });

    describe('storageRoomFor', () => {
        const caps = { kangaskhan: 10, home: 3 };

        it('gives the room in a partial throwable stack for free', () => {
            // 9 berries + one Gravelerock stack of 22 = the whole limit of 10
            const rows = [
                { itemId: 'oran_berry', qty: 9 },
                { itemId: 'gravelerock', qty: 22 },
            ];
            expect(poolUsage(rows, 'kangaskhan')).toBe(10);
            expect(storageRoomFor(rows, 'gravelerock', caps)).toBe(CAP - 22);
            expect(storageRoomFor(rows, 'oran_berry', caps)).toBe(0);
            // A free unit of the limit is a whole stack more
            const roomier = { kangaskhan: 11, home: 3 };
            expect(storageRoomFor(rows, 'gravelerock', roomier)).toBe(CAP - 22 + CAP);
            expect(storageRoomFor(rows, 'oran_berry', roomier)).toBe(1);
        });

        it('opens a new stack per free unit when the pile is a full stack', () => {
            const rows = [{ itemId: 'gravelerock', qty: CAP }];
            expect(storageRoomFor(rows, 'gravelerock', caps)).toBe(9 * CAP);
        });

        it('gives nothing in a pool already over its limit', () => {
            const rows = [
                { itemId: 'oran_berry', qty: 10 },
                { itemId: 'gravelerock', qty: 22 },
            ];
            expect(storageRoomFor(rows, 'gravelerock', caps)).toBe(0);
        });

        it('measures each item against its own pool', () => {
            const rows = [
                { itemId: 'oran_berry', qty: 10 },
                { itemId: 'wood', qty: 50 },
            ];
            expect(storageRoomFor(rows, 'oran_berry', caps)).toBe(0);
            // 49 into the wood pile, then two free stacks
            expect(storageRoomFor(rows, 'wood', caps)).toBe(49 + 2 * CAP);
            expect(storageRoomFor(rows, FURNITURE, caps)).toBe(2);
        });
    });

    describe('planPoolDeposit', () => {
        it('fills each pool on its own, and a full one does not stop the other', () => {
            const caps = { kangaskhan: 5, home: 2 };
            const stored = [{ itemId: 'wood', qty: CAP }]; // one of two home stacks
            const bag = [
                { itemId: 'wood', qty: 120 },
                { itemId: 'oran_berry', qty: 4 },
                { itemId: FURNITURE, qty: 1 },
                { itemId: 'gravelerock', qty: 30 },
                { itemId: 'reviver_seed', qty: 3, stickyQty: 1 },
            ];
            const plan = planPoolDeposit(bag, stored, caps);
            expect(plan.moves).toEqual([
                // Wood takes the last home stack; the furniture finds none
                { itemId: 'wood', qty: CAP },
                { itemId: 'oran_berry', qty: 4 },
                // Gravelerocks take the last Kangaskhan unit as one stack
                { itemId: 'gravelerock', qty: 30 },
            ]);
            expect(plan.leftover).toEqual({ home: 120 - CAP + 1, kangaskhan: 2 });
            expect(plan.sticky).toBe(1);
        });

        it('moves a pile as far as it fits and tops up a partial stack for free', () => {
            const caps = { kangaskhan: 3, home: 500 };
            const stored = [
                { itemId: 'gravelerock', qty: 90 },
                { itemId: 'oran_berry', qty: 2, lockedQty: 7 },
            ];
            // Storage is full (one Gravelerock stack + 2 berries; locked ones
            // do not count), but the Gravelerock stack has 9 spare
            const bag = [
                { itemId: 'gravelerock', qty: 12 },
                { itemId: 'oran_berry', qty: 5 },
            ];
            const plan = planPoolDeposit(bag, stored, caps);
            expect(plan.moves).toEqual([{ itemId: 'gravelerock', qty: CAP - 90 }]);
            expect(plan.leftover).toEqual({ kangaskhan: 12 - (CAP - 90) + 5, home: 0 });
        });

        it('leaves stuck copies in the bag and moves nothing when none are loose', () => {
            const plan = planPoolDeposit(
                [{ itemId: 'oran_berry', qty: 3, stickyQty: 3 }],
                [],
                { kangaskhan: 64, home: 500 },
            );
            expect(plan).toEqual({ moves: [], leftover: { kangaskhan: 0, home: 0 }, sticky: 3 });
        });
    });
});
