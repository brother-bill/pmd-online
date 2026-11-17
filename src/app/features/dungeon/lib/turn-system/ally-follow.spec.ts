import { alliesFrontToBack } from './ally-order';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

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
    return makeContext(entities, ['0,1', '1,1', '2,1', '2,2', '2,3']).context;
}

/** A context over a real EntityGrid so a spec can commit steps between decisions. */
function makeContext(entities: DungeonEntity[], walkableKeys: string[]) {
    const walkable = new Set(walkableKeys);
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => walkable.has(`${pos.x},${pos.y}`);
    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
    } as unknown as TurnEngineContext;
    return { context, grid };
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

/**
 * Followers step FRONT TO BACK (ally-order.ts, owner report 2026-09-22).
 *
 * Each ally decides against the grid as the previous one left it. Processed
 * rear-first, the rear ally sees the front ally still standing on the only
 * tile toward the leader, waits, and a one-tile gap opens that closes next
 * round with a catch-up — every round, on every corridor. Nearest-first, the
 * front ally has vacated that tile by the time the rear one asks.
 */
describe('ally step order — front to back', () => {
    /** One round of ally decisions, each committed before the next decides. */
    function stepRound(allies: DungeonEntity[], context: TurnEngineContext, grid: EntityGrid) {
        const acted: string[] = [];
        for (const ally of allies) {
            const action = EnemyAI.decide(ally, context);
            if (action.type === 'move' && action.targetPosition) {
                grid.moveEntity(ally, { ...ally.position }, action.targetPosition);
            }
            acted.push(`${ally.id}:${action.type}`);
        }
        return acted;
    }

    // Straight corridor y=1, x 0..6. The leader just stepped to (4,1);
    // the party is strung out behind: front at (2,1), rear at (1,1).
    const corridor = ['0,1', '1,1', '2,1', '3,1', '4,1', '5,1', '6,1'];
    function makeParty() {
        const leader = makeEntity('player', { x: 4, y: 1 }, { isPlayer: true });
        // Inserted REAR first — the order the grid would hand back.
        const rear = makeEntity('rear', { x: 1, y: 1 }, { isAlly: true });
        const front = makeEntity('front', { x: 2, y: 1 }, { isAlly: true });
        const { context, grid } = makeContext([leader, rear, front], corridor);
        return { leader, rear, front, context, grid };
    }

    it('orders nearest-to-the-leader first, and keeps grid order on ties', () => {
        const leader = { x: 4, y: 1 };
        const rear = makeEntity('rear', { x: 1, y: 1 }, { isAlly: true });
        const front = makeEntity('front', { x: 2, y: 1 }, { isAlly: true });
        const flankA = makeEntity('flank-a', { x: 3, y: 0 }, { isAlly: true });
        const flankB = makeEntity('flank-b', { x: 3, y: 2 }, { isAlly: true });

        const ordered = alliesFrontToBack([rear, flankB, front, flankA], leader);

        // Both flanks are chebyshev 1; they keep their relative order (stable)
        expect(ordered.map(a => a.id)).toEqual(['flank-b', 'flank-a', 'front', 'rear']);
    });

    it('rear-first (the old grid order) leaves a gap: the rear ally waits on the front one', () => {
        const { rear, front, context, grid } = makeParty();
        const acted = stepRound([rear, front], context, grid);
        expect(acted).toEqual(['rear:wait', 'front:move']);
        expect(front.position).toEqual({ x: 3, y: 1 });
        expect(rear.position).toEqual({ x: 1, y: 1 }); // a tile behind — the catch-up next round
    });

    it('front-first closes the column: both allies step in the same round', () => {
        const { leader, rear, front, context, grid } = makeParty();
        const acted = stepRound(alliesFrontToBack([rear, front], leader.position), context, grid);
        expect(acted).toEqual(['front:move', 'rear:move']);
        expect(front.position).toEqual({ x: 3, y: 1 });
        expect(rear.position).toEqual({ x: 2, y: 1 });
        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('rear');
        expect(grid.getAt({ x: 3, y: 1 })?.id).toBe('front');
    });
});
