import type { ColliderSpec } from '../../../core/scenes/district-kit/district-map';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { packsOn } from '../../../shared/config/pack-switch';
import { CAMP_LAID_SOLIDS, CAMP_WALK_SOLIDS } from '../config/camp-walk-ground.generated';

/**
 * What a walker bumps into on a camp drawn in 3D, in place of the map's own
 * walls: the frozen answer of one rule (`CAMP_WALK`), solid where the camp
 * draws a bank, water, a drop or something over a Pokémon's knee, open
 * everywhere else, plants included (doc 67 §5.4). Undefined off the seven
 * camps, and the map's walls stand as they are. A camp laid out by hand has
 * its own answer, since its rocks, brook and bridge stand elsewhere.
 *
 * Walking only. The yard still refuses its pieces on every wall of the MAP
 * (`blockedYardCells`), and the house's size is still fitted to it.
 */
export function campWalls(terrain: TerrainId): ColliderSpec[] | undefined {
    const table: Partial<Record<TerrainId, (typeof CAMP_WALK_SOLIDS)['forest']>> = packsOn() ? { ...CAMP_WALK_SOLIDS, ...CAMP_LAID_SOLIDS } : CAMP_WALK_SOLIDS;
    const solids = table[terrain];
    return solids?.map(([x, y, w, h]) => ({ kind: 'rect', x, y, w, h }));
}
