import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { movementCornersClear, movementWallBlocker } from './movement-corners';

/**
 * Breaking rock with a move or an item: Rock Smash's wall, the Tunnel
 * Wand's line and an explosion's square. All go through the engine's one
 * break path (`TurnEngineContext.breakWallAt`, ending in `onWallBroken`),
 * so a party floor shares every wall they open the way it shares Absolute
 * Mover's, and the buried item in each wall comes out onto the new ground.
 *
 * None costs Belly, and since #6317 neither does Absolute Mover's dig
 * (`BALANCE.wallBreakBellyCost` is 0): Explorers of Sky charges nothing to
 * break a wall by any means. Rock Smash and the explosions are paid for in
 * PP, and the wand is a rare item that is spent on use.
 */

/** Longer than any floor is wide (`DungeonConfig`'s 56 columns). */
const LONGEST_LINE = 256;

/**
 * The moves that break the wall their user faces once their damage has
 * resolved: Rock Smash (`pmd-canon-ranges.ts`: front, no corners). A terrain
 * effect the dungeon owns, so the list lives here beside the break and not
 * as a by-name branch in the combat resolver (`move-branch-budget.spec.ts`).
 */
export const WALL_SMASHING_MOVES: ReadonlySet<string> = new Set(['Rock Smash']);

/**
 * The tile `entity` faces, when its swing could reach it: a diagonal facing
 * reaches only past two open corners, the rule a front move that does not
 * cut corners (Rock Smash) and a diagonal step both follow.
 */
function facedTile(entity: DungeonEntity, from: GridPosition, context: TurnEngineContext): GridPosition | null {
    const offset = DIRECTION_OFFSETS[entity.direction];
    if (!offset) return null;
    const to = { x: from.x + offset.x, y: from.y + offset.y };
    return movementCornersClear(from, to, movementWallBlocker(entity, context)) ? to : null;
}

/**
 * After a strike of `moveName` has resolved: when it is a wall-smashing move
 * (Rock Smash), the wall tile its user faces breaks, and only that tile.
 * Returns where it broke, or null for any other move, or when the faced tile
 * is not a breakable wall (open ground, a body's tile, an unbreakable,
 * impassable or border wall) or a diagonal corner is in the way.
 */
export function smashFacedWall(
    attacker: DungeonEntity,
    moveName: string,
    context: TurnEngineContext,
): GridPosition | null {
    if (!WALL_SMASHING_MOVES.has(moveName)) return null;
    const at = facedTile(attacker, attacker.position, context);
    if (!at || !context.breakWallAt?.(at, attacker)) return null;
    return at;
}

/**
 * An explosion's blast (doc 83 §3.16, EoS's `TryExplosion`): every
 * breakable wall in the square of `radius` around its user breaks, nearest
 * ring first. No corner rule: the blast is a square, not a swing. Each
 * break is the engine's one path (`breakWallAt`), which refuses open
 * ground and the unbreakable, impassable and border walls, so a boss
 * arena's rock stays whole. Returns the walls it broke.
 */
export function blastWalls(user: DungeonEntity, radius: number, context: TurnEngineContext): GridPosition[] {
    const broken: GridPosition[] = [];
    for (let ring = 1; ring <= radius; ring++) {
        for (let dy = -ring; dy <= ring; dy++) {
            for (let dx = -ring; dx <= ring; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
                const at = { x: user.position.x + dx, y: user.position.y + dy };
                if (context.breakWallAt?.(at, user)) broken.push(at);
            }
        }
    }
    return broken;
}

/**
 * The Tunnel Wand: the straight line of breakable walls its user faces
 * breaks, from the first tile out, and stops at the first tile that is not
 * one (open ground, an unbreakable or impassable wall, the map's border,
 * which is always impassable). A diagonal line also stops where its next
 * step would cut a wall's corner, the walking rule, so it never leaves a
 * tunnel nobody can walk; through solid rock a diagonal opens nothing.
 *
 * Returns the walls it broke, nearest first (empty when there was none to
 * break, and the caller then spends nothing).
 */
export function digTunnel(user: DungeonEntity, context: TurnEngineContext): GridPosition[] {
    const broken: GridPosition[] = [];
    let from = { ...user.position };
    // A broken wall is ground, so a real floor ends the line at its border;
    // the bound only stops a stand-in context that never refuses.
    while (broken.length < LONGEST_LINE) {
        const at = facedTile(user, from, context);
        if (!at || !context.breakWallAt?.(at, user)) break;
        broken.push(at);
        from = at;
    }
    return broken;
}
