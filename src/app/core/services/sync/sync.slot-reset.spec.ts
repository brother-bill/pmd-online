import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { SAVE_ERRORS, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SLOT_POINTER_KEY, unfreezeSaveSlotForTests } from '../save-slots/save-slot-pointer';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { SLOT_RESET_ELSEWHERE_NOTICE, SyncService } from './sync.service';
import { writeLastSynced } from './last-synced';
import {
    SAVE_REVISION_KEY,
    SAVE_REVISION_NOTICE_KEY,
    readAdoptedRecord,
    readAdoptedRevision,
    writeAdoptedRevision,
} from './save-revision';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

/**
 * Settings → Reset this save for a signed-in player (owner 2026-12-02, ticket
 * 5290), the sync's half: api-time's `POST /pmd/save/reset` for the slot in
 * use, the local copy cleared only on its answer, and the slot's new
 * revision adopted so that no other tab or device can push the old save
 * back. The Settings half (what is cleared, the reload) is
 * `save-slots.service.spec.ts`.
 *
 * The other tab is played by this page's own service and a `storage` event
 * (which a browser fires only in OTHER tabs), and the other device by a
 * second boot over a cloud that was reset under it.
 */

const STAMP = '2026-12-02T10:00:00.000Z';
const ACCOUNT = 1;

function blob(team: string, extra: Partial<PmdSaveBlob> = {}): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName: team, money: 0, rankPoints: 0, storyFlags: {}, updatedAt: STAMP },
        roster: [],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: STAMP },
        missions: [],
        savedAt: STAMP,
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...extra,
    } as PmdSaveBlob;
}

/** api-time's answer for a slot that holds nothing: what the reset route answers with. */
function emptySlot(slot: 1 | 2, revision: number): Record<string, unknown> {
    return { savedAt: null, schemaVersion: null, blob: null, revision, slotRevision: revision, slot };
}

interface Call {
    url: string;
    method: string;
    body: Record<string, unknown> | null;
}

describe('SyncService: a signed-in player resets a save slot (ticket 5290)', () => {
    let calls: Call[];
    let routes: Map<string, () => PmdApiReply | Promise<PmdApiReply>>;
    let state: PmdSaveBlob;
    let recreate: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;

    const json = (status: number, body: unknown): PmdApiReply => ({ status, body });
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const puts = () => calls.filter(call => call.method === 'PUT');
    const resets = () => calls.filter(call => call.method === 'POST' && call.url.endsWith('/pmd/save/reset'));

    function inSlot(slot: 1 | 2): void {
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [1, 2] }));
    }

    /** A server whose slot holds `team` at `revision`, taking pushes. */
    function serveSlot(slot: 1 | 2, team: string, revision: number): void {
        routes.set('GET /api/pmd/save', () =>
            json(200, { savedAt: STAMP, schemaVersion: SAVE_SCHEMA_VERSION, blob: blob(team), revision, slotRevision: revision, slot }),
        );
        routes.set('PUT /api/pmd/save', () =>
            json(200, { savedAt: calls.at(-1)?.body?.['savedAt'], revision, slotRevision: revision, slot }),
        );
    }

    function makeService(): SyncService {
        // The save on this device is the account's own (an unowned one is the guest's).
        writeSaveOwner(ACCOUNT);
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    const url = request.urlWithParams;
                    calls.push({ url, method: request.method, body: sentJson(request) as Record<string, unknown> | null });
                    const route = routes.get(`${request.method} ${url.split('?')[0]}`);
                    return route ? route() : json(200, { blob: null });
                }),
                { provide: PAGE_RELOAD, useValue: reload },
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
                        isFreshInstall: () => Promise.resolve(false),
                        importBlob: (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            state = structuredClone(next);
                            return Promise.resolve(NOTHING_KEPT);
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: { listRunStates: async () => [], getProgress: () => Promise.resolve(state.progress), recreated: () => false, dexNoRepair: () => null, recreate },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => true,
                        user: () => ({ id: ACCOUNT }),
                        sessionReady: Promise.resolve(),
                        sessionStarted$: NEVER,
                        sessionChangedElsewhere$: NEVER,
                        signedOut$: NEVER,
                        accountChangedElsewhere$: NEVER,
                        signedOutOnPurpose: () => false,
                        whenSettled: async () => undefined,
                        renewSession: async () => false,
                    },
                },
            ],
        });
        return TestBed.inject(SyncService);
    }

    /** A page that has booted and agreed with the server at `revision`. */
    async function bootedAt(slot: 1 | 2, revision: number): Promise<SyncService> {
        inSlot(slot);
        writeAdoptedRevision(revision, ACCOUNT, { slot });
        serveSlot(slot, 'Team Local', revision);
        const sync = makeService();
        await settle();
        await sync.settled();
        return sync;
    }

    beforeEach(() => {
        calls = [];
        routes = new Map();
        state = blob('Team Local');
        recreate = vi.fn(() => Promise.resolve(true));
        reload = vi.fn();
    });

    afterEach(() => {
        unfreezeSaveSlotForTests();
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    describe('the request and its answer', () => {
        it('resets the slot in use on the server, clears the local copy, and only then adopts the new revision', async () => {
            const sync = await bootedAt(1, 4);
            routes.set('POST /api/pmd/save/reset', () => json(200, emptySlot(1, 5)));
            const seenDuringClear: (number | null)[] = [];

            const outcome = await sync.resetSlot(() => {
                seenDuringClear.push(readAdoptedRevision(ACCOUNT, 1));
                return Promise.resolve(true);
            });

            expect(outcome).toBe('reset');
            expect(resets()).toHaveLength(1);
            expect(resets()[0].body).toEqual({ slot: 1, expectedAccountId: ACCOUNT, basedOnRevision: 4 });
            // Recorded after the clear: a reload in between finds the old
            // revision and empties the slot again, never pushes the old save.
            expect(seenDuringClear).toEqual([4]);
            expect(readAdoptedRecord(1)).toEqual({ revision: 5, userId: ACCOUNT, reset: true });
            // Nothing leaves this page any more: it is about to reload.
            const before = puts().length;
            expect(await sync.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(before);
        });

        it('resets slot 2 by its own number and revision, leaving slot 1\'s record alone', async () => {
            writeAdoptedRevision(9, ACCOUNT, { slot: 1 });
            const sync = await bootedAt(2, 4);
            routes.set('POST /api/pmd/save/reset', () => json(200, emptySlot(2, 10)));

            expect(await sync.resetSlot(() => Promise.resolve(true))).toBe('reset');

            expect(resets()[0].body).toEqual({ slot: 2, expectedAccountId: ACCOUNT, basedOnRevision: 4 });
            expect(readAdoptedRecord(2)?.revision).toBe(10);
            expect(readAdoptedRecord(1)?.revision).toBe(9);
            expect(localStorage.getItem(`${SAVE_REVISION_KEY}@slot2`)).toContain('"reset":true');
        });

        it('records nothing when the local clear failed, so the next boot empties the slot instead', async () => {
            const sync = await bootedAt(1, 4);
            routes.set('POST /api/pmd/save/reset', () => json(200, emptySlot(1, 5)));
            expect(await sync.resetSlot(() => Promise.resolve(false))).toBe('reset');
            expect(readAdoptedRecord(1)?.revision).toBe(4);
        });

        for (const status of [404, 405]) {
            it(`answers unavailable on a ${status} (a backend without the route), and changes nothing`, async () => {
                const sync = await bootedAt(1, 4);
                routes.set('POST /api/pmd/save/reset', () => json(status, { statusCode: status, message: 'Cannot POST /pmd/save/reset' }));
                const clear = vi.fn(() => Promise.resolve(true));

                expect(await sync.resetSlot(clear)).toBe('unavailable');

                expect(clear).not.toHaveBeenCalled();
                expect(readAdoptedRecord(1)).toEqual({ revision: 4, userId: ACCOUNT, reset: false });
                // Pushes go on as before.
                expect(await sync.pushSnapshot()).toBe(true);
            });
        }

        for (const [name, reply] of [
            ['offline', 'offline'],
            ['a 5xx', { status: 503, body: { statusCode: 503 } }],
            ['a refused session (401)', { status: 401, body: { statusCode: 401 } }],
        ] as const) {
            it(`fails with nothing erased when the answer is ${name}`, async () => {
                const sync = await bootedAt(1, 4);
                routes.set('POST /api/pmd/save/reset', () => reply);
                const clear = vi.fn(() => Promise.resolve(true));

                expect(await sync.resetSlot(clear)).toBe('failed');

                expect(clear).not.toHaveBeenCalled();
                expect(recreate).not.toHaveBeenCalled();
                expect(reload).not.toHaveBeenCalled();
                expect(readAdoptedRecord(1)?.revision).toBe(4);
            });
        }

        it('fails, and asks whose the cookies are, when they are another account\'s', async () => {
            const sync = await bootedAt(1, 4);
            routes.set('POST /api/pmd/save/reset', () =>
                json(409, { statusCode: 409, code: SAVE_ERRORS.accountMismatch, message: SAVE_ERRORS.accountMismatch }),
            );
            const clear = vi.fn(() => Promise.resolve(true));
            expect(await sync.resetSlot(clear)).toBe('failed');
            expect(clear).not.toHaveBeenCalled();
        });

        it('adopts the slot as it is now when the reset is refused as superseded, erasing nothing', async () => {
            const sync = await bootedAt(1, 4);
            routes.set('POST /api/pmd/save/reset', () =>
                json(409, { statusCode: 409, code: SAVE_ERRORS.superseded, message: SAVE_ERRORS.superseded }),
            );
            // Another device's admin restore moved the slot to revision 6.
            routes.set('GET /api/pmd/save', () =>
                json(200, { savedAt: STAMP, schemaVersion: SAVE_SCHEMA_VERSION, blob: blob('Team Restored'), revision: 6, slotRevision: 6, slot: 1 }),
            );
            const clear = vi.fn(() => Promise.resolve(true));

            expect(await sync.resetSlot(clear)).toBe('superseded');

            expect(clear).not.toHaveBeenCalled();
            expect(recreate).not.toHaveBeenCalled();
            expect(state.profile.teamName).toBe('Team Restored');
            expect(readAdoptedRecord(1)?.revision).toBe(6);
        });

        it('refuses a push that was sent before the reset and answered after it, without acting on it', async () => {
            const sync = await bootedAt(1, 4);
            let answerPut!: (reply: PmdApiReply) => void;
            routes.set('PUT /api/pmd/save', () => new Promise<PmdApiReply>(resolve => (answerPut = resolve)));
            routes.set('POST /api/pmd/save/reset', () => json(200, emptySlot(1, 5)));
            const push = sync.pushSnapshot();
            await settle();
            expect(await sync.resetSlot(() => Promise.resolve(true))).toBe('reset');
            answerPut(json(409, { statusCode: 409, code: SAVE_ERRORS.superseded, message: SAVE_ERRORS.superseded }));
            expect(await push).toBe(false);
            // No adoption ran behind the reset (it would have read the slot and wiped it again).
            expect(calls.filter(call => call.method === 'GET')).toHaveLength(1);
            expect(recreate).not.toHaveBeenCalled();
        });
    });

    describe('every other copy of the old save', () => {
        it('another tab of this device: told at once, stops pushing and reloads into the empty save', async () => {
            const tab = await bootedAt(1, 4);
            const puts0 = puts().length;
            // The resetting tab records the reset after clearing the shared database.
            const record = JSON.stringify({ revision: 5, userId: ACCOUNT, reset: true });
            localStorage.setItem(SAVE_REVISION_KEY, record);
            window.dispatchEvent(new StorageEvent('storage', { key: SAVE_REVISION_KEY, newValue: record }));

            expect(reload).toHaveBeenCalledTimes(1);
            expect(TestBed.inject(TransferNoticeService).notice()?.key).toBe(SLOT_RESET_ELSEWHERE_NOTICE);
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SLOT_RESET_ELSEWHERE_NOTICE);
            expect(await tab.pushSnapshot()).toBe(false);
            expect(puts()).toHaveLength(puts0);
            // The database was already thrown away by the tab that reset it.
            expect(recreate).not.toHaveBeenCalled();
        });

        it('another tab of this device: ignores a reset of the other slot', async () => {
            await bootedAt(1, 4);
            const record = JSON.stringify({ revision: 5, userId: ACCOUNT, reset: true });
            window.dispatchEvent(new StorageEvent('storage', { key: `${SAVE_REVISION_KEY}@slot2`, newValue: record }));
            expect(reload).not.toHaveBeenCalled();
        });

        it('another tab of this device that missed the event: its stale push carries its own base, is refused, and it starts over without deleting the database again', async () => {
            const tab = await bootedAt(1, 4);
            // The reset landed: the shared record says 5, the server refuses base 4.
            localStorage.setItem(SAVE_REVISION_KEY, JSON.stringify({ revision: 5, userId: ACCOUNT, reset: true }));
            routes.set('PUT /api/pmd/save', () =>
                json(409, { statusCode: 409, code: SAVE_ERRORS.superseded, message: SAVE_ERRORS.superseded }),
            );
            routes.set('GET /api/pmd/save', () => json(200, emptySlot(1, 5)));

            expect(await tab.pushSnapshot()).toBe(false);

            expect(puts().at(-1)?.body?.['basedOnRevision']).toBe(4);
            expect(recreate).not.toHaveBeenCalled();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SLOT_RESET_ELSEWHERE_NOTICE);
        });

        it('another device: its boot finds the slot reset, throws its copy away and says so', async () => {
            inSlot(1);
            writeAdoptedRevision(4, ACCOUNT, { slot: 1 });
            routes.set('GET /api/pmd/save', () => json(200, emptySlot(1, 5)));
            makeService();
            await settle();

            expect(puts()).toHaveLength(0);
            expect(recreate).toHaveBeenCalledTimes(1);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(readAdoptedRecord(1)).toEqual({ revision: 5, userId: ACCOUNT, reset: true });
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SLOT_RESET_ELSEWHERE_NOTICE);
        });

        it('another device on slot 2: a reset of slot 2 empties it there too, once it has synced slot 2', async () => {
            inSlot(2);
            writeAdoptedRevision(4, ACCOUNT, { slot: 2 });
            writeLastSynced({ savedAt: STAMP, contentHash: null, userId: ACCOUNT });
            routes.set('GET /api/pmd/save', () => json(200, emptySlot(2, 5)));
            makeService();
            await settle();

            expect(puts()).toHaveLength(0);
            expect(recreate).toHaveBeenCalledTimes(1);
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('a device playing the OTHER slot keeps playing it: the account revision moved, its slot did not', async () => {
            inSlot(1);
            writeAdoptedRevision(4, ACCOUNT, { slot: 1 });
            writeLastSynced({ savedAt: STAMP, contentHash: null, userId: ACCOUNT });
            // Slot 2 was reset at revision 6; slot 1 was last replaced at 4.
            routes.set('GET /api/pmd/save', () =>
                json(200, { savedAt: STAMP, schemaVersion: SAVE_SCHEMA_VERSION, blob: blob('Team Local'), revision: 6, slotRevision: 4, slot: 1 }),
            );
            routes.set('PUT /api/pmd/save', () => json(200, { savedAt: STAMP, revision: 6, slotRevision: 4, slot: 1 }));
            const sync = makeService();
            await settle();

            expect(recreate).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
            expect(TestBed.inject(TransferNoticeService).notice()).toBeNull();
            expect(await sync.pushSnapshot()).toBe(true);
            expect(puts().at(-1)?.body?.['basedOnRevision']).toBe(4);
        });
    });
});
