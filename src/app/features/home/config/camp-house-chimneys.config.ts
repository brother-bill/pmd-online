import { packsOn } from '../../../shared/config/pack-switch';
import { PACK_HOUSES } from './pack-houses.config';

/**
 * Where the flue's top is on a camp house model that has a chimney (the
 * chimney smoke ticket, 2026-11-25). The camp stands the smoke column
 * (`CampChimneySmoke`, `camp-3d-chimney-smoke.ts`, the effects chunk) on the
 * flue of the house the props stand. Only the packs' houses have one: none of
 * the plain tent, house, dome and hut does.
 *
 * `top` is the middle of the flue's opening at its rim, in the model's OWN
 * units: the GLB scene's frame (`models:tiers` exports a unit cube centered
 * on the origin, every tier of a model in the same frame), before the row's
 * `scale`, `yOffset` and `frontYaw`, which the library puts on the scene's
 * node and the smoke reads back through it.
 */
export interface CampHouseChimney {
    /** The flue's top: the middle of its opening at the rim, in the model's own units. */
    readonly top: readonly [number, number, number];
}

/** The packs' house, which stands for all three of the plain ones (`season-models.config.ts`): its brick stack, off `tools/measure-glb.mjs`. */
const PACK_HOUSE: CampHouseChimney = { top: [0.26, 0.45, -0.153] };

/** A house model's chimney, or null for a model with none. */
export function campHouseChimney(modelId: string): CampHouseChimney | null {
    if (packsOn() && /^house_(house|hut|dome)$/.test(modelId)) return PACK_HOUSE;
    return Object.hasOwn(PACK_HOUSES, modelId) ? { top: PACK_HOUSES[modelId].flue } : null;
}
