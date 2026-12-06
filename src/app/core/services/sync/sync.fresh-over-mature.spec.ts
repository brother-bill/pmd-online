import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { ServerClock } from '../clock/server-clock.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SLOT_POINTER_KEY, unfreezeSaveSlotForTests } from '../save-slots/save-slot-pointer';
import { FRESH_SET_ASIDE_NOTICE, SyncService } from './sync.service';
import { LAST_SYNCED_KEY } from './last-synced';
import { PARKED_SAVE_KEY_PREFIX, SAVE_OWNER_KEY, SET_ASIDE_SAVE_KEY } from './save-owner';
import { hasRealProgress } from './save-progress';
import { SAVE_REVISION_KEY } from './save-revision';
import { answerPmdApiAsSent, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';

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
    it('are a new game and a game with progress, by the one shared rule', () => {
        expect(hasRealProgress(freshGuestSave())).toBe(false);
        expect(hasRealProgress(playedGuestSave())).toBe(true);
        expect(hasRealProgress(matureSave(1))).toBe(true);
    });
});

describe.each([1, 2] as const)('SyncService: a fresh save never replaces a mature cloud save (slot %i)', slot => {
    let calls: Call[];
    let cloud: PmdSaveBlob | null;
    let state: PmdSaveBlob;
    let signedIn: boolean;
    let sessions: Subject<void>;
    /** Answers a PUT instead of storing it, when a test sets it (a server refusal). */
    let refusePut: (() => PmdApiAnswer) | null;

    const settle = async () => {
        for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
    };
    const puts = () => calls.filter(call => call.method === 'PUT');
    const teamsPushed = () => puts().map(put => (put.body?.['profile'] as { teamName?: string } | undefined)?.teamName);
    const slotKey = (key: string) => (slot === 1 ? key : `${key}@slot${slot}`);
    const setAside = () => JSON.parse(localStorage.getItem(slotKey(SET_ASIDE_SAVE_KEY)) ?? 'null') as
        | { reason: string; blob: PmdSaveBlob }
        | null;

    function json(status: number, body: unknown): PmdApiAnswer {
        return { status, body };
    }

    /** The account's cloud save, for the slot asked. Every answer names it. */
    function serve(method: string, body: Record<string, unknown> | null): PmdApiAnswer {
        const echo = { revision: 0, accountId: 1, ...(slot === 1 ? {} : { slot }) };
        if (method === 'GET') {
            return json(200, { blob: cloud, savedAt: cloud?.savedAt ?? null, schemaVersion: cloud ? SAVE_SCHEMA_VERSION : null, ...echo });
        }
        if (refusePut) return refusePut();
        // A PUT is stored as sent: exactly what happened to the player.
        const { basedOnRevision: _base, expectedAccountId: _account, ...stored } = body ?? {};
        cloud = stored as unknown as PmdSaveBlob;
        return json(200, { savedAt: cloud.savedAt, schemaVersion: SAVE_SCHEMA_VERSION, blob: null, ...echo });
    }

    function makeService(options: { clockOffsetMs?: number | null } = {}): SyncService {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    const body = sentJson(request) as Record<string, unknown> | null;
                    calls.push({ url: request.urlWithParams, method: request.method, body });
                    return serve(request.method, body);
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
                        isFreshInstall: () => Promise.resolve(!state.profile.quizCompletedAt && state.roster.length === 0),
                        mergeTownPlaytime: () => Promise.resolve(),
                        importBlob: (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            state = structuredClone(next);
                            return Promise.resolve({ recipesKept: 0, playtimeRaised: false });
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        getProgress: () => Promise.resolve(state.progress),
                        recreated: () => false,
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
        // It came back, the device says so, and the new game is one download away.
        expect(show).toHaveBeenCalledWith(FRESH_SET_ASIDE_NOTICE);
        expect(setAside()).toMatchObject({ reason: 'fresh-over-mature', blob: { profile: { teamName: 'Team Fresh' } } });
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

    it('asks, and never pushes, when the guest save has real progress of its own', async () => {
        state = playedGuestSave();
        const sync = makeService();
        await signIn(sync);

        expect(puts()).toHaveLength(0);
        expect(cloud?.profile.teamName).toBe('Team Mature');
        expect(sync.conflict()?.server.profile.teamName).toBe('Team Mature');
        expect(sync.conflict()?.local.profile.teamName).toBe('Team Guest');
        // The dialog may promise the copy: it was put aside as it was asked.
        expect(sync.conflict()?.deviceKept).toBe(true);
        expect(setAside()?.blob.profile.teamName).toBe('Team Guest');

        // "Use the cloud save": the guest game stays on the device, put aside.
        await sync.keepServerSave();
        expect(state.profile.teamName).toBe('Team Mature');
        expect(setAside()).toMatchObject({ reason: 'chose-cloud', blob: { profile: { teamName: 'Team Guest' } } });
        expect(puts()).toHaveLength(0);
    });

    it('still adopts a guest save into an account whose cloud save has no progress', async () => {
        cloud = { ...freshGuestSave(), profile: { ...freshGuestSave().profile, teamName: 'Team Abandoned', updatedAt: CLOUD_SAVED_AT }, savedAt: CLOUD_SAVED_AT, ...(slot === 1 ? {} : { slot }) } as PmdSaveBlob;
        state = playedGuestSave();
        const sync = makeService();
        await signIn(sync);

        expect(sync.conflict()).toBeNull();
        expect(cloud?.profile.teamName).toBe('Team Guest');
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

    it('puts the "Which save" question when the server refuses a fresh-over-mature PUT, instead of failing silently', async () => {
        // The cloud had nothing at the GET; by the PUT another device had
        // stored a mature save, and api-time refuses the new game over it,
        // with the stored save in the body as for `save.sync.stale`.
        cloud = null;
        const stored = matureSave(slot);
        refusePut = () =>
            json(409, {
                code: 'save.sync.wouldReplaceProgress',
                message: 'Refusing a new game over a save with progress',
                savedAt: stored.savedAt,
                schemaVersion: SAVE_SCHEMA_VERSION,
                blob: stored,
                ...(slot === 1 ? {} : { slot }),
            });
        const sync = makeService();
        await signIn(sync);

        expect(sync.conflict()?.server.profile.teamName).toBe('Team Mature');
        expect(sync.conflict()?.local.profile.teamName).toBe('Team Fresh');
        expect(sync.conflict()?.deviceKept).toBe(true);
        // And no checkpoint pushes while it is asked.
        const before = puts().length;
        expect(await sync.pushSnapshot()).toBe(false);
        expect(puts()).toHaveLength(before);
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

        it('is moved onto the server clock: the save played later is pushed, and stamped on the server clock', async () => {
            ownedPlayedSave();
            const sync = makeService();
            await signIn(sync);

            expect(sync.conflict()).toBeNull();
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
