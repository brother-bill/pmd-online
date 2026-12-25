import type { CampId } from '../../../shared/config/terrain-registry';
import type { CAMP_3D } from './camp-3d.config';

/** The times of day a camp's look is written for. */
export type CampBiomeTimeOfDay = keyof typeof CAMP_3D.look.times;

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
 *   lies thick in hollows and over water and thin on high ground, and it
 *   starts `CAMP_3D_MIST.start` units out, so the yard stays clear.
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
    /**
     * World units of clear air in front of the lens: the yard the camera
     * frames stays crisp, and the mist gathers past it. A start-distance
     * mist, because the camera stands only about 5 units over the water at
     * its start and a linear haze lifts dark grass a long way once encoded:
     * 10% of golden hour's amber over the lawn read as a wash (the first
     * capture, 2026-11-25).
     */
    start: 10,
    /** The most of a pixel the mist may cover: the far ground stays ground. */
    maxOpacity: 0.35,
} as const;

/**
 * The Forest's: a pale day, an amber golden hour, a blue night. The Garden's
 * too. `near` stays close to 1, so the fog never reaches the yard the
 * camera frames; `far` closes the haze in over the distance.
 */
const FOREST: CampAtmosphere = {
    day: { haze: 0xd4e0ea, near: 1, far: 1, band: 0.1, mist: 0.006 },
    golden: { haze: 0xecb676, near: 0.85, far: 0.7, band: 0.22, mist: 0.015 },
    night: { haze: 0x2c406c, near: 0.9, far: 0.8, band: 0.16, mist: 0.012 },
};
const { day, golden, night } = FOREST;

export const CAMP_ATMOSPHERES: Readonly<Partial<Record<CampId, CampAtmosphere>>> = {
    forest: FOREST,
    garden: FOREST,
    // Teal and mossy: a cooler pale day, a duller amber.
    cavestop: {
        day: { ...day, haze: 0xc8d8dc, mist: 0.008 },
        golden: { ...golden, haze: 0xe0b884, mist: 0.018 },
        night: { ...night, haze: 0x24384e, mist: 0.014 },
    },
    // The misty one: its fog already the closest, drawn in further, and the most mist.
    spring: {
        day: { haze: 0xcce0e0, near: 0.9, far: 0.85, band: 0.16, mist: 0.012 },
        golden: { haze: 0xe8c290, near: 0.75, far: 0.6, band: 0.26, mist: 0.03 },
        night: { haze: 0x203e54, near: 0.8, far: 0.7, band: 0.2, mist: 0.025 },
    },
    // Cold and clear: a rosy golden haze off the snow, little mist.
    snow: {
        day: { ...day, haze: 0xe2eaf4, mist: 0.004 },
        golden: { ...golden, haze: 0xf0c4a4, far: 0.8, mist: 0.01 },
        night: { ...night, haze: 0x26365e, mist: 0.008 },
    },
    // High and clear over its sea of cloud.
    cliff: {
        day: { ...day, haze: 0xd8e8f8, mist: 0.004 },
        golden: { ...golden, far: 0.8 },
        night: { ...night, mist: 0.01 },
    },
    // Dry and dusty: the deepest amber, almost no ground mist.
    canyon: {
        day: { ...day, haze: 0xf0e2c8, mist: 0.002 },
        golden: { ...golden, haze: 0xeea464, mist: 0.006 },
        night: { ...night, haze: 0x2e3658, mist: 0.005 },
    },
};

/** A terrain's air; any terrain without a row breathes the Forest's. */
export function campAtmosphere(terrain: string): CampAtmosphere {
    return CAMP_ATMOSPHERES[terrain as CampId] ?? FOREST;
}
