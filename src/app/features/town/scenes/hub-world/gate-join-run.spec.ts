import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { RAID_ID } from '../../../../shared/config/raid-config';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import type { SetOutResult } from '../../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';

/**
 * The gate's Join (doc 50 §7a.5): the square asks the party where its run is
 * (`PartyRejoinService.locatePartyRun`) and follows it as a mid-run join,
 * the rejoin's way. Unlike the rejoin, every way it comes to nothing is said
 * in words, because the player asked to go.
 *
 * Driven through `HubWorldScene.prototype` over a stand-in, as
 * `own-run-follow.spec.ts` does: a real scene needs a Phaser game. The
 * stand-in carries what `joinPartyRunFromGate` and `followPartyRun` read,
 * and the follow is the real one, so each refusal comes from its own rule.
 */

const DUNGEON = DUNGEON_REGISTRY[0];

const partyRun = (overrides: Partial<RunStartPayload> = {}): RunStartPayload => ({
    dungeonId: DUNGEON.id,
    runSeed: 9090,
    floor: 3,
    runId: 'run-9090',
    ...overrides,
});

const parkedThere = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
    id: DUNGEON.id,
    dungeonId: DUNGEON.id,
    runSeed: 77,
    floorNumber: 2,
    belly: 80,
    inventory: [{ itemKey: 'apple', count: 1 }],
    status: 'active',
    updatedAt: '2026-12-14T00:00:00.000Z',
    ...overrides,
});

interface StandInOptions {
    located?: RunStartPayload | null;
    parked?: PmdRunState[];
    leftThisSession?: boolean;
    raidWeek?: string;
    raidReachable?: boolean;
    followConfirm?: boolean;
}

type Method = (this: unknown, ...args: unknown[]) => Promise<unknown>;
const proto = HubWorldScene.prototype as unknown as Record<string, Method>;

function standIn(options: StandInOptions = {}) {
    const said: string[][] = [];
    let release!: (run: RunStartPayload | null) => void;
    const answer = new Promise<RunStartPayload | null>(resolve => (release = resolve));
    const locatePartyRun = vi.fn((_dungeonId?: string) => answer);
    let active = false;
    const run = {
        isActive: vi.fn(() => active),
        leftThisSession: vi.fn(() => options.leftThisSession ?? false),
        startRun: vi.fn(() => {
            active = true;
        }),
        startPitRun: vi.fn(),
        pitAdvanceTo: vi.fn(),
        startRaidRun: vi.fn(() => options.raidReachable ?? true),
        setResume: vi.fn(),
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
    const sceneActive = { value: true };
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        hubVisitId: 4,
        scene: { isActive: () => sceneActive.value },
        rejoin: { locatePartyRun, noteFollowBlocked: vi.fn() },
        run,
        db: {
            listRunStates: vi.fn(async () => options.parked ?? []),
            clearRunState: vi.fn(async () => undefined),
        },
        dialogService: { confirm: vi.fn(async () => options.followConfirm ?? true), closeAll: vi.fn() },
        raidSchedule: { resolve: vi.fn(async () => ({ weekKey: options.raidWeek ?? '2026-W50' })) },
        runDisplayName: () => 'Tiny Woods',
        storyText: (key: string) => key,
        sayStory: vi.fn(async (lines: string[]) => {
            said.push(lines);
            return {};
        }),
        closeGateUi: vi.fn(),
        bankLootToStorage: vi.fn(async () => undefined),
        signalCarriedRescues: vi.fn(),
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, unknown>;
    const join = (dungeonId: string | null): Promise<unknown> =>
        proto['joinPartyRunFromGate'].call(scene, dungeonId);
    /** Join, with the party answering `located` once the asking line is up. */
    const joinAnswered = async (dungeonId: string | null = DUNGEON.id): Promise<void> => {
        const joined = join(dungeonId);
        release(options.located === undefined ? partyRun() : options.located);
        await joined;
    };
    return { scene, run, said, locatePartyRun, release, join, joinAnswered, sceneActive };
}

const flat = (said: string[][]): string[] => said.flat();

describe('the gate’s Join follows the party’s run in progress (doc 50 §7a.5)', () => {
    it('asks the party, says it is asking, and follows the run it names as a mid-run join', async () => {
        const h = standIn();

        await h.joinAnswered(DUNGEON.id);

        expect(h.locatePartyRun).toHaveBeenCalledWith(DUNGEON.id);
        expect(flat(h.said)).toEqual(['story.hub.party.join.asking']);
        expect(h.run.startRun).toHaveBeenCalledTimes(1);
        expect(h.run.setJoiningInProgress).toHaveBeenCalledTimes(1);
        expect(h.run.setJoinFloor).toHaveBeenCalledWith(3);
        // Late to it, so the save cannot tell it from a visit before (`save/runs-over.ts`)
        expect(h.run.markFollowingParty).toHaveBeenCalledExactlyOnceWith(true);
        expect(h.scene['changeScene']).toHaveBeenCalledTimes(1);
    });

    it.each([[{ kecleonShop: true as const }, { kecleonShop: true }], [undefined, {}]])(
        'builds with the party\'s floor boosts, never its own bag\'s (%s, doc 88 §8, EX-6d)',
        async (floorBoosts, wanted) => {
            const h = standIn({ located: { ...partyRun(), ...(floorBoosts ? { floorBoosts } : {}) } });

            await h.joinAnswered();

            expect(h.run.setFloorBoosts).toHaveBeenCalledExactlyOnceWith(wanted);
        },
    );

    it('a Join with no dungeon asks for any run the party is in', async () => {
        const h = standIn();

        await h.joinAnswered(null);

        expect(h.locatePartyRun).toHaveBeenCalledTimes(1);
        expect(h.locatePartyRun.mock.calls[0]).toEqual([undefined]);
        expect(h.run.startRun).toHaveBeenCalledTimes(1);
    });

    it('the question goes out before the asking line is read, so the wait runs under it', async () => {
        const h = standIn();
        let lineOpen!: () => void;
        (h.scene['sayStory'] as ReturnType<typeof vi.fn>).mockImplementationOnce(
            (lines: string[]) =>
                new Promise(resolve => {
                    h.said.push(lines);
                    lineOpen = () => resolve({});
                }),
        );

        const joined = h.join(DUNGEON.id);
        await Promise.resolve();
        expect(h.locatePartyRun).toHaveBeenCalledTimes(1);
        expect(flat(h.said)).toEqual(['story.hub.party.join.asking']);

        h.release(partyRun());
        await Promise.resolve();
        expect(h.run.startRun).not.toHaveBeenCalled();
        lineOpen();
        await joined;
        expect(h.run.startRun).toHaveBeenCalledTimes(1);
    });

    it('nobody answering with a run is said, and nothing starts', async () => {
        const h = standIn({ located: null });

        await h.joinAnswered();

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking', 'story.hub.party.join.not_found']);
        expect(h.run.startRun).not.toHaveBeenCalled();
        expect(h.scene['changeScene']).not.toHaveBeenCalled();
    });
});

describe('every way the follow refuses is said on the gate’s path', () => {
    it('a run this session left, silent on the rejoin path, is said here', async () => {
        const h = standIn({ leftThisSession: true });

        await h.joinAnswered();

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking', 'story.hub.party.join.left_run']);
        expect(h.run.startRun).not.toHaveBeenCalled();
    });

    it('staying behind with a parked run there is said', async () => {
        const h = standIn({ parked: [parkedThere()], followConfirm: false });

        await h.joinAnswered();

        expect((h.scene['dialogService'] as { confirm: ReturnType<typeof vi.fn> }).confirm).toHaveBeenCalledTimes(1);
        expect(flat(h.said)).toEqual(['story.hub.party.join.asking', 'story.hub.party.join.stayed']);
        expect(h.run.startRun).not.toHaveBeenCalled();
    });

    it('a dungeon this build does not know is said', async () => {
        const h = standIn({ located: partyRun({ dungeonId: 'a-dungeon-from-a-newer-build' }) });

        await h.joinAnswered(null);

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking', 'story.hub.party.join.unknown_dungeon']);
    });

    it('the SOS block already speaks, and is not said twice', async () => {
        const h = standIn({ parked: [parkedThere({ runSeed: 1, status: 'awaiting-rescue' })] });

        await h.joinAnswered();

        expect(flat(h.said)).toEqual([
            'story.hub.party.join.asking',
            'story.hub.party.sos.1',
            'story.hub.party.sos.2',
        ]);
        expect(h.run.startRun).not.toHaveBeenCalled();
    });

    it('a raid on another week already speaks, and is not said twice', async () => {
        const h = standIn({ located: partyRun({ dungeonId: RAID_ID, raidWeekKey: '2026-W49' }), raidWeek: '2026-W50' });

        await h.joinAnswered(RAID_ID);

        expect(flat(h.said)).toEqual([
            'story.hub.party.join.asking',
            'story.hub.party.raid_week.1',
            'story.hub.party.raid_week.2',
        ]);
    });

    it('an unreachable raid already speaks, and is not said twice', async () => {
        const h = standIn({ located: partyRun({ dungeonId: RAID_ID }), raidReachable: false });

        await h.joinAnswered(RAID_ID);

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking', 'story.hub.party.raid_unreachable.1']);
    });
});

describe('the Join keeps the rejoin follow’s guards', () => {
    it('a square left while the party answered starts nothing and says nothing', async () => {
        const h = standIn();
        const joined = h.join(DUNGEON.id);
        h.sceneActive.value = false;
        h.release(partyRun());
        await joined;

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking']);
        expect(h.run.startRun).not.toHaveBeenCalled();
    });

    it('a new square visit meanwhile (the visit id moved) starts nothing', async () => {
        const h = standIn({ located: null });
        const joined = h.join(DUNGEON.id);
        h.scene['hubVisitId'] = 5;
        h.release(null);
        await joined;

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking']);
    });

    it('a run already started meanwhile is not followed over', async () => {
        const h = standIn();
        h.run.isActive.mockReturnValue(true);

        await h.joinAnswered();

        expect(flat(h.said)).toEqual(['story.hub.party.join.asking']);
        expect(h.run.startRun).not.toHaveBeenCalled();
    });
});

describe('the gate hands a Join to the square', () => {
    function gateStandIn(answer: SetOutResult | undefined) {
        const joinPartyRunFromGate = vi.fn(async (_dungeonId: string | null) => undefined);
        const launchRun = vi.fn(async () => undefined);
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            bagExtras: { moveOnSetOut: async () => undefined },
            selectOpen: false,
            cutsceneActive: false,
            dialogService: { hasOpenDialogs: () => false },
            worldMap: { isOpen: () => false, openGate: vi.fn(async () => answer) },
            hubMenu: { open: () => false },
            chat: { inputCaptured: () => false },
            gallery: { open: () => false },
            layoutSeeds: { prepareFresh: vi.fn() },
            seededAttempts: { prepareToday: vi.fn() },
            pitGate: { cancel: vi.fn() },
            progress: { whenLoaded: vi.fn(async () => undefined) },
            crashReports: { reportRejection: () => () => undefined },
            joinPartyRunFromGate,
            launchRun,
            launchStoryRunFromGate: vi.fn(),
            transitionToKey: vi.fn(),
        }) as Record<string, unknown>;
        return { scene, joinPartyRunFromGate, launchRun };
    }

    it('a join-run answer goes to the Join, with its dungeon, and launches nothing else', async () => {
        const h = gateStandIn({ kind: 'join-run', dungeonId: DUNGEON.id });

        await proto['openDungeonSelect'].call(h.scene);
        await vi.waitFor(() => expect(h.joinPartyRunFromGate).toHaveBeenCalledWith(DUNGEON.id));

        expect(h.launchRun).not.toHaveBeenCalled();
        expect(h.scene['selectOpen']).toBe(false);
    });

    it('a join-run with no dungeon passes null through', async () => {
        const h = gateStandIn({ kind: 'join-run', dungeonId: null });

        await proto['openDungeonSelect'].call(h.scene);
        await vi.waitFor(() => expect(h.joinPartyRunFromGate).toHaveBeenCalledWith(null));
    });
});
