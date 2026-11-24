import type { TerrainId } from '../../../shared/config/terrain-registry';

/**
 * The shader ground cover that grows with the blade lawn
 * (`camp-3d-ground-cover.ts`, #4818, owner: "we should have more shader
 * like foliage to go with the grass"): clover rosettes, small fern fronds,
 * wildflower specks and leaf litter, built in the vertex shader on the
 * blades' patched Lambert, so the lights, fog, shadow map, time of day,
 * back-light, field wind and distance fade are the blades' own.
 *
 * - **Two draws.** Each is one `InstancedBufferGeometry` of leaf cards
 *   (`leaves` cards of `rows` rows, `2 × (rows − 1)` triangles a card),
 *   and each instance's `aKind` picks what the cards make: `low` is the
 *   clover and the litter (three cards), `tall` the ferns and the specks
 *   (five: a fern's fronds, or a speck's stem and four petals).
 * - **How many.** `count` of each draw at full density (Ultra); a setting
 *   draws the first `foliageDensity` share of each from `fromDensity` up
 *   (the lawn's, so Medium, High and Ultra), and none below it, nor fetches
 *   the chunk (Low and the software row). Its triangles are its own
 *   budget, `triangleBudget` × the density at most, paid from the wild
 *   flowers' (`CAMP_3D.wildFlowers.triangleBudget`), which the flowers
 *   ticket lowers.
 * - **Where.** Off the lawn's ground reading (`CampBladeGround`), on the
 *   camp and `falloff` round it, clear of every keep-out. `wood` is the
 *   tree bank (`CampWorld.onBank`) and the ground past `wood.from` off the
 *   camp's edge, where the trees stand, read on a grid of `wood.step`
 *   and blurred over `wood.reach`: 0 deep in the lawn, about a half at
 *   the wood's edge, 1 inside it. Each kind's `share` is how likely a
 *   point it may grow on takes it.
 *   - `clover`: grass ground where the lawn's patches are short: its
 *     share fills in as the lawn's patch noise (`lawnNoiseAt`, the one
 *     `lawnPatch` reads) falls over `patch`, toward the short lawn's end,
 *     and keeps `floor` of it elsewhere; out of the wood. The range is
 *     wider than `lawnPatch`'s own short patches, which the Forest camp's
 *     walked lawn hardly reaches (its noise runs about -0.2 to 0.4).
 *   - `litter`: on the tree bank and the wood's floor, and on grass ground
 *     at its edge (`edge`: the wood field's range it thins over), no
 *     further than `offCamp` off the camp's edge.
 *   - `fern`: grass ground toward the wood's edge (`band`: the wood
 *     field's rise and fall it grows in).
 *   - `speck`: grass ground in the meadows (`lawnLush`), sparse, out of
 *     the wood; its head `heads`, one of white, yellow and blue.
 * - **Shape.** World units: `size` the leaf or frond (min, spread),
 *   `lift` a clover's stalk or a speck's stem; `sway` each kind's wind
 *   weight on the blades' scale (`CAMP_3D.blades.sway`, the field wind
 *   `CAMP_3D.blades.wind`; Reduce Motion's `uWind` 0 holds them still).
 * - **Colour.** The ground's grass colour under each plant times `tint`
 *   (r, g, b factors), jittered by `jitter` (lightness, ±half); the litter
 *   takes `colours` instead, toward the ground's by `ground`.
 */
export const CAMP_GROUND_COVER = {
    fromDensity: 0.5,
    triangleBudget: 200_000,
    low: { count: 10_000, leaves: 3, rows: 3 },
    tall: { count: 2_600, leaves: 5, rows: 4 },
    falloff: { from: 1, to: 6 },
    wood: { from: 0.6, step: 0.5, reach: 1.5 },
    /** How far a plant's root sits under the drawn ground. */
    sink: 0.005,
    clover: {
        share: 1, floor: 0.25, patch: { from: 0.15, to: -0.15 },
        size: { min: 0.035, spread: 0.03 }, lift: { min: 0.025, spread: 0.035 },
        tint: [0.86, 1.06, 0.92], jitter: 0.18, sway: 0.25,
    },
    litter: {
        share: 0.05, edge: { from: 0.3, to: 0.62 }, offCamp: 2.5,
        size: { min: 0.05, spread: 0.05 },
        colours: [0x8a5a2b, 0xa8742e, 0x6e4a2a, 0xb8893e, 0x7d3f22], ground: 0.25, jitter: 0.2, sway: 0.08,
    },
    fern: {
        share: 0.5, band: { rise: [0.12, 0.38], fall: [0.7, 0.92] },
        size: { min: 0.14, spread: 0.16 },
        tint: [0.78, 0.98, 0.8], jitter: 0.16, sway: 0.9,
    },
    speck: {
        share: 0.35,
        size: { min: 0.012, spread: 0.012 }, lift: { min: 0.09, spread: 0.12 },
        heads: [0xf4f1e6, 0xf2d24a, 0x6f8fe0], jitter: 0.12, sway: 1.2,
    },
} as const;

/** The most a size or a lift byte holds, world units: each kind's top of range fits under it. */
export const GROUND_COVER_MAX_SIZE = 0.32;
export const GROUND_COVER_MAX_LIFT = 0.22;

/**
 * What the ground cover adds to `CAMP_3D.drawBudget` where it grows (the
 * Forest's case, `camp-3d-scene.spec.ts`, held EXACTLY): its two draws in
 * the main pass at Full; none casts the sun's shadow and GTAO sees none.
 * Light draws none and fetches nothing.
 */
export const groundCoverDrawBudget = {
    full: { main: 2, shadow: 0, ao: 0 },
    light: { main: 0, shadow: 0, ao: 0 },
} as const;

/** A camp's ground cover: on or not. Its numbers are `CAMP_GROUND_COVER`'s for now; a camp's own go here. */
export interface CampGroundCoverRow {
    readonly on: boolean;
}

/** Each camp's row: only the Forest's is on until the owner approves the look. */
export const CAMP_GROUND_COVER_ROWS: Readonly<Record<TerrainId, CampGroundCoverRow>> = {
    forest: { on: true },
    cliff: { on: false },
    cavestop: { on: false },
    snow: { on: false },
    canyon: { on: false },
    spring: { on: false },
    garden: { on: false },
};

/** Does this camp grow the ground cover? */
export function campGroundCoverOn(id: string): boolean {
    return (CAMP_GROUND_COVER_ROWS as Readonly<Record<string, CampGroundCoverRow | undefined>>)[id]?.on ?? false;
}
