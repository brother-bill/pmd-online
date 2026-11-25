import type { CampId } from '../../../shared/config/terrain-registry';
import type { CampBiomeTimeOfDay } from './camp-biome.config';

/**
 * The camp's air by time of day (2026-11-24, the owner: a warm haze at
 * golden hour, a cool one at night). Its own file, keyed by camp id, so it
 * never touches `camp-biome.config.ts`, whose light rows (`look.times`) it
 * builds on: `CampLook` lays the haze over the biome's sun, fill and
 * exposure (the shared stage rig), never a second rig.
 *
 * - `haze`: the fog's colour, apart from the sky's horizon. The far trees
 *   fade into it, and the sky dome's horizon band eases into the same colour
 *   (`camp-3d-sky-glsl.ts`), so they fade into the sky; the water reflects
 *   that sky, and the Cliff's sea of cloud is fogged into the same haze.
 * - `near`, `far`: the biome's fog (`look.fog`) drawn in, times these.
 *   Golden hour and the night close it in; the Spring's mist sits closest.
 * - `band`: how far the haze reaches up the sky from the horizon (and down
 *   below it), in the sine of the elevation.
 * - `mist`: the height mist's density at its floor, per world unit, on
 *   Medium and up only (the post chain's pass, `camp-3d-post.ts`). It
 *   thins by `CAMP_3D_MIST.falloff` a unit above the camp's water, so it
 *   lies thick in hollows and over water and thin on high ground.
 *
 * Every value is a uniform: Low and the software row take the haze's colour
 * and distances and nothing else (no new program, no new pass).
 */
export interface CampHaze {
    /** sRGB. */
    readonly haze: number;
    readonly near: number;
    readonly far: number;
    readonly band: number;
    readonly mist: number;
}

export type CampAtmosphere = Readonly<Record<CampBiomeTimeOfDay, CampHaze>>;

/** The height mist's shape, every camp's. */
export const CAMP_3D_MIST = {
    /** How fast the mist thins with height above the camp's water, per world unit. */
    falloff: 0.9,
    /** The most of a pixel the mist may cover: the far ground stays ground. */
    maxOpacity: 0.55,
} as const;

/** The Forest's: a pale day, an amber golden hour, a blue night. The Garden's too. */
const FOREST: CampAtmosphere = {
    day: { haze: 0xd4e0ea, near: 1, far: 1, band: 0.1, mist: 0.012 },
    golden: { haze: 0xecb676, near: 0.62, far: 0.78, band: 0.22, mist: 0.035 },
    night: { haze: 0x2c406c, near: 0.72, far: 0.86, band: 0.16, mist: 0.03 },
};
const { day, golden, night } = FOREST;

export const CAMP_ATMOSPHERES: Readonly<Partial<Record<CampId, CampAtmosphere>>> = {
    forest: FOREST,
    garden: FOREST,
    // Teal and mossy: a cooler pale day, a duller amber.
    cavestop: {
        day: { ...day, haze: 0xc8d8dc, mist: 0.018 },
        golden: { ...golden, haze: 0xe0b884, mist: 0.04 },
        night: { ...night, haze: 0x24384e, mist: 0.032 },
    },
    // The misty one: its fog already the closest, drawn in further, and the most mist.
    spring: {
        day: { haze: 0xcce0e0, near: 0.8, far: 0.88, band: 0.16, mist: 0.03 },
        golden: { haze: 0xe8c290, near: 0.5, far: 0.68, band: 0.26, mist: 0.07 },
        night: { haze: 0x203e54, near: 0.6, far: 0.78, band: 0.2, mist: 0.06 },
    },
    // Cold and clear: a rosy golden haze off the snow, little mist.
    snow: {
        day: { ...day, haze: 0xe2eaf4, mist: 0.008 },
        golden: { ...golden, haze: 0xf0c4a4, near: 0.72, far: 0.86, mist: 0.02 },
        night: { ...night, haze: 0x26365e, mist: 0.016 },
    },
    // High and clear over its sea of cloud.
    cliff: {
        day: { ...day, haze: 0xd8e8f8, mist: 0.008 },
        golden: { ...golden, near: 0.72, far: 0.86 },
        night: { ...night, mist: 0.02 },
    },
    // Dry and dusty: the deepest amber, almost no ground mist.
    canyon: {
        day: { ...day, haze: 0xf0e2c8, mist: 0.005 },
        golden: { ...golden, haze: 0xeea464, mist: 0.012 },
        night: { ...night, haze: 0x2e3658, mist: 0.01 },
    },
};

/** A terrain's air; any terrain without a row breathes the Forest's. */
export function campAtmosphere(terrain: string): CampAtmosphere {
    return CAMP_ATMOSPHERES[terrain as CampId] ?? FOREST;
}
