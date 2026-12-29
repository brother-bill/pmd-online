import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { setOutIn, type HubSetOutArrival } from './set-out-handoff';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DUNGEON_REGISTRY, type DungeonDef } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { REGIONS } from '../../../../shared/config/regions/regions.config';
import { RASCAL_CHASE_ID } from '../../../story/config/story-runs.config';
import type { SetOutResult } from '../../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';

/**
 * A Set Out choice handed to the square (doc 68 §5, #6491): a region map
 * opens the gate itself and walks to the square carrying the answer, and the
 * square takes it at entry on the gate's one path, `takeSetOutResult`. So a
 * place still goes through `launchRun` (the SOS refusal, a parked run's
 * resume), and a visit or a story run takes its usual branch.
 */

const TINY_WOODS = DUNGEON_REGISTRY[0];
const VISITABLE = REGIONS.find(region => region.mapSceneKey)!;

function run(over: Partial<PmdRunState> = {}): PmdRunState {
    return {
        id: TINY_WOODS.id,
        dungeonId: TINY_WOODS.id,
        runSeed: 4242,
        floorNumber: 3,
        belly: 60,
        inventory: [],
        status: 'active',
        updatedAt: '2026-12-14T10:00:00.000Z',
        ...over,
    } as PmdRunState;
}

type Fake = Record<string, ReturnType<typeof vi.fn> & Record<string, ReturnType<typeof vi.fn>>>;

/** The square at entry, with what its entry flow and run starts read stood in. */
function square(states: PmdRunState[] = []) {
    let active = true;
    let running = false;
    const said: string[][] = [];
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 1,
        scene: { isActive: () => active, key: 'HubWorldScene' },
        mapPreview: { active: () => false },
        db: { listRunStates: async () => states, clearRunState: vi.fn(async () => undefined) },
        storyState: { hasBeat: async () => false },
        storyText: (key: string) => key,
        trans: { instant: (key: string) => key },
        runDisplayName: (id: string) => `<${id}>`,
        sayStory: vi.fn(async (lines: string[]) => { said.push(lines); }),
        session: { isActive: () => false, hasCompany: () => false, supportsPitOrder: () => true },
        storyClock: { gameDay: () => '2027-01-04' },
        launchFrozenRun: vi.fn(async () => undefined),
        launchFrozenPit: vi.fn(),
        pitPartyReady: async () => true,
        pitGate: { cancel: vi.fn() },
        launchStoryRun: vi.fn(async () => { running = true; }),
        claimedRescueSeed: vi.fn(async () => null),
        storyDirector: { bossBeatAt: async () => null },
        run: {
            isActive: () => running,
            startRun: vi.fn(() => { running = true; }),
            startPitRun: vi.fn(() => { running = true; }),
            retakePitOrder: vi.fn(),
            applyStoryDescent: vi.fn(async () => undefined),
            settleWildStrength: vi.fn(async () => undefined),
            hasPinnedSeed: () => false,
            runSeed: () => 1,
            runInstanceId: () => 'run-1',
        },
        layoutSeeds: { takeFresh: vi.fn(async () => ({ publicSeed: 1, layoutSeed: 1, layoutSource: 'offline' })) },
        changeScene: vi.fn(async () => undefined),
        transitionToLazy: vi.fn(async () => undefined),
        transitionToKey: vi.fn(),
        crashReports: { reportRejection: () => () => undefined },
        // The rest of the entry: what runs after a choice that sat out.
        homeDeeds: { healGrantedPlot: async () => undefined, recoverInterruptedPurchase: async () => 'none' },
        save: { ensureCampLedger: async () => undefined, pruneFreedPokemonRecords: async () => 0 },
        awaitRejoinFollow: async () => undefined,
        rescueTurnIn: { turnInCompleted: async () => [] },
        arrivalTurnIn: { turnInFinished: async () => [] },
        // The first step after the repairs and the turn-ins; the test ends the visit there.
        resolveFrozenRun: vi.fn(async () => { active = false; }),
    }) as Fake;
    const call = <A extends unknown[]>(name: string, ...args: A) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: A) => Promise<unknown>>)[name].apply(hub, args);
    /** Enter the square as a region map's handoff does, and run its entry. */
    const enterWith = async (setOut: SetOutResult) => {
        const data: HubSetOutArrival = { setOut };
        await call('onInit', data);
        await call('performHubEntryFlow');
    };
    return { hub, said, call, enterWith };
}

describe('a Set Out choice handed to the square', () => {
    it('a place reaches launchRun and starts there, and the entry stops: the run owns the screen', async () => {
        const { hub, enterWith } = square();
        const launchRun = vi.spyOn(HubWorldScene.prototype as unknown as { launchRun: (d: DungeonDef) => Promise<void> }, 'launchRun');
        try {
            await enterWith(TINY_WOODS);
            expect(launchRun).toHaveBeenCalledExactlyOnceWith(TINY_WOODS);
        } finally {
            launchRun.mockRestore();
        }
        expect(hub['run']['startRun']).toHaveBeenCalledOnce();
        expect(hub['run']['startRun'].mock.calls[0][0]).toBe(TINY_WOODS);
        expect(hub['changeScene']).toHaveBeenCalledOnce();
        expect(hub['resolveFrozenRun']).not.toHaveBeenCalled();
    });

    it('the SOS refusal still applies: a team awaiting rescue starts nothing, and the square carries on', async () => {
        const { hub, said, enterWith } = square([run({ dungeonId: 'other', id: 'other', status: 'awaiting-rescue' })]);
        await enterWith(TINY_WOODS);
        expect(said).toEqual([['story.hub.sos.down.1', 'story.hub.sos.run.2']]);
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
        expect(hub['changeScene']).not.toHaveBeenCalled();
        // The player stays in the square, so its own entry runs on.
        expect(hub['resolveFrozenRun']).toHaveBeenCalledOnce();
    });

    it('a parked expedition in that place is resumed, never clobbered by a fresh run', async () => {
        const parked = run();
        const { hub, said, enterWith } = square([parked]);
        await enterWith(TINY_WOODS);
        expect(said).toEqual([['story.hub.parked.resume.1']]);
        expect(hub['launchFrozenRun']).toHaveBeenCalledExactlyOnceWith(TINY_WOODS, parked);
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
    });

    it.each([
        ['a fresh Pit run', [], 'startPitRun'],
        ['a parked Pit run', [run({ dungeonId: PIT_ID, id: PIT_ID })], 'pitAdvanceTo'],
    ] as const)('%s waits for a teammate choosing Pit moves, and starts nothing once given up (doc 97 §5.4)', async (_, parked, started) => {
        const { hub, call } = square([...parked]);
        delete hub['launchFrozenPit'];
        delete hub['pitPartyReady'];
        const start = Object.assign(hub['run'], {
            pitAdvanceTo: vi.fn(), rerollFloorContents: vi.fn(), setResume: vi.fn(), owesTrial: () => false, returnToTrial: vi.fn(),
        })[started];
        let answer!: (go: boolean) => void;
        Object.assign(hub, {
            settleFloorBoosts: async () => undefined,
            gatheringLine: { during: async (work: Promise<boolean>) => work },
            pitGate: { cancel: vi.fn(), whenReady: () => new Promise<boolean>(resolve => (answer = resolve)) },
        });
        for (const go of [false, true]) {
            const launched = call('launchPit');
            await vi.waitFor(() => expect(answer).toBeDefined());
            expect(start).not.toHaveBeenCalled();
            answer(go);
            await launched;
            expect(start).toHaveBeenCalledTimes(go ? 1 : 0);
            expect(hub['changeScene']).toHaveBeenCalledTimes(go ? 1 : 0);
            answer = undefined as never;
        }
    });

    it('a region visit walks to that region map, as the gate\'s Visit does, and the entry stops', async () => {
        const { hub, enterWith } = square();
        await enterWith({ kind: 'visit', regionId: VISITABLE.id, sceneKey: VISITABLE.mapSceneKey! });
        expect(hub['transitionToLazy']).toHaveBeenCalledExactlyOnceWith(VISITABLE.mapSceneKey, { from: 'gate' });
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
        expect(hub['resolveFrozenRun']).not.toHaveBeenCalled();
    });

    it('a story run starts as a story run', async () => {
        const { hub, enterWith } = square();
        await enterWith({ kind: 'story-run', runId: RASCAL_CHASE_ID });
        expect(hub['launchStoryRun']).toHaveBeenCalledExactlyOnceWith(RASCAL_CHASE_ID);
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
        expect(hub['resolveFrozenRun']).not.toHaveBeenCalled();
    });

    it('a Join asks the party where its run is, on the gate\'s own join path', async () => {
        const { hub, enterWith } = square();
        const join = vi.spyOn(HubWorldScene.prototype as unknown as { joinPartyRunFromGate: (id: string | null) => Promise<void> }, 'joinPartyRunFromGate')
            .mockResolvedValue(undefined);
        try {
            await enterWith({ kind: 'join-run', dungeonId: TINY_WOODS.id });
            expect(join).toHaveBeenCalledExactlyOnceWith(TINY_WOODS.id);
        } finally {
            join.mockRestore();
        }
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
        // Nothing started, so the square's own entry carries on.
        expect(hub['resolveFrozenRun']).toHaveBeenCalledOnce();
    });

    it('the Pit takes its own path', async () => {
        const { hub, enterWith } = square();
        await enterWith({ id: PIT_ID } as DungeonDef);
        expect(hub['run']['startPitRun']).toHaveBeenCalledOnce();
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
    });

    it('an entry with no handoff takes nothing, and is read per entry', async () => {
        const { hub, call } = square();
        await call('onInit', { setOut: TINY_WOODS });
        await call('onInit', {});
        await call('performHubEntryFlow');
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
        expect(hub['resolveFrozenRun']).toHaveBeenCalledOnce();
    });

    it('the square\'s own gate answers through the same handler', async () => {
        const { hub, call } = square();
        Object.assign(hub, {
            selectOpen: false,
            cutsceneActive: false,
            dialogService: { hasOpenDialogs: () => false },
            worldMap: { isOpen: () => false, openGate: vi.fn(async () => TINY_WOODS) },
            hubMenu: { open: () => false },
            chat: { inputCaptured: () => false },
            gallery: { open: () => false },
            seededAttempts: { prepareToday: vi.fn() },
            progress: { whenLoaded: async () => undefined },
        });
        hub['layoutSeeds']['prepareFresh'] = vi.fn();
        const take = vi.spyOn(HubWorldScene.prototype as unknown as { takeSetOutResult: (d: SetOutResult) => Promise<boolean> }, 'takeSetOutResult');
        try {
            await call('openDungeonSelect', TINY_WOODS.id);
            await vi.waitFor(() => expect(hub['run']['startRun']).toHaveBeenCalledOnce());
            expect(hub['worldMap']['openGate']).toHaveBeenCalledExactlyOnceWith({ focus: TINY_WOODS.id });
            expect(take).toHaveBeenCalledExactlyOnceWith(TINY_WOODS);
        } finally {
            take.mockRestore();
        }
    });
});

describe('setOutIn', () => {
    it('reads each shape the gate closes with', () => {
        expect(setOutIn({ setOut: TINY_WOODS })).toBe(TINY_WOODS);
        expect(setOutIn({ setOut: { id: PIT_ID } })).toEqual({ id: PIT_ID });
        expect(setOutIn({ setOut: { kind: 'visit', regionId: 'r', sceneKey: 'S' } })).toEqual({ kind: 'visit', regionId: 'r', sceneKey: 'S' });
        expect(setOutIn({ setOut: { kind: 'story-run', runId: RASCAL_CHASE_ID } })).toEqual({ kind: 'story-run', runId: RASCAL_CHASE_ID });
        expect(setOutIn({ setOut: { kind: 'join-run', dungeonId: TINY_WOODS.id } })).toEqual({ kind: 'join-run', dungeonId: TINY_WOODS.id });
        expect(setOutIn({ setOut: { kind: 'join-run', dungeonId: null } })).toEqual({ kind: 'join-run', dungeonId: null });
    });

    it('takes nothing that is not one', () => {
        expect(setOutIn(undefined)).toBeNull();
        expect(setOutIn({})).toBeNull();
        expect(setOutIn({ setOut: null })).toBeNull();
        expect(setOutIn({ setOut: [TINY_WOODS] })).toBeNull();
        expect(setOutIn({ setOut: { kind: 'visit', regionId: 'r' } })).toBeNull();
        expect(setOutIn({ setOut: { kind: 'story-run' } })).toBeNull();
        expect(setOutIn({ setOut: { kind: 'join-run' } })).toBeNull();
        expect(setOutIn({ setOut: { kind: 'join-run', dungeonId: 7 } })).toBeNull();
        expect(setOutIn({ setOut: { id: 7 } })).toBeNull();
        // A follow is not a Set Out choice.
        expect(setOutIn({ followRun: { dungeonId: TINY_WOODS.id } })).toBeNull();
    });
});
