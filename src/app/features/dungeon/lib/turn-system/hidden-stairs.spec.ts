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
 * The hidden staircase (doc 30 §1.3), runtime half: it is invisible until
 * you are next to it, stepping on it OFFERS the secret room rather than
 * taking it, and declining leaves the run exactly where it was.
 */

const REAL_STAIRS = { x: 3, y: 1 };
const HIDDEN_STAIRS = { x: 8, y: 1 };

/** A 12×3 corridor floor with both staircases on it. */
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
    for (const { x, y } of [REAL_STAIRS, HIDDEN_STAIRS]) {
        tiles[x][y].spawn_or_visibility_flags.f_stairs = true;
        // PIGO's ResolveInvalidSpawns sets this on BOTH staircases — which
        // is exactly why the hidden one has to be identified by coordinate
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
    return {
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
    };
}

describe('DungeonStateManager — telling the two staircases apart', () => {
    it('marks only the generator-named tile hidden, and starts it unseen', () => {
        const stairs = makeState().getStairLocations();
        expect(stairs).toHaveLength(2);
        const real = stairs.find(s => s.x === REAL_STAIRS.x)!;
        const hidden = stairs.find(s => s.x === HIDDEN_STAIRS.x)!;
        expect(real.hidden).toBe(false);
        expect(real.seen).toBe(true);
        expect(hidden.hidden).toBe(true);
        expect(hidden.seen).toBe(false);
    });

    it('without the generation info, every staircase is the real one', () => {
        // The old `!terrain_flags.f_stairs` sniff could never be true, so a
        // regression to it would silently un-hide the secret staircase.
        const state = new DungeonStateManager();
        state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
        expect(state.getStairLocations().every(s => !s.hidden)).toBe(true);
    });

    it('revealHiddenStairs is edge-triggered', () => {
        const state = makeState();
        expect(state.revealHiddenStairs(HIDDEN_STAIRS.x, HIDDEN_STAIRS.y)).toBe(true);
        expect(state.revealHiddenStairs(HIDDEN_STAIRS.x, HIDDEN_STAIRS.y)).toBe(false);
        expect(state.getStairLocations().find(s => s.hidden)!.seen).toBe(true);
        // …and it never fires for the real stairs
        expect(state.revealHiddenStairs(REAL_STAIRS.x, REAL_STAIRS.y)).toBe(false);
    });
});

describe('TileInteractionHandler — stepping onto a staircase', () => {
    function step(at: { x: number; y: number }) {
        const state = makeState();
        const store = makeStore();
        const handler = new TileInteractionHandler(state, store as never);
        const advanced = vi.fn();
        EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
        const result = handler.checkTile(
            { isPlayer: true, speciesName: 'Piplup' } as never,
            at,
            { addMessage: store.addMessage } as never,
        );
        EventBus.off(AppEvents.FLOOR_ADVANCED, advanced);
        return { result, advanced, state };
    }

    it('the real stairs are an offer too: the engine asks Proceed / Cancel (#5511)', () => {
        const { result, advanced } = step(REAL_STAIRS);
        expect(result.stairs).toEqual({ kind: 'plain', at: REAL_STAIRS });
        expect(advanced).not.toHaveBeenCalled();
    });

    it('the hidden staircase asks instead: no FLOOR_ADVANCED', () => {
        const { result, advanced } = step(HIDDEN_STAIRS);
        expect(result.stairs).toEqual({ kind: 'hidden', at: HIDDEN_STAIRS });
        expect(advanced).not.toHaveBeenCalled();
    });

    it('stepping on it reveals it even if the offer is refused', () => {
        const { state } = step(HIDDEN_STAIRS);
        expect(state.getStairLocations().find(s => s.hidden)!.seen).toBe(true);
    });
});

describe('TurnEngine — the hidden-stairs prompt path', () => {
    function makeEngine() {
        const state = makeState();
        const store = makeStore();
        const grid = new EntityGrid();
        const player = {
            id: 'player',
            speciesName: 'Piplup',
            pokemonId: '0393',
            position: { x: 1, y: 1 },
            direction: 'right' as const,
            stats: createEntityStats('Piplup', 10),
            moves: ['Pound'],
            isPlayer: true,
            isAlly: false,
            statuses: [] as { type: string; turnsLeft: number }[],
        };
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
            player as never,
            state as never,
        );
        return {
            engine,
            state,
            store,
            player,
            walkTo: (x: number, y: number) => {
                player.position = { x, y };
                (
                    engine as never as { markTilesAroundPlayer(p: { x: number; y: number }): void }
                ).markTilesAroundPlayer({ x, y });
            },
            offer: () =>
                (engine as never as { offerHiddenStairs(): Promise<boolean> }).offerHiddenStairs(),
        };
    }

    it('stays hidden until the leader is adjacent, then reveals once', () => {
        const { state, walkTo } = makeEngine();
        const revealed = vi.fn();
        EventBus.on(AppEvents.HIDDEN_STAIRS_REVEALED, revealed);

        walkTo(HIDDEN_STAIRS.x - 3, 1);
        expect(state.getStairLocations().find(s => s.hidden)!.seen).toBe(false);
        expect(revealed).not.toHaveBeenCalled();

        walkTo(HIDDEN_STAIRS.x - 1, 1); // chebyshev 1
        expect(state.getStairLocations().find(s => s.hidden)!.seen).toBe(true);
        expect(revealed).toHaveBeenCalledTimes(1);

        walkTo(HIDDEN_STAIRS.x, 1); // still adjacent: no second announcement
        expect(revealed).toHaveBeenCalledTimes(1);
        EventBus.off(AppEvents.HIDDEN_STAIRS_REVEALED, revealed);
    });

    it('keeps an unseen staircase off the minimap and puts a seen one on it', () => {
        const { store, walkTo } = makeEngine();
        walkTo(1, 1);
        let pois = store.setMinimapPois.mock.lastCall![0];
        expect(pois).toHaveLength(1);
        expect(pois[0]).toMatchObject({ x: REAL_STAIRS.x, hidden: false });

        walkTo(HIDDEN_STAIRS.x - 1, 1);
        pois = store.setMinimapPois.mock.lastCall![0];
        expect(pois).toHaveLength(2);
        expect(pois.some((p: { hidden: boolean }) => p.hidden)).toBe(true);
    });

    it('accepting emits HIDDEN_STAIRS_TAKEN for the CURRENT floor', () => {
        const { engine, offer } = makeEngine();
        const taken = vi.fn();
        EventBus.on(AppEvents.HIDDEN_STAIRS_TAKEN, taken);
        engine.onHiddenStairs = async () => true;
        return offer().then(result => {
            EventBus.off(AppEvents.HIDDEN_STAIRS_TAKEN, taken);
            expect(result).toBe(true);
            // Floor 4, not 5: the secret room sits BETWEEN floors
            expect(taken).toHaveBeenCalledWith({ floor: 4 });
        });
    });

    it('declining leaves the run on the floor and fires nothing', async () => {
        const { engine, offer, store } = makeEngine();
        const taken = vi.fn();
        EventBus.on(AppEvents.HIDDEN_STAIRS_TAKEN, taken);
        engine.onHiddenStairs = async () => false;
        expect(await offer()).toBe(false);
        EventBus.off(AppEvents.HIDDEN_STAIRS_TAKEN, taken);
        expect(taken).not.toHaveBeenCalled();
        // First argument only: the engine forwards (key, params) and params
        // is undefined here, which `toHaveBeenCalledWith` would count.
        expect(store.addMessage.mock.calls.map(call => call[0])).toContain(
            'dungeon.log.stairs.hidden-declined',
        );
    });

    it('an unwired scene simply declines — never a detour into nothing', async () => {
        const { offer } = makeEngine();
        expect(await offer()).toBe(false);
    });
});
