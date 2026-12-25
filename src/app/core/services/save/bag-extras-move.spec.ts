import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID, ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { rowSlotsUsed } from '../../../shared/lib/items/item-stacking';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { SaveService } from './save.service';

/**
 * What leaves the town bag for storage (doc 104 §7), a bag with more stacks than
 * slots and a team setting out, counted copy by copy: with storage free,
 * nearly full and full, stopped at every write it makes, and run twice.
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

/** Every slot but `SLOTS` is a Scarf's, so the Seeds are what does not fit. */
const SLOTS = 2;
const FITS = SLOTS * LIMIT;
const withSeeds = (qty: number, more: Partial<Row> = {}): Row[] => [
    { itemId: SEED, qty, ...more },
    ...Array.from({ length: TIER1.bagSlots - SLOTS }, (_, i) => ({ itemId: HELD_ITEMS[i], qty: 1 })),
];
/** One each: an item with one stack is the last to go. */
const HELD_ITEMS = Object.values(ITEM_REGISTRY).filter(item => item.category === 'held' && !item.stackable).map(item => item.id);

const HELD = [
    { name: 'under', held: FITS - 1 },
    { name: 'at', held: FITS },
    { name: 'one over', held: FITS + 1 },
    { name: 'far over', held: 3 * STACK },
];
const ROOMS = [{ storage: 'free', room: Infinity }, { storage: 'nearly full', room: 2 }, { storage: 'full', room: 0 }];
const TABLE = HELD.flatMap(h => ROOMS.map(r => ({ ...h, ...r })));

/** Where every copy must be: the bag's slots full, storage to its room, the rest locked. */
function expected(held: number, room: number) {
    const over = Math.max(0, held - FITS);
    const fits = Math.min(over, room);
    return { bag: held - over, storage: (room === Infinity ? 0 : STACK - room) + fits, locked: over - fits };
}

describe('stacks that do not fit in the town bag', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it.each(TABLE)('$name what fits, storage $storage: every copy has a place, and a second visit moves nothing', async ({ held, room }) => {
            const s = setup(withSeeds(held), storageWithRoom(room));
            const { locked } = expected(held, room);
            const over = Math.max(0, held - FITS);
            expect(await s.save().moveBagExtrasToStorage()).toEqual(over > 0 ? [{ itemId: SEED, qty: over, locked }] : []);
            expect(s.count()).toEqual(expected(held, room));
            expect(s.receipts()).toEqual([]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
            expect(s.count()).toEqual(expected(held, room));
        });

        it.each(TABLE)('$name what fits, storage $storage: stopped at any write, the next visit finishes it', async ({ held, room }) => {
            for (let write = 1; ; write++) {
                const s = setup(withSeeds(held), storageWithRoom(room));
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
                    expect(write).toBe(held > FITS ? 5 : 1);
                    return;
                }
            }
        });

        it('a hoard of many items, stopped at any write: one list, no copy lost, and a stack of everything stays', async () => {
            // 10 + 10 + 5 + 5 slots, one Orb, two Bands: 33 for a bag of fewer
            const bag: Row[] = [
                { itemId: SEED, qty: 99, stickyQty: 12 },
                { itemId: 'reviser_seed', qty: 99 },
                { itemId: 'oran_berry', qty: 99 },
                { itemId: 'sitrus_berry', qty: 99 },
                { itemId: 'escape_orb', qty: 2 },
                { itemId: 'power_band', qty: 2 },
            ];
            const slots = async (s: ReturnType<typeof setup>) => rowSlotsUsed(await s.save().getBag());
            let whole: unknown;
            for (let write = 1; ; write++) {
                const s = setup(bag.map(row => ({ ...row })));
                expect(await slots(s)).toBeGreaterThan(TIER1.bagSlots);
                s.page.dieAt(write);
                const told = await s.save().moveBagExtrasToStorage().catch(() => null);
                const stopped = s.page.died();
                s.reload();
                await s.save().moveBagExtrasToStorage();
                expect(await slots(s), `write ${write}`).toBe(TIER1.bagSlots);
                const counts = Object.fromEntries(bag.map(({ itemId }) => [itemId, s.count(itemId)]));
                for (const { itemId, qty } of bag) {
                    const { bag: kept, storage, locked } = counts[itemId];
                    expect(kept + storage + locked, `${itemId}, write ${write}`).toBe(qty);
                    expect(kept).toBeGreaterThan(0);
                }
                // The stop changes nothing about what ends up where
                expect(whole ??= counts, `write ${write}`).toEqual(counts);
                expect(s.receipts()).toEqual([]);
                if (stopped) continue;
                expect(told!.map(({ itemId, qty }) => [itemId, qty])).toEqual(
                    bag.map(({ itemId }) => [itemId, counts[itemId].storage]).filter(([, qty]) => qty !== 0),
                );
                return;
            }
        });

        it('two stacks of one item stay when they fit', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT + 5 }]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
            expect(s.count()).toEqual({ bag: LIMIT + 5, storage: 0, locked: 0 });
        });

        it('stuck copies and the Egg stay whatever the slots', async () => {
            const s = setup([{ itemId: EGG_ITEM_ID, qty: 1 }, { itemId: SEED, qty: 40 * LIMIT, stickyQty: 40 * LIMIT }]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
            expect([s.count().bag, s.count(EGG_ITEM_ID).bag]).toEqual([40 * LIMIT, 1]);
        });

        it('a move stopped half way survives the bag being emptied before the next visit', async () => {
            const s = setup(withSeeds(FITS + 5));
            s.page.dieAt(2);
            await s.save().moveBagExtrasToStorage().catch(() => undefined);
            s.reload();
            expect(await s.save().removeFromBag(SEED, FITS)).toBe(true);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([{ itemId: SEED, qty: 5, locked: 0 }]);
            expect(s.count()).toEqual({ bag: 0, storage: 5, locked: 0 });
        });

        it('a hoard that comes back from another device is put right again', async () => {
            const s = setup(withSeeds(FITS + 5));
            await s.save().moveBagExtrasToStorage();
            await s.save().setBag(withSeeds(FITS + 7).map(({ itemId, qty }) => ({ itemId, qty, stickyQty: 0 })));
            expect(await s.save().moveBagExtrasToStorage()).toEqual([{ itemId: SEED, qty: 7, locked: 0 }]);
            expect(s.count()).toEqual({ bag: FITS, storage: 12, locked: 0 });
        });
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('moves nothing and writes nothing', async () => {
            const s = setup([{ itemId: SEED, qty: 30_000 }]);
            s.page.dieAt(1);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
            expect(s.page.died()).toBe(false);
            expect(s.count()).toEqual({ bag: 30_000, storage: 0, locked: 0 });
        });

        it('still finishes a move the limits left half way', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT, tutorialSkipReceipts: { 'bag-limit:x#7': true } }]);
            expect(await s.save().moveBagExtrasToStorage()).toEqual([{ itemId: SEED, qty: 7, locked: 0 }]);
            expect(s.count()).toEqual({ bag: LIMIT, storage: 7, locked: 0 });
        });
    });
});

describe('a team setting out takes one stack of each item', () => {
    useBagLimits(true);
    /** The owner's example (2026-12-25), and a bag with nothing to leave. */
    const TOWN = [{ held: 30 }, { held: 12 }, { held: LIMIT }];
    const CASES = TOWN.flatMap(t => ROOMS.map(r => ({ ...t, ...r })));
    const after = (held: number, room: number) => {
        const extra = Math.max(0, held - LIMIT);
        const fits = Math.min(extra, room);
        return { bag: held - extra, storage: (room === Infinity ? 0 : STACK - room) + fits, locked: extra - fits };
    };

    it.each(CASES)('$held Reviver Seeds, storage $storage: one stack is left to carry, every other copy is told and kept', async ({ held, room }) => {
        const s = setup([{ itemId: SEED, qty: held }, { itemId: 'power_band', qty: 3 }], storageWithRoom(room));
        const want = after(held, room);
        expect(await s.save().moveSetOutExtrasToStorage()).toEqual(held > LIMIT ? [{ itemId: SEED, qty: held - LIMIT, locked: want.locked }] : []);
        expect(s.count()).toEqual(want);
        expect(s.count('power_band').bag).toBe(3);
        expect(s.receipts()).toEqual([]);
        expect(await s.save().moveSetOutExtrasToStorage()).toEqual([]);
    });

    it.each(CASES)('$held Reviver Seeds, storage $storage: stopped at any write, no copy is lost or doubled', async ({ held, room }) => {
        for (let write = 1; ; write++) {
            const s = setup([{ itemId: SEED, qty: held }], storageWithRoom(room));
            const all = await s.inCloudCopy();
            s.page.dieAt(write);
            await s.save().moveSetOutExtrasToStorage().catch(error => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            s.reload();
            expect(await s.inCloudCopy(), `sent after write ${write}`).toBe(all);
            // The square is where the player comes back to, and sets out from again
            await s.save().moveBagExtrasToStorage();
            await s.save().moveSetOutExtrasToStorage();
            expect(s.count(), `stopped at write ${write}`).toEqual(after(held, room));
            expect(s.receipts()).toEqual([]);
            if (!stopped) return;
        }
    });

    it('30 Seeds: 10 go in; 12 come home and all 12 stay; next time 10 go in and 2 to storage', async () => {
        const s = setup([{ itemId: SEED, qty: 30 }]);
        expect(await s.save().moveSetOutExtrasToStorage()).toEqual([{ itemId: SEED, qty: 20, locked: 0 }]);
        await s.save().removeFromBag(SEED, 10, { includeSticky: true });
        expect(s.count()).toEqual({ bag: 0, storage: 20, locked: 0 });

        await s.save().returnLootToBag([{ itemId: SEED, qty: 10 }, { itemId: SEED, qty: 2 }], 'tiny-woods:7');
        expect(await s.save().moveBagExtrasToStorage()).toEqual([]);
        expect(s.count()).toEqual({ bag: 12, storage: 20, locked: 0 });

        expect(await s.save().moveSetOutExtrasToStorage()).toEqual([{ itemId: SEED, qty: 2, locked: 0 }]);
        expect(s.count()).toEqual({ bag: 10, storage: 22, locked: 0 });
    });

    it('going back to a parked run, what it holds counts toward the stack', async () => {
        const s = setup([{ itemId: SEED, qty: 9 }]);
        expect(await s.save().moveSetOutExtrasToStorage([{ itemKey: SEED, count: 4 }])).toEqual([{ itemId: SEED, qty: 3, locked: 0 }]);
        expect(s.count()).toEqual({ bag: 6, storage: 3, locked: 0 });
    });
});
