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

/**
 * The tiles an entity's body could occupy, by terrain alone: open ground
 * (`isWalkable`, the context's non-wall read) plus whatever its own
 * traversal opens, which for a Ghost is a wall. An Absolute Mover's is not:
 * it breaks a wall rather than standing in one (`breaksInto`, read by
 * `movementWallBlocker` for its steps), so here a wall is solid to it. Not
 * per-entity standability: a Pokémon that cannot swim still reaches a foe
 * in a pond.
 *
 * It is also what an attack from that entity reaches. EoS's
 * `CanAttackInDirection` (pmdsky-debug, overlay29) refuses a tile that is
 * impassable for the ATTACKER's mobility, so a Pokémon inside a wall hits a
 * Pokémon in the next wall tile when it could walk there itself, and a
 * grounded one never reaches into a wall (owner report 2026-12-04).
 */
export function reachFor(
    entity: DungeonEntity,
    context: TurnEngineContext,
): (pos: GridPosition) => boolean {
    return pos => context.isWalkable(pos) || (context.isWalkableFor?.(entity, pos) ?? false);
}

/**
 * isWalkable is the context's terrain-only non-wall read, not per-entity
 * standability. A wall breaker's corner is cleared by a wall it could break
 * (`breaksInto`), exactly as a phaser's is by one it could enter; only the
 * destination ever breaks.
 */
export function movementWallBlocker(
    entity: DungeonEntity,
    context: TurnEngineContext,
): (pos: GridPosition) => boolean {
    const reach = reachFor(entity, context);
    return pos => !reach(pos) && !(context.breaksInto?.(entity, pos) ?? false);
}
