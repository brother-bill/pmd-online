import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { addRxPlugin, createRxDatabase, randomToken } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { saveCollections, tutorialSkipCompletedFlag, tutorialSkipGrantId } from '../database/database.service';
import { localRows } from '../database/local-rows';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { TestBed } from '@angular/core/testing';
import { from } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../database/database.service';
import { DialogService } from '../dialog/dialog.service';
import { SaveService } from '../save/save.service';
import { PendingGrantStore } from './pending-grant.store';
import { ItemGrantService } from './item-grant.service';
import { fakeDatabaseService } from '../database/database.testing';
import type { PmdPendingGrant } from '../database/database.service';
import { rankForRp } from '../../../features/dungeon/lib/progression';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { stackCapFor } from '../../../shared/lib/items/item-stacking';
import { homeStorageCap, materialShelfCap } from '../../../shared/lib/items/storage-pools';

/**
 * The full-bag / full-storage dead end (owner playtest, 2026-09-12) and the
 * exactly-once rule that came with it.
 *
 * The dead end: run loot that over-fills storage spills to a withdraw-only
 * locked bin, but a reward the player CANNOT refuse — a mission prize inside
 * an unskippable cutscene — had nowhere to go and no way to make room. The
 * old answer was `addToBag` with the cap suppressed, which traded the dead
 * end for a bag quietly growing past its rank.
 *
 * The exactly-once rule: every pay-once bound in the save is recorded BEFORE
 * the item is credited (`status: 'claimed'`, the coin-flip row, `markCleared`),
 * so a reload in the gap lost the reward with the ledger insisting it had been
 * paid. The grant is now its own durable record, which is what the reload
 * tests below simulate — a fresh service over the SAME collections is exactly
 * what a page reload produces.
 */

/** Rank 1 (0 RP): 16 bag stacks, 80 storage. */
const TIER1 = rankForRp(0);

function fill(count: number, prefix: string, qty = 1) {
    return Array.from({ length: count }, (_, i) => ({ itemId: `${prefix}_${i}`, qty }));
}

/** The panel's answer: which arrivals the player left behind. */
type Choice = { declined: string[] } | undefined;

/**
 * What the make-room panel answers, in open order. A thunk runs WHILE the
 * panel is notionally open, which is how a test spends the player's turn at
 * it (throwing a stack away) before returning their choice.
 */
type Answer = Choice | (() => Promise<Choice>);

/** Nothing left behind — "I made room, take it". */
const TAKE: Choice = { declined: [] };

interface Harness {
    grants: ItemGrantService;
    save: SaveService;
    store: PendingGrantStore;
    collections: ReturnType<typeof fakeDatabaseService>['collections'];
    opened: { key: string; itemId: string; qty: number; source?: string }[][];
    /** Rebuild the services over the same data — a page reload. */
    reload(): Harness;
}

function setup(
    seed: { bag?: { itemId: string; qty: number }[]; storage?: Record<string, unknown>[]; pendingGrants?: Record<string, unknown>[] } = {},
    answers: Answer[] = [],
): Harness {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        pendingGrants: seed.pendingGrants ?? [],
    });
    const opened: Harness['opened'] = [];

    const build = (): Harness => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: DialogService,
                    useValue: {
                        open: (
                            _component: unknown,
                            config: { data: { incoming: Harness['opened'][number] } },
                        ) => {
                            opened.push(config.data.incoming);
                            const next = answers.shift();
                            return {
                                closed: from(
                                    typeof next === 'function' ? next() : Promise.resolve(next),
                                ),
                            };
                        },
                    },
                },
            ],
        });
        return {
            grants: TestBed.inject(ItemGrantService),
            save: TestBed.inject(SaveService),
            store: TestBed.inject(PendingGrantStore),
            collections: fake.collections,
            opened,
            reload: build,
        };
    };
    return build();
}

const bagOf = (h: Harness) => (h.collections.pmdBag.rows as { itemId: string; qty: number }[]).map(({ itemId, qty }) => ({ itemId, qty }));
const ledger = (h: Harness) => (h.collections.pmdPendingGrants.rows as unknown as PmdPendingGrant[]);

describe('ItemGrantService — a grant that fits', () => {
    it('lands in the bag, and settles the ledger row', async () => {
        const h = setup();

        await expect(h.grants.grant({ id: 'mission:m1:reward', itemId: 'oran_berry' })).resolves.toBe(
            'bag',
        );

        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 1 }]);
        expect(ledger(h)).toHaveLength(1);
        expect(ledger(h)[0]).toMatchObject({ status: 'settled', outcome: 'bag' });
    });

    it('falls through to storage when the bag has no slot for a NEW stack', async () => {
        const h = setup({ bag: fill(TIER1.bagSlots, 'filler') });

        await expect(h.grants.grant({ id: 'g', itemId: 'reviver_seed' })).resolves.toBe('storage');

        expect(await h.save.getStorage()).toEqual([
            { itemId: 'reviver_seed', qty: 1, lockedQty: 0 },
        ]);
        // Under the cap, so NOT in the withdraw-only locked bin — the bin is
        // for run loot the player carried out, and a grant parked there is
        // unreachable without the bag space that was missing to begin with.
        expect(await h.save.getStorageUsage()).toMatchObject({ kangaskhan: { locked: 0 }, home: { locked: 0 } });
    });

    it('counts SLOTS, not rows — a bag with fewer rows than slots is still full', async () => {
        // 150 Oran Berries are two slots in one row: the rows are one short
        // of the cap, the slots are at it. The planner used to count rows,
        // pick the bag, have addToBag refuse, and leave the grant owed with
        // the storeroom empty (fishing, 2026-09-23).
        const h = setup({ bag: [...fill(TIER1.bagSlots - 2, 'filler'), { itemId: 'oran_berry', qty: 150 }] });

        await expect(h.grants.grant({ id: 'g', itemId: 'reviver_seed' })).resolves.toBe('storage');
        // The partial 51-stack takes 48 more for free; the 49th needs a slot.
        await expect(h.grants.grant({ id: 'g2', itemId: 'oran_berry', qty: 49 })).resolves.toBe('storage');
    });

    it('tops up a stack the player already carries even with every slot taken', async () => {
        const h = setup({ bag: [...fill(TIER1.bagSlots - 1, 'filler'), { itemId: 'oran_berry', qty: 3 }] });

        await expect(h.grants.grant({ id: 'g', itemId: 'oran_berry', qty: 2 })).resolves.toBe('bag');

        expect(bagOf(h).find(e => e.itemId === 'oran_berry')).toEqual({
            itemId: 'oran_berry',
            qty: 5,
        });
    });

    it('never bypasses the bag cap — a full bag plus full storage does NOT overfill', async () => {
        const h = setup({
            bag: fill(TIER1.bagSlots, 'filler'),
            storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
        });

        await expect(h.grants.grant({ id: 'g', itemId: 'reviver_seed' })).resolves.toBe('pending');

        expect(bagOf(h)).toHaveLength(TIER1.bagSlots);
        expect((await h.save.getStorageUsage()).kangaskhan).toMatchObject({
            used: TIER1.storageCap,
            locked: 0,
        });
    });
});

describe('ItemGrantService — base items go to storage first (doc 53 §1.5)', () => {
    /** Home storage with no pmdHome row: the campsite's number of stacks. */
    const HOME_CAP = homeStorageCap(undefined);
    /** The materials shelf: one flat number of stacks (doc 57 §7). */
    const SHELF_CAP = materialShelfCap();

    it('lands a material in home storage while the bag has room', async () => {
        const h = setup();

        await expect(h.grants.grant({ id: 'haul:w', itemId: 'wood', qty: 12 })).resolves.toBe('storage');

        expect(bagOf(h)).toEqual([]);
        expect(await h.save.getStorage()).toEqual([{ itemId: 'wood', qty: 12, lockedQty: 0 }]);
        expect(ledger(h)[0]).toMatchObject({ status: 'settled', outcome: 'storage' });
    });

    it('falls back to the bag when the materials shelf is full', async () => {
        const h = setup({ storage: [{ itemId: 'iron_ore', qty: SHELF_CAP * stackCapFor('iron_ore') }] });
        expect((await h.save.getStorageUsage()).materials).toMatchObject({ used: SHELF_CAP, cap: SHELF_CAP });

        await expect(h.grants.grant({ id: 'haul:w', itemId: 'wood', qty: 12 })).resolves.toBe('bag');

        expect(bagOf(h)).toEqual([{ itemId: 'wood', qty: 12 }]);
    });

    it('still shelves a material when home storage is full (doc 57 §7)', async () => {
        const furniture = Object.values(ITEM_REGISTRY).find(d => d.category === 'furniture' && !d.stackable)!.id;
        const h = setup({ storage: [{ itemId: furniture, qty: HOME_CAP }] });
        expect((await h.save.getStorageUsage()).home).toMatchObject({ used: HOME_CAP, cap: HOME_CAP });

        await expect(h.grants.grant({ id: 'haul:w', itemId: 'wood', qty: 12 })).resolves.toBe('storage');

        expect(bagOf(h)).toEqual([]);
    });

    it('still puts a berry in the bag first', async () => {
        const h = setup();

        await expect(h.grants.grant({ id: 'g', itemId: 'oran_berry', qty: 3 })).resolves.toBe('bag');

        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 3 }]);
        expect(await h.save.getStorage()).toEqual([]);
    });

    it('a camp pickup (ticket #3303) lands in home storage once per node and day', async () => {
        const h = setup();
        const request = { id: 'pickup:forest:twig-pile:2026-11-02', itemId: 'twigs', qty: 2, source: 'pickup' };

        await expect(h.grants.grant(request)).resolves.toBe('storage');
        await expect(h.grants.grant(request)).resolves.toBe('already-granted');
        await expect(h.grants.grant({ ...request, id: 'pickup:forest:twig-pile:2026-11-03' })).resolves.toBe('storage');

        expect(await h.save.getStorage()).toEqual([{ itemId: 'twigs', qty: 4, lockedQty: 0 }]);
        expect(ledger(h).map(row => row.source)).toEqual(['pickup', 'pickup']);
    });
});

describe('ItemGrantService — the dead end', () => {
    const full = () => ({
        bag: fill(TIER1.bagSlots, 'filler'),
        storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
    });

    it('asks the player to make room, and delivers once they have', async () => {
        const answers: Answer[] = [];
        const h = setup(full(), answers);
        // The player throws a bag stack away, then presses Take.
        answers.push(async () => {
            await h.save.removeFromBag('filler_0', 1);
            return TAKE;
        });

        await expect(
            h.grants.grant({
                id: 'mission:m1:reward',
                itemId: 'reviver_seed',
                source: 'mission',
                interactive: true,
            }),
        ).resolves.toBe('bag');

        expect(h.opened).toEqual([
            [{ key: 'mission:m1:reward', itemId: 'reviver_seed', qty: 1, source: 'mission' }],
        ]);
        expect(bagOf(h).some(e => e.itemId === 'reviver_seed')).toBe(true);
    });

    it('accepts a discard from STORAGE too, and lands the grant there', async () => {
        const answers: Answer[] = [];
        const h = setup(full(), answers);
        answers.push(async () => {
            await h.save.consumeFromStorage('rubble', 1);
            return TAKE;
        });

        await expect(
            h.grants.grant({ id: 'g', itemId: 'reviver_seed', interactive: true }),
        ).resolves.toBe('storage');
    });

    it('leaving it behind settles the grant out loud — not a silent drop', async () => {
        const h = setup(full(), [{ declined: ['g'] }]);

        await expect(
            h.grants.grant({ id: 'g', itemId: 'reviver_seed', interactive: true }),
        ).resolves.toBe('declined');

        expect(bagOf(h).some(e => e.itemId === 'reviver_seed')).toBe(false);
        expect(ledger(h)[0]).toMatchObject({ status: 'settled', outcome: 'declined' });
    });

    it('closing the panel without deciding leaves the item OWED, not lost', async () => {
        const h = setup(full(), [undefined]);

        await expect(
            h.grants.grant({ id: 'g', itemId: 'reviver_seed', interactive: true }),
        ).resolves.toBe('pending');

        expect(ledger(h)[0]).toMatchObject({ status: 'queued' });
        expect(await h.grants.owedCount()).toBe(1);
    });

    it('a non-interactive grant never opens a panel — teardowns cannot soft-lock', async () => {
        const h = setup(full(), [TAKE]);

        await expect(h.grants.grant({ id: 'g', itemId: 'reviver_seed' })).resolves.toBe('pending');

        expect(h.opened).toEqual([]);
        expect(await h.grants.owedCount()).toBe(1);
    });

    it('Continue with nothing freed keeps the grant owed rather than dropping it', async () => {
        const h = setup(full(), [TAKE]);

        // The player pressed Continue without freeing anything. Nothing is
        // credited and nothing is lost — walking away is free.
        await expect(
            h.grants.grant({ id: 'g', itemId: 'reviver_seed', interactive: true }),
        ).resolves.toBe('pending');

        expect(bagOf(h).some(e => e.itemId === 'reviver_seed')).toBe(false);
        expect(ledger(h)[0]).toMatchObject({ status: 'queued' });
    });
});

describe('ItemGrantService — exactly once', () => {
    it('spamming confirm pays one reward, not five', async () => {
        const h = setup();

        const results = await Promise.all(
            Array.from({ length: 5 }, () =>
                h.grants.grant({ id: 'mission:m1:reward', itemId: 'oran_berry', qty: 2 }),
            ),
        );

        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 2 }]);
        expect(results.every(r => r === 'bag')).toBe(true);
        expect(ledger(h)).toHaveLength(1);
    });

    it('a replayed grant id after delivery is refused, not paid again', async () => {
        const h = setup();

        await h.grants.grant({ id: 'clear:beach_cave', itemId: 'oran_berry' });
        // Sequential, so the in-flight map is empty and only the tombstone
        // can refuse this — which is the point of keeping one.
        await expect(h.grants.grant({ id: 'clear:beach_cave', itemId: 'oran_berry' })).resolves.toBe(
            'already-granted',
        );

        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 1 }]);
    });

    it('a reload mid-grant re-offers the reward instead of losing it', async () => {
        const h = setup({
            bag: fill(TIER1.bagSlots, 'filler'),
            storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
        });

        // The cutscene handed it over; there was no room and the player
        // reloaded before answering.
        await h.grants.grant({ id: 'mission:m1:reward', itemId: 'reviver_seed' });
        const after = h.reload();

        expect(await after.grants.owedCount()).toBe(1);
        await after.save.removeFromBag('filler_0', 1);
        await after.grants.drain();

        expect(bagOf(after).some(e => e.itemId === 'reviver_seed')).toBe(true);
        expect(await after.grants.owedCount()).toBe(0);
    });

    it('a tab that died AFTER the item write settles without paying again', async () => {
        // The row the dead tab left: claimed, destination recorded, and the
        // bag stack already at the number it was told to expect.
        const h = setup({
            bag: [{ itemId: 'oran_berry', qty: 3 }],
            pendingGrants: [
                {
                    id: 'mission:m1:reward',
                    itemId: 'oran_berry',
                    qty: 3,
                    status: 'delivering',
                    outcome: 'bag',
                    expectQty: 3,
                    createdAt: '2026-09-12T00:00:00.000Z',
                },
            ],
        });

        await h.grants.drain();

        // Reading the stack, not guessing: it reached expectQty, so the
        // write landed and re-delivering would duplicate the reward.
        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 3 }]);
        expect(ledger(h)[0]).toMatchObject({ status: 'settled', outcome: 'bag' });
    });

    it('a tab that died BEFORE the item write retries rather than losing it', async () => {
        const h = setup({
            pendingGrants: [
                {
                    id: 'mission:m1:reward',
                    itemId: 'oran_berry',
                    qty: 3,
                    status: 'delivering',
                    outcome: 'bag',
                    expectQty: 3,
                    createdAt: '2026-09-12T00:00:00.000Z',
                },
            ],
        });

        await h.grants.drain();

        // The stack never reached 3 — in fact it does not exist — so the
        // write did not land and the grant is still owed, then paid.
        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 3 }]);
        expect(ledger(h)[0]).toMatchObject({ status: 'settled', outcome: 'bag' });
    });

    it('an interrupted delivery still counts as owed until it is resolved', async () => {
        const h = setup({
            pendingGrants: [
                {
                    id: 'g',
                    itemId: 'oran_berry',
                    qty: 1,
                    status: 'delivering',
                    outcome: 'bag',
                    expectQty: 1,
                    createdAt: '2026-09-12T00:00:00.000Z',
                },
            ],
        });

        expect(await h.grants.owedCount()).toBe(1);
    });

    it('a reload AFTER delivery does not hand the reward over twice', async () => {
        const h = setup();
        await h.grants.grant({ id: 'mission:m1:reward', itemId: 'oran_berry', qty: 3 });

        const after = h.reload();
        await after.grants.drain();
        await expect(
            after.grants.grant({ id: 'mission:m1:reward', itemId: 'oran_berry', qty: 3 }),
        ).resolves.toBe('already-granted');

        expect(bagOf(after)).toEqual([{ itemId: 'oran_berry', qty: 3 }]);
    });
});

/**
 * A won run's teardown writes its haul through the ledger, and the e2e reset
 * (`resetSave`, a restore) can wipe the save while those writes are still in
 * flight: the rows kept going queued → delivering into the NEW save, an
 * RxError CONFLICT in the browser and a reward landing in a save that never
 * earned it. Every ordinary write is for the save the grant was owed in.
 */
describe('ItemGrantService — a reset mid-delivery', () => {
    const DATABASE = () => TestBed.inject(DatabaseService);

    function wipe(h: Harness): Promise<void> {
        return DATABASE().replaceSave(async () => {
            h.collections.pmdPendingGrants.rows = [];
            h.collections.pmdBag.rows = [];
        });
    }

    it('writes nothing into the replacement save when the reset lands after the ledger row was written', async () => {
        const h = setup();
        const owe = h.store.enqueue.bind(h.store);
        vi.spyOn(h.store, 'enqueue').mockImplementation(async (...args) => {
            const queued = await owe(...args);
            await wipe(h);
            return queued;
        });

        await expect(h.grants.grant({ id: 'haul:tiny-woods:7:shell', itemId: 'oran_berry', qty: 2, source: 'haul' })).resolves.toBe('pending');

        expect(bagOf(h)).toEqual([]);
        expect(ledger(h)).toEqual([]);
    });

    it('owes nothing to the replacement save when the reset lands before the ledger row', async () => {
        const h = setup();
        const pending = h.grants.grant({ id: 'haul:tiny-woods:7:shell', itemId: 'oran_berry', source: 'haul' });
        await wipe(h);

        await expect(pending).resolves.toBe('pending');
        expect(ledger(h)).toEqual([]);
        expect(bagOf(h)).toEqual([]);
    });

    it('still delivers a grant made after the reset, in the new save', async () => {
        const h = setup();
        await wipe(h);

        await expect(h.grants.grant({ id: 'haul:tiny-woods:8:shell', itemId: 'oran_berry', source: 'haul' })).resolves.toBe('bag');
        expect(bagOf(h)).toEqual([{ itemId: 'oran_berry', qty: 1 }]);
    });
});

describe('ItemGrantService — a piece the player is no longer shown (`isConvertedFurniture`)', () => {
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('is not handed over twice when the tab died between the piece and its settling', async () => {
        const h = setup();
        const died = vi.spyOn(h.store, 'settle').mockRejectedValueOnce(new Error('the tab died'));
        await expect(h.grants.grant({ id: 'yard:prize:lantern', itemId: 'lantern_stone', source: 'yard' })).rejects.toThrow('the tab died');
        died.mockRestore();

        const after = h.reload();
        await after.grants.drain();
        expect(after.collections.pmdStorage.rows).toEqual([expect.objectContaining({ itemId: 'lantern_stone', qty: 1 })]);
        expect(await after.save.getStorage()).toEqual([]);
    });
});

describe('ItemGrantService — drain', () => {
    it('rebalances storage first: an old save gets its room back before anything owed lands', async () => {
        // Before doc 57 the chairs filled Kangaskhan's limit and the Power
        // Bands waited in the locked bin. Hub entry drains, so this is the
        // migration: the chairs count at home now, the Power Bands move up into
        // the room they leave, and only then is the owed seed placed — into
        // a Kangaskhan that is full again, so it stays owed.
        const chair = Object.values(ITEM_REGISTRY).find(d => d.category === 'furniture' && !d.stackable)!.id;
        const h = setup({
            bag: fill(TIER1.bagSlots, 'filler'),
            storage: [
                { itemId: chair, qty: TIER1.storageCap - 4 },
                { itemId: 'rubble', qty: 4 },
                { itemId: 'power_band', qty: 0, lockedQty: TIER1.storageCap - 4 },
            ],
            pendingGrants: [
                { id: 'a', itemId: 'reviver_seed', qty: 1, status: 'queued', createdAt: '2026-09-12T00:00:00.000Z' },
            ],
        });

        expect(await h.grants.drain()).toEqual([]);

        expect(await h.save.getStorage()).toContainEqual({
            itemId: 'power_band',
            qty: TIER1.storageCap - 4,
            lockedQty: 0,
        });
        expect((await h.save.getStorageUsage()).kangaskhan).toEqual({
            used: TIER1.storageCap,
            cap: TIER1.storageCap,
            locked: 0,
        });
        expect(await h.grants.owedCount()).toBe(1);
    });

    it('delivers everything owed, oldest first', async () => {
        const h = setup({
            pendingGrants: [
                { id: 'b', itemId: 'reviver_seed', qty: 1, status: 'queued', createdAt: '2026-09-12T00:00:01.000Z' },
                { id: 'a', itemId: 'oran_berry', qty: 2, status: 'queued', createdAt: '2026-09-12T00:00:00.000Z' },
            ],
        });

        await h.grants.drain();

        expect(bagOf(h)).toEqual([
            { itemId: 'oran_berry', qty: 2 },
            { itemId: 'reviver_seed', qty: 1 },
        ]);
        expect(await h.grants.owedCount()).toBe(0);
    });

    it('stops at the first grant the player leaves undecided rather than nagging', async () => {
        const h = setup(
            {
                bag: fill(TIER1.bagSlots, 'filler'),
                storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
                pendingGrants: [
                    { id: 'a', itemId: 'reviver_seed', qty: 1, status: 'queued', createdAt: '2026-09-12T00:00:00.000Z' },
                    { id: 'b', itemId: 'joy_ribbon', qty: 1, status: 'queued', createdAt: '2026-09-12T00:00:01.000Z' },
                ],
            },
            [undefined],
        );

        await h.grants.drain({ interactive: true });

        // ONE panel for both, not one each — a cleared expedition can owe a
        // dozen items and a panel per item is a worse chore than the bin.
        expect(h.opened).toHaveLength(1);
        expect(h.opened[0].map(row => row.key)).toEqual(['a', 'b']);
        expect(await h.grants.owedCount()).toBe(2);
    });

    it('places what fits silently and only asks about the rest', async () => {
        const h = setup(
            {
                bag: fill(TIER1.bagSlots - 1, 'filler'),
                storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
                pendingGrants: [
                    { id: 'a', itemId: 'reviver_seed', qty: 1, status: 'queued', createdAt: '2026-09-12T00:00:00.000Z' },
                    { id: 'b', itemId: 'joy_ribbon', qty: 1, status: 'queued', createdAt: '2026-09-12T00:00:01.000Z' },
                ],
            },
            [{ declined: ['b'] }],
        );

        await h.grants.drain({ interactive: true });

        // One free slot: 'a' took it without a word, and only 'b' was asked about.
        expect(h.opened[0].map(row => row.key)).toEqual(['b']);
        expect(bagOf(h).some(e => e.itemId === 'reviver_seed')).toBe(true);
        expect(await h.grants.owedCount()).toBe(0);
    });
});

describe('SaveService.returnLootToBag — a haul coming home', () => {
    it('bag first, then storage, and the rest is OWED rather than binned', async () => {
        // One free bag slot, four free units of storage, three items to
        // place: one fits the bag, four TMs (one space each) fit storage,
        // the third has nowhere.
        const h = setup({
            bag: fill(TIER1.bagSlots - 1, 'filler'),
            storage: [{ itemId: 'rubble', qty: TIER1.storageCap - 4 }],
        });

        const split = await h.save.returnLootToBag(
            [
                { itemId: 'oran_berry', qty: 1 },
                { itemId: 'tm_dig', qty: 4 },
                { itemId: 'joy_ribbon', qty: 1 },
            ],
            'tiny_woods:99',
        );

        expect(split.toBag).toEqual([{ itemId: 'oran_berry', qty: 1 }]);
        expect(split.toStorage).toEqual([{ itemId: 'tm_dig', qty: 4 }]);
        expect(split.owed).toEqual([{ itemId: 'joy_ribbon', qty: 1 }]);
        // The whole point of the change: the surplus is NOT cap-exempt in
        // the withdraw-only locked bin, which is what let players stockpile
        // dozens of items with no repercussion (owner, 2026-09-12).
        expect(await h.save.getStorageUsage()).toMatchObject({ kangaskhan: { locked: 0 }, home: { locked: 0 } });
        expect(ledger(h)).toMatchObject([
            { id: expect.stringMatching(/^loot:tiny_woods:99:\w+:joy_ribbon$/), status: 'queued', source: 'loot' },
        ]);
    });

    it('re-running the same expedition key cannot duplicate the haul', async () => {
        const h = setup({
            bag: fill(TIER1.bagSlots, 'filler'),
            storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
        });
        const haul = [{ itemId: 'joy_ribbon', qty: 1 }];

        await h.save.returnLootToBag(haul, 'tiny_woods:99');
        await h.save.returnLootToBag(haul, 'tiny_woods:99');

        expect(ledger(h)).toHaveLength(1);
        expect(await h.grants.owedCount()).toBe(1);
    });

    it('a second expedition owes its own surplus — the key is per run', async () => {
        const h = setup({
            bag: fill(TIER1.bagSlots, 'filler'),
            storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
        });
        const haul = [{ itemId: 'joy_ribbon', qty: 1 }];

        await h.save.returnLootToBag(haul, 'tiny_woods:1');
        await h.save.returnLootToBag(haul, 'tiny_woods:2');

        expect(await h.grants.owedCount()).toBe(2);
    });
});

describe('SaveService.awardRp — tier prizes ride the ledger', () => {
    it('queues the crossed tier reward rather than crediting it in the teardown', async () => {
        const h = setup();

        // 100 RP crosses Bronze, whose prize is 2 Reviver Seeds. awardRp is
        // called from the dungeon's run-end as well as from the board, so it
        // owes the prize and lets a safe point deliver it.
        const { crossed } = await h.save.awardRp(100);
        expect(crossed.map(t => t.name)).toEqual(['Bronze']);
        expect(bagOf(h)).toEqual([]);
        expect(ledger(h)).toMatchObject([{ id: 'rank:2:reviver_seed', status: 'queued', qty: 2 }]);

        await h.grants.drain();
        expect(bagOf(h)).toEqual([{ itemId: 'reviver_seed', qty: 2 }]);
    });

    it('sends the prize to storage when the (now wider) bag still has no slot', async () => {
        // Bronze widens the bag to 20 stacks, so the fill has to match the
        // rank the award lands on, not the one it started from.
        const h = setup({ bag: fill(rankForRp(100).bagSlots, 'filler') });

        await h.save.awardRp(100);
        await h.grants.drain();

        expect(await h.save.getStorage()).toEqual([
            { itemId: 'reviver_seed', qty: 2, lockedQty: 0 },
        ]);
    });

    it('re-crossing the same tier cannot pay its prize twice', async () => {
        const h = setup();

        await h.save.awardRp(100);
        await h.grants.drain();
        // A second award that recomputes the same crossing (a replayed
        // payout) finds the tombstone.
        await h.grants.grant({ id: 'rank:2:reviver_seed', itemId: 'reviver_seed', qty: 2 });

        expect(bagOf(h)).toEqual([{ itemId: 'reviver_seed', qty: 2 }]);
    });
});


describe('skip-owned grants across actual background session rejection', () => {
    addRxPlugin(RxDBMigrationSchemaPlugin);

    it.each(['decline', 'delivery'] as const)('keeps an owed grant queued after refresh401 retires a held %s', async action => {
        // The cookie session, signed in until the server refuses to renew it
        // in the background: that refusal ends it without an explicit sign-out,
        // so accountVersion stays where it was.
        const signedIn = signal(true);
        const sessionAuth = {
            isSignedIn: signedIn.asReadonly(),
            user: () => (signedIn() ? { id: 7 } : null),
            accountVersion: 0,
            sessionReady: Promise.resolve(),
            renewSession: async () => false,
        };
        const database = await createRxDatabase({
            name: 'skip_session_' + randomToken(10),
            storage: validatedSaveStorage(getRxStorageMemory()),
            multiInstance: false,
        });
        try {
            await database.addCollections(saveCollections({ info: () => {} }));
            const db = Object.assign(Object.create(DatabaseService.prototype), {
                database, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
            }) as DatabaseService;
            const id = tutorialSkipGrantId('ac32da03-cc66-4d8c-8f93-8820b31bfd64', 'oran_berry');
            let armed = false;
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({ providers: [
                { provide: DatabaseService, useValue: db },
                { provide: PmdAuthService, useValue: sessionAuth },
                { provide: DialogService, useValue: { open: () => {
                    armed = true;
                    return { closed: from(Promise.resolve({ declined: [id] })) };
                } } },
            ] });
            // The session ends on its own, so nothing here asks api-time
            // anything: `http.verify()` below fails a request that went out.
            const http = TestBed.inject(HttpTestingController);
            const auth = TestBed.inject(PmdAuthService), epoch = auth.accountVersion;
            expect(auth.isSignedIn()).toBe(true);
            const save = TestBed.inject(SaveService), store = TestBed.inject(PendingGrantStore);
            const grants = TestBed.inject(ItemGrantService);
            await save.setStoryFlag(tutorialSkipCompletedFlag('ac32da03-cc66-4d8c-8f93-8820b31bfd64'));
            const collections = await db.collections();
            await localRows(collections.pmdLocal, 'grant').insert({
                id, itemId: 'oran_berry', qty: 2, status: 'queued',
                createdAt: new Date().toISOString(), source: 'loot',
            });
            let release!: () => void, entered!: () => void;
            const held = new Promise<void>(resolve => { release = resolve; });
            const waiting = new Promise<void>(resolve => { entered = resolve; });
            const read = db.tutorialSkipGrantDeliverable.bind(db);
            vi.spyOn(db, 'tutorialSkipGrantDeliverable').mockImplementation(async key => {
                const allowed = await read(key);
                if (key === id && (action === 'delivery' || armed)) {
                    armed = false;
                    entered();
                    await held;
                }
                return allowed;
            });
            if (action === 'decline') {
                await save.setBag(Array.from({ length: await save.getBagCap() }, (_, i) => ({ itemId: 'session_filler_' + i, qty: 1 })));
                await save.bankToStorage('reviver_seed', TIER1.storageCap);
            }
            const oldOperation = action === 'decline'
                ? grants['resolveHomeless']()
                : grants.grant({ id, itemId: 'oran_berry', qty: 2 });
            await waiting;
            signedIn.set(false);
            await auth.sessionReady;
            expect(auth.isSignedIn()).toBe(false);
            expect(auth.accountVersion, 'background rejection does not advance explicit account intent').toBe(epoch);
            // A new guest request starts while the retired signed-in read is
            // STILL held. It must not inherit that owner's in-flight promise.
            let freshOperation: ReturnType<ItemGrantService['grant']> | undefined;
            try {
                if (action === 'delivery') {
                    freshOperation = grants.grant({ id, itemId: 'oran_berry', qty: 2 });
                    expect(freshOperation).not.toBe(oldOperation);
                }
            } finally {
                // The negative control must release real storage work too.
                release();
            }
            const oldResult = await oldOperation;
            if (action === 'delivery') {
                expect(oldResult).toBe('pending');
                expect(await freshOperation).toBe('bag');
            } else {
                expect((await store.get(id))?.status).toBe('queued');
                expect((await save.getBag()).find(row => row.itemId === 'oran_berry')).toBeUndefined();
                expect((await save.getStorage()).find(row => row.itemId === 'oran_berry')).toBeUndefined();
                await save.removeFromBag('session_filler_0');
                expect(await grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('bag');
            }
            expect((await save.getBag()).find(row => row.itemId === 'oran_berry')?.qty).toBe(2);
            expect(await grants.grant({ id, itemId: 'oran_berry', qty: 2 })).toBe('already-granted');
            expect((await save.getBag()).find(row => row.itemId === 'oran_berry')?.qty).toBe(2);
            http.verify();
        } finally {
            await database.remove();
            TestBed.resetTestingModule();
            localStorage.clear();
        }
    });
});
