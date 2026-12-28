import { TestBed } from '@angular/core/testing';
import type { Withdrawal } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { from } from 'rxjs';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService, type PmdPendingGrant } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { DialogService } from '../dialog/dialog.service';
import { ItemGrantService } from '../grant/item-grant.service';
import { SaveService } from './save.service';

/**
 * Every delivery to a bag with one slot left for the item (doc 104 §7), counted
 * copy by copy: under a stack, at one and past it, with storage free, nearly
 * full and full, and stopped at every write it makes and asked for again.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const BERRIES = bagLimitFor('oran_berry')!;
const STACK = BALANCE.itemStackCap;
const TIER1 = rankForRp(0);
/** Every slot but one, so the Seeds have a single stack. */
const OTHERS = TIER1.bagSlots - 1;

interface Row { itemId: string; qty: number; stickyQty?: number; lockedQty?: number; tutorialSkipReceipts?: Record<string, boolean> }

/** Kangaskhan at its limit but for `room` more Reviver Seeds. */
const storageWithRoom = (room: number): Row[] =>
    room === Infinity ? [] : [{ itemId: 'tm_dig', qty: TIER1.storageCap - 1 }, { itemId: SEED, qty: STACK - room }];

function setup(held: number, room = Infinity, extra: { bag?: Row[] } = {}) {
    const others = extra.bag ?? [{ itemId: 'defense_scarf', qty: OTHERS }];
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: [...(held > 0 ? [{ itemId: SEED, qty: held }] : []), ...others] as unknown as Record<string, unknown>[],
        storage: storageWithRoom(room) as unknown as Record<string, unknown>[],
    });
    const { pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdTownRecords } = fake.collections;
    const page = stopAtWrite([pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdTownRecords] as unknown as FakeCollection<Record<string, unknown>>[]);
    const panels: { itemId: string; qty: number }[][] = [];
    let atPanel: () => Promise<unknown> = async () => undefined;
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: DialogService,
                    useValue: {
                        open: (_: unknown, config: { data: { incoming: { itemId: string; qty: number }[] } }) => {
                            panels.push(config.data.incoming);
                            return { closed: from(atPanel()) };
                        },
                    },
                },
            ],
        });
    };
    load();
    const bag = () => pmdBag.rows as unknown as Row[];
    const storage = () => pmdStorage.rows as unknown as Row[];
    const ledger = () => pmdPendingGrants.rows as unknown as PmdPendingGrant[];
    const count = (itemId = SEED) => {
        const kept = storage().find(row => row.itemId === itemId);
        return {
            bag: bag().find(row => row.itemId === itemId)?.qty ?? 0,
            storage: kept?.qty ?? 0,
            locked: kept?.lockedQty ?? 0,
            owed: ledger().filter(row => row.itemId === itemId && row.status !== 'settled').reduce((sum, row) => sum + row.qty, 0),
        };
    };
    return {
        page,
        panels,
        reload: () => {
            page.revive();
            load();
        },
        whenAsked: (answer: () => Promise<unknown>) => { atPanel = answer; },
        save: () => TestBed.inject(SaveService),
        grants: () => TestBed.inject(ItemGrantService),
        count,
        total: (itemId = SEED) => Object.values(count(itemId)).reduce((sum, n) => sum + n, 0),
        receipts: () => [...bag(), ...storage()].flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})),
    };
}
type Save = ReturnType<typeof setup>;

const WITHDRAWAL: Withdrawal = {
    id: 7, kind: 'item', payload: { kind: 'item', itemId: SEED, qty: 0 }, status: 'claimed',
    claimedAt: '2026-12-25T00:00:00.000Z', ackedAt: null,
};
const PARKED = { dungeonId: 'tiny-woods', updatedAt: '2026-12-25T00:00:00.000Z' };

/**
 * Each path, and how it is asked again after a reload. `locks`: what storage
 * has no room for goes to its locked bin rather than staying owed.
 */
const PATHS: { name: string; locks?: boolean; send: (s: Save, qty: number) => Promise<unknown>; again?: (s: Save, qty: number) => Promise<unknown> }[] = [
    { name: 'a grant', send: (s, qty) => s.grants().grant({ id: 'mission:m1:reward', itemId: SEED, qty }) },
    { name: 'a run walked out of', send: (s, qty) => s.save().returnLootToBag([{ itemId: SEED, qty }], 'tiny-woods:7') },
    { name: 'a run with an owner', send: (s, qty) => s.save().returnLootToBag([{ itemId: SEED, qty }], 'tutorial:7', () => true) },
    {
        name: 'a parked run ended in town',
        // Two rows of one item, as a bag parked before the limits holds them
        send: (s, qty) => s.save().returnParkedItems({ ...PARKED, inventory: [{ itemKey: SEED, count: qty - 1 }, { itemKey: SEED, count: 1 }] }, 'bag'),
    },
    { name: 'a parked run given up', locks: true, send: (s, qty) => s.save().returnParkedItems({ ...PARKED, inventory: [{ itemKey: SEED, count: qty }] }, 'storage') },
    { name: 'a delivery with an id', locks: true, send: (s, qty) => s.save().deliverToBag(SEED, qty, 'trade:t:back:reviver_seed') },
];

describe('a delivery to a bag with one slot for it', () => {
    useBagLimits(true);

    const CASES = [
        { name: 'under', held: 0, qty: LIMIT - 1 },
        { name: 'exactly at', held: 4, qty: LIMIT - 4 },
        { name: 'crossing', held: 4, qty: LIMIT },
        { name: 'from the limit', held: LIMIT, qty: 5 },
        { name: 'from over it', held: LIMIT + 20, qty: 5 },
    ];
    const ROOMS = [{ storage: 'free', room: Infinity }, { storage: 'nearly full', room: 2 }, { storage: 'full', room: 0 }];

    /** Where every copy must be: the bag to its limit, storage to its room, the rest owed or locked. */
    function expected(held: number, qty: number, room: number, path: (typeof PATHS)[number]) {
        const toBag = path.name === 'a parked run given up' ? 0 : Math.min(qty, Math.max(0, LIMIT - held));
        const toStorage = Math.min(qty - toBag, room);
        const rest = qty - toBag - toStorage;
        return {
            bag: held + toBag,
            storage: (room === Infinity ? 0 : STACK - room) + toStorage,
            locked: path.locks ? rest : 0,
            owed: path.locks ? 0 : rest,
        };
    }

    describe.each(PATHS)('$name', path => {
        const table = CASES.flatMap(c => ROOMS.map(r => ({ ...c, ...r })));

        it.each(table)('$name the limit, storage $storage: every copy has a place', async ({ held, qty, room }) => {
            const s = setup(held, room);
            await path.send(s, qty);
            expect(s.count()).toEqual(expected(held, qty, room, path));
            expect(s.receipts()).toEqual([]);
        });

        it.each(table)('$name the limit, storage $storage: stopped at any write and asked again, the same', async ({ held, qty, room }) => {
            for (let write = 1; ; write++) {
                const s = setup(held, room);
                s.page.dieAt(write);
                await path.send(s, qty).catch(error => expect(error).toBe(PAGE_DIED));
                const stopped = s.page.died();
                s.reload();
                if (stopped) await path.send(s, qty);
                expect(s.count(), `stopped at write ${write}`).toEqual(expected(held, qty, room, path));
                if (!stopped) {
                    expect(write).toBeGreaterThan(1);
                    return;
                }
            }
        });
    });

    it('a run of many items comes home whole, stopped at any write', async () => {
        const goods = [
            { itemId: SEED, qty: 15, stickyQty: 2 },
            { itemId: 'oran_berry', qty: BERRIES + 5 },
            { itemId: 'escape_orb', qty: 3 },
            { itemId: 'power_band', qty: 2 },
        ];
        const bring = (s: Save) => s.save().returnLootToBag(goods, 'tiny-woods:7');
        for (let write = 1; ; write++) {
            // Four free slots: one for the stuck Seeds, two for the loose ones, one for Berries
            const s = setup(0, 1, { bag: [{ itemId: 'defense_scarf', qty: TIER1.bagSlots - 4 }] });
            s.page.dieAt(write);
            await bring(s).catch(() => undefined);
            const stopped = s.page.died();
            s.reload();
            if (stopped) await bring(s);
            expect(s.count(), `write ${write}`).toEqual({ bag: 15, storage: STACK - 1, locked: 0, owed: 0 });
            expect(s.count('oran_berry')).toEqual({ bag: BERRIES, storage: 0, locked: 0, owed: 5 });
            expect(s.count('escape_orb')).toEqual({ bag: 0, storage: 0, locked: 0, owed: 3 });
            expect(s.count('power_band')).toEqual({ bag: 0, storage: 0, locked: 0, owed: 2 });
            expect(s.receipts()).toEqual([]);
            if (!stopped) return;
        }
    });

    it('a second haul on the same seed is a delivery of its own', async () => {
        const s = setup(0);
        await s.save().returnLootToBag([{ itemId: SEED, qty: 15 }], 'tiny-woods:7');
        await s.save().returnLootToBag([{ itemId: SEED, qty: 12 }], 'tiny-woods:7');
        expect(s.total()).toBe(27);
    });

    it('reports one item in all three places', async () => {
        const s = setup(0, 2);
        expect(await s.save().returnLootToBag([{ itemId: SEED, qty: 15 }], 'tiny-woods:7')).toEqual({
            toBag: [{ itemId: SEED, qty: 10 }],
            toStorage: [{ itemId: SEED, qty: 2 }],
            owed: [{ itemId: SEED, qty: 3 }],
        });
    });

    it('a parked return that stopped goes on from there when the run then ends the other way', async () => {
        const run = { ...PARKED, inventory: [{ itemKey: SEED, count: 15 }] };
        for (let write = 1; ; write++) {
            const s = setup(0, 2);
            s.page.dieAt(write);
            await s.save().returnParkedItems(run, 'bag').catch(() => undefined);
            const stopped = s.page.died();
            s.reload();
            await s.save().returnParkedItems(run, 'storage');
            expect(s.total(), `write ${write}`).toBe(STACK - 2 + 15);
            if (!stopped) return;
        }
    });

    describe('what storage has no room for', () => {
        it('is offered in the make-room panel, and lands where the player made room', async () => {
            const s = setup(0, 2);
            s.whenAsked(async () => {
                await s.save().consumeFromStorage('tm_dig', 1);
                return { declined: [] };
            });
            expect(await s.grants().grant({ id: 'g', itemId: SEED, qty: 15, interactive: true })).toBe('storage');
            expect(s.panels).toEqual([[expect.objectContaining({ itemId: SEED, qty: 3 })]]);
            expect(s.count()).toEqual({ bag: 10, storage: STACK + 3, locked: 0, owed: 0 });
        });

        it('stays owed when the caller asks for the whole amount again', async () => {
            const s = setup(0, 2);
            const ask = () => s.grants().grant({ id: 'g', itemId: SEED, qty: 15 });
            expect([await ask(), await ask()]).toEqual(['pending', 'pending']);
            expect(s.count()).toEqual({ bag: 10, storage: STACK, locked: 0, owed: 3 });
        });

        it('leaves only the rest behind when the player declines it', async () => {
            const s = setup(0, 2);
            s.whenAsked(async () => ({ declined: ['g'] }));
            expect(await s.grants().grant({ id: 'g', itemId: SEED, qty: 15, interactive: true })).toBe('declined');
            expect(s.count()).toEqual({ bag: 10, storage: STACK, locked: 0, owed: 0 });
        });
    });

    it('a drain says how many arrived on each side', async () => {
        const s = setup(0, 0);
        await s.grants().grant({ id: 'first', itemId: SEED, qty: LIMIT + 4 });
        await s.save().consumeFromStorage('tm_dig', 1);
        await s.save().removeFromBag(SEED, 3);
        expect(await s.grants().drain()).toEqual([
            { id: 'first', itemId: SEED, qty: 3, destination: 'bag' },
            { id: 'first', itemId: SEED, qty: 1, destination: 'storage' },
        ]);
    });

    describe('addToBag', () => {
        it.each([
            { held: 0, qty: 5, room: Infinity, delivery: { toBag: 5, toStorage: 0, locked: 0 } },
            { held: 8, qty: 5, room: Infinity, delivery: { toBag: 2, toStorage: 3, locked: 0 } },
            { held: 8, qty: 5, room: 1, delivery: { toBag: 2, toStorage: 3, locked: 2 } },
            { held: LIMIT, qty: 5, room: 0, delivery: { toBag: 0, toStorage: 5, locked: 5 } },
        ])('without the cap, $qty onto $held with room for $room in storage: never away', async ({ held, qty, room, delivery }) => {
            const told = setup(held, room);
            expect(await told.save().deliverToBag(SEED, qty)).toEqual(delivery);
            const s = setup(held, room);
            const before = s.total();
            expect(await s.save().addToBag(SEED, qty)).toBe(true);
            expect(s.total()).toBe(before + qty);
            expect(s.count()).toEqual(told.count());
            expect(s.count().owed).toBe(0);
        });

        it('stopped between its two places, the next drain brings the rest', async () => {
            for (let write = 1; ; write++) {
                const s = setup(8, 1);
                const before = s.total();
                s.page.dieAt(write);
                await s.save().addToBag(SEED, 5).catch(() => undefined);
                const stopped = s.page.died();
                s.reload();
                await s.grants().drain();
                // Nothing is written before the ledger row, so a stop there delivered nothing
                expect(s.total(), `write ${write}`).toBe(before + (write === 1 ? 0 : 5));
                expect(s.count().bag).toBe(write === 1 ? 8 : LIMIT);
                if (!stopped) return;
            }
        });

        it('with the cap, still refuses a new item when no slot is free', async () => {
            const full = [{ itemId: 'power_band', qty: TIER1.bagSlots }];
            const s = setup(0, Infinity, { bag: full });
            expect(await s.save().addToBag(SEED, 1, { enforceCap: true })).toBe(false);
            expect(await s.save().canAddToBag(SEED, 1)).toBe(false);
            expect(s.total()).toBe(0);
        });

        it('with the cap, opens another stack while a slot is free, and refuses what does not fit whole', async () => {
            const s = setup(8, Infinity, { bag: [{ itemId: 'defense_scarf', qty: OTHERS - 1 }] });
            expect(await s.save().addToBag(SEED, 5, { enforceCap: true })).toBe(true);
            expect(s.count()).toEqual({ bag: LIMIT + 3, storage: 0, locked: 0, owed: 0 });
            expect(await s.save().addToBag(SEED, LIMIT, { enforceCap: true })).toBe(false);
            expect(s.count()).toEqual({ bag: LIMIT + 3, storage: 0, locked: 0, owed: 0 });
        });
    });

    it('a market parcel the bag has no slot for all of says how it was divided', async () => {
        const s = setup(8);
        const parcel: Withdrawal = { ...WITHDRAWAL, payload: { kind: 'item', itemId: SEED, qty: 5 } };
        expect(await s.save().applyVaultWithdrawal(parcel)).toEqual({ applied: true, kind: 'item', itemId: SEED, toBag: 2, toStorage: 3 });
        expect(await s.save().applyVaultWithdrawal(parcel)).toMatchObject({ applied: false });
        expect(s.total()).toBe(13);
    });
});
