import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import { SAVE_SCHEMA_VERSION, saveBlobHash } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SyncService } from './sync.service';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';

/**
 * The save a world ticket names (`POST /pmd/world/ticket`, body
 * `WorldTicketRequestSchema`): api-time mints one only for the save it holds,
 * at that revision with that `saveBlobHash`. So `worldTicketSave` pushes and
 * names what the push stored, and nothing when no push stored this device's
 * save as sent. `localWorldTicketSave` (the e2e's test relay) pushes nothing.
 */

function localBlob(): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Local',
            money: 120,
            rankPoints: 10,
            storyFlags: {},
            updatedAt: '2026-09-19T10:00:00.000Z',
        },
        roster: [],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: '2026-09-19T10:00:00.000Z',
        },
        missions: [],
        savedAt: '2026-09-19T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

describe('SyncService — the save a world ticket names', () => {
    let methods: string[];
    let puts: Record<string, unknown>[];
    let putReply: () => PmdApiReply;
    let signedIn = false;
    const sessionStarted = new Subject<void>();

    /** The session is found after the service is built, and reconciled (a GET that finds nothing, then a PUT). */
    async function signedInService(): Promise<SyncService> {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    methods.push(request.method);
                    if (request.method === 'GET') return { body: { blob: null } };
                    puts.push(request.body as Record<string, unknown>);
                    return putReply();
                }),
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => localBlob().profile,
                        getRoster: async () => [],
                        getBag: async () => [],
                        getStorage: async () => [],
                        getMissions: async () => [],
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => false,
                        dropAwayElsewhere: async () => [],
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: { listRunStates: async () => [], getProgress: async () => localBlob().progress, recreated: () => false, dexNoRepair: () => null },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        user: () => ({ id: 1, email: 'p@x.io' }),
                        sessionReady: Promise.resolve(),
                        sessionStarted$: sessionStarted,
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
        signedIn = false;
        const sync = TestBed.inject(SyncService);
        signedIn = true;
        sessionStarted.next();
        expect(await sync.settled()).toBe(true);
        expect(methods).toEqual(['GET', 'PUT']);
        return sync;
    }

    /** The save a PUT carried, without the handshake's fields beside it. */
    function savePart(body: Record<string, unknown>): Record<string, unknown> {
        const { basedOnRevision: _base, expectedAccountId: _account, ...save } = body;
        return save;
    }

    beforeEach(() => {
        methods = [];
        puts = [];
        putReply = () => ({ body: { savedAt: '2026-09-24T12:00:00.000Z', revision: 3 } });
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(1);
    });

    it('pushes, and names the slot, the revision the push answered and the hash of what it stored', async () => {
        const sync = await signedInService();
        putReply = () => ({ body: { savedAt: '2026-09-24T12:05:00.000Z', revision: 4 } });

        const save = await sync.worldTicketSave();

        expect(methods).toEqual(['GET', 'PUT', 'PUT']);
        expect(save).toEqual({ slot: 1, revision: 4, blobHash: await saveBlobHash(savePart(puts[1])) });
        expect(save?.blobHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('names nothing when the push does not land', async () => {
        const sync = await signedInService();
        putReply = () => ({ status: 503, body: { code: 'unavailable' } });

        await expect(sync.worldTicketSave()).resolves.toBeNull();
    });

    it('names nothing when the server stored the push clamped (adjusted): that is not the save this device holds', async () => {
        const sync = await signedInService();
        putReply = () => ({
            body: {
                savedAt: '2026-09-24T12:05:00.000Z',
                revision: 4,
                blob: localBlob(),
                adjusted: { clamps: [{ path: 'profile.money', before: 1e12, after: 9_999_999 }] },
            },
        });

        await expect(sync.worldTicketSave()).resolves.toBeNull();
    });

    it('names the save as stored when the answer carries it: the server left something out', async () => {
        const sync = await signedInService();
        const stored = { ...localBlob(), profile: { ...localBlob().profile, money: 7 } };
        putReply = () => ({ body: { savedAt: '2026-09-24T12:05:00.000Z', revision: 4, blob: stored } });

        expect(await sync.worldTicketSave()).toEqual({ slot: 1, revision: 4, blobHash: await saveBlobHash(stored) });
    });

    it('the device-only save asks api-time nothing', async () => {
        const sync = await signedInService();

        const save = await sync.localWorldTicketSave();

        expect(methods).toEqual(['GET', 'PUT']);
        expect(save.slot).toBe(1);
        expect(save.revision).toBe(3);
        expect(save.blobHash).toMatch(/^[0-9a-f]{64}$/);
    });
});
