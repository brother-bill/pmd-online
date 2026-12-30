import { withRunMemberIds } from '../save/member-ids';
import { signal } from '@angular/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
    addRxPlugin,
    createRxDatabase,
    randomToken,
    type RxCollection,
    type RxDatabase,
    type RxStorage,
} from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from './save-validation';
import { DatabaseService, type PmdRunState } from './database.service';
import { pmdRunStateSchema, RUN_COATS_TAKEN_MAX } from './database.schema';

/**
 * The run-state quicksave (doc 05 §4) — the RxDB doc behind refresh-resume
 * and the awaiting-rescue freeze — through the REAL `DatabaseService`
 * methods, the REAL schema and the same validation wrapper the app
 * opens its database with. Only the storage underneath differs: RxDB's
 * memory storage stands in for Dexie/IndexedDB, which jsdom does not have.
 *
 * "Survives a reload" is modelled the way a reload actually happens to the
 * database: the open RxDatabase is closed, and a brand-new one is opened by
 * name over the same storage — so what comes back was READ BACK from the
 * storage, not handed over by the object that wrote it. (That IndexedDB
 * itself keeps bytes across a page load is the browser's promise, not ours.)
 *
 * This replaced `e2e/tests/run-state.spec.ts`, which asserted exactly these
 * round-trips with two cold page boots each.
 */

type RunStateDb = RxDatabase<{ pmdRunState: RxCollection<PmdRunState> }>;

// The app registers this in DatabaseService's constructor, which is skipped
// here; a versioned collection will not open without it. `addRxPlugin` is
// idempotent, so a second registration in the same worker is a no-op.
addRxPlugin(RxDBMigrationSchemaPlugin);

/** Identity steps v1…v9 — every run-state bump added an optional field. */
const IDENTITY_MIGRATIONS = Object.fromEntries(
    Array.from({ length: pmdRunStateSchema.version }, (_, i) => [i + 1, (d: unknown) => d]),
);

/** One storage per test, and a unique name: the memory storage's collection
 *  states are module-level, so a shared name would leak rows across specs
 *  that land in the same worker (see CLAUDE.md, "Specs share module
 *  singletons"). `afterEach` removes the database, which drops them. */
let open: RunStateDb | null = null;

async function openDatabase(storage: RxStorage<unknown, unknown>, name: string) {
    const db = (await createRxDatabase({
        name,
        storage: validatedSaveStorage(storage),
        multiInstance: false,
    })) as unknown as RunStateDb;
    await db.addCollections({
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: IDENTITY_MIGRATIONS },
    });
    open = db;
    return db;
}

/**
 * The real service over an already-open database. Built WITHOUT its
 * constructor, which would open Dexie; the run-state methods only read
 * `ready` and `database`.
 */
function serviceOver(db: RunStateDb): DatabaseService {
    const service = Object.create(DatabaseService.prototype) as DatabaseService;
    Object.assign(service, { database: db, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve() });
    return service;
}

function harness() {
    const storage = getRxStorageMemory();
    const name = `pmd_run_state_${randomToken(8)}`;
    return {
        /** First page load. */
        boot: async () => serviceOver(await openDatabase(storage, name)),
        /** Close the database and open it again by name — the reload. */
        reload: async () => {
            await open?.close();
            return serviceOver(await openDatabase(storage, name));
        },
    };
}

afterEach(async () => {
    if (open && !open.closed) await open.remove();
    open = null;
});

describe('run-state quicksave (doc 05 §4)', () => {
    it('a quicksave survives a reload and clears on demand', async () => {
        const h = harness();
        let db = await h.boot();

        // Fresh install: no frozen run
        expect(await db.getRunState()).toBeNull();

        // The floor-boundary snapshot the dungeon scene writes
        await db.saveRunState({
            dungeonId: 'frosty-forest',
            runSeed: 987654321,
            floorNumber: 3,
            belly: 72,
            inventory: [{ itemKey: 'oran_berry', count: 2 }],
            status: 'active',
            rescueJobId: null,
        });

        // The mid-run refresh the quicksave exists for
        db = await h.reload();
        const restored = await db.getRunState();
        expect(restored).not.toBeNull();
        expect(restored!.dungeonId).toBe('frosty-forest');
        expect(restored!.runSeed).toBe(987654321); // same seed → same floors
        expect(restored!.floorNumber).toBe(3);
        expect(restored!.belly).toBe(72);
        expect(restored!.inventory).toEqual([{ itemKey: 'oran_berry', count: 2 }]);
        expect(restored!.status).toBe('active');

        // Resolution clears the doc — and it stays cleared across a reload
        await db.clearRunState();
        db = await h.reload();
        expect(await db.getRunState()).toBeNull();
    });

    it('the awaiting-rescue freeze round-trips with its job id', async () => {
        const h = harness();
        let db = await h.boot();

        await db.saveRunState({
            dungeonId: 'miracle-sea',
            runSeed: 42,
            floorNumber: 4,
            belly: 15,
            inventory: [],
            status: 'awaiting-rescue',
            rescueJobId: 1337,
        });

        db = await h.reload();
        const frozen = await db.getRunState();
        expect(frozen!.status).toBe('awaiting-rescue');
        expect(frozen!.rescueJobId).toBe(1337);

        // A later quicksave upserts the same per-activity doc rather than
        // parking a second one beside it
        await db.saveRunState({
            dungeonId: 'miracle-sea',
            runSeed: 42,
            floorNumber: 4,
            belly: 15,
            inventory: [],
            status: 'active',
            rescueJobId: null,
        });
        const thawed = await db.getRunState();
        expect(thawed!.status).toBe('active');
        expect(thawed!.rescueJobId).toBeNull();
        expect(await db.listRunStates()).toHaveLength(1);
    });
    it('gives each offline same-seed freeze a fresh persistent identity', async () => {
        const h = harness();
        let db = await h.boot();
        const input = { dungeonId: 'tiny-woods', runSeed: 42, floorNumber: 1, belly: 50,
            inventory: [], status: 'awaiting-rescue' as const };
        await db.saveRunState(input);
        const first = (await db.getRunState())!;
        expect(first.collapseSettlementId).toMatch(/^[0-9a-f-]{36}$/);
        db = await h.reload();
        expect((await db.getRunState())?.collapseSettlementId).toBe(first.collapseSettlementId);
        await db.clearRunState();
        await db.saveRunState(input);
        expect((await db.getRunState())?.collapseSettlementId).not.toBe(first.collapseSettlementId);
    });

    it('reads a run parked past a shortened dungeon as standing at its boss floor (2026-10-26)', async () => {
        const h = harness();
        let db = await h.boot();
        // Parked on B9F of Surrounded Sea, which had ten regular floors and
        // still has: that floor exists and is left alone.
        await db.saveRunState({ dungeonId: 'surrounded-sea', runSeed: 7, floorNumber: 9, belly: 40,
            inventory: [], status: 'active', rescueJobId: null });
        // Parked on B25F of Mt. Faraway when it had fifteen (B16F boss): it
        // has eleven regular floors now, so B25F is past the boss floor (B12F).
        await db.saveRunState({ dungeonId: 'mt-faraway', runSeed: 8, floorNumber: 25, belly: 40,
            inventory: [], status: 'awaiting-rescue', rescueJobId: 5 });
        // The Pit is endless: its depth is never clamped.
        await db.saveRunState({ dungeonId: 'the-pit', runSeed: 9, floorNumber: 140, belly: 40,
            inventory: [], status: 'active', rescueJobId: null });

        db = await h.reload();
        expect((await db.getRunState('surrounded-sea'))?.floorNumber).toBe(9);
        const faraway = (await db.getRunState('mt-faraway'))!;
        expect(faraway.floorNumber).toBe(12);
        expect(faraway.status).toBe('awaiting-rescue');
        expect((await db.getRunState('the-pit'))?.floorNumber).toBe(140);
    });

    it('a story guest standing at the park survives a reload, and so does null for none (v19, bug #7010)', async () => {
        const h = harness();
        let db = await h.boot();
        const storyGuest = {
            id: 'story-guest-tyranitar',
            level: 34,
            hp: 71,
            maxHp: 112,
            moves: ['crunch', 'rock-slide'],
            pp: [12, 8],
            moveLinks: [false],
        };
        const park = { runSeed: 3, floorNumber: 4, belly: 60, inventory: [], status: 'active' as const, rescueJobId: null };
        await db.saveRunState({ ...park, dungeonId: 'silent-chasm', storyGuest });
        await db.saveRunState({ ...park, dungeonId: 'tiny-woods', storyGuest: null });

        db = await h.reload();
        expect((await db.getRunState('silent-chasm'))?.storyGuest).toEqual(storyGuest);
        expect((await db.getRunState('tiny-woods'))?.storyGuest).toBeNull();

        // The schema bounds it: a fifth move is refused, not stored.
        await expect(
            db.saveRunState({ ...park, dungeonId: 'mt-steel', storyGuest: { ...storyGuest, moves: ['a', 'b', 'c', 'd', 'e'] } }),
        ).rejects.toThrow();
    });

    it('the floors\' coat salt and the shinies knocked out survive a reload (v20, owner 2026-12-19)', async () => {
        const h = harness();
        let db = await h.boot();
        const park = { runSeed: 3, floorNumber: 4, belly: 60, inventory: [], status: 'active' as const, rescueJobId: null };
        await db.saveRunState({ ...park, dungeonId: 'tiny-woods', coatSalt: 0x51a7, coatsTaken: [] });

        // A shiny knocked out mid-floor goes onto the row at once: a reload
        // before the next quicksave must not stand it up again.
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 6)).toBe(true);
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 2)).toBe(true);
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 6)).toBe(true);
        // …but only on this run's row of this floor
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 5, 1)).toBe(false);
        expect(await db.noteRunCoatTaken('tiny-woods', 99, 4, 1)).toBe(false);
        expect(await db.noteRunCoatTaken('mt-steel', 3, 4, 1)).toBe(false);

        db = await h.reload();
        const row = await db.getRunState('tiny-woods');
        expect(row?.coatSalt).toBe(0x51a7);
        expect(row?.coatsTaken).toEqual([2, 6]);
        expect(await db.getRunState('mt-steel')).toBeNull();

        // The schema bounds the salt as a run start does: a positive int32.
        await expect(db.saveRunState({ ...park, dungeonId: 'mt-steel', coatSalt: 0 })).rejects.toThrow();
    });

    it('the run\'s number survives a reload (v25, doc 28 §3.1.4)', async () => {
        const h = harness();
        let db = await h.boot();
        const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
        const park = { runSeed: 3, floorNumber: 4, belly: 60, inventory: [], status: 'active' as const, rescueJobId: null, coatSalt: 5 };
        await db.saveRunState({ ...park, dungeonId: 'tiny-woods', numberKey });
        db = await h.reload();
        expect(await db.getRunState('tiny-woods')).toMatchObject({ coatSalt: 5, numberKey });
        await expect(db.saveRunState({ ...park, dungeonId: 'mt-steel', numberKey: 'number-1' })).rejects.toThrow();
    });

    it('a number that came on the way is on the row at once, beside the salt of the floors before it, and survives a reload (v29, doc 28 §3.1.4)', async () => {
        const h = harness();
        let db = await h.boot();
        const lateNumber = { numberKey: '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02', coatSalt: 1000, fromFloor: 5 }; // gitleaks:allow (a fixture run number, not a secret)
        const park = { runSeed: 3, floorNumber: 4, belly: 60, inventory: [], status: 'active' as const, rescueJobId: null, coatSalt: 5 };
        await db.saveRunState({ ...park, dungeonId: 'tiny-woods', numberAskDay: '2027-01-04' });
        await db.noteRunLateNumber('tiny-woods', 99, lateNumber);
        expect(await db.getRunState('tiny-woods')).toMatchObject({ numberAskDay: '2027-01-04' });
        await db.noteRunLateNumber('tiny-woods', 3, lateNumber);
        await db.noteRunLateNumber('mt-steel', 3, lateNumber);
        db = await h.reload();
        const row = await db.getRunState('tiny-woods');
        expect(row).toMatchObject({ coatSalt: 5, belly: 60, lateNumber });
        expect(row).not.toHaveProperty('numberAskDay');
        expect(await db.getRunState('mt-steel')).toBeNull();
        await expect(db.saveRunState({ ...park, dungeonId: 'mt-steel', lateNumber: { ...lateNumber, fromFloor: 1 } })).rejects.toThrow();
    });

    it('the floors its shortcuts skipped survive a reload, and a run without any has no field (v26, doc 105)', async () => {
        const h = harness();
        let db = await h.boot();
        const park = { runSeed: 3, floorNumber: 25, belly: 60, inventory: [], status: 'active' as const, rescueJobId: null };
        await db.saveRunState({ ...park, dungeonId: 'tiny-woods', shortcuts: { skipped: 10, landing: 25 } });
        await db.saveRunState({ ...park, dungeonId: 'mt-blaze' });
        db = await h.reload();
        expect((await db.getRunState('tiny-woods'))?.shortcuts).toEqual({ skipped: 10, landing: 25 });
        expect(await db.getRunState('mt-blaze')).not.toHaveProperty('shortcuts');
        await expect(db.saveRunState({ ...park, dungeonId: 'mt-steel', shortcuts: { skipped: 0, landing: 25 } })).rejects.toThrow();
    });

    it('the order a Pit run set out in survives a reload, and a run without one has no field (v27, doc 106 §5.3)', async () => {
        const h = harness();
        let db = await h.boot();
        const park = { runSeed: 3, floorNumber: 1, belly: 100, inventory: [], status: 'active' as const, rescueJobId: null };
        const pitOrder = { pitDay: '2027-01-04', pitRule: 1 };
        await db.saveRunState({ ...park, dungeonId: 'the-pit', mode: 'pit', pitOrder });
        await db.saveRunState({ ...park, dungeonId: 'mt-blaze' });
        db = await h.reload();
        expect((await db.getRunState('the-pit'))?.pitOrder).toEqual(pitOrder);
        expect(await db.getRunState('mt-blaze')).not.toHaveProperty('pitOrder');
        await expect(db.saveRunState({ ...park, dungeonId: 'the-pit', pitOrder: { pitRule: -1 } })).rejects.toThrow();
    });

    it('keeps who was sent home, under the id a member goes by after the register named it (v28)', async () => {
        const h = harness();
        let db = await h.boot();
        await db.saveRunState({ dungeonId: 'mt-blaze', runSeed: 3, floorNumber: 1, belly: 100, inventory: [], status: 'active', rescueJobId: null, sentHome: ['r1', 'r2'] });
        db = await h.reload();
        const row = (await db.getRunState('mt-blaze'))!;
        expect(row.sentHome).toEqual(['r1', 'r2']);
        expect(withRunMemberIds(row, id => (id === 'r1' ? 'srv-1' : id)).sentHome).toEqual(['srv-1', 'r2']);
        expect(withRunMemberIds(row, id => id)).toBe(row);
    });

    it('a beaten shiny\'s question goes down with its mark, survives a reload, and comes off once answered (v24)', async () => {
        const h = harness();
        let db = await h.boot();
        const inventory = [{ itemKey: 'oran_berry', count: 2 }];
        const ask = { species: 'Spinda', level: 9, moves: ['Tackle', 'Uproar'], floor: 4, draw: 6, x: 11, y: 3, spotSeed: 0xffffffff };
        const other = { species: 'Zubat', level: 7, moves: [], floor: 4, draw: 0, x: 0, y: 0 };
        await db.saveRunState({ dungeonId: 'tiny-woods', runSeed: 3, floorNumber: 4, belly: 60, inventory, status: 'active', rescueJobId: null, coatSalt: 5 });
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 5, 6, ask)).toBe(false);
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 6, ask)).toBe(true);
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 6, ask)).toBe(true);
        // Marked before anybody knew it was ours to ask
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 0)).toBe(true);
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 0, other)).toBe(true);

        db = await h.reload();
        expect(await db.getRunState('tiny-woods')).toMatchObject({ coatsTaken: [0, 6], recruitAsks: [ask, other] });

        await db.closeRunRecruitAsk('tiny-woods', 99, ask);
        await db.closeRunRecruitAsk('mt-steel', 3, ask);
        await db.closeRunRecruitAsk('tiny-woods', 3, { floor: 4, draw: 1 });
        expect((await db.getRunState('tiny-woods'))?.recruitAsks).toEqual([ask, other]);
        await db.closeRunRecruitAsk('tiny-woods', 3, ask);
        expect((await db.getRunState('tiny-woods'))?.recruitAsks).toEqual([other]);
        await db.closeRunRecruitAsk('tiny-woods', 3, other);

        db = await h.reload();
        const row = await db.getRunState('tiny-woods');
        expect(row).not.toHaveProperty('recruitAsks');
        expect(row).toMatchObject({ coatsTaken: [0, 6], inventory, floorNumber: 4 });
    });

    it('a boss that joined is on the row at once and survives a reload, with the run\'s bag (v21, owner 2026-12-23)', async () => {
        const h = harness();
        let db = await h.boot();
        const inventory = [{ itemKey: 'oran_berry', count: 2 }];
        const park = { runSeed: 3, floorNumber: 4, belly: 60, inventory, money: 90, status: 'active' as const, rescueJobId: null };
        await db.saveRunState({ ...park, dungeonId: 'tiny-woods' });

        // Another run's row, a missing one and a floor already left are not it
        expect(await db.noteRunBossTaken('tiny-woods', 99, 4)).toBe(false);
        expect(await db.noteRunBossTaken('mt-steel', 3, 4)).toBe(false);
        expect(await db.noteRunBossTaken('tiny-woods', 3, 3)).toBe(false);
        expect((await db.getRunState('tiny-woods'))?.bossTakenFloor).toBeUndefined();

        expect(await db.noteRunBossTaken('tiny-woods', 3, 4)).toBe(true);
        db = await h.reload();
        let row = await db.getRunState('tiny-woods');
        expect(row).toMatchObject({ bossTakenFloor: 4, inventory, money: 90, floorNumber: 4, status: 'active' });

        // A join that failed gives the mark back, and nothing else moves
        expect(await db.noteRunBossTaken('tiny-woods', 3, 4, false)).toBe(true);
        db = await h.reload();
        row = await db.getRunState('tiny-woods');
        expect(row).not.toHaveProperty('bossTakenFloor');
        expect(row).toMatchObject({ inventory, money: 90 });
    });

    it('marks a row parked on the floor above too: its resume reaches the same boss', async () => {
        const h = harness();
        const db = await h.boot();
        await db.saveRunState({ dungeonId: 'tiny-woods', runSeed: 3, floorNumber: 3, belly: 60, inventory: [], status: 'active', rescueJobId: null });
        expect(await db.noteRunBossTaken('tiny-woods', 3, 4)).toBe(true);
        expect((await db.getRunState('tiny-woods'))?.bossTakenFloor).toBe(4);
    });

    it('holds no more knocked-out shinies than the row can store', async () => {
        const h = harness();
        const db = await h.boot();
        const coatsTaken = Array.from({ length: RUN_COATS_TAKEN_MAX }, (_, i) => i);
        await db.saveRunState({ dungeonId: 'tiny-woods', runSeed: 3, floorNumber: 4, belly: 60, inventory: [], status: 'active', rescueJobId: null, coatsTaken });
        expect(await db.noteRunCoatTaken('tiny-woods', 3, 4, 9000)).toBe(false);
        expect((await db.getRunState('tiny-woods'))?.coatsTaken).toEqual(coatsTaken);
    });
});
