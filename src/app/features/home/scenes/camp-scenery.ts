import type { TerrainId } from '../../../shared/config/terrain-registry';
import type { DistrictMapData } from '../../../core/scenes/district-kit/district-map';

/** Spring's exported strip is a partial atlas, not a stack of region-sized
 * frames. Keep the complete still painting and dress its grassy banks with
 * the existing flower strips instead. PlotScene applies the yard exclusion
 * to these too, so even a larger build area remains entirely the owner's.
 * This view never changes the map's collisions, anchors or build footprint.
 */
export function campScenery(terrain: TerrainId, map: DistrictMapData): Pick<DistrictMapData, 'animLayers' | 'decorations'> {
    if (terrain !== 'spring') return map;
    return {
        animLayers: [],
        decorations: [
            ...map.decorations,
            { name: 'Flowers_Town_1', x: 180, y: 300, props: {} },
            { name: 'Flowers_Town_1', x: 420, y: 300, props: {} },
        ],
    };
}
