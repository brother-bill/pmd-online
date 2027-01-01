import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene module pulls in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import { SosWalletReturnService } from '../services/sos-wallet-return.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-cancelled';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import {
    pmdBagSchema,
    pmdHomeSchema,
    pmdLocalSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../core/services/database/database.schema';

/**
 * The dungeon's own door onto a saved run whose wallet is still held
 * (`guardSavedRun`'s adopt), when the account changes while that wallet is
 * handed back: the run is not entered, the player is back in the square, and
 * neither account's save is written to.
 *
 * The real `initTurnSystem` over the real `SaveService`, `DatabaseService`,
 * `DungeonRunService` and `SosWalletReturnService`. Each account's save is a
 * database of its own, so both can be read after the switch. Everything else
 * the scene reaches is an inert stand-in, as in `entry-save.spec.ts`.
 */

const DUNGEON = DUNGEON_REGISTRY[0];
const SEED = 77;

addRxPlugin(RxDBMigrationSchemaPlugin);
const opened: RxDatabase[] = [];
const collection = (schema: { version: number }) => ({
    schema,
    migrationStrategies: Object.fromEntries(Array.from({ length: schema.version }, (_, i) => [i + 1, (d: unknown) => d])),
});

async function openSave(): Promise<RxDatabase> {
    const database = await createRxDatabase({
        name: `refused_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    opened.push(database);
    await database.addCollections({
        pmdProfile: collection(pmdProfileSchema),
        pmdBag: collection(pmdBagSchema),
        pmdHome: collection(pmdHomeSchema),
        pmdStorage: collection(pmdStorageSchema),
        pmdLocal: collection(pmdLocalSchema),
        pmdRunState: collection(pmdRunStateSchema),
    } as unknown as Parameters<RxDatabase['addCollections']>[0]);
    return database;
}

/** Every document of a save, revisions included: equal means nothing wrote to it. */
async function contents(database: RxDatabase): Promise<Record<string, unknown[]>> {
    const all: Record<string, unknown[]> = {};
    for (const [name, rows] of Object.entries(database.collections)) {
        all[name] = (await rows.find().exec()).map((doc: { toJSON(withMeta: boolean): unknown }) => doc.toJSON(true));
    }
    return all;
}

/** Every property is another one, every call returns one, and it is not a thenable. */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

async function harness() {
    const mine = await openSave();
    const theirs = await openSave();
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: mine,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    const auth = { accountVersion: 1, isSignedIn: () => true };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: db },
            { provide: PmdAuthService, useValue: auth },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const save = TestBed.inject(SaveService);
    const run = TestBed.inject(DungeonRunService);
    const sosWallet = TestBed.inject(SosWalletReturnService);
    const store = TestBed.inject(DungeonTurnStore);
    store.endDungeon();
    run.endRun();

    /** A team rescued in this dungeon, its 200 Poké held by the run, and a bag at home. */
    const stock = async (runSeed: number) => {
        await save.updateProfile({ money: 200, bankMoney: 700, storyFlags: {} });
        await save.addToBag('oran_berry', 4);
        await db.saveRunState({
            dungeonId: DUNGEON.id, runSeed, floorNumber: 2, belly: 50, status: 'awaiting-rescue', rescueJobId: 42,
            inventory: [{ itemKey: 'heal_seed', count: 2, sticky: false }],
        });
        await save.holdSosWallets();
        await save.earnMoney(50);
        const row = (await db.getRunState(DUNGEON.id))!;
        await db.saveRunState({ ...row, status: 'active' });
    };
    // The other account has a run of its own in the same dungeon, the row a
    // fresh entry's save would be written over.
    (db as unknown as { database: RxDatabase }).database = theirs;
    await stock(SEED + 1);
    (db as unknown as { database: RxDatabase }).database = mine;
    await stock(SEED);

    const changeScene = vi.fn();
    const openAcquisitionRun = vi.fn(() => { throw new Error('the floor was built'); });
    const reports: unknown[] = [];
    const own = Object.assign(Object.create(DungeonScene.prototype) as object, {
        db, run, sosWallet, changeScene, openAcquisitionRun,
        saveService: save,
        rosterIdentity: new RosterIdentityService(),
        dungeonTurnStore: store,
        crashReports: { reportRejection: () => (error: unknown) => { reports.push(error); } },
        player: { destroy: vi.fn() },
        leaderEntry: undefined,
        pendingVitalsRestore: null,
        turnsOnFloorCarry: undefined,
        carriedBagCustody: undefined,
        sceneVisit: {},
        loadEntryKind: 'fresh',
        cleanupTurnSystem: vi.fn(),
        runDungeonName: () => 'Test Woods',
    });
    const scene = new Proxy(own, {
        get: (target, key, receiver) => (key in target ? Reflect.get(target, key, receiver) : inert),
    });
    const method = (name: string) =>
        (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

    return {
        mine, theirs, db, auth, run, store, sosWallet, changeScene, openAcquisitionRun, reports,
        said: () => TestBed.inject(ScreenNoticeService).current()?.text,
        /** Another account signs in, and its save takes this one's place. */
        switchAccount: () => {
            auth.accountVersion++;
            void db.replaceSave(async () => { (db as unknown as { database: RxDatabase }).database = theirs; });
        },
        enter: () => method('initTurnSystem').call(scene, 4, 4, true) as Promise<void>,
        shutDown: () => method('onShutdown').call(scene),
    };
}

afterEach(async () => {
    vi.restoreAllMocks();
    for (const database of opened.splice(0)) await database.remove();
});

describe('a saved run at the dungeon door, when the save changes hands while its wallet is handed back', () => {
    it.each(['before the wallet is read', 'while the wallet is read'])(
        'an account switch %s leaves both saves untouched, and the player in the square', async when => {
            const h = await harness();
            const before = { mine: await contents(h.mine), theirs: await contents(h.theirs) };
            h.run.startRun(DUNGEON, SEED);
            const handBack = h.sosWallet.handBack.bind(h.sosWallet);
            vi.spyOn(h.sosWallet, 'handBack').mockImplementationOnce(state => {
                if (when === 'while the wallet is read') {
                    const listRunStates = h.db.listRunStates.bind(h.db);
                    vi.spyOn(h.db, 'listRunStates').mockImplementationOnce(async () => {
                        const rows = await listRunStates();
                        h.switchAccount();
                        return rows;
                    });
                    return handBack(state);
                }
                const answer = handBack(state);
                h.switchAccount();
                return answer;
            });

            await expect(h.enter()).rejects.toBeInstanceOf(SceneLoadCancelled);

            expect(h.changeScene).toHaveBeenCalledOnce();
            expect(h.openAcquisitionRun).not.toHaveBeenCalled();
            expect(h.run.isActive()).toBe(false);
            expect(h.run.hasResume()).toBe(false);
            expect(h.store.dungeonActive()).toBe(false);
            expect(h.said()).toBeUndefined();

            // The scene shuts down on the way, and that writes nothing either
            h.shutDown();
            await new Promise(resolve => setTimeout(resolve, 0));
            await h.db.saveSettled();
            expect((h.db as unknown as { database: RxDatabase }).database).toBe(h.theirs);
            expect(await contents(h.mine)).toEqual(before.mine);
            expect(await contents(h.theirs)).toEqual(before.theirs);
            expect(h.reports).toEqual([]);
        },
    );

    it('with no switch the same door goes on into the run, its wallet handed back', async () => {
        const h = await harness();
        h.run.startRun(DUNGEON, SEED);

        await expect(h.enter()).rejects.toThrow('the floor was built');

        expect(h.changeScene).not.toHaveBeenCalled();
        expect(h.store.floorNumber()).toBe(2);
        expect(h.said()).toBe('story.rescue.wallet-back');
    });

    it.each(['a read', 'a write'])('%s that fails part way through handing an old run back: back to the square, the run kept, and its goods home once', async what => {
        const h = await harness();
        const save = TestBed.inject(SaveService);
        await h.db.saveRunState({
            dungeonId: DUNGEON.id, runSeed: SEED, floorNumber: 2, belly: 50, status: 'active', money: 30,
            inventory: [{ itemKey: 'heal_seed', count: 2, sticky: false }, { itemKey: 'reviver_seed', count: 1, sticky: false }],
        });
        const { money } = await save.getProfile();
        const failure = new Error(`${what} failed`);
        const bag = h.mine.collections['pmdBag'];
        // The first item is home by the time the second one's turn fails.
        const insert = bag.insert.bind(bag);
        const find = bag.findOne.bind(bag);
        const second = (id: unknown) => JSON.stringify(id ?? null).includes('reviver_seed');
        if (what === 'a write') {
            vi.spyOn(bag, 'insert').mockImplementation(async row => {
                if (second(row)) throw failure;
                return insert(row);
            });
        } else {
            vi.spyOn(bag, 'findOne').mockImplementation((id => {
                if (second(id)) throw failure;
                return find(id);
            }) as typeof bag.findOne);
        }
        // Another run of the same dungeon, whose entry save goes to that row.
        h.run.startRun(DUNGEON, SEED + 5);
        await expect(h.enter()).rejects.toBeInstanceOf(SceneLoadCancelled);

        expect(h.changeScene).toHaveBeenCalledOnce();
        expect(h.run.isActive()).toBe(false);
        expect(h.reports).toEqual([failure]);
        expect(await h.db.getRunState(DUNGEON.id)).toMatchObject({ runSeed: SEED, inventory: [{ itemKey: 'heal_seed' }, { itemKey: 'reviver_seed' }] });

        vi.restoreAllMocks();
        h.run.startRun(DUNGEON, SEED + 5);
        await expect(h.enter()).rejects.toThrow('the floor was built');
        // Everything of the old run is home, once, and its row is gone before the new run's first save.
        expect(Object.fromEntries((await save.getBag()).map(({ itemId, qty }) => [itemId, qty])))
            .toEqual({ oran_berry: 4, heal_seed: 2, reviver_seed: 1 });
        // The Poké it found, and the 200 it held.
        expect((await save.getProfile()).money).toBe(money + 30 + 200);
        expect(await h.db.getRunState(DUNGEON.id)).toBeNull();
    });

    it('a saved run that cannot be read is never entered over: back to the square, and the next try finds it', async () => {
        const h = await harness();
        const before = await contents(h.mine);
        const failure = new Error('The read failed');
        vi.spyOn(h.db, 'getRunState').mockRejectedValueOnce(failure);
        // Another run of the same dungeon, whose entry save goes to that row.
        h.run.startRun(DUNGEON, SEED + 5);

        await expect(h.enter()).rejects.toBeInstanceOf(SceneLoadCancelled);

        expect(h.changeScene).toHaveBeenCalledOnce();
        expect(h.run.isActive()).toBe(false);
        expect(h.reports).toEqual([failure]);
        expect(await contents(h.mine)).toEqual(before);
        expect(await h.db.getRunState(DUNGEON.id)).toMatchObject({ runSeed: SEED, inventory: [{ itemKey: 'heal_seed', count: 2 }] });
    });
});
