import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SAVE_SCHEMA_VERSION, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { addRxPlugin, createRxDatabase, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { AppUpdateService } from '../app-update/app-update.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService, saveCollections } from '../database/database.service';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import { SAVE_SAMPLES } from '../database/save-samples.testing';
import { SaveMisfitError } from '../save/save-fit';
import { SaveService } from '../save/save.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { CLOUD_SAVE_UNREADABLE_NOTICE, KEPT_SAVE_NEWER_NOTICE } from './cloud-save-unreadable';
import { writeLastSynced } from './last-synced';
import { readGuestSave, readParkedSave, readPendingRestore, readSaveOwner, writeGuestSave, writeParkedSave, writeRestorePending, writeSaveOwner } from './save-owner';
import { SyncService } from './sync.service';

/**
 * A tab left open on an older build, handed a save a newer one wrote (Sentry
 * PMD-ONLINE-HV, 2026-12-27): a field of the town records or the home its
 * collections do not know. Over the real `SaveService`, `SyncService` and
 * cookie session, on a real RxDB save with the app's own validation: whoever
 * brings the save in, nothing on the device changes, nothing is pushed, and
 * the update prompt goes up.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);

const A = { id: 7, email: 'a@example.com' };
const LOCAL_AT = '2026-12-20T10:00:00.000Z';
const CLOUD_AT = '2026-12-27T10:00:00.000Z';

type Doc = Record<string, unknown>;
const sample = (collection: string): Doc => structuredClone(SAVE_SAMPLES[collection]);

function blob(teamName: string, over: Doc = {}): PmdSaveBlob {
    return {
        profile: { ...sample('pmdProfile'), teamName, updatedAt: CLOUD_AT },
        roster: [sample('pmdRoster')],
        bag: [sample('pmdBag')],
        storage: [sample('pmdStorage')],
        missions: [sample('pmdMissions')],
        progress: sample('pmdProgress'),
        home: [sample('pmdHome')],
        townRecords: [sample('pmdTownRecords')],
        savedAt: CLOUD_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...over,
    } as unknown as PmdSaveBlob;
}

const NEWER: [string, Doc][] = [
    ['town records', { townRecords: [{ ...sample('pmdTownRecords'), fromTheNextBuild: [] }] }],
    ['home', { home: [{ ...sample('pmdHome'), fromTheNextBuild: {} }] }],
    ['a parked run', { suspendedRuns: [{ ...sample('pmdRunState'), fromTheNextBuild: 1 }] }],
];
const newerSave = (team = 'Team Newer') => blob(team, NEWER[0][1]);

describe('a save from a newer build than this tab', () => {
    let rx: RxDatabase;
    let db: DatabaseService;
    let server: FakeAuthServer;
    let cloud: PmdSaveBlob | null;
    let methods: string[];
    /** What the next PUT is answered with, instead of storing it. */
    let putRefusal: PmdApiAnswer | null;
    let reported: ReturnType<typeof vi.fn<(where: string, error: unknown) => void>>;

    function serve({ method, url, body }: SaveApiRequest): Promise<PmdApiAnswer> {
        if (!url.includes('/pmd/save')) return Promise.resolve({ status: 200, body: {} });
        methods.push(method);
        if (method === 'GET') return Promise.resolve({ status: 200, body: { blob: cloud } });
        if (putRefusal) return Promise.resolve(putRefusal);
        cloud = body as PmdSaveBlob;
        return Promise.resolve({ status: 200, body: { savedAt: cloud.savedAt } });
    }

    /** Every document on the device, as it stands. */
    async function device(): Promise<Record<string, Doc[]>> {
        const all: Record<string, Doc[]> = {};
        for (const [name, collection] of Object.entries(rx.collections)) {
            all[name] = (await collection.find().exec()).map(doc => doc.toJSON() as Doc);
        }
        return all;
    }

    function services() {
        return {
            save: TestBed.inject(SaveService),
            updates: TestBed.inject(AppUpdateService),
            notice: () => TestBed.inject(TransferNoticeService).notice()?.key,
        };
    }

    /** The page boots signed in as A, and its reconcile ends. */
    async function boot() {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        const auth = TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        await sync.settled();
        return { ...services(), auth, sync };
    }

    beforeEach(async () => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        cloud = null;
        methods = [];
        putRefusal = null;
        reported = vi.fn<(where: string, error: unknown) => void>();
        rx = await createRxDatabase({ name: uniqueDbName('newer-save'), storage: saveTestStorage(), multiInstance: false });
        await rx.addCollections(saveCollections() as unknown as Parameters<RxDatabase['addCollections']>[0]);
        db = Object.assign(Object.create(DatabaseService.prototype) as object, {
            database: rx,
            ready: Promise.resolve(),
            saveEpoch: signal(0),
            saveOperations: Promise.resolve(),
            replaceListeners: new Set(),
            _recreated: signal(false),
            recreated: () => false,
            dexNoRepair: () => null,
        }) as unknown as DatabaseService;
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
            ],
        });
        // This tab's bundle is not the one the server serves any more.
        const build = TestBed.inject(BuildVersionService);
        vi.spyOn(build, 'runningMain').mockReturnValue('main-OLD00000.js');
        vi.spyOn(build, 'servedBuild').mockResolvedValue({ version: '2026.12.27+0000000', main: 'main-NEW11111.js' });
        vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockImplementation(where => error => { reported(where, error); });
        // The save in play, brought in the way every save is.
        await TestBed.inject(SaveService).importBlob(blob('Team Local', {
            profile: { ...sample('pmdProfile'), teamName: 'Team Local', updatedAt: LOCAL_AT },
        }));
        writeSaveOwner(A.id);
    });

    afterEach(async () => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        await rx.close();
        localStorage.clear();
        sessionStorage.clear();
    });

    describe('SaveService.importBlob', () => {
        it.each(NEWER)('refuses an unknown field of %s with every collection as it was, and offers the update', async (_part, over) => {
            const { save, updates } = services();
            const before = await device();
            const generation = db.saveGeneration;

            await expect(save.importBlob(blob('Team Newer', over))).rejects.toThrow(/unknown field fromTheNextBuild/);
            expect(await device()).toEqual(before);
            expect(db.saveGeneration, 'the save in play was never called replaced').toBe(generation);
            await vi.waitFor(() => expect(updates.prompting()).toBe(true));
        });

        it('refuses a document its collection would refuse for any other reason too, with no talk of an update', async () => {
            const { save, updates } = services();
            const before = await device();
            const broken = blob('Team Broken', { home: [{ ...sample('pmdHome'), tier: 'three' }] });
            const refused = await save.importBlob(broken).catch((error: unknown) => error);
            expect(refused).toBeInstanceOf(SaveMisfitError);
            expect((refused as SaveMisfitError).newer).toBe(false);
            // Where, never what: the value is the player's.
            expect((refused as SaveMisfitError).message).toContain('pmdHome/tier: refused');
            expect((refused as SaveMisfitError).message).not.toContain('three');
            expect(await device()).toEqual(before);
            expect(updates.prompting()).toBe(false);
        });

        it('takes a save that fits, whole', async () => {
            const { save, updates } = services();
            await save.importBlob(blob('Team Fits', { suspendedRuns: [sample('pmdRunState')] }));
            const now = await device();
            expect(now['pmdProfile'][0]['teamName']).toBe('Team Fits');
            expect(now['pmdHome']).toEqual([sample('pmdHome')]);
            expect(now['pmdTownRecords'][0]).toMatchObject({ pendingReceipts: sample('pmdTownRecords')['pendingReceipts'] });
            expect(now['pmdRunState']).toHaveLength(1);
            expect(updates.prompting()).toBe(false);
        });

        it('takes an older save: town records from before the newest fields, and a v1 save with no extras', async () => {
            const { save } = services();
            const { eggs: _e, bossesTaken: _b, pendingReceipts: _p, playtime: _t, ...older } = sample('pmdTownRecords');
            await save.importBlob(blob('Team Older', { townRecords: older }));
            expect((await device())['pmdTownRecords'][0]).not.toHaveProperty('pendingReceipts');

            const { home: _h, townRecords: _r, storage: _s, missions: _m, ...v1 } = blob('Team One', { schemaVersion: 1 });
            await save.importBlob(v1 as PmdSaveBlob);
            const now = await device();
            expect(now['pmdProfile'][0]['teamName']).toBe('Team One');
            expect(now['pmdHome'], 'a save that never knew the home leaves it alone').toHaveLength(1);
        });
    });

    describe('the cloud save', () => {
        it.each(NEWER)('is neither restored nor pushed over when %s has an unknown field, at boot or at a checkpoint', async (_part, over) => {
            const newer = (cloud = blob('Team Newer', over));
            const before = await device();
            const { sync, updates, notice } = await boot();
            expect(await sync.pushSnapshot()).toBe(false);

            expect(await device()).toEqual(before);
            expect(methods, 'a checkpoint asks again, and never sends').toEqual(['GET', 'GET']);
            expect(cloud).toBe(newer);
            expect(sync.conflict()).toBeNull();
            expect(readPendingRestore(), 'the local save is still A’s own').toBeNull();
            expect(readSaveOwner()).toBe(A.id);
            expect(notice()).toBe(CLOUD_SAVE_UNREADABLE_NOTICE);
            await vi.waitFor(() => expect(updates.prompting()).toBe(true));
            expect(reported.mock.calls.map(([where]) => where)).toEqual(['sync/unreadable-cloud-save']);
        });

        it('sent back with a refused push raises no question, and the next checkpoint asks instead of pushing', async () => {
            const { sync, notice } = await boot();
            expect(methods).toEqual(['GET', 'PUT']);
            await TestBed.inject(SaveService).updateProfile({ money: 5 });
            cloud = newerSave();
            putRefusal = { status: 409, body: { blob: cloud } };
            const before = await device();
            expect(await sync.pushSnapshot()).toBe(false);
            putRefusal = null;
            expect(sync.conflict()).toBeNull();
            expect(notice()).toBe(CLOUD_SAVE_UNREADABLE_NOTICE);

            expect(await sync.pushSnapshot()).toBe(false);
            expect(methods).toEqual(['GET', 'PUT', 'PUT', 'GET']);
            expect(cloud.profile.teamName).toBe('Team Newer');
            expect(await device()).toEqual(before);
        });

        it('a restore cut short stays pending, to be finished by the newer build', async () => {
            writeRestorePending(A.id, null);
            cloud = newerSave();
            const before = await device();
            const { sync } = await boot();
            expect(await sync.pushSnapshot()).toBe(false);
            expect(methods).not.toContain('PUT');
            expect(await device()).toEqual(before);
            expect(readPendingRestore()).toEqual({ userId: A.id, from: null });
        });

        describe('refused for a value, not an unknown field', () => {
            const broken = () => blob('Team Broken', {
                profile: { ...sample('pmdProfile'), teamName: 'Team Broken', updatedAt: '2026-12-01T10:00:00.000Z' },
                home: [{ ...sample('pmdHome'), tier: 'three' }],
                savedAt: '2026-12-01T10:00:00.000Z',
            });

            it('on an older tab is taken for a newer build’s: left alone', async () => {
                cloud = broken();
                const { notice } = await boot();
                expect(methods).toEqual(['GET']);
                expect(notice()).toBe(CLOUD_SAVE_UNREADABLE_NOTICE);
            });

            it('on the newest build is a broken one, and this device’s newer save goes over it as before', async () => {
                vi.mocked(TestBed.inject(BuildVersionService).servedBuild).mockResolvedValue({ version: null, main: 'main-OLD00000.js' });
                cloud = broken();
                writeLastSynced({ savedAt: cloud.savedAt, contentHash: 'before', userId: A.id });
                const { updates } = await boot();
                expect(methods).toEqual(['GET', 'PUT']);
                expect(cloud.profile.teamName).toBe('Team Local');
                expect(updates.prompting()).toBe(false);
            });
        });

        it('that fits is restored as before', async () => {
            cloud = blob('Team Cloud');
            writeRestorePending(A.id, null);
            await boot();
            expect((await device())['pmdProfile'][0]['teamName']).toBe('Team Cloud');
            expect(readPendingRestore()).toBeNull();
        });
    });

    describe('a save kept on this device', () => {
        const parked = () => ({ userId: A.id, parkedAt: LOCAL_AT, blob: newerSave(), stamp: null, revision: null });

        it.each([
            ['another account’s save is on the device', () => writeSaveOwner(8)],
            ['a restore was cut short', () => { writeRestorePending(A.id, 8); }],
        ])('A’s parked one stays parked while %s, and nothing moves for it', async (_what, arrange) => {
            arrange();
            writeParkedSave(parked());
            cloud = blob('Team Cloud');
            const before = await device();
            const owner = readSaveOwner();
            const pending = readPendingRestore();
            const { sync, updates, notice } = await boot();
            expect(await sync.pushSnapshot()).toBe(false);

            expect(await device()).toEqual(before);
            expect(methods).not.toContain('PUT');
            expect(readParkedSave(A.id)?.blob).toEqual(JSON.parse(JSON.stringify(newerSave())));
            expect(readParkedSave(8), 'nor was the other account’s put away').toBeNull();
            expect(readSaveOwner()).toBe(owner);
            expect(readPendingRestore()).toEqual(pending);
            expect(notice()).toBe(KEPT_SAVE_NEWER_NOTICE);
            await vi.waitFor(() => expect(updates.prompting()).toBe(true));
        });

        it('the guest’s stays kept at a sign-out, and the account’s save stays in play', async () => {
            const { auth, sync, notice } = await boot();
            writeGuestSave({ keptAt: LOCAL_AT, blob: newerSave('Team Guest') });
            const before = await device();
            auth.signOut();
            await vi.waitFor(() => expect(notice()).toBe(KEPT_SAVE_NEWER_NOTICE));
            await sync.settled();
            expect(await device()).toEqual(before);
            expect(readGuestSave()).not.toBeNull();
            expect(readSaveOwner()).toBe(A.id);
            expect(readPendingRestore()).toBeNull();
        });
    });

    it('a save file is refused before the save in play is marked half-replaced', async () => {
        const { sync } = await boot();
        const before = await device();
        await expect(sync.importSaveFile(newerSave())).rejects.toBeInstanceOf(SaveMisfitError);
        expect(readPendingRestore()).toBeNull();
        expect(await device()).toEqual(before);
    });
});
