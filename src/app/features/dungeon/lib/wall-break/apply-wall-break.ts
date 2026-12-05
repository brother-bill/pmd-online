import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { Tile } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import type { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import type { DungeonStateManager } from '../dungeon-state';
import type { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { breakWall } from './wall-break';

/** What a wall break touches: the floor's tiles, its renderer and the turn store. */
export interface WallBreakTargets {
    /** The generator's `Tile[][]` the floor was rendered from (mutated in place). */
    tiles: Tile[][];
    renderer: Pick<SimpleDungeonRenderer, 'retileAround'>;
    store: Pick<DungeonTurnStore, 'setTerrainAt'>;
}

/**
 * Break the wall at `at` everywhere it lives, in the order that keeps the
 * three in step: the tiles (`breakWall`), then the renderer's 3x3 retile
 * (which also rewrites the data manager the turn engine, pathfinder and AI
 * read walkability from), then the store's terrain patch (a new array, so
 * the minimap redraws). This is the one call a gameplay caller adds.
 *
 * Returns false, touching nothing, when `at` is not a breakable wall
 * (`canBreakWall`), including a wall already broken.
 */
export function applyWallBreak(targets: WallBreakTargets, at: GridPosition): boolean {
    const affected = breakWall(targets.tiles, at);
    if (affected.length === 0) return false;
    targets.renderer.retileAround(at, targets.tiles);
    targets.store.setTerrainAt(at.x, at.y, targets.tiles[at.x][at.y].terrain_flags.terrain_type);
    return true;
}

/** A party wall break also touches the floor's items: the buried one comes out. */
export interface PartyWallBreakTargets extends WallBreakTargets {
    items: Pick<DungeonStateManager, 'digOutBuriedItem'>;
}

/**
 * A wall a TEAMMATE broke (the ordered `wallBroken`, or a snapshot's broken
 * walls): the same `applyWallBreak` the breaker's own step made, then its
 * buried item dug out onto the ground, the step the breaker's engine took
 * first (`TurnEngine.breakWallUnder`). Returns whether anything changed, so
 * the caller knows to redraw the items.
 *
 * Idempotent, and that is what lets every copy of the event be applied
 * blindly: the breaker's own wall is already ground and already dug, and a
 * second report of one wall finds both done. The dig runs whenever the tile
 * is open ground, not only when this call opened it, and finds nothing when
 * the item is gone: a claim the party settled first (`retireClaimedItem`)
 * took it out of the rock, and the breaker's own dig took it before.
 */
export function applyPartyWallBreak(targets: PartyWallBreakTargets, at: GridPosition): boolean {
    const broke = applyWallBreak(targets, at);
    const tile = targets.tiles[at.x]?.[at.y];
    if (!tile || tile.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL) return broke;
    const dug = targets.items.digOutBuriedItem(at.x, at.y) !== null;
    return broke || dug;
}
