import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { EnemySpawner, PlayerEntityAdapter, type EnemyEntity } from '../lib/turn-system';
import { canEnterTile, traversalOf } from '../lib/turn-system/terrain-traversal';
import { secondaryTerrainFor } from '../config/secondary-terrain.config';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A floor build whose floor is torn down while it waits (Sentry
 * PMD-ONLINE-2Z, live 2026.12.02: "Cannot read properties of undefined
 * (reading 'stats')" in `initTurnSystem`).
 *
 * `initTurnSystem` awaits loads all through it: the leader's moveset, the
 * allies, the enemy pool, the spawns' sprites, the missions, the reveal, the
 * boss intro. Any of them can hand the scene to `cleanupTurnSystem` (a run
 * ending, a leader switch, the stairs), which clears `playerAdapter`,
 * `turnEngine` and `entityGrid`. The build used to go on reading
 * `this.playerAdapter` after those waits, so it read the stats of nobody.
 * The leader's terrain rule did the same from a closure: the leader's BODY
 * outlives the teardown, and a step tried in that gap asked
 * `this.playerAdapter!.stats` of an adapter that was gone.
 *
 * The build now holds its own leader and stops once a teardown or a newer
 * build has taken the scene over; the newer build starts the floor.
 *
 * Driven through the real `initTurnSystem` over a hand-built stand-in
 * scene (the `roster-coat.spec.ts` way), the real `PlayerEntityAdapter`,
 * `EntityGrid` and `TurnEngine`. The teardown is the three writes of
 * `cleanupTurnSystem` the build reads back; the sweep of sprites around
 * them is not what is under test here.
 */
type Call = (...args: unknown[]) => unknown;
const initTurnSystem = (DungeonScene.prototype as unknown as Record<string, Call>)['initTurnSystem'];

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
}

function leader(moves: string[]): PmdRosterEntry {
    return {
        id: 'r1', species: 'Pikachu', dexNo: 25, level: 12, xp: 0, moves, heldItem: null, partySlot: 0,
    } as unknown as PmdRosterEntry;
}

interface SceneState {
    playerAdapter?: PlayerEntityAdapter;
    turnEngine?: unknown;
    entityGrid?: unknown;
}

function makeScene(leaderEntry: PmdRosterEntry | undefined) {
    let terrainPolicy: ((tileType: number) => boolean) | undefined;
    const spawnPartyAllies = vi.fn(async () => undefined);
    const player = {
        currentGridPosition: { x: 4, y: 4 },
        defaultMoveName: 'Tackle',
        setTerrainPolicy: (policy: (tileType: number) => boolean) => { terrainPolicy = policy; },
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        player,
        leaderEntry,
        currentPokemonId: '0025',
        leaderMega: undefined,
        appearance: { bind: async () => () => undefined },
        // No hatched Egg binds an item (the bag hook, doc 88 §3).
        carriedEgg: { itemBindings: async () => [] },
        session: { updateLocalStatus: vi.fn(), isActive: () => false },
        run: {
            isActive: () => false,
            onBossFloor: () => false,
            dungeon: () => undefined,
            floorTileset: () => null,
            dojoBout: () => null,
            enemyLevelFor: () => 5,
            restedBellyBonus: () => 0, expLadderScale: () => 0.4, expCatchUp: () => undefined,
            cafeMealOn: () => null,
            isTutorial: () => false,
            isPit: () => false,
            isDojo: () => false,
        },
        dungeonActionService: {},
        dungeonTurnStore: { floorNumber: () => 2, maxBellyRaise: () => 0 },
        dungeonState: {},
        dungeonRenderer: { getDataManager: () => ({}) },
        dungeonGenerationResult: { generationSteps: [{ dungeon_data: { list_tiles: [] } }] },
        allyCarry: new Map(),
        enemies: [],
        testApi: { registerTurnEngine: vi.fn() },
        applyHeldBonuses: vi.fn(),
        partySpawnReservation: () => undefined,
        spawnPartyAllies,
    });
    /** What `cleanupTurnSystem` does to the three fields the build reads back. */
    const tearDown = () => {
        Object.assign(scene, { playerAdapter: undefined, turnEngine: undefined, entityGrid: undefined });
    };
    const state = scene as SceneState;
    return {
        scene,
        state,
        tearDown,
        spawnPartyAllies,
        terrainPolicy: () => terrainPolicy,
        build: () => initTurnSystem.call(scene, 4, 4, false) as Promise<void>,
    };
}

describe('a floor build torn down while it waits (PMD-ONLINE-2Z)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('stops quietly when the floor goes during the leader moveset load', async () => {
        const moveset = deferred<void>();
        vi.spyOn(PlayerEntityAdapter.prototype, 'initMoves').mockImplementation(() => moveset.promise);
        // No roster row for the leader (a free-roam floor): its moves load
        const { state, tearDown, spawnPartyAllies, build } = makeScene(undefined);

        const building = build();
        await vi.waitFor(() => expect(state.playerAdapter).toBeInstanceOf(PlayerEntityAdapter));
        tearDown();
        moveset.resolve();

        await expect(building).resolves.toBeUndefined();
        // Nothing of the gone floor is stood back up
        expect(spawnPartyAllies).not.toHaveBeenCalled();
        expect(state.playerAdapter).toBeUndefined();
        expect(state.turnEngine).toBeUndefined();
    });

    it('leaves a newer build alone when one took over during that load', async () => {
        const moveset = deferred<void>();
        vi.spyOn(PlayerEntityAdapter.prototype, 'initMoves').mockImplementation(() => moveset.promise);
        const { state, spawnPartyAllies, build } = makeScene(undefined);

        const building = build();
        await vi.waitFor(() => expect(state.playerAdapter).toBeInstanceOf(PlayerEntityAdapter));
        const stale = state.playerAdapter!;
        // The newer build (a leader switch's) has its own leader by now
        const newer = { stats: { iq: 7 } } as unknown as PlayerEntityAdapter;
        state.playerAdapter = newer;
        moveset.resolve();

        await expect(building).resolves.toBeUndefined();
        expect(state.playerAdapter).toBe(newer);
        expect((newer as unknown as { stats: { iq: number } }).stats.iq).toBe(7);
        expect(stale.stats.iq).toBeUndefined();
        expect(spawnPartyAllies).not.toHaveBeenCalled();
    });

    it('stops at the spawns when the floor goes while their sprites load', async () => {
        const spawns = deferred<EnemyEntity[]>();
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockImplementation(() => spawns.promise);
        const { state, tearDown, spawnPartyAllies, build } = makeScene(leader(['Thunder Shock']));

        const building = build();
        await vi.waitFor(() => expect(EnemySpawner.spawnEnemies).toHaveBeenCalled());
        expect(spawnPartyAllies).toHaveBeenCalledOnce();
        tearDown();
        // The next floor's build has its own enemies by the time these land
        const nextFloors = [{ id: 'next' }];
        (state as { enemies?: unknown }).enemies = nextFloors;
        const late = { id: 'late', destroy: vi.fn() } as unknown as EnemyEntity;
        spawns.resolve([late]);

        await expect(building).resolves.toBeUndefined();
        expect(state.turnEngine).toBeUndefined();
        // No teardown knows the late body, so the build takes it down itself
        expect(late.destroy).toHaveBeenCalledOnce();
        expect((state as { enemies?: unknown }).enemies).toBe(nextFloors);
    });

    it("the leader's terrain rule still answers after the teardown, from that build's leader", async () => {
        const spawns = deferred<EnemyEntity[]>();
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockImplementation(() => spawns.promise);
        const { state, tearDown, terrainPolicy, build } = makeScene(leader(['Thunder Shock']));

        const building = build();
        await vi.waitFor(() => expect(terrainPolicy()).toBeTypeOf('function'));
        const adapter = state.playerAdapter!;
        tearDown();

        // A step tried with no leader on the board: the body is still there
        const policy = terrainPolicy()!;
        for (const tile of [0, 1, 2]) {
            expect(() => policy(tile)).not.toThrow();
            expect(policy(tile)).toBe(canEnterTile(tile, traversalOf(adapter.stats), secondaryTerrainFor(null)));
        }

        spawns.resolve([]);
        await building;
    });
});
