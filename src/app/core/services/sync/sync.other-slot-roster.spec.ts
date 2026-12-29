import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from './sync.service';

/**
 * What the account's other save slot holds (Settings → Load save file): one
 * question to api-time, whose answer counts only when it is about this
 * account and that slot.
 */
const AT = '2026-12-28T10:00:00.000Z';
const member = (id: string) => ({
    id, species: 'Pikachu', dexNo: 25, level: 5, xp: 0, moves: [], heldItem: null, partySlot: -1, isBossRecruit: false, recruitedAt: AT,
});
const saveOf = (...ids: string[]) => ({
    profile: { id: 'profile', teamName: 'Team One', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: AT },
    roster: ids.map(member), bag: [], storage: [], missions: [],
    progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: AT },
    savedAt: AT, schemaVersion: SAVE_SCHEMA_VERSION,
});
const answer = (body: Record<string, unknown>): PmdApiReply => ({ body: { savedAt: AT, schemaVersion: SAVE_SCHEMA_VERSION, ...body } });

describe('SyncService.storedRosterIds', () => {
    let asked: string[];
    let reply: PmdApiReply;

    function make(userId: number | null = 7): SyncService {
        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    asked.push(`${request.method} ${request.urlWithParams}`);
                    return reply;
                }),
                { provide: SaveService, useValue: {} },
                { provide: DatabaseService, useValue: { recreated: () => false, dexNoRepair: () => null } },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => userId !== null,
                        user: () => (userId === null ? null : { id: userId }),
                        // Never ready: the boot reconcile is not this spec's subject.
                        sessionReady: new Promise<void>(() => undefined),
                        sessionStarted$: NEVER, sessionChangedElsewhere$: NEVER, signedOut$: NEVER, accountChangedElsewhere$: NEVER,
                        signedOutOnPurpose: () => false,
                        whenSettled: async () => undefined,
                        renewSession: async () => false,
                    },
                },
            ],
        });
        return TestBed.inject(SyncService);
    }

    beforeEach(() => { asked = []; });

    it('asks for that slot, roster and all, and names its Pokémon', async () => {
        reply = answer({ blob: { ...saveOf('a', 'b'), slot: 2 }, slot: 2, accountId: 7 });
        expect([...(await make().storedRosterIds(2))!]).toEqual(['a', 'b']);
        expect(asked).toEqual(['GET /api/pmd/save?slot=2']);
    });

    it.each<[string, PmdApiReply]>([
        ['no save in that slot', answer({ blob: null, slot: 2 })],
        ['slot 1, from an api-time without slots', answer({ blob: saveOf('a') })],
        ['another account', answer({ blob: { ...saveOf('a'), slot: 2 }, slot: 2, accountId: 9 })],
        ['a server in trouble', { status: 503, body: {} }],
        ['no connection', 'offline'],
    ])('knows nothing from an answer about %s', async (_what, given) => {
        reply = given;
        expect(await make().storedRosterIds(2)).toBeNull();
    });

    it('asks nothing for a guest', async () => {
        expect(await make(null).storedRosterIds(2)).toBeNull();
        expect(asked).toEqual([]);
    });
});
