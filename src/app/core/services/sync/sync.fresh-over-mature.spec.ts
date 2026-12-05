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
import { SyncService } from './sync.service';
import { LAST_SYNCED_KEY } from './last-synced';
import { SAVE_OWNER_KEY } from './save-owner';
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

describe.each([1, 2] as const)('SyncService: a fresh save never replaces a mature cloud save (slot %i)', slot => {
    let calls: Call[];
    let cloud: PmdSaveBlob | null;
    let state: PmdSaveBlob;
    let signedIn: boolean;
    let sessions: Subject<void>;

    const settle = async () => {
        for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
    };
    const puts = () => calls.filter(call => call.method === 'PUT');
    const teamsPushed = () => puts().map(put => (put.body?.['profile'] as { teamName?: string } | undefined)?.teamName);
    const slotKey = (key: string) => (slot === 1 ? key : `${key}@slot${slot}`);

    function json(status: number, body: unknown): PmdApiAnswer {
        return { status, body };
    }

    /** The account's cloud save, for the slot asked. Every answer names it. */
    function serve(method: string, body: Record<string, unknown> | null): PmdApiAnswer {
        const echo = { revision: 0, accountId: 1, ...(slot === 1 ? {} : { slot }) };
        if (method === 'GET') {
            return json(200, { blob: cloud, savedAt: cloud?.savedAt ?? null, schemaVersion: cloud ? SAVE_SCHEMA_VERSION : null, ...echo });
        }
        // A PUT is stored as sent: exactly what happened to the player.
        const { basedOnRevision: _base, expectedAccountId: _account, ...stored } = body ?? {};
        cloud = stored as unknown as PmdSaveBlob;
        return json(200, { savedAt: cloud.savedAt, schemaVersion: SAVE_SCHEMA_VERSION, blob: null, ...echo });
    }

    function makeService(): SyncService {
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
        TestBed.inject(ServerClock).pin({ offsetMs: SLOW_CLOCK_OFFSET_MS, trusted: true });
        return TestBed.inject(SyncService);
    }

    beforeEach(() => {
        calls = [];
        cloud = matureSave(slot);
        signedIn = false;
        sessions = new Subject<void>();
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
        const notices = TestBed.inject(TransferNoticeService);
        const show = vi.spyOn(notices, 'show');
        await settle();
        // Signed out, nothing went anywhere.
        expect(calls).toHaveLength(0);

        // The player signs in hoping the old save comes back.
        signedIn = true;
        sessions.next();
        await settle();
        await sync.pushSnapshot();
        await settle();

        // Nothing pushed the new game: a checkpoint after the restore sends
        // the restored save, which is the cloud's own.
        expect(teamsPushed()).not.toContain('Team Fresh');
        expect(cloud?.profile.teamName).toBe('Team Mature');
        expect(cloud?.roster).toHaveLength(33);
        // It came back, and the device says so.
        expect(state.profile.teamName).toBe('Team Mature');
        expect(state.roster).toHaveLength(33);
        expect(show).toHaveBeenCalled();
        // The save is the account's now, so later checkpoints push it as such.
        expect(JSON.parse(localStorage.getItem(slotKey(SAVE_OWNER_KEY)) ?? '{}')).toEqual({ userId: 1 });
        expect(localStorage.getItem(slotKey(LAST_SYNCED_KEY))).not.toBeNull();
    });
});
