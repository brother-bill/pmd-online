import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { DungeonStateManager } from '../dungeon-state';
import { TileInteractionHandler } from './tile-interaction-handler';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * "Your mission here isn't done. Leave anyway?" (owner 2026-10-05) — the
 * turn-system half. With a job still open on the floor, stepping onto the
 * exit is a QUESTION: nothing leaves the floor (no FLOOR_ADVANCED, so no
 * party stairs vote either) until the player says so, and staying costs
 * nothing. The scene decides what "open" means (`unfinishedFloorObjectives`,
 * pinned in `run-missions.spec.ts`).
 */

const STAIRS = { x: 3, y: 1 };
const HIDDEN_STAIRS = { x: 8, y: 1 };

function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    for (const { x, y } of [STAIRS, HIDDEN_STAIRS]) {
        tiles[x][y].spawn_or_visibility_flags.f_stairs = true;
        tiles[x][y].terrain_flags.f_stairs = true;
    }
    return tiles;
}

function makeState(): DungeonStateManager {
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY, HIDDEN_STAIRS);
    return state;
}

function makeStore() {
    const store = {
        floorNumber: () => 4,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        addToInventory: () => true,
        // The shop ledger: leaving with unpaid goods commits the theft, so
        // the engine cases carry a ware to see WHEN that happens (only on
        // actually leaving). Empty for the tile handler, whose checkout
        // sheet would otherwise stop the step before it reached the stairs.
        unpaid: [] as unknown[],
        unpaidItems: () => store.unpaid,
        commitShopTheft: vi.fn(() => 100),
    };
    return store;
}

/** Collects FLOOR_ADVANCED for the duration of `run`. */
async function advancesDuring(run: () => unknown): Promise<unknown[]> {
    const advanced: unknown[] = [];
    const onAdvance = (payload: unknown) => void advanced.push(payload);
    EventBus.on(AppEvents.FLOOR_ADVANCED, onAdvance);
    try {
        await run();
    } finally {
        EventBus.off(AppEvents.FLOOR_ADVANCED, onAdvance);
    }
    return advanced;
}

describe('TileInteractionHandler — the exit with a job left open', () => {
    function step(pending: boolean | undefined) {
        const state = makeState();
        const store = makeStore();
        const handler = new TileInteractionHandler(state, store as never);
        let result: ReturnType<TileInteractionHandler['checkTile']> | undefined;
        const context = {
            addMessage: store.addMessage,
            ...(pending === undefined ? {} : { floorMissionPending: () => pending }),
        };
        const advanced = advancesDuring(() => {
            result = handler.checkTile(
                { isPlayer: true, speciesName: 'Piplup' } as never,
                STAIRS,
                context as never,
            );
        });
        return { advanced, result: () => result!, store };
    }

    // The handler never leaves (#5511): every staircase is an offer, and
    // whether a job is still open is read by the ENGINE when it asks, after
    // whatever lay on the stairs was picked up (`stairs-offer.spec.ts`).
    for (const pending of [true, false, undefined]) {
        it(`offers the exit and leaves nothing (pending: ${String(pending)})`, async () => {
            const { advanced, result, store } = step(pending);
            expect(await advanced).toEqual([]);
            expect(result()).toEqual({ type: 'none', stairs: { kind: 'plain', at: STAIRS } });
            expect(store.addMessage.mock.calls.map(call => call[0])).not.toContain(
                'dungeon.log.tile.stairs-found',
            );
        });
    }
});

describe('TurnEngine — "leave anyway?"', () => {
    function makeEngine(pending = true) {
        const state = makeState();
        const store = makeStore();
        const player = {
            id: 'player',
            speciesName: 'Piplup',
            pokemonId: '0393',
            position: { ...STAIRS },
            direction: 'right' as const,
            stats: createEntityStats('Piplup', 10),
            moves: ['Pound'],
            isPlayer: true,
            isAlly: false,
            statuses: [] as { type: string; turnsLeft: number }[],
        };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
            player as never,
            state as never,
        );
        engine.floorMissionPending = () => pending;
        store.unpaid = [{ itemKey: 'oran_berry' }];
        const priv = engine as never as {
            offerLeaveUnfinishedMission(at?: { x: number; y: number }): Promise<boolean>;
            offerHiddenStairs(): Promise<boolean>;
            offerSealedStairs(at?: { x: number; y: number }): Promise<boolean>;
        };
        return { engine, store, priv };
    }

    const loggedKeys = (store: ReturnType<typeof makeStore>) =>
        store.addMessage.mock.calls.map(call => call[0]);

    it('prompts, and "stay" keeps the leader on the floor', async () => {
        const { engine, store, priv } = makeEngine();
        const prompt = vi.fn(async () => false);
        engine.onLeaveUnfinishedMission = prompt;
        let left: boolean | undefined;
        const advanced = await advancesDuring(async () => {
            left = await priv.offerLeaveUnfinishedMission(STAIRS);
        });
        expect(prompt).toHaveBeenCalledOnce();
        expect(left).toBe(false);
        expect(advanced).toEqual([]);
        expect(loggedKeys(store)).toContain('dungeon.log.stairs.mission-stayed');
        // Staying is free: the shop ledger is not settled for a floor you stay on.
        expect(store.commitShopTheft).not.toHaveBeenCalled();
    });

    it('"leave anyway" takes the stairs exactly as a plain step does', async () => {
        const { engine, store, priv } = makeEngine();
        engine.onLeaveUnfinishedMission = async () => true;
        let left: boolean | undefined;
        const advanced = await advancesDuring(async () => {
            left = await priv.offerLeaveUnfinishedMission(STAIRS);
        });
        expect(left).toBe(true);
        expect(advanced).toEqual([{ floor: 5 }]);
        expect(loggedKeys(store)).toContain('dungeon.log.tile.stairs-found');
        expect(store.commitShopTheft).toHaveBeenCalledOnce();
    });

    it('an unwired prompt leaves — the exit is never a trap', async () => {
        const { priv } = makeEngine();
        const advanced = await advancesDuring(() => priv.offerLeaveUnfinishedMission(STAIRS));
        expect(advanced).toEqual([{ floor: 5 }]);
    });

    it('the hidden staircase asks too, after its own offer, and "stay" detours nowhere', async () => {
        const { engine, priv } = makeEngine();
        engine.onHiddenStairs = async () => true;
        const prompt = vi.fn(async () => false);
        engine.onLeaveUnfinishedMission = prompt;
        const taken = vi.fn();
        EventBus.on(AppEvents.HIDDEN_STAIRS_TAKEN, taken);
        const result = await priv.offerHiddenStairs();
        EventBus.off(AppEvents.HIDDEN_STAIRS_TAKEN, taken);
        expect(prompt).toHaveBeenCalledOnce();
        expect(result).toBe(false);
        expect(taken).not.toHaveBeenCalled();
    });

    it('the sealed staircase asks before the Key leaves the bag', async () => {
        const { engine, store, priv } = makeEngine();
        const removeFromInventory = vi.fn(() => 1);
        Object.assign(store, { removeFromInventory });
        engine.onSealedStairs = async () => true;
        engine.onLeaveUnfinishedMission = async () => false;
        expect(await priv.offerSealedStairs({ x: 5, y: 1 })).toBe(false);
        expect(removeFromInventory).not.toHaveBeenCalled();
    });

    it('with nothing pending, the detours never ask', async () => {
        const { engine, priv } = makeEngine(false);
        engine.onHiddenStairs = async () => true;
        const prompt = vi.fn(async () => false);
        engine.onLeaveUnfinishedMission = prompt;
        expect(await priv.offerHiddenStairs()).toBe(true);
        expect(prompt).not.toHaveBeenCalled();
    });
});
