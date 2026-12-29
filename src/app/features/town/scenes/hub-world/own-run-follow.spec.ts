import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { PIT_ID } from '../../../../shared/config/pit-config';
import type { PmdPitPartyMember, PmdRunState } from '../../../../core/services/database/database.service';
import type { RunResume } from '../../../dungeon/services/dungeon-run.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';

/**
 * Discord, 2026-12-10: a two-player party eight floors into the Pit of 104
 * Trials took an update's Reload now. Both came back without their bags,
 * and on floor 9 both were level 5 again.
 *
 * With the whole party reloaded nobody is underground to rejoin, so the run
 * comes back through one member's Resume on the Expedition Board, which
 * broadcasts a live `runStart` of the SAME run (same dungeon, same seed).
 * The other member's follow read its own parked copy of that run as
 * somebody else's expedition: "bank its items and follow, or stay behind".
 * Follow banked the bag and walked in as fresh level-5 copies.
 *
 * Driven through `HubWorldScene.prototype.followPartyRun` over a stand-in,
 * as `town-run-follow.spec.ts` does: a real scene needs a Phaser game. The
 * stand-in carries exactly what the follow reads.
 */

const SEED = 5150;

const pitParty: PmdPitPartyMember[] = [
    {
        rosterId: 'hero',
        species: 'Riolu',
        dexNo: 447,
        level: 17,
        xp: 3_900,
        moves: ['quick-attack', 'force-palm', 'counter'],
        heldItem: null,
    },
];

const parkedPit = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
    id: PIT_ID,
    dungeonId: PIT_ID,
    runSeed: SEED,
    floorNumber: 8,
    belly: 52,
    inventory: [
        { itemKey: 'reviver_seed', count: 1 },
        { itemKey: 'oran_berry', count: 3 },
    ],
    turnCount: 940,
    money: 410,
    status: 'active',
    mode: 'pit',
    pitParty,
    updatedAt: '2026-12-10T02:40:00.000Z',
    ...overrides,
});

const pitStart = (overrides: Partial<RunStartPayload> = {}): RunStartPayload => ({
    dungeonId: PIT_ID,
    runSeed: SEED,
    floor: 8,
    runId: 'run-5150',
    ...overrides,
});

function standIn(parked: PmdRunState[]) {
    const confirm = vi.fn(async () => true);
    const resumes: RunResume[] = [];
    const run = {
        leftThisSession: vi.fn(() => false),
        startPitRun: vi.fn(),
        pitAdvanceTo: vi.fn(),
        setResume: vi.fn((resume: RunResume) => resumes.push(resume)),
        setJoinFloor: vi.fn(),
        isArenaFloor: () => false,
        setJoiningInProgress: vi.fn(),
        setMissionPlan: vi.fn(),
        setSharedMissions: vi.fn(),
        setHostFirstClear: vi.fn(),
        setPartyStory: vi.fn(),
        setContentsSalt: vi.fn(),
        setCoatSalt: vi.fn(),
        followShortcuts: vi.fn(),
        setFloorBoosts: vi.fn(),
        setRunInstanceId: vi.fn(),
        setPartyVotesEnabled: vi.fn(),
        markFollowingParty: vi.fn(),
    };
    const db = {
        listRunStates: vi.fn(async () => parked),
        clearRunState: vi.fn(async () => undefined),
    };
    const save = { creditParkedRunMoney: vi.fn(async () => true) };
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        run,
        db,
        save,
        dialogService: { confirm, closeAll: vi.fn() },
        runDisplayName: () => 'Pit of 104 Trials',
        storyText: (key: string) => key,
        closeGateUi: vi.fn(),
        bankLootToStorage: vi.fn(async () => undefined),
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, unknown>;
    const follow = (payload: RunStartPayload, inProgress: boolean): Promise<unknown> =>
        (HubWorldScene.prototype as unknown as Record<string, (p: RunStartPayload, i: boolean) => Promise<unknown>>)[
            'followPartyRun'
        ].call(scene, payload, inProgress);
    return { scene, run, db, save, confirm, resumes, follow };
}

describe('following the party into our own parked run', () => {
    it('a teammate resuming the same Pit run from the board brings our bag and our copies back, asking nothing', async () => {
        const h = standIn([parkedPit()]);

        expect(await h.follow(pitStart(), false)).toBeNull();

        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.scene['bankLootToStorage']).not.toHaveBeenCalled();
        expect(h.save.creditParkedRunMoney).not.toHaveBeenCalled();
        expect(h.db.clearRunState).not.toHaveBeenCalled();
        expect(h.resumes).toHaveLength(1);
        expect(h.resumes[0]).toMatchObject({
            floor: 8,
            belly: 52,
            inventory: parkedPit().inventory,
            money: 410,
            pitParty,
        });
        // Our own resume carries the floor, so no join floor is armed over it
        expect(h.run.setJoinFloor).not.toHaveBeenCalled();
        // Setting off together is not a cold join
        expect(h.run.setJoiningInProgress).not.toHaveBeenCalled();
        expect(h.run.pitAdvanceTo).toHaveBeenCalledWith(8);
        expect(h.scene['changeScene']).toHaveBeenCalledTimes(1);
    });

    it('a rejoin into the party still underground does the same, as a cold join', async () => {
        const h = standIn([parkedPit()]);

        expect(await h.follow(pitStart({ floor: 9 }), true)).toBeNull();

        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.resumes[0]).toMatchObject({ floor: 9, pitParty, inventory: parkedPit().inventory });
        expect(h.run.setJoiningInProgress).toHaveBeenCalledTimes(1);
    });

    it('a parked Pit run on another seed is still somebody else’s: asked about, banked on Follow, never resumed', async () => {
        const older = parkedPit({ runSeed: 77 });
        const h = standIn([older]);

        expect(await h.follow(pitStart(), false)).toBeNull();

        expect(h.confirm).toHaveBeenCalledTimes(1);
        expect(h.scene['bankLootToStorage']).toHaveBeenCalledWith(older);
        expect(h.save.creditParkedRunMoney).toHaveBeenCalledExactlyOnceWith(older);
        expect(h.db.clearRunState).toHaveBeenCalledWith(PIT_ID);
        expect(h.run.setResume).not.toHaveBeenCalled();
        expect(h.run.setJoinFloor).toHaveBeenCalledWith(8);
    });
});

describe('a leader who was sent home on the run (owner, 2026-12-29)', () => {
    const woods = (): PmdRunState => {
        const { pitParty: _copies, mode: _mode, ...row } = parkedPit({ id: 'tiny-woods', dungeonId: 'tiny-woods', sentHome: ['spark'] });
        return row;
    };
    const rejoin = async (leader: string) => {
        const h = standIn([woods()]);
        const said: string[] = [];
        const startRun = vi.fn(() => { throw new Error('the run starts'); });
        Object.assign(h.run, { startRun });
        Object.assign(h.scene, { sayStory: async (lines: string[]) => void said.push(...lines) });
        Object.assign(h.save, { getLeader: async () => ({ id: leader, species: 'Pikachu' }) });
        const answer = await h.follow(pitStart({ dungeonId: 'tiny-woods' }), true).catch((error: Error) => error.message);
        return { answer, said, startRun, cleared: h.db.clearRunState };
    };

    it('does not lead it back in through the party either: said, and the run stays parked', async () => {
        const { answer, said, startRun, cleared } = await rejoin('spark');
        expect(answer).toBe('stayed');
        expect(said).toEqual(['story.hub.parked.sent-home']);
        expect(startRun).not.toHaveBeenCalled();
        expect(cleared).not.toHaveBeenCalled();
    });

    it('anybody else leads it on', async () => {
        const { answer, said } = await rejoin('hero');
        expect(answer).toBe('the run starts');
        expect(said).toEqual([]);
    });
});
