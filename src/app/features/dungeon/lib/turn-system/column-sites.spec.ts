import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { AppEvents, EventBus } from '../../../../shared/events';
import { COLUMN_LIFT_TILES } from '../../../../shared/config/column-vfx.config';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { DungeonStateManager } from '../dungeon-state';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import { EntityGrid } from './entity-grid';
import { ItemUseHandler } from './item-use-handler';
import { TileInteractionHandler } from './tile-interaction-handler';
import { TurnEngine } from './turn-engine';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Columns of light, per SITE (design doc 30 §3.3, ticket A5).
 *
 * `column-vfx.spec.ts` holds the vocabulary and the geometry; this file
 * holds the wiring — that the four column sites inside the turn system
 * actually fire, with the right colour, on the right tile. The remaining
 * sites live in scenes and cutscenes (dungeon entry, the rescue, Lugia and
 * Mewtwo, the hub's two) and a whole scene is not constructible under jsdom;
 * the dungeon-entry column (first entry AND every floor advance) is driven
 * through the scene's own method instead, in
 * `features/dungeon/scenes/floor-advance.spec.ts`.
 */

interface Beam {
    key: string;
    to?: { x: number; y: number };
    from?: { x: number; y: number };
    column?: boolean;
}

/** Capture PLAY_BEAM payloads while `fn` runs. */
async function beamsDuring(fn: () => unknown | Promise<unknown>): Promise<Beam[]> {
    const seen: Beam[] = [];
    const listener = (data: Beam) => void seen.push(data);
    EventBus.on(AppEvents.PLAY_BEAM, listener);
    try {
        await fn();
    } finally {
        EventBus.off(AppEvents.PLAY_BEAM, listener);
    }
    return seen;
}

const STAIRS = { x: 3, y: 1 };

/** A 12×3 corridor floor with a staircase on it. */
function corridorTiles(): Tile[][] {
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
    tiles[STAIRS.x][STAIRS.y].spawn_or_visibility_flags.f_stairs = true;
    tiles[STAIRS.x][STAIRS.y].terrain_flags.f_stairs = true;
    return tiles;
}

describe('A5 — the staircase plays a white departure column', () => {
    it('fires on the tile the party is leaving, before the floor advances', async () => {
        const state = new DungeonStateManager();
        state.processGenerationResult(corridorTiles(), NEUTRAL_LOOT_KEY);
        const store = {
            floorNumber: () => 4,
            addMessage: vi.fn(),
            addToInventory: () => true,
        } as unknown as DungeonTurnStore;
        const handler = new TileInteractionHandler(state, store);

        const order: string[] = [];
        const onBeam = () => void order.push('column');
        const onAdvance = () => void order.push('advance');
        EventBus.on(AppEvents.PLAY_BEAM, onBeam);
        EventBus.on(AppEvents.FLOOR_ADVANCED, onAdvance);
        // The step onto the stairs only asks (#5511); the column plays when
        // they are taken, which is `leaveByStairs` on the answer Proceed.
        const beams = await beamsDuring(() =>
            handler.leaveByStairs(STAIRS, { addMessage: store.addMessage } as unknown as TurnEngineContext),
        );
        EventBus.off(AppEvents.PLAY_BEAM, onBeam);
        EventBus.off(AppEvents.FLOOR_ADVANCED, onAdvance);

        expect(beams).toHaveLength(1);
        expect(beams[0].key).toBe('Column_White');
        expect(beams[0].to).toEqual(STAIRS);
        expect(beams[0].from).toEqual({ x: STAIRS.x, y: STAIRS.y - COLUMN_LIFT_TILES });
        // The floor the party is leaving is the one the column has to play
        // on, and FLOOR_ADVANCED tears that floor down.
        expect(order).toEqual(['column', 'advance']);
    });
});

describe('A5 — the Escape Orb plays a blue one', () => {
    it('fires on the user tile as the run ends', async () => {
        const store = {
            inventory: () => [{ itemKey: 'escape_orb', count: 1 }],
            removeFromInventory: () => undefined,
            setEndReason: vi.fn(),
            restoreBelly: () => undefined,
            terrainData: () => null,
            markExplored: () => undefined,
        } as unknown as DungeonTurnStore;
        const handler = new ItemUseHandler(store);
        const user = {
            id: 'player',
            speciesName: 'Piplup',
            position: { x: 6, y: 2 },
            stats: createEntityStats('Piplup', 5),
            moves: [],
            isPlayer: true,
        } as unknown as DungeonEntity;

        const beams = await beamsDuring(() =>
            handler.useItem('escape_orb', user, {
                addMessage: vi.fn(),
            } as unknown as TurnEngineContext),
        );
        expect(beams.map(b => b.key)).toEqual(['Column_Blue']);
        expect(beams[0].to).toEqual({ x: 6, y: 2 });
    });
});

/** A TurnEngine over an all-floor map — enough for a warp and a recruit. */
function makeEngine() {
    const store = {
        floorNumber: () => 1,
        turnNumber: () => 1,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Piplup', 20),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: true,
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        // Every tile is plain floor, so a warp always finds somewhere to land.
        { getTileAt: () => ({ type: 1 }) } as never,
        playerAdapter as never,
        // No staircase: a warp may land on any open tile (`warpLandingRegion`).
        { getTileStateAt: () => null, isShopTileAt: () => false, getStairLocations: () => [] } as never,
    );
    return { engine, grid, store, playerAdapter };
}

describe('A5 — a warp plays purple at BOTH ends', () => {
    it('marks the tile vanished from and the tile reappeared on', async () => {
        const { engine, grid } = makeEngine();
        const mob = {
            id: 'enemy-1',
            speciesName: 'Zubat',
            pokemonId: '0041',
            position: { x: 4, y: 4 },
            direction: 'down' as const,
            stats: createEntityStats('Zubat', 5),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
        } as unknown as DungeonEntity;
        grid.add(mob);

        const beams = await beamsDuring(() => engine.warpEntity(mob));
        expect(beams.map(b => b.key)).toEqual(['Column_Purple', 'Column_Purple']);
        // Departure first, on the tile it left; arrival second, where it went.
        expect(beams[0].to).toEqual({ x: 4, y: 4 });
        expect(beams[1].to).toEqual(mob.position);
        expect(beams[1].to).not.toEqual({ x: 4, y: 4 });
    });

    it('plays nothing when there is nowhere to warp to', async () => {
        const { engine, grid } = makeEngine();
        // No floor anywhere: findRandomWalkableTile gives up, and a warp that
        // did not happen must not leave two pillars behind.
        (engine as unknown as { dataManager: { getTileAt(): null } }).dataManager = {
            getTileAt: () => null,
        };
        const mob = {
            id: 'enemy-1',
            speciesName: 'Zubat',
            pokemonId: '0041',
            position: { x: 4, y: 4 },
            direction: 'down' as const,
            stats: createEntityStats('Zubat', 5),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
        } as unknown as DungeonEntity;
        grid.add(mob);
        const beams = await beamsDuring(() => engine.warpEntity(mob));
        expect(beams).toEqual([]);
    });
});

describe('A5 — paralysis lands with the GBA bolt on it', () => {
    it('fires wherever the status came from, on the victims tile', async () => {
        const { engine, grid } = makeEngine();
        const victim = {
            id: 'enemy-1',
            speciesName: 'Zubat',
            pokemonId: '0041',
            position: { x: 9, y: 5 },
            direction: 'down' as const,
            stats: createEntityStats('Zubat', 5),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
        } as unknown as DungeonEntity;
        grid.add(victim);

        const beams = await beamsDuring(() =>
            engine.applyStatusToEntity(victim, 'paralysis'),
        );
        expect(beams.map(b => b.key)).toEqual(['Lightning_RSE']);
        expect(beams[0].to).toEqual({ x: 9, y: 5 });
        expect(beams[0].column).toBe(true);
    });

    it('stays quiet for the statuses that arrive without one', async () => {
        const { engine, grid } = makeEngine();
        const victim = {
            id: 'enemy-2',
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { x: 9, y: 5 },
            direction: 'down' as const,
            stats: createEntityStats('Rattata', 5),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
        } as unknown as DungeonEntity;
        grid.add(victim);
        const beams = await beamsDuring(() => engine.applyStatusToEntity(victim, 'burn'));
        expect(beams).toEqual([]);
    });

    it('stays quiet when the status is refused', async () => {
        const { engine, grid } = makeEngine();
        // Electric types are immune to paralysis — a refused status is not
        // an event, and a bolt would say it landed.
        const immune = {
            id: 'enemy-3',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 9, y: 5 },
            direction: 'down' as const,
            stats: createEntityStats('Pikachu', 5),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
        } as unknown as DungeonEntity;
        grid.add(immune);
        const beams = await beamsDuring(() => engine.applyStatusToEntity(immune, 'paralysis'));
        expect(beams).toEqual([]);
    });
});

describe('A5 — a recruit joining plays pink', () => {
    it('fires on the tile the new teammate stood up on', async () => {
        const { engine } = makeEngine();
        const internals = engine as unknown as {
            running: boolean;
            onWildRecruit?: (c: unknown) => Promise<string>;
            tryWildRecruit(candidate: unknown): Promise<void>;
        };
        internals.running = true;
        internals.onWildRecruit = () => Promise.resolve('party');
        // Always under the recruit chance — the roll is not what is on trial.
        setGameplayRng(() => 0);
        try {
            const beams = await beamsDuring(() =>
                internals.tryWildRecruit({
                    species: 'Zubat',
                    level: 5,
                    moves: ['Tackle'],
                    position: { x: 7, y: 3 },
                }),
            );
            expect(beams.map(b => b.key)).toEqual(['Column_Pink']);
            expect(beams[0].to).toEqual({ x: 7, y: 3 });
        } finally {
            resetGameplayRng();
        }
    });

    it('plays nothing when the recruit goes to storage instead', async () => {
        const { engine } = makeEngine();
        const internals = engine as unknown as {
            running: boolean;
            onWildRecruit?: (c: unknown) => Promise<string>;
            tryWildRecruit(candidate: unknown): Promise<void>;
        };
        internals.running = true;
        internals.onWildRecruit = () => Promise.resolve('storage');
        setGameplayRng(() => 0);
        try {
            const beams = await beamsDuring(() =>
                internals.tryWildRecruit({
                    species: 'Zubat',
                    level: 5,
                    moves: ['Tackle'],
                    position: { x: 7, y: 3 },
                }),
            );
            expect(beams).toEqual([]);
        } finally {
            resetGameplayRng();
        }
    });
});
