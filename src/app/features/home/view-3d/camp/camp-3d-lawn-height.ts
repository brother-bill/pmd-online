import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeBlades } from '../../config/camp-biome.config';
import { fbm, smoothstep } from './camp-noise';

/**
 * The blade lawn's height field (`CAMP_3D.blades`): its meadows, and its
 * patches of short broad lawn and tall wisps, each a noise of its own about
 * the camp's centre. The blades read it off their ground grid
 * (`camp-3d-blade-grass.ts`); the wild flowers read it at a bloom's foot, so
 * the bloom stands over the lawn there (`CampWildFlowers`). Plain math, no
 * three.js, so either lazy chunk takes it without the other.
 */

/** The meadow noise and the patch noise at a world point (`centre` the camp's), as the blades' ground grid samples them. */
export function lawnNoiseAt(centre: { readonly x: number; readonly z: number }, x: number, z: number): readonly [number, number] {
    const { meadow, patches } = CAMP_3D.blades;
    const u = x - centre.x;
    const v = z - centre.z;
    return [fbm(u * meadow.scale + 7, v * meadow.scale, 2), fbm(u * patches.scale + 41, v * patches.scale - 13, 2)];
}

/** How lush the meadow is at its noise, 0..1: the blades crowd it, `meadowHeight` taller. */
export function lawnLush(meadowNoise: number): number {
    return smoothstep(-0.3, 0.3, meadowNoise);
}

/** The patch at its noise: its short broad lawn and its tall wisps (0..1 each), and the height factor they make (`patches`). */
export function lawnPatch(patchNoise: number): { readonly short: number; readonly wisps: number; readonly height: number } {
    const { patches } = CAMP_3D.blades;
    const short = smoothstep(-0.08, -0.4, patchNoise);
    const wisps = smoothstep(0.08, 0.4, patchNoise);
    return { short, wisps, height: 1 + (patches.tall - 1) * wisps - (1 - patches.short) * short };
}

/** A camp's look's height (`CampBiomeBlades.height`), at most `maxLook`. */
export function lawnLookHeight(look: CampBiomeBlades = {}): number {
    return Math.min(look.height ?? 1, CAMP_3D.blades.maxLook);
}

/**
 * The tallest blade the lawn grows at a point in a camp's look: the top of
 * its height range, lifted by the meadow and the patch there. A seed stalk
 * stands over it (a stalk is meant to), the under-layer far under it, and a
 * blade near a path or a keep-out shorter.
 */
export function lawnTopAt(centre: { readonly x: number; readonly z: number }, x: number, z: number, look: CampBiomeBlades = {}): number {
    const { height, meadowHeight } = CAMP_3D.blades;
    const [meadow, patch] = lawnNoiseAt(centre, x, z);
    return (height.min + height.spread) * (1 + meadowHeight * lawnLush(meadow)) * lawnPatch(patch).height * lawnLookHeight(look);
}

/**
 * One point of the blades' ground reading (`CampBladeGround.sample`), as the
 * ground cover reads it too (`camp-3d-ground-cover.ts`): here, where both
 * chunks take it, so neither imports the other's module for a type.
 */
export interface CampGroundSample {
    /** 1 well inside the lawn, falling to 0 across its edge (a path, the pond, the bank, a keep-out). */
    edge: number;
    /** The ground's colour, linear rgb. */
    readonly colour: number[];
    /** The ground normal's x and z. */
    readonly normal: number[];
    /** The meadow, height-patch, colour-patch and dry-patch noises (`fbm`, about -0.75..0.75). */
    readonly noise: number[];
}
