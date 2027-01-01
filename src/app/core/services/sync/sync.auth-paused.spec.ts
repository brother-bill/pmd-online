import { readParkedSave, readSaveOwner, writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { PmdAuthApi } from '../auth/pmd-auth-api';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { CLOUD_SAVE_PAUSED_NOTICE, SyncService } from './sync.service';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

/**
 * The cloud save refused with a 401 after a failed renewal (production,
 * 2026-11-28: `current-user` 401, `refresh` 401, then `PUT /pmd/save` 401,
 * and the player was told nothing).
 *
 * Over the REAL cookie session (ngx-auth's `SessionStore` driving
 * `PmdAuthService`, as `sync.account-switch.spec.ts` does), so the renewal a
 * 401 sets off is the app's own. Every test is about four promises: the
 * local save is never touched, the player is told once with a way to sign
 * in, a dead session is not asked again until the auth state changes, and
 * the session they sign back in to pushes the save under the usual
 * newer-wins rule.
 */

const A = { id: 7, email: 'a@example.com' };
const B = { id: 8, email: 'b@example.com' };
const LOCAL_AT = '2026-11-27T10:00:00.000Z';
const NEWER_AT = '2026-11-28T09:00:00.000Z';

function blob(teamName: string, at: string): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName, money: 1, rankPoints: 0, storyFlags: {}, updatedAt: at },
        roster: [],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: at },
        missions: [],
        savedAt: at,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

interface SaveCall {
    method: string;
    as: number | null;
    team?: string;
}

describe('SyncService: a save refused 401 after a failed renewal', () => {
    let server: FakeAuthServer;
    let clouds: Map<number, PmdSaveBlob | null>;
    let calls: SaveCall[];
    let local: PmdSaveBlob;
    let imports: number;
    let putStatus: number;
    let getStatus: number;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');

    async function serve({ method, url, body: sent }: SaveApiRequest): Promise<PmdApiAnswer> {
        if (!url.includes('/pmd/save')) return json(200, {});
        const as = server.user?.id ?? null;
        if (method === 'GET') {
            calls.push({ method, as });
            if (getStatus !== 200 || as === null) return json(401, { code: 'unauthorized' });
            return json(200, { blob: clouds.get(as) ?? null });
        }
        const body = sent as PmdSaveBlob;
        calls.push({ method, as, team: body.profile.teamName });
        if (putStatus !== 200 || as === null) return json(putStatus === 200 ? 401 : putStatus, { code: 'unauthorized' });
        clouds.set(as, body);
        return json(200, { savedAt: body.savedAt });
    }

    function boot(options: { hint?: number } = {}) {
        if (options.hint !== undefined) localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: options.hint }));
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => local.profile,
                        getRoster: async () => local.roster,
                        getBag: async () => local.bag,
                        getStorage: async () => local.storage ?? [],
                        getMissions: async () => local.missions ?? [],
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => false,
                        importBlob: async (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            imports++;
                            local = structuredClone(next);
                            return NOTHING_KEPT;
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => local.progress,
                        recreated: () => false, dexNoRepair: () => null,
                        recreate: async () => true,
                    },
                },
            ],
        });
        const refresh = vi.spyOn(TestBed.inject(PmdAuthApi), 'refreshToken');
        const auth = TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        const notices = TestBed.inject(TransferNoticeService);
        return { auth, sync, notices, refresh };
    }

    /** Boot signed in as A with no cloud save: the reconcile pushes, and the save becomes A's. */
    async function bootAsA() {
        clouds.set(A.id, null);
        const booted = boot({ hint: A.id });
        expect(await booted.sync.settled()).toBe(true);
        expect(puts()).toEqual([{ method: 'PUT', as: A.id, team: 'Team A' }]);
        calls = [];
        return booted;
    }

    /** A checkpoint refused 401; the renewal it sets off is answered `refreshStatus`. */
    async function refusedCheckpoint(sync: SyncService): Promise<void> {
        putStatus = 401;
        local = blob('Team A', NEWER_AT);
        expect(await sync.pushSnapshot()).toBe(false);
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        clouds = new Map();
        calls = [];
        local = blob('Team A', LOCAL_AT);
        imports = 0;
        putStatus = 200;
        getStatus = 200;
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(A.id);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    it('pauses the cloud save and tells the player once, with Sign in; the local save is untouched', async () => {
        const { auth, sync, notices, refresh } = await bootAsA();
        await refusedCheckpoint(sync);

        // The renewal was refused, so the session is over here too.
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(sync.cloudSavePaused()).toBe(true);
        expect(notices.notice()).toEqual({ key: CLOUD_SAVE_PAUSED_NOTICE, action: 'sign-in' });
        // Nothing replaced the save on this device, and nothing reached the cloud.
        expect(imports).toBe(0);
        expect(local.profile.teamName).toBe('Team A');
        expect(local.profile.updatedAt).toBe(NEWER_AT);
        expect(clouds.get(A.id)?.profile.updatedAt).toBe(LOCAL_AT);
    });

    it('sends nothing again, and renews nothing, until the auth state changes', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { sync, refresh } = await bootAsA();
        // A checkpoint waiting on the throttle when the refusal lands.
        sync.markDirty();
        await refusedCheckpoint(sync);
        expect(puts()).toHaveLength(1);

        for (let i = 0; i < 5; i++) {
            expect(await sync.pushSnapshot()).toBe(false);
            sync.markDirty();
        }
        // Past every throttle window: no timer was left to fire.
        await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
        expect(calls).toEqual([{ method: 'PUT', as: A.id, team: 'Team A' }]);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('…also when the renewal got no answer and the page still reads as signed in', async () => {
        const { auth, sync, notices, refresh } = await bootAsA();
        // An outage on `/auth/refresh`: nothing ended the session here.
        server.refreshStatus = 503;
        await refusedCheckpoint(sync);
        expect(auth.isSignedIn()).toBe(true);
        expect(sync.cloudSavePaused()).toBe(true);
        expect(notices.notice()?.key).toBe(CLOUD_SAVE_PAUSED_NOTICE);

        for (let i = 0; i < 5; i++) expect(await sync.pushSnapshot()).toBe(false);
        expect(puts()).toHaveLength(1);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('a pull refused 401 pauses the same way, and checkpoints do not ask again', async () => {
        server.refreshStatus = 503;
        getStatus = 401;
        const { auth, sync, notices, refresh } = boot({ hint: A.id });
        await sync.settled();
        expect(auth.isSignedIn()).toBe(true);
        expect(sync.cloudSavePaused()).toBe(true);
        expect(notices.notice()?.key).toBe(CLOUD_SAVE_PAUSED_NOTICE);

        for (let i = 0; i < 5; i++) expect(await sync.pushSnapshot()).toBe(false);
        expect(calls).toEqual([{ method: 'GET', as: A.id }]);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('signing in again pushes the save kept on this device, and the notice comes down', async () => {
        const { auth, sync, notices } = await bootAsA();
        await refusedCheckpoint(sync);
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
        // Played on while paused: the device holds the newest save.
        local = blob('Team A', '2026-11-28T10:00:00.000Z');

        putStatus = 200;
        calls = [];
        await auth.handleAuthFlowResult('signed_in');
        expect(await sync.settled()).toBe(true);

        // Reconciled first (the GET), then pushed: the save played offline.
        expect(calls).toEqual([
            { method: 'GET', as: A.id },
            { method: 'PUT', as: A.id, team: 'Team A' },
        ]);
        expect(clouds.get(A.id)?.profile.updatedAt).toBe('2026-11-28T10:00:00.000Z');
        expect(sync.cloudSavePaused()).toBe(false);
        expect(notices.notice()).toBeNull();
        expect(imports).toBe(0);

        // And checkpoints push again.
        expect(await sync.pushSnapshot()).toBe(true);
    });

    it('…under the usual newer-wins rule: a newer save from another device is offered, never pushed over', async () => {
        const { auth, sync, notices } = await bootAsA();
        await refusedCheckpoint(sync);
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));

        // Another device pushed for A while this one was paused.
        clouds.set(A.id, blob('Team A elsewhere', '2026-11-28T11:00:00.000Z'));
        putStatus = 200;
        calls = [];
        await auth.handleAuthFlowResult('signed_in');
        expect(await sync.settled()).toBe(false);

        expect(puts()).toEqual([]);
        expect(sync.conflict()?.server.profile.teamName).toBe('Team A elsewhere');
        expect(sync.conflict()?.local.profile.updatedAt).toBe(NEWER_AT);
        // The session reached the server: the paused line no longer holds.
        expect(notices.notice()).toBeNull();
    });

    it('a session that is refused again on its first push pauses again, and says so again', async () => {
        const { auth, sync, notices } = await bootAsA();
        await refusedCheckpoint(sync);
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
        notices.dismiss();

        calls = [];
        await auth.handleAuthFlowResult('signed_in');
        await sync.settled();
        expect(calls).toEqual([
            { method: 'GET', as: A.id },
            { method: 'PUT', as: A.id, team: 'Team A' },
        ]);
        expect(sync.cloudSavePaused()).toBe(true);
        expect(notices.notice()?.key).toBe(CLOUD_SAVE_PAUSED_NOTICE);
    });

    it('signing in as another account never pushes the paused save as theirs', async () => {
        const { auth, sync } = await bootAsA();
        await refusedCheckpoint(sync);
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));

        clouds.set(B.id, null);
        putStatus = 200;
        calls = [];
        server.user = B;
        await auth.handleAuthFlowResult('signed_in');
        await sync.settled();
        expect(puts()).toEqual([]);
        // A's save is kept for A, never shown to B: B, with no save anywhere,
        // starts a new one.
        expect(sync.foreignSave()).toBeNull();
        expect(readParkedSave(A.id)?.userId).toBe(A.id);
        expect(readSaveOwner()).toBe(B.id);
    });

    it('asking the server again from a page that still reads as signed in resumes a session it accepts', async () => {
        const { auth, sync, notices } = await bootAsA();
        server.refreshStatus = 503;
        await refusedCheckpoint(sync);
        expect(sync.cloudSavePaused()).toBe(true);

        // What the notice's Sign in does on such a page (`AuthFlowHostService.openSignIn`).
        putStatus = 200;
        calls = [];
        auth.recheckSession();
        await sync.settled();
        expect(calls).toEqual([
            { method: 'GET', as: A.id },
            { method: 'PUT', as: A.id, team: 'Team A' },
        ]);
        expect(sync.cloudSavePaused()).toBe(false);
        expect(notices.notice()).toBeNull();
    });

    it('a guest sends nothing and sees nothing', async () => {
        server.user = null;
        const { auth, sync, notices, refresh } = boot();
        await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(false);

        sync.markDirty();
        expect(await sync.pushSnapshot()).toBe(false);
        expect(calls).toEqual([]);
        expect(refresh).not.toHaveBeenCalled();
        expect(sync.cloudSavePaused()).toBe(false);
        expect(notices.notice()).toBeNull();
    });
});
