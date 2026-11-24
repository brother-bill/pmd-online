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
 *     further than `offCamp` off the camp's edge. `lawn` is how likely a
 *     point in the open lawn takes it all the same (0 in the Forest: the
 *     Cliff's lichen and the Canyon's straw lie on the open ground), and
 *     `narrow` how much narrower than a leaf each piece lies (0 a leaf, the
 *     Forest's; toward 1 a straw, the Canyon's).
 *   - `fern`: grass ground toward the wood's edge (`band`: the wood
 *     field's rise and fall it grows in).
 *   - `speck`: grass ground in the meadows (`lawnLush`), sparse, out of
 *     the wood; its head `heads`, one of white, yellow and blue. `water`
 *     adds specks by the camp's water (`CampWorld.waters`): `share` how
 *     likely a point at the water's edge takes one, fading out over
 *     `within` world units off it (0 in the Forest; the Spring's white
 *     specks at its pool).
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
        share: 0.05, edge: { from: 0.3, to: 0.62 }, offCamp: 2.5, lawn: 0, narrow: 0,
        size: { min: 0.05, spread: 0.05 },
        colours: [0x8a5a2b, 0xa8742e, 0x6e4a2a, 0xb8893e, 0x7d3f22], ground: 0.25, jitter: 0.2, sway: 0.08,
    },
    fern: {
        share: 0.5, band: { rise: [0.12, 0.38], fall: [0.7, 0.92] },
        size: { min: 0.14, spread: 0.16 },
        tint: [0.78, 0.98, 0.8], jitter: 0.16, sway: 0.9,
    },
    speck: {
        share: 0.35, water: { share: 0, within: 1.5 },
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

/** A range: `min + rng × spread`. */
interface CoverRange { readonly min: number; readonly spread: number }
type Rgb = readonly [number, number, number];

/**
 * What a camp's ground cover looks like: how much of each draw it grows
 * and each kind's levers, `CAMP_GROUND_COVER`'s by default (the Forest's).
 * `draws` is the share of each draw's `count` the camp grows, 1 at most, so
 * no camp passes the cover's triangle budget.
 */
export interface GroundCoverLook {
    readonly draws: { readonly low: number; readonly tall: number };
    readonly clover: {
        readonly share: number; readonly floor: number; readonly patch: { readonly from: number; readonly to: number };
        readonly size: CoverRange; readonly lift: CoverRange; readonly tint: Rgb; readonly jitter: number; readonly sway: number;
    };
    readonly litter: {
        readonly share: number; readonly edge: { readonly from: number; readonly to: number }; readonly offCamp: number; readonly lawn: number; readonly narrow: number;
        readonly size: CoverRange; readonly colours: readonly number[]; readonly ground: number; readonly jitter: number; readonly sway: number;
    };
    readonly fern: {
        readonly share: number; readonly band: { readonly rise: readonly [number, number]; readonly fall: readonly [number, number] };
        readonly size: CoverRange; readonly tint: Rgb; readonly jitter: number; readonly sway: number;
    };
    readonly speck: {
        readonly share: number; readonly water: { readonly share: number; readonly within: number };
        readonly size: CoverRange; readonly lift: CoverRange; readonly heads: readonly number[]; readonly jitter: number; readonly sway: number;
    };
}

/** A camp's own levers over the Forest's: each kind's named levers replace its own, the rest stay. */
export interface GroundCoverLookRow {
    readonly draws?: Partial<GroundCoverLook['draws']>;
    readonly clover?: Partial<GroundCoverLook['clover']>;
    readonly litter?: Partial<GroundCoverLook['litter']>;
    readonly fern?: Partial<GroundCoverLook['fern']>;
    readonly speck?: Partial<GroundCoverLook['speck']>;
}

/** A camp's ground cover: on or not, and its look over the Forest's (`look`, absent the Forest's own). */
export interface CampGroundCoverRow {
    readonly on: boolean;
    readonly look?: GroundCoverLookRow;
}

/**
 * Each camp's row: every camp with a lawn grows it, each in its own look
 * (#4818, pending the owner's review of the pictures). The Snow has no lawn,
 * so no cover (decided at planning).
 */
export const CAMP_GROUND_COVER_ROWS: Readonly<Record<TerrainId, CampGroundCoverRow>> = {
    forest: { on: true },
    // A ledge in the wind: heather specks over the open lawn and dry lichen lying on it; no clover, no ferns.
    cliff: {
        on: true,
        look: {
            draws: { low: 0.5, tall: 1 },
            clover: { share: 0 },
            litter: {
                share: 0.05, lawn: 0.3, size: { min: 0.035, spread: 0.035 },
                colours: [0xa3a37a, 0xbcb48e, 0x8c9270, 0xc8c29c, 0x9a8a62], ground: 0.35, jitter: 0.24,
            },
            fern: { share: 0 },
            speck: { share: 1, heads: [0xb466a8, 0xd88ec4, 0x9a5aa6, 0xe0b0d8], size: { min: 0.014, spread: 0.012 }, lift: { min: 0.05, spread: 0.08 } },
        },
    },
    // A grass hollow in a ring of slate: moss-dark clover in the lawn and small ferns at the foot of the walls; no litter, no specks.
    cavestop: {
        on: true,
        look: {
            draws: { low: 1, tall: 0.6 },
            clover: { tint: [0.6, 0.82, 0.6], jitter: 0.14 },
            litter: { share: 0 },
            fern: { size: { min: 0.07, spread: 0.08 }, tint: [0.62, 0.86, 0.66] },
            speck: { share: 0 },
        },
    },
    snow: { on: false },
    // Dry bunchgrass under a hot sky: straw lying over the open ground and a few yellow specks; no clover, no ferns.
    canyon: {
        on: true,
        look: {
            draws: { low: 0.8, tall: 0.2 },
            clover: { share: 0 },
            litter: {
                share: 0.05, lawn: 0.4, narrow: 0.62, size: { min: 0.06, spread: 0.07 },
                colours: [0xd8c27a, 0xc9a85a, 0xe2d08e, 0xb89a50, 0xcdb06a], ground: 0.2, jitter: 0.2,
            },
            fern: { share: 0 },
            speck: { share: 1, heads: [0xf2d24a, 0xe8b830, 0xf4dc6a] },
        },
    },
    // A cool green strip under the falls: clover in the lawn and white specks along the pool; no litter, no ferns.
    spring: {
        on: true,
        look: {
            draws: { low: 1, tall: 0.15 },
            litter: { share: 0 },
            fern: { share: 0 },
            speck: { share: 0, water: { share: 1, within: 2.5 }, heads: [0xf4f1e6, 0xf8f6f0, 0xeae6d8] },
        },
    },
    // A tended lawn: clover all through it (not only in its short patches) and white daisy specks; no litter, no ferns.
    garden: {
        on: true,
        look: {
            draws: { low: 1, tall: 0.4 },
            clover: { floor: 0.9, tint: [0.9, 1.08, 0.9] },
            litter: { share: 0 },
            fern: { share: 0 },
            speck: { share: 1, heads: [0xf6f4ea, 0xfaf8f2, 0xf3ecc8], size: { min: 0.014, spread: 0.012 } },
        },
    },
};

const rowOf = (id: string) => (CAMP_GROUND_COVER_ROWS as Readonly<Record<string, CampGroundCoverRow | undefined>>)[id];

/** Does this camp grow the ground cover? */
export function campGroundCoverOn(id: string): boolean {
    return rowOf(id)?.on ?? false;
}

/** The Forest's look: `CAMP_GROUND_COVER`'s kinds, both draws whole. */
export const FOREST_GROUND_COVER_LOOK: GroundCoverLook = {
    draws: { low: 1, tall: 1 },
    clover: CAMP_GROUND_COVER.clover,
    litter: CAMP_GROUND_COVER.litter,
    fern: CAMP_GROUND_COVER.fern,
    speck: CAMP_GROUND_COVER.speck,
};

/** A camp's look: its row's levers over the Forest's, one kind at a time. */
export function groundCoverLook(id: string): GroundCoverLook {
    const look = rowOf(id)?.look;
    const base = FOREST_GROUND_COVER_LOOK;
    if (!look) return base;
    return {
        draws: { ...base.draws, ...look.draws },
        clover: { ...base.clover, ...look.clover },
        litter: { ...base.litter, ...look.litter },
        fern: { ...base.fern, ...look.fern },
        speck: { ...base.speck, ...look.speck },
    };
}
