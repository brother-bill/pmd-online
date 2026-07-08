import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, GridPosition, TurnEngineContext } from './entity-types';

/**
 * Ally follow behavior + leader/ally tile swap (party bugs, 2026-07):
 * - EntityGrid.swapEntities must trade tiles without corrupting the grid
 * - A follower diagonally across a corridor corner is NOT adjacent (the
 *   corner-cut rule blocks the step) and must pursue into the vacated tile
 *   instead of waiting a full tile behind the leader.
 */

function makeEntity(
    id: string,
    pos: GridPosition,
    opts: { isPlayer?: boolean; isAlly?: boolean } = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0000',
        position: { ...pos },
        direction: 'down',
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/**
 * Corridor with a 90° corner turn:
 * ```
 * y0  # # # #
 * y1  . . C #      C = corner tile (2,1)
 * y2  # # D #      D = tile below the corner (2,2)
 * y3  # # . #
 * ```
 */
function makeCornerContext(entities: DungeonEntity[]): TurnEngineContext {
    const walkable = new Set(['0,1', '1,1', '2,1', '2,2', '2,3']);
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => walkable.has(`${pos.x},${pos.y}`);
    return {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
    } as unknown as TurnEngineContext;
}

describe('EntityGrid.swapEntities', () => {
    it('trades tiles and keeps the grid lookup consistent', () => {
        const grid = new EntityGrid();
        const player = makeEntity('player', { x: 1, y: 1 }, { isPlayer: true });
        const ally = makeEntity('ally', { x: 2, y: 1 }, { isAlly: true });
        grid.add(player);
        grid.add(ally);

        grid.swapEntities(player, ally);

        expect(player.position).toEqual({ x: 2, y: 1 });
        expect(ally.position).toEqual({ x: 1, y: 1 });
        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('player');
        expect(grid.getAt({ x: 1, y: 1 })?.id).toBe('ally');
    });
});

describe('ally follow at corridor corners', () => {
    it('pursues into the vacated corner tile instead of waiting across the corner', () => {
        // Leader turned the corner: now at (2,2). Follower at (1,1) is
        // chebyshev-1 (diagonal) but the corner-cut rule blocks the step —
        // (1,2) and (2,1)… (1,2) is a wall. It must move, not wait.
        const leader = makeEntity('player', { x: 2, y: 2 }, { isPlayer: true });
        const follower = makeEntity('ally', { x: 1, y: 1 }, { isAlly: true });
        const context = makeCornerContext([leader, follower]);

        const action: EntityAction = EnemyAI.decide(follower, context);

        expect(action.type).toBe('move');
        // The only legal approach is through the corner tile the leader vacated
        expect(action.targetPosition).toEqual({ x: 2, y: 1 });
    });

    it('waits when orthogonally adjacent to the leader', () => {
        const leader = makeEntity('player', { x: 2, y: 2 }, { isPlayer: true });
        const follower = makeEntity('ally', { x: 2, y: 1 }, { isAlly: true });
        const context = makeCornerContext([leader, follower]);

        const action: EntityAction = EnemyAI.decide(follower, context);

        expect(action.type).toBe('wait');
    });
});
