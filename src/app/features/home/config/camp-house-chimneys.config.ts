import { packsOn } from '../../../shared/config/pack-switch';
import { PACK_HOUSES } from './pack-houses.config';

/**
 * Which camp house models have a chimney, and where its flue's top is (the
 * chimney smoke ticket, 2026-11-25). The camp stands the smoke column
 * (`CampChimneySmoke`, `camp-3d-chimney-smoke.ts`, the effects chunk) on
 * the flue of the house the props stand, at every tier whose model has one.
 *
 * - **Key**: a house's model id (`houseModelId`, `house_<HouseDef.id>`), a
 *   shipped `MODEL_REGISTRY` row (`camp-house-chimneys.config.spec.ts`).
 *   A model with no chimney has no row, so it stands no smoke.
 * - **`top`**: the middle of the flue's opening at its rim, in the model's
 *   OWN units: the GLB scene's frame (`models:tiers` exports a unit cube
 *   centered on the origin, every tier of a model in the same frame), before
 *   the row's `scale`, `yOffset` and `frontYaw`, which the library puts on
 *   the scene's node and the smoke reads back through it.
 *
 * Found by looking, not by data (no export marks a chimney): every model a
 * camp house can stand as, the plain tent, the 16 starter tents, the plain
 * house, the dome, the hut and the 16 hero houses, each rendered from five
 * sides off its desktop tier on 2026-11-25 (`scripts/survey-house-chimneys.cjs`;
 * `records/handoffs/camp-3d-look/chimneys.md` has the table and the sheets).
 * Its `--top=<id>` reads a flue's top off the vertices. One has a flue:
 *
 * - `house_tent_phanpy`, Phanpy's starter tent (tier 0 for a Phanpy hero):
 *   an open clay pot on the crown, its rim at y 0.396 on the axis, the same
 *   on the phone, desktop and high tiers (read off their vertices).
 *
 * Not chimneys, so no row: the stems, sprouts and leaves on the houses'
 * crowns, the solid flames and crests on the fire starters' houses and
 * tents, the Pikachu and Riolu ears, the Cyndaquil tent's stick and the
 * Pikachu tent's closed pole cap. No house from tier 1 up has one.
 */
export const CAMP_HOUSE_CHIMNEYS = {
    house_tent_phanpy: { top: [0, 0.396, 0] },
} as const satisfies Readonly<Record<string, CampHouseChimney>>;

/** A house model's chimney (`CAMP_HOUSE_CHIMNEYS`). */
export interface CampHouseChimney {
    /** The flue's top: the middle of its opening at the rim, in the model's own units. */
    readonly top: readonly [number, number, number];
}

/** The packs' house, which stands for all three of the plain ones (`season-models.config.ts`): its brick stack, off `tools/measure-glb.mjs`. */
const PACK_HOUSE: CampHouseChimney = { top: [0.26, 0.45, -0.153] };

/** A house model's chimney, or null for a model with none. */
export function campHouseChimney(modelId: string): CampHouseChimney | null {
    if (packsOn() && /^house_(house|hut|dome)$/.test(modelId)) return PACK_HOUSE;
    if (Object.hasOwn(PACK_HOUSES, modelId)) return { top: PACK_HOUSES[modelId].flue };
    const rows: Readonly<Record<string, CampHouseChimney>> = CAMP_HOUSE_CHIMNEYS;
    return Object.prototype.hasOwnProperty.call(rows, modelId) ? rows[modelId] : null;
}
