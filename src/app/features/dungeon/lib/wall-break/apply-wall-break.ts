import type { Tile } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import type { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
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
