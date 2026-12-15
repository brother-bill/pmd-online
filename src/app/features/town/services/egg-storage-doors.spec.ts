import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DatabaseService, type PmdTownRecords } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { SaveService } from '../../../core/services/save/save.service';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import type { PmdEgg } from '../../../shared/lib/records/egg-records';
import { EggService } from './egg.service';

/**
 * Every door into Kangaskhan's storage sends the Egg to the Eggs tab, never
 * into the item list (doc 91 §3.4, §8's "As built": the three doors EG-5
 * closes). The Eggs tab is the Egg's record (`place: 'storage'`); no storage
 * row is ever written for it, and none counts against a limit.
 */

const NOW = '2026-12-15T15:00:00Z';

const WAITING: PmdEgg = {
    id: 'mission:d1:egg',
    species: 'Pichu',
    gender: 'M',
    floor: 3,
    receivedAt: Date.parse(NOW) - 1_000,
    place: 'bag',
    steps: 40,
    state: 'waiting',
    rosterId: null,
    itemId: null,
    hatchedAt: null,
};

function setup(seed: { bag?: { itemId: string; qty: number }[]; storage?: { itemId: string; qty: number }[]; eggs?: PmdEgg[] } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        townRecords: [
            {
                id: 'main',
                pendingRegistrations: [],
                pendingReleases: [],
                pendingRunReports: [],
                pendingPrizes: [],
                collectedIds: [],
                updatedAt: '',
                eggs: { v: 1, eggs: seed.eggs ?? [WAITING] },
            },
        ],
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: ServerClock, useValue: { now: () => new Date(NOW), trusted: signal(true) } },
        ],
    });
    const c = fake.collections;
    return {
        eggs: TestBed.inject(EggService),
        save: TestBed.inject(SaveService),
        storageEggRows: () => (c.pmdStorage.rows as { itemId: string }[]).filter(row => row.itemId === EGG_ITEM_ID),
        storedPlace: () =>
            ((c.pmdTownRecords.rows[0] as unknown as PmdTownRecords).eggs as { eggs: PmdEgg[] }).eggs[0]?.place,
    };
}

/** A bag with every slot the rank allows taken by something else. */
async function fullBag(): Promise<{ itemId: string; qty: number }[]> {
    const cap = await setup().save.getBagCap();
    return ['oran_berry', 'apple_red', 'pecha_berry', 'sitrus_berry', 'big_apple', 'lum_berry', 'gravelerock', 'iron_thorn',
        'silver_spike', 'geo_pebble', 'stick', 'escape_orb', 'blast_seed', 'sleep_seed', 'reviver_seed', 'elixir',
        'max_elixir', 'petrify_orb', 'wonder_orb', 'grimy_food', 'nectar', 'wonder_gummi', 'meal_box', 'berry_snack',
        'corsola_twig', 'cacnea_spike', 'golden_thorn', 'huge_apple', 'golden_apple', 'rainbow_gummi']
        .slice(0, cap)
        .map(itemId => ({ itemId, qty: 1 }));
}

describe("the Egg at Kangaskhan's doors (doc 91 §3.4)", () => {
    it('a single deposit refuses the Egg: it leaves by Leave here only', async () => {
        const h = setup({ bag: [{ itemId: EGG_ITEM_ID, qty: 1 }] });
        expect(await h.save.depositToStorage(EGG_ITEM_ID, 1)).toBe(false);
        expect(await h.save.getBag()).toEqual([{ itemId: EGG_ITEM_ID, qty: 1, stickyQty: 0 }]);
        expect(h.storageEggRows()).toEqual([]);
        expect((await h.eggs.waiting())?.place).toBe('bag');
    });

    it('"Deposit whole bag" leaves the Egg in the bag', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 5 }, { itemId: EGG_ITEM_ID, qty: 1 }] });
        const plan = await h.save.depositBagToStorage();
        expect(plan.moves).toEqual([{ itemId: 'oran_berry', qty: 5 }]);
        expect(await h.save.getBag()).toEqual([{ itemId: EGG_ITEM_ID, qty: 1, stickyQty: 0 }]);
        expect(h.storageEggRows()).toEqual([]);
    });

    it("a run's bag banked home sends the Egg to the Eggs tab, not the item list", async () => {
        const h = setup();
        await h.save.bankToStorage(EGG_ITEM_ID, 1);
        expect(h.storageEggRows()).toEqual([]);
        expect(h.storedPlace()).toBe('storage');
        expect(await h.eggs.waiting()).toMatchObject({ id: WAITING.id, place: 'storage', steps: 40 });
        expect((await h.save.getStorageUsage()).kangaskhan.used).toBe(0);
    });

    it('a grant into storage does the same, and always has room', async () => {
        const h = setup();
        expect(await h.save.storeGranted(EGG_ITEM_ID, 1)).toBe(true);
        expect(h.storageEggRows()).toEqual([]);
        expect((await h.eggs.waiting())?.place).toBe('storage');
    });

    it('a run coming home to a full bag keeps its Egg in the Eggs tab', async () => {
        const bag = await fullBag();
        const h = setup({ bag });
        const split = await h.save.returnLootToBag([{ itemId: EGG_ITEM_ID, qty: 1 }], 'run-1');
        expect(split.toStorage).toEqual([{ itemId: EGG_ITEM_ID, qty: 1 }]);
        expect(split.owed).toEqual([]);
        expect(h.storageEggRows()).toEqual([]);
        expect((await h.eggs.waiting())?.place).toBe('storage');
        // …and with a slot made, Take along brings it back.
        await h.save.removeFromBag('oran_berry', 1);
        expect(await h.eggs.takeAlong()).toBe('bag');
    });

    it('a run coming home with room puts the Egg back in the bag', async () => {
        const h = setup();
        const split = await h.save.returnLootToBag([{ itemId: EGG_ITEM_ID, qty: 1 }], 'run-1');
        expect(split.toBag).toEqual([{ itemId: EGG_ITEM_ID, qty: 1 }]);
        expect((await h.eggs.waiting())?.place).toBe('bag');
    });

    it('an Egg row a door missed is listed nowhere and counts against no limit', async () => {
        const h = setup({ storage: [{ itemId: EGG_ITEM_ID, qty: 1 }, { itemId: 'oran_berry', qty: 3 }] });
        expect((await h.save.getStorage()).map(row => row.itemId)).toEqual(['oran_berry']);
        expect((await h.save.getStorageUsage()).kangaskhan.used).toBe(1);
    });
});
