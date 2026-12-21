import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { EnemySpawner, EntityGrid, type EnemyEntity } from '../lib/turn-system';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * A floor torn down while its bodies load (Sentry PMD-ONLINE-AG,
 * 2026-12-06: "Cannot read properties of undefined (reading 'getAt')").
 *
 * `cleanupTurnSystem` sets `entityGrid` to undefined (the stairs, a run
 * ending, a leader switch). The spawners checked the grid once, at the top,
 * and then awaited a load per body: TypeScript keeps that check narrowed
 * across an await, so the next body asked `getAt` of nothing. Each spawner
 * now holds the grid it started on and stops when the scene's is another.
 *
 * Driven through the real prototype methods over a stand-in scene (the
 * `turn-system-build-superseded.spec.ts` way), with a real `EntityGrid`.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string) => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
}

function member(id: string, partySlot: number): PmdRosterEntry {
    return {
        id, species: 'Pikachu', dexNo: 25, level: 12, xp: 0, moves: ['Thunder Shock'], heldItem: null, partySlot,
    } as unknown as PmdRosterEntry;
}

function makeScene(overrides: Record<string, unknown> = {}) {
    const grid = new EntityGrid();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        entityGrid: grid,
        playerAdapter: { position: { x: 4, y: 4 } },
        allyRoster: new Map(),
        allyCarry: new Map(),
        activeMissions: [],
        run: {
            partyRun: () => false,
            isPit: () => false,
            dojoBout: () => null,
        },
        session: { isActive: () => false, peers: () => [] },
        saveService: { getParty: async () => [member('a', 1), member('b', 2)] },
        firstClearCap: null,
        findAdjacentFreeTile: () => ({ x: 5, y: 4 }),
        ...overrides,
    });
    const tearDown = () => Object.assign(scene, { entityGrid: undefined, playerAdapter: undefined });
    return { scene, grid, tearDown, state: scene as { entityGrid?: EntityGrid } };
}

describe('spawners on a floor torn down while bodies load (PMD-ONLINE-AG)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('spawnPartyAllies stops after the body in flight, rather than asking getAt of no grid', async () => {
        const first = deferred<boolean>();
        const spawnAllyEntity = vi.fn(() => first.promise);
        const { scene, tearDown } = makeScene({ spawnAllyEntity });
        // A carried board position makes the loop ask the grid for the second member
        (scene as { allyCarry: Map<string, unknown> }).allyCarry.set('b', { board: { position: { x: 6, y: 6 } } });

        const spawning = method('spawnPartyAllies').call(scene, true) as Promise<void>;
        await vi.waitFor(() => expect(spawnAllyEntity).toHaveBeenCalledOnce());
        tearDown();
        first.resolve(true);

        await expect(spawning).resolves.toBeUndefined();
        expect(spawnAllyEntity).toHaveBeenCalledOnce();
    });

    it('spawnAllyEntity gives up the body when the floor goes during its sprite load', async () => {
        const sprite = deferred<unknown>();
        const loadPokemon = vi.fn(() => sprite.promise);
        const { scene, tearDown, grid } = makeScene({
            pokemonLoader: { loadPokemon },
            appearance: { getLook: async () => ({ ids: [], fit: {} }) },
        });
        const add = vi.spyOn(grid, 'add');

        const spawning = method('spawnAllyEntity').call(scene, member('a', 1), { x: 5, y: 4 }) as Promise<boolean>;
        await vi.waitFor(() => expect(loadPokemon).toHaveBeenCalled());
        tearDown();
        sprite.resolve({});

        await expect(spawning).resolves.toBe(false);
        expect(add).not.toHaveBeenCalled();
    });

    it('spawnEscortClients stops at the next escort once the floor has gone', async () => {
        const sprite = deferred<unknown>();
        const loadPokemon = vi.fn(() => sprite.promise);
        const escort = (id: string) => ({ mission: { id, type: 'escort', client: 'Pikachu', floor: 5 } });
        const { scene, tearDown, grid } = makeScene({
            activeMissions: [escort('m1'), escort('m2')],
            pokemonLoader: { loadPokemon },
            missionFloor: () => 5,
            dungeonTurnStore: { floorNumber: () => 1, addMessage: vi.fn() },
            run: { enemyLevelFor: () => 5 },
        });
        const add = vi.spyOn(grid, 'add');

        const spawning = method('spawnEscortClients').call(scene, 1) as Promise<void>;
        await vi.waitFor(() => expect(loadPokemon).toHaveBeenCalledOnce());
        tearDown();
        sprite.resolve({});

        await expect(spawning).resolves.toBeUndefined();
        expect(loadPokemon).toHaveBeenCalledOnce();
        expect(add).not.toHaveBeenCalled();
    });

    it("spawnTutorialEnemies spawns into the floor's own grid and stops when it goes", async () => {
        const first = deferred<EnemyEntity | null>();
        const spawnEnemyNear = vi.spyOn(EnemySpawner, 'spawnEnemyNear').mockImplementation(() => first.promise);
        const { scene, tearDown, grid, state } = makeScene({
            turnEngine: { setExperienceYieldLevel: vi.fn(), setFloorEntryPickupDisabled: vi.fn() },
            enemyCarry: null,
            tutorialPlan: { enemies: [
                { pos: { x: 1, y: 1 }, species: 'Pikachu', level: 3 },
                { pos: { x: 2, y: 2 }, species: 'Pikachu', level: 3 },
            ] },
        });
        const add = vi.spyOn(grid, 'add').mockReturnValue(true);

        const spawning = method('spawnTutorialEnemies').call(scene, []) as Promise<EnemyEntity[]>;
        await vi.waitFor(() => expect(spawnEnemyNear).toHaveBeenCalledOnce());
        expect(spawnEnemyNear.mock.calls[0][2]).toBe(grid);
        tearDown();
        const body = { id: 'late' } as unknown as EnemyEntity;
        first.resolve(body);

        // The body in flight is handed back (the caller's keepSpawns destroys it)
        await expect(spawning).resolves.toEqual([body]);
        expect(spawnEnemyNear).toHaveBeenCalledOnce();
        expect(add).toHaveBeenCalledWith(body);
        expect(state.entityGrid).toBeUndefined();
    });
});
