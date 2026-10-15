import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { TurnEngine } from '../../../shared/lib/dungeon/turn-system/turn-engine';
import { EntityGrid } from '../../../shared/lib/dungeon/turn-system/entity-grid';
import { createEntityStats } from '../../../shared/lib/dungeon/turn-system/entity-stats-factory';
import type { EntityAction } from '../../../shared/lib/dungeon/turn-system/entity-types';
import { AppEvents, EventBus } from '../../../shared/events';
import { COLUMN_LIFT_TILES } from '../../../shared/config/column-vfx.config';

/**
 * The floor advance, scene half — what `e2e/tests/floor-advance.spec.ts` and
 * the third case of `e2e/tests/beam-vfx.spec.ts` used to prove on a live
 * Tiny Woods floor.
 *
 * The stairs bug: the teardown between floors (`cleanupTurnSystem`, run on
 * every advance) used to call `TurnEngine.stop()`, which also flips the
 * store's `dungeonActive` to false. The next floor's engine then read a dead
 * run, its `run()` loop exited before the first prompt, and the leader stood
 * on floor 2 `turnLocked` — no movement, no menus. The fix is `halt()`:
 * the loop stops, the RUN does not.
 *
 * Driven with the REAL store and REAL turn engines (only input, animation
 * and rendering are fake, as in `slow-speed-turns.spec.ts`), and the scene's
 * own private teardown through `DungeonScene.prototype[...].call` over a
 * hand-built stand-in — the technique `co-op-revive.spec.ts` and
 * `shop-resume.spec.ts` use, because a real DungeonScene needs a Phaser game.
 */

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
        method
    ].apply(scene, args);

/** A leader whose prompt records the floor it was asked on. */
function makeLeader(floor: () => number, prompted: number[]) {
    let release: ((action: EntityAction) => void) | undefined;
    const leader = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 3, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Charmander', 5),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        /** Set per test: what the prompt does once it has been recorded. */
        onPrompt: undefined as (() => EntityAction | undefined) | undefined,
        waitForAction: () => {
            prompted.push(floor());
            const answer = leader.onPrompt?.();
            if (answer) return Promise.resolve(answer);
            // The player has not pressed anything yet — the prompt stays up
            // until the adapter is torn down, like a real idle leader.
            return new Promise<EntityAction>(resolve => (release = resolve));
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        /** The scene's teardown destroys the adapter; a pending prompt ends. */
        destroy: vi.fn(() => release?.({ type: 'wait' })),
    };
    return leader;
}

function makeEngine(store: DungeonTurnStore, leader: ReturnType<typeof makeLeader>) {
    const grid = new EntityGrid();
    const engine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => null } as never,
        leader as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
        } as never,
    );
    // Scheduling is promise-driven; the pauses are pacing, not behaviour.
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, grid };
}

/** Just enough scene for `cleanupTurnSystem` to run its real body. */
function sceneAround(engine: TurnEngine, grid: EntityGrid, leader: object) {
    const testApi = { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn() };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        turnEngine: engine,
        playerAdapter: leader,
        entityGrid: grid,
        enemies: [],
        testApi,
        session: { isActive: () => false },
        floorSync: { stopFloor: vi.fn(), reportStairsWait: vi.fn() },
        stairsVote: null,
        waitingAtStairs: false,
        ghostSprites: new Map(),
        ghostsLoading: new Set(),
        peerMirrors: new Map(),
        waitMarkers: new Map(),
        ghostStatusRigs: new Map(),
        shopCarpetSprites: [],
        bazaarStallSprites: [],
    });
    return { scene, testApi };
}

describe('floor advance keeps the run alive (the stairs bug)', () => {
    let store: DungeonTurnStore;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    it('retains the boss reader for leader replacement and clears it on actual floor teardown', () => {
        const leader = makeLeader(() => store.floorNumber(), []);
        const floor = makeEngine(store, leader);
        const { scene, testApi } = sceneAround(floor.engine, floor.grid, leader);
        const backdrop = { destroy: vi.fn() };
        scene.bossBackdrop = backdrop;
        call(scene, 'cleanupTurnSystem', false, true);
        expect(scene.bossBackdrop).toBe(backdrop);
        expect(backdrop.destroy).not.toHaveBeenCalled();
        expect(testApi.registerBossArenaAmbienceReader).not.toHaveBeenCalled();
        call(scene, 'cleanupTurnSystem');
        expect(backdrop.destroy).toHaveBeenCalledOnce();
        expect(scene.bossBackdrop).toBeUndefined();
        expect(testApi.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(undefined);
        call(scene, 'cleanupTurnSystem');
        expect(backdrop.destroy).toHaveBeenCalledOnce();
        expect(testApi.registerBossArenaAmbienceReader).toHaveBeenNthCalledWith(2, undefined);
    });

    it("tears floor 1 down without ending the run, and floor 2's engine prompts for input", async () => {
        const prompted: number[] = [];
        const floor = () => store.floorNumber();

        // ── floor 1: the engine is up and the leader is at the prompt ──
        const first = makeLeader(floor, prompted);
        const one = makeEngine(store, first);
        const floorOne = one.engine.run();
        await vi.waitFor(() => expect(prompted).toEqual([1]));

        // ── the stairs: the scene's own teardown, then the store moves on ──
        const { scene, testApi } = sceneAround(one.engine, one.grid, first);
        call(scene, 'cleanupTurnSystem');
        await floorOne;
        expect(first.destroy).toHaveBeenCalled();
        expect(testApi.registerTurnEngine).toHaveBeenCalledWith(undefined);
        expect(testApi.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(undefined);
        // THE regression: tearing a floor down is not ending a run.
        expect(store.dungeonActive()).toBe(true);
        expect(store.endReason()).toBeNull();

        store.advanceFloor();

        // ── floor 2: a fresh engine on the same store must reach the prompt ──
        const second = makeLeader(floor, prompted);
        const two = makeEngine(store, second);
        second.onPrompt = () => {
            two.engine.halt(); // end the spec's loop at the first prompt
            return { type: 'wait' };
        };
        await two.engine.run();

        expect(prompted).toEqual([1, 2]);
        expect(store.floorNumber()).toBe(2);
        expect(store.dungeonActive()).toBe(true);
        expect(store.endReason()).toBeNull();
    });

    it('is exactly what stop() would break — the guard can tell', async () => {
        // The same sequence with the old teardown: the next floor never
        // prompts. Proves the case above is not passing for a reason that
        // has nothing to do with halt vs stop.
        const prompted: number[] = [];
        const floor = () => store.floorNumber();
        const first = makeLeader(floor, prompted);
        const one = makeEngine(store, first);
        const floorOne = one.engine.run();
        await vi.waitFor(() => expect(prompted).toEqual([1]));

        one.engine.stop();
        first.destroy();
        await floorOne;
        store.advanceFloor();

        const second = makeLeader(floor, prompted);
        await makeEngine(store, second).engine.run();

        expect(prompted).toEqual([1]);
        expect(store.dungeonActive()).toBe(false);
    });
});

describe('the party arrives in a white column (doc 30 §3.3, A5)', () => {
    interface Beam {
        key: string;
        from?: { x: number; y: number };
        to?: { x: number; y: number };
        column?: boolean;
    }

    function arrive(leaderTile: { x: number; y: number }, allies: object[] = []) {
        const beams: Beam[] = [];
        const cards: { floor: number }[] = [];
        const onBeam = (b: Beam) => void beams.push(b);
        const onCard = (c: { floor: number }) => void cards.push(c);
        EventBus.on(AppEvents.PLAY_BEAM, onBeam);
        EventBus.on(AppEvents.FLOOR_CARD, onCard);
        try {
            const scene = Object.assign(Object.create(DungeonScene.prototype), {
                player: { currentGridPosition: leaderTile, sprite: undefined },
                entityGrid: { getAllAllies: () => allies },
                run: { dungeon: () => ({ displayName: 'Tiny Woods' }), dojoBout: () => null },
                builtFloorNumber: 2,
                currentMapName: 'Tiny Woods',
            });
            // The ONE beat both ways onto a floor share: the first entry and
            // every staircase after it.
            call(scene, 'announceFloorEntry');
        } finally {
            EventBus.off(AppEvents.PLAY_BEAM, onBeam);
            EventBus.off(AppEvents.FLOOR_CARD, onCard);
        }
        return { beams, cards };
    }

    it('drops a Column_White straight down onto the tile the leader landed on', () => {
        const leader = { x: 7, y: 9 };
        const { beams, cards } = arrive(leader);

        expect(beams).toHaveLength(1);
        const [column] = beams;
        expect(column.key).toBe('Column_White');
        expect(column.column).toBe(true);
        // The shaft drops straight down: same x, and the source is ABOVE…
        expect(column.from!.x).toBe(column.to!.x);
        expect(column.from!.y).toBeLessThan(column.to!.y);
        expect(column.to!.y - column.from!.y).toBe(COLUMN_LIFT_TILES);
        // …and it lands on the tile the party actually arrived on.
        expect(column.to).toEqual(leader);
        // The same beat cards the floor.
        expect(cards).toEqual([expect.objectContaining({ floor: 2 })]);
    });

    it("gives every local ally its own column, and leaves a peer's mirror to its owner", () => {
        const { beams } = arrive({ x: 7, y: 9 }, [
            { id: 'roster-partner', position: { x: 8, y: 9 } },
            { id: 'peer-mirror', position: { x: 6, y: 9 }, isRemotePeer: true },
        ]);
        expect(beams.map(b => b.to)).toEqual([
            { x: 7, y: 9 },
            { x: 8, y: 9 },
        ]);
    });
});
