import type { LavaClip, LavaProposalOptions, LavaRgb, LavaTrace } from './lava-proposal';

/**
 * How the three Volcanoes friend areas' lava was traced (parent #4613):
 * `proposeLava` over each native painting with these options gives exactly
 * the `lava` array its sidecar ships (`public/zone-ambience/<slug>.json`),
 * which `zone-volcano-lava.spec.ts` holds. To re-trace after an art or
 * contract change, run the proposal with these options and copy its `lava`.
 * Every color is an exact palette entry of the painting, read off it.
 */

// Volcanic Pit: a lava sea with six falls into it, Groudon's dais in the middle.
/** The falls' yellows, top to splash. */
const PIT_FALL: readonly LavaRgb[] = [
    [224, 152, 0], [224, 168, 0], [216, 128, 0], [224, 144, 0], [224, 136, 0], [224, 160, 0], [208, 120, 0], [216, 144, 0],
];
/** The orange ring each splash and crust patch is outlined in. */
const PIT_EDGE: readonly LavaRgb[] = [[160, 64, 0], [168, 72, 0], [176, 80, 0], [184, 88, 0]];
/** The sea itself and its bright crust. The dark shore shading (120,32,8 and darker) is left as rock. */
const PIT_SEA: readonly LavaRgb[] = [[152, 48, 8], [192, 96, 0], ...PIT_EDGE];
export const VOLCANIC_PIT_LAVA_PALETTE: readonly LavaRgb[] = [...PIT_SEA, ...PIT_FALL];

/** A fall from the top edge: its column's x and width, the splash's last row, and where the column meets it. */
function pitFall(id: string, x: number, w: number, bottom: number, footY: number): LavaTrace {
    return { id, kind: 'falling', footY, minTolerancePx: 1.5, palette: [...PIT_FALL, ...PIT_EDGE],
        clip: { x: x - 1, y: 0, w: w + 2, h: bottom + 2 } };
}

/**
 * A sixth of the sea. The lava atlas is one row per region, each as wide as
 * the widest region's strip, so the sea is cut into strips about as wide as a
 * cascade: as thirds it cost 23.5 MB of the visit's 32 MiB on Full, as sixths
 * 16.7 MB. It breathes slower than a small pool, and lights the floor at 0.6
 * rather than the default 0.8, so the dark rock between the falls still reads
 * as night. A 2px tolerance keeps the six inside the sidecar's vertex budget.
 */
function sea(id: string, clip: LavaClip): LavaTrace {
    return { id, kind: 'pool', clip, pulse: 4, glow: 0.6, minTolerancePx: 2 };
}

// Crater: small molten vents and pools around a walkable floor of red-hot rings.
/** A vent or pool, held to a 1px tolerance: they are small, and a coarser outline would lose their shape. */
const vent = (id: string, clip: LavaClip): LavaTrace => ({ id, kind: 'pool', clip, minTolerancePx: 1 });
/** The vents' bright cores, red to yellow-white. The rings (208,40,0) are ground, not lava. */
export const CRATER_CORE: readonly LavaRgb[] = [[248, 64, 56], [248, 80, 72], [248, 96, 80], [248, 176, 112], [248, 240, 144]];
/** The dark red each vent is rimmed in. The rings' edges share these, so every clip stays tight on its vent. */
const CRATER_RIM: readonly LavaRgb[] = [[192, 32, 0], [176, 32, 0], [160, 32, 8], [208, 40, 24], [224, 24, 0]];
export const CRATER_LAVA_PALETTE: readonly LavaRgb[] = [...CRATER_CORE, ...CRATER_RIM];

// Scorched Plains: a burning plain whose only lava is the molten tops of the stumps in the south.
/**
 * What rings a stump's molten top: its orange-red rim (no other part of the
 * painting uses it) and the dark red outline around that (208,56,32, which
 * the plain uses too, so every clip stays tight on its stump).
 */
export const SCORCHED_CAP_RIM: readonly LavaRgb[] = [[248, 80, 16], [208, 56, 32]];
/** Inside the rim: the plain's own oranges and the top's yellow heart, so they are only ever read inside a rim. */
export const SCORCHED_CAP_HEART: readonly LavaRgb[] = [[248, 112, 32], [248, 136, 56], [240, 160, 48], [248, 184, 40]];
/** The stumps' bark, light to dark: it closes each top's rim from below. */
export const SCORCHED_STUMP: readonly LavaRgb[] = [[136, 48, 48], [160, 56, 56], [184, 64, 64], [200, 80, 80]];
/** A stump's top: its rim, and everything the rim and the bark under it enclose (a rim's inside is all molten). */
const cap = (id: string, clip: LavaClip): LavaTrace => ({ id, kind: 'pool', clip, enclosedBy: SCORCHED_STUMP, minTolerancePx: 1 });

export const VOLCANO_LAVA_TRACES: Readonly<Record<'volcanic-pit' | 'crater' | 'scorched-plains', LavaProposalOptions>> = {
    'volcanic-pit': {
        palette: PIT_SEA, minRegionPx: 24, minHolePx: 48,
        traces: [
            pitFall('west-fall', 18, 28, 110, 89), pitFall('west-cascade', 56, 48, 167, 136),
            pitFall('north-west-fall', 186, 28, 54, 33), pitFall('north-east-fall', 266, 28, 54, 33),
            pitFall('east-cascade', 376, 48, 167, 136), pitFall('east-fall', 434, 28, 110, 89),
            sea('far-west-sea', { x: 0, y: 0, w: 84, h: 312 }), sea('west-sea', { x: 84, y: 0, w: 84, h: 312 }),
            sea('north-west-sea', { x: 168, y: 0, w: 72, h: 140 }), sea('north-east-sea', { x: 240, y: 0, w: 72, h: 140 }),
            sea('east-sea', { x: 312, y: 0, w: 84, h: 312 }), sea('far-east-sea', { x: 396, y: 0, w: 84, h: 312 }),
        ],
    },
    crater: {
        palette: CRATER_LAVA_PALETTE, minRegionPx: 4, minHolePx: 64,
        traces: [
            vent('north-west-vent', { x: 186, y: 58, w: 14, h: 11 }), vent('north-east-vent', { x: 256, y: 58, w: 14, h: 11 }),
            vent('west-ledge-vent', { x: 138, y: 72, w: 21, h: 13 }), vent('east-ledge-vent', { x: 297, y: 72, w: 21, h: 13 }),
            vent('west-ring-vent', { x: 167, y: 124, w: 10, h: 10 }), vent('east-ring-vent', { x: 279, y: 124, w: 10, h: 10 }),
            vent('heart', { x: 215, y: 153, w: 24, h: 22 }),
            vent('west-pool', { x: 0, y: 194, w: 42, h: 37 }), vent('east-pool', { x: 414, y: 194, w: 42, h: 37 }),
            vent('south-west-pool', { x: 168, y: 286, w: 35, h: 26 }), vent('south-east-pool', { x: 253, y: 286, w: 35, h: 26 }),
            vent('south-west-corner', { x: 0, y: 298, w: 13, h: 14 }), vent('south-east-corner', { x: 443, y: 298, w: 13, h: 14 }),
        ],
    },
    'scorched-plains': {
        palette: SCORCHED_CAP_RIM, minRegionPx: 8, minHolePx: 64,
        traces: [
            cap('west-stump-top', { x: 149, y: 263, w: 27, h: 21 }), cap('east-stump-top', { x: 280, y: 263, w: 27, h: 21 }),
            cap('south-west-stump', { x: 128, y: 298, w: 28, h: 18 }), cap('south-east-stump', { x: 300, y: 298, w: 28, h: 18 }),
            cap('west-stump', { x: 167, y: 303, w: 26, h: 20 }), cap('east-stump', { x: 263, y: 303, w: 26, h: 20 }),
            cap('far-west-stump', { x: 121, y: 314, w: 13, h: 11 }), cap('far-east-stump', { x: 322, y: 314, w: 13, h: 11 }),
        ],
    },
};
