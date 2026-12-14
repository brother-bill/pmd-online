import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { playtimeRecordOf } from '../../../shared/lib/records/playtime-records';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { blobPlaytime } from './save-content';
import { LAST_SYNCED_KEY } from './last-synced';
import { readPendingRestore, readSaveOwner, writeRestorePending, writeSaveOwner } from './save-owner';
import { SyncService } from './sync.service';

/**
 * Play time across cloud sync (#5150). `pmdTownRecords.playtime` holds one
 * entry per device, and each device only ever raises its own, so two copies
 * of it are MERGED (`mergePlaytime`, per device the larger count), never
 * chosen between. Pinned here, over the real `SyncService` and the real
 * `SaveService` (an in-memory database, `restore-db.testing.ts`), with the
 * real cookie session and api-time's save routes answered by `serve`:
 *
 * - a restore of this account's snapshot keeps this device's newer entries,
 *   and pushes the union back;
 * - another account's save, or a restore left pending, is restored whole;
 * - "keep this device's save" carries the cloud copy's entries into the fork;
 * - two copies apart only in play time raise no prompt: merged, then pushed
 *   only when the union holds more than the cloud's;
 * - a guest's save adopted by an account carries its play time unchanged,
 *   and a new save (`resetSave`) starts at zero.
 */

const A = { id: 7, email: 'a@example.com' };
const B = { id: 8, email: 'b@example.com' };

/** Device ids as the playtime ticket mints them: opaque strings. */
const PHONE = 'device-phone';
const LAPTOP = 'device-laptop';

/** Later than anything this run's clock stamps locally: the cloud copy reads as newer. */
const CLOUD_AT = '2099-01-01T00:00:00.000Z';

type Row = Record<string, unknown>;

interface SaveCall {
    method: string;
    url: string;
    as: number | null;
    body: PmdSaveBlob | null;
}

describe('SyncService: play time is merged, never chosen between (#5150)', () => {
    let server: FakeAuthServer;
    let db: FakeDatabaseService;
    let clouds: Map<number, PmdSaveBlob | null>;
    let calls: SaveCall[];

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return json(200, {});
        const as = server.user?.id ?? null;
        calls.push({ method, url, as, body: method === 'PUT' ? (body as PmdSaveBlob) : null });
        if (as === null) return json(401, {});
        if (method === 'GET') return json(200, { blob: clouds.get(as) ?? null });
        const sent = body as PmdSaveBlob;
        clouds.set(as, sent);
        return json(200, { savedAt: sent.savedAt });
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        clouds = new Map();
        calls = [];
        db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
            ],
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    function save(): SaveService {
        return TestBed.inject(SaveService);
    }

    /** The local save: a team past the quiz (not a fresh install), with `devices` of play. */
    async function seedLocal(teamName: string, devices: Record<string, number>): Promise<void> {
        await save().updateProfile({ teamName, quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        await save().updateTownRecords({ playtime: { devices } });
    }

    async function localDevices(): Promise<Record<string, number>> {
        return playtimeRecordOf((await save().getTownRecords()).playtime).devices;
    }

    /** The local save as the wire carries it, with another team name and play record, stamped `CLOUD_AT`. */
    async function cloudCopy(changes: { teamName?: string; devices: Record<string, number> }): Promise<PmdSaveBlob> {
        const sync = TestBed.inject(SyncService);
        const wire = JSON.parse(JSON.stringify(await sync.buildSaveBlob())) as PmdSaveBlob;
        const town = (wire.townRecords as Row[]).map(doc =>
            doc['id'] === 'main' ? { ...doc, playtime: { devices: changes.devices } } : doc,
        );
        return PmdSaveBlobSchema.parse({
            ...wire,
            profile: { ...wire.profile, teamName: changes.teamName ?? wire.profile.teamName },
            townRecords: town,
            savedAt: CLOUD_AT,
        });
    }

    /** Signed in as `who` from boot (the last-user hint), the way the app starts. */
    function boot(who: typeof A): SyncService {
        server.user = who;
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: who.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        return TestBed.inject(SyncService);
    }

    describe('a restore of this account’s snapshot', () => {
        it('keeps this device’s newer entry and the cloud’s, and pushes the union back', async () => {
            // Device B (this one) has a laptop entry the cloud never saw; the
            // cloud has more phone play than B knew of.
            await seedLocal('Team Local', { [PHONE]: 100, [LAPTOP]: 500 });
            clouds.set(A.id, await cloudCopy({ teamName: 'Team Cloud', devices: { [PHONE]: 900, [LAPTOP]: 200 } }));
            writeSaveOwner(A.id);

            const sync = boot(A);
            expect(await sync.settled(), 'a different save in the cloud is put to the player').toBe(false);
            calls = [];
            await sync.keepServerSave();

            expect((await save().getProfile()).teamName).toBe('Team Cloud');
            expect(await localDevices()).toEqual({ [LAPTOP]: 500, [PHONE]: 900 });
            // The restore stamped the merged save as synced, so only the
            // queued checkpoint can tell the cloud about the laptop's play.
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            const pushed = puts()[0];
            expect(pushed.as).toBe(A.id);
            expect(blobPlaytime(pushed.body!).devices).toEqual({ [LAPTOP]: 500, [PHONE]: 900 });
            expect(pushed.body!.profile.teamName).toBe('Team Cloud');
        });

        it('queues no push when the cloud already had every entry at least as high', async () => {
            await seedLocal('Team Local', { [PHONE]: 100 });
            const fromCloud = await cloudCopy({ teamName: 'Team Cloud', devices: { [PHONE]: 900, [LAPTOP]: 200 } });
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            const push = vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);

            await sync.restoreFromServer(fromCloud, A.id);

            expect(await localDevices()).toEqual({ [LAPTOP]: 200, [PHONE]: 900 });
            expect(push).not.toHaveBeenCalled();
        });
    });

    describe('a restore that is not this account’s own', () => {
        it('replaces another account’s play time whole, and pushes nothing', async () => {
            // The local save is B's. A's cloud save must not inherit B's play.
            await seedLocal('Team B', { [LAPTOP]: 5000 });
            clouds.set(A.id, await cloudCopy({ teamName: 'Team A', devices: { [PHONE]: 900 } }));
            writeSaveOwner(B.id);

            const sync = boot(A);
            expect(await sync.settled()).toBe(true);

            expect((await save().getProfile()).teamName).toBe('Team A');
            expect(await localDevices()).toEqual({ [PHONE]: 900 });
            expect(readSaveOwner()).toBe(A.id);
            expect(puts()).toEqual([]);
        });

        it('replaces it whole while a restore is pending (a half-written save is nobody’s)', async () => {
            await seedLocal('Team Half', { [LAPTOP]: 5000 });
            const fromCloud = await cloudCopy({ teamName: 'Team A', devices: { [PHONE]: 900 } });
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            expect(writeRestorePending(A.id, A.id)).toBe(true);
            const push = vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);

            await sync.restoreFromServer(fromCloud, A.id);

            expect(await localDevices()).toEqual({ [PHONE]: 900 });
            expect(readPendingRestore()).toBeNull();
            expect(push).not.toHaveBeenCalled();
        });
    });

    it('“keep this device’s save” carries the cloud copy’s entries into the fork', async () => {
        await seedLocal('Team Local', { [LAPTOP]: 500 });
        clouds.set(A.id, await cloudCopy({ teamName: 'Team Cloud', devices: { [PHONE]: 900, [LAPTOP]: 100 } }));
        writeSaveOwner(A.id);

        const sync = boot(A);
        expect(await sync.settled()).toBe(false);
        calls = [];
        expect(await sync.keepLocalSave()).toBe(true);

        expect((await save().getProfile()).teamName, 'the local save is the one kept').toBe('Team Local');
        expect(await localDevices()).toEqual({ [LAPTOP]: 500, [PHONE]: 900 });
        expect(puts()).toHaveLength(1);
        expect(puts()[0].url).toContain('fork=true');
        expect(blobPlaytime(puts()[0].body!).devices).toEqual({ [LAPTOP]: 500, [PHONE]: 900 });
        expect(puts()[0].body!.profile.teamName).toBe('Team Local');
    });

    describe('two copies apart only in play time', () => {
        it('raise no prompt: the entries are merged and the union pushed', async () => {
            await seedLocal('Team Same', { [PHONE]: 100, [LAPTOP]: 500 });
            clouds.set(A.id, await cloudCopy({ devices: { [PHONE]: 900, [LAPTOP]: 200 } }));
            writeSaveOwner(A.id);

            const sync = boot(A);
            expect(await sync.settled(), 'nothing to ask').toBe(true);

            expect(sync.conflict()).toBeNull();
            expect(await localDevices()).toEqual({ [LAPTOP]: 500, [PHONE]: 900 });
            expect(puts()).toHaveLength(1);
            expect(puts()[0].url).not.toContain('fork=true');
            expect(blobPlaytime(puts()[0].body!).devices).toEqual({ [LAPTOP]: 500, [PHONE]: 900 });
        });

        it('send nothing when the cloud’s record already held all of this device’s', async () => {
            await seedLocal('Team Same', { [PHONE]: 100 });
            clouds.set(A.id, await cloudCopy({ devices: { [PHONE]: 900, [LAPTOP]: 200 } }));
            writeSaveOwner(A.id);

            const sync = boot(A);
            expect(await sync.settled()).toBe(true);

            expect(sync.conflict()).toBeNull();
            expect(await localDevices()).toEqual({ [LAPTOP]: 200, [PHONE]: 900 });
            expect(puts(), 'the union IS the cloud’s copy').toEqual([]);
        });

        it('still prompt when anything else differs too', async () => {
            await seedLocal('Team Local', { [PHONE]: 100 });
            clouds.set(A.id, await cloudCopy({ teamName: 'Team Cloud', devices: { [PHONE]: 900 } }));
            writeSaveOwner(A.id);

            const sync = boot(A);
            expect(await sync.settled()).toBe(false);

            expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
            expect(await localDevices(), 'nothing merged before the player answers').toEqual({ [PHONE]: 100 });
            expect(puts()).toEqual([]);
        });
    });

    describe('a guest’s save taken into an account', () => {
        it('carries its play time unchanged when the guest save is moved into the account', async () => {
            await seedLocal('Team Guest', { [PHONE]: 300 });
            clouds.set(A.id, null);

            const sync = boot(A);
            expect(await sync.settled(), 'offered, never pushed by itself').toBe(false);
            expect(sync.foreignSave()?.guest).toBe(true);
            expect(puts()).toEqual([]);
            expect(await sync.adoptForeignSave()).toBe(true);

            expect(readSaveOwner()).toBe(A.id);
            expect(puts()).toHaveLength(1);
            expect(blobPlaytime(puts()[0].body!).devices).toEqual({ [PHONE]: 300 });
            expect(await localDevices()).toEqual({ [PHONE]: 300 });
        });

        it('carries it unchanged when carried over from the foreign-save offer', async () => {
            // Another account's save on a device from before owners were
            // recorded (only its sync stamp names B), and A has no cloud save
            // of its own: the player is asked, and carries it over.
            await seedLocal('Team B', { [LAPTOP]: 700 });
            localStorage.setItem(LAST_SYNCED_KEY, JSON.stringify({ savedAt: '2026-09-01T10:00:00.000Z', contentHash: null, userId: B.id }));
            clouds.set(A.id, null);

            const sync = boot(A);
            expect(await sync.settled()).toBe(false);
            expect(sync.foreignSave()).not.toBeNull();
            expect(await sync.adoptForeignSave()).toBe(true);

            expect(readSaveOwner()).toBe(A.id);
            expect(puts()).toHaveLength(1);
            expect(blobPlaytime(puts()[0].body!).devices).toEqual({ [LAPTOP]: 700 });
            expect(await localDevices()).toEqual({ [LAPTOP]: 700 });
        });
    });

    it('a new save (resetSave) starts at zero play time', async () => {
        await seedLocal('Team Old', { [PHONE]: 300, [LAPTOP]: 40 });

        await save().resetSave();

        // `resetLocalSave` wipes `pmdTownRecords` whole: the next read
        // creates a fresh document, with no play record at all.
        expect((await save().getTownRecords()).playtime).toBeUndefined();
        expect(await localDevices()).toEqual({});
        const blob = await TestBed.inject(SyncService).buildSaveBlob();
        expect(blobPlaytime(blob).devices).toEqual({});
    });
});
