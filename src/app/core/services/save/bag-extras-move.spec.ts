import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { SaveService } from './save.service';

/**
 * The town bag's move at an item's limit (doc 104 §7), counted copy by copy:
 * with storage free, nearly full and full, stopped at every write it makes,
 * and run twice.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const STACK = BALANCE.itemStackCap;
const TIER1 = rankForRp(0);

interface Row { itemId: string; qty: number; stickyQty?: number; lockedQty?: number; tutorialSkipReceipts?: Record<string, boolean> }

/** Kangaskhan at its limit but for `room` more Reviver Seeds. */
const storageWithRoom = (room: number): Row[] =>
    room === Infinity ? [] : [{ itemId: 'tm_dig', qty: TIER1.storageCap - 1 }, { itemId: SEED, qty: STACK - room }];

function setup(bag: Row[], storage: Row[] = []) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: bag as unknown as Record<string, unknown>[],
        storage: storage as unknown as Record<string, unknown>[],
    });
    const { pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdTownRecords } = fake.collections;
    const page = stopAtWrite([pmdBag, pmdStorage, pmdProfile, pmdPendingGrants, pmdTownRecords] as unknown as FakeCollection<Record<string, unknown>>[]);
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    };
    load();
    const bagRows = () => pmdBag.rows as unknown as Row[];
    const storageRows = () => pmdStorage.rows as unknown as Row[];
    const save = () => TestBed.inject(SaveService);
    return {
        page,
        save,
        reload: () => {
            page.revive();
            load();
        },
        count: (itemId = SEED) => {
            const kept = storageRows().find(row => row.itemId === itemId);
            return {
                bag: bagRows().find(row => row.itemId === itemId)?.qty ?? 0,
                storage: kept?.qty ?? 0,
                locked: kept?.lockedQty ?? 0,
            };
        },
        /** Every copy the save sent to the cloud would hold. */
        inCloudCopy: async (itemId = SEED) => {
            const of = (rows: { itemId: string; qty: number; lockedQty?: number }[]) =>
                rows.filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty + (row.lockedQty ?? 0), 0);
            return of(await save().getBag({ moving: true })) + of(await save().getStorage());
        },
        receipts: () => [...bagRows(), ...storageRows()].flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})),
    };
}

const HELD = [
    { name: 'under', held: LIMIT - 1 },
    { name: 'at', held: LIMIT },
    { name: 'one over', held: LIMIT + 1 },
    { name: 'far over', held: 3 * STACK },
];
const ROOMS = [{ storage: 'free', room: Infinity }, { storage: 'nearly full', room: 2 }, { storage: 'full', room: 0 }];
const TABLE = HELD.flatMap(h => ROOMS.map(r => ({ ...h, ...r })));

/** Where every copy must be: the bag at its limit, storage to its room, the rest locked. */
function expected(held: number, room: number) {
    const over = Math.max(0, held - LIMIT);
    const fits = Math.min(over, room);
    return { bag: held - over, storage: (room === Infinity ? 0 : STACK - room) + fits, locked: over - fits };
}

describe('extra copies in the town bag', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it.each(TABLE)('$name the limit, storage $storage: every copy has a place, and a second visit moves nothing', async ({ held, room }) => {
            const s = setup([{ itemId: SEED, qty: held }], storageWithRoom(room));
            const { locked } = expected(held, room);
            const over = Math.max(0, held - LIMIT);
            expect(await s.save().moveBagExtrasToStorage()).toEqual(over > 0 ? [{ itemId: SEED, qty: over, locked }] : []);
            expect(s.count()).toEqual(expected(held, room));
            expect(s.receipts()).toEqual([]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
            expect(s.count()).toEqual(expected(held, room));
        });

        it.each(TABLE)('$name the limit, storage $storage: stopped at any write, the next visit finishes it', async ({ held, room }) => {
            for (let write = 1; ; write++) {
                const s = setup([{ itemId: SEED, qty: held }], storageWithRoom(room));
                const all = await s.inCloudCopy();
                s.page.dieAt(write);
                await s.save().moveBagExtrasToStorage().catch(error => expect(error).toBe(PAGE_DIED));
                const stopped = s.page.died();
                s.reload();
                // A save sent, or put in a file, before the next visit to town
                expect(await s.inCloudCopy(), `sent after write ${write}`).toBe(all);
                await s.save().moveBagExtrasToStorage();
                expect(s.count(), `stopped at write ${write}`).toEqual(expected(held, room));
                expect(s.receipts()).toEqual([]);
                await s.save().moveBagExtrasToStorage();
                expect(s.count(), `run again after write ${write}`).toEqual(expected(held, room));
                if (!stopped) {
                    // The bag, storage, and a receipt off each
                    expect(write).toBe(held > LIMIT ? 5 : 1);
                    return;
                }
            }
        });

        it('a bag of many items, stopped at any write: one list, and no copy lost', async () => {
            const bag: Row[] = [
                { itemId: SEED, qty: 30, stickyQty: 12 },
                { itemId: 'oran_berry', qty: 99 },
                { itemId: 'reviser_seed', qty: LIMIT + 3 },
                { itemId: 'apple_red', qty: 2 },
                { itemId: 'power_band', qty: 3 },
            ];
            const done = {
                // Two more than the limit are stuck, and stay
                [SEED]: { bag: 12, storage: 18, locked: 0 },
                oran_berry: { bag: 20, storage: 79, locked: 0 },
                reviser_seed: { bag: LIMIT, storage: 3, locked: 0 },
                apple_red: { bag: 2, storage: 0, locked: 0 },
                power_band: { bag: 3, storage: 0, locked: 0 },
            };
            for (let write = 1; ; write++) {
                const s = setup(bag.map(row => ({ ...row })));
                s.page.dieAt(write);
                const told = await s.save().moveBagExtrasToStorage().catch(() => null);
                const stopped = s.page.died();
                s.reload();
                await s.save().moveBagExtrasToStorage();
                for (const [itemId, count] of Object.entries(done)) expect(s.count(itemId), `${itemId}, write ${write}`).toEqual(count);
                expect(s.receipts()).toEqual([]);
                if (stopped) continue;
                expect(told).toEqual([
                    { itemId: SEED, qty: 18, locked: 0 },
                    { itemId: 'oran_berry', qty: 79, locked: 0 },
                    { itemId: 'reviser_seed', qty: 3, locked: 0 },
                ]);
                return;
            }
        });

        it('a move stopped half way survives the bag being emptied before the next visit', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT + 5 }]);
            s.page.dieAt(2);
            await s.save().moveBagExtrasToStorage().catch(() => undefined);
            s.reload();
            expect(await s.save().removeFromBag(SEED, LIMIT)).toBe(true);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([{ itemId: SEED, qty: 5, locked: 0 }]);
            expect(s.count()).toEqual({ bag: 0, storage: 5, locked: 0 });
        });

        it('an over-limit bag that comes back from another device is put right again', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT + 5 }]);
            await s.save().moveBagExtrasToStorage();
            await s.save().setBag([{ itemId: SEED, qty: LIMIT + 7 }]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([{ itemId: SEED, qty: 7, locked: 0 }]);
            expect(s.count()).toEqual({ bag: LIMIT, storage: 12, locked: 0 });
        });
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('moves nothing and writes nothing', async () => {
            const s = setup([{ itemId: SEED, qty: 300 }]);
            s.page.dieAt(1);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
            expect(s.page.died()).toBe(false);
            expect(s.count()).toEqual({ bag: 300, storage: 0, locked: 0 });
        });

        it('still finishes a move the limits left half way', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT, tutorialSkipReceipts: { 'bag-limit:x#7': true } }]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([{ itemId: SEED, qty: 7, locked: 0 }]);
            expect(s.count()).toEqual({ bag: LIMIT, storage: 7, locked: 0 });
        });
    });
});
