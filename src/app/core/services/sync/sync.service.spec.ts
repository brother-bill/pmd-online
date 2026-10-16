import { TestBed } from '@angular/core/testing';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SyncService } from './sync.service';
import { ReconcileLease } from './reconcile-lease';
import { SavePushedEvents } from './save-pushed';
import { writeLastSynced } from './last-synced';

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
 *
 * They are also about what happens on the boot AFTER an answer, which the
 * fixture below could not express until it grew a readable save: the
 * repeating restore/keep prompt (owner 2026-09-22) is invisible to any test
 * whose `importBlob` does not change what the next `getProfile` returns.
 */

const LOCAL_UPDATED_AT = '2026-09-19T10:00:00.000Z';
/**
 * Strictly LATER than `LOCAL_UPDATED_AT`, and that is not incidental: a cloud
 * blob's `savedAt` is stamped at push time and a profile's `updatedAt` only
 * when a field changes, so the real system can only ever produce this
 * ordering. The old fixture made the two equal — the one relation production
 * never hands you — and so never reached the branch that repeated.
 */
const SERVER_SAVED_AT = '2026-09-20T10:00:00.000Z';
/**
 * And the cloud profile's own stamp is older than the push that carried it —
 * the player changed something, then the checkpoint fired. Restoring writes
 * THIS back as the local `updatedAt`, which is why a restore could never
 * satisfy the old comparison and the prompt came back on the next refresh.
 */
const SERVER_PROFILE_UPDATED_AT = '2026-09-20T09:00:00.000Z';

function serverBlob(overrides: Partial<PmdSaveBlob> = {}): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Cloud',
            money: 900,
            rankPoints: 40,
            storyFlags: {},
            updatedAt: SERVER_PROFILE_UPDATED_AT,
        },
        roster: [],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 4,
            clearedIds: ['tiny-woods'],
            updatedAt: SERVER_PROFILE_UPDATED_AT,
        },
        missions: [],
        savedAt: SERVER_SAVED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...overrides,
    } as PmdSaveBlob;
}

/** This device's save, in the same shape the blob getters assemble. */
function localBlob(): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Local',
            money: 120,
            rankPoints: 10,
            storyFlags: {},
            updatedAt: LOCAL_UPDATED_AT,
        },
        roster: [],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: LOCAL_UPDATED_AT,
        },
        missions: [],
        savedAt: LOCAL_UPDATED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

/**
 * Just the slice of SaveService that `buildSaveBlob`/restore touch — but a
 * slice that READS BACK: `importBlob` replaces the save the getters serve,
 * the way the real one replaces the collections they read.
 */
function fakeSave() {
    return {
        imported: [] as PmdSaveBlob[],
        fresh: false,
        state: localBlob(),
        getProfile(): Promise<PmdSaveBlob['profile']> {
            return Promise.resolve(this.state.profile);
        },
        getRoster(): Promise<PmdSaveBlob['roster']> {
            return Promise.resolve(this.state.roster);
        },
        getBag(): Promise<PmdSaveBlob['bag']> {
            return Promise.resolve(this.state.bag);
        },
        getStorage(): Promise<NonNullable<PmdSaveBlob['storage']>> {
            return Promise.resolve(this.state.storage ?? []);
        },
        getMissions(): Promise<NonNullable<PmdSaveBlob['missions']>> {
            return Promise.resolve(this.state.missions ?? []);
        },
        getSyncExtra: () => Promise.resolve(undefined),
        isFreshInstall(): Promise<boolean> {
            return Promise.resolve(this.fresh);
        },
        importBlob(blob: PmdSaveBlob): Promise<void> {
            this.imported.push(blob);
            this.state = structuredClone(blob);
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
    /** Whether the recovery screen has thrown the local database away. */
    let recreated: boolean;
    /** Whether that fresh database then opened. */
    let recreateOpens: boolean;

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
                    // Progress lives outside SaveService but inside the same
                    // save, so it reads back from the same fixture state.
                    useValue: {
                        getProgress: () => Promise.resolve(save.state.progress),
                        // The save-database recovery screen's half.
                        recreated: () => recreated,
                        recreate: () => {
                            recreated = true;
                            return Promise.resolve(recreateOpens);
                        },
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        user: () => (signedIn ? { id: 1, email: 'p@x.io', name: 'P' } : null),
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

    /**
     * A refresh: the same device (same fixture save, same localStorage, same
     * routes) behind a brand-new service. This is the thing the owner was
     * doing when the prompt came back.
     */
    function reboot(): SyncService {
        TestBed.resetTestingModule();
        sessionReady = new Promise<void>(resolve => (releaseSession = resolve));
        calls = [];
        return makeService();
    }

    /**
     * A server that REMEMBERS: it answers GETs with what it holds and
     * replaces that with whatever a PUT sends, echoing the new `savedAt` the
     * way api-time does. A fixed-response route cannot show a second boot
     * anything, and a second boot is where the bug lived.
     */
    function serveCloud(blob: PmdSaveBlob | null): void {
        let stored = blob;
        routes.set('GET /api/pmd/save', () => json(200, { blob: stored }));
        routes.set('PUT /api/pmd/save', () => {
            stored = calls[calls.length - 1].body;
            return json(200, { savedAt: stored?.savedAt });
        });
    }

    beforeEach(() => {
        save = fakeSave();
        calls = [];
        signedIn = true;
        recreated = false;
        recreateOpens = true;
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
        vi.useRealTimers();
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

    describe('settled() — the gate for writing server goods into the save', () => {
        it('holds until the boot pass is done, then reports an unanswered offer', async () => {
            routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob() }));
            const sync = makeService();
            let answer: boolean | undefined;
            void sync.settled().then(value => (answer = value));
            await settle();
            // Session not validated yet: the pass has not even started pulling.
            expect(answer).toBeUndefined();

            releaseSession();
            await vi.waitFor(() => expect(answer).toBe(false));
            expect(sync.conflict()).not.toBeNull();
        });

        it('answers true once the save that stands is this device’s', async () => {
            const sync = makeService();
            releaseSession();
            expect(await sync.settled()).toBe(true);
        });

        it('answers true straight away for a guest — nothing to reconcile', async () => {
            signedIn = false;
            const sync = makeService();
            expect(await sync.settled()).toBe(true);
        });
    });

    it('pushes on boot when the server has nothing, without asking', async () => {
        const sync = makeService();
        releaseSession();
        await settle();

        expect(sync.conflict()).toBeNull();
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(1);
    });

    it('announces a landed push — and only a landed one — so the attestation can follow', async () => {
        const sync = makeService();
        const pushed = vi.fn();
        TestBed.inject(SavePushedEvents).listen(pushed);
        releaseSession();
        await settle();
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(1);
        expect(pushed).toHaveBeenCalledTimes(1);

        routes.set('PUT /api/pmd/save', () => json(500, {}));
        expect(await sync.pushSnapshot()).toBe(false);
        expect(pushed).toHaveBeenCalledTimes(1);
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

    // ─── the boot AFTER the answer (owner 2026-09-22) ───

    it('does not ask again on the next refresh once the cloud save was accepted', async () => {
        serveCloud(serverBlob());
        const first = makeService();
        releaseSession();
        await settle();
        expect(first.conflict()).not.toBeNull();

        await first.keepServerSave();

        const second = reboot();
        releaseSession();
        await settle();

        // The question was answered. Asking it again — which is what shipped,
        // on every refresh, forever — is not a smaller bug for being a dialog.
        expect(second.conflict()).toBeNull();
        // And a boot with nothing new spends no history slot: api-time
        // rotates its save history on every `savedAt` it stores.
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('does not ask again on the next refresh once the local save was kept', async () => {
        serveCloud(serverBlob());
        const first = makeService();
        releaseSession();
        await settle();
        expect(await first.keepLocalSave()).toBe(true);

        const second = reboot();
        releaseSession();
        await settle();

        expect(second.conflict()).toBeNull();
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('still pushes on the next boot when the player has played since', async () => {
        serveCloud(serverBlob());
        const first = makeService();
        releaseSession();
        await settle();
        await first.keepServerSave();

        // A dungeon run's worth of money, on the save that was just restored.
        save.state = { ...save.state, profile: { ...save.state.profile, money: 1500 } };

        const second = reboot();
        releaseSession();
        await settle();

        expect(second.conflict()).toBeNull();
        const put = saveCalls().filter(call => call.method === 'PUT');
        expect(put).toHaveLength(1);
        expect(put[0].body?.profile.money).toBe(1500);
        expect(put[0].url).not.toContain('fork');
    });

    it('asks again when ANOTHER device has pushed since this one synced', async () => {
        serveCloud(serverBlob());
        const first = makeService();
        releaseSession();
        await settle();
        await first.keepServerSave();

        // The stamp recognises one snapshot, not "anything from the cloud".
        serveCloud(
            serverBlob({
                profile: { ...serverBlob().profile, teamName: 'Team Phone', money: 4000 },
                savedAt: '2026-09-21T18:00:00.000Z',
            }),
        );
        const second = reboot();
        releaseSession();
        await settle();

        expect(second.conflict()?.server.profile.teamName).toBe('Team Phone');
    });

    it('does not ask when the two saves hold identical content', async () => {
        // A device with no stamp yet — the first boot after this fix ships,
        // or a cleared localStorage — whose cloud save is its own, pushed by
        // an earlier build and therefore stamped later than the profile.
        serveCloud({ ...structuredClone(save.state), savedAt: SERVER_SAVED_AT });
        const sync = makeService();
        releaseSession();
        await settle();

        expect(sync.conflict()).toBeNull();
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('runs ONE resolution pass when a sign-in lands during the boot pass', async () => {
        serveCloud(serverBlob());
        const sync = makeService();
        releaseSession();
        // The sign-in dialog resolving while the constructor's pass is still
        // in flight. Two passes would each pull and each raise an offer, and
        // the second `_conflict.set` would replace the object the first
        // raised — so the player's answer would resolve a conflict nobody is
        // holding, and the surviving pass would never learn it was answered.
        const viaDialog = sync.resolveOnLogin();
        await settle();

        expect((await viaDialog).action).toBe('offer-restore');
        expect(saveCalls().filter(call => call.method === 'GET')).toHaveLength(1);

        await sync.keepServerSave();
        expect(sync.conflict()).toBeNull();
    });

    it('lets one tab per device reconcile, and the other re-read', async () => {
        // Only the lease's intervals are fake (its poll and the holder's
        // renewal), so the wait below is stepped, not slept; `settle()`'s
        // setTimeout stays real.
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        // The other tab got there first and is holding an open prompt.
        const otherTab = new ReconcileLease('other-tab');
        expect(otherTab.acquire()).toBe(true);
        serveCloud(serverBlob());

        const sync = makeService();
        releaseSession();
        await settle();

        // Not even a pull: this tab has no business asking a question that is
        // already on screen somewhere else, against a save that is about to
        // change under it.
        expect(saveCalls()).toHaveLength(0);
        expect(sync.conflict()).toBeNull();

        // The other tab's player accepts the cloud save. One device, one
        // database — so this tab's save is the cloud save now too.
        save.state = structuredClone(serverBlob());
        writeLastSynced({ savedAt: SERVER_SAVED_AT, contentHash: null, userId: 1 });
        otherTab.release();
        // The waiting tab's next poll (a quarter-second one) finds the lease
        // free; its pass then runs to the end, which `settled()` waits for.
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await sync.settled()).toBe(true);

        // It re-read rather than asked, and found nothing left to decide.
        expect(saveCalls().filter(call => call.method === 'GET')).toHaveLength(1);
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
        expect(sync.conflict()).toBeNull();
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

    // ─── The save-database recovery screen (2026-09-28) ───

    it('the recovery restore imports the cloud save into a recreated database and pushes nothing', async () => {
        serveCloud(serverBlob());
        const sync = makeService();
        releaseSession();
        await settle();
        calls = [];

        expect(await sync.restoreIntoRecreatedDatabase(serverBlob())).toBe(true);
        expect(recreated).toBe(true);
        expect(save.state.profile.teamName).toBe('Team Cloud');
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });

    it('does not import when the fresh database would not open either', async () => {
        recreateOpens = false;
        const sync = makeService();
        releaseSession();
        await settle();
        const before = save.state.profile.teamName;

        expect(await sync.restoreIntoRecreatedDatabase(serverBlob())).toBe(false);
        expect(save.state.profile.teamName).toBe(before);
    });

    it('a boot pass that waited out a failed open decides nothing about the recreated, empty save', async () => {
        // The boot pull came back empty (offline at boot, say) — on its own
        // that means "push this device's save". But the database this pass
        // was waiting on is the one the recovery screen just threw away; its
        // "fresh install" is the gap before the cloud save is imported, and
        // pushing it would overwrite the save being restored.
        const sync = makeService();
        recreated = true;
        releaseSession();
        await settle();

        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
        expect(await sync.pushSnapshot()).toBe(false);
        expect(saveCalls().filter(call => call.method === 'PUT')).toHaveLength(0);
    });
});
