import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { mulberry32 } from '@singularity/pmd-contracts';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { isStackable, slotsUsed } from '../../../shared/lib/items/item-stacking';
import { runItemRows } from '../../../shared/lib/items/run-item-rows';
import { seedGameplayRng } from '../../../shared/lib/util/rng';
import { dropFloorGains, carriedItemCounts } from '../lib/floor-gains';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { carryBagIntoRun, restoredRunBag, stockDojoBag, type ParkedBagRow } from './carry-bag';

/**
 * No copy leaves an over-limit bag except by the player's hand (doc 103 §7,
 * §8). `mergeLooseStacks` used to cut every pile to the cap after each use:
 * with the cap at 5, using one of 99 Reviver Seeds left 5.
 *
 * The run store is driven through long random mixes of what a run does to its
 * bag, against a ledger kept beside it, with the limits on and off.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;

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
            const before = held(store, itemKey);
            const room = store.hasRoomFor(itemKey, count);
            expect(store.addToInventory(itemKey, count)).toBe(room);
            if (!room) return;
            book(itemKey, count);
            const limit = bagLimitFor(itemKey);
            if (limitsOn && limit !== undefined) expect(before + count).toBeLessThanOrEqual(limit);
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
        if (!limitsOn) {
            expect(store.inventory().every(s => s.count <= BALANCE.itemStackCap), at).toBe(true);
            continue;
        }
        // One slot for an item's loose copies, one for its stuck ones
        const piles = store.inventory().filter(s => isStackable(s.itemKey)).map(s => `${s.itemKey} ${s.sticky === true}`);
        expect(new Set(piles).size, at).toBe(piles.length);
    }
    return done;
}

describe.each([true, false])('an over-limit bag loses only what the player spent (bag limits %s)', limitsOn => {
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

    it('using one of 99 Reviver Seeds leaves 98', () => {
        resume(store, [{ itemKey: SEED, count: 99 }]);
        store.removeFromInventory(SEED, 1);
        expect(store.inventory()).toEqual([{ itemKey: SEED, count: 98 }]);
        expect(store.addToInventory(SEED, 1)).toBe(false);
    });

    it('resumes a hoard as one slot an item, and takes no more until it is under', () => {
        resume(store, [{ itemKey: SEED, count: 99 }, { itemKey: SEED, count: 12 }]);
        expect(store.inventory()).toEqual([{ itemKey: SEED, count: 111 }]);
        expect(store.inventorySlots()).toBe(1);
        store.removeFromInventory(SEED, 111 - LIMIT);
        expect(store.hasRoomFor(SEED)).toBe(false);
        store.removeFromInventory(SEED, 1);
        expect(store.hasRoomFor(SEED)).toBe(true);
    });

    it('takes a quest item and spoiled food at the limit', () => {
        const grimy = bagLimitFor('grimy_food')!;
        store.addToInventory(SEED, LIMIT);
        store.addToInventory('grimy_food', grimy);
        store.addToInventory('apple_red', 1);
        store.receiveMissionItem(SEED, 1);
        store.convertRandomItem('grimy_food', key => key === 'apple_red');
        expect(store.inventory()).toEqual([
            { itemKey: SEED, count: LIMIT + 1 },
            { itemKey: 'grimy_food', count: grimy + 1 },
        ]);
    });

    it('a second pile glued down joins the first, and a Cleanse Orb frees them into one', () => {
        store.addToInventory('oran_berry', 5);
        store.makeInventorySlotSticky(0);
        store.addToInventory('oran_berry', 6);
        store.makeInventorySlotSticky(1);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 11, sticky: true }]);
        store.addToInventory('oran_berry', 2);
        expect(store.cleanseStickyItems()).toBe(1);
        expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 13 }]);
    });

    it('carries a home pile in up to the limit, and the rest never leaves home', async () => {
        const home = new Map([[SEED, 99], ['power_band', 2]]);
        const save = {
            getBag: async () => [...home].map(([itemId, qty]) => ({ itemId, qty, stickyQty: 0 })),
            removeFromBag: async (itemId: string, qty: number) => {
                home.set(itemId, home.get(itemId)! - qty);
                return true;
            },
        };
        resume(store, [{ itemKey: SEED, count: LIMIT - 3 }]);
        const moved = await carryBagIntoRun(save, store, true);
        expect(moved).toEqual([{ itemId: SEED, qty: 3, stickyQty: 0 }, { itemId: 'power_band', qty: 2, stickyQty: 0 }]);
        expect(held(store, SEED)).toBe(LIMIT);
        expect(home.get(SEED)).toBe(96);
    });

    it('lends the open mat a copy of the home bag, up to the limit', async () => {
        const save = { getBag: async () => [{ itemId: SEED, qty: 99, stickyQty: 0 }] };
        await stockDojoBag(save, store, { dojoUsesBag: () => true, dojoArenaRules: () => ({ kit: [] }) });
        expect(store.inventory()).toEqual([{ itemKey: SEED, count: LIMIT }]);
    });
});
