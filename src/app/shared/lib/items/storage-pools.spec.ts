import { CRAFT_RECIPES } from '../../../features/town/config/craft-recipes.config';
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import {
    balanceStorage,
    copiesFreeing,
    countsByStack,
    homeStorageCap,
    matchesStorageKind,
    storagePoolsForKind,
    planPoolDeposit,
    poolUsage,
    storageCost,
    storagePoolFor,
    storageRoomFor,
    storageUsage,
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

    describe('storageUsage', () => {
        it('counts each limit in its own unit, and the waiting copies apart', () => {
            const rows = [
                { itemId: 'oran_berry', qty: 10, lockedQty: 5 },
                { itemId: 'gravelerock', qty: 120 },
                { itemId: 'wood', qty: 150, lockedQty: 40 },
            ];
            expect(storageUsage(rows, { kangaskhan: 64, home: 500 })).toEqual({
                kangaskhan: { used: 10 + 2, cap: 64, locked: 5 },
                home: { used: 2, cap: 500, locked: 40 },
            });
        });
    });

    describe('copiesFreeing', () => {
        it('frees a unit per copy for an item counted per copy', () => {
            expect(copiesFreeing('oran_berry', 10, 3)).toBe(3);
            expect(copiesFreeing('oran_berry', 2, 3)).toBe(2);
        });

        it('frees down to a whole number of stacks for a pile counted by stack', () => {
            expect(copiesFreeing('wood', CAP + 51, 1)).toBe(51);
            expect(copiesFreeing('wood', CAP + 51, 2)).toBe(CAP + 51);
            expect(copiesFreeing('wood', CAP, 1)).toBe(CAP);
            expect(copiesFreeing(FURNITURE, 4, 1)).toBe(1);
        });

        it('frees nothing for nothing', () => {
            expect(copiesFreeing('wood', 0, 1)).toBe(0);
            expect(copiesFreeing('wood', 50, 0)).toBe(0);
        });
    });

    describe('balanceStorage', () => {
        const caps = { kangaskhan: 10, home: 2 };
        const owned = (rows: { itemId: string; qty: number; lockedQty?: number }[]) =>
            Object.fromEntries(rows.map(r => [r.itemId, r.qty + (r.lockedQty ?? 0)]));

        it('locks each limit\'s overflow by itemId and keeps every total', () => {
            const rows = [
                { itemId: 'reviver_seed', qty: 6 },
                { itemId: 'oran_berry', qty: 8 },
                { itemId: 'wood', qty: 2 * CAP + 1 },
            ];
            const out = balanceStorage(rows, caps);
            // 14 against 10: oran_berry sorts first, so it gives up the 4
            expect(out).toEqual([
                { itemId: 'reviver_seed', qty: 6, lockedQty: 0 },
                { itemId: 'oran_berry', qty: 4, lockedQty: 4 },
                { itemId: 'wood', qty: 2 * CAP, lockedQty: 1 },
            ]);
            expect(owned(out)).toEqual(owned(rows));
        });

        it('promotes waiting copies into each limit\'s room, partial stacks first-come', () => {
            const rows = [
                { itemId: 'oran_berry', qty: 4, lockedQty: 20 },
                { itemId: 'wood', qty: 50, lockedQty: CAP * 3 },
            ];
            const out = balanceStorage(rows, caps);
            expect(out).toEqual([
                { itemId: 'oran_berry', qty: 10, lockedQty: 14 },
                { itemId: 'wood', qty: 2 * CAP, lockedQty: CAP * 3 + 50 - 2 * CAP },
            ]);
            expect(owned(out)).toEqual(owned(rows));
        });

        it('settles: a second run changes nothing', () => {
            const rows = [
                { itemId: 'gravelerock', qty: 300, lockedQty: 7 },
                { itemId: 'oran_berry', qty: 9, lockedQty: 3 },
                { itemId: FURNITURE, qty: 5 },
            ];
            const once = balanceStorage(rows, caps);
            expect(balanceStorage(once, caps)).toEqual(once);
        });
    });
});


describe('storage UI views keep the capacity pools intact', () => {
    it('uses real categories for dungeon, held, material, tool, furniture and garden rows', () => {
        for (const [id, kind, pool] of [
            ['oran_berry', 'dungeon', 'kangaskhan'],
            ['power_band', 'held', 'kangaskhan'],
            ['wood', 'crafting', 'home'],
            ['chisel', 'crafting', 'home'],
            ['stump_chair', 'furniture', 'home'],
            ['garden_sunflower', 'furniture', 'home'],
            ['watering_can', 'furniture', 'home'],
        ] as const) {
            expect(ITEM_REGISTRY[id], id).toBeDefined();
            expect(matchesStorageKind(id, kind), id).toBe(true);
            expect(matchesStorageKind(id, 'all'), id).toBe(true);
            expect(matchesStorageKind(id, 'base'), id).toBe(pool === 'home');
            expect(storagePoolFor(id), id).toBe(pool);
        }
        expect(matchesStorageKind('wood', 'dungeon')).toBe(false);
        expect(matchesStorageKind('chisel', 'furniture')).toBe(false);
        expect(matchesStorageKind('stump_chair', 'crafting')).toBe(false);
        expect(matchesStorageKind('power_band', 'dungeon')).toBe(false);
    });

    it('makes every recipe input and required tool discoverable', () => {
        for (const recipe of CRAFT_RECIPES) {
            for (const id of [...recipe.inputs.map(input => input.itemId), ...(recipe.tools ?? [])]) {
                expect(matchesStorageKind(id, 'crafting'), `${recipe.id}: ${id}`).toBe(true);
            }
        }
    });

    it('includes cross-category recipe inputs without moving or duplicating stored copies', () => {
        expect(matchesStorageKind('reviver_seed', 'crafting')).toBe(true);
        expect(matchesStorageKind('reviver_seed', 'dungeon')).toBe(true);
        expect(matchesStorageKind('reviver_seed', 'base')).toBe(false);
        expect(matchesStorageKind('watering_can', 'crafting')).toBe(true);
        const rows = [{ itemId: 'reviver_seed', qty: 2 }, { itemId: 'wood', qty: 12 }];
        expect(storageUsage(rows, { kangaskhan: 200, home: 500 })).toEqual({
            kangaskhan: { used: 2, cap: 200, locked: 0 },
            home: { used: 1, cap: 500, locked: 0 },
        });
        expect(storagePoolsForKind('crafting')).toEqual(['kangaskhan', 'home']);
        expect(storagePoolsForKind('furniture')).toEqual(['home']);
    });
});
