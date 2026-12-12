import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { GridPosition } from '../../../../shared/types/grid';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { applyWallBreak } from '../wall-break/apply-wall-break';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { applyIqStatSkills } from './iq-skills';
import { TurnEngine } from './turn-engine';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Absolute Mover allies (owner 2026-12-06): an ally with the skill breaks
 * walls on its way to the leader instead of phasing through them, and a foe
 * beside it inside a wall it cannot hit is a wall to break. The real AI
 * (`EnemyAI.decide`) and the real engine over a real renderer, data manager
 * and floor state; only the store, input and animation are fake.
 */

interface Body {
    id: string;
    species: string;
    at: GridPosition;
    absoluteMover?: boolean;
    enemy?: boolean;
}

function fixture(rows: readonly string[], leaderAt: GridPosition, bodies: Body[]) {
    const tiles = tilesFromRows(rows);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const dataManager = renderer.getDataManager();
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

    let belly = 100;
    let terrain: number[][] | null = tiles.map(column => column.map(t => t.terrain_flags.terrain_type));
    const store = {
        dungeonActive: () => true,
        turnNumber: () => 0,
        belly: () => belly,
        depleteBelly: vi.fn((n: number) => {
            belly = Math.max(0, belly - n);
        }),
        currentWeather: () => null,
        inventory: () => [],
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        markExplored: vi.fn(),
        terrainData: () => terrain,
        setTerrainAt: vi.fn((x: number, y: number, type: number) => {
            terrain = terrain!.map((column, cx) => (cx === x ? column.map((t, cy) => (cy === y ? type : t)) : column));
        }),
        allyTactic: () => 'normal' as const,
        allyTacticFor: () => undefined,
        isAllyMoveOff: () => false,
        addMessage: vi.fn(),
    };

    const body = (spec: { id: string; species: string; at: GridPosition; isPlayer?: boolean; isAlly?: boolean; absoluteMover?: boolean }) => {
        const stats = createEntityStats(spec.species, 20);
        if (spec.absoluteMover) {
            stats.iqSkills = ['Absolute Mover'];
            applyIqStatSkills(stats);
        }
        const entity: DungeonEntity = {
            id: spec.id,
            speciesName: spec.species,
            pokemonId: '0000',
            position: { ...spec.at },
            direction: 'down',
            stats,
            moves: ['Tackle'],
            isPlayer: spec.isPlayer ?? false,
            isAlly: spec.isAlly ?? false,
            statuses: [],
            waitForAction: (context: TurnEngineContext, movementOnly?: boolean) =>
                Promise.resolve(EnemyAI.decide(entity, context, movementOnly)),
            executeAction: (action: EntityAction) => {
                if (action.type === 'move' && action.targetPosition) entity.position = { ...action.targetPosition };
                return Promise.resolve();
            },
            destroy: vi.fn(),
        };
        return entity;
    };

    const leader = body({ id: 'player', species: 'Machop', at: leaderAt, isPlayer: true });
    const grid = new EntityGrid();
    grid.add(leader);
    const byId = new Map<string, DungeonEntity>();
    for (const spec of bodies) {
        const entity = body({ ...spec, isAlly: !spec.enemy });
        grid.add(entity);
        byId.set(spec.id, entity);
    }
    const engine = new TurnEngine(store as never, grid, dataManager, leader as never, state);
    const broken: { at: GridPosition; by: string }[] = [];
    engine.onWallBroken = (at, breaker) => {
        broken.push({ at, by: breaker.id });
        applyWallBreak({ tiles, renderer, store }, at);
    };
    const processEntity = (entity: DungeonEntity) =>
        (engine as unknown as { processEntity(e: DungeonEntity): Promise<void> }).processEntity(entity);

    return {
        tiles,
        engine,
        grid,
        state,
        broken,
        belly: () => belly,
        get: (id: string) => byId.get(id)!,
        decide: (id: string) => EnemyAI.decide(byId.get(id)!, engine),
        processEntity,
    };
}

/** Two rooms with solid rock between them (x = 4) and no way round. */
const SEALED = [
    '#########',
    '#rrr#rrr#',
    '#rrr#rrr#',
    '#rrr#rrr#',
    '#########',
];

/** One room with a single pillar in it: the way round is as short as the way through. */
const PILLAR = [
    '#######',
    '#rrrrr#',
    '#rr#rr#',
    '#rrrrr#',
    '#######',
];

/** A corridor (y = 2) with breakable rock below it, and an unbreakable wall at (5, 3). */
const CORRIDOR = [
    '#########',
    '#########',
    '#.......#',
    '#####U###',
    '#########',
];

describe('Absolute Mover allies break walls on the way to the leader', () => {
    it('with no open route, the ally digs through toward the leader, at no belly cost', async () => {
        const f = fixture(SEALED, { x: 5, y: 2 }, [{ id: 'ally', species: 'Machop', at: { x: 3, y: 2 }, absoluteMover: true }]);
        const ally = f.get('ally');

        expect(f.decide('ally')).toMatchObject({ type: 'move', targetPosition: { x: 4, y: 2 } });
        await f.processEntity(ally);

        expect(ally.position).toEqual({ x: 4, y: 2 });
        expect(f.grid.getAt({ x: 4, y: 2 })?.id).toBe('ally');
        expect(f.broken).toEqual([{ at: { x: 4, y: 2 }, by: 'ally' }]);
        expect(f.tiles[4][2].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(f.engine.isWalkable({ x: 4, y: 2 })).toBe(true);
        expect(f.belly()).toBe(100);
    });

    it('digs out a buried item onto the tile it broke', async () => {
        const f = fixture(SEALED, { x: 5, y: 2 }, [{ id: 'ally', species: 'Machop', at: { x: 3, y: 2 }, absoluteMover: true }]);
        f.state.restoreBuriedItem(4, 2, { itemKey: 'apple', count: 1 });

        await f.processEntity(f.get('ally'));

        expect(f.state.hasBuriedItemAt(4, 2)).toBe(false);
        expect(f.state.getTileStateAt(4, 2)?.hasItem).toMatchObject({ itemKey: 'apple', pickedUp: false });
    });

    it('takes the open way round when it is no longer than the dig allows', async () => {
        const f = fixture(PILLAR, { x: 4, y: 2 }, [{ id: 'ally', species: 'Machop', at: { x: 2, y: 2 }, absoluteMover: true }]);

        const step = f.decide('ally');
        expect(step.type).toBe('move');
        expect(step.targetPosition).not.toEqual({ x: 3, y: 2 });
        await f.processEntity(f.get('ally'));

        expect(f.broken).toEqual([]);
        expect(f.tiles[3][2].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
    });

    it('an ally without the skill stays put behind the rock', async () => {
        const f = fixture(SEALED, { x: 5, y: 2 }, [{ id: 'ally', species: 'Machop', at: { x: 3, y: 2 } }]);
        const ally = f.get('ally');

        expect(f.decide('ally').type).toBe('wait');
        await f.processEntity(ally);

        expect(ally.position).toEqual({ x: 3, y: 2 });
        expect(f.broken).toEqual([]);
    });

    it('the open-route allowance is a balance number', () => {
        expect(BALANCE.allyWallBreakDetourTiles).toBeGreaterThan(0);
    });
});

describe('Absolute Mover allies open the wall a foe stands in', () => {
    it('a Ghost foe in breakable rock beside the ally: the ally breaks that wall, and the foe stays put', async () => {
        const f = fixture(CORRIDOR, { x: 1, y: 2 }, [
            { id: 'ally', species: 'Machop', at: { x: 3, y: 2 }, absoluteMover: true },
            { id: 'ghost', species: 'Gastly', at: { x: 3, y: 3 }, enemy: true },
        ]);
        const ally = f.get('ally');

        expect(f.decide('ally')).toEqual({ type: 'breakWall', direction: 'down', targetPosition: { x: 3, y: 3 } });
        await f.processEntity(ally);

        expect(f.broken).toEqual([{ at: { x: 3, y: 3 }, by: 'ally' }]);
        expect(f.tiles[3][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(ally.position).toEqual({ x: 3, y: 2 });
        expect(f.grid.getAt({ x: 3, y: 3 })?.id).toBe('ghost');
        expect(f.belly()).toBe(100);
        // Next turn the foe is on open ground, and the ally strikes it.
        expect(f.decide('ally').type).toBe('attack');
    });

    it('never at an unbreakable wall', () => {
        const f = fixture(CORRIDOR, { x: 1, y: 2 }, [
            { id: 'ally', species: 'Machop', at: { x: 5, y: 2 }, absoluteMover: true },
            { id: 'ghost', species: 'Gastly', at: { x: 5, y: 3 }, enemy: true },
        ]);

        expect(f.decide('ally').type).not.toBe('breakWall');
    });

    it('never without the skill', () => {
        const f = fixture(CORRIDOR, { x: 1, y: 2 }, [
            { id: 'ally', species: 'Machop', at: { x: 3, y: 2 } },
            { id: 'ghost', species: 'Gastly', at: { x: 3, y: 3 }, enemy: true },
        ]);

        expect(f.decide('ally').type).not.toBe('breakWall');
    });

    it('a foe it can already hit beside it comes first', () => {
        const f = fixture(CORRIDOR, { x: 1, y: 2 }, [
            { id: 'ally', species: 'Machop', at: { x: 3, y: 2 }, absoluteMover: true },
            { id: 'ghost', species: 'Gastly', at: { x: 3, y: 3 }, enemy: true },
            { id: 'rattata', species: 'Rattata', at: { x: 4, y: 2 }, enemy: true },
        ]);

        expect(f.decide('ally').type).toBe('attack');
        expect(f.broken).toEqual([]);
    });
});
