import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DatabaseService, type PmdTownRecords } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { SaveService } from '../../../core/services/save/save.service';
import { CARRIED_EGG } from '../../../core/services/town-ledger/carried-egg';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import type { PmdEgg } from '../../../shared/lib/records/egg-records';
import { EggService, provideCarriedEgg } from './egg.service';

/**
 * The egg service over the real save layer (`SaveService`'s bag and its
 * serialized town-records mutation): the bag's `egg` row and the `eggs`
 * record kept in step (doc 91 §3.4, §8).
 */

const NOW = '2026-12-14T15:00:00Z';
const NOW_MS = Date.parse(NOW);
const NEW_EGG = { id: 'mission:d1:egg', species: 'Pichu', gender: 'M' as const, floor: 3 };

const WAITING: PmdEgg = {
    ...NEW_EGG,
    receivedAt: NOW_MS - 1_000,
    place: 'bag',
    steps: 20,
    state: 'waiting',
    rosterId: null,
    itemId: null,
    hatchedAt: null,
};

function setup(seed: { eggs?: PmdEgg[]; bag?: { itemId: string; qty: number }[]; runEgg?: boolean; trusted?: boolean } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: seed.bag ?? [],
        runStates: seed.runEgg
            ? [{ id: 'tiny-woods', dungeonId: 'tiny-woods', status: 'active', updatedAt: '2026-12-14T00:00:00Z', inventory: [{ itemKey: EGG_ITEM_ID, count: 1 }] }]
            : [],
        townRecords: [
            {
                id: 'main',
                pendingRegistrations: [],
                pendingReleases: [],
                pendingRunReports: [],
                pendingPrizes: [],
                collectedIds: [],
                updatedAt: '',
                ...(seed.eggs ? { eggs: { v: 1, eggs: seed.eggs } } : {}),
            },
        ],
    });
    const trusted = signal(seed.trusted ?? true);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: ServerClock, useValue: { now: () => new Date(NOW), trusted } },
            provideCarriedEgg(),
        ],
    });
    const c = fake.collections;
    return {
        eggs: TestBed.inject(EggService),
        save: TestBed.inject(SaveService),
        trusted,
        stored: () => (c.pmdTownRecords.rows[0] as unknown as PmdTownRecords).eggs,
        bagEggs: () => (c.pmdBag.rows as { itemId: string; qty: number }[]).find(row => row.itemId === EGG_ITEM_ID)?.qty ?? 0,
    };
}

/** A bag with every slot the rank allows taken by something else. */
async function fullBag(): Promise<{ itemId: string; qty: number }[]> {
    const h = setup();
    const cap = await h.save.getBagCap();
    return ['oran_berry', 'apple_red', 'pecha_berry', 'sitrus_berry', 'big_apple', 'lum_berry', 'gravelerock', 'iron_thorn',
        'silver_spike', 'geo_pebble', 'stick', 'escape_orb', 'blast_seed', 'sleep_seed', 'reviver_seed', 'elixir',
        'max_elixir', 'petrify_orb', 'wonder_orb', 'grimy_food', 'nectar', 'wonder_gummi', 'meal_box', 'berry_snack',
        'corsola_twig', 'cacnea_spike', 'golden_thorn', 'huge_apple', 'golden_apple', 'rainbow_gummi']
        .slice(0, cap)
        .map(itemId => ({ itemId, qty: 1 }));
}

describe('EggService.receive (doc 91 §3.4)', () => {
    it('puts a new Egg in the bag with its record, stamped with the trusted server instant', async () => {
        const h = setup();
        expect(await h.eggs.receive(NEW_EGG)).toBe('bag');
        expect(h.bagEggs()).toBe(1);
        expect(await h.eggs.waiting()).toEqual({ ...WAITING, receivedAt: NOW_MS, steps: 0 });
        expect(h.stored()?.eggs).toEqual([{ ...WAITING, receivedAt: NOW_MS, steps: 0 }]);
    });

    it('sends it to the Eggs tab when the bag has no room', async () => {
        const bag = await fullBag();
        const h = setup({ bag });
        expect(await h.eggs.receive(NEW_EGG)).toBe('storage');
        expect(h.bagEggs()).toBe(0);
        expect(await h.eggs.waiting()).toMatchObject({ id: NEW_EGG.id, place: 'storage' });
    });

    it('leaves the arrival unstamped on an untrusted clock, and stamps it once trusted (§2.1)', async () => {
        const h = setup({ trusted: false });
        await h.eggs.receive(NEW_EGG);
        expect((await h.eggs.waiting())?.receivedAt).toBeNull();
        expect((await h.eggs.stampArrival())?.receivedAt).toBeNull();
        h.trusted.set(true);
        expect((await h.eggs.stampArrival())?.receivedAt).toBe(NOW_MS);
    });

    it('refuses a second Egg while one waits, and a grant received before', async () => {
        const h = setup({ eggs: [WAITING], bag: [{ itemId: EGG_ITEM_ID, qty: 1 }] });
        expect(await h.eggs.receive({ ...NEW_EGG, id: 'mission:d2:egg' })).toBe('holding');
        expect(await h.eggs.receive(NEW_EGG)).toBe('duplicate');
        expect(h.bagEggs()).toBe(1);
    });

    it('adopts an inert egg item already in the bag rather than adding a second', async () => {
        const h = setup({ bag: [{ itemId: EGG_ITEM_ID, qty: 1 }] });
        expect(await h.eggs.receive(NEW_EGG)).toBe('bag');
        expect(h.bagEggs()).toBe(1);
        expect((await h.eggs.waiting())?.place).toBe('bag');
    });

    it('takes a new Egg once the last one was lost to a collapse (record in the bag, no item carried, §2.4 Q1 B)', async () => {
        const h = setup({ eggs: [WAITING] });
        expect(await h.eggs.waiting()).toBeNull();
        expect(await h.eggs.receive({ ...NEW_EGG, id: 'mission:d2:egg' })).toBe('bag');
        expect(h.stored()?.eggs.map(egg => egg.id)).toEqual(['mission:d2:egg']);
    });

    it('keeps the Egg a frozen run carries through a rescue, steps and arrival whole (§2.4)', async () => {
        const h = setup({ eggs: [WAITING], runEgg: true });
        expect(await h.eggs.waiting()).toEqual(WAITING);
        expect(await h.eggs.walking('run')).toEqual({ id: WAITING.id, steps: WAITING.steps, goal: BALANCE.eggs.hatchSteps });
    });

    it('counts an Egg in a parked run\'s bag as held', async () => {
        const h = setup({ eggs: [WAITING], runEgg: true });
        expect((await h.eggs.waiting())?.id).toBe(WAITING.id);
        expect(await h.eggs.receive({ ...NEW_EGG, id: 'mission:d2:egg' })).toBe('holding');
    });
});

describe('EggService: Take along and Leave here (§3.4)', () => {
    it('leaves the bag Egg in the Eggs tab, then takes it along again', async () => {
        const h = setup({ eggs: [WAITING], bag: [{ itemId: EGG_ITEM_ID, qty: 1 }] });
        expect(await h.eggs.leaveHere()).toBe(true);
        expect(h.bagEggs()).toBe(0);
        expect(await h.eggs.waiting()).toEqual({ ...WAITING, place: 'storage' });

        expect(await h.eggs.takeAlong()).toBe('bag');
        expect(h.bagEggs()).toBe(1);
        expect(await h.eggs.waiting()).toEqual(WAITING);
    });

    it('takes nothing along into a full bag', async () => {
        const bag = await fullBag();
        const h = setup({ eggs: [{ ...WAITING, place: 'storage' }], bag });
        expect(await h.eggs.takeAlong()).toBe('full');
        expect((await h.eggs.waiting())?.place).toBe('storage');
    });

    it('has nothing to move with no Egg, or with the Egg already where asked', async () => {
        const none = setup();
        expect(await none.eggs.takeAlong()).toBe('none');
        expect(await none.eggs.leaveHere()).toBe(false);
        const inBag = setup({ eggs: [WAITING], bag: [{ itemId: EGG_ITEM_ID, qty: 1 }] });
        expect(await inBag.eggs.takeAlong()).toBe('none');
    });

    it('does not leave behind an Egg a parked run carries', async () => {
        const h = setup({ eggs: [WAITING], runEgg: true });
        expect(await h.eggs.leaveHere()).toBe(false);
        expect((await h.eggs.waiting())?.place).toBe('bag');
    });
});

describe('CARRIED_EGG, the dungeon\'s door (§2.2)', () => {
    it('is the egg service', () => {
        setup();
        expect(TestBed.inject(CARRIED_EGG)).toBe(TestBed.inject(EggService));
    });

    it('reports the waiting Egg\'s walk and adds steps up to the goal', async () => {
        const h = setup({ eggs: [WAITING], runEgg: true });
        const walk = TestBed.inject(CARRIED_EGG);
        expect(await walk.walking('run')).toEqual({ id: WAITING.id, steps: 20, goal: BALANCE.eggs.hatchSteps });
        expect(await walk.addSteps(WAITING.id, 30)).toBe(50);
        expect(await walk.addSteps(WAITING.id, 10_000)).toBe(BALANCE.eggs.hatchSteps);
        expect(h.stored()?.eggs[0].steps).toBe(BALANCE.eggs.hatchSteps);
    });

    it('adds nothing for another Egg, and has no walk with no Egg', async () => {
        const h = setup({ eggs: [WAITING], runEgg: true });
        expect(await h.eggs.addSteps('mission:other:egg', 5)).toBeNull();
        expect((await h.eggs.waiting())?.steps).toBe(20);
        expect(await setup().eggs.walking('run')).toBeNull();
    });

    it('walks the Egg in the town bag for a run that left the bag there (doc 87 §10.2)', async () => {
        const h = setup({ eggs: [WAITING], bag: [{ itemId: EGG_ITEM_ID, qty: 1 }] });
        expect(await h.eggs.walking('town')).toEqual({ id: WAITING.id, steps: 20, goal: BALANCE.eggs.hatchSteps });
        expect(await h.eggs.addSteps(WAITING.id, 10_000)).toBe(BALANCE.eggs.hatchSteps);
        expect(h.stored()?.eggs[0]).toEqual({ ...WAITING, steps: BALANCE.eggs.hatchSteps });
    });

    it('walks no Egg from the Eggs tab or a parked run\'s bag as the town bag\'s', async () => {
        const stored = setup({ eggs: [{ ...WAITING, place: 'storage' }] });
        expect(await stored.eggs.walking('town')).toBeNull();
        expect(stored.stored()?.eggs[0]).toEqual({ ...WAITING, place: 'storage' });
        expect(await setup({ eggs: [WAITING], runEgg: true }).eggs.walking('town')).toBeNull();
        expect(await setup().eggs.walking('town')).toBeNull();
    });

    it('defaults to no Egg without the town\'s provider', async () => {
        TestBed.resetTestingModule();
        const walk = TestBed.inject(CARRIED_EGG);
        expect(await walk.walking('run')).toBeNull();
        expect(await walk.addSteps('x', 1)).toBeNull();
        expect(await walk.itemBindings()).toEqual([]);
    });

    it('names every egg item bound to its Pokémon, and no Egg without one (doc 91 §6)', async () => {
        const bound: PmdEgg = { ...WAITING, id: 'mission:d0:egg', state: 'hatched', rosterId: 'pichu-1', itemId: 'thundershard', hatchedAt: NOW_MS };
        const plain: PmdEgg = { ...bound, id: 'mission:d9:egg', rosterId: 'pichu-2', itemId: null };
        setup({ eggs: [WAITING, bound, plain], runEgg: true });
        expect(await TestBed.inject(CARRIED_EGG).itemBindings()).toEqual([{ itemId: 'thundershard', rosterId: 'pichu-1' }]);
    });
});
