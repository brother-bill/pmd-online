import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Movement corners are blocked by either orthogonal wall, never by secondary
 * terrain, occupants or avoided hazards. Destination standability is separate.
 * A wall-phasing mover supplies a predicate that does not block enterable walls.
 */
export function movementCornersClear(
    from: GridPosition,
    to: GridPosition,
    blocksWall: (pos: GridPosition) => boolean,
): boolean {
    if (from.x === to.x || from.y === to.y) return true;
    return !blocksWall({ x: to.x, y: from.y }) && !blocksWall({ x: from.x, y: to.y });
}

/** isWalkable is the context's terrain-only non-wall read, not per-entity standability. */
export function movementWallBlocker(
    entity: DungeonEntity,
    context: TurnEngineContext,
): (pos: GridPosition) => boolean {
    return pos => !context.isWalkable(pos) && !(context.isWalkableFor?.(entity, pos) ?? false);
}
