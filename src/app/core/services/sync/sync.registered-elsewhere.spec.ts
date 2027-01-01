import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { SyncService } from './sync.service';
import { writeSaveOwner } from './save-owner';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';

/**
 * Pokémon registered to another account (owner, 2026-12-19): a PUT whose
 * answer carries `registeredToAnotherAccount` left that many roster entries
 * out of the stored save, and used to do it in silence. The player is told
 * once a session for each count, with the way to support, and the roster on
 * this device is never touched.
 */

const ONE = 'transfer.sync.registeredElsewhereOne';
const MANY = 'transfer.sync.registeredElsewhereMany';
const AT = '2026-12-19T10:00:00.000Z';

const member = (id: string, species: string): PmdSaveBlob['roster'][number] => ({
    id,
    species,
    dexNo: 25,
    level: 40,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
});

describe('SyncService: Pokémon registered to another account', () => {
    let roster: PmdSaveBlob['roster'];
    let putAnswer: Record<string, unknown>;
    const dropAwayElsewhere = vi.fn(async (ids: readonly string[]) => {
        const dropped = roster.filter(entry => ids.includes(entry.id));
        roster = roster.filter(entry => !ids.includes(entry.id));
        return dropped;
    });

    /** A session that starts, reconciles over no cloud save, and so pushes once. */
    async function signedIn() {
        let session = false;
        const sessionStarted = new Subject<void>();
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(({ method }) => ({ body: method === 'GET' ? { blob: null } : putAnswer })),
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => ({
                            id: 'profile',
                            teamName: 'Team Local',
                            money: 120,
                            rankPoints: 10,
                            storyFlags: {},
                            updatedAt: AT,
                        }),
                        getRoster: async () => roster,
                        getBag: async () => [],
                        getStorage: async () => [],
                        getMissions: async () => [],
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => false,
                        dropAwayElsewhere,
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => ({ id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: AT }),
                        recreated: () => false, dexNoRepair: () => null,
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => session,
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
        const sync = TestBed.inject(SyncService);
        const notices = TestBed.inject(TransferNoticeService);
        session = true;
        sessionStarted.next();
        expect(await sync.settled()).toBe(true);
        /** Another checkpoint, answered with this count (none when absent). */
        const push = async (count?: unknown) => {
            putAnswer = { savedAt: AT, ...(count === undefined ? {} : { registeredToAnotherAccount: count }) };
            expect(await sync.pushSnapshot()).toBe(true);
        };
        return { sync, notices, push };
    }

    const line = (count: number) => ({ key: count === 1 ? ONE : MANY, params: { count }, action: 'contact-support' });

    beforeEach(() => {
        roster = [member('keep', 'Eevee'), member('theirs-1', 'Gible'), member('theirs-2', 'Riolu')];
        putAnswer = { savedAt: AT };
        dropAwayElsewhere.mockClear();
        writeSaveOwner(1);
    });

    it('says how many, with the way to support, and leaves the roster alone', async () => {
        putAnswer = { savedAt: AT, registeredToAnotherAccount: 2 };
        const { sync, notices } = await signedIn();

        expect(notices.notice()).toEqual(line(2));
        expect(dropAwayElsewhere).not.toHaveBeenCalled();
        expect((await sync.buildSaveBlob()).roster.map(entry => entry.id)).toEqual(['keep', 'theirs-1', 'theirs-2']);
    });

    it('has its own line for one Pokémon', async () => {
        const { notices, push } = await signedIn();
        await push(1);
        expect(notices.notice()).toEqual(line(1));
    });

    it('tells each count once a session, however many pushes repeat it', async () => {
        const { notices, push } = await signedIn();
        await push(40);
        expect(notices.notice()).toEqual(line(40));
        notices.dismiss();

        await push(40);
        expect(notices.notice()).toBeNull();

        await push(41);
        expect(notices.notice()).toEqual(line(41));
    });

    it('keeps the count of its own line true while it is up, and takes it down at none', async () => {
        const { notices, push } = await signedIn();
        await push(2);
        await push(1);
        expect(notices.notice()).toEqual(line(1));
        await push(2);
        expect(notices.notice()).toEqual(line(2));
        await push();
        expect(notices.notice()).toBeNull();
    });

    it("waits for the banner to be free rather than take another line's place", async () => {
        putAnswer = { savedAt: AT, awayInBrobot: ['theirs-1'], registeredToAnotherAccount: 1 };
        const { notices, push } = await signedIn();
        expect(notices.notice()?.key).toBe('transfer.sync.droppedOne');

        await push(1);
        expect(notices.notice()?.key).toBe('transfer.sync.droppedOne');

        notices.dismiss();
        await push(1);
        expect(notices.notice()).toEqual(line(1));
    });

    it('says nothing when the answer reports none, or a count it cannot read', async () => {
        const { notices, push } = await signedIn();
        expect(notices.notice()).toBeNull();
        await push(0);
        expect(notices.notice()).toBeNull();
        await push('many');
        expect(notices.notice()).toBeNull();
    });
});
