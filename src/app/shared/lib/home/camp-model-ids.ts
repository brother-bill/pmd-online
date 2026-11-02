import type { PlotFacts } from '../../../core/services/home/camp-3d-walk.service';
import { flowerSpeciesOf } from '../../config/flower-genetics';
import { getFurnitureDef, type FurnitureDef } from '../../config/furniture-registry';
import { cropModelId, flowerModelId, hasYardModel, houseModelId, yardModelId } from '../../config/model-registry';
import { asCrop, type FlowerLook } from './garden';
import type { PlacedItem } from './placement';

/** A furniture row by id: the registry's, or a spec's own (`Home3dDefLookup`'s shape). */
export type CampFurnitureLookup = (furnitureId: string) => FurnitureDef | undefined;

/**
 * Which model slots the camp's 3D view asks for, with no three.js:
 * `Camp3dProps` reads it as it builds, and the main chunk reads it to
 * prefetch the camp's models while its 2D plot offers the 3D view
 * (`Camp3dWalkHostComponent`, `ModelPrefetchService`).
 */

/**
 * Which model slot a yard placement asks for: a flower bed's species at
 * the stage its look shows (`flowerLook().stage`), a crop bed's crop at its
 * rung (`asCrop`), any other standing outdoor row its own; null for a decal.
 */
export function camp3dPieceModelId(item: PlacedItem, flower: FlowerLook | null, defs: CampFurnitureLookup = getFurnitureDef): string | null {
    if (flower) {
        const species = flowerSpeciesOf(item.furnitureId);
        return species ? flowerModelId(species, flower.stage) : null;
    }
    const crop = asCrop(item);
    if (crop) return cropModelId(crop.crop, crop.state.stage);
    const def = defs(item.furnitureId);
    return def && hasYardModel(def) ? yardModelId(def.id) : null;
}

/**
 * The slots worth fetching before the camp opens in 3D: the house and every
 * standing yard piece and crop bed, each once. A flower bed is left out: the
 * stage it shows needs today's garden day, and the view asks for it itself.
 */
export function camp3dPrefetchModelIds(facts: Pick<PlotFacts, 'house' | 'yard'>, defs: CampFurnitureLookup = getFurnitureDef): string[] {
    const ids = new Set<string>();
    if (facts.house) ids.add(houseModelId(facts.house.structure));
    for (const item of facts.yard?.placed ?? []) {
        const id = camp3dPieceModelId(item, null, defs);
        if (id) ids.add(id);
    }
    return [...ids];
}
