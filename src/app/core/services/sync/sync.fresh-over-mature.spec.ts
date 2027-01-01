import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import { SAVE_ERRORS, SAVE_SCHEMA_VERSION, hasRealSaveProgress, saveProgressSummary } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { ServerClock } from '../clock/server-clock.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SLOT_POINTER_KEY, unfreezeSaveSlotForTests } from '../save-slots/save-slot-pointer';
import { GUEST_KEPT_NOTICE, SyncService } from './sync.service';
import { LAST_SYNCED_KEY, clearLastSynced } from './last-synced';
import { GUEST_SAVE_KEY, PARKED_SAVE_KEY_PREFIX, SAVE_OWNER_KEY, SET_ASIDE_SAVE_KEY, clearSaveOwner, writeSaveOwner } from './save-owner';
import { hasRealProgress } from './save-progress';
import { SAVE_REVISION_KEY, readAdoptedRecord } from './save-revision';
import { answerPmdApiAsSent, type PmdApiAnswer, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';

/**
 * The report this spec reproduces (Discord, user 842, recovered by hand on
 * 2026-12-04): a signed-in player with a mature cloud save cleared the site's
 * data, which signed them out too. The game started a new game as a guest
 * (they skipped the tutorial), and they signed in, expecting the old save to
 * come back. The unowned guest save was adopted by the account and PUT over
 * the cloud save, with no question asked: a guest game started after the
 * last cloud push looks newer to the clock comparison. Their device clock
 * was 47 minutes slow, but the same clock stamped both saves.
 */

const MINUTE = 60_000;
/** The player's device: 47 minutes slow. Server minus device, so positive. */
const SLOW_CLOCK_OFFSET_MS = 47 * MINUTE;
/** The last cloud push, stamped by the player's slow clock. */
const CLOUD_SAVED_AT = '2026-12-03T19:13:00.000Z';
/** The guest game, started an hour after it on the same slow clock. */
const GUEST_PLAYED_AT = '2026-12-03T20:13:00.000Z';

function rosterEntry(index: number, partySlot = -1) {
    return {
        id: `mon-${index}`,
        species: 'Bulbasaur',
        dexNo: 1,
        level: 20,
        xp: 0,
        moves: ['Tackle'],
        partySlot,
        isBossRecruit: false,
        recruitedAt: CLOUD_SAVED_AT,
    };
}

/** The cloud save the player lost: 33 Pokémon, 3,471 Poké banked, dungeons cleared. */
function matureSave(slot: 1 | 2): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Mature',
            quizCompletedAt: '2026-10-01T10:00:00.000Z',
            money: 120,
            bankMoney: 3471,
            rankPoints: 640,
            storyFlags: {},
            story: {
                beats: { 'spine.act1.awakening': true, 'spine.act1.tutorial': true, 'spine.act1.bidoof': true },
                choices: {},
                witnessed: {},
            },
            updatedAt: CLOUD_SAVED_AT,
        },
        roster: Array.from({ length: 33 }, (_, i) => rosterEntry(i, i < 2 ? i : -1)),
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 6,
            clearedIds: ['tiny-woods-tutorial', 'tiny-woods', 'thunderwave-cave'],
            updatedAt: CLOUD_SAVED_AT,
        },
        missions: [],
        savedAt: CLOUD_SAVED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...(slot === 1 ? {} : { slot }),
    } as PmdSaveBlob;
}

/** A new game started as a guest with the tutorial skipped: the quiz, the hero and the partner. */
function freshGuestSave(): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Fresh',
            quizCompletedAt: GUEST_PLAYED_AT,
            money: 0,
            rankPoints: 0,
            storyFlags: { 'act1-awakening': true, 'act1-tutorial': true },
            story: {
                beats: { 'spine.act1.awakening': true, 'spine.act1.tutorial': true },
                choices: {},
                witnessed: {},
            },
            updatedAt: GUEST_PLAYED_AT,
        },
        roster: [rosterEntry(0, 0), rosterEntry(1, 1)],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: GUEST_PLAYED_AT },
        missions: [],
        savedAt: GUEST_PLAYED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

interface Call {
    url: string;
    method: string;
    body: Record<string, unknown> | null;
}

/** A guest who played for real: the same new game, with a dungeon cleared. */
function playedGuestSave(): PmdSaveBlob {
    const save = freshGuestSave();
    return {
        ...save,
        profile: { ...save.profile, teamName: 'Team Guest' },
        progress: { ...save.progress, highestUnlockedIndex: 2, clearedIds: ['beach-cave'] },
    } as PmdSaveBlob;
}

describe('the fixtures', () => {
    it("are a new game and a game with progress, by the one shared rule, which is api-time's", () => {
        expect(hasRealProgress(freshGuestSave())).toBe(false);
        expect(hasRealProgress(playedGuestSave())).toBe(true);
        expect(hasRealProgress(matureSave(1))).toBe(true);
        // The fake api-time below refuses by the contract's rule; the client
        // decides by the same one (`save-progress.ts`).
        for (const save of [freshGuestSave(), playedGuestSave(), matureSave(1), matureSave(2)]) {
            expect(hasRealProgress(save)).toBe(hasRealSaveProgress(save));
        }
    });
});

describe.each([1, 2] as const)('SyncService: a fresh save never replaces a mature cloud save (slot %i)', slot => {
    let calls: Call[];
    let cloud: PmdSaveBlob | null;
    let state: PmdSaveBlob;
    let signedIn: boolean;
    let sessions: Subject<void>;
    /** Answers a PUT instead of storing it, when a test sets it (a server refusal). */
    let refusePut: (() => PmdApiReply) | null;
    /** Answers a GET instead of the cloud save, when a test sets it. */
    let answerGet: (() => PmdApiReply) | null;
    /** Runs as a PUT arrives, before api-time weighs it: another device's push landing first. */
    let beforePut: (() => void) | null;
    /** The slot's revision (`slotRevision`): a reset raises it. */
    let revision: number;

    const settle = async () => {
        for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
    };
    const puts = () => calls.filter(call => call.method === 'PUT');
    const teamsPushed = () => puts().map(put => (put.body?.['profile'] as { teamName?: string } | undefined)?.teamName);
    const slotKey = (key: string) => (slot === 1 ? key : `${key}@slot${slot}`);
    const setAside = () => JSON.parse(localStorage.getItem(slotKey(SET_ASIDE_SAVE_KEY)) ?? 'null') as
        | { reason: string; blob: PmdSaveBlob }
        | null;
    /** The guest's kept save (`GUEST_SAVE_KEY`): a guest game never goes into an account by itself. */
    const guestSave = () => JSON.parse(localStorage.getItem(slotKey(GUEST_SAVE_KEY)) ?? 'null') as { blob: PmdSaveBlob } | null;

    function json(status: number, body: unknown): PmdApiAnswer {
        return { status, body };
    }

    /**
     * The account's cloud save, for the slot asked, as api-time keeps it
     * since #773: a PUT is stored as sent, unless it is a save with no real
     * progress over a slot that has some (409 `save.freshOverProgress`, by
     * the contract's `hasRealSaveProgress`). `POST /pmd/save/reset` empties
     * the slot and raises its revision. Every answer names the slot.
     */
    function serve(method: string, url: string, body: Record<string, unknown> | null): PmdApiReply {
        const echo = () => ({ revision, slotRevision: revision, accountId: 1, ...(slot === 1 ? {} : { slot }) });
        if (method === 'POST' && url.includes('/pmd/save/reset')) {
            cloud = null;
            revision++;
            return json(200, { blob: null, savedAt: null, schemaVersion: null, ...echo() });
        }
        if (method === 'GET') {
            if (answerGet) return answerGet();
            return json(200, { blob: cloud, savedAt: cloud?.savedAt ?? null, schemaVersion: cloud ? SAVE_SCHEMA_VERSION : null, ...echo() });
        }
        beforePut?.();
        if (refusePut) return refusePut();
        const { basedOnRevision: _base, expectedAccountId: _account, ...stored } = body ?? {};
        if (cloud && hasRealSaveProgress(cloud) && !hasRealSaveProgress(stored)) {
            return json(409, {
                code: SAVE_ERRORS.freshOverProgress,
                message: 'A new game cannot replace a save with progress',
                blob: cloud,
                savedAt: cloud.savedAt,
                schemaVersion: SAVE_SCHEMA_VERSION,
                storedProgress: saveProgressSummary(cloud),
                incomingProgress: saveProgressSummary(stored),
                ...echo(),
            });
        }
        // Otherwise stored as sent: exactly what happened to the player.
        cloud = stored as unknown as PmdSaveBlob;
        return json(200, { savedAt: cloud.savedAt, schemaVersion: SAVE_SCHEMA_VERSION, blob: null, ...echo() });
    }

    function makeService(options: { clockOffsetMs?: number | null } = {}): SyncService {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    const body = sentJson(request) as Record<string, unknown> | null;
                    calls.push({ url: request.urlWithParams, method: request.method, body });
                    return serve(request.method, request.urlWithParams, body);
                }),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: () => Promise.resolve(state.profile),
                        getRoster: () => Promise.resolve(state.roster),
                        getBag: () => Promise.resolve(state.bag),
                        getStorage: () => Promise.resolve(state.storage),
                        getMissions: () => Promise.resolve(state.missions),
                        getSyncExtra: () => Promise.resolve(undefined),
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: () => Promise.resolve(!state.profile.quizCompletedAt && state.roster.length === 0),
                        mergeTownPlaytime: () => Promise.resolve(),
                        importBlob: (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            state = structuredClone(next);
                            return Promise.resolve({ recipesKept: 0, playtimeRaised: false, runsKept: 0 });
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: () => Promise.resolve(state.progress),
                        recreated: () => false, dexNoRepair: () => null,
                        recreate: () => Promise.resolve(true),
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        user: () => (signedIn ? { id: 1 } : null),
                        sessionReady: Promise.resolve(),
                        sessionStarted$: sessions,
                        sessionChangedElsewhere$: new Subject<void>(),
                        signedOut$: NEVER,
                        accountChangedElsewhere$: NEVER,
                        signedOutOnPurpose: () => false,
                        whenSettled: async () => undefined,
                        renewSession: async () => false,
                        recheckSession: () => undefined,
                    },
                },
            ],
        });
        // The player's 47-minute-slow device clock, as the server's clock measured it.
        const offset = options.clockOffsetMs === undefined ? SLOW_CLOCK_OFFSET_MS : options.clockOffsetMs;
        if (offset !== null) TestBed.inject(ServerClock).pin({ offsetMs: offset, trusted: true });
        return TestBed.inject(SyncService);
    }

    /** The player signs in, and every checkpoint after it gets its turn. */
    async function signIn(sync: SyncService): Promise<void> {
        signedIn = true;
        sessions.next();
        await settle();
        await sync.pushSnapshot();
        await settle();
    }

    function expectCloudBack(): void {
        // Nothing pushed the new game: a checkpoint after the restore sends
        // the restored save, which is the cloud's own.
        expect(teamsPushed()).not.toContain('Team Fresh');
        expect(cloud?.profile.teamName).toBe('Team Mature');
        expect(cloud?.roster).toHaveLength(33);
        expect(state.profile.teamName).toBe('Team Mature');
        expect(state.roster).toHaveLength(33);
        // The save is the account's now, so later checkpoints push it as such.
        expect(JSON.parse(localStorage.getItem(slotKey(SAVE_OWNER_KEY)) ?? '{}')).toEqual({ userId: 1 });
    }

    function stampFor(userId: number, savedAt: string): void {
        localStorage.setItem(slotKey(LAST_SYNCED_KEY), JSON.stringify({ savedAt, contentHash: 'before', userId }));
    }

    beforeEach(() => {
        calls = [];
        cloud = matureSave(slot);
        signedIn = false;
        sessions = new Subject<void>();
        refusePut = null;
        answerGet = null;
        beforePut = null;
        revision = 0;
        // Clear site data: every local note is gone, the slot pointer with them.
        localStorage.clear();
        if (slot !== 1) {
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [1, slot] }));
        }
        // ...and the database: the game starts a new game as a guest, tutorial skipped.
        state = freshGuestSave();
    });

    afterEach(() => {
        unfreezeSaveSlotForTests();
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('reproduces the report: clear site data, new game as a guest, sign in, and the cloud save is not overwritten', async () => {
        const sync = makeService();
        const show = vi.spyOn(TestBed.inject(TransferNoticeService), 'show');
        await settle();
        // Signed out, nothing went anywhere.
        expect(calls).toHaveLength(0);

        // The player signs in hoping the old save comes back.
        await signIn(sync);

        expectCloudBack();
        expect(sync.conflict()).toBeNull();
        expect(localStorage.getItem(slotKey(LAST_SYNCED_KEY))).not.toBeNull();
        // It came back, the device says so, and the new game is kept as the
        // guest's save, which comes back when the player signs out.
        expect(show).toHaveBeenCalledWith(GUEST_KEPT_NOTICE);
        expect(guestSave()?.blob.profile.teamName).toBe('Team Fresh');
    });

    it('restores on a new device or browser, where the session was already signed in at boot', async () => {
        signedIn = true;
        const sync = makeService();
        await settle();
        await sync.pushSnapshot();
        await settle();

        expectCloudBack();
    });

    it('restores the same way with no measured clock at all: the clock is not what decides', async () => {
        const sync = makeService({ clockOffsetMs: null });
        await signIn(sync);

        expectCloudBack();
    });

    it('keeps a guest save with real progress of its own as the guest’s, and loads the account’s cloud save', async () => {
        state = playedGuestSave();
        const sync = makeService();
        await signIn(sync);

        // Never pushed, never weighed against the cloud's, never asked about.
        expect(puts().map(put => put.body?.['profile'])).not.toContainEqual(expect.objectContaining({ teamName: 'Team Guest' }));
        expect(sync.conflict()).toBeNull();
        expect(cloud?.profile.teamName).toBe('Team Mature');
        expect(state.profile.teamName).toBe('Team Mature');
        expect(guestSave()?.blob.profile.teamName).toBe('Team Guest');
    });

    it('offers a guest save to an account whose cloud save has no progress, and moves it in on yes', async () => {
        cloud = { ...freshGuestSave(), profile: { ...freshGuestSave().profile, teamName: 'Team Abandoned', updatedAt: CLOUD_SAVED_AT }, savedAt: CLOUD_SAVED_AT, ...(slot === 1 ? {} : { slot }) } as PmdSaveBlob;
        state = playedGuestSave();
        const sync = makeService();
        await signIn(sync);

        expect(sync.conflict()).toBeNull();
        expect(sync.foreignSave()?.guest).toBe(true);
        expect(cloud?.profile.teamName).toBe('Team Abandoned');
        expect(await sync.adoptForeignSave()).toBe(true);
        expect(cloud?.profile.teamName).toBe('Team Guest');
        expect(guestSave(), 'moved, not copied').toBeNull();
    });

    it('restores over a new game started in a slot this device had never played', async () => {
        // Switching into an empty slot: the pointer has the other slot started only.
        const other = slot === 1 ? 2 : 1;
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [other] }));
        const sync = makeService();
        await signIn(sync);

        expectCloudBack();
    });

    it('restores over a new game started after a guest reset this slot (Settings → Reset this save)', async () => {
        // A reset signed out forgets the owner and the stamp (`SaveSlotsService`);
        // the adopted revision stays.
        localStorage.setItem(slotKey(SAVE_REVISION_KEY), JSON.stringify({ revision: 0, userId: 1 }));
        const sync = makeService();
        await signIn(sync);

        expectCloudBack();
    });

    it('restores over a new game after the save database failed to open and came back empty', async () => {
        // SaveDatabaseOpenError → "Reload to start with a fresh save": the
        // database is new, but localStorage still says the save is account 1's
        // and last synced the very snapshot the cloud holds. That stamp used to
        // read the new game as "played since" and push it.
        localStorage.setItem(slotKey(SAVE_OWNER_KEY), JSON.stringify({ userId: 1 }));
        stampFor(1, CLOUD_SAVED_AT);
        const sync = makeService();
        await signIn(sync);

        expectCloudBack();
    });

    it("restores this account's cloud save over another account's save, which is parked for its owner", async () => {
        state = { ...playedGuestSave(), profile: { ...playedGuestSave().profile, teamName: 'Team Other' } } as PmdSaveBlob;
        localStorage.setItem(slotKey(SAVE_OWNER_KEY), JSON.stringify({ userId: 2 }));
        const sync = makeService();
        await signIn(sync);

        expect(teamsPushed()).not.toContain('Team Other');
        expect(state.profile.teamName).toBe('Team Mature');
        expect(localStorage.getItem(slotKey(`${PARKED_SAVE_KEY_PREFIX}2`))).toContain('Team Other');
    });

    describe("api-time's 409 save.freshOverProgress (api-time #773)", () => {
        /**
         * The cloud had nothing at the GET, so the new game was pushed; by
         * the PUT another device had stored a mature save at revision 3, and
         * api-time refuses the new game over it, with the stored save in the
         * body.
         */
        // The account's own new game (a new device, a reset): a guest's is
        // never pushed at all.
        beforeEach(() => writeSaveOwner(1));

        function matureLandsFirst(): void {
            cloud = null;
            beforePut = () => {
                beforePut = null;
                cloud = matureSave(slot);
                revision = 3;
            };
        }

        it('offers the cloud save, with the new game put aside, and pushes nothing more while it asks', async () => {
            matureLandsFirst();
            const sync = makeService();
            await signIn(sync);

            expect(puts()).toHaveLength(1);
            expect(teamsPushed()).toEqual(['Team Fresh']);
            const conflict = sync.conflict();
            expect(conflict?.freshOverProgress).toBe(true);
            expect(conflict?.server.profile.teamName).toBe('Team Mature');
            expect(conflict?.local.profile.teamName).toBe('Team Fresh');
            expect(conflict?.serverRevision).toBe(3);
            // The new game is kept on the device, as the reconcile keeps one.
            expect(conflict?.deviceKept).toBe(true);
            expect(setAside()).toMatchObject({ reason: 'fresh-over-mature', blob: { profile: { teamName: 'Team Fresh' } } });

            // Never retried: no checkpoint pushes while it is asked.
            expect(await sync.pushSnapshot()).toBe(false);
            sync.markDirty();
            await settle();
            expect(puts()).toHaveLength(1);
        });

        it('names the new game\'s run that sent an SOS, which the cloud save ends', async () => {
            matureLandsFirst();
            const sync = makeService();
            Object.assign(TestBed.inject(DatabaseService), {
                listRunStates: () => Promise.resolve([
                    { dungeonId: 'tiny-woods', floorNumber: 2, inventory: [{ itemKey: 'apple', count: 3 }], status: 'awaiting-rescue' },
                    { dungeonId: 'thunderwave-cave', floorNumber: 1, inventory: [], status: 'active' },
                ]),
            });
            await signIn(sync);
            expect(sync.conflict()?.freshOverProgress).toBe(true);
            expect(sync.conflict()?.suspendedRuns).toEqual([
                { dungeonId: 'tiny-woods', floor: 2, items: 3, keptOnCloudChoice: false, sos: true },
            ]);
        });

        it('refuses "keep this device\'s save": a fork is the same refusal, so nothing is sent', async () => {
            matureLandsFirst();
            const sync = makeService();
            await signIn(sync);

            expect(await sync.keepLocalSave()).toBe(false);
            expect(puts()).toHaveLength(1);
            expect(calls.some(call => call.url.includes('fork=true'))).toBe(false);
            // Still asking: the only answer is the cloud save.
            expect(sync.conflict()?.freshOverProgress).toBe(true);
        });

        it('"Use the cloud save" restores it at the refused revision, the new game still put aside', async () => {
            matureLandsFirst();
            const sync = makeService();
            await signIn(sync);

            await sync.keepServerSave();

            expect(sync.conflict()).toBeNull();
            expect(state.profile.teamName).toBe('Team Mature');
            expect(state.roster).toHaveLength(33);
            expect(readAdoptedRecord(slot)?.revision).toBe(3);
            expect(setAside()).toMatchObject({ reason: 'fresh-over-mature', blob: { profile: { teamName: 'Team Fresh' } } });
            // The next checkpoint sends the cloud's own save, based on it, and lands.
            await sync.pushSnapshot();
            expect(teamsPushed().at(-1)).toBe('Team Mature');
            expect(puts().at(-1)?.body?.['basedOnRevision']).toBe(3);
            expect(cloud?.roster).toHaveLength(33);
        });

        it('with a body it cannot read, asks with the save a second GET finds', async () => {
            cloud = null;
            refusePut = () => {
                cloud = matureSave(slot);
                return json(409, { code: SAVE_ERRORS.freshOverProgress, message: 'refused' });
            };
            const sync = makeService();
            await signIn(sync);

            expect(sync.conflict()?.freshOverProgress).toBe(true);
            expect(sync.conflict()?.server.profile.teamName).toBe('Team Mature');
            expect(sync.conflict()?.serverRevision).toBeUndefined();
            expect(puts()).toHaveLength(1);
        });

        it('with nothing to offer, the next checkpoint pulls instead of pushing again, and restores over the new game', async () => {
            cloud = null;
            refusePut = () => {
                cloud = matureSave(slot);
                answerGet = () => 'offline';
                return json(409, { code: SAVE_ERRORS.freshOverProgress, message: 'refused' });
            };
            const sync = makeService();
            await signIn(sync);
            expect(sync.conflict()).toBeNull();
            expect(puts()).toHaveLength(1);

            // Still unreachable: the checkpoint asks the server, it does not push.
            const getsBefore = calls.filter(call => call.method === 'GET').length;
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(1);
            expect(calls.filter(call => call.method === 'GET').length).toBeGreaterThan(getsBefore);

            // Answered: the reconcile restores the cloud save, as at sign-in,
            // with the new game put aside, and still sends no second PUT.
            refusePut = null;
            answerGet = null;
            await sync.pushSnapshot();
            await settle();
            expect(puts()).toHaveLength(1);
            expect(state.profile.teamName).toBe('Team Mature');
            expect(state.roster).toHaveLength(33);
            // (Set by the refusal above, which the compiler cannot see.)
            expect((cloud as PmdSaveBlob | null)?.profile.teamName).toBe('Team Mature');
            expect(setAside()).toMatchObject({ reason: 'fresh-over-mature', blob: { profile: { teamName: 'Team Fresh' } } });
        });
    });

    describe('a deliberate reset (Settings → Save slots → Reset this save) is the way to start over', () => {
        it('reset, then a new game, then a push: api-time takes it', async () => {
            // A device that plays the account's mature save, in sync with it.
            signedIn = true;
            state = matureSave(slot);
            localStorage.setItem(slotKey(SAVE_OWNER_KEY), JSON.stringify({ userId: 1 }));
            revision = 2;
            const first = makeService();
            await settle();
            await first.settled();
            expect(first.conflict()).toBeNull();

            // Settings → Reset this save: api-time empties the slot, the page
            // clears its copy (`SaveSlotsService.clearLocalSlot`) and reloads.
            const outcome = await first.resetSlot(() => {
                clearLastSynced();
                clearSaveOwner();
                // The empty save is the account's new game (`SaveSlotsService.resetWithAccount`).
                writeSaveOwner(1);
                return Promise.resolve(true);
            });
            expect(outcome).toBe('reset');
            expect(cloud).toBeNull();
            expect(readAdoptedRecord(slot)).toEqual({ revision: 3, userId: 1, reset: true });

            // The reload: a new page, and the player starts a new game.
            TestBed.resetTestingModule();
            unfreezeSaveSlotForTests();
            calls = [];
            state = freshGuestSave();
            const sync = makeService();
            await settle();
            await sync.settled();

            // The boot's reconcile pushes the new game, based on the reset's
            // revision, and api-time stores it: an empty slot has no progress
            // to refuse for.
            expect(sync.conflict()).toBeNull();
            expect(teamsPushed()).toEqual(['Team Fresh']);
            expect(puts()[0].body?.['basedOnRevision']).toBe(3);
            expect(cloud?.profile.teamName).toBe('Team Fresh');
            expect(cloud?.roster).toHaveLength(2);
        });
    });

    describe('a 47-minute-slow device clock', () => {
        // Another device (an accurate clock) pushed at 20:00. This device
        // played after it, at 20:10 real time, which its slow clock stamped
        // 19:23. Its last sync was earlier still.
        const OTHER_DEVICE_SAVED_AT = '2026-12-03T20:00:00.000Z';
        const PLAYED_ON_SLOW_CLOCK = '2026-12-03T19:23:00.000Z';

        function ownedPlayedSave(): void {
            const save = playedGuestSave();
            state = { ...save, profile: { ...save.profile, teamName: 'Team Mine', updatedAt: PLAYED_ON_SLOW_CLOCK } } as PmdSaveBlob;
            cloud = { ...matureSave(slot), savedAt: OTHER_DEVICE_SAVED_AT };
            localStorage.setItem(slotKey(SAVE_OWNER_KEY), JSON.stringify({ userId: 1 }));
            stampFor(1, '2026-12-03T18:00:00.000Z');
        }

        it('is moved onto the server clock: the question dates the save by it, and keeping it stamps it so', async () => {
            ownedPlayedSave();
            const sync = makeService();
            await signIn(sync);

            // Another device's save is asked about however late this one was
            // played (user 2321, 2026-12-21), and the date shown is right.
            expect(puts()).toHaveLength(0);
            const playedAt = Date.parse(sync.conflict()?.localPlayedAt ?? '');
            expect(playedAt).toBe(Date.parse(PLAYED_ON_SLOW_CLOCK) + SLOW_CLOCK_OFFSET_MS);
            expect(playedAt).toBeGreaterThan(Date.parse(OTHER_DEVICE_SAVED_AT));

            await sync.keepLocalSave();
            expect(teamsPushed()[0]).toBe('Team Mine');
            const savedAt = Date.parse(String(puts()[0].body?.['savedAt']));
            expect(Math.abs(savedAt - (Date.now() + SLOW_CLOCK_OFFSET_MS))).toBeLessThan(5_000);
        });

        it('with no server clock measured, falls back to the device clock and asks rather than push', async () => {
            ownedPlayedSave();
            const sync = makeService({ clockOffsetMs: null });
            await signIn(sync);

            // 19:23 on the raw clock reads older than 20:00: the question,
            // never a silent restore or push.
            expect(puts()).toHaveLength(0);
            expect(sync.conflict()?.local.profile.teamName).toBe('Team Mine');
            expect(sync.conflict()?.localPlayedAt).toBe(PLAYED_ON_SLOW_CLOCK);
        });
    });
});
