import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene modules pull in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import {
    pmdBagSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../../core/services/database/database.schema';
import { DatabaseService, type PmdRunState } from '../../../../core/services/database/database.service';
import { validatedSaveStorage } from '../../../../core/services/database/save-validation';
import { SaveService } from '../../../../core/services/save/save.service';
import { parkedRunMoneyFlag } from '../../../../core/services/save/suspended-runs';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { HubWorldScene } from './hub-world.scene';

/**
 * A parked run's Poké comes home once. Every way a parked row ends pays the
 * run-locked Poké and then deletes the row, and a delete that failed left
 * the row to be ended again, and paid again. The payment now leaves a
 * receipt in the same profile write (`SaveService.creditParkedRunMoney`).
 *
 * Driven through the real scene methods, over the real `SaveService` and
 * `DatabaseService` on an in-memory save. The runs carry no items: how the
 * bag comes home is not this spec's.
 */

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

const DUNGEON = DUNGEON_REGISTRY[0];
const WALLET = 200;
const FOUND = 120;
const DELETE_FAILED = new Error('delete refused');

async function harness() {
    opened = await createRxDatabase({
        name: `parked_money_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
    });
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    await save.updateProfile({ money: WALLET, storyFlags: {} });

    /** Park a run the way a quicksave does, and read its row back. */
    const park = async (runSeed = 7, money = FOUND): Promise<PmdRunState> => {
        await db.saveRunState({
            dungeonId: DUNGEON.id, runSeed, floorNumber: 3, belly: 80, inventory: [], status: 'active', money,
        });
        return (await db.getRunState(DUNGEON.id))!;
    };
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        db,
        save,
        runDisplayName: (id: string) => id,
        storyText: (key: string) => key,
    });
    const reports: unknown[] = [];
    const dungeon = Object.assign(Object.create(DungeonScene.prototype) as object, {
        db,
        saveService: save,
        crashReports: { reportRejection: () => (error: unknown) => { reports.push(error); } },
        run: {
            hasResume: () => false, isActive: () => true, isDojo: () => false, isPit: () => false, raidWeekKey: () => null,
            dungeon: () => DUNGEON, runSeed: () => 99, isFollowingParty: () => false,
        },
    });
    const call = (proto: object, self: object, name: string, ...args: unknown[]) =>
        (proto as Record<string, (...args: unknown[]) => Promise<unknown>>)[name].call(self, ...args);

    return {
        db,
        save,
        park,
        reports,
        money: async () => (await save.getProfile()).money,
        parked: () => db.getRunState(DUNGEON.id),
        failNextDelete: () => vi.spyOn(db, 'clearRunState').mockRejectedValueOnce(DELETE_FAILED),
        /** Abandon on the expedition board, and a raid from a past week. */
        retire: (state: PmdRunState) => call(HubWorldScene.prototype, hub, 'retireParkedRun', state),
        /** A row that cannot be resumed. */
        returnUnresumable: (state: PmdRunState) =>
            call(HubWorldScene.prototype, hub, 'returnUnresumableRun', state, 'unknown-dungeon'),
        /** A fresh entry over another run's row, which reports a failure rather than throwing. */
        replace: () => call(DungeonScene.prototype, dungeon, 'guardSavedRun'),
    };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe("a parked run's Poké comes home once", () => {
    const ENDINGS = [
        ['abandoned from the board', 'retire'],
        ['that cannot be resumed', 'returnUnresumable'],
    ] as const;

    it.each(ENDINGS)('a run %s is credited once, with its receipt, and its row goes', async (_name, end) => {
        const h = await harness();
        const state = await h.park();

        await h[end](state);

        const profile = await h.save.getProfile();
        expect(profile.money).toBe(WALLET + FOUND);
        expect(profile.storyFlags).toEqual({ [parkedRunMoneyFlag(state)]: true });
        expect(await h.parked()).toBeNull();
    });

    it.each(ENDINGS)('a run %s whose delete failed credits nothing on the retry', async (_name, end) => {
        const h = await harness();
        const state = await h.park();
        h.failNextDelete();

        await expect(h[end](state)).rejects.toBe(DELETE_FAILED);
        expect(await h.money()).toBe(WALLET + FOUND);

        // The row is still there, and the next square entry reads it again
        await h[end]((await h.parked())!);
        expect(await h.money()).toBe(WALLET + FOUND);
        expect(await h.parked()).toBeNull();
    });

    it('a replaced run is credited once, whichever way it ends next', async () => {
        const h = await harness();
        await h.park();

        h.failNextDelete();
        await h.replace();
        expect(h.reports).toEqual([DELETE_FAILED]);
        expect(await h.money()).toBe(WALLET + FOUND);

        // Abandoned from the board, whose delete fails too, then replaced again
        h.failNextDelete();
        await expect(h.retire((await h.parked())!)).rejects.toBe(DELETE_FAILED);
        await h.replace();
        expect(h.reports).toEqual([DELETE_FAILED]);
        expect(await h.money()).toBe(WALLET + FOUND);
        expect(await h.parked()).toBeNull();
    });

    it('the retry still says the Poké is in the wallet: the first pass threw before it could', async () => {
        const h = await harness();
        const state = await h.park();
        h.failNextDelete();
        await expect(h.returnUnresumable(state)).rejects.toBe(DELETE_FAILED);

        expect(await h.returnUnresumable(state)).toEqual([
            'story.hub.parked.retired.unknown',
            'story.hub.parked.retired.money',
        ]);
    });

    it('a later run parked in the same dungeon on the same seed is paid its own Poké', async () => {
        const h = await harness();
        const first = await h.park();
        await h.retire(first);
        await vi.waitFor(() => expect(new Date().toISOString()).not.toBe(first.updatedAt));

        await h.retire(await h.park(first.runSeed, 30));
        expect(await h.money()).toBe(WALLET + FOUND + 30);
    });

    it('a run that found no Poké leaves the profile alone', async () => {
        const h = await harness();
        const before = await h.save.getProfile();
        await h.retire(await h.park(7, 0));
        expect(await h.save.getProfile()).toEqual(before);
        expect(await h.parked()).toBeNull();
    });
});
