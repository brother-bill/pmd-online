import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonPlayer } from '../dungeon-player/dungeon-player';
import { DungeonPathfinder } from './dungeon-pathfinder';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { movementWallBlocker } from './movement-corners';
import { TurnEngine } from './turn-engine';
import type { SecondaryTerrainKind } from './terrain-traversal';

function entity(id: string, position: GridPosition, speciesName = 'Rattata'): DungeonEntity {
    return {
        id, position, speciesName,
        pokemonId: '0000', direction: 'down',
        stats: createEntityStats(speciesName, 5), moves: ['Tackle'],
        isPlayer: id === 'player', isAlly: id === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' }),
        executeAction: () => Promise.resolve(), destroy: () => undefined,
    };
}

/** Real terrain and movement gates, with no Phaser scene or turn animation. */
function floor(mover: DungeonEntity, tileType: (x: number, y: number) => number,
    secondary: SecondaryTerrainKind = 'water', leaderAt = { x: 4, y: 4 }) {
    const leader = entity('player', leaderAt);
    const grid = new EntityGrid();
    grid.add(leader);
    grid.add(mover);
    const data = { getTileAt: (x: number, y: number) =>
        x >= 0 && y >= 0 && x <= 5 && y <= 5 ? { type: tileType(x, y) } : undefined };
    const engine = new TurnEngine(
        {} as never, grid, data as never, leader as never,
        { getTileStateAt: () => null } as never,
    );
    engine.setSecondaryTerrain(secondary);
    const context = {
        isWalkable: pos => engine.isWalkable(pos),
        isWalkableFor: (e, pos) => engine.isWalkableFor(e, pos),
        canMoveTo: (e, pos) => engine.canMoveTo(e, pos),
        getEntityAt: pos => grid.getAt(pos),
        getEntitiesById: id => grid.getById(id),
    } satisfies Partial<TurnEngineContext> as TurnEngineContext;
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        dataManager: data,
    }) as unknown as DungeonPlayer;
    const playerStep = player as unknown as {
        canMoveToWithDiagonalChecks(x: number, y: number, dx: number, dy: number): boolean;
    };
    return { context, engine, grid, player, playerStep };
}

const checkerboard = (x: number, y: number) => (x + y) % 2 === 0 ? 2 : 1;

describe('shared dungeon movement corners', () => {
    it.each(['water', 'lava', 'chasm'] as const)(
        'a grounded partner follows diagonally through a %s checkerboard', secondary => {
            const ally = entity('ally', { x: 0, y: 0 });
            const { context, grid, playerStep } = floor(ally, checkerboard, secondary);
            for (let n = 1; n <= 3; n++) {
                expect(playerStep.canMoveToWithDiagonalChecks(n - 1, n - 1, 1, 1)).toBe(true);
                const action = EnemyAI.decide(ally, context);
                expect(action.type).toBe('move');
                expect(action.targetPosition).toEqual({ x: n, y: n });
                grid.moveEntity(ally, { ...ally.position }, action.targetPosition!);
            }
            // Adjacent across secondary terrain is close enough to hold station.
            expect(EnemyAI.decide(ally, context).type).toBe('wait');
            expect(context.canMoveTo(ally, { x: 3, y: 2 })).toBe(false);
        },
    );

    it('an enemy pursues through the water checkerboard', () => {
        const enemy = entity('enemy', { x: 1, y: 1 });
        const { context, grid } = floor(enemy, checkerboard, 'water', { x: 5, y: 5 });
        for (let n = 2; n <= 4; n++) {
            const action = EnemyAI.decide(enemy, context);
            expect(action.type).toBe('move');
            expect(action.targetPosition).toEqual({ x: n, y: n });
            grid.moveEntity(enemy, { ...enemy.position }, action.targetPosition!);
        }
    });

    it('player and partner refuse a wall corner and follow via the cardinal opening', () => {
        const ally = entity('ally', { x: 1, y: 1 });
        const { context, playerStep } = floor(ally,
            (x, y) => x === 1 && y === 2 ? 0 : 2, 'water', { x: 2, y: 2 });
        expect(playerStep.canMoveToWithDiagonalChecks(1, 1, 1, 1)).toBe(false);
        expect(context.canMoveTo(ally, { x: 0, y: 2 })).toBe(false);
        expect(EnemyAI.decide(ally, context).targetPosition).toEqual({ x: 2, y: 1 });
    });

    it('cardinal pursuit does not sneak diagonally across a wall when its direct step is occupied', () => {
        const ally = entity('ally', { x: 1, y: 1 });
        const { context, grid } = floor(ally,
            (x, y) => x === 1 && y !== 1 ? 0 : 2, 'water', { x: 4, y: 1 });
        const blocker = entity('blocker', { x: 2, y: 1 });
        blocker.isAlly = true;
        grid.add(blocker);
        expect(EnemyAI.decide(ally, context).type).toBe('wait');
    });

    it('partner pursuit falls back to A* around a wall through secondary-terrain corners', () => {
        const ally = entity('ally', { x: 1, y: 1 });
        const { context } = floor(ally,
            (x, y) => x === 2 && y === 2 ? 0 : checkerboard(x, y));
        const action = EnemyAI.decide(ally, context);
        expect(action.type).toBe('move');
        expect([{ x: 2, y: 0 }, { x: 0, y: 2 }]).toContainEqual(action.targetPosition);
    });

    it('A* uses wall terrain for corners, separately from destination standability', () => {
        const ally = entity('ally', { x: 0, y: 0 });
        const { context } = floor(ally, checkerboard);
        const walkable = (pos: GridPosition) => context.isWalkableFor!(ally, pos);
        expect(DungeonPathfinder.findPath(ally.position, { x: 3, y: 3 }, walkable,
            movementWallBlocker(ally, context))).toEqual([
            { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 },
        ]);
        const walls = floor(ally, (x, y) => (x + y) % 2 === 0 ? 2 : 0).context;
        expect(DungeonPathfinder.findPath(ally.position, { x: 3, y: 3 },
            pos => walls.isWalkableFor!(ally, pos), movementWallBlocker(ally, walls))).toEqual([]);
    });

    it('preserves wall phasing for both player and AI', () => {
        const ghost = entity('ally', { x: 1, y: 1 }, 'Shuppet');
        const { context, player, playerStep } = floor(ghost,
            (x, y) => x === 1 && y === 2 ? 0 : 2);
        player.setTerrainPolicy(() => true);
        expect(playerStep.canMoveToWithDiagonalChecks(1, 1, 1, 1)).toBe(true);
        expect(context.canMoveTo(ghost, { x: 2, y: 2 })).toBe(true);
        expect(EnemyAI.decide(ghost, context).targetPosition).toEqual({ x: 2, y: 2 });
    });
});
