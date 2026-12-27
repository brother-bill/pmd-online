import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * A stair vote that resolves after the dungeon scene shut down (Sentry
 * PMD-ONLINE 7878969271, live 2026.12.02: "Cannot read properties of
 * undefined (reading 'fadeEffect')", fadeToBlack ← advanceFloor ←
 * performFloorAdvance ← resolveStairsVote).
 *
 * The party session outlives the scene. Leaving the run (or a disconnect
 * back to town) shut the scene down and cleared the vote it had, but the
 * session's `onStairsVote` / `onStairsReady` still pointed at it, so a
 * teammate's vote opened a NEW one there, with a timer, and 30s later that
 * timer tried to fade a camera the shutdown had taken (`cameras.main` is
 * undefined after Phaser's CameraManager shutdown). Now:
 *
 * - the shutdown takes those two listeners off the session;
 * - a vote that resolves on a scene that is not running advances nothing;
 * - a floor advance whose scene shut down during its fade stops after it.
 *
 * Driven through the real vote and advance methods over a hand-built
 * stand-in scene (the `co-op-stairs-downed.spec.ts` way).
 */

const SELF = 'aaa-self';
const TEAMMATE = 'bbb-teammate';
const FLOOR = 3;

type Call = (...args: unknown[]) => unknown;
const call = (scene: object, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

function fakeCamera() {
    let fadeDone: (() => void) | undefined;
    return {
        fadeEffect: { reset: vi.fn() },
        once: vi.fn((_event: string, fn: () => void) => { fadeDone = fn; }),
        fadeOut: vi.fn(),
        finishFade: () => fadeDone?.(),
    };
}

function harness(options: { running: boolean }) {
    const peers = [{ peerId: TEAMMATE, hp: 30, location: 'dungeon' as const }];
    const status = { running: options.running };
    const camera = fakeCamera();
    const cameras: { main: ReturnType<typeof fakeCamera> | undefined } = {
        main: options.running ? camera : undefined,
    };
    const dungeonTurnStore = {
        floorNumber: () => FLOOR,
        addMessage: vi.fn(),
        advanceFloor: vi.fn(),
        resetForNewFloor: vi.fn(),
        setCutsceneActive: vi.fn(),
        endDungeon: vi.fn(),
    };
    const session = {
        selfId: SELF,
        isActive: () => true,
        peers: () => peers,
        peersOnFloor: () => peers,
        signalStairsReady: vi.fn(),
        updateLocalStatus: vi.fn(),
        onStairsVote: undefined as Call | undefined,
        onStairsReady: undefined as Call | undefined,
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => status.running },
        cameras,
        session,
        partyVote: {},
        dungeonTurnStore,
        run: {
            isTutorial: () => false,
            isActive: () => true,
            onBossFloor: () => false,
            stairsLeadToBoss: () => false,
            isPit: () => false,
            floorTileset: () => null,
        },
        battleSfx: { play: vi.fn(async () => undefined) },
        floorSync: { hostCarryEscorts: vi.fn(), reportStairsWait: vi.fn(), stopFloor: vi.fn() },
        playerAdapter: { stats: { hp: 20 } },
        stairsVote: null,
        waitingAtStairs: false,
        unfinishedFloorMissions: () => [],
        pokemonLoader: { beginStretch: () => undefined, loadPokemon: async () => undefined }, freeLeftSprites: () => undefined,
        persistLeader: vi.fn(async () => undefined),
        crashReports: { reportRejection: () => () => undefined },
        captureCarryOver: vi.fn(),
        cleanupTurnSystem: vi.fn(),
        // Never answers: past the teardown is a floor build, not under test
        buildDungeon: vi.fn(() => new Promise<void>(() => undefined)),
        beginFloorEntry: vi.fn(),
    });
    const state = scene as unknown as {
        stairsVote: unknown;
        cleanupTurnSystem: ReturnType<typeof vi.fn>;
        buildDungeon: ReturnType<typeof vi.fn>;
    };
    /** What `onShutdown` and Phaser's own shutdown leave behind. */
    const shutDown = () => {
        status.running = false;
        cameras.main = undefined;
        // onShutdown's own write: this visit is over
        (scene as unknown as { sceneVisit: object }).sceneVisit = {};
    };
    return { scene, state, session, camera, dungeonTurnStore, shutDown };
}

describe('a stair vote that outlives the dungeon scene', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('resolving after shutdown does not throw and does not advance the floor', async () => {
        const { scene, state, dungeonTurnStore } = harness({ running: false });
        state.stairsVote = { floor: FLOOR, ready: new Set([SELF]) };

        await expect(call(scene, 'resolveStairsVote')).resolves.toBeUndefined();

        expect(state.stairsVote).toBeNull();
        expect(state.cleanupTurnSystem).not.toHaveBeenCalled();
        expect(state.buildDungeon).not.toHaveBeenCalled();
        expect(dungeonTurnStore.advanceFloor).not.toHaveBeenCalled();
    });

    it("a teammate's vote delivered to the shut-down scene runs its timer out quietly", async () => {
        const { scene, state, dungeonTurnStore } = harness({ running: false });

        call(scene, 'joinTeammateStairsVote', { floor: FLOOR, secret: 0 }, TEAMMATE);
        // The live sequence: the vote's own timer fires 30s later
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs + 1);

        expect(state.stairsVote).toBeNull();
        expect(state.cleanupTurnSystem).not.toHaveBeenCalled();
        expect(dungeonTurnStore.advanceFloor).not.toHaveBeenCalled();
    });

    it('a shutdown during the fade stops the advance before the teardown', async () => {
        const { scene, state, camera, dungeonTurnStore, shutDown } = harness({ running: true });
        state.stairsVote = { floor: FLOOR, ready: new Set([SELF, TEAMMATE]) };

        const resolving = call(scene, 'resolveStairsVote') as Promise<void>;
        expect(camera.fadeOut).toHaveBeenCalledOnce();
        shutDown();
        camera.finishFade();
        await resolving;

        expect(state.cleanupTurnSystem).not.toHaveBeenCalled();
        expect(state.buildDungeon).not.toHaveBeenCalled();
        expect(dungeonTurnStore.advanceFloor).not.toHaveBeenCalled();
    });

    it('a fade whose completion event never comes ends on its timer, and still stops', async () => {
        const { scene, state, shutDown } = harness({ running: true });
        state.stairsVote = { floor: FLOOR, ready: new Set([SELF, TEAMMATE]) };

        const resolving = call(scene, 'resolveStairsVote') as Promise<void>;
        shutDown();
        await vi.advanceTimersByTimeAsync(BALANCE.floorEntryFadeOutMs + 250);
        await resolving;

        expect(state.cleanupTurnSystem).not.toHaveBeenCalled();
    });

    it('on a live scene the same vote still takes the party down (control)', async () => {
        const { scene, state, camera } = harness({ running: true });
        state.stairsVote = { floor: FLOOR, ready: new Set([SELF, TEAMMATE]) };

        void call(scene, 'resolveStairsVote');
        camera.finishFade();
        await vi.advanceTimersByTimeAsync(0);

        expect(state.cleanupTurnSystem).toHaveBeenCalledWith(true);
        expect(state.buildDungeon).toHaveBeenCalledOnce();
    });
});

describe('the dungeon shutdown and the party session', () => {
    it("takes the scene's stair-vote listeners off the session", () => {
        const { scene, session } = harness({ running: true });
        session.onStairsVote = (payload: unknown, from: unknown) =>
            call(scene, 'joinTeammateStairsVote', payload, from);
        session.onStairsReady = vi.fn();
        const { partyVote } = scene as unknown as { partyVote: { onQuestion?: Call } };
        partyVote.onQuestion = vi.fn();
        Object.assign(scene, {
            dungeonActionService: { setInputGate: vi.fn(), setStairsOffer: vi.fn() },
            fishingSpot: { setHere: vi.fn() },
            storySay: { close: vi.fn() },
            floorEntry: { clear: vi.fn() },
            cutsceneCue: { clear: vi.fn() },
            sys: { events: { off: vi.fn() } },
            events: { off: vi.fn(), on: vi.fn(), once: vi.fn() },
            dungeonLoader: { unload: vi.fn() },
        });

        call(scene, 'onShutdown');

        expect(session.onStairsVote).toBeUndefined();
        expect(session.onStairsReady).toBeUndefined();
        expect(partyVote.onQuestion, 'a teammate’s question about a shortcut').toBeUndefined();
    });
});
