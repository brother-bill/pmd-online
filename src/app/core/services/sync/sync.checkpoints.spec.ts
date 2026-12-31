import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { UnlockEvents } from '../database/unlock-events';
import { SaveService } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { writeSaveOwner } from './save-owner';
import { RUN_IN_PLAY } from './run-in-play';
import { SyncService } from './sync.service';

/**
 * When the save reaches the server (Discord, owner 2026-12-09: "a cloud sync
 * overrode progress that never got sent to the server... will be making more
 * save progress checks").
 *
 * Progress that never left a device is what an older cloud copy replaces:
 * another device plays on from the cloud, or the browser drops the page's
 * storage, and the copy that comes back is the one from before. Three gaps
 * let progress sit on a device:
 *
 * - the window. A run's exit push starts it, so the shop visit after a run
 *   was held back for up to five minutes, and a page closed inside them
 *   sent nothing. A change at a shop or in storage now goes up
 *   `progressCheckpointMs` after the last one (`markDirty({ soon: true })`).
 * - the background. A phone that switches apps may never run the page
 *   again, so unsent progress goes up as the page is hidden.
 * - no answer. A checkpoint (a run's end included) that met a dead link was
 *   dropped until the next change or boot; it is now tried once per window
 *   until one lands.
 *
 * And when a cloud copy from elsewhere does meet unsent progress, the prompt
 * says so (`SaveConflict.unsentOnDevice`) and dates the device save no
 * earlier than its last sync, never by a profile stamp a storage move or a
 * recruit leaves behind.
 *
 * Over the real `SyncService` and `SaveService` (an in-memory database), the
 * real cookie session, and api-time's save routes answered by `serve`, on a
 * fake clock.
 */

const A = { id: 696, email: 'a@example.com' };

const MINUTE = 60_000;

/** How long `until` waits, in real time: under the test's own 5s timeout, so it says what never came. */
const UNTIL_LIMIT_MS = 4_000;

/**
 * Waits in REAL time until `ready`, and leaves the fake clock where it is.
 * Not `vi.waitFor`: under fake timers it moves the clock on at every retry.
 * `setImmediate` and `performance` are the ones this spec does not fake.
 */
async function until(ready: () => boolean, what: string): Promise<void> {
    const giveUpAt = performance.now() + UNTIL_LIMIT_MS;
    while (!ready()) {
        if (performance.now() > giveUpAt) throw new Error(`Never came: ${what}`);
        await new Promise<void>(resolve => setImmediate(resolve));
    }
}

/** `ms` of real time, the fake clock left where it is. */
async function realTime(ms: number): Promise<void> {
    const over = performance.now() + ms;
    await until(() => performance.now() >= over, `${ms}ms of real time`);
}

interface SaveCall {
    method: string;
    at: number;
    body: PmdSaveBlob | null;
}

describe('SyncService: checkpoints (Discord, owner 2026-12-09)', () => {
    let server: FakeAuthServer;
    let db: FakeDatabaseService;
    let cloud: PmdSaveBlob | null;
    let calls: SaveCall[];
    /** Answers for the next PUTs, in order; a 200 that stores the blob once they run out. */
    let putStatuses: number[];
    /** How long each answer takes in real time, the fake clock free to move meanwhile; 0 answers at once. */
    let answerTakesMs: number;
    /** The body a refused PUT answers with (a 409's server copy); `{}` by default. */
    let refusalBody: unknown;
    /** What `RUN_IN_PLAY` answers. */
    let playing: boolean;
    let visibility: DocumentVisibilityState;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');
    const gets = () => calls.filter(call => call.method === 'GET');

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return json(200, {});
        calls.push({ method, at: Date.now(), body: method === 'PUT' ? (body as PmdSaveBlob) : null });
        if (method === 'GET') return json(200, { blob: cloud });
        const status = putStatuses.shift();
        if (status !== undefined && status !== 200) return json(status, refusalBody);
        cloud = body as PmdSaveBlob;
        return json(200, { savedAt: cloud.savedAt });
    }

    /** `serve`'s answer, `answerTakesMs` of real time after the request arrived. */
    async function serveSlowly(request: SaveApiRequest): Promise<PmdApiAnswer> {
        const answer = serve(request);
        await realTime(answerTakesMs);
        return answer;
    }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-10T12:00:00.000Z') });
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        cloud = null;
        calls = [];
        putStatuses = [];
        answerTakesMs = 0;
        refusalBody = {};
        playing = false;
        visibility = 'visible';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(request => (answerTakesMs > 0 ? serveSlowly(request) : serve(request))),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => playing } },
            ],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        delete (document as { visibilityState?: unknown }).visibilityState;
        localStorage.clear();
        sessionStorage.clear();
    });

    function save(): SaveService {
        return TestBed.inject(SaveService);
    }

    /** Signed in from boot, with a game of A's on the device; the boot's reconcile pushes it (the cloud is empty). */
    async function boot(): Promise<SyncService> {
        await save().updateProfile({ teamName: 'Team 696', quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        writeSaveOwner(A.id);
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        const sync = TestBed.inject(SyncService);
        expect(await sync.settled()).toBe(true);
        await vi.waitFor(() => expect(puts()).toHaveLength(1));
        return sync;
    }

    /** Something the player owns changed: Poké on hand, as a sale leaves it. */
    async function earn(money: number): Promise<void> {
        await save().updateProfile({ money });
    }

    function hide(): void {
        visibility = 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
    }

    function show(): void {
        visibility = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
    }

    describe('a shop or storage change goes up soon, not at the end of the window', () => {
        it('a sale right after a run\'s push goes up a minute after that push, not five', async () => {
            const sync = await boot();
            const pushedAt = puts()[0].at;

            await vi.advanceTimersByTimeAsync(10_000);
            await earn(500);
            sync.markDirty({ soon: true });

            await vi.advanceTimersByTimeAsync(pushedAt + SAVE_SYNC.progressCheckpointGapMs - 1 - Date.now());
            expect(puts(), 'never sooner than the gap after the last push').toHaveLength(1);
            await vi.advanceTimersByTimeAsync(1);
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
            expect(puts()[1].at - pushedAt).toBe(SAVE_SYNC.progressCheckpointGapMs);
            expect(cloud?.profile.money).toBe(500);

            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            expect(puts(), 'nothing more: the window had nothing left').toHaveLength(2);
        });

        it('a run of changes goes up once, after the last of them', async () => {
            const sync = await boot();
            await vi.advanceTimersByTimeAsync(2 * MINUTE);

            for (let sale = 1; sale <= 4; sale++) {
                await earn(100 * sale);
                sync.markDirty({ soon: true });
                await vi.advanceTimersByTimeAsync(SAVE_SYNC.progressCheckpointMs - 5_000);
            }
            expect(puts(), 'still selling').toHaveLength(1);
            await vi.advanceTimersByTimeAsync(5_000);
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
            expect(cloud?.profile.money).toBe(400);
        });

        it('…but never later than the window would have sent it', async () => {
            const sync = await boot();
            const pushedAt = puts()[0].at;
            for (let sale = 1; sale <= 30; sale++) {
                await earn(sale);
                sync.markDirty({ soon: true });
                await vi.advanceTimersByTimeAsync(SAVE_SYNC.progressCheckpointMs / 2);
            }
            expect(puts().length).toBeGreaterThanOrEqual(2);
            expect(puts()[1].at - pushedAt).toBeLessThanOrEqual(SAVE_SYNC.checkpointWindowMs);
        });

        it('a counter opened and closed with nothing bought sends nothing early', async () => {
            const sync = await boot();
            await vi.advanceTimersByTimeAsync(MINUTE);

            sync.markDirty({ soon: true });
            await vi.advanceTimersByTimeAsync(3 * MINUTE);
            expect(puts()).toHaveLength(1);
            // The window still checks (play time rides it), and finds the
            // server holding this very save: nothing to send.
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            await vi.waitFor(() => expect(sync.pendingLocalChanges()).toBe(false));
            expect(gets()).toHaveLength(2);
            expect(puts()).toHaveLength(1);
        });

        it('never during floor play: the run\'s own exit push carries it', async () => {
            const sync = await boot();
            await earn(500);
            sync.markDirty({ soon: true });
            playing = true;
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            expect(puts()).toHaveLength(1);
            playing = false;
            expect(await sync.pushSnapshot()).toBe(true);
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            expect(puts()).toHaveLength(2);
        });
    });

    describe('a dungeon that opens with no run behind it', () => {
        it('owes a push by itself, soon after the last one', async () => {
            const sync = await boot();
            const pushedAt = puts()[0].at;
            await vi.advanceTimersByTimeAsync(2 * MINUTE);
            // A door opened in town: something in the save changed, and only the database said so.
            await earn(500);
            TestBed.inject(UnlockEvents).emit();
            expect(sync.pendingLocalChanges()).toBe(true);

            await vi.advanceTimersByTimeAsync(SAVE_SYNC.progressCheckpointMs);
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
            expect(puts()[1].at - pushedAt).toBeLessThan(SAVE_SYNC.checkpointWindowMs);
        });

        it('not during floor play: a clear\'s own unlock rides the run\'s exit push', async () => {
            const sync = await boot();
            playing = true;
            await earn(500);
            TestBed.inject(UnlockEvents).emit();
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            expect(puts()).toHaveLength(1);
            playing = false;
            expect(await sync.pushSnapshot()).toBe(true);
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            expect(puts()).toHaveLength(2);
        });
    });

    describe('the page going to the background', () => {
        it('sends progress the server does not have, at once', async () => {
            const sync = await boot();
            await vi.advanceTimersByTimeAsync(MINUTE);
            await earn(500);
            sync.markDirty();

            hide();
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
            expect(cloud?.profile.money).toBe(500);
            show();
            await vi.advanceTimersByTimeAsync(20 * MINUTE);
            expect(puts(), 'the window it covered sends nothing more').toHaveLength(2);
        });

        it('sends progress no checkpoint was asked for (a story beat, a recruit)', async () => {
            await boot();
            await vi.advanceTimersByTimeAsync(MINUTE);
            await earn(500);

            hide();
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
        });

        it('sends nothing when nothing changed, and nothing again on the next hide', async () => {
            const sync = await boot();
            await vi.advanceTimersByTimeAsync(MINUTE);
            sync.markDirty();
            hide();
            show();
            hide();
            await vi.advanceTimersByTimeAsync(1_000);
            expect(puts()).toHaveLength(1);
        });

        it('not during floor play', async () => {
            await boot();
            await vi.advanceTimersByTimeAsync(MINUTE);
            await earn(500);
            playing = true;
            hide();
            await vi.advanceTimersByTimeAsync(1_000);
            expect(puts()).toHaveLength(1);
        });

        it('not within hideFlushGapMs of a push that landed; the window still sends it', async () => {
            const sync = await boot();
            await earn(500);
            sync.markDirty();
            hide();
            await vi.advanceTimersByTimeAsync(1_000);
            expect(puts()).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
        });

        it('a guest sends nothing', async () => {
            server.user = null;
            TestBed.inject(PmdAuthService);
            TestBed.runInInjectionContext(startPmdAuth);
            TestBed.inject(SyncService);
            await earn(500);
            hide();
            await vi.advanceTimersByTimeAsync(MINUTE);
            expect(calls).toHaveLength(0);
        });
    });

    describe('a checkpoint the server did not answer stays owed', () => {
        it('tried once a window until it lands, then nothing more', async () => {
            const sync = await boot();
            await earn(500);
            putStatuses = [503, 503];
            sync.markDirty();

            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            expect(puts()).toHaveLength(2);
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            expect(puts()).toHaveLength(3);
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            expect(puts()).toHaveLength(4);
            expect(cloud?.profile.money).toBe(500);
            await vi.advanceTimersByTimeAsync(30 * MINUTE);
            expect(puts()).toHaveLength(4);
        });

        it('a run\'s exit push that got no answer is tried again a window later', async () => {
            const sync = await boot();
            await earn(500);
            putStatuses = [503];

            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(2);
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            await vi.waitFor(() => expect(puts()).toHaveLength(3));
            expect(cloud?.profile.money).toBe(500);
        });

        it('a refusal is not sent again: it would only be refused again', async () => {
            const sync = await boot();
            await earn(500);
            putStatuses = [400];

            expect(await sync.pushSnapshot()).toBe(false);
            await vi.advanceTimersByTimeAsync(30 * MINUTE);
            expect(puts()).toHaveLength(2);
        });
    });

    /**
     * The request load, per active player per hour, on one hour of play:
     * four rounds of a nine-minute run (its exit push) and six minutes in
     * town, where the player sells at a shop half a minute in, moves items in
     * storage a minute later, and puts the phone down a moment at the four
     * minute mark. Before is the same hour with the shop and storage on the
     * plain window and no background flush, which is what the game did.
     *
     * Measured: 9 PUTs an hour before, 13 after. The GETs are the boot's and
     * one before each push later than `SAVE_SYNC.agreementMs` after the
     * server last answered (user 2321, 2026-12-21: an open page never pushes
     * over another device's save): 9 an hour before, 5 after, of the 120
     * api-time allows. The sale goes up a minute after the run's push and the storage
     * move a minute after that, where both used to wait for the window at
     * five minutes; the window then has nothing left to send. One PUT more
     * per town visit (each a whole save, and one more row in api-time's save
     * history), and the five minutes in which a closed page lost the visit
     * are gone. The hide sends nothing here: nothing changed since the
     * storage move. What the new moments can add is bounded: a soon
     * checkpoint at most one per `progressCheckpointGapMs` (60 an hour, and
     * only while progress keeps changing), a hide only when the save's
     * progress differs from the last one stored.
     */
    describe('a server copy never replaces unsent progress without saying so', () => {
        /** Another device pushed over the copy this one last synced: its next PUT is refused 409 with that copy. */
        function anotherDevicePushed(): void {
            const theirs = { ...(cloud as PmdSaveBlob) };
            theirs.profile = { ...theirs.profile, teamName: 'Team Tablet', money: 9_000 };
            theirs.savedAt = new Date(Date.now() - MINUTE).toISOString();
            cloud = theirs;
            putStatuses = [409];
            refusalBody = { blob: theirs };
        }

        it('the prompt says the device has progress the cloud never received, dated no earlier than its last sync', async () => {
            const sync = await boot();
            await vi.advanceTimersByTimeAsync(MINUTE);
            await earn(500);
            sync.markDirty();
            await vi.advanceTimersByTimeAsync(10 * MINUTE);
            expect(puts()).toHaveLength(2);
            const syncedAt = cloud?.savedAt as string;
            await vi.advanceTimersByTimeAsync(10 * MINUTE);
            // Not a profile field: the profile's date stays at the sale, before that push.
            await save().addToBag('oran-berry', 3);
            anotherDevicePushed();

            expect(await sync.pushSnapshot()).toBe(false);
            const conflict = sync.conflict();
            expect(conflict?.unsentOnDevice).toBe(true);
            expect(Date.parse(conflict?.local.profile.updatedAt ?? '')).toBeLessThan(Date.parse(syncedAt));
            // Older than the other device's copy by its profile's date alone; not by when it was played.
            expect(conflict?.localPlayedAt).toBe(syncedAt);
        });

        it('says nothing of the kind when the device has played nothing since', async () => {
            const sync = await boot();
            await earn(500);
            expect(await sync.pushSnapshot()).toBe(true);
            await vi.advanceTimersByTimeAsync(10 * MINUTE);
            anotherDevicePushed();

            expect(await sync.pushSnapshot()).toBe(false);
            expect(sync.conflict()).not.toBeNull();
            expect(sync.conflict()?.unsentOnDevice).toBeUndefined();
        });
    });

    describe('pendingLocalChanges, for the bug report (#6342)', () => {
        it('goes true on markDirty and false once the checkpoint is stored', async () => {
            const sync = await boot();
            expect(sync.pendingLocalChanges(), 'the boot reconcile stored the save').toBe(false);

            await earn(250);
            sync.markDirty();
            expect(sync.pendingLocalChanges()).toBe(true);

            await vi.advanceTimersByTimeAsync(SAVE_SYNC.checkpointWindowMs);
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
            await vi.waitFor(() => expect(sync.pendingLocalChanges()).toBe(false));
        });

        it('stays true while a run in play holds the checkpoint, and goes false after its stored push', async () => {
            const sync = await boot();
            playing = true;
            await earn(300);
            sync.markDirty();
            await vi.advanceTimersByTimeAsync(3 * SAVE_SYNC.checkpointWindowMs);
            expect(puts(), 'held through floor play').toHaveLength(1);
            expect(sync.pendingLocalChanges()).toBe(true);

            playing = false;
            expect(await sync.pushSnapshot()).toBe(true);
            expect(sync.pendingLocalChanges()).toBe(false);
        });

        it('stays true when the push gets no answer', async () => {
            const sync = await boot();
            await earn(400);
            sync.markDirty();
            putStatuses = [503];
            expect(await sync.pushSnapshot()).toBe(false);
            expect(sync.pendingLocalChanges()).toBe(true);
        });
    });

    describe('load: one hour of play', () => {
        /**
         * The save is built, sent and hashed in real time while the clock is
         * fake, so the clock stops at each push the town is due and moves on
         * only once that push is over. Moved on sooner, a push still hashing
         * the save it stored (`crypto.subtle`, on a real thread) is stamped
         * with a later time than it was sent at, and the next push finds that
         * young enough (`SAVE_SYNC.agreementMs`) to skip its GET: 8 GETs for
         * 9 on a busy computer (2026-12-23).
         */
        async function playAnHour(sync: SyncService, newCheckpoints: boolean): Promise<number[]> {
            const pushes = vi.spyOn(sync, 'pushSnapshot');
            const builds = vi.spyOn(sync, 'buildSaveBlob');
            /** Every save build and push begun so far is over, its answer taken in. */
            const quiet = async (): Promise<void> => {
                await Promise.all(builds.mock.results.map(build => build.value));
                // A build may be what decides on a push: let it start one.
                await new Promise<void>(resolve => setImmediate(resolve));
                await Promise.all(pushes.mock.results.map(push => push.value));
            };
            /** When the town's pushes are due, after the run's own. */
            const townPushes = newCheckpoints ? [MINUTE, 2 * MINUTE] : [5 * MINUTE];

            const townArrivals: number[] = [];
            for (let round = 1; round <= 4; round++) {
                playing = true;
                await vi.advanceTimersByTimeAsync(9 * MINUTE);
                playing = false;
                await earn(1000 * round);
                await sync.pushSnapshot();
                const runEnd = Date.now();
                /** Plays on in town to `at` after the run's end, through each push due on the way. */
                const townUntil = async (at: number): Promise<void> => {
                    for (const due of townPushes) {
                        if (runEnd + due <= Date.now() || due > at) continue;
                        const sent = puts().length;
                        await vi.advanceTimersByTimeAsync(runEnd + due - Date.now());
                        await until(() => puts().length > sent, `round ${round}'s push ${due / 1000}s after the run`);
                        await quiet();
                    }
                    await vi.advanceTimersByTimeAsync(runEnd + at - Date.now());
                };

                await townUntil(30_000);
                await earn(1000 * round + 100);
                sync.markDirty(newCheckpoints ? { soon: true } : {});
                await townUntil(90_000);
                await earn(1000 * round + 200);
                sync.markDirty(newCheckpoints ? { soon: true } : {});
                await townUntil(240_000);
                if (newCheckpoints) {
                    hide();
                    // It sends nothing, but reads the save to find that out.
                    await quiet();
                    await townUntil(245_000);
                    show();
                }
                await townUntil(6 * MINUTE);
                // When the town's last change reached the server, after the run's push.
                const landed = puts().find(call => call.at > runEnd && call.body?.profile.money === 1000 * round + 200);
                townArrivals.push(landed ? landed.at - runEnd : Number.POSITIVE_INFINITY);
            }
            return townArrivals;
        }

        it('before: 9 PUTs, the town\'s progress five minutes after each run', async () => {
            const sync = await boot();
            const arrivals = await playAnHour(sync, false);
            expect(puts()).toHaveLength(9);
            expect(gets()).toHaveLength(9);
            expect(arrivals).toEqual([5 * MINUTE, 5 * MINUTE, 5 * MINUTE, 5 * MINUTE]);
        });

        it('after: 13 PUTs, the town\'s progress two minutes after each run', async () => {
            const sync = await boot();
            const arrivals = await playAnHour(sync, true);
            expect(puts()).toHaveLength(13);
            expect(gets()).toHaveLength(5);
            expect(arrivals).toEqual([2 * MINUTE, 2 * MINUTE, 2 * MINUTE, 2 * MINUTE]);
        });

        it.each([
            ['before', false, 9, 9, 5 * MINUTE],
            ['after', true, 13, 5, 2 * MINUTE],
        ] as const)('%s: the same counts and times on a slow server and a slow computer', async (_hour, newCheckpoints, put, got, arrival) => {
            answerTakesMs = 15;
            const digest = crypto.subtle.digest.bind(crypto.subtle);
            vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (algorithm, data) => {
                const hash = await digest(algorithm, data);
                await realTime(15);
                return hash;
            });
            const sync = await boot();
            const arrivals = await playAnHour(sync, newCheckpoints);
            expect(puts()).toHaveLength(put);
            expect(gets()).toHaveLength(got);
            expect(arrivals).toEqual([arrival, arrival, arrival, arrival]);
        });
    });
});
