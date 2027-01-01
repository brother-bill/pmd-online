import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import {
    PMD_SAVE_FILE_FORMAT,
    PMD_SAVE_FILE_FORMAT_VERSION,
    SAVE_ERRORS,
    SAVE_SCHEMA_VERSION,
    saveBaseFigures,
} from '@singularity/pmd-contracts';
import type { PmdSaveBlob, SaveStamp } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SLOT_POINTER_KEY, unfreezeSaveSlotForTests } from '../save-slots/save-slot-pointer';
import { SyncService } from './sync.service';
import { VERIFIED_BASE_KEY, readVerifiedBase, writeVerifiedBase } from './verified-base';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';

/**
 * The lineage stamp and the signed export, as the sync sees them (parent
 * #5690): a save answer's `verifiedBase` becomes the slot's, local play
 * carries it forward unchanged, an import takes its save's own, one slot's
 * stamp never lands in the other, and Download save gets the server's signed
 * file only when the server's copy is this device's save, falling back to
 * nothing (the caller's unsigned file) on every other answer.
 */

const STAMP = '2026-12-14T10:00:00.000Z';
/** The `savedAt` api-time echoes for every PUT here, so the export's save can name it. */
const STORED_AT = '2026-12-14T10:05:00.000Z';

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

/** A well-formed stamp (never verified by the game, so its signature is any base64). */
function stamp(slot: 1 | 2, extra: Partial<SaveStamp> = {}): SaveStamp {
    return {
        v: 1,
        origin: 'cloud-save',
        accountId: 1,
        slot,
        revision: 1,
        savedAt: STAMP,
        blobHash: 'a'.repeat(64),
        stampedAt: STAMP,
        figures: saveBaseFigures(blob('Team Local')),
        keyId: '2026-12',
        signature: 'c2lnbmF0dXJl',
        ...extra,
    };
}

/** What `POST /pmd/save/export` answers: a signed file of `save`, plus a key this build does not know. */
function signedFile(save: PmdSaveBlob, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        format: PMD_SAVE_FILE_FORMAT,
        formatVersion: PMD_SAVE_FILE_FORMAT_VERSION,
        schemaVersion: save.schemaVersion,
        exportedAt: STORED_AT,
        teamName: save.profile.teamName,
        save: { ...save, futureKey: 'kept as sent' },
        signed: { accountId: 1, slot: 1, savedAt: save.savedAt, revision: 1, blobHash: 'b'.repeat(64), signedAt: STORED_AT },
        keyId: '2026-12',
        signature: 'ZmlsZS1zaWduYXR1cmU=',
        ...extra,
    };
}

interface Call {
    url: string;
    method: string;
    body: Record<string, unknown> | null;
}

describe('SyncService lineage stamp and signed export', () => {
    let calls: Call[];
    let routes: Map<string, (body: Record<string, unknown> | null) => PmdApiReply>;
    let state: PmdSaveBlob;
    let fresh: boolean;
    let userId: number | null;

    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const puts = () => calls.filter(call => call.method === 'PUT');
    const exports = () => calls.filter(call => call.url.startsWith('/api/pmd/save/export'));

    function inSlot(slot: 1 | 2): void {
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [1, 2] }));
    }

    function makeService(): SyncService {
        // The save on this device is the account's own (an unowned one is the guest's).
        if (userId !== null) writeSaveOwner(userId);
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    const url = request.urlWithParams;
                    const body = sentJson(request) as Record<string, unknown> | null;
                    calls.push({ url, method: request.method, body });
                    const route = routes.get(`${request.method} ${url.split('?')[0]}`);
                    return route ? route(body) : { status: 200, body: { blob: null } };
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
                        isFreshInstall: () => Promise.resolve(fresh),
                        importBlob: (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            state = structuredClone(next);
                            return Promise.resolve({ recipesKept: 0, playtimeRaised: false, runsKept: 0 });
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        getProgress: () => Promise.resolve(state.progress),
                        listRunStates: () => Promise.resolve([]),
                        recreated: () => false, dexNoRepair: () => null,
                        recreate: () => Promise.resolve(true),
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => userId !== null,
                        user: () => (userId === null ? null : { id: userId }),
                        sessionReady: Promise.resolve(),
                        sessionStarted$: NEVER,
                        sessionChangedElsewhere$: NEVER,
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
        return TestBed.inject(SyncService);
    }

    beforeEach(() => {
        calls = [];
        routes = new Map();
        state = blob('Team Local');
        fresh = false;
        userId = 1;
        // Every PUT stores the save at STORED_AT, revision 1, for account 1 (slot as sent).
        routes.set('PUT /api/pmd/save', body => ({
            status: 200,
            body: { savedAt: STORED_AT, revision: 1, accountId: 1, ...(body?.['slot'] ? { slot: body['slot'] } : {}) },
        }));
    });

    afterEach(() => {
        unfreezeSaveSlotForTests();
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    describe('carrying the stamp forward', () => {
        it('keeps a PUT answer\'s stamp, sends it with every later save, and local play leaves it unchanged', async () => {
            const stored = stamp(1);
            routes.set('PUT /api/pmd/save', () => ({
                status: 200,
                body: { savedAt: STORED_AT, revision: 1, accountId: 1, verifiedBase: stored },
            }));
            const sync = makeService();
            await settle();
            expect(puts().length).toBeGreaterThan(0);
            expect(readVerifiedBase(1)).toEqual(stored);

            // Played on: the save changes, its base does not.
            state = { ...state, profile: { ...state.profile, money: 500 } };
            expect((await sync.buildSaveBlob()).verifiedBase).toEqual(stored);

            // An answer without a stamp (a server with no key) changes nothing.
            routes.set('PUT /api/pmd/save', () => ({ status: 200, body: { savedAt: STORED_AT, revision: 2, accountId: 1 } }));
            await sync.pushSnapshot();
            expect(puts().at(-1)?.body?.['verifiedBase']).toEqual(stored);
            expect(readVerifiedBase(1)).toEqual(stored);
        });

        it('keeps a GET answer\'s stamp for this account and slot', async () => {
            const served = stamp(1, { revision: 4 });
            routes.set('GET /api/pmd/save', () => ({ status: 200, body: { blob: null, revision: 4, accountId: 1, verifiedBase: served } }));
            makeService();
            await settle();
            expect(readVerifiedBase(1)).toEqual(served);
        });

        it('adopting the server\'s save takes the stamp the server sent with it, not the one stored inside it', async () => {
            fresh = true;
            const served = stamp(1, { revision: 7 });
            const cloud = blob('Team Cloud', { verifiedBase: stamp(1, { revision: 3 }) });
            routes.set('GET /api/pmd/save', () => ({ status: 200, body: { blob: cloud, revision: 7, accountId: 1, verifiedBase: served } }));
            const sync = makeService();
            await settle();
            expect(state.profile.teamName).toBe('Team Cloud');
            expect(readVerifiedBase(1)).toEqual(served);
            expect((await sync.buildSaveBlob()).verifiedBase).toEqual(served);
        });

        it('adopting from a server with no key keeps the stamp stored in the save, but never another slot\'s', async () => {
            fresh = true;
            const own = stamp(1, { revision: 3 });
            routes.set('GET /api/pmd/save', () => ({ status: 200, body: { blob: blob('Team Cloud', { verifiedBase: own }), revision: 3, accountId: 1 } }));
            makeService();
            await settle();
            expect(state.profile.teamName).toBe('Team Cloud');
            expect(readVerifiedBase(1)).toEqual(own);
            TestBed.resetTestingModule();

            localStorage.clear();
            fresh = true;
            routes.set('GET /api/pmd/save', () => ({ status: 200, body: { blob: blob('Team Cloud', { verifiedBase: stamp(2) }), revision: 3, accountId: 1 } }));
            const sync = makeService();
            await settle();
            expect(readVerifiedBase(1)).toBeNull();
            expect(await sync.buildSaveBlob()).not.toHaveProperty('verifiedBase');
        });

        it('never keeps a stamp about another account', async () => {
            routes.set('PUT /api/pmd/save', () => ({
                status: 200,
                body: { savedAt: STORED_AT, revision: 1, accountId: 1, verifiedBase: stamp(1, { accountId: 2 }) },
            }));
            const sync = makeService();
            await settle();
            expect(puts().length).toBeGreaterThan(0);
            expect(readVerifiedBase(1)).toBeNull();
            expect(await sync.buildSaveBlob()).not.toHaveProperty('verifiedBase');
        });
    });

    describe('per slot', () => {
        it('does not apply a slot-2 stamp to slot 1, from an answer, from storage or from a file', async () => {
            routes.set('PUT /api/pmd/save', () => ({
                status: 200,
                body: { savedAt: STORED_AT, revision: 1, accountId: 1, verifiedBase: stamp(2) },
            }));
            // Slot 2's own stamp, as slot 2 left it on this device.
            writeVerifiedBase(stamp(2), 2);
            const sync = makeService();
            await settle();
            expect(puts().length).toBeGreaterThan(0);
            expect(readVerifiedBase(1)).toBeNull();
            expect(await sync.buildSaveBlob()).not.toHaveProperty('verifiedBase');

            // A file downloaded from slot 2, loaded into slot 1.
            await sync.importSaveFile(blob('Team Two', { slot: 2, verifiedBase: stamp(2) }));
            expect(readVerifiedBase(1)).toBeNull();
            expect(await sync.buildSaveBlob()).not.toHaveProperty('verifiedBase');
            // Slot 2's stamp is still slot 2's.
            expect(readVerifiedBase(2)).toEqual(stamp(2));
        });

        it('keeps slot 2\'s stamp under slot 2\'s own key, and slot 1\'s untouched', async () => {
            inSlot(2);
            writeVerifiedBase(stamp(1), 1);
            routes.set('GET /api/pmd/save', () => ({ status: 200, body: { blob: null, revision: 0, slot: 2 } }));
            routes.set('PUT /api/pmd/save', () => ({
                status: 200,
                body: { savedAt: STORED_AT, revision: 1, accountId: 1, slot: 2, verifiedBase: stamp(2) },
            }));
            const sync = makeService();
            await settle();
            expect(puts().length).toBeGreaterThan(0);
            expect(localStorage.getItem(`${VERIFIED_BASE_KEY}@slot2`)).not.toBeNull();
            expect(readVerifiedBase(2)).toEqual(stamp(2));
            expect(readVerifiedBase(1)).toEqual(stamp(1));
            expect((await sync.buildSaveBlob()).verifiedBase).toEqual(stamp(2));
        });
    });

    describe('Load save file', () => {
        it('keeps a signed file\'s stamp, and an old unsigned file leaves the slot unstamped', async () => {
            const sync = makeService();
            await settle();
            const exported = stamp(1, { origin: 'export', revision: 9 });
            await sync.importSaveFile(blob('Team Signed', { verifiedBase: exported }));
            expect(state.profile.teamName).toBe('Team Signed');
            expect(readVerifiedBase(1)).toEqual(exported);
            expect((await sync.buildSaveBlob()).verifiedBase).toEqual(exported);

            await sync.importSaveFile(blob('Team Old File'));
            expect(state.profile.teamName).toBe('Team Old File');
            expect(readVerifiedBase(1)).toBeNull();
            expect(await sync.buildSaveBlob()).not.toHaveProperty('verifiedBase');
        });

        it('keeps the file\'s stamp for a guest too', async () => {
            userId = null;
            const sync = makeService();
            await settle();
            await sync.importSaveFile(blob('Team Signed', { verifiedBase: stamp(1, { origin: 'export' }) }));
            expect(readVerifiedBase(1)).toEqual(stamp(1, { origin: 'export' }));
        });
    });

    describe('exportSignedSave', () => {
        /** A booted service whose save the server holds as STORED_AT. */
        async function synced(): Promise<SyncService> {
            const sync = makeService();
            await settle();
            expect(puts().length).toBeGreaterThan(0);
            return sync;
        }

        it('answers the signed file as sent, once the server holds this save, and keeps its export stamp', async () => {
            const exported = stamp(1, { origin: 'export', savedAt: STORED_AT });
            const save = blob('Team Local', { savedAt: STORED_AT, verifiedBase: exported });
            const file = signedFile(save);
            routes.set('POST /api/pmd/save/export', () => ({ status: 200, body: file }));
            const sync = await synced();

            const got = await sync.exportSignedSave();
            expect(got?.teamName).toBe('Team Local');
            // Not re-serialized: a key this build does not know is still there.
            expect(JSON.parse(got!.text)).toEqual(file);
            expect(exports()[0]?.body).toEqual({ slot: 1, expectedAccountId: 1 });
            expect(readVerifiedBase(1)).toEqual(exported);
        });

        it('pushes what was played since the last sync before it asks', async () => {
            routes.set('POST /api/pmd/save/export', () => ({ status: 200, body: signedFile(blob('Team Local', { savedAt: STORED_AT })) }));
            const sync = await synced();
            const pushedBefore = puts().length;
            state = { ...state, profile: { ...state.profile, money: 900 } };

            expect(await sync.exportSignedSave()).not.toBeNull();
            expect(puts().length).toBe(pushedBefore + 1);
            const order = calls.map(call => call.method);
            expect(order.lastIndexOf('PUT')).toBeLessThan(order.lastIndexOf('POST'));
        });

        it('is null for a guest, and asks nothing', async () => {
            userId = null;
            const sync = makeService();
            await settle();
            expect(await sync.exportSignedSave()).toBeNull();
            expect(exports()).toHaveLength(0);
        });

        const refusals: [string, PmdApiReply][] = [
            ['404, no save stored', { status: 404, body: { code: 'save.notFound', message: 'save.notFound' } }],
            ['409, another account', { status: 409, body: { code: SAVE_ERRORS.accountMismatch, message: SAVE_ERRORS.accountMismatch } }],
            ['503, no signing key', { status: 503, body: { code: 'save.export.unavailable', message: 'save.export.unavailable' } }],
            ['no answer (offline)', 'offline'],
            ['an answer that is not a signed file', { status: 200, body: { format: PMD_SAVE_FILE_FORMAT } }],
        ];
        for (const [name, reply] of refusals) {
            it(`is null on ${name}`, async () => {
                routes.set('POST /api/pmd/save/export', () => reply);
                const sync = await synced();
                expect(await sync.exportSignedSave()).toBeNull();
                expect(exports()).toHaveLength(1);
                expect(readVerifiedBase(1)).toBeNull();
            });
        }

        it('is null when the signed save is not the one this device synced (another device pushed since)', async () => {
            const other = blob('Team Local', { savedAt: '2026-12-14T11:00:00.000Z' });
            routes.set('POST /api/pmd/save/export', () => ({ status: 200, body: signedFile(other) }));
            const sync = await synced();
            expect(await sync.exportSignedSave()).toBeNull();
        });

        it('is null when the signed file names another account or slot', async () => {
            const save = blob('Team Local', { savedAt: STORED_AT });
            const sync = await synced();
            for (const signed of [{ accountId: 2, slot: 1 }, { accountId: 1, slot: 2 }]) {
                const file = signedFile(save);
                file['signed'] = { ...(file['signed'] as object), ...signed };
                routes.set('POST /api/pmd/save/export', () => ({ status: 200, body: file }));
                expect(await sync.exportSignedSave()).toBeNull();
            }
        });

        it('is null, and asks nothing, when the push of unsent play does not land', async () => {
            routes.set('POST /api/pmd/save/export', () => ({ status: 200, body: signedFile(blob('Team Local', { savedAt: STORED_AT })) }));
            const sync = await synced();
            routes.set('PUT /api/pmd/save', () => 'offline');
            state = { ...state, profile: { ...state.profile, money: 900 } };
            expect(await sync.exportSignedSave()).toBeNull();
            expect(exports()).toHaveLength(0);
        });
    });
});
