import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { QUICK_SLOTS_SETTING, QUICK_SLOT_COUNT, serializeQuickSlots } from '../../../shared/lib/quick-slots/quick-slots';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { SaveService } from './save.service';

/**
 * "Refill quick slots" in the save (owner 2026-12-27), counted copy by copy:
 * pressed once, twice and twice at once, and stopped at every write it makes.
 * What it plans is `bag-refill.spec.ts`'s.
 */
const SEED = 'reviver_seed';
const BERRY = 'oran_berry';
const BAND = 'power_band';
const SEEDS = bagLimitFor(SEED)!;
const BERRIES = bagLimitFor(BERRY)!;
const ITEMS = [SEED, BERRY, BAND];

interface Row { itemId: string; qty: number; stickyQty?: number; lockedQty?: number; tutorialSkipReceipts?: Record<string, boolean> }

function setup(bag: Row[], storage: Row[], slots: (string | null)[] = ITEMS) {
    const fake = fakeDatabaseService({
        profile: [{
            id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '',
            settings: { [QUICK_SLOTS_SETTING]: serializeQuickSlots(Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => slots[i] ?? null)) },
        }],
        bag: bag.map(row => ({ ...row })),
        storage: storage.map(row => ({ ...row })),
    });
    const { pmdBag, pmdStorage, pmdProfile } = fake.collections;
    const page = stopAtWrite([pmdBag, pmdStorage, pmdProfile] as unknown as FakeCollection<Record<string, unknown>>[]);
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    };
    load();
    const rows = (of: unknown) => (of as { rows: Row[] }).rows;
    const save = () => TestBed.inject(SaveService);
    const counts = (of: { itemId: string; qty: number; lockedQty?: number }[]) =>
        Object.fromEntries(ITEMS.map(id => [id, of.filter(row => row.itemId === id).reduce((sum, row) => sum + row.qty + (row.lockedQty ?? 0), 0)]));
    return {
        page,
        save,
        reload: () => {
            page.revive();
            load();
        },
        bag: async () => counts(await save().getBag()),
        storage: async () => counts(await save().getStorage()),
        /** Every copy the save sent to the cloud would hold. */
        inCloudCopy: async () => {
            const [held, kept] = [counts(await save().getBag({ moving: true })), counts(await save().getStorage({ moving: true }))];
            return Object.fromEntries(ITEMS.map(id => [id, held[id] + kept[id]]));
        },
        receipts: () => [...rows(pmdBag), ...rows(pmdStorage)].flatMap(row => Object.keys(row.tutorialSkipReceipts ?? {})),
    };
}

describe('SaveService.refillFavorites (owner 2026-12-29)', () => {
    useBagLimits(true);

    it('fills the starred items the same way, not the quick slots, and a second press moves nothing', async () => {
        const s = setup([{ itemId: SEED, qty: 4 }], [{ itemId: SEED, qty: 40 }, { itemId: BERRY, qty: 60 }, { itemId: BAND, qty: 3 }], [BAND]);
        await s.save().setFavoriteItem(BERRY, true);
        await s.save().setFavoriteItem(SEED, true);
        // In the order they were starred
        expect(await s.save().refillFavorites()).toEqual({
            wanted: 2, filled: [{ itemId: BERRY, qty: BERRIES }, { itemId: SEED, qty: SEEDS - 4 }], noStorage: [], noRoom: [],
        });
        const after = [{ [SEED]: SEEDS, [BERRY]: BERRIES, [BAND]: 0 }, { [SEED]: 44 - SEEDS, [BERRY]: 60 - BERRIES, [BAND]: 3 }];
        expect([await s.bag(), await s.storage()]).toEqual(after);
        expect((await s.save().refillFavorites())?.filled).toEqual([]);
        expect([await s.bag(), await s.storage()]).toEqual(after);
        expect(s.receipts()).toEqual([]);
    });

    it('has nothing to do with nothing starred', async () => {
        const s = setup([], [{ itemId: SEED, qty: 40 }]);
        expect(await s.save().refillFavorites()).toEqual({ wanted: 0, filled: [], noStorage: [], noRoom: [] });
    });
});

describe('SaveService.refillQuickSlots', () => {
    useBagLimits(true);

    const BAG: Row[] = [{ itemId: SEED, qty: 4, stickyQty: 1 }];
    // Berries: a few free and the rest waiting. One Band of three.
    const STORAGE: Row[] = [{ itemId: SEED, qty: 40 }, { itemId: BERRY, qty: 5, lockedQty: 60 }, { itemId: BAND, qty: 3 }];
    const FULL = { [SEED]: SEEDS + 1, [BERRY]: BERRIES, [BAND]: 1 };
    const LEFT = { [SEED]: 40 - (SEEDS - 3), [BERRY]: 65 - BERRIES, [BAND]: 2 };

    it('moves every item once and leaves no mark; a second press moves nothing', async () => {
        const s = setup(BAG, STORAGE);
        expect((await s.save().refillQuickSlots())?.filled).toEqual([
            { itemId: SEED, qty: SEEDS - 3 }, { itemId: BERRY, qty: BERRIES }, { itemId: BAND, qty: 1 },
        ]);
        expect([await s.bag(), await s.storage()]).toEqual([FULL, LEFT]);
        expect(await s.save().getStorage()).toContainEqual({ itemId: BERRY, qty: 0, lockedQty: 65 - BERRIES });
        expect(s.receipts()).toEqual([]);
        s.page.dieAt(1);
        expect(await s.save().refillQuickSlots()).toEqual({ wanted: 3, filled: [], noStorage: [], noRoom: [] });
        expect(s.page.died()).toBe(false);
    });

    it('two presses at once fill once', async () => {
        const s = setup(BAG, STORAGE);
        const [first, second] = await Promise.all([s.save().refillQuickSlots(), s.save().refillQuickSlots()]);
        expect([first?.filled.length, second?.filled.length]).toEqual([3, 0]);
        expect([await s.bag(), await s.storage()]).toEqual([FULL, LEFT]);
    });

    it('closed at any write: nothing is lost or doubled, and the next press finishes it', async () => {
        for (let write = 1; ; write++) {
            const s = setup(BAG, STORAGE);
            const all = await s.inCloudCopy();
            s.page.dieAt(write);
            await s.save().refillQuickSlots().catch(error => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            s.reload();
            // A save sent before the next visit to the counter
            expect(await s.inCloudCopy(), `sent after write ${write}`).toEqual(all);
            // What opening the counter, or walking into town, does
            await s.save().normalizeStorageOverflow();
            expect(s.receipts(), `marks after write ${write}`).toEqual([]);
            expect(await s.inCloudCopy(), `opened after write ${write}`).toEqual(all);
            await s.save().refillQuickSlots();
            expect([await s.bag(), await s.storage()], `stopped at write ${write}`).toEqual([FULL, LEFT]);
            if (stopped) continue;
            // Three items: out of storage, into the bag, and a mark off each
            expect(write).toBe(13);
            return;
        }
    });

    it('closed half way, then the bag spent before the next visit: the copies are not handed out again', async () => {
        const s = setup([], [{ itemId: SEED, qty: 40 }], [SEED]);
        s.page.dieAt(3); // out of storage and into the bag, both marks still on
        await s.save().refillQuickSlots().catch(() => undefined);
        s.reload();
        expect(await s.save().removeFromBag(SEED, SEEDS)).toBe(true);
        await s.save().normalizeStorageOverflow();
        expect([(await s.bag())[SEED], (await s.storage())[SEED]]).toEqual([0, 40 - SEEDS]);
        expect(s.receipts()).toEqual([]);
    });

    it('a full bag and an empty storage move nothing and write nothing', async () => {
        const full: Row[] = [{ itemId: 'tm_dig', qty: rankForRp(0).bagSlots }];
        const s = setup(full, STORAGE);
        s.page.dieAt(1);
        expect(await s.save().refillQuickSlots()).toEqual({ wanted: 3, filled: [], noStorage: [], noRoom: ITEMS });
        const empty = setup(BAG, []);
        empty.page.dieAt(1);
        expect(await empty.save().refillQuickSlots()).toEqual({ wanted: 3, filled: [], noStorage: ITEMS, noRoom: [] });
        expect([s.page.died(), empty.page.died()]).toEqual([false, false]);
    });
});
