import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { SessionStore } from '@singularity/ngx-auth';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { Subject, of, throwError } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { LAST_USER_HINT_KEY, LEGACY_TOKEN_STORAGE_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { SyncService } from './sync.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

/**
 * Cloud-save reconciliation over the REAL cookie session: ngx-auth's
 * `SessionStore` driving `PmdAuthService`, and the real `SyncService` built
 * the way the app builds it, after `start()` and before the restore has
 * answered (`app.component.ts` constructs it through the conflict host).
 *
 * The rule pinned here (review of #1386): **no push leaves this device
 * before a reconcile has completed for the account session it would push
 * into.** The server refuses only a `savedAt` older than the one it holds,
 * and a push stamps `savedAt` now, so a PUT sent without the GET before it
 * wins outright over another device's save, with no prompt.
 *
 * `sync.service.spec.ts` drives a stand-in session and owns WHAT a
 * reconcile decides; this file owns WHEN one is owed. api-time's save routes
 * answer from the same fake server as the session (`provideFakePmdSave`).
 */

const ACCOUNT = { id: 7, email: 'owner@example.com' };
const LOCAL_AT = '2026-09-19T10:00:00.000Z';
/** Another device's push, newer than anything this device has played. */
const CLOUD_AT = '2026-09-20T10:00:00.000Z';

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

interface Call {
    method: string;
    url: string;
}

describe('SyncService over the cookie session — a reconcile before every first push', () => {
    let server: FakeAuthServer;
    let calls: Call[];
    let cloudGet: () => PmdApiAnswer;
    let local: PmdSaveBlob;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const saveCalls = () => calls.filter(call => call.url.includes('/pmd/save'));
    const methods = () => saveCalls().map(call => call.method);
    const cloudHasNewerSave = () => json(200, { blob: blob('Team Cloud', CLOUD_AT) });

    function boot(): { auth: PmdAuthService; sync: SyncService; store: SessionStore } {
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
                            local = structuredClone(next);
                            return NOTHING_KEPT;
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: { listRunStates: async () => [], getProgress: async () => local.progress, recreated: () => false, dexNoRepair: () => null, recreate: async () => true },
                },
            ],
        });
        // The app's order: the initializer starts the session, then the root
        // component builds SyncService, before the restore has answered.
        const auth = TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        return { auth, sync, store: TestBed.inject(SessionStore) };
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: ACCOUNT, refreshStatus: 401 };
        calls = [];
        local = blob('Team Local', LOCAL_AT);
        cloudGet = cloudHasNewerSave;
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(ACCOUNT.id);
    });

    function serve({ method, url }: SaveApiRequest): PmdApiAnswer {
        calls.push({ method, url });
        if (method === 'GET' && url.includes('/pmd/save')) return cloudGet();
        return json(200, { savedAt: new Date().toISOString() });
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    it('a cookie session found with no last-user hint is reconciled, and the newer cloud save is offered, not overwritten', async () => {
        // localStorage cleared (or unwritable), the cookies still set.
        const restore = new Subject<unknown>();
        server.currentUser = () => restore;
        const { auth, sync } = boot();
        expect(auth.isSignedIn(), 'nothing to go on yet').toBe(false);

        restore.next({ created_at: '', name: '', ...ACCOUNT });
        restore.complete();
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(true));

        // A checkpoint, the moment the session is known.
        expect(await sync.pushSnapshot()).toBe(false);
        expect(methods()).toEqual(['GET']);
        expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
    });

    it('the one-time legacy logout that cannot reach api-time leaves the cookies, and that session is reconciled', async () => {
        localStorage.setItem(LEGACY_TOKEN_STORAGE_KEY, JSON.stringify({ accessToken: 'a.b.c', refreshToken: 'r' }));
        server.logout = () => throwError(() => new HttpErrorResponse({ status: 0 }));
        const { auth, sync } = boot();
        await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(true);

        expect(await sync.pushSnapshot()).toBe(false);
        expect(methods()).toEqual(['GET']);
        expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
    });

    it('a session found by a later restore (offline at boot, no hint) is reconciled before its first push', async () => {
        server.currentUser = () => throwError(() => new HttpErrorResponse({ status: 0 }));
        const { auth, sync, store } = boot();
        await auth.sessionReady;
        expect(auth.status()).toBe('unreachable');
        expect(auth.isSignedIn()).toBe(false);

        // The store's retry gets through.
        server.currentUser = undefined;
        store.restore();
        expect(auth.isSignedIn()).toBe(true);

        expect(await sync.pushSnapshot()).toBe(false);
        expect(methods()).toEqual(['GET']);
        expect(sync.conflict()).not.toBeNull();
    });

    it('a pull that gets no answer reconciles nothing, so nothing is pushed until one does', async () => {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: ACCOUNT.id }));
        cloudGet = () => json(503, {});
        const { sync } = boot();
        expect(await sync.pushSnapshot()).toBe(false);
        expect(methods(), 'the GET failed, so no PUT followed it').not.toContain('PUT');

        // api-time answers again, with no save on it: now the push is the answer.
        cloudGet = () => json(200, { blob: null });
        calls = [];
        expect(await sync.pushSnapshot()).toBe(true);
        expect(methods()).toEqual(['GET', 'PUT']);

        // Reconciled: the next checkpoint is a plain push.
        calls = [];
        expect(await sync.pushSnapshot()).toBe(true);
        expect(methods()).toEqual(['PUT']);
    });

    it('signing out and back in on the same page owes a new reconcile', async () => {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: ACCOUNT.id }));
        cloudGet = () => json(200, { blob: null });
        const { auth, sync } = boot();
        // The boot reconcile: no cloud save, so its answer is a push.
        expect(await sync.settled()).toBe(true);
        expect(methods()).toEqual(['GET', 'PUT']);

        auth.signOut();
        await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
        // Another device pushes while this one is signed out.
        cloudGet = cloudHasNewerSave;
        calls = [];

        await auth.handleAuthFlowResult('signed_in');
        expect(auth.isSignedIn()).toBe(true);
        expect(await sync.pushSnapshot()).toBe(false);
        expect(methods()).toEqual(['GET']);
        expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
    });

    it('a sign-out that completes while a restore is in flight strands nobody', async () => {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: ACCOUNT.id }));
        // The restore never answers on its own.
        server.currentUser = () => new Subject<unknown>();
        const { auth, sync } = boot();
        let ready = false;
        void auth.sessionReady.then(() => (ready = true));
        let settled: boolean | undefined;
        void sync.settled().then(value => (settled = value));

        auth.signOut();
        await vi.waitFor(() => expect(auth.status()).toBe('signed-out'));
        await vi.waitFor(() => expect(ready, 'sessionReady resolves').toBe(true));
        await vi.waitFor(() => expect(settled, 'the push gate opens').toBe(true));
        expect(auth.isSignedIn()).toBe(false);
        expect(saveCalls()).toHaveLength(0);
    });

    it('an interactive sign-in that the same restore answers joins one reconcile, not two', async () => {
        server.user = null;
        cloudGet = () => json(200, { blob: null });
        const { auth, sync } = boot();
        await auth.sessionReady;
        expect(auth.isSignedIn()).toBe(false);

        server.user = ACCOUNT;
        auth.onSignedIn = () => void sync.resolveOnLogin();
        server.currentUser = () => of({ created_at: '', name: '', ...ACCOUNT });
        await auth.handleAuthFlowResult('signed_in');
        await sync.settled();
        expect(methods()).toEqual(['GET', 'PUT']);
    });
});
