import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { SyncService } from './sync.service';
import { readLastSynced } from './last-synced';
import { saveContentHash } from './save-content';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';

/**
 * The register sync half of "never in both games" (brobot migration plan §4,
 * doc 46 §6): a PUT whose answer lists `awayInBrobot` drops those roster
 * entries locally — otherwise the next push would carry them straight back —
 * and says so ONCE for the batch. What the rule removes is
 * `save.away-in-brobot.spec.ts`; this is that the push calls it, and what it
 * does with the answer.
 *
 * The push in each case is the first one of an account session, so it is
 * the reconcile's own (a GET that finds no cloud save, then the PUT): a
 * session never pushes before it has been reconciled
 * (`sync.cookie-session.spec.ts`).
 */

const roster = (id: string, species: string): PmdSaveBlob['roster'][number] => ({
    id,
    species,
    dexNo: 25,
    level: 40,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    origin: 'brobot',
    recruitedAt: '2026-09-01T00:00:00.000Z',
});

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
        roster: [roster('keep', 'Eevee'), roster('gone-1', 'Gible'), roster('gone-2', 'Riolu')],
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

describe('SyncService — Pokémon now in brobot or Minecraft (doc 46 §6)', () => {
    let state: PmdSaveBlob;
    let putAnswer: Record<string, unknown>;
    let methods: string[];
    const dropAwayElsewhere = vi.fn(async (ids: readonly string[]) => {
        const dropped = state.roster.filter(entry => ids.includes(entry.id));
        state = { ...state, roster: state.roster.filter(entry => !ids.includes(entry.id)) };
        return dropped;
    });

    let signedIn = false;
    const sessionStarted = new Subject<void>();

    /** The session is found after the service is built, and reconciled. */
    async function signedInService(): Promise<SyncService> {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(({ method }) => {
                    methods.push(method);
                    return { body: method === 'GET' ? { blob: null } : putAnswer };
                }),
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => state.profile,
                        getRoster: async () => state.roster,
                        getBag: async () => state.bag,
                        getStorage: async () => state.storage ?? [],
                        getMissions: async () => state.missions ?? [],
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => false,
                        dropAwayElsewhere,
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: { listRunStates: async () => [], getProgress: async () => state.progress, recreated: () => false, dexNoRepair: () => null },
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
        // The reconcile asked first, then pushed: there is nothing on the cloud.
        expect(methods).toEqual(['GET', 'PUT']);
        return sync;
    }

    beforeEach(() => {
        state = localBlob();
        dropAwayElsewhere.mockClear();
        putAnswer = { savedAt: '2026-09-24T12:00:00.000Z' };
        methods = [];
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(1);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('drops the entries the server reports, and says so once for the batch', async () => {
        putAnswer = { ...putAnswer, awayInBrobot: ['gone-1', 'gone-2'] };
        await signedInService();

        expect(dropAwayElsewhere).toHaveBeenCalledTimes(1);
        expect(dropAwayElsewhere).toHaveBeenCalledWith(['gone-1', 'gone-2']);
        expect(state.roster.map(r => r.id)).toEqual(['keep']);
        expect(TestBed.inject(TransferNoticeService).notice()).toEqual({
            key: 'transfer.sync.droppedMany',
            params: { count: 2 },
        });
    });

    it('names the Pokémon when there is only one', async () => {
        putAnswer = { ...putAnswer, awayInBrobot: ['gone-1'] };
        await signedInService();
        expect(TestBed.inject(TransferNoticeService).notice()).toEqual({
            key: 'transfer.sync.droppedOne',
            params: { species: 'Gible' },
        });
    });

    it('stamps the save as the server stored it — without the dropped entries', async () => {
        putAnswer = { ...putAnswer, awayInBrobot: ['gone-1', 'gone-2'] };
        const sync = await signedInService();

        const stamp = readLastSynced();
        expect(stamp?.savedAt).toBe('2026-09-24T12:00:00.000Z');
        // The local save now matches the stamp, so the next boot has nothing
        // to push and nothing to ask.
        expect(stamp?.contentHash).toBe(saveContentHash(await sync.buildSaveBlob()));
    });

    it('drops the entries now in Minecraft the same way, with its own line', async () => {
        putAnswer = { ...putAnswer, awayInMinecraft: ['gone-1'] };
        await signedInService();

        expect(dropAwayElsewhere).toHaveBeenCalledWith(['gone-1']);
        expect(state.roster.map(r => r.id)).toEqual(['keep', 'gone-2']);
        expect(TestBed.inject(TransferNoticeService).notice()).toEqual({
            key: 'transfer.sync.minecraftDroppedOne',
            params: { species: 'Gible' },
        });
    });

    it('stamps the save without the entries either game took', async () => {
        putAnswer = { ...putAnswer, awayInBrobot: ['gone-1'], awayInMinecraft: ['gone-2'] };
        const sync = await signedInService();

        expect(dropAwayElsewhere).toHaveBeenCalledTimes(2);
        expect(state.roster.map(r => r.id)).toEqual(['keep']);
        expect(readLastSynced()?.contentHash).toBe(saveContentHash(await sync.buildSaveBlob()));
    });

    it('does nothing, and says nothing, when the answer reports none', async () => {
        await signedInService();
        expect(dropAwayElsewhere).not.toHaveBeenCalled();
        expect(state.roster).toHaveLength(3);
        expect(TestBed.inject(TransferNoticeService).notice()).toBeNull();
    });
});
