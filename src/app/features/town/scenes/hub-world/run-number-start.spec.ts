import { TestBed } from '@angular/core/testing';
import type { RunNumber } from '@singularity/pmd-contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { offlineSeeds } from '../../../../shared/lib/run-seeds/run-seeds';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { GatheringLineService } from '../../services/gathering-line.service';

/**
 * A run's number (doc 28 §3.1.4), from the square: a fresh run asks for one
 * once its floors' seed is known and sets out under it, or without one; a
 * parked run and a followed one ask nothing and keep the one they have.
 *
 * The real launches and the real `DungeonRunService` over a stand-in square.
 */
const DUNGEON = DUNGEON_REGISTRY[0];
const SEED = 4242;
const NUMBER = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
const COATS = 987654;

const answerFor = (dungeonId: string): RunNumber => ({
    protocolVersion: 1, numberKey: NUMBER, dungeonId, coatNumber: COATS, issuedAt: '2026-12-25T00:00:00.000Z',
});

const parked = (dungeonId: string, over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: dungeonId, dungeonId, runSeed: 7, floorNumber: 3, belly: 60, inventory: [], status: 'active',
    updatedAt: '2026-12-25T00:00:00.000Z', coatSalt: COATS, numberKey: NUMBER, ...over,
});

describe('a run\'s number, from the square', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    function square(opts: { party?: boolean; alike?: boolean; states?: PmdRunState[]; number?: () => Promise<RunNumber | 'signed-out' | null> } = {}) {
        const requestRunNumber = vi.fn(async (ask: { dungeonId: string }) => (opts.number ? opts.number() : answerFor(ask.dungeonId)));
        const told: Partial<RunStartPayload>[] = [];
        /** What the run stood at as the square was left: the first floor builds from it. */
        const left: { coats: number | null; key: string | null }[] = [];
        const reported: string[] = [];
        const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            hubVisitId: 1,
            scene: { isActive: () => true },
            run,
            guildRegistry: { requestRunNumber },
            // The starter's rank goes out with a party's start (doc 105 §7)
            save: { getProfile: async () => ({ rankPoints: 0 }) },
            gatheringLine: new GatheringLineService(),
            db: { listRunStates: async () => opts.states ?? [] },
            crashReports: { reportRejection: (where: string) => () => reported.push(where) },
            session: {
                isActive: () => opts.party ?? false,
                supportsPartyVotes: () => true,
                supportsPitOrder: () => true,
                supportsWildStrength: () => opts.alike ?? true,
                collectMissionOffers: async () => ({ offers: [], membersCleared: true }),
                broadcastRunStart: (_id: string, _seed: number, extras: Partial<RunStartPayload>) => told.push(extras),
            },
            storyClock: { gameDay: () => '2027-01-04' },
            missionPlanAnswer: { acceptedMissions: async () => [], isCleared: async () => true },
            rejoin: { partyInRun: async () => null },
            settleFloorBoosts: async () => undefined,
            packForRun: async () => undefined,
            pitPartyReady: async () => true,
            offerUnfinishedRunFirst: async () => false,
            claimedRescueSeed: async () => null,
            layoutSeeds: { takeFresh: async () => offlineSeeds(SEED) },
            storyDirector: { bossBeatAt: async () => null },
            signalCarriedRescues: () => undefined,
            closeGateUi: () => undefined,
            runDisplayName: (id: string) => id,
            storyText: (key: string) => key,
            changeScene: async () => {
                left.push({ coats: run.coatSalt(), key: run.numberKey() });
            },
        });
        const call = (name: string, ...args: unknown[]) =>
            (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].apply(hub, args);
        return { call, requestRunNumber, told, left, reported };
    }

    it('a dungeon run alone asks with its floors\' seed, and leaves under the number', async () => {
        const s = square();
        await s.call('launchRun', DUNGEON);
        expect(s.requestRunNumber).toHaveBeenCalledExactlyOnceWith({ dungeonId: DUNGEON.id, layoutSeed: SEED });
        expect(s.left).toEqual([{ coats: COATS, key: NUMBER }]);
    });

    it.each([
        ['a dungeon', 'launchRun', DUNGEON.id],
        ['the Pit', 'launchPit', PIT_ID],
    ])('a party starting %s is told the number with the start', async (_name, launch, id) => {
        const s = square({ party: true });
        await s.call(launch, DUNGEON);
        expect(s.requestRunNumber).toHaveBeenCalledExactlyOnceWith({ dungeonId: id, layoutSeed: run.runSeed() });
        expect(s.told).toHaveLength(1);
        expect(s.told[0]).toMatchObject({ contentsSalt: run.contentsSalt(), coatSalt: COATS, numberKey: NUMBER });
        expect(s.left).toEqual([{ coats: COATS, key: NUMBER }]);
    });

    it('with no answer, or a failed one, the run sets out on its own coats', async () => {
        for (const number of [async () => null, async () => { throw new Error('no chunk'); }]) {
            const s = square({ party: true, number });
            await s.call('launchRun', DUNGEON);
            expect(s.left).toEqual([{ coats: run.contentsSalt(), key: null }]);
            expect(s.told[0]).not.toHaveProperty('numberKey');
            expect(s.told[0]).not.toHaveProperty('coatSalt');
        }
    });

    it('a starter with no account says so, to its own run and to every member', async () => {
        const s = square({ party: true, number: async () => 'signed-out' });
        await s.call('launchRun', DUNGEON);
        expect(s.left).toEqual([{ coats: run.contentsSalt(), key: null }]);
        expect(run.starterSignedOut()).toBe(true);
        expect(s.told[0]).toMatchObject({ noAccount: true });
        expect(run.describeForParty(1)).toMatchObject({ noAccount: true });
        run.endRun();
        const start: RunStartPayload = { dungeonId: DUNGEON.id, runSeed: 7, runId: 'r', contentsSalt: 5 };
        await square().call('followPartyRun', { ...start, noAccount: true });
        expect(run.starterSignedOut()).toBe(true);
        run.endRun();
        await square().call('followPartyRun', start);
        expect(run.starterSignedOut()).toBe(false);
    });

    it('an answer for a run that is no longer the one started is dropped', async () => {
        const s = square({
            number: async () => {
                run.startRun(DUNGEON, 1);
                return answerFor(DUNGEON.id);
            },
        });
        await s.call('launchRun', DUNGEON);
        expect(run.numberKey()).toBeNull();
        expect(run.coatSalt()).toBe(run.contentsSalt());
    });

    it('a parked run and a parked Pit run come back under theirs, and ask for none', async () => {
        for (const [launch, args] of [
            ['launchFrozenRun', [DUNGEON, parked(DUNGEON.id)]],
            ['launchFrozenPit', [parked(PIT_ID)]],
        ] as const) {
            const s = square({ party: true });
            await s.call(launch, ...args);
            expect(s.requestRunNumber).not.toHaveBeenCalled();
            expect(s.left, launch).toEqual([{ coats: COATS, key: NUMBER }]);
            expect(s.told[0], launch).toMatchObject({ coatSalt: COATS, numberKey: NUMBER });
        }
    });

    it('a run parked without a number is not given one later', async () => {
        const s = square();
        await s.call('launchFrozenRun', DUNGEON, parked(DUNGEON.id, { numberKey: undefined }));
        expect(s.requestRunNumber).not.toHaveBeenCalled();
        expect(s.left).toEqual([{ coats: COATS, key: null }]);
    });

    describe("how strong the wild Pokémon are (doc 01, \"The main quest's line\")", () => {
        const SEA = getDungeonById('surrounded-sea')!;

        it('goes out with the start, fresh or resumed, and a follower plays it', async () => {
            for (const [launch, args] of [['launchRun', [SEA]], ['launchFrozenRun', [SEA, parked(SEA.id)]]] as const) {
                const s = square({ party: true });
                await s.call(launch, ...args);
                const own = run.wildStrength();
                expect(own, launch).toBeLessThan(0.75);
                expect(s.told[0], launch).toMatchObject({ wildStrength: own });
                run.endRun();
            }
            const start: RunStartPayload = { dungeonId: SEA.id, runSeed: 7, runId: 'r' };
            await square().call('followPartyRun', { ...start, wildStrength: 0.8 });
            expect(run.wildStrength()).toBe(0.8);
            run.endRun();
            // A starter on an older build says nothing, and tones nobody down
            await square().call('followPartyRun', start);
            expect(run.wildStrength()).toBe(1);
        });

        it('is left out, and nobody is toned down, while a member\'s game does not read it', async () => {
            const s = square({ party: true, alike: false });
            await s.call('launchRun', SEA);
            expect(s.told[0]).not.toHaveProperty('wildStrength');
            expect(run.wildStrength()).toBe(1);
        });

        it('is the dungeon\'s own for a player alone', async () => {
            await square().call('launchRun', SEA);
            expect(run.wildStrength()).toBeLessThan(0.75);
        });
    });

    it('a follower takes the starter\'s, and a starter with none gives none', async () => {
        const start: RunStartPayload = { dungeonId: DUNGEON.id, runSeed: 7, runId: 'r', contentsSalt: 5, coatSalt: COATS };
        const numbered = square();
        await numbered.call('followPartyRun', { ...start, numberKey: NUMBER });
        expect(numbered.requestRunNumber).not.toHaveBeenCalled();
        expect(numbered.left).toEqual([{ coats: COATS, key: NUMBER }]);
        // Whoever answers a rejoiner now carries it on
        expect(run.describeForParty(2)).toMatchObject({ coatSalt: COATS, numberKey: NUMBER });
        run.endRun();
        const plain = square();
        await plain.call('followPartyRun', start);
        expect(plain.left).toEqual([{ coats: COATS, key: null }]);
    });
});
