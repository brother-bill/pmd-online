import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import type Phaser from 'phaser';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SceneService } from '../scene/scene.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { Scenes } from '../../../shared/enums/scenes';
import { SAVE_CORRECTED_RELOAD_NOTICE, SyncService } from './sync.service';
import { SAVE_CORRECTION_KEY, readSaveCorrection } from './save-correction';
import { SAVE_REVISION_NOTICE_KEY } from './save-revision';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';

/**
 * A PUT stored clamped (`SaveResponse.adjusted`, api-time's
 * `clampImpossibleSave`): the answer's `blob` is the save as stored, and the
 * client MUST adopt it, or its next push carries the impossible values
 * again. The clamps are parked for the player-notices feature, which tells
 * the player once (`save-correction.ts`).
 *
 * The push in each case is the reconcile's own, as in
 * `sync.away-in-brobot.spec.ts`: a GET that finds no cloud save, then the PUT.
 */

const roster = (id: string, species: string, level: number): PmdSaveBlob['roster'][number] => ({
    id,
    species,
    dexNo: 25,
    level,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: 0,
    isBossRecruit: false,
    origin: 'quiz',
    recruitedAt: '2026-09-01T00:00:00.000Z',
});

function localBlob(money: number, level: number): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Local',
            money,
            rankPoints: 10,
            storyFlags: {},
            updatedAt: '2026-12-10T10:00:00.000Z',
        },
        roster: [roster('lead', 'Pikachu', level)],
        bag: [],
        storage: [],
        progress: {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: '2026-12-10T10:00:00.000Z',
        },
        missions: [],
        savedAt: '2026-12-10T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

describe('SyncService — a push stored clamped (adjusted)', () => {
    let state: PmdSaveBlob;
    let putAnswer: Record<string, unknown>;
    let methods: string[];
    const reload = vi.fn();
    const importBlob = vi.fn(async (blob: PmdSaveBlob) => {
        state = blob;
        return { recipesKept: 0, playtimeRaised: false, runsKept: 0 };
    });

    let signedIn = false;
    const sessionStarted = new Subject<void>();

    async function signedInService(options: { scene?: string } = {}): Promise<SyncService> {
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
                        dropAwayElsewhere: async () => [],
                        importBlob,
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
                { provide: PAGE_RELOAD, useValue: reload },
            ],
        });
        if (options.scene) {
            TestBed.inject(SceneService).setCurrentScene({ scene: { key: options.scene } } as unknown as Phaser.Scene);
        }
        signedIn = false;
        const sync = TestBed.inject(SyncService);
        signedIn = true;
        sessionStarted.next();
        expect(await sync.settled()).toBe(true);
        expect(methods).toEqual(['GET', 'PUT']);
        return sync;
    }

    const clamped = (): Record<string, unknown> => ({
        savedAt: '2026-12-10T10:00:00.000Z',
        schemaVersion: SAVE_SCHEMA_VERSION,
        blob: localBlob(0, 30),
        adjusted: {
            clamps: [
                { path: 'profile.money', before: -5, after: 0 },
                { path: 'roster.0.level', before: 140, after: 100 },
            ],
        },
    });

    beforeEach(() => {
        // The local save is valid to this build's schema (`buildSaveBlob`
        // refuses anything else); the answer below is the server's word.
        state = localBlob(50, 40);
        importBlob.mockClear();
        reload.mockClear();
        putAnswer = { savedAt: '2026-12-10T10:00:00.000Z' };
        methods = [];
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(1);
    });

    it('adopts the stored blob in place of the local save', async () => {
        putAnswer = clamped();
        await signedInService();

        expect(importBlob).toHaveBeenCalledTimes(1);
        expect(state.profile.money).toBe(0);
        expect(state.roster[0].level).toBe(30);
    });

    it('parks the clamps, named from the save as pushed, for the notice', async () => {
        putAnswer = clamped();
        const sync = await signedInService();

        const expected = {
            userId: 1,
            clamps: [
                { path: 'profile.money', before: -5, after: 0, subject: null },
                { path: 'roster.0.level', before: 140, after: 100, subject: 'Pikachu' },
            ],
        };
        expect(sync.saveCorrection()).toEqual(expected);
        expect(readSaveCorrection()).toEqual(expected);
    });

    it('forgets the clamps once the player has been told', async () => {
        putAnswer = clamped();
        const sync = await signedInService();

        sync.dismissSaveCorrection();
        expect(sync.saveCorrection()).toBeNull();
        expect(localStorage.getItem(SAVE_CORRECTION_KEY)).toBeNull();
    });

    it('reads parked clamps back at construction (told after a reload)', async () => {
        localStorage.setItem(
            SAVE_CORRECTION_KEY,
            JSON.stringify({ userId: 1, clamps: [{ path: 'profile.money', before: -5, after: 0, subject: null }] }),
        );
        const sync = await signedInService();
        expect(sync.saveCorrection()?.clamps).toHaveLength(1);
    });

    it('past the title, reloads into the adopted save with its own line', async () => {
        putAnswer = clamped();
        await signedInService({ scene: Scenes.HubWorld });

        expect(importBlob).toHaveBeenCalledTimes(1);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SAVE_CORRECTED_RELOAD_NOTICE);
    });

    it('at the title, adopts without a reload and says nothing on the banner', async () => {
        putAnswer = clamped();
        await signedInService();

        expect(reload).not.toHaveBeenCalled();
        expect(TestBed.inject(TransferNoticeService).notice()).toBeNull();
    });

    it('adopts nothing from an adjusted answer with no blob', async () => {
        putAnswer = { ...clamped(), blob: null };
        const sync = await signedInService();

        expect(importBlob).not.toHaveBeenCalled();
        expect(sync.saveCorrection()).toBeNull();
    });

    it('adopts nothing when the push was stored as sent', async () => {
        const sync = await signedInService();

        expect(importBlob).not.toHaveBeenCalled();
        expect(sync.saveCorrection()).toBeNull();
    });
});
