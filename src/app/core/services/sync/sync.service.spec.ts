import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import { NEVER } from 'rxjs';
import { REGISTER_CONFIG, SAVE_ERRORS, SAVE_LIMITS, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SyncService } from './sync.service';
import { ReconcileLease } from './reconcile-lease';
import { SavePushedEvents } from './save-pushed';
import { writeLastSynced } from './last-synced';
import { SAVE_REVISION_KEY, readAdoptedRevision, writeAdoptedRevision } from './save-revision';
import type { SaveTooLargeError } from './save-too-large';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { HttpTestingController } from '@angular/common/http/testing';
import {
    answerPmdApiAsSent,
    answerPmdRequest,
    answerPmdRequestUnreadable,
    sentPmdApi,
    servePmdApi,
    type PmdApiAnswer,
    type PmdApiReply,
} from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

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

/**
 * This device's save, in the same shape the blob getters assemble. It has
 * real progress of its own (a dungeon cleared, `save-progress.ts`): these
 * specs are about two saves that each hold a game. A new game against a
 * cloud save with progress is never asked about, only restored over
 * (`sync.fresh-over-mature.spec.ts`).
 */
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
            highestUnlockedIndex: 2,
            clearedIds: ['beach-cave'],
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
        ...NOTHING_ON_THE_MOVE,
        isFreshInstall(): Promise<boolean> {
            return Promise.resolve(this.fresh);
        },
        importBlob(blob: PmdSaveBlob): Promise<ImportBlobResult> {
            this.imported.push(blob);
            this.state = structuredClone(blob);
            return Promise.resolve(NOTHING_KEPT);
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
    /** `METHOD path` → the answer the next request to it gets. */
    let routes: Map<string, () => PmdApiReply | Promise<PmdApiReply>>;
    /**
     * Whether `serve` answers every request as it is sent. A test that
     * answers one at a time (`sentPmdApi`) turns it off before `makeService`.
     */
    let answerAsSent: boolean;
    /** Whether the recovery screen has thrown the local database away. */
    let recreated: boolean;
    /** Whether that fresh database then opened. */
    let recreateOpens: boolean;
    /** The page reload an adopted reset ends in. */
    let reload: ReturnType<typeof vi.fn>;

    function json(status: number, body: unknown): PmdApiAnswer {
        return { status, body };
    }

    /**
     * api-time, through the real HttpClient and route definitions: every
     * request is recorded, then answered from `routes`.
     */
    function serve(request: HttpRequest<unknown>): PmdApiReply | Promise<PmdApiReply> {
        const url = request.urlWithParams;
        calls.push({ url, method: request.method, body: sentJson(request) as PmdSaveBlob | null });
        // apiBaseUrl is relative ('/api'), so there is no URL to parse —
        // the path is everything before the query.
        const route = routes.get(`${request.method} ${url.split('?')[0]}`);
        return route ? route() : json(200, { blob: null });
    }

    /** Every request that has hit `/pmd/save`, in order. */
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
                ...(answerAsSent ? [answerPmdApiAsSent(serve)] : []),
                { provide: PAGE_RELOAD, useValue: reload },
                { provide: SaveService, useValue: save },
                {
                    provide: DatabaseService,
                    // Progress lives outside SaveService but inside the same
                    // save, so it reads back from the same fixture state.
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: () => Promise.resolve(save.state.progress),
                        // The save-database recovery screen's half.
                        recreated: () => recreated, dexNoRepair: () => null,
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
                        // One account session, the one the hint names: these
                        // tests are about what its reconcile decides.
                        sessionStarted$: NEVER,
                        sessionChangedElsewhere$: NEVER,
                        signedOut$: NEVER,
                        accountChangedElsewhere$: NEVER,
                        signedOutOnPurpose: () => false,
                        whenSettled: () => sessionReady,
                        renewSession: async () => false,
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
        reload = vi.fn();
        routes = new Map();
        answerAsSent = true;
        sessionReady = new Promise<void>(resolve => (releaseSession = resolve));
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(1);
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
        // The pull says "no server save", so the client decides to push — and
        // another device's push has landed in between: the server refuses it.
        routes.set('GET /api/pmd/save', () => json(200, { blob: null }));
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

    it('never pushes on a pull that got no answer: an outage is not "no server save"', async () => {
        routes.set('GET /api/pmd/save', () => json(500, {}));
        const sync = makeService();
        releaseSession();
        await settle();
        expect(saveCalls().map(call => call.method)).toEqual(['GET']);

        // A checkpoint asks again rather than pushing blind.
        expect(await sync.pushSnapshot()).toBe(false);
        expect(saveCalls().map(call => call.method)).toEqual(['GET', 'GET']);

        routes.set('GET /api/pmd/save', () => json(200, { blob: null }));
        expect(await sync.pushSnapshot()).toBe(true);
        expect(saveCalls().map(call => call.method)).toEqual(['GET', 'GET', 'GET', 'PUT']);
    });

    it('reads a 2xx pull it cannot read as no answer, never as "no server save"', async () => {
        // An edge's page on a 200, and a 200 with no body: neither says what
        // the cloud holds, so neither may be pushed over.
        answerAsSent = false;
        for (const answer of ['unreadable', { status: 200, body: null }] as const) {
            TestBed.resetTestingModule();
            const sync = makeService();
            const http = TestBed.inject(HttpTestingController);
            releaseSession();
            const pull = await sentPmdApi(http, 'GET', '/api/pmd/save');
            if (answer === 'unreadable') answerPmdRequestUnreadable(pull, '<html>edge</html>');
            else answerPmdRequest(pull, answer);
            await settle();
            http.expectNone({ method: 'PUT', url: '/api/pmd/save' });
            expect(sync.conflict()).toBeNull();
        }
    });

    it('never pushes on a pull that runs out of time', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        // api-time never answers this one.
        routes.set('GET /api/pmd/save', () => new Promise<PmdApiReply>(() => undefined));
        const sync = makeService();
        releaseSession();
        await vi.advanceTimersByTimeAsync(SAVE_SYNC.pullTimeoutMs);
        expect(saveCalls().map(call => call.method)).toEqual(['GET']);
        expect(sync.conflict()).toBeNull();
    });

    it('counts a 2xx push whose answer it cannot read as stored', async () => {
        // The server stored it; only the echo is lost, so the stamp is the
        // blob's own `savedAt`, which is what api-time stores verbatim.
        answerAsSent = false;
        const sync = makeService();
        const http = TestBed.inject(HttpTestingController);
        const pushed = vi.fn();
        TestBed.inject(SavePushedEvents).listen(pushed);
        releaseSession();
        answerPmdRequest(await sentPmdApi(http, 'GET', '/api/pmd/save'), { body: { blob: null } });
        answerPmdRequestUnreadable(await sentPmdApi(http, 'PUT', '/api/pmd/save'), '<html>edge</html>');
        await settle();
        expect(pushed).toHaveBeenCalledTimes(1);
        // Reconciled: the next checkpoint is a plain push, not another pull.
        const sent: HttpRequest<unknown>[] = [];
        expect(await servePmdApi(http, sync.pushSnapshot(), () => ({ body: { savedAt: LOCAL_UPDATED_AT } }), sent)).toBe(true);
        expect(sent.filter(request => request.url.includes('/pmd/save')).map(request => request.method)).toEqual(['PUT']);
    });

    it('falls back to a fresh pull when the 409 body is unreadable', async () => {
        // Older than this device's save, so the boot pass resolves to a push
        // — and an api-time behind a proxy answers the PUT with HTML.
        routes.set('GET /api/pmd/save', () =>
            json(200, { blob: serverBlob({ savedAt: '2026-09-18T10:00:00.000Z' }) }),
        );
        routes.set(
            'PUT /api/pmd/save',
            () => ({ status: 409, body: '<html>gateway</html>' }),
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
        // Only the lease's intervals and clock are fake (its poll, the
        // holder's renewal and the TTL it is measured against), so the wait
        // below is stepped, not slept; `settle()`'s setTimeout stays real.
        // The clock has to be fake too: with the renewal frozen, a real
        // `Date.now()` let the other tab's 10 s lease lapse whenever the full
        // suite stalled this worker that long, and this tab then pulled.
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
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

    // ─── the save revision handshake (#2669) ───

    describe('save revisions — an admin-replaced save is adopted, never overwritten', () => {
        function puts(): Call[] {
            return saveCalls().filter(call => call.method === 'PUT');
        }

        /** The body of the n-th PUT, with the request metadata the blob type leaves out. */
        function putBody(n: number): { basedOnRevision?: number } {
            return puts()[n].body as unknown as { basedOnRevision?: number };
        }

        it('sends the adopted revision with every PUT, and adopts the one each PUT answers with', async () => {
            routes.set('PUT /api/pmd/save', () => json(200, { savedAt: LOCAL_UPDATED_AT, revision: 4 }));
            const sync = makeService();
            releaseSession();
            await settle();

            // Nothing recorded and nothing on the server: absent is 0.
            expect(putBody(0).basedOnRevision).toBe(0);
            expect(readAdoptedRevision(1)).toBe(4);

            expect(await sync.pushSnapshot()).toBe(true);
            expect(putBody(1).basedOnRevision).toBe(4);
        });

        it('adopts the server copy at boot when its revision is ahead — no prompt, no push', async () => {
            writeAdoptedRevision(1, 1);
            routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob(), revision: 2 }));
            const sync = makeService();
            releaseSession();
            await settle();

            // Without the handshake this is an either/or prompt (the server
            // save is newer); an admin restore is not the player's to refuse.
            expect(sync.conflict()).toBeNull();
            expect(save.imported.map(blob => blob.profile.teamName)).toEqual(['Team Cloud']);
            expect(puts()).toHaveLength(0);
            expect(readAdoptedRevision(1)).toBe(2);
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe('transfer.sync.adopted');
            expect(await sync.settled()).toBe(true);
        });

        it('weighs a save at the adopted revision as it always has', async () => {
            writeAdoptedRevision(2, 1);
            routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob(), revision: 2 }));
            const sync = makeService();
            releaseSession();
            await settle();

            expect(save.imported).toHaveLength(0);
            expect(sync.conflict()?.server.profile.teamName).toBe('Team Cloud');
        });

        it('reads another account’s revision as unrecorded', async () => {
            writeAdoptedRevision(9, 2);
            expect(readAdoptedRevision(1)).toBeNull();
            expect(readAdoptedRevision(2)).toBe(9);
        });

        it('on a device that never recorded one, takes the revision of the snapshot it last synced as its base', async () => {
            // The first boot on this build: the server is past 0 (its own
            // pushes, or an old admin write), but it still holds exactly the
            // snapshot this device synced — nobody replaced it since.
            writeLastSynced({ savedAt: SERVER_SAVED_AT, contentHash: null, userId: 1 });
            routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob(), revision: 5 }));
            routes.set('PUT /api/pmd/save', () => json(200, { savedAt: LOCAL_UPDATED_AT, revision: 6 }));
            makeService();
            releaseSession();
            await settle();

            // Weighed as before (played since, so pushed), on top of revision 5.
            expect(save.imported).toHaveLength(0);
            expect(putBody(0).basedOnRevision).toBe(5);
            expect(readAdoptedRevision(1)).toBe(6);
        });

        it('on a device that never recorded one, adopts a server copy it never synced (absent is 0)', async () => {
            writeLastSynced({ savedAt: '2026-09-01T00:00:00.000Z', contentHash: null, userId: 1 });
            routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob(), revision: 1 }));
            const sync = makeService();
            releaseSession();
            await settle();

            expect(sync.conflict()).toBeNull();
            expect(save.imported).toHaveLength(1);
            expect(puts()).toHaveLength(0);
        });

        it('adopts the server copy when a checkpoint PUT is refused as superseded, and does not retry the push', async () => {
            const sync = makeService();
            releaseSession();
            await settle();
            expect(puts()).toHaveLength(1);

            // An admin restores the save mid-session.
            routes.set('GET /api/pmd/save', () => json(200, { blob: serverBlob(), revision: 3 }));
            routes.set('PUT /api/pmd/save', () => json(409, { statusCode: 409, code: 'save.superseded', message: 'save.superseded' }));

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(2);
            expect(save.imported.map(blob => blob.profile.teamName)).toEqual(['Team Cloud']);
            expect(sync.conflict()).toBeNull();
            expect(readAdoptedRevision(1)).toBe(3);

            // The next checkpoint is based on the adopted revision.
            routes.set('PUT /api/pmd/save', () => json(200, { savedAt: SERVER_SAVED_AT, revision: 4 }));
            expect(await sync.pushSnapshot()).toBe(true);
            expect(putBody(2).basedOnRevision).toBe(3);
        });

        it('starts over on an admin reset: the local save is thrown away and the page reloads', async () => {
            writeAdoptedRevision(1, 1);
            routes.set('GET /api/pmd/save', () => json(200, { blob: null, revision: 2 }));
            makeService();
            releaseSession();
            await settle();

            expect(recreated).toBe(true);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(puts()).toHaveLength(0);
            expect(readAdoptedRevision(1)).toBe(2);

            // The line survives the reload, said once.
            const after = reboot();
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe('transfer.sync.startedOver');
            expect(after).toBeTruthy();
            reboot();
            expect(TestBed.inject(TransferNoticeService).notice()).toBeNull();
        });

        it('a fresh install just records a reset — there is nothing to throw away', async () => {
            save.fresh = true;
            writeAdoptedRevision(1, 1);
            routes.set('GET /api/pmd/save', () => json(200, { blob: null, revision: 2 }));
            makeService();
            releaseSession();
            await settle();

            expect(recreated).toBe(false);
            expect(reload).not.toHaveBeenCalled();
            expect(readAdoptedRevision(1)).toBe(2);
        });

        it('keeps working unchanged against an api-time that sends no revision', async () => {
            serveCloud(null);
            makeService();
            releaseSession();
            await settle();

            expect(puts()).toHaveLength(1);
            expect(localStorage.getItem(SAVE_REVISION_KEY)).toContain('"revision":0');
        });
    });
    describe('a save too big for the cloud (audit LIB-33)', () => {
        function puts(): Call[] {
            return saveCalls().filter(call => call.method === 'PUT');
        }

        /** What the reports carried, in order. */
        let reported: unknown[] = [];

        /** Every report the service files, by where; `reportRejection` is curried. */
        function spyReports(): string[] {
            const where: string[] = [];
            reported = [];
            vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockImplementation(at => {
                where.push(at);
                return (error: unknown) => {
                    reported.push(error);
                };
            });
            return where;
        }

        /** Boot with a working server, so each test starts from a landed push. */
        async function booted(): Promise<{ sync: SyncService; notices: TransferNoticeService; shows: string[]; reports: string[] }> {
            serveCloud(null);
            const sync = makeService();
            const notices = TestBed.inject(TransferNoticeService);
            const shows: string[] = [];
            const show = notices.show.bind(notices);
            vi.spyOn(notices, 'show').mockImplementation((key, params) => {
                shows.push(key);
                show(key, params);
            });
            const reports = spyReports();
            releaseSession();
            await settle();
            expect(puts()).toHaveLength(1);
            return { sync, notices, shows, reports };
        }

        it('tells the player once when api-time answers 413, and reports it with the size', async () => {
            const { sync, notices, shows, reports } = await booted();
            routes.set('PUT /api/pmd/save', () =>
                json(413, { statusCode: 413, code: SAVE_ERRORS.tooLarge, message: SAVE_ERRORS.tooLarge }),
            );

            expect(await sync.pushSnapshot()).toBe(false);
            expect(notices.notice()?.key).toBe('transfer.sync.tooLarge');
            expect(reports).toEqual(['sync/save-too-large']);

            // The next checkpoint is the same refusal: said once a session, not at every one.
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(3);
            expect(shows).toEqual(['transfer.sync.tooLarge']);
            expect(reports).toEqual(['sync/save-too-large']);
        });

        it('reads a proxy’s unkeyed 413 the same way', async () => {
            const { sync, notices } = await booted();
            routes.set('PUT /api/pmd/save', () => ({ status: 413, body: '<html>413 Request Entity Too Large</html>' }));

            expect(await sync.pushSnapshot()).toBe(false);
            expect(notices.notice()?.key).toBe('transfer.sync.tooLarge');
        });

        it('says it again after a push lands and the save outgrows the cloud a second time', async () => {
            const { sync, shows } = await booted();
            routes.set('PUT /api/pmd/save', () => json(413, { code: SAVE_ERRORS.tooLarge }));
            await sync.pushSnapshot();
            serveCloud(null);
            expect(await sync.pushSnapshot()).toBe(true);
            routes.set('PUT /api/pmd/save', () => json(413, { code: SAVE_ERRORS.tooLarge }));
            await sync.pushSnapshot();

            expect(shows).toEqual(['transfer.sync.tooLarge', 'transfer.sync.tooLarge']);
        });

        it('does not send a body over the contract ceiling, and says so', async () => {
            const { sync, notices } = await booted();
            // Valid field by field (each setting is under its bound), but the
            // whole PUT is past `SAVE_LIMITS.maxBodyBytes`.
            const value = 'x'.repeat(SAVE_LIMITS.settingValueMax);
            const entries = Math.ceil(SAVE_LIMITS.maxBodyBytes / value.length) + 1;
            save.state.profile = {
                ...save.state.profile,
                settings: Object.fromEntries(Array.from({ length: entries }, (_, i) => [`s${i}`, value])),
            };

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(1);
            expect(notices.notice()?.key).toBe('transfer.sync.tooLarge');
        });

        it('does not send a save its own parse refuses on a size bound alone, and says so', async () => {
            const { sync, notices, reports } = await booted();
            save.state.profile = { ...save.state.profile, teamName: 'T'.repeat(SAVE_LIMITS.teamNameMax + 1) };

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(1);
            expect(notices.notice()?.key).toBe('transfer.sync.tooLarge');
            expect(reports).toEqual(['sync/save-too-large']);
            // The report names the field, so the next one needs no production read (PMD-ONLINE-CV).
            const error = reported[0] as SaveTooLargeError;
            expect(error.fields).toEqual([`profile.teamName (max ${SAVE_LIMITS.teamNameMax})`]);
            expect(error.message).toContain(`at profile.teamName (max ${SAVE_LIMITS.teamNameMax})`);
        });

        it('names the roster and how many to set free when the roster is over its cap (doc 93 §5.3)', async () => {
            const { sync, notices, reports } = await booted();
            const over = 3;
            const mon = (i: number) => ({
                id: `mon-${i}`,
                species: 'Pikachu',
                dexNo: 25,
                level: 5,
                xp: 0,
                moves: [],
                heldItem: null,
                partySlot: -1,
                isBossRecruit: false,
                recruitedAt: '2026-12-01T00:00:00.000Z',
            });
            save.state.roster = Array.from({ length: REGISTER_CONFIG.rosterCap + over }, (_, i) => mon(i));

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(1);
            expect(notices.notice()).toEqual({
                key: 'transfer.sync.rosterOverCap',
                params: { cap: REGISTER_CONFIG.rosterCap.toLocaleString(), over: String(over) },
            });
            expect(reports).toEqual(['sync/save-too-large']);
            expect((reported[0] as SaveTooLargeError).fields).toEqual([`roster (max ${REGISTER_CONFIG.rosterCap})`]);

            // One set free: the line still up says how many are left, and nothing is reported again.
            save.state.roster = save.state.roster.slice(1);
            expect(await sync.pushSnapshot()).toBe(false);
            expect(notices.notice()?.params).toMatchObject({ over: String(over - 1) });
            expect(reports).toEqual(['sync/save-too-large']);

            // At the cap, it backs up again.
            save.state.roster = save.state.roster.slice(over - 1);
            expect(await sync.pushSnapshot()).toBe(true);
        });

        it('keeps a malformed save a plain failed push, not a size notice', async () => {
            const { sync, notices } = await booted();
            save.state.profile = { ...save.state.profile, money: -1 };

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(1);
            expect(notices.notice()).toBeNull();
        });
    });

    describe('completeBoardMission — the turn-in waits for the server (api-time #549)', () => {
        const URL = 'POST /api/pmd/board/complete';

        it('posts the board date and id, and reads a first completion as credited', async () => {
            routes.set(URL, () => json(200, { rpAwarded: 20, moneyAwarded: 400, alreadyCompleted: false }));
            const sync = makeService();

            expect(await sync.completeBoardMission('2026-11-10', 'daily-2026-11-10-0')).toEqual({
                kind: 'recorded',
                credited: true,
            });
            const call = calls.find(c => c.url.includes('/pmd/board/complete'))!;
            expect(call.method).toBe('POST');
            expect(call.body).toEqual({ boardDate: '2026-11-10', missionId: 'daily-2026-11-10-0' });
        });

        it('reads a replay as recorded with no credit', async () => {
            routes.set(URL, () => json(200, { rpAwarded: 20, moneyAwarded: 400, alreadyCompleted: true }));
            expect(await makeService().completeBoardMission('2026-11-10', 'daily-2026-11-10-0')).toEqual({
                kind: 'recorded',
                credited: false,
            });
        });

        it('reads the out-of-window 400 as a handled outcome, not a throw', async () => {
            // Nest's body for api-time's BadRequestException, word for word.
            routes.set(URL, () =>
                json(400, {
                    statusCode: 400,
                    message: "boardDate must be today's game day (2026-11-10) or yesterday's (2026-11-09)",
                    error: 'Bad Request',
                }),
            );
            await expect(makeService().completeBoardMission('2026-11-08', 'daily-2026-11-08-0')).resolves.toEqual({
                kind: 'window-closed',
            });
        });

        it('reads any other 400 as a failed send, which keeps the job', async () => {
            routes.set(URL, () =>
                json(400, { statusCode: 400, message: 'Validation failed', errors: [{ path: ['missionId'] }] }),
            );
            expect(await makeService().completeBoardMission('2026-11-10', 'daily-2026-11-10-0')).toEqual({ kind: 'unsent' });
        });

        it('is unsent offline or signed out, and never rejects', async () => {
            routes.set(URL, () => 'offline');
            expect(await makeService().completeBoardMission('2026-11-10', 'daily-2026-11-10-0')).toEqual({ kind: 'unsent' });

            signedIn = false;
            expect(await reboot().completeBoardMission('2026-11-10', 'daily-2026-11-10-0')).toEqual({ kind: 'unsent' });
            expect(calls.filter(c => c.url.includes('/pmd/board/complete'))).toHaveLength(0);
        });
    });
});
