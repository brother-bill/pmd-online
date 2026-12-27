import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { mulberry32 } from '@singularity/pmd-contracts';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { bagSlotDepth, slotsUsed } from '../../../shared/lib/items/item-stacking';
import { runItemRows } from '../../../shared/lib/items/run-item-rows';
import { seedGameplayRng } from '../../../shared/lib/util/rng';
import { dropFloorGains, carriedItemCounts } from '../lib/floor-gains';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { carryBagIntoRun, restoredRunBag, stockDojoBag, type ParkedBagRow } from './carry-bag';

/**
 * No copy leaves a bag from before the bag limits except by the player's hand
 * (doc 104 §7, §8), though its stacks need far more slots than it has.
 * `mergeLooseStacks` used to cut every pile to the cap after each use: with the
 * cap at 5, using one of 99 Reviver Seeds left 5.
 *
 * The run store is driven through long random mixes of what a run does to its
 * bag, against a ledger kept beside it, with the limits on and off.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const BERRIES = bagLimitFor('oran_berry')!;

/** A bag parked before the limits: far over them, split 99 to a slot, some of it stuck. */
const HOARD: readonly ParkedBagRow[] = [
    { itemKey: SEED, count: 99 },
    { itemKey: SEED, count: 99 },
    { itemKey: SEED, count: 7, sticky: true },
    { itemKey: 'oran_berry', count: 99 },
    { itemKey: 'oran_berry', count: 21 },
    { itemKey: 'apple_red', count: 60 },
    { itemKey: 'grimy_food', count: 40 },
    { itemKey: 'gravelerock', count: 99 },
    { itemKey: 'escape_orb', count: 2 },
    { itemKey: 'power_band', count: 1 },
    { itemKey: 'power_band', count: 1 },
];
const PICKUPS = [SEED, 'oran_berry', 'apple_red', 'grimy_food', 'gravelerock', 'escape_orb', 'power_band', 'sitrus_berry'];

function freshStore(cap: number) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(cap);
    return store;
}

type Store = ReturnType<typeof freshStore>;

function resume(store: Store, rows: readonly ParkedBagRow[]): void {
    store.resumeRunState(3, 80, restoredRunBag(rows));
}

const held = (store: Store, itemKey: string): number =>
    carriedItemCounts(store.inventory(), [])[itemKey] ?? 0;

/** One random run over the hoard. Every step checks the whole bag against the ledger. */
function play(seed: number, limitsOn: boolean, steps: number): Set<string> {
    seedGameplayRng(seed);
    const roll = mulberry32(seed);
    const int = (n: number): number => Math.floor(roll() * n);
    const store = freshStore(16);
    resume(store, HOARD);
    const ledger = new Map(Object.entries(carriedItemCounts(HOARD, [])));
    const book = (itemKey: string, by: number): void => {
        ledger.set(itemKey, (ledger.get(itemKey) ?? 0) + by);
    };
    const looseIndex = (): number => {
        const at = store.inventory().flatMap((slot, i) => (slot.sticky ? [] : [i]));
        return at.length === 0 ? -1 : at[int(at.length)];
    };
    const done = new Set<string>();

    const actions: Record<string, () => void> = {
        use: () => {
            const index = looseIndex();
            if (index < 0) return;
            const { itemKey } = store.inventory()[index];
            if (int(2)) store.chooseStack(itemKey, index);
            expect(store.removeFromInventory(itemKey, 1)).toBe(1);
            book(itemKey, -1);
        },
        // A throw the floor host refused: the item left the bag and comes back
        'throw refused': () => {
            const index = looseIndex();
            if (index < 0) return;
            const { itemKey } = store.inventory()[index];
            store.removeFromInventory(itemKey, 1);
            expect(store.addToInventory(itemKey, 1, { returned: true })).toBe(true);
        },
        drop: () => {
            const index = looseIndex();
            if (index < 0) return;
            const dropped = store.removeInventorySlot(index)!;
            // One tile, and one party message: never more than a stack of 99
            expect(dropped.count).toBeLessThanOrEqual(BALANCE.itemStackCap);
            book(dropped.itemKey, -dropped.count);
        },
        // The full-bag swap whose pickup did not fit after all
        'swap undone': () => {
            const index = looseIndex();
            if (index < 0) return;
            const slot = store.removeInventorySlot(index)!;
            expect(store.addToInventory(slot.itemKey, slot.count, { returned: true })).toBe(true);
        },
        'pick up': () => {
            const itemKey = PICKUPS[int(PICKUPS.length)];
            const count = 1 + int(4);
            const over = store.inventorySlots() > store.bagCap();
            const room = store.hasRoomFor(itemKey, count);
            // Nothing new until the bag fits
            if (limitsOn && over) expect(room).toBe(false);
            expect(store.addToInventory(itemKey, count)).toBe(room);
            if (room) book(itemKey, count);
        },
        'quest item': () => {
            store.receiveMissionItem(SEED, 1);
            book(SEED, 1);
        },
        sort: () => void store.sortInventory(),
        'sticky trap': () => void store.makeRandomItemSticky(),
        cleanse: () => void store.cleanseStickyItems(),
        'grimy trap': () => {
            const spoiled = store.convertRandomItem('grimy_food', key => key === 'apple_red' || key === 'oran_berry');
            if (!spoiled) return;
            book(spoiled, -1);
            book('grimy_food', 1);
        },
        'quicksave and reload': () => {
            const arrival = carriedItemCounts(store.inventory(), []);
            const parked = dropFloorGains(arrival, store.inventory(), []).inventory
                .map(i => ({ itemKey: i.itemKey, count: i.count, sticky: i.sticky === true }));
            resume(store, parked);
        },
        // Rest, and resume from the server's copy of the run (rows of 99, nothing stuck)
        'resume elsewhere': () => {
            store.cleanseStickyItems();
            resume(store, runItemRows(store.inventory()).map(row => ({ itemKey: row.itemId, count: row.qty, sticky: false })));
        },
    };
    const names = Object.keys(actions);

    for (let step = 0; step < steps; step++) {
        const name = names[int(names.length)];
        actions[name]();
        done.add(name);
        const at = `seed ${seed}, step ${step}: ${name}`;
        const kept = [...ledger].filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b));
        const bag = Object.entries(carriedItemCounts(store.inventory(), [])).sort(([a], [b]) => a.localeCompare(b));
        expect(bag, at).toEqual(kept);
        expect(store.inventorySlots(), at).toBe(slotsUsed(store.inventory()));
        // Never a pile deeper than a slot, so slots and stacks are one count
        expect(store.inventory().every(s => s.count <= bagSlotDepth(s.itemKey)), at).toBe(true);
        expect(store.inventorySlots(), at).toBe(store.inventory().length);
    }
    return done;
}

describe.each([true, false])('a hoard loses only what the player spent (bag limits %s)', limitsOn => {
    useBagLimits(limitsOn);

    it('over any mix of use, throw, drop, sort, cleanse, park and resume', () => {
        const done = new Set<string>();
        for (let seed = 1; seed <= 40; seed++) for (const name of play(seed, limitsOn, 60)) done.add(name);
        expect(done.size).toBe(12);
    });
});

describe('bag limits on: the run bag', () => {
    useBagLimits(true);
    let store: Store;

    beforeEach(() => {
        store = freshStore(16);
    });

    it('using one of 99 Reviver Seeds leaves 98, in stacks of the limit', () => {
        resume(store, [{ itemKey: SEED, count: 99 }]);
        expect(store.inventory().map(stack => stack.count)).toEqual([...Array.from({ length: 9 }, () => LIMIT), 9]);
        store.removeFromInventory(SEED, 1);
        expect(held(store, SEED)).toBe(98);
    });

    it('resumes a hoard with every copy, and takes nothing new until its stacks fit', () => {
        resume(store, [{ itemKey: SEED, count: 99 }, { itemKey: SEED, count: 99 }, { itemKey: 'oran_berry', count: 3 }]);
        expect(held(store, SEED)).toBe(198);
        // 20 stacks of Seeds and one of Berries, in 16 slots
        expect(store.inventorySlots()).toBe(21);
        for (const itemKey of [SEED, 'oran_berry', 'power_band']) expect(store.addToInventory(itemKey, 1)).toBe(false);
        store.removeFromInventory(SEED, 198 - 15 * LIMIT);
        expect(store.inventorySlots()).toBe(16);
        // Full: a stack with room takes one, a new item has no slot
        expect(store.hasRoomFor('oran_berry')).toBe(true);
        expect(store.hasRoomFor('power_band')).toBe(false);
        store.removeFromInventory(SEED, LIMIT);
        expect(store.addToInventory('power_band', 1)).toBe(true);
    });

    it('a run parked when a stack was smaller comes back as it was, and its stacks fill to the size of today', () => {
        const old = BERRIES - 10;
        store.setBagCap(3);
        resume(store, [{ itemKey: 'oran_berry', count: old }, { itemKey: 'oran_berry', count: old }, { itemKey: 'oran_berry', count: 5 }]);
        expect(store.inventory().map(stack => stack.count)).toEqual([old, old, 5]);
        // Every slot is taken, and the old stacks still have room
        expect(store.addToInventory('oran_berry', 12)).toBe(true);
        expect(store.inventory().map(stack => stack.count)).toEqual([BERRIES, old + 2, 5]);
        // A use pours them together, which frees the slots the smaller stacks cost
        store.removeFromInventory('oran_berry', 1);
        expect(held(store, 'oran_berry')).toBe(2 * old + 16);
        expect(store.inventorySlots()).toBe(Math.ceil((2 * old + 16) / BERRIES));
        expect(store.addToInventory('power_band', 1)).toBe(true);
    });

    it('an item that left a bag over its slots goes back in it', () => {
        resume(store, [{ itemKey: SEED, count: 99 }, { itemKey: SEED, count: 99 }, { itemKey: 'power_band', count: 1 }]);
        store.removeFromInventory('power_band', 1);
        expect(store.addToInventory('power_band', 1)).toBe(false);
        expect(store.hasRoomFor('power_band', 1, { returned: true })).toBe(true);
        expect(store.addToInventory('power_band', 1, { returned: true })).toBe(true);
        expect(held(store, 'power_band')).toBe(1);
    });

    it('opens another stack for the next copy, and is full with no slot free', () => {
        store.setBagCap(3);
        expect(store.addToInventory(SEED, 2 * LIMIT + 3)).toBe(true);
        expect(store.inventory().map(stack => stack.count)).toEqual([LIMIT, LIMIT, 3]);
        expect(store.addToInventory('oran_berry', 1)).toBe(false);
        expect(store.addToInventory(SEED, LIMIT - 3)).toBe(true);
        expect(store.addToInventory(SEED, 1)).toBe(false);
    });

    it('takes a quest item and spoiled food into a full bag', () => {
        const grimy = bagLimitFor('grimy_food')!;
        store.setBagCap(3);
        store.addToInventory(SEED, LIMIT);
        store.addToInventory('grimy_food', grimy);
        store.addToInventory('apple_red', 2);
        store.receiveMissionItem(SEED, 1);
        store.convertRandomItem('grimy_food', key => key === 'apple_red');
        expect(held(store, SEED)).toBe(LIMIT + 1);
        expect(held(store, 'grimy_food')).toBe(grimy + 1);
        expect(store.inventorySlots()).toBe(5);
    });

    it('a Cleanse Orb frees stuck stacks into stacks of the limit', () => {
        store.addToInventory('oran_berry', BERRIES - 5);
        store.makeInventorySlotSticky(0);
        store.addToInventory('oran_berry', BERRIES - 5);
        store.makeInventorySlotSticky(1);
        store.addToInventory('oran_berry', 2);
        expect(store.inventorySlots()).toBe(3);
        expect(store.cleanseStickyItems()).toBe(2);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: BERRIES }, { itemKey: 'oran_berry', count: BERRIES - 8 }]);
    });

    it('tops the run up to one stack from home, and the rest never leaves home', async () => {
        const home = new Map([[SEED, 99], ['power_band', 2]]);
        const save = {
            getBag: async () => [...home].map(([itemId, qty]) => ({ itemId, qty, stickyQty: 0 })),
            removeFromBag: async (itemId: string, qty: number) => {
                home.set(itemId, home.get(itemId)! - qty);
                return true;
            },
        };
        store.setBagCap(3);
        resume(store, [{ itemKey: SEED, count: 4 }]);
        const moved = await carryBagIntoRun(save, store, true);
        // The Bands do not stack: both go in, as before
        expect(moved).toEqual([{ itemId: SEED, qty: LIMIT - 4, stickyQty: 0 }, { itemId: 'power_band', qty: 2, stickyQty: 0 }]);
        expect(held(store, SEED)).toBe(LIMIT);
        expect(home).toEqual(new Map([[SEED, 99 - (LIMIT - 4)], ['power_band', 0]]));
    });

    it('lends the open mat a copy of the home bag, in stacks of the limit', async () => {
        const save = { getBag: async () => [{ itemId: SEED, qty: 25, stickyQty: 0 }] };
        await stockDojoBag(save, store, { dojoUsesBag: () => true, dojoArenaRules: () => ({ kit: [] }) });
        expect(store.inventory().map(stack => stack.count)).toEqual([LIMIT, LIMIT, 5]);
    });
});
