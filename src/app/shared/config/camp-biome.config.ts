import { CAMP_3D } from './camp-3d.config';
import type { CampId } from './terrain-registry';

/**
 * Each camp's biome in 3D (doc 67 §14): what the world round a camp is made
 * of. The camp's own ground is its heightmap (§4) and its mechanics are the
 * 2D plot's; a biome only says how the picture round them looks. The Forest
 * pilot built one biome into `CAMP_3D`, so its row here IS those values, by
 * reference: the Forest draws exactly what it drew before the table
 * existed (`camp-biome.config.spec.ts` holds the references).
 *
 * - `world`: the ground round the camp (`camp-world.ts`): the vertex
 *   colours, the hills, the valley rim, the trail cut toward the camera,
 *   and whether it has a pond. `rimCameraSide` scales the rim on the
 *   camera's side (+z): a walled camp (the Cave Stop) keeps its walls off
 *   the lens.
 * - `forest`: the trees (`CampFoliage.placeTrees`), as `CAMP_3D.forest`;
 *   0 variants of a kind grows none of it. `palettes` swaps a kind's leaf
 *   colours (each a dark, mid and light hex), absent the Forest's.
 * - `cover`: the ground cover's counts, as `CAMP_3D.cover`, plus the
 *   scattered rocks' size and colour (`rockScale`, `rockColour`, `moss`).
 * - `grass`: the share of `CAMP_3D.grass.tufts` the camp grows.
 * - `look`: the light, sky and fog per time of day (`camp-3d-look.ts`).
 *
 * Deliberately free of three.js, like `camp-3d.config.ts`.
 */

/** A config row with its literal numbers widened, so another biome may hold other values. */
export type Widen<T> = T extends number
    ? number
    : T extends string
        ? string
        : T extends boolean
            ? boolean
            : T extends readonly (infer U)[]
                ? readonly Widen<U>[]
                : T extends object
                    ? { readonly [K in keyof T]: Widen<T[K]> }
                    : T;

export type CampBiomeTime = Widen<(typeof CAMP_3D.look.times)['day']>;
export type CampBiomeTimeOfDay = keyof typeof CAMP_3D.look.times;

/** A palette for a foliage kind: dark, mid and light, sRGB hex. */
export type CampBiomePalette = readonly [number, number, number];

export interface CampBiome {
    readonly world: Widen<typeof CAMP_3D.world> & {
        /** A pond off the camp's west edge (`world.pond` places it). */
        readonly hasPond: boolean;
        /** The valley rim's height on the camera's side, as a share of `rim.height`. */
        readonly rimCameraSide: number;
    };
    readonly forest: Widen<typeof CAMP_3D.forest> & {
        /** Leaf palettes per kind; absent, the Forest's (`camp-3d-foliage-geometry.ts`). */
        readonly palettes?: {
            readonly oaks?: readonly CampBiomePalette[];
            readonly conifers?: readonly CampBiomePalette[];
            readonly bushes?: readonly CampBiomePalette[];
        };
    };
    readonly cover: Widen<typeof CAMP_3D.cover> & {
        /** A scattered rock's scale: `min + rng × spread`. The pond's ring keeps its own. */
        readonly rockScale: { readonly min: number; readonly spread: number };
        /** The rocks' base colour and whether their tops are mossed (`rock()`). */
        readonly rockColour: number;
        readonly moss: boolean;
        /**
         * Inside the camp a rock stands only where the bank runs this many of
         * its scales out from its foot each way: a boulder never overhangs
         * ground the walker stands on. 0 skips the check (the Forest's small
         * rocks, as placed before the table).
         */
        readonly bankFootprint: number;
    };
    readonly grass: { readonly share: number };
    readonly look: {
        readonly times: Readonly<Record<CampBiomeTimeOfDay, CampBiomeTime>>;
        readonly fog: Widen<typeof CAMP_3D.look.fog>;
    };
}

/** The pilot's biome: `CAMP_3D`'s own rows, by reference. */
const FOREST: CampBiome = {
    world: { ...CAMP_3D.world, hasPond: true, rimCameraSide: 1 },
    forest: CAMP_3D.forest,
    cover: { ...CAMP_3D.cover, rockScale: { min: 0.25, spread: 0.5 }, rockColour: 0xb0a8b8, moss: true, bankFootprint: 0 },
    grass: { share: 1 },
    look: { times: CAMP_3D.look.times, fog: CAMP_3D.look.fog },
};

/**
 * The Cave Stop: a grass hollow inside a ring of slate rock, open to the
 * sky (the painting's cave mouth is the north edge). The ring is the
 * heightmap's (its bank raised as walls, §4); round it the rim climbs
 * steeply into rock on three sides and stays low toward the camera, where
 * the south path leaves. No pond (the camp has no water), few trees (only
 * the painting's tufts of green in the rock), boulders on the ring and the
 * rim, ferns in the shade, a little grass and fewer flowers.
 */
const CAVESTOP: CampBiome = {
    world: {
        ...CAMP_3D.world,
        hasPond: false,
        rimCameraSide: 0.12,
        hills: { ...CAMP_3D.world.hills, amplitude: 1.6, detailAmplitude: 0.45 },
        rim: { from: 0, to: 20, power: 1.1, height: 13, campRadius: 8 },
        edgeBand: 3.2,
        // The painting: a bright green hollow, a pale stone ring, blue-grey slate.
        colours: {
            grassA: 0x4f9a3e, grassB: 0x78b84e, grassDry: 0x9cb35a,
            dirtA: 0xc9c9b4, dirtB: 0xaeb09c, rock: 0x8e9ea4, mud: 0x5c5a48, sand: 0xb0a88e,
        },
        rockSlope: 0.12,
        brightness: 0.09,
    },
    forest: {
        ...CAMP_3D.forest,
        variants: { oaks: 0, conifers: 2 },
        density: { nearWithin: 6, near: 0.18, midWithin: 22, mid: 0.32, far: 0.42 },
        palettes: {
            conifers: [[0x1d4a3c, 0x356f4a, 0x6f9e58], [0x234a40, 0x3d7650, 0x7aa65e]],
            bushes: [[0x23503a, 0x3f8040, 0x7aae4c], [0x2a5444, 0x4a8a46, 0x8cb856], [0x2f5a3a, 0x548c3e, 0x96b852]],
        },
    },
    cover: {
        ...CAMP_3D.cover,
        flowerPatches: 14,
        ferns: 520,
        bushes: 140,
        rocks: 420,
        pondRocks: 0,
        flowerColours: [0xf4f1ea, 0x9fc6f0, 0xf5c53a],
        rockScale: { min: 0.35, spread: 0.85 },
        rockColour: 0x9aa8ae,
        moss: true,
        bankFootprint: 1.4,
    },
    grass: { share: 0.7 },
    look: {
        // A cooler, deeper sky over the hollow, a darker bounce off the
        // rock, and the fog closing a little nearer, so the walls read.
        times: {
            day: { ...CAMP_3D.look.times.day, hemiGround: 0x6e6a58, horizon: 0xbcd0d4, zenith: 0x5f93cf },
            golden: { ...CAMP_3D.look.times.golden, hemiGround: 0x7a6a50, horizon: 0xc0c6cc },
            night: CAMP_3D.look.times.night,
        },
        fog: { ...CAMP_3D.look.fog, nearCap: 20 },
    },
};

/** The biome of every camp drawn in 3D; a camp not listed draws the Forest's. */
export const CAMP_BIOMES: Readonly<Partial<Record<CampId, CampBiome>>> = {
    forest: FOREST,
    cavestop: CAVESTOP,
};

/** A terrain's biome; any terrain without a row draws the Forest's. */
export function campBiome(terrain: string): CampBiome {
    return CAMP_BIOMES[terrain as CampId] ?? FOREST;
}
