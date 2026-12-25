import type { ModelRow } from '../../../../shared/config/model-registry';
import type { CampSeason } from '../../../../shared/config/week-season';
import { layoutBiome, type CampLayout } from '../../config/camp-layout';
import { layoutLook } from '../../config/camp-layout-look.config';
import { CampLayoutLayer } from './camp-3d-layout';
import type { CampSeasonSet } from './camp-3d-season';

/** The registry id of a layout's model. */
export const layoutModelId = (model: string): string => `layout_${model}`;

/** `path` of each of the layout's models, as rows of the camp's registry. */
function layoutRows(layout: CampLayout, path: (model: string) => string): Record<string, ModelRow> {
    return Object.fromEntries([...new Set(layout.pieces.map(piece => piece.m))].map(model => [
        layoutModelId(model), { path: path(model), scale: 1, yOffset: 0, status: 'shipped', tiered: false, frontYaw: 0 } satisfies ModelRow,
    ]));
}

/**
 * `base`, a camp's season, with the camp's layout in place of its scattered
 * bushes, rocks and landmarks: the ground takes the layout's hills and
 * pools, the far wood stays, and every piece stands where it was laid.
 */
export function layoutSeasonSet(
    base: CampSeasonSet, terrain: string, season: CampSeason | null, layout: CampLayout, path: (model: string) => string, made?: (layer: CampLayoutLayer) => void,
): CampSeasonSet {
    const registry = layout.keep ? base.registry : Object.fromEntries(Object.entries(base.registry).map(([id, row]) => [id, /^(scenery|decor)_/.test(id) ? { ...row, status: 'placeholder' as const } : row]));
    return {
        biome: layout.keep ? base.biome : layoutBiome(layoutLook(terrain, season, base.biome), layout),
        registry: { ...registry, ...layoutRows(layout, path) },
        dress: async (foliage, models, uniforms, worn) => {
            await base.dress(foliage, models, uniforms, worn);
            const layer = new CampLayoutLayer(layout, foliage['world'], models, uniforms, season, terrain !== 'cavestop', layoutModelId);
            foliage.group.parent?.add(layer.group);
            made?.(layer);
            const dispose = foliage.dispose.bind(foliage);
            foliage.dispose = () => { layer.dispose(); dispose(); };
            await layer.stand();
            worn?.();
        },
    };
}
