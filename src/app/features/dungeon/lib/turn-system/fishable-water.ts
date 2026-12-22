import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';
import { isWaterTile, type SecondaryTerrainKind } from './terrain-traversal';

/** The tiles a line reaches: the four orthogonal neighbors, never a diagonal. */
const CAST_OFFSETS: readonly GridPosition[] = [
    DIRECTION_OFFSETS.up,
    DIRECTION_OFFSETS.right,
    DIRECTION_OFFSETS.down,
    DIRECTION_OFFSETS.left,
];

/**
 * Whether there is water to fish in beside `pos` (doc 27 §2.3): one of its
 * four orthogonal neighbors is a secondary tile on a floor whose secondary
 * terrain is water. Lava and chasm floors have none, and the tile stood on
 * does not count.
 *
 * `tileTypeAt` reads the floor's tile type as `DungeonTileData.type` holds it
 * (a `DmaType`, where secondary is 1), not the generator's `TerrainType`,
 * and undefined off the map.
 */
export function waterBeside(
    tileTypeAt: (x: number, y: number) => number | undefined,
    pos: GridPosition,
    secondaryKind: SecondaryTerrainKind,
): boolean {
    return CAST_OFFSETS.some(offset => {
        const type = tileTypeAt(pos.x + offset.x, pos.y + offset.y);
        return type !== undefined && isWaterTile(type, secondaryKind);
    });
}
