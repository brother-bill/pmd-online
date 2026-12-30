import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { SAVE_LIMITS, serializedSaveBytes } from '@singularity/pmd-contracts';
import EN from '../../../../../public/i18n/en.json';
import { CRAFT_RECIPES } from '../../config/craft-recipes.config';
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { isStackable, setOutExtras, slotsForQty, stackCapFor } from './item-stacking';
import {
    balanceStorage,
    copiesFreeing,
    exclusiveShelfCap,
    HOME_CHEST_KINDS,
    HOME_CHEST_POOLS,
    KANGASKHAN_KINDS,
    STORAGE_COUNTER_KEYS,
    STORAGE_KIND_KEYS,
    STORAGE_POOLS,
    homeStorageCap,
    materialShelfCap,
    matchesStorageKind,
    storageFirst,
    storagePoolsForKind,
    planPoolDeposit,
    poolUsage,
    storageCost,
    storagePoolFor,
    storageRoomFor,
    storageUsage,
    stacksOnlyInStorage,
    type StorageKind,
} from './storage-pools';

/**
 * The four storage limits (doc 57): which one an item counts toward, what a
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
    const VITAMINS = ['protein', 'iron', 'calcium', 'zinc'];

    describe('storagePoolFor', () => {
        it('files furniture and tools under home', () => {
            expect(storagePoolFor(FURNITURE)).toBe('home');
            expect(storagePoolFor('needle')).toBe('home');
            expect(storagePoolFor('watering_can')).toBe('home');
        });

        it('files every crafting material, and nothing else, on the materials shelf (§7)', () => {
            for (const def of Object.values(ITEM_REGISTRY)) {
                expect(storagePoolFor(def.id) === 'materials', def.id).toBe(def.category === 'material');
            }
            expect(storagePoolFor('wood')).toBe('materials');
            expect(storagePoolFor('bloom_red')).toBe('materials');
        });

        it('sends everything kept at home to storage first, and nothing of Kangaskhan\'s', () => {
            expect(storageFirst('wood')).toBe(true);
            expect(storageFirst(FURNITURE)).toBe(true);
            expect(storageFirst('needle')).toBe(true);
            expect(storageFirst('oran_berry')).toBe(false);
            expect(storageFirst('reviver_seed')).toBe(false);
        });

        it('files everything else under Kangaskhan, boxes and evolution items included', () => {
            for (const id of ['oran_berry', 'reviver_seed', 'power_band', 'tm_dig', 'gravelerock', 'fire_stone', BOX]) {
                expect(storagePoolFor(id), id).toBe('kangaskhan');
            }
        });

        it('files every exclusive item, and nothing else, on their own shelf, one space a copy (§10)', () => {
            const exclusive = Object.values(ITEM_REGISTRY).filter(def => def.category === 'exclusive');
            expect(exclusive.length).toBeGreaterThan(600);
            for (const def of Object.values(ITEM_REGISTRY)) {
                expect(storagePoolFor(def.id) === 'exclusive', def.id).toBe(def.category === 'exclusive');
            }
            for (const def of exclusive) {
                // They work from the bag, so a grant still tries the bag first
                expect(storageFirst(def.id), def.id).toBe(false);
                expect(storageCost(def.id, 3), def.id).toBe(3);
            }
        });
    });

    describe('storageCost', () => {
        // The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
        useBagLimits(false);

        it('counts 22 Gravelerocks as one stack and 100 as two', () => {
            expect(storageCost('gravelerock', 22)).toBe(1);
            expect(storageCost('gravelerock', 100)).toBe(2);
        });

        it('counts every stackable throwable by the stack', () => {
            for (const id of ['geo_pebble', 'iron_thorn', 'silver_spike', 'golden_thorn']) {
                expect(storageCost(id, CAP), id).toBe(1);
                expect(storageCost(id, CAP + 1), id).toBe(2);
            }
        });

        it('counts berries, seeds and food by the stack, as the bag does (owner 2026-12-06)', () => {
            // 18 Apples were one bag slot and eighteen of Kangaskhan's
            expect(storageCost('apple_red', 18)).toBe(1);
            expect(storageCost('oran_berry', 22)).toBe(1);
            expect(storageCost('reviver_seed', 100)).toBe(2);
        });

        it('counts each copy of an item that does not stack: held items, TMs, boxes', () => {
            expect(storageCost('power_band', 3)).toBe(3);
            expect(storageCost('tm_dig', 2)).toBe(2);
            expect(storageCost(BOX, 4)).toBe(4);
        });

        it('counts the four vitamins by the stack, and only them of what does not stack elsewhere (owner 2026-12-27)', () => {
            const only = Object.keys(ITEM_REGISTRY).filter(stacksOnlyInStorage);
            expect(only.sort()).toEqual([...VITAMINS].sort());
            for (const id of only) {
                expect(storageCost(id, 1), id).toBe(1);
                expect(storageCost(id, CAP), id).toBe(1);
                expect(storageCost(id, CAP + 1), id).toBe(2);
                // The bag, and trades and setting out with it, still count each copy
                expect(isStackable(id), id).toBe(false);
                expect(stackCapFor(id), id).toBe(1);
                expect(slotsForQty(id, 20), id).toBe(20);
                expect(setOutExtras([{ itemId: id, qty: 20 }]), id).toEqual([]);
            }
        });

        it('costs every other item exactly its bag slots, in every pool', () => {
            for (const def of Object.values(ITEM_REGISTRY)) {
                if (stacksOnlyInStorage(def.id)) continue;
                for (const qty of [1, 2, CAP, CAP + 1]) {
                    expect(storageCost(def.id, qty), `${def.id} ×${qty}`).toBe(slotsForQty(def.id, qty));
                }
                expect(storageCost(def.id, CAP), def.id).toBe(isStackable(def.id) ? 1 : CAP);
            }
        });

        it('counts home and shelf items in stacks: a pile of up to 99 is one, a piece is one', () => {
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

        it('sums each pool in stacks and leaves locked copies out', () => {
            expect(poolUsage(rows, 'kangaskhan')).toBe(1 + 2);
            expect(poolUsage(rows, 'home')).toBe(2);
            expect(poolUsage(rows, 'materials')).toBe(2);
        });

        it('lays the stacks out from the item total, not row by row', () => {
            const split = [
                { itemId: 'wood', qty: 30 },
                { itemId: 'wood', qty: 30 },
            ];
            expect(poolUsage(split, 'materials')).toBe(1);
        });
    });

    describe('materialShelfCap', () => {
        it('is one flat, high number: above every home tier\'s limit at the campsite', () => {
            expect(materialShelfCap()).toBe(BALANCE.materialShelfStacks);
            expect(BALANCE.materialShelfStacks).toBe(999);
            expect(materialShelfCap()).toBeGreaterThan(homeStorageCap(undefined));
        });
    });

    describe('exclusiveShelfCap', () => {
        const exclusive = Object.values(ITEM_REGISTRY).filter(def => def.category === 'exclusive').map(def => def.id);

        it('holds two of every exclusive item at least', () => {
            expect(exclusiveShelfCap()).toBe(BALANCE.exclusiveShelfSpaces);
            expect(exclusiveShelfCap()).toBeGreaterThanOrEqual(exclusive.length * 2);
        });

        it('a shelf with all of them is a small part of the rows and the body a save may send', () => {
            const each = Math.floor(exclusiveShelfCap() / exclusive.length);
            const rows = exclusive.map(itemId => ({ itemId, qty: each, lockedQty: 99 }));
            // One row per item id, so the limit and the copies never add one
            expect(rows.length * 4).toBeLessThanOrEqual(SAVE_LIMITS.storageMax);
            expect(serializedSaveBytes(rows)).toBeLessThan(SAVE_LIMITS.maxBodyBytes * 0.02);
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
        const caps = { kangaskhan: 10, home: 3, materials: 3, exclusive: 3 };

        it('gives the room in a partial throwable stack for free', () => {
            // 9 Power Bands + one Gravelerock stack of 22 = the whole limit of 10
            const rows = [
                { itemId: 'power_band', qty: 9 },
                { itemId: 'gravelerock', qty: 22 },
            ];
            expect(poolUsage(rows, 'kangaskhan')).toBe(10);
            expect(storageRoomFor(rows, 'gravelerock', caps)).toBe(CAP - 22);
            expect(storageRoomFor(rows, 'power_band', caps)).toBe(0);
            // A free unit of the limit is a whole stack more
            const roomier = { kangaskhan: 11, home: 3, materials: 3, exclusive: 3 };
            expect(storageRoomFor(rows, 'gravelerock', roomier)).toBe(CAP - 22 + CAP);
            expect(storageRoomFor(rows, 'power_band', roomier)).toBe(1);
        });

        it('opens a new stack per free unit when the pile is a full stack', () => {
            const rows = [{ itemId: 'gravelerock', qty: CAP }];
            expect(storageRoomFor(rows, 'gravelerock', caps)).toBe(9 * CAP);
        });

        it('gives nothing in a pool already over its limit', () => {
            const rows = [
                { itemId: 'power_band', qty: 10 },
                { itemId: 'gravelerock', qty: 22 },
            ];
            expect(storageRoomFor(rows, 'gravelerock', caps)).toBe(0);
        });

        it('measures each item against its own pool', () => {
            const rows = [
                { itemId: 'power_band', qty: 10 },
                { itemId: 'wood', qty: 50 },
                { itemId: FURNITURE, qty: 1 },
            ];
            expect(storageRoomFor(rows, 'power_band', caps)).toBe(0);
            // 49 into the wood pile, then two free shelf stacks
            expect(storageRoomFor(rows, 'wood', caps)).toBe(49 + 2 * CAP);
            expect(storageRoomFor(rows, FURNITURE, caps)).toBe(2);
        });

        it('keeps the shelf and home apart: a full home still takes wood, a full shelf a chair', () => {
            const fullHome = [{ itemId: FURNITURE, qty: 3 }];
            expect(storageRoomFor(fullHome, FURNITURE, caps)).toBe(0);
            expect(storageRoomFor(fullHome, 'wood', caps)).toBe(3 * CAP);
            const fullShelf = [{ itemId: 'wood', qty: 3 * CAP }];
            expect(storageRoomFor(fullShelf, 'wood', caps)).toBe(0);
            expect(storageRoomFor(fullShelf, 'stone', caps)).toBe(0);
            expect(storageRoomFor(fullShelf, FURNITURE, caps)).toBe(3);
        });
    });

    describe('planPoolDeposit', () => {
        it('fills each pool on its own, and a full one does not stop the other', () => {
            const caps = { kangaskhan: 5, home: 1, materials: 2, exclusive: 2 };
            const stored = [
                { itemId: 'wood', qty: CAP }, // one of two shelf stacks
                { itemId: FURNITURE, qty: 1 }, // home's only one
            ];
            const bag = [
                { itemId: 'wood', qty: 120 },
                { itemId: 'power_band', qty: 4 },
                { itemId: FURNITURE, qty: 1 },
                { itemId: 'gravelerock', qty: 30 },
                { itemId: 'reviver_seed', qty: 3, stickyQty: 1 },
            ];
            const plan = planPoolDeposit(bag, stored, caps);
            expect(plan.moves).toEqual([
                // Wood takes the last shelf stack; the full home does not stop it
                { itemId: 'wood', qty: CAP },
                { itemId: 'power_band', qty: 4 },
                // Gravelerocks take the last Kangaskhan unit as one stack
                { itemId: 'gravelerock', qty: 30 },
            ]);
            expect(plan.leftover).toEqual({ materials: 120 - CAP, home: 1, kangaskhan: 2, exclusive: 0 });
            expect(plan.sticky).toBe(1);
        });

        it('moves a pile as far as it fits and tops up a partial stack for free', () => {
            const caps = { kangaskhan: 3, home: 500, materials: 500, exclusive: 500 };
            const stored = [
                { itemId: 'gravelerock', qty: 90 },
                { itemId: 'power_band', qty: 2, lockedQty: 7 },
            ];
            // Storage is full (one Gravelerock stack + 2 Power Bands; locked ones
            // do not count), but the Gravelerock stack has 9 spare
            const bag = [
                { itemId: 'gravelerock', qty: 12 },
                { itemId: 'power_band', qty: 5 },
            ];
            const plan = planPoolDeposit(bag, stored, caps);
            expect(plan.moves).toEqual([{ itemId: 'gravelerock', qty: CAP - 90 }]);
            expect(plan.leftover).toEqual({ kangaskhan: 12 - (CAP - 90) + 5, home: 0, materials: 0, exclusive: 0 });
        });

        it('leaves stuck copies in the bag and moves nothing when none are loose', () => {
            const plan = planPoolDeposit(
                [{ itemId: 'power_band', qty: 3, stickyQty: 3 }],
                [],
                { kangaskhan: 64, home: 500, materials: 500, exclusive: 500 },
            );
            expect(plan).toEqual({ moves: [], leftover: { kangaskhan: 0, home: 0, materials: 0, exclusive: 0 }, sticky: 3, kept: 0 });
        });

        it('leaves a kept item whole, counted apart, and gives its room to the next pile', () => {
            const bag = [
                { itemId: 'power_band', qty: 3, stickyQty: 1 },
                { itemId: 'reviver_seed', qty: 2 },
                { itemId: 'gravelerock', qty: 30 },
            ];
            const caps = { kangaskhan: 2, home: 0, materials: 0, exclusive: 0 };
            expect(planPoolDeposit(bag, [], caps, new Set(['power_band', 'not_in_the_bag']))).toEqual({
                moves: [{ itemId: 'reviver_seed', qty: 2 }, { itemId: 'gravelerock', qty: 30 }],
                leftover: { kangaskhan: 0, home: 0, materials: 0, exclusive: 0 },
                sticky: 1,
                kept: 2,
            });
        });
    });

    describe('storageUsage', () => {
        it('counts each limit in its own unit, and the waiting copies apart', () => {
            const rows = [
                { itemId: 'oran_berry', qty: 10, lockedQty: 5 },
                { itemId: 'gravelerock', qty: 120 },
                { itemId: 'wood', qty: 150, lockedQty: 40 },
            ];
            expect(storageUsage(rows, { kangaskhan: 64, home: 500, materials: 999, exclusive: 999 })).toEqual({
                kangaskhan: { used: 1 + 2, cap: 64, locked: 5 },
                home: { used: 0, cap: 500, locked: 0 },
                materials: { used: 2, cap: 999, locked: 40 },
                exclusive: { used: 0, cap: 999, locked: 0 },
            });
        });
    });

    it('a vitamin fills its stack for free at the limit, and a whole-bag deposit takes it as one space', () => {
        const caps = { kangaskhan: 2, home: 0, materials: 0, exclusive: 0 };
        const full = [{ itemId: 'iron', qty: 20 }, { itemId: 'power_band', qty: 1 }];
        expect(storageUsage(full, caps).kangaskhan.used).toBe(2);
        expect(storageRoomFor(full, 'iron', caps)).toBe(CAP - 20);
        expect(storageRoomFor(full, 'zinc', caps)).toBe(0);
        const bag = [{ itemId: 'zinc', qty: 12 }, { itemId: 'iron', qty: 30 }, { itemId: 'power_band', qty: 1 }];
        expect(planPoolDeposit(bag, [], caps)).toEqual({
            moves: [{ itemId: 'zinc', qty: 12 }, { itemId: 'iron', qty: 30 }],
            leftover: { kangaskhan: 1, home: 0, materials: 0, exclusive: 0 },
            sticky: 0,
            kept: 0,
        });
    });

    describe('copiesFreeing', () => {
        it('frees a unit per copy for an item that does not stack', () => {
            expect(copiesFreeing('power_band', 10, 3)).toBe(3);
            expect(copiesFreeing('power_band', 2, 3)).toBe(2);
        });

        it('frees down to a whole number of stacks for a pile counted by stack', () => {
            expect(copiesFreeing('wood', CAP + 51, 1)).toBe(51);
            expect(copiesFreeing('wood', CAP + 51, 2)).toBe(CAP + 51);
            expect(copiesFreeing('wood', CAP, 1)).toBe(CAP);
            expect(copiesFreeing(FURNITURE, 4, 1)).toBe(1);
        });

        it('frees a whole stack of a vitamin, not one copy', () => {
            expect(copiesFreeing('iron', 20, 1)).toBe(20);
            expect(copiesFreeing('iron', CAP + 51, 1)).toBe(51);
        });

        it('frees nothing for nothing', () => {
            expect(copiesFreeing('wood', 0, 1)).toBe(0);
            expect(copiesFreeing('wood', 50, 0)).toBe(0);
        });
    });

    describe('balanceStorage', () => {
        const caps = { kangaskhan: 10, home: 2, materials: 2, exclusive: 2 };
        const owned = (rows: { itemId: string; qty: number; lockedQty?: number }[]) =>
            Object.fromEntries(rows.map(r => [r.itemId, r.qty + (r.lockedQty ?? 0)]));

        it('locks each limit\'s overflow by itemId and keeps every total', () => {
            const rows = [
                { itemId: 'tm_dig', qty: 6 },
                { itemId: 'power_band', qty: 8 },
                { itemId: 'wood', qty: 2 * CAP + 1 },
            ];
            const out = balanceStorage(rows, caps);
            // 14 against 10: power_band sorts first, so it gives up the 4
            expect(out).toEqual([
                { itemId: 'tm_dig', qty: 6, lockedQty: 0 },
                { itemId: 'power_band', qty: 4, lockedQty: 4 },
                { itemId: 'wood', qty: 2 * CAP, lockedQty: 1 },
            ]);
            expect(owned(out)).toEqual(owned(rows));
        });

        it('promotes waiting copies into each limit\'s room, partial stacks first-come', () => {
            const rows = [
                { itemId: 'power_band', qty: 4, lockedQty: 20 },
                { itemId: 'wood', qty: 50, lockedQty: CAP * 3 },
            ];
            const out = balanceStorage(rows, caps);
            expect(out).toEqual([
                { itemId: 'power_band', qty: 10, lockedQty: 14 },
                { itemId: 'wood', qty: 2 * CAP, lockedQty: CAP * 3 + 50 - 2 * CAP },
            ]);
            expect(owned(out)).toEqual(owned(rows));
        });

        it('lets waiting vitamins in once the pile is one space, every copy kept', () => {
            // As a save from before the rule: 10 spaces of single Irons, 30 waiting
            const rows = [
                { itemId: 'iron', qty: 10, lockedQty: 30 },
                { itemId: 'zinc', qty: 0, lockedQty: CAP + 5 },
            ];
            const out = balanceStorage(rows, caps);
            expect(out).toEqual([
                { itemId: 'iron', qty: 40, lockedQty: 0 },
                { itemId: 'zinc', qty: CAP + 5, lockedQty: 0 },
            ]);
            expect(poolUsage(out, 'kangaskhan')).toBe(3);
            expect(owned(out)).toEqual(owned(rows));
            expect(balanceStorage(out, caps)).toEqual(out);
        });

        it('tops up a stored vitamin at the limit, and keeps the rest waiting', () => {
            const rows = [
                { itemId: 'iron', qty: 90, lockedQty: 20 },
                { itemId: 'power_band', qty: 9 },
            ];
            expect(balanceStorage(rows, caps)).toEqual([
                { itemId: 'iron', qty: CAP, lockedQty: 11 },
                { itemId: 'power_band', qty: 9, lockedQty: 0 },
            ]);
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

        it('fills a pool exactly from a save with every item waiting, each row as storageRoomFor would', () => {
            const rows = Object.keys(ITEM_REGISTRY).map((itemId, i) => ({ itemId, qty: i % 3, lockedQty: (i * 7) % 130 }));
            const roomy = { kangaskhan: 1000, home: 500, materials: 20, exclusive: 20 };
            const out = balanceStorage(rows, roomy);
            expect(owned(out)).toEqual(owned(rows));
            for (const pool of STORAGE_POOLS) expect(poolUsage(out, pool)).toBe(roomy[pool]);
            // Nothing that still waits has room left for it
            for (const row of out) if (row.lockedQty > 0) expect(storageRoomFor(out, row.itemId, roomy)).toBe(0);
            expect(balanceStorage(out, roomy)).toEqual(out);
        });
    });
});


describe('storage UI views keep the capacity pools intact', () => {
    it('uses real categories for dungeon, held, material, tool, furniture and garden rows', () => {
        for (const [id, kind, pool] of [
            ['oran_berry', 'dungeon', 'kangaskhan'],
            ['power_band', 'held', 'kangaskhan'],
            ['joy_globe', 'exclusive', 'exclusive'],
            ['wood', 'materials', 'materials'],
            ['wood', 'crafting', 'materials'],
            ['chisel', 'crafting', 'home'],
            ['stump_chair', 'furniture', 'home'],
            ['garden_sunflower', 'furniture', 'home'],
            ['watering_can', 'furniture', 'home'],
        ] as const) {
            expect(ITEM_REGISTRY[id], id).toBeDefined();
            expect(matchesStorageKind(id, kind), id).toBe(true);
            expect(matchesStorageKind(id, 'all'), id).toBe(true);
            expect(matchesStorageKind(id, 'base'), id).toBe(HOME_CHEST_POOLS.includes(pool));
            expect(storagePoolFor(id), id).toBe(pool);
        }
        expect(matchesStorageKind('wood', 'dungeon')).toBe(false);
        expect(matchesStorageKind('chisel', 'furniture')).toBe(false);
        expect(matchesStorageKind('stump_chair', 'crafting')).toBe(false);
        expect(matchesStorageKind('chisel', 'materials')).toBe(false);
        expect(matchesStorageKind('reviver_seed', 'materials')).toBe(false);
        expect(matchesStorageKind('power_band', 'dungeon')).toBe(false);
        expect(matchesStorageKind('joy_globe', 'dungeon')).toBe(false);
        expect(matchesStorageKind('joy_globe', 'held')).toBe(false);
        expect(matchesStorageKind('power_band', 'exclusive')).toBe(false);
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
        expect(storageUsage(rows, { kangaskhan: 200, home: 500, materials: 999, exclusive: 999 })).toEqual({
            kangaskhan: { used: 1, cap: 200, locked: 0 },
            home: { used: 0, cap: 500, locked: 0 },
            materials: { used: 1, cap: 999, locked: 0 },
            exclusive: { used: 0, cap: 999, locked: 0 },
        });
        expect(storagePoolsForKind('crafting')).toEqual(['kangaskhan', 'home', 'materials']);
        expect(storagePoolsForKind('materials')).toEqual(['materials']);
        expect(storagePoolsForKind('base')).toEqual(['home', 'materials']);
        expect(storagePoolsForKind('furniture')).toEqual(['home']);
    });

    it('counts every view\'s rows toward a limit that view counts', () => {
        for (const kind of Object.keys(STORAGE_KIND_KEYS) as StorageKind[]) {
            for (const def of Object.values(ITEM_REGISTRY)) {
                if (!matchesStorageKind(def.id, kind)) continue;
                expect(storagePoolsForKind(kind), `${kind}: ${def.id}`).toContain(storagePoolFor(def.id));
            }
        }
    });

    it('offers every view at a door, and every limit a view that counts it alone', () => {
        const offered = new Set([...KANGASKHAN_KINDS, ...HOME_CHEST_KINDS]);
        expect([...offered].sort()).toEqual(Object.keys(STORAGE_KIND_KEYS).sort());
        for (const pool of STORAGE_POOLS) {
            const own = KANGASKHAN_KINDS.filter(kind => storagePoolsForKind(kind).join() === pool);
            expect(own.length, pool).toBeGreaterThan(0);
        }
    });

    it('names a counter for every limit, each key in the English pack', () => {
        const en = EN as Record<string, unknown>;
        const read = (key: string): unknown =>
            key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
        for (const pool of STORAGE_POOLS) {
            expect(typeof read(STORAGE_COUNTER_KEYS[pool].label), pool).toBe('string');
            expect(typeof read(STORAGE_COUNTER_KEYS[pool].aria), pool).toBe('string');
        }
        for (const key of Object.values(STORAGE_KIND_KEYS)) expect(typeof read(key), key).toBe('string');
    });
});
