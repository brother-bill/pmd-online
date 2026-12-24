/**
 * The packs' house on a camp grows with the home (owner 2026-12-24, w264):
 * the tent, the tiny house from the deed on, then a farmhouse a level, the
 * second with a porch and the third with a wider one. The tent and the tiny
 * house stand in the slots of the old ones (`season-models.config.ts`);
 * these three have slots of their own.
 *
 * World units, measured off the pack's files at half its meters
 * (`tools/season-tiers.mjs`): `size` across the longest side, `halfX` and
 * `halfZ` the ground from its middle, `middle` how high its middle stands.
 */
export interface PackHouse {
    readonly size: number;
    readonly halfX: number;
    readonly halfZ: number;
    readonly middle: number;
    /** Its flue's top, as `CampHouseChimney.top`. */
    readonly flue: readonly [number, number, number];
}

export const PACK_HOUSES: Readonly<Record<string, PackHouse>> = {
    house_farm_1: { size: 2.97, halfX: 1.355, halfZ: 1.485, middle: 1.305, flue: [0, 0.439, -0.41] },
    house_farm_2: { size: 4.01, halfX: 1.675, halfZ: 2.005, middle: 1.46, flue: [0.01, 0.364, -0.434] },
    house_farm_3: { size: 4.49, halfX: 1.99, halfZ: 2.245, middle: 1.603, flue: [0.02, 0.357, -0.432] },
};

/** The first home level each stands for, highest first. */
const FROM_LEVEL = [[4, 'house_farm_3'], [3, 'house_farm_2'], [2, 'house_farm_1']] as const;

/** The house model of a home of this level; undefined while the tent or the tiny house stands. */
export function packHouseFor(level: number): string | undefined {
    return FROM_LEVEL.find(([from]) => level >= from)?.[1];
}
