import { TestBed } from '@angular/core/testing';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SyncService } from './sync.service';

/**
 * The reconciliation guard, on the path it is actually reached by (#458
 * client half).
 *
 * `resolveOnLogin()` used to have one caller — the sign-in dialog — so on
 * every returning visit inside the refresh token's 7 days the session was
 * restored silently, no dialog opened, nothing reconciled, and the first
 * checkpoint PUT this device's blob over whatever the server held. These
 * tests are about WHEN the guard runs and what it blocks while it does,
 * not about `decideSyncAction` (that is `sync-decision.spec.ts`).
 */

const LOCAL_UPDATED_AT = '2026-09-19T10:00:00.000Z';

function serverBlob(overrides: Partial<PmdSaveBlob> = {}): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Cloud',
            money: 900,
            rankPoints: 40,
            storyFlags: {},
            updatedAt: '2026-09-20T10:00:00.000Z',
        },
        roster: [],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 4,
            clearedIds: ['tiny-woods'],
            updatedAt: '2026-09-20T10:00:00.000Z',
        },
        missions: [],
        savedAt: '2026-09-20T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...overrides,
    } as PmdSaveBlob;
}

/** Just the slice of SaveService that `buildSaveBlob`/restore touch. */
function fakeSave() {
    return {
        imported: [] as PmdSaveBlob[],
        fresh: false,
        getProfile: () =>
            Promise.resolve({
                id: 'profile',
                teamName: 'Team Local',
                money: 120,
                rankPoints: 10,
                storyFlags: {},
                updatedAt: LOCAL_UPDATED_AT,
            }),
        getRoster: () => Promise.resolve([]),
        getBag: () => Promise.resolve([]),
        getStorage: () => Promise.resolve([]),
        getMissions: () => Promise.resolve([]),
        getSyncExtra: () => Promise.resolve(undefined),
        isFreshInstall(): Promise<boolean> {
            return Promise.resolve(this.fresh);
        },
        importBlob(blob: PmdSaveBlob): Promise<void> {
            this.imported.push(blob);
            return Promise.resolve();
        },
    };
}

interface Call {
    url: string;
    method: string;
    body: PmdSaveBlob | null;
}

describe('SyncService reconciliation (doc 09 §2)', () => {
    let save: ReturnType<typeof fakeSave>;
    let calls: Call[];
    let signedIn: boolean;
    let sessionReady: Promise<void>;
    let releaseSession: () => void;
    /** url → the response the next fetch of it gets. */
    let routes: Map<string, () => Response>;

    function json(status: number, body: unknown): Response {
        return new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    /** Every fetch that has hit `/pmd/save`, in order. */
    function saveCalls(): Call[] {
        return calls.filter(call => call.url.includes('/pmd/save'));
    }

    /**
     * Let the boot pass run to completion. Deliberately NOT
     * `await sync.pushSnapshot()` — that awaits the gate but also pushes,
     * which would hide the very PUTs these tests count.
     */
    function settle(): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, 0));
    }

    function makeService(): SyncService {
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: save },
                {
                    provide: DatabaseService,
                    useValue: {
                        getProgress: () =>
                            Promise.resolve({
                                id: 'main',
                                highestUnlockedIndex: 1,
                                clearedIds: [],
                                updatedAt: LOCAL_UPDATED_AT,
                            }),
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        get sessionReady() {
                            return sessionReady;
                        },
                        getValidAccessToken: () =>
                            Promise.resolve(signedIn ? 'access-token' : null),
                    },
                },
            ],
        });
        return TestBed.inject(SyncService);
    }

    beforeEach(() => {
        save = fakeSave();
        calls = [];
        signedIn = true;
        routes = new Map();
        sessionReady = new Promise<void>(resolve => (releaseSession = resolve));

        vi.spyOn(globalThis, 'fetch').mockImplementation(((
            input: RequestInfo | URL,
            init?: RequestInit,
        ) => {
            const url = String(input);
            calls.push({
                url,
                method: init?.method ?? 'GET',
                body: init?.body ? (JSON.parse(String(init.body)) as PmdSaveBlob) : null,
            });
            // apiBaseUrl is relative ('/api'), so there is no URL to parse —
            // the path is everything before the query.
            const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
            const route = routes.get(key);
            return Promise.resolve(route ? route() : json(200, { blob: null }));
        }) as typeof fetch);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('reconciles a silently restored session — no sign-in dialog involved', async () => {
        routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
        const sync = makeService();

        // Nothing may happen before the restored session has been validated:
        // an expired refresh token is only discovered there.
        expect(saveCalls()).toHaveLength(0);

        releaseSession();
        await settle();

        // The server save is newer than this device's, so the device is asked
        // rather than pushed over.
        expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
        expect(sync.conflict()?.local.profile.teamName).toBe('Team Local');
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('pushes on boot when the server has nothing, without asking', async () => {
        const sync = makeService();
        releaseSession();
        await settle();

        expect(sync.conflict()).toBeNull();
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(1);
    });

    it('restores silently onto a fresh install', async () => {
        save.fresh = true;
        routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
        makeService();
        releaseSession();
        await settle();

        expect(save.imported).toHaveLength(1);
        expect(save.imported[0].profile.teamName).toBe('Team Cloud');
    });

    it('holds every checkpoint push until reconciliation has finished', async () => {
        routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
        const sync = makeService();

        // A dialog closing in the hub, one tick after boot.
        const inFlight = sync.pushSnapshot();
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);

        releaseSession();
        expect(await inFlight).toBe(false);
        // It waited, found an offer, and pushed nothing: this is exactly the
        // overwrite the guard exists to stop.
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('refuses further pushes while the offer is unanswered', async () => {
        routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
        const sync = makeService();
        releaseSession();
        await settle();
        expect(sync.conflict()).not.toBeNull();

        expect(await sync.pushSnapshot()).toBe(false);
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('sends the explicit fork flag for "keep this device\'s save"', async () => {
        routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
        const sync = makeService();
        releaseSession();
        await settle();

        routes.set('PUT /api/pmd/save', () => json(200, { savedAt: LOCAL_UPDATED_AT }));
        expect(await sync.keepLocalSave()).toBe(true);

        const put = saveCalls().filter(call => call.method === 'PUT');
        expect(put).toHaveLength(1);
        expect(put[0].url).toContain('fork=true');
        expect(put[0].body?.profile.teamName).toBe('Team Local');
        // Answered: the gate is open again.
        expect(sync.conflict()).toBeNull();
        expect(await sync.pushSnapshot()).toBe(true);
    });

    it('imports the cloud save for "use the cloud save", and never forks', async () => {
        routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
        const sync = makeService();
        releaseSession();
        await settle();

        await sync.keepServerSave();

        expect(save.imported).toHaveLength(1);
        expect(save.imported[0].profile.teamName).toBe('Team Cloud');
        expect(sync.conflict()).toBeNull();
        expect(saveCalls().some(call => call.url.includes('fork'))).toBe(false);
    });

    it('turns a 409 into the same offer instead of a silent failure', async () => {
        // The pull says "no server save" (an unreachable GET reads the same
        // way), so the client decides to push — and the server refuses it.
        routes.set('GET /api/pmd/save', () => json(500, {}));
        routes.set('PUT /api/pmd/save', () =>
            json(409, { code: 'save-stale', savedAt: '2026-09-20T10:00:00.000Z', blob: serverBlob() }),
        );
        const sync = makeService();
        releaseSession();
        await settle();

        expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
        // And the device does not simply retry its way through the refusal.
        expect(await sync.pushSnapshot()).toBe(false);
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(1);
    });

    it('falls back to a fresh pull when the 409 body is unreadable', async () => {
        // Older than this device's save, so the boot pass resolves to a push
        // — and an api-time behind a proxy answers the PUT with HTML.
        routes.set('GET /api/pmd/save', () =>
            json(200, { blob: serverBlob({ savedAt: '2026-09-18T10:00:00.000Z' }) }),
        );
        routes.set(
            'PUT /api/pmd/save',
            () => new Response('<html>gateway</html>', { status: 409 }),
        );
        const sync = makeService();
        releaseSession();
        await settle();

        expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
    });

    it('does nothing at all when the device has no session', async () => {
        signedIn = false;
        const sync = makeService();
        releaseSession();

        expect(await sync.pushSnapshot()).toBe(false);
        expect(calls).toHaveLength(0);
    });

    it('stands down when the restored session turns out to be expired', async () => {
        const sync = makeService();
        // `/auth/current-user` came back 401: PmdAuthService signed the
        // device out while we were waiting on `sessionReady`.
        signedIn = false;
        releaseSession();
        await settle();

        expect(await sync.pushSnapshot()).toBe(false);
        expect(saveCalls()).toHaveLength(0);
        expect(sync.conflict()).toBeNull();
    });
});
