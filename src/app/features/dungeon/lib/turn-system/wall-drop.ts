import { nearestStandableTile } from '../../../multiplayer/lib/mp-spawn';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Where an item goes when whatever let go of it stands inside a wall (a
 * Ghost phasing through the rock): the wall itself is a tile only another
 * phaser could ever pick it up from.
 */
export interface WallDropRules {
    /** Open floor the leader can walk to. */
    reachable: (pos: GridPosition) => boolean;
    /** A real tile with room for an item: a wall counts, stairs and a tile already holding one do not. */
    holds: (pos: GridPosition) => boolean;
    /** Somebody stands here. */
    taken: (pos: GridPosition) => boolean;
    /** The floor host would take a drop here from this player. */
    inReach: (pos: GridPosition) => boolean;
}

/** Wider than any floor (56 × 32), so the search only ends when the floor does. */
const WHOLE_FLOOR = 56;

/**
 * The nearest reachable floor tile to `from` with room for the item, one
 * nobody stands on first (an item is picked up by stepping onto it). When
 * the walkable floor has no room at all, the nearest tile of any kind that
 * does, the wall included: an item is never lost for want of a good tile.
 * Rings in a fixed scan order (`nearestStandableTile`), so no draw. Null
 * only when nothing on the floor can hold it.
 */
export function wallDropTile(from: GridPosition, rules: WallDropRules): GridPosition | null {
    const wishes: ((pos: GridPosition) => boolean)[] = [
        pos => rules.reachable(pos) && rules.inReach(pos) && !rules.taken(pos),
        pos => rules.reachable(pos) && rules.inReach(pos),
        rules.inReach,
        () => true,
    ];
    for (const wish of wishes) {
        const at = nearestStandableTile(from, (x, y) => rules.holds({ x, y }) && wish({ x, y }), WHOLE_FLOOR);
        if (at) return at;
    }
    return null;
}
