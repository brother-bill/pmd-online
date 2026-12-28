import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { isPitRestockFloor, PIT_ID } from '../../../shared/config/pit-config';
import { splitIntoStacks } from '../../../shared/lib/items/item-stacking';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { SaveService } from './save.service';

/**
 * The day the bag limits go on (doc 104 §7, #7903): one save from the day
 * before, with more of everything than a bag now takes, played through its
 * first visits as the game ships. Every copy is counted before and after, in
 * the bag, in storage with its locked part, in each parked run and in what is
 * still owed.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const STACK = BALANCE.itemStackCap;
const TIER1 = rankForRp(0);
const PIT_SEED = 7;

interface Counts extends Record<string, number> { bag: number; storage: number; locked: number; pit: number; sos: number; owed: number }
type Goods = { itemId: string; qty: number; lockedQty?: number }[];

const parkedRun = (dungeonId: string, status: PmdRunState['status'], count: number) => ({
    id: dungeonId, dungeonId, runSeed: PIT_SEED, floorNumber: 90, belly: 80, status, updatedAt: '2026-12-26T00:00:00.000Z',
    // As the old build wrote it: 99 to a slot
    inventory: [...Array.from({ length: Math.floor(count / STACK) }, () => ({ itemKey: SEED, count: STACK })), { itemKey: SEED, count: count % STACK }],
});

/** 99 Reviver Seeds in town, 140 in a parked Pit run, 105 in a run waiting for a rescue, and storage as given. */
function theDayBefore(storage: Goods) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: [{ itemId: SEED, qty: 99 }],
        // Copies: the fake writes into the rows it is given
        storage: storage.map(row => ({ ...row })) as unknown as Record<string, unknown>[],
        runStates: [parkedRun(PIT_ID, 'active', 140), { ...parkedRun('tiny-woods', 'awaiting-rescue', 105), walletAtCollapse: 0 }] as unknown as Record<string, unknown>[],
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    const save = TestBed.inject(SaveService);
    const { pmdBag, pmdStorage, pmdRunState, pmdPendingGrants } = fake.collections;
    const run = (dungeonId: string) => (pmdRunState.rows as unknown as PmdRunState[]).find(row => row.dungeonId === dungeonId);
    const inRun = (dungeonId: string) => (run(dungeonId)?.inventory ?? []).reduce((sum, { itemKey, count }) => sum + (itemKey === SEED ? count : 0), 0);
    const goods = (rows: unknown) => (rows as Goods).filter(row => row.itemId === SEED);
    const count = (): Counts => ({
        bag: goods(pmdBag.rows)[0]?.qty ?? 0,
        storage: goods(pmdStorage.rows)[0]?.qty ?? 0,
        locked: goods(pmdStorage.rows)[0]?.lockedQty ?? 0,
        pit: inRun(PIT_ID),
        sos: inRun('tiny-woods'),
        owed: goods(pmdPendingGrants.rows).reduce((sum, row) => sum + row.qty, 0),
    });
    const all = () => Object.values(count()).reduce((sum, n) => sum + n, 0);
    return { fake, save, run, count, all };
}

const EMPTY: Goods = [];
/** Kangaskhan at her limit, a full stack of Reviver Seeds in it. */
const FULL: Goods = [{ itemId: 'tm_dig', qty: TIER1.storageCap - 1 }, { itemId: SEED, qty: STACK }];

describe('the day the bag limits go on', () => {
    it('they are on as shipped, and 99 Reviver Seeds are ten stacks', () => {
        expect(BALANCE.bagLimits.enabled).toBe(true);
        expect(splitIntoStacks(SEED, 99)).toHaveLength(Math.ceil(99 / LIMIT));
    });

    it.each([{ name: 'empty', storage: EMPTY, had: 0 }, { name: 'full', storage: FULL, had: STACK }])(
        'storage $name: the first visit to town, setting out and coming home lose no copy', async ({ name, storage, had }) => {
            const s = theDayBefore(storage);
            expect(s.count()).toEqual({ bag: 99, storage: had, locked: 0, pit: 140, sos: 105, owed: 0 });
            const everything = s.all();

            // Town: ten stacks fit in the bag, so nothing moves and nothing is said
            expect(await s.save.moveBagExtrasToStorage()).toEqual([]);
            expect(s.count()).toMatchObject({ bag: 99, storage: had });

            // Setting out: one stack goes in; the other 89 are in storage, locked where it is full
            const locked = name === 'full' ? 99 - LIMIT : 0;
            expect(await s.save.moveSetOutExtrasToStorage()).toEqual([{ itemId: SEED, qty: 99 - LIMIT, locked }]);
            expect(s.count()).toEqual({ bag: LIMIT, storage: had + 99 - LIMIT - locked, locked, pit: 140, sos: 105, owed: 0 });
            expect(s.all()).toBe(everything);

            // Down with the ten, home with 34
            await s.save.removeFromBag(SEED, LIMIT, { includeSticky: true });
            await s.save.returnLootToBag([{ itemId: SEED, qty: 34 }], 'thunderwave-cave:3');
            expect(s.count().bag).toBe(34);
            expect(s.all()).toBe(everything + 24);
        },
    );

    it('the parked Pit run keeps its 140 through the visits, and its next restock is a floor like any other run\'s', async () => {
        const s = theDayBefore(EMPTY);
        await s.save.moveBagExtrasToStorage();
        await s.save.moveSetOutExtrasToStorage();
        await s.save.normalizeStorageOverflow();
        expect(s.run(PIT_ID)?.inventory).toEqual([{ itemKey: SEED, count: 99 }, { itemKey: SEED, count: 41 }]);
        expect(Array.from({ length: 30 }, (_, i) => 100 + i).filter(floor => isPitRestockFloor(PIT_SEED, floor))).toHaveLength(1);
    });

    it.each([{ name: 'empty', storage: EMPTY, had: 0 }, { name: 'full', storage: FULL, had: STACK }])(
        'storage $name: the SOS given up banks half of its 105 as before, all of it in storage', async ({ name, storage, had }) => {
            const s = theDayBefore(storage);
            expect(await s.save.settleFrozenCollapse(s.run('tiny-woods')!, () => true)).toBe(true);
            // Half of the item, not of each stack: 52, where 99 and 6 apart are 49 + 3
            const full = name === 'full';
            expect(s.count()).toEqual({ bag: 99, storage: had + (full ? 0 : 52), locked: full ? 52 : 0, pit: 140, sos: 0, owed: 0 });
        },
    );

    it('an SOS bag in the new stacks loses half of the item too, not a copy more for each stack', async () => {
        const s = theDayBefore(EMPTY);
        const frozen = s.run('tiny-woods')!;
        const orbs = splitIntoStacks('escape_orb', 9);
        expect(orbs.length).toBeGreaterThan(1);
        (frozen as { inventory: unknown }).inventory = orbs;
        expect(await s.save.settleFrozenCollapse(frozen, () => true)).toBe(true);
        expect((await s.save.getStorage()).find(row => row.itemId === 'escape_orb')?.qty).toBe(4);
    });
});

describe('a bag filled when a stack was smaller (owner 2026-12-27)', () => {
    it.each(['apple_red', 'oran_berry', 'max_elixir'])('%s: all of it stays in town, and one stack of today sets out', async itemId => {
        const stack = bagLimitFor(itemId)!;
        const s = theDayBefore(EMPTY);
        await s.save.setBag([{ itemId, qty: stack + 1 }]);
        expect(await s.save.moveBagExtrasToStorage()).toEqual([]);
        expect(await s.save.moveSetOutExtrasToStorage()).toEqual([{ itemId, qty: 1, locked: 0 }]);
        expect(await s.save.getBag()).toEqual([expect.objectContaining({ itemId, qty: stack })]);
        expect(await s.save.moveSetOutExtrasToStorage()).toEqual([]);
    });
});
