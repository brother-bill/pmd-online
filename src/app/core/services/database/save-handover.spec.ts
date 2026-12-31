import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import type { RxCollectionCreator, RxStorage } from 'rxdb';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService, saveCollections } from './database.service';
import { openSaveDatabase } from './open-save-database';
import { dexieDatabaseName, retireMigratedStorage } from './retire-migrated-database';
import { SAVE_CLOSED_BY_VERSIONCHANGE_REPORT, SaveDatabaseClosedService } from './save-database-closed';
import { noLock, uniqueDbName } from './save-database.testing';
import {
    answerHandover,
    askTabsToLetGo,
    handoverChannelName,
    newerCollection,
    parseHandoverMessage,
    type HandoverChannel,
} from './save-handover';
import { SAVE_INDEXED_DB } from './save-indexed-db';
import { validatedSaveStorage } from './save-validation';
import { withTestSchemaBump } from './test-schema-bump';

/**
 * A newer build and an older tab over one save (MIGRATION_TIMEOUT,
 * PMD-ONLINE-HF, -J9). The two tabs in a real browser are
 * `e2e/tests/save-schema-bump-two-tabs.spec.ts`; here each half runs alone,
 * the database halves over the real Dexie storage on fake-indexeddb.
 */

const PROFILE = 'pmdProfile';
const WAITS = { answerMs: 100, letGoMs: 1_000 };

/** Tabs on one BroadcastChannel: a post reaches every other one, never its own. */
function bus() {
    const tabs: { heard: (event: MessageEvent) => void; owner: object }[] = [];
    return (): HandoverChannel => {
        const owner = {};
        return {
            postMessage: (data: unknown) => {
                for (const tab of tabs) if (tab.owner !== owner) queueMicrotask(() => tab.heard({ data } as MessageEvent));
            },
            addEventListener: ((_type: string, heard: (event: MessageEvent) => void) => tabs.push({ heard, owner })) as HandoverChannel['addEventListener'],
            close: () => undefined,
        };
    };
}

describe('asking the other tabs for the save', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('waits for an older tab to have let go', async () => {
        const channel = bus();
        let landed!: () => void;
        const letGo = vi.fn(() => new Promise<void>(resolve => (landed = resolve)));
        answerHandover(channel(), 'old', { [PROFILE]: 7 }, letGo);
        const done = vi.fn();
        void askTabsToLetGo(channel(), 'ask', { [PROFILE]: 8 }, WAITS).then(done);
        await vi.advanceTimersByTimeAsync(WAITS.answerMs + 500);
        expect(letGo).toHaveBeenCalledWith(PROFILE);
        expect(done).not.toHaveBeenCalled();
        landed();
        await vi.advanceTimersByTimeAsync(0);
        expect(done).toHaveBeenCalledWith({ answered: 1, letGo: 1 });
    });

    it('goes on after the answer time when nobody answers: no other tab, one from before this, or a suspended one', async () => {
        const done = vi.fn();
        void askTabsToLetGo(bus()(), 'ask', { [PROFILE]: 8 }, WAITS).then(done);
        await vi.advanceTimersByTimeAsync(WAITS.answerMs);
        expect(done).toHaveBeenCalledWith({ answered: 0, letGo: 0 });
    });

    it('goes on without a tab that answered and never let go', async () => {
        const channel = bus();
        answerHandover(channel(), 'stuck', { [PROFILE]: 7 }, () => new Promise(() => undefined));
        const done = vi.fn();
        void askTabsToLetGo(channel(), 'ask', { [PROFILE]: 8 }, WAITS).then(done);
        await vi.advanceTimersByTimeAsync(WAITS.answerMs + WAITS.letGoMs);
        expect(done).toHaveBeenCalledWith({ answered: 1, letGo: 0 });
    });

    it('is not answered by a tab of the same build or a newer one', async () => {
        const channel = bus();
        const letGo = vi.fn(async () => undefined);
        answerHandover(channel(), 'same', { [PROFILE]: 8 }, letGo);
        answerHandover(channel(), 'newer', { [PROFILE]: 9 }, letGo);
        const asked = askTabsToLetGo(channel(), 'ask', { [PROFILE]: 8 }, WAITS);
        await vi.advanceTimersByTimeAsync(WAITS.answerMs);
        expect(await asked).toEqual({ answered: 0, letGo: 0 });
        expect(letGo).not.toHaveBeenCalled();
    });

    it('reads only its own messages', () => {
        expect(newerCollection({ a: 1, b: 2 }, { b: 3, c: 9 })).toBe('b');
        expect(newerCollection({ a: 1 }, { c: 9 })).toBeUndefined();
        for (const data of [null, 'ask', { type: 'ask' }, { type: 'ask', ask: 'x', versions: { a: '2' } }, { type: 'let-go', ask: 'x' }, { type: 'other', ask: 'x', tab: 't' }]) {
            expect(parseHandoverMessage(data)).toBeNull();
        }
    });
});

function creators(): Record<string, RxCollectionCreator> {
    return saveCollections({ info: () => undefined }) as unknown as Record<string, RxCollectionCreator>;
}

describe('a newer build beside a tab that never closes its connection (iOS suspended it)', () => {
    it('opens the save with every row, and the old database goes once that tab lets go', async () => {
        const name = uniqueDbName('suspended');
        const factory = new IDBFactory();
        const dexie = () => validatedSaveStorage(getRxStorageDexie({ indexedDB: factory, IDBKeyRange })) as RxStorage<unknown, unknown>;
        const profileOnly = (all: Record<string, RxCollectionCreator>) => ({ [PROFILE]: all[PROFILE] });
        const today = profileOnly(creators());
        const old = dexieDatabaseName(name, today[PROFILE].schema.version, PROFILE);
        const saved = await openSaveDatabase({ name, storage: dexie(), collections: today, lock: noLock, multiInstance: false });
        await saved.collections[PROFILE].insert({ id: 'main', teamName: 'Team Wait', money: 120, rankPoints: 0, storyFlags: {}, updatedAt: '2026-12-31T00:00:00.000Z' });
        await saved.close();
        // The suspended tab: a connection that hears `versionchange` and does nothing.
        const held = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = factory.open(old);
            request.onsuccess = () => resolve(request.result as unknown as IDBDatabase);
            request.onerror = () => reject(request.error);
        });

        const collections = profileOnly(withTestSchemaBump(creators(), PROFILE));
        const outlived: string[] = [];
        const asked: Record<string, number>[] = [];
        const storage = retireMigratedStorage(dexie(), { [PROFILE]: collections[PROFILE].schema.version }, async () => undefined, undefined, held => outlived.push(held), 50);
        const db = await openSaveDatabase({
            name, storage, collections, lock: noLock, multiInstance: false, migrationTimeoutMs: 5_000,
            beforeMigrations: async versions => asked.push(versions),
        });
        expect(asked).toEqual([{ [PROFILE]: collections[PROFILE].schema.version }]);
        expect(outlived).toEqual([old]);
        expect((await db.collections[PROFILE].findOne('main').exec())?.get('money')).toBe(120);
        const names = async () => (await factory.databases()).map(entry => entry.name);
        expect(await names()).toContain(old);
        held.close();
        await vi.waitFor(async () => expect(await names()).not.toContain(old));
        await db.close();

        // Nothing left to migrate: the next open asks nobody.
        const again = await openSaveDatabase({
            name, storage, collections, lock: noLock, multiInstance: false,
            beforeMigrations: async versions => asked.push(versions),
        });
        expect((await again.collections[PROFILE].findOne('main').exec())?.get('money')).toBe(120);
        expect(asked).toHaveLength(1);
        await again.close();
    });
});

describe('this build asked for the save by a newer one', () => {
    // Its ten open collections would count against RxDB's cap of 13 for the next file in this worker.
    afterEach(async () => {
        const db = TestBed.inject(DatabaseService) as unknown as { database: { close(): Promise<unknown> } | null };
        await db.database?.close().catch(() => undefined);
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('writes what it holds, then closes the save for good and says so', async () => {
        const name = uniqueDbName('let-go');
        const factory = new IDBFactory();
        TestBed.configureTestingModule({ providers: [{ provide: SAVE_INDEXED_DB, useValue: { name, indexedDB: factory, IDBKeyRange } }] });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const degradations = vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        const db = TestBed.inject(DatabaseService);
        const closed = TestBed.inject(SaveDatabaseClosedService);
        await db.ready;
        expect(db.openFailure()).toBeNull();
        await db.getProgress();
        const { pmdProgress } = await db.collections();
        const landed: string[] = [];
        const write = async (id: string) => {
            const doc = await pmdProgress.findOne('main').exec();
            await doc!.incrementalPatch({ clearedIds: [...doc!.clearedIds, id] });
            expect(closed.state()).toBe('open');
            landed.push(id);
        };
        db.onSaveLetGo(() => db.withSaveMutation(db.saveGeneration, () => true, () => write('held-in-memory')));
        const queued = db.withSaveMutation(db.saveGeneration, () => true, () => write('queued'));

        const version = creators()['pmdProgress'].schema.version;
        const newer = new BroadcastChannel(handoverChannelName(name));
        try {
            expect(await askTabsToLetGo(newer, 'ask', { pmdProgress: version + 1 }, { answerMs: 200, letGoMs: 4_000 })).toEqual({ answered: 1, letGo: 1 });
        } finally {
            newer.close();
        }
        await queued;
        expect(landed).toEqual(['queued', 'held-in-memory']);
        expect(closed.state()).toBe('closed');
        expect(degradations).toHaveBeenCalledWith(
            SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.where, SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.message,
            expect.objectContaining({ via: 'handover', collection: 'pmdProgress' }), 'info',
        );
        // The save's guarded writes no longer start, and nothing of this tab holds a database open.
        expect(await db.withSaveMutation(db.saveGeneration, () => true, async () => 'written')).toBeNull();
        const stored = dexieDatabaseName(name, version, 'pmdProgress');
        await expect(new Promise((resolve, reject) => {
            const request = factory.deleteDatabase(stored);
            request.onsuccess = () => resolve('deleted');
            request.onblocked = () => reject(new Error('blocked'));
        })).resolves.toBe('deleted');
    });
});
