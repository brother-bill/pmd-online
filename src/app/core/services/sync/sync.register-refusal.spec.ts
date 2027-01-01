import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { REGISTER_SYNC_ERRORS, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SyncService } from './sync.service';
import { loadedFileUnsent } from './loaded-file';
import { readLastSynced, writeLastSynced } from './last-synced';
import { writeSaveOwner } from './save-owner';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';

/**
 * api-time refuses a whole save (400 `register.sync.species-mismatch`) when a
 * registered Pokémon in it is not what the Guild Register says. That used to
 * be one more failed push: a checkpoint said nothing, and "Keep this device's
 * save" closed its question with nothing stored. Now the player is told once,
 * until a push lands.
 *
 * And a save the player loaded from a file goes up as the fork it is, on the
 * first push the server stores after it, across the reload in between.
 */

const LINE = 'transfer.sync.registerMismatch';
const AT = '2026-12-28T10:00:00.000Z';

const member = (id: string, species: string): PmdSaveBlob['roster'][number] => ({
    id,
    species,
    dexNo: 744,
    level: 40,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
});

function blob(team: string, extra: Partial<PmdSaveBlob> = {}): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName: team, money: 120, rankPoints: 10, storyFlags: {}, updatedAt: AT },
        roster: [member('sealed-1', 'Rockruff'), member('sealed-2', 'Eevee')],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: AT },
        missions: [],
        savedAt: AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...extra,
    } as PmdSaveBlob;
}

/** As NestJS sends it (`pmd.service.ts`, `reconcileRegister`). */
const refusal = (pokemonId?: string): PmdApiReply => ({
    status: 400,
    body: { code: REGISTER_SYNC_ERRORS.speciesMismatch, message: 'disagrees', field: 'species', ...(pokemonId ? { pokemonId } : {}) },
});

describe('SyncService: a save refused over a registered Pokémon, and a loaded file', () => {
    let state: PmdSaveBlob;
    let cloud: PmdSaveBlob | null;
    let putReply: PmdApiReply | null;
    let putUrls: string[];
    let userId: number;

    /** One page: a new service over what the device and the server hold. */
    async function boot() {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    if (request.method === 'GET') return { status: 200, body: { blob: cloud, accountId: userId } };
                    if (request.method !== 'PUT') return { status: 200, body: {} };
                    putUrls.push(request.urlWithParams);
                    if (putReply) return putReply;
                    cloud = JSON.parse(JSON.stringify(request.body)) as PmdSaveBlob;
                    return { status: 200, body: { savedAt: cloud.savedAt, accountId: userId } };
                }),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => state.profile,
                        getRoster: async () => state.roster,
                        getBag: async () => state.bag,
                        getStorage: async () => state.storage,
                        getMissions: async () => state.missions,
                        getSyncExtra: async () => undefined,
                        ...NOTHING_ON_THE_MOVE,
                        isFreshInstall: async () => false,
                        importBlob: async (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            state = structuredClone(next);
                            return { recipesKept: 0, playtimeRaised: false, runsKept: 0 };
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        getProgress: async () => state.progress,
                        listRunStates: async () => [],
                        recreated: () => false,
                        dexNoRepair: () => null,
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => true,
                        user: () => ({ id: userId }),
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
        const sync = TestBed.inject(SyncService);
        const notices = TestBed.inject(TransferNoticeService);
        const show = vi.spyOn(notices, 'show');
        await sync.settled();
        /** How often the line was said on this page. */
        const said = () => show.mock.calls.filter(([key]) => key === LINE).length;
        return { sync, notices, said };
    }

    /** Something to send. */
    const play = () => (state = { ...state, profile: { ...state.profile, money: state.profile.money + 1 } });

    beforeEach(() => {
        localStorage.clear();
        state = blob('Team Local');
        cloud = null;
        putReply = null;
        putUrls = [];
        userId = 1;
        writeSaveOwner(1);
    });

    afterEach(() => TestBed.resetTestingModule());

    describe('the refusal', () => {
        it('is said once for an ordinary push, however many repeat it, and a push that lands clears it', async () => {
            const { sync, notices, said } = await boot();
            putReply = refusal('sealed-1');
            play();
            expect(await sync.pushSnapshot()).toBe(false);
            expect(putUrls.at(-1)).not.toContain('fork');
            expect(notices.notice()).toEqual({ key: LINE, params: { species: 'Rockruff' } });

            await sync.pushSnapshot();
            notices.dismiss();
            await sync.pushSnapshot();
            expect(said()).toBe(1);
            expect(notices.notice()).toBeNull();

            putReply = null;
            expect(await sync.pushSnapshot()).toBe(true);
            // Backed up since: the next refusal is news again, and the push after it takes it down.
            putReply = refusal('sealed-1');
            await sync.pushSnapshot();
            expect(said()).toBe(2);
            expect(notices.notice()?.key).toBe(LINE);
            putReply = null;
            expect(await sync.pushSnapshot()).toBe(true);
            expect(notices.notice()).toBeNull();
        });

        it('is said once for "Keep this device\'s save", and a push that lands clears it', async () => {
            cloud = blob('Team Cloud', { savedAt: '2026-12-28T11:00:00.000Z' });
            const { sync, notices, said } = await boot();
            expect(sync.conflict()).not.toBeNull();

            putReply = refusal('sealed-2');
            expect(await sync.keepLocalSave()).toBe(false);
            expect(putUrls).toHaveLength(1);
            expect(putUrls[0]).toContain('fork=true');
            expect(notices.notice()).toEqual({ key: LINE, params: { species: 'Eevee' } });

            await sync.pushSnapshot();
            expect(said()).toBe(1);

            putReply = null;
            expect(await sync.pushSnapshot()).toBe(true);
            expect(notices.notice()).toBeNull();
        });

        it('names the Pokémon refused now while the line is up', async () => {
            const { sync, notices } = await boot();
            putReply = refusal('sealed-1');
            await sync.pushSnapshot();
            putReply = refusal('sealed-2');
            await sync.pushSnapshot();
            expect(notices.notice()?.params).toEqual({ species: 'Eevee' });
        });

        it('is still said when the answer names no Pokémon of this save', async () => {
            const { sync, notices } = await boot();
            putReply = refusal();
            await sync.pushSnapshot();
            expect(notices.notice()).toEqual({ key: LINE, params: { species: 'Pokémon' } });
        });

        it('comes down when the cloud save replaces the refused one', async () => {
            const { sync, notices } = await boot();
            putReply = refusal('sealed-1');
            await sync.pushSnapshot();
            await sync.restoreFromServer(blob('Team Cloud'));
            expect(notices.notice()).toBeNull();
        });

        it('says nothing for any other 400', async () => {
            const { sync, notices } = await boot();
            putReply = { status: 400, body: { code: 'save.invalid', message: 'save.invalid' } };
            await sync.pushSnapshot();
            expect(notices.notice()).toBeNull();
        });
    });

    describe('a loaded file', () => {
        /** A device in sync with the cloud, a file loaded over it. */
        async function loaded() {
            const { sync } = await boot();
            play();
            expect(await sync.pushSnapshot()).toBe(true);
            await sync.importSaveFile(blob('Team File'));
            putUrls = [];
        }

        it('goes up as a fork on the first push after the reload, and only on that one', async () => {
            await loaded();
            const { sync } = await boot();
            expect(putUrls).toHaveLength(1);
            expect(putUrls[0]).toContain('fork=true');
            expect(cloud?.profile.teamName).toBe('Team File');

            play();
            expect(await sync.pushSnapshot()).toBe(true);
            expect(putUrls).toHaveLength(2);
            expect(putUrls[1]).not.toContain('fork');
        });

        it('stays a fork until a push is stored: a refused or unanswered one leaves it owed', async () => {
            await loaded();
            putReply = refusal('sealed-1');
            const { sync, notices } = await boot();
            expect(notices.notice()?.key).toBe(LINE);
            putReply = 'offline';
            await sync.pushSnapshot();
            putReply = null;
            expect(await sync.pushSnapshot()).toBe(true);
            expect(putUrls).toHaveLength(3);
            expect(putUrls.every(url => url.includes('fork=true'))).toBe(true);
            expect(loadedFileUnsent(1)).toBe(false);
        });

        it('is still owed when an earlier push turns out to have landed', async () => {
            await loaded();
            // The push before the load landed with its answer lost: the pull settles it, not the file.
            const landed = '2026-12-28T12:00:00.000Z';
            cloud = { ...cloud!, savedAt: landed };
            localStorage.setItem('pmd.sync.unconfirmed', JSON.stringify([{ ...readLastSynced()!, savedAt: landed, contentHash: null }]));
            await boot();
            expect(putUrls).toHaveLength(1);
            expect(putUrls[0]).toContain('fork=true');
        });

        it('is given up with the save: the cloud save chosen instead is pushed as any', async () => {
            await loaded();
            cloud = blob('Team Elsewhere', { savedAt: '2026-12-28T12:00:00.000Z' });
            writeLastSynced({ ...readLastSynced()!, savedAt: AT });
            const { sync } = await boot();
            expect(sync.conflict()).not.toBeNull();
            await sync.keepServerSave();
            play();
            expect(await sync.pushSnapshot()).toBe(true);
            expect(putUrls).toHaveLength(1);
            expect(putUrls[0]).not.toContain('fork');
        });

        it('is the loading account\'s alone', async () => {
            await loaded();
            expect(loadedFileUnsent(1)).toBe(true);
            expect(loadedFileUnsent(2)).toBe(false);
        });
    });
});
