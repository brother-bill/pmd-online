import * as THREE from 'three';

import type { ModelRow } from '../../../../shared/config/model-registry';
import type { CampSeason } from '../../../../shared/config/week-season';
import { deckAt, layoutBiome, type CampLayout } from '../../config/camp-layout';
import { layoutLook } from '../../config/camp-layout-look.config';
import { campLayoutRow } from '../../config/season-models.config';
import { CampLayoutLayer, type LayoutModels } from './camp-3d-layout';
import type { CampSeasonSet } from './camp-3d-season';

/** The registry id of a layout's model. */
export const layoutModelId = (model: string): string => `layout_${model}`;

/** `path` of each of the layout's models, as rows of the camp's registry. */
function layoutRows(layout: CampLayout, path: (model: string) => string): Record<string, ModelRow> {
    return Object.fromEntries([...new Set(layout.pieces.map(piece => piece.m))].map(model => [
        layoutModelId(model), { path: path(model), scale: 1, yOffset: 0, status: 'shipped', tiered: false, frontYaw: 0 } satisfies ModelRow,
    ]));
}

/** The camps laid out by hand; every other keeps its scattered wood. Each is a chunk of its own. */
const LAYOUTS: Readonly<Record<string, () => Promise<{ readonly default: unknown }>>> = {
    forest: () => import('../../config/camp-layouts/forest.json'),
    cavestop: () => import('../../config/camp-layouts/cavestop.json'),
    cliff: () => import('../../config/camp-layouts/cliff.json'),
};

/** The one file with all of a camp's laid-out models in it. */
const LAYOUT_MODEL = 'camp_layout';

/** `base` with `terrain`'s layout, every model of it out of one file; `base` for a camp without one. */
export async function laidOut(base: CampSeasonSet, terrain: string, season: CampSeason | null): Promise<CampSeasonSet> {
    const load = Object.hasOwn(LAYOUTS, terrain) ? LAYOUTS[terrain] : undefined;
    if (!load) return base;
    const layout = (await load()).default as CampLayout;
    const set = layoutSeasonSet(base, terrain, season, layout, null);
    return { ...set, registry: { ...set.registry, [LAYOUT_MODEL]: campLayoutRow(terrain) } };
}

/** Each model of the layout as its node of the camp's one file; `none` for one it has not. */
function fromOneFile(models: LayoutModels): LayoutModels {
    let file: Promise<THREE.Object3D> | undefined;
    const missing = new THREE.Object3D();
    return {
        load: async (model, none) => {
            const root = await (file ??= models.load(LAYOUT_MODEL, missing));
            root.updateMatrixWorld(true);
            return root.getObjectByName(model) ?? none;
        },
    };
}

/**
 * `base`, a camp's season, with the camp's layout in place of its scattered
 * bushes, rocks and landmarks: the ground takes the layout's hills and
 * pools, the far wood stays, and every piece stands where it was laid. The
 * editor names a `path` for each model; the game (null) has them in one file.
 */
export function layoutSeasonSet(
    base: CampSeasonSet, terrain: string, season: CampSeason | null, layout: CampLayout, path: ((model: string) => string) | null, made?: (layer: CampLayoutLayer) => void,
): CampSeasonSet {
    const registry = layout.keep ? base.registry : Object.fromEntries(Object.entries(base.registry).map(([id, row]) => [id, /^(scenery|decor)_/.test(id) ? { ...row, status: 'placeholder' as const } : row]));
    return {
        biome: layout.keep ? base.biome : layoutBiome(layoutLook(terrain, season, base.biome), layout),
        registry: { ...registry, ...(path ? layoutRows(layout, path) : {}) },
        stepField: layout.keep ? undefined : world => {
            const deck = deckAt(layout, world.heightAt);
            return { ...world.field, toWorld: (px, py) => {
                const at = world.field.toWorld(px, py);
                return { ...at, y: deck(px, py) ?? world.heightAt(at.x, at.z) };
            } };
        },
        dress: async (foliage, models, uniforms, worn) => {
            await base.dress(foliage, models, uniforms, worn);
            const layer = new CampLayoutLayer(layout, foliage['world'], path ? models : fromOneFile(models), uniforms, season, terrain !== 'cavestop', path ? layoutModelId : undefined);
            foliage.group.parent?.add(layer.group);
            made?.(layer);
            // It takes the forest's settings with it, as the season's decorations do (`standDecor`).
            const applyGraphics = foliage.applyGraphics.bind(foliage);
            foliage.applyGraphics = settings => {
                applyGraphics(settings);
                layer.applyGraphics(settings);
            };
            if (foliage['settings']) layer.applyGraphics(foliage['settings']);
            const dispose = foliage.dispose.bind(foliage);
            foliage.dispose = () => { layer.dispose(); dispose(); };
            await layer.stand();
            worn?.();
        },
    };
}
