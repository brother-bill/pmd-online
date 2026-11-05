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

/** A body of water inside the camp, in painting px: its rectangle, and its level as a heightmap value. */
export interface CampBiomePool {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    /** The surface's height as a heightmap texel value (0..255, `CAMP_3D.heightWorld` at 255). */
    readonly level: number;
}

/** The water's colours by day and night, sRGB hex; `glow` lights the surface under a light column. */
export interface CampBiomeWater {
    readonly shallow: number;
    readonly deep: number;
    readonly foam: number;
    readonly nightShallow: number;
    readonly nightDeep: number;
    readonly nightFoam: number;
}

/**
 * A shaft of light (the Spring's, from the sky into its pool): an unlit,
 * additive cylinder, kept out of the AO pass, that pools as a glow on any
 * water under it. `x`, `y` in painting px; `radius` and `height` in world
 * units; `strength` per time of day.
 */
export interface CampBiomeLightColumn {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly height: number;
    readonly colour: number;
    readonly strength: Readonly<Record<CampBiomeTimeOfDay, number>>;
    /** The glow on the water under it: its radius in world units. */
    readonly glowRadius: number;
}

/**
 * Falling snow (the Snow's, `CampSnowfall`): `count` flakes at full, a
 * `lowShare` of them on Low and none on the software row; in a box `half`
 * units each way round the camera's pivot and `height` tall; each flake
 * `size` world units across, falling `speed` units a second; `colour` is
 * sRGB hex, dimmed at night with the sprites.
 */
export interface CampBiomeSnowfall {
    readonly count: number;
    readonly lowShare: number;
    readonly half: number;
    readonly height: number;
    readonly size: number;
    readonly speed: number;
    readonly colour: number;
}

export interface CampBiome {
    readonly world: Widen<typeof CAMP_3D.world> & {
        /** A pond off the camp's west edge (`world.pond` places it). */
        readonly hasPond: boolean;
        /** The valley rim's height on the camera's side, as a share of `rim.height`. */
        readonly rimCameraSide: number;
        /**
         * Water inside the camp (the Spring's pool): each a rectangle of the
         * painting and a level. The surface draws where the authored ground
         * lies below the level, so its shore is the heightmap's own contour;
         * the bowl is dug in the heightmap by hand, never by the world. It
         * stands only where the 2D map lets no walker go
         * (`camp-3d-water.spec.ts` floods the camp to hold it).
         */
        readonly pools: readonly CampBiomePool[];
        /**
         * Stone laid flat in the ground, coloured into it (the Snow's dais
         * under its snowflake, until `scenery_snowflake_dais` ships over it):
         * a disc in painting px and its colour, with a darker rim.
         */
        readonly marks?: readonly { readonly x: number; readonly y: number; readonly r: number; readonly colour: number; readonly rim: number }[];
    };
    readonly forest: Widen<typeof CAMP_3D.forest> & {
        /**
         * Painting-px rectangles of the camp where no tree grows, bank or not:
         * the Spring's ledge, boulders and pool stand high but are not woods.
         */
        readonly clear?: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number }[];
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
        /** What caps a rock's top instead of moss (the Snow's snow), sRGB hex; absent, moss. */
        readonly capColour?: number;
        /**
         * Inside the camp a rock or a bush stands only where the bank runs
         * this many of its scales out from its foot each way: neither ever
         * overhangs ground the walker stands on. 0 skips the check (the Forest's small
         * rocks, as placed before the table).
         */
        readonly bankFootprint: number;
        /**
         * Off the camp's edge on the camera's side (`forest.view.toward`), no
         * rock or bush within this many units: a walled camp's boulders and
         * shrubs never stand between the lens and the walker. 0 keeps the
         * Forest's scatter.
         */
        readonly viewClear: number;
    };
    readonly grass: { readonly share: number };
    /** The water's colours (the west pond and any pool), as `CAMP_3D.water`'s. */
    readonly water: CampBiomeWater;
    /** A shaft of light standing on a point of the camp (the Spring's), or none. */
    readonly lightColumn: CampBiomeLightColumn | null;
    /** Snow falling over the camp (the Snow's), or none. */
    readonly snowfall?: CampBiomeSnowfall;
    readonly look: {
        readonly times: Readonly<Record<CampBiomeTimeOfDay, CampBiomeTime>>;
        readonly fog: Widen<typeof CAMP_3D.look.fog>;
    };
}

/** The pilot's biome: `CAMP_3D`'s own rows, by reference. */
const FOREST: CampBiome = {
    world: { ...CAMP_3D.world, hasPond: true, rimCameraSide: 1, pools: [] },
    forest: CAMP_3D.forest,
    cover: { ...CAMP_3D.cover, rockScale: { min: 0.25, spread: 0.5 }, rockColour: 0xb0a8b8, moss: true, bankFootprint: 0, viewClear: 0 },
    grass: { share: 1 },
    water: CAMP_3D.water,
    lightColumn: null,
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
        pools: [],
        hills: { ...CAMP_3D.world.hills, amplitude: 1.6, detailAmplitude: 0.45 },
        rim: { from: 0, to: 20, power: 1.1, height: 13, campRadius: 8 },
        edgeBand: 3.2,
        // The painting: a bright green hollow, worn earth, blue-grey slate.
        // Darker than the painting's pale stone: in the slice's light a pale
        // slope reads as fog, not rock.
        colours: {
            grassA: 0x4f9a3e, grassB: 0x78b84e, grassDry: 0x9cb35a,
            dirtA: 0xa8916c, dirtB: 0x8c7a5c, rock: 0x6c7c84, mud: 0x5c5a48, sand: 0xb0a88e,
        },
        rockSlope: 0.12,
        brightness: 0.09,
    },
    forest: {
        ...CAMP_3D.forest,
        variants: { oaks: 0, conifers: 2 },
        // None on the ring or just past it (the painting has tufts of green
        // there, not trees); a thin wood on the rim's top, past 6 units.
        density: { nearWithin: 6, near: 0, midWithin: 22, mid: 0.3, far: 0.42 },
        palettes: {
            conifers: [[0x1d4a3c, 0x356f4a, 0x6f9e58], [0x234a40, 0x3d7650, 0x7aa65e]],
            bushes: [[0x23503a, 0x3f8040, 0x7aae4c], [0x2a5444, 0x4a8a46, 0x8cb856], [0x2f5a3a, 0x548c3e, 0x96b852]],
        },
    },
    cover: {
        ...CAMP_3D.cover,
        // The cover crowds the ring: within 24 units of the camp's centre.
        reach: 24,
        flowerPatches: 6,
        ferns: 520,
        bushes: 140,
        rocks: 420,
        pondRocks: 0,
        flowerColours: [0xf4f1ea, 0x9fc6f0, 0xf5c53a],
        rockScale: { min: 0.35, spread: 0.85 },
        rockColour: 0x9aa8ae,
        moss: true,
        bankFootprint: 2.2,
        viewClear: 9,
    },
    grass: { share: 0.7 },
    water: CAMP_3D.water,
    lightColumn: null,
    look: {
        // A cooler, deeper sky over the hollow and a darker bounce off the rock.
        times: {
            day: { ...CAMP_3D.look.times.day, hemiGround: 0x6e6a58, horizon: 0xbcd0d4, zenith: 0x5f93cf },
            golden: { ...CAMP_3D.look.times.golden, hemiGround: 0x7a6a50, horizon: 0xc0c6cc },
            night: CAMP_3D.look.times.night,
        },
        fog: CAMP_3D.look.fog,
    },
};

/**
 * The Luminous Spring: a green strip between two banks of deep teal forest,
 * opening north onto a glowing pool under a shaft of light, with a stone
 * ledge and its falls behind it. The pool is the camp's own water (its bowl
 * is dug in the heightmap, under the painting's pool, past the 2D map's
 * north wall); the side banks carry the forest down both sides. Conifers
 * only, in the painting's teal; dark teal bushes and ferns in the shade;
 * the grass a bluer green; no pond off the west edge; a cool, misty light
 * with the fog drawn in closer.
 */
const SPRING: CampBiome = {
    world: {
        ...CAMP_3D.world,
        hasPond: false,
        rimCameraSide: 0.5,
        pools: [
            // The painting's pool, ledge foot to beach: x 168..432, y 96..312 (dry ground on every side of the box).
            { id: 'spring-pool', x: 168, y: 96, w: 264, h: 216, level: 104 },
        ],
        hills: { ...CAMP_3D.world.hills, amplitude: 1.8 },
        rim: { ...CAMP_3D.world.rim, height: 9 },
        // The painting: a bright blue-green strip, dark teal shade under the
        // trees, mossy blue-grey stone, pale sand at the pool's beach.
        colours: {
            grassA: 0x3f8a52, grassB: 0x62b45a, grassDry: 0x6e9a5a,
            dirtA: 0x8c8a6a, dirtB: 0x76765c, rock: 0x5e7478, mud: 0x2e4a44, sand: 0xa8a48a,
        },
        rockSlope: 0.2,
        brightness: 0.08,
    },
    forest: {
        ...CAMP_3D.forest,
        variants: { oaks: 0, conifers: 4 },
        // The ledge, its boulders and the pool: high ground, but no woods.
        clear: [{ x: 144, y: 0, w: 312, h: 304 }],
        palettes: {
            conifers: [
                [0x123a3a, 0x24605a, 0x4c8c78],
                [0x153e3c, 0x2a6a60, 0x56987e],
                [0x10363a, 0x1f5a5a, 0x468474],
                [0x18443e, 0x2e7064, 0x5ea084],
            ],
            bushes: [[0x14403a, 0x2a6a58, 0x4e9070], [0x174a3e, 0x307660, 0x5a9c78], [0x123c38, 0x26625a, 0x488a72]],
        },
    },
    cover: {
        ...CAMP_3D.cover,
        flowerPatches: 10,
        ferns: 420,
        bushes: 150,
        rocks: 90,
        pondRocks: 0,
        flowerColours: [0xe8f6f2, 0x8fd6e0, 0xb6a8f0],
        rockScale: { min: 0.3, spread: 0.6 },
        rockColour: 0x8a9ea2,
        moss: true,
        bankFootprint: 2.2,
        viewClear: 0,
    },
    grass: { share: 0.85 },
    water: {
        ...CAMP_3D.water,
        // The painting's teal, a lit shallow over a deep green-blue; the shore
        // a paler teal, never white (a white rim read as an outline).
        shallow: 0x3cc4b0, deep: 0x0f6e72, foam: 0x56c6b4,
        nightShallow: 0x2a8a88, nightDeep: 0x0a3440, nightFoam: 0x2f8a88,
    },
    lightColumn: {
        // The shaft from the sky into the middle of the pool (the painting's glow).
        x: 300, y: 196, radius: 0.85, height: 26, colour: 0x9ff6ee,
        strength: { day: 0.55, golden: 0.6, night: 0.9 },
        glowRadius: 1.6,
    },
    look: {
        // Cool and misty: a blue-green bounce off the teal, a paler horizon, the fog closer.
        times: {
            day: { ...CAMP_3D.look.times.day, hemiSky: 0xc2dcec, hemiGround: 0x4e6a5c, horizon: 0xbcd6da, zenith: 0x5e98c8 },
            golden: { ...CAMP_3D.look.times.golden, hemiGround: 0x5e6650, horizon: 0xc2cccc },
            night: { ...CAMP_3D.look.times.night, hemiGround: 0x14222a, horizon: 0x16283c },
        },
        fog: { nearCap: 16, nearOfDraw: 0.3, farOfDraw: 0.95 },
    },
};

/**
 * Final Stop, the Snow camp: a snowfield between two ice-cave fronts at the
 * north corners, a carved snowflake dais in the middle, a trodden trail
 * south, and seven snow lumps on the field (the map's own boxes, each with a
 * rock standing on it, doc 67 §14.5). The heightmap raises the corners as
 * ice walls and the sides as soft drifts. The world round it: white
 * ground with icy blue rock on the steep, frosted conifers well off the
 * field (the painting has none on it), snow-capped rocks on the drifts, no
 * grass, ferns or flowers, a higher mountain rim kept low toward the lens,
 * a cold bright light with a bluer moon at night, and falling snow.
 */
const SNOW: CampBiome = {
    world: {
        ...CAMP_3D.world,
        hasPond: false,
        rimCameraSide: 0.45,
        pools: [],
        hills: { ...CAMP_3D.world.hills, amplitude: 2.2 },
        rim: { ...CAMP_3D.world.rim, height: 13, power: 1.2 },
        // The painting: blue-white snow, a paler trodden trail, ice in the
        // pale blue of the cave fronts; kept off pure white, which the
        // slice's tone curve would burn out.
        colours: {
            grassA: 0xd6e2ee, grassB: 0xe6eef6, grassDry: 0xc4d4e6,
            dirtA: 0xbac8da, dirtB: 0xaebcd0, rock: 0x7e9cc4, mud: 0x8a9ab0, sand: 0xd0dae6,
        },
        rockSlope: 0.3,
        brightness: 0.04,
        // The carved dais under its snowflake, in the painting's lilac stone.
        marks: [{ x: 300, y: 226, r: 74, colour: 0xc6cce6, rim: 0x9aa4c8 }],
    },
    forest: {
        ...CAMP_3D.forest,
        variants: { oaks: 0, conifers: 4 },
        // None on the painting at all (its drifts are bare snow to the
        // edges, first review: a bank conifer filled the lens at the
        // arrival point), few just off it, a frosted wood on the
        // mountainsides past that.
        density: { nearWithin: 6, near: 0.06, midWithin: 22, mid: 0.5, far: 0.5 },
        clear: [{ x: 0, y: 0, w: 600, h: 648 }],
        palettes: {
            // Dark needles under the snow, frosted grey-green, and white tips.
            conifers: [
                [0x1e3a40, 0x4f7078, 0xe8f0f6],
                [0x223e3a, 0x587a72, 0xf0f4f8],
                [0x1a3440, 0x48687a, 0xdce8f2],
                [0x26423e, 0x5e7e76, 0xeef2f6],
            ],
            bushes: [[0x2a4448, 0x6a8a90, 0xe4ecf2], [0x2e4640, 0x708e86, 0xeaf0f4], [0x283e46, 0x627e8c, 0xdde8f0]],
        },
    },
    cover: {
        ...CAMP_3D.cover,
        flowerPatches: 0,
        ferns: 0,
        bushes: 60,
        rocks: 160,
        pondRocks: 0,
        flowerColours: [0xffffff],
        rockScale: { min: 0.3, spread: 0.7 },
        // The painting's lumps: pale blue ice-rock under a white cap.
        rockColour: 0x8aa2c4,
        moss: true,
        capColour: 0xf2f6fc,
        bankFootprint: 2.2,
        viewClear: 8,
    },
    grass: { share: 0 },
    water: CAMP_3D.water,
    lightColumn: null,
    snowfall: { count: 1400, lowShare: 0.4, half: 14, height: 10, size: 0.07, speed: 0.9, colour: 0xf4f8ff },
    look: {
        // Cold and bright: a white sun, a strong blue bounce off the snow,
        // the exposure held down so the field keeps its shading; at night a
        // brighter, bluer moon on the snow.
        times: {
            day: {
                ...CAMP_3D.look.times.day,
                sun: 0xf6f8ff, sunIntensity: 2.6, elevationDeg: 42,
                hemiSky: 0xd4e4fa, hemiGround: 0xa8b8cc, horizon: 0xdce6f0, zenith: 0x6f9edc, sunGlow: 0x5a6070,
                exposure: 0.82, rim: 0xe6f0ff, rimStrength: 0.3,
            },
            golden: {
                ...CAMP_3D.look.times.golden,
                sun: 0xffc896, sunIntensity: 2.9,
                hemiSky: 0xc4cce6, hemiGround: 0x9e98a8, horizon: 0xe0d0d0, zenith: 0x7f9ed0, exposure: 0.92,
            },
            night: {
                ...CAMP_3D.look.times.night,
                sun: 0x9cb6ff, sunIntensity: 1.0,
                hemiSky: 0x34508a, hemiGround: 0x283446, hemiIntensity: 0.65,
                horizon: 0x1c2a4c, zenith: 0x0a1634, sunGlow: 0x3a4c80, exposure: 1.2,
                rim: 0x88a4ff, actorTint: 0x9aaad8,
            },
        },
        fog: { nearCap: 20, nearOfDraw: 0.35, farOfDraw: 1.0 },
    },
};

/** The biome of every camp drawn in 3D; a camp not listed draws the Forest's. */
export const CAMP_BIOMES: Readonly<Partial<Record<CampId, CampBiome>>> = {
    forest: FOREST,
    cavestop: CAVESTOP,
    spring: SPRING,
    snow: SNOW,
};

/** A terrain's biome; any terrain without a row draws the Forest's. */
export function campBiome(terrain: string): CampBiome {
    return CAMP_BIOMES[terrain as CampId] ?? FOREST;
}
