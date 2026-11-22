/**
 * Crop beds (design doc 58 §4.2, item 4) — DATA.
 *
 * A crop is a garden bed that grows an ITEM instead of a flower. It extends
 * the garden (`shared/lib/garden/garden.ts`) rather than copying it: a crop
 * rides the flower's placement state (`genes: '000'`, a stage, the water and
 * birth stamps), climbs the same ladder on the same day roll, and is told
 * apart only by its row. So the crop comes from the ROW here, the way a
 * flower's species comes from its bed in `FLOWER_SPECIES_ROW`.
 *
 * What a crop is NOT, by design: it never breeds, never wilts and never turns
 * to weeds — a dry crop just waits. The rules are `garden.ts`'s; this table
 * only names the rows.
 *
 * One row today. More crops (Max Reviver, Oran Berry, Apple) are doc 58 §5's
 * parked idea, each one a row here plus its yield in
 * `BALANCE.homeCrops`; the daily harvest cap is per plot, so a new crop
 * shares it.
 */

export interface CropDef {
    /** The furniture row the crop is planted as (`furniture-registry.ts`). */
    bedId: string;
    /** The item a ripe bed pays when harvested (`item-registry.ts`). */
    itemId: string;
    /**
     * Hours of server time from planting to ripe (#4607). Absent is
     * `BALANCE.gardenGrowth.growHours` (24).
     */
    growHours?: number;
}

export type CropId = 'reviver';

export const CROPS: Record<CropId, CropDef> = {
    // 48 hours, not the flowers' 24: a Reviver Seed is a combat item (doc
    // 58 §4.2), and under the old rule a bed took three watered days. At 24
    // hours one bed would fill the plot's whole daily harvest cap alone.
    reviver: { bedId: 'crop_bed_reviver', itemId: 'reviver_seed', growHours: 48 },
};

const CROP_BY_BED: ReadonlyMap<string, CropId> = new Map(
    (Object.keys(CROPS) as CropId[]).map(id => [CROPS[id].bedId, id]),
);

/** The crop a placed row grows, or undefined if it is not a crop bed. */
export function cropOf(furnitureId: string): CropId | undefined {
    return CROP_BY_BED.get(furnitureId);
}
