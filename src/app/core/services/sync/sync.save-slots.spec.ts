import { writeSaveOwner } from './save-owner';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService, type ImportBlobResult } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SLOT_POINTER_KEY, unfreezeSaveSlotForTests } from '../save-slots/save-slot-pointer';
import { SyncService } from './sync.service';
import { LAST_SYNCED_KEY } from './last-synced';
import { answerPmdApiAsSent, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';
import { NOTHING_ON_THE_MOVE } from '../../../../testing/save-at-rest';

/** What a stand-in `importBlob` reports: a restore that kept nothing of the local save. */
const NOTHING_KEPT: ImportBlobResult = { recipesKept: 0, playtimeRaised: false, runsKept: 0 };

/**
 * Save slots, as the sync sees them (owner 2026-11-03). Slot 1 talks to
 * api-time exactly as it always has; slot 2 reads and writes its own view of
 * the one cloud row, and never pushes until api-time has answered with its
 * slot, because an api-time from before slots would store it over slot 1.
 */

const STAMP = '2026-11-03T10:00:00.000Z';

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

interface Call {
    url: string;
    method: string;
    body: Record<string, unknown> | null;
}

describe('SyncService save slots', () => {
    let calls: Call[];
    let routes: Map<string, () => PmdApiAnswer>;
    let state: PmdSaveBlob;
    let fresh: boolean;
    let recreate: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;

    function json(status: number, body: unknown): PmdApiAnswer {
        return { status, body };
    }

    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const puts = () => calls.filter(call => call.method === 'PUT');

    function inSlot(slot: 1 | 2): void {
        localStorage.setItem(
            SAVE_SLOT_POINTER_KEY,
            JSON.stringify({ active: slot, started: [1, 2] }),
        );
        // This slot's save is the account's own too (the owner is per slot).
        writeSaveOwner(1);
    }

    function makeService(): SyncService {
        TestBed.configureTestingModule({
            providers: [
                // api-time, through the real HttpClient and route definitions.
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
                        isFreshInstall: () => Promise.resolve(fresh),
                        importBlob: (next: PmdSaveBlob): Promise<ImportBlobResult> => {
                            state = structuredClone(next);
                            return Promise.resolve(NOTHING_KEPT);
                        },
                    },
                },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: () => Promise.resolve(state.progress),
                        recreated: () => false, dexNoRepair: () => null,
                        recreate,
                    },
                },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => true,
                        user: () => ({ id: 1 }),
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

    beforeEach(() => {
        calls = [];
        routes = new Map();
        state = blob('Team Local');
        fresh = false;
        recreate = vi.fn(() => Promise.resolve(true));
        reload = vi.fn();
        // The save on this device is the account's own (save-owner.ts): an
        // unowned one is the guest's, which is offered, never pushed.
        writeSaveOwner(1);
    });

    afterEach(() => {
        unfreezeSaveSlotForTests();
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('slot 1 asks and pushes exactly as before slots: no query, no slot field', async () => {
        const sync = makeService();
        await settle();
        await sync.pushSnapshot();

        expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/pmd/save' });
        expect(puts().length).toBeGreaterThan(0);
        for (const put of puts()) expect(put.body).not.toHaveProperty('slot');
        expect((await sync.buildSaveBlob()) as Record<string, unknown>).not.toHaveProperty('slot');
    });

    it('slot 2 never pushes to an api-time that does not answer with its slot', async () => {
        inSlot(2);
        // An old api-time: ignores ?slot=2 and answers with slot 1's save.
        routes.set('GET /api/pmd/save', () => json(200, { blob: blob('Team Slot One'), revision: 0 }));
        const sync = makeService();
        await settle();

        expect(calls[0].url).toBe('/api/pmd/save?slot=2');
        expect(await sync.pushSnapshot()).toBe(false);
        expect(puts()).toHaveLength(0);
        // And slot 1's save was not restored into slot 2.
        expect(state.profile.teamName).toBe('Team Local');
        expect(sync.conflict()).toBeNull();
    });

    it('slot 2 pushes, marked as slot 2, once api-time answers for slot 2', async () => {
        inSlot(2);
        routes.set('GET /api/pmd/save', () => json(200, { blob: null, revision: 0, slot: 2 }));
        routes.set('PUT /api/pmd/save', () => json(200, { savedAt: calls.at(-1)?.body?.['savedAt'], slot: 2 }));
        const sync = makeService();
        await settle();

        expect(puts().length).toBeGreaterThan(0);
        expect(puts()[0].body?.['slot']).toBe(2);
        expect((await sync.buildSaveBlob()).slot).toBe(2);
        // Its sync stamp is its own, not slot 1's.
        expect(localStorage.getItem(`${LAST_SYNCED_KEY}@slot2`)).not.toBeNull();
        expect(localStorage.getItem(LAST_SYNCED_KEY)).toBeNull();
    });

    it('never takes slot 2 never having been pushed for an admin reset that wipes it', async () => {
        inSlot(2);
        // No revision ever adopted on this device, and the row has an admin revision:
        // for slot 1 that silence would be "an admin reset your save".
        routes.set('GET /api/pmd/save', () => json(200, { blob: null, revision: 3, slot: 2 }));
        makeService();
        await settle();

        expect(recreate).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(state.profile.teamName).toBe('Team Local');
    });

    it('drops any parked slots a server blob carries before it can be restored or compared', async () => {
        inSlot(2);
        fresh = true;
        const cloud = { ...blob('Team Two', { slot: 2 }), slots: { '1': blob('Team One') } };
        routes.set('GET /api/pmd/save', () => json(200, { blob: cloud, revision: 0, slot: 2 }));
        makeService();
        await settle();

        expect(state.profile.teamName).toBe('Team Two');
        expect(state as Record<string, unknown>).not.toHaveProperty('slots');
    });
});
