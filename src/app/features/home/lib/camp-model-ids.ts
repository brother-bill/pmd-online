import type { PlotFacts } from '../services/camp-3d-walk.service';
import type { Home3dYardHouse } from '../services/home-3d-overlay.service';
import { flowerSpeciesOf } from '../../../shared/config/flower-genetics';
import { getFurnitureDef, type FurnitureDef } from '../../../shared/config/furniture-registry';
import type { HouseId } from '../../../shared/config/home/house-registry';
import {
    cropModelId,
    flowerModelId,
    hasYardModel,
    houseModelId,
    MODEL_REGISTRY,
    roomModelId,
    yardModelId,
    type ModelRow,
} from '../../../shared/config/model-registry';
import { asCrop, type FlowerLook } from '../../../shared/lib/garden/garden';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';

/** A furniture row by id: the registry's, or a spec's own (`Home3dDefLookup`'s shape). */
export type CampFurnitureLookup = (furnitureId: string) => FurnitureDef | undefined;

/**
 * Which model slots the camp's 3D view asks for, with no three.js:
 * `Camp3dProps` reads it as it builds, and the main chunk reads it to
 * prefetch the camp's models while its 2D plot offers the 3D view
 * (`Camp3dWalkHostComponent`, `ModelPrefetchService`).
 */

/**
 * The model slots the camp asks for its house, in order, the first model
 * that comes standing (owner 2026-11-10: the 3D camp stands a themed house
 * as a model, not its sheet on a plane):
 *
 * 1. the structure the plot stands for the owner (`intended`), even while
 *    the CDN lacks its sheets and the plot draws a stand-in, since a model
 *    needs no sheet: a hero house's `house_h1sNN`, a starter tent's
 *    `house_tent_<starter>`;
 * 2. the structure the plot draws (`structure`): the plain house's model
 *    while the hero house's sheets are not up, or that same hero slot when
 *    they are.
 *
 * Every slot a placeholder or a miss, the camp stands the drawn sheet on
 * its plane. Host and visitor read the same facts (a visitor's
 * `structure` is the host's snapshot), so they ask for the same house.
 */
export function camp3dHouseModelIds(house: Pick<Home3dYardHouse, 'structure' | 'intended'>): string[] {
    const ids = [house.intended, house.structure].filter((id): id is HouseId => id !== undefined).map(houseModelId);
    return [...new Set(ids)];
}

/**
 * The house model that will stand: the first SHIPPED slot of the chain
 * (`camp3dHouseModelIds`), else its first. What the camp prefetches, and
 * whose measured ground the plot's walker collides with
 * (`houseModelFootprintPx`), so the 2D body and the 3D walls agree.
 */
export function camp3dHouseModelId(
    house: Pick<Home3dYardHouse, 'structure' | 'intended'>,
    registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
): string {
    const chain = camp3dHouseModelIds(house);
    return chain.find(id => registry[id]?.status === 'shipped') ?? chain[0];
}

/**
 * Which model slot a yard placement asks for: a flower bed's species at
 * the stage its look shows (`flowerLook().stage`), a crop bed's crop at its
 * rung (`asCrop`), a surface piece on a yard table its own row's (null
 * when it has none), any other standing outdoor row its own; null for a
 * decal.
 */
export function camp3dPieceModelId(item: PlacedItem, flower: FlowerLook | null, defs: CampFurnitureLookup = getFurnitureDef): string | null {
    if (flower) {
        const species = flowerSpeciesOf(item.furnitureId);
        return species ? flowerModelId(species, flower.stage) : null;
    }
    const crop = asCrop(item);
    if (crop) return cropModelId(crop.crop, crop.state.stage);
    const def = defs(item.furnitureId);
    if (!def) return null;
    // A piece on a yard table (a candle) stands as its own model, as it does in a room (`home3dModelSpots`).
    if (def.layer === 'surface') return roomModelId(def.id);
    return hasYardModel(def) ? yardModelId(def.id) : null;
}

/**
 * The model every signpost on the camp stands as: the road sign
 * (`PlotFacts.sign`) and each friend-plot slot's (`PlotFacts.lotSigns`), the
 * crossroads signpost, their one 2D art (`PLOT_SIGN_ART`). One file for
 * every sign; each is a clone of it.
 */
export const CAMP_3D_LOT_SIGN_MODEL = 'sign_crossroads';

/**
 * The slots worth fetching before the camp opens in 3D: the house (the
 * first of `camp3dHouseModelIds` that is shipped), every standing yard piece
 * and crop bed, each once, and the signposts' model when the camp stands a
 * road sign or places a slot sign. A flower bed is left out: the stage it shows needs today's
 * garden day, and the view asks for it itself.
 */
export function camp3dPrefetchModelIds(
    facts: Pick<PlotFacts, 'house' | 'yard' | 'lotSigns'> & Partial<Pick<PlotFacts, 'sign'>>,
    defs: CampFurnitureLookup = getFurnitureDef,
    registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
): string[] {
    const ids = new Set<string>();
    // Only the house that will stand: the first shipped slot of its chain.
    if (facts.house) ids.add(camp3dHouseModelId(facts.house, registry));
    for (const item of facts.yard?.placed ?? []) {
        const id = camp3dPieceModelId(item, null, defs);
        if (id) ids.add(id);
    }
    if (facts.sign || facts.lotSigns?.length) ids.add(CAMP_3D_LOT_SIGN_MODEL);
    return [...ids];
}
