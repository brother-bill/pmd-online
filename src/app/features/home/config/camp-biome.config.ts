import type { CampAtmosphere, CampBiomeTimeOfDay } from './camp-3d-atmosphere.config';
import type { GroundCoverLook } from './camp-ground-cover.config';
import { CAMP_3D } from './camp-3d.config';
import type { FlowerColour, FlowerSpecies } from '../../../shared/config/flower-genetics';
import type { CampId } from '../../../shared/config/terrain-registry';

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
 * - `grass`: the share of `CAMP_3D.blades.count` the camp grows, and how
 *   its blades look (`CampBiomeGrass`), absent no lawn at all.
 * - `look`: the light, sky, fog and grade per time of day
 *   (`camp-3d-look.ts`; the grade is `stage-grade.ts`'s, in the tone curve).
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
export type { CampBiomeTimeOfDay } from './camp-3d-atmosphere.config';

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
    /** Where falls land in it, painting px: rings spread and foam drifts off from each (four at most). */
    readonly feet?: readonly (readonly [number, number])[];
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
 * Falling snow (winter's, `CampSnowfall`): `count` flakes at full, a
 * `lowShare` of them on Low and none on the software row; in a box `half`
 * units each way round the camera's pivot and `height` tall; each flake
 * `size` world units across, falling `speed` units a second; `colour` is
 * sRGB hex, graded by the time of day in the curve as everything else is.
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

/**
 * A drop on the camera's side (the Cliff's, doc 67 §14.7). South of the
 * `lip` (painting px, west to east, its y read between points by x and held
 * flat past its ends) the ground falls `depth` world units over `face` px,
 * inside the camp and out, so the world round the camp falls with it. The
 * 2D map's own boxes stop the walker at the lip, so no walker ever stands
 * on the face. A sea of cloud lies `clouds.below` units under the lip's
 * ground (`CampCloudSea`), hiding the foot of the fall.
 */
export interface CampBiomeDrop {
    readonly lip: readonly (readonly [number, number])[];
    readonly depth: number;
    readonly face: number;
    readonly clouds: {
        readonly below: number;
        readonly colour: number;
        /** The shadowed side of the cloud tops, sRGB hex. */
        readonly shade: number;
        /** Drift, world units a second (stilled by reduced motion). */
        readonly drift: number;
    };
}

/**
 * A river cut into the ground along a painting-px polyline (a layout's,
 * doc 67 §14.8): `depth` world units deep on its line, its banks easing up
 * over the last `bank` px of its `halfWidth`. The world cuts it (the drawn
 * ground and the water's shore), never the heightmap: the walker's feet
 * stand on the heightfield (`CampWorld.walkHeightAt`), so a bridge's deck
 * over it is the heightfield's level and the river runs on under it. Its
 * water is the row's `pools`, at one level, tiled along it.
 */
export interface CampBiomeRiver {
    readonly points: readonly (readonly [number, number])[];
    readonly halfWidth: number;
    readonly bank: number;
    readonly depth: number;
}

/**
 * A camp's blade lawn (`CampBladeGrass`), each row absent the Forest's
 * (`CAMP_3D.blades`): `height` multiplies every blade's (at most
 * `CAMP_3D.blades.maxLook`); `tone` the soft colour patches' factors on
 * the ground's grass colour (`sunlit`, `deep`: r, g, b, at a patch's heart);
 * `dry` the share of straw tips, more in a dry patch (`patch`), and their
 * `colour`; `kinds` the seed heads' and broad leaves' shares; `floor`
 * the share of the density a thin patch keeps (`meadow.floor`: a
 * bunchgrass low, a lawn high); `under` the share of the under-layer's
 * count. None of them costs a triangle but `under`'s, and the camp's
 * `share` scales both layers.
 */
export interface CampBiomeBlades {
    readonly height?: number;
    readonly tone?: { readonly sunlit: readonly [number, number, number]; readonly deep: readonly [number, number, number] };
    readonly dry?: { readonly share: number; readonly patch: number; readonly colour: number };
    readonly kinds?: { readonly seed: number; readonly broad: number };
    readonly floor?: number;
    readonly under?: number;
}

/**
 * A camp's lawn: `blades`, the blade lawn (`CampBladeGrass`,
 * `CAMP_3D.blades`) in the camp's own look (`CampBiomeBlades`, `{}` the
 * Forest's), `share` of its `count` and its under-layer's. A camp without
 * `blades` (`share` 0) grows no lawn and never asks for its
 * chunk. The tufts' `mix`, `height` and `tint` went with the tufts
 * (2026-11-23): every camp with grass grew blades, which read none of them.
 */
export interface CampBiomeGrass {
    readonly share: number;
    readonly blades?: CampBiomeBlades;
    /** The small cover between the blades, over the camp's own row (`groundCoverLook`): a season's fallen petals or leaves. */
    readonly cover?: GroundCoverLook;
}

/**
 * A camp's own colors for the three shrubs (`shrub()` in
 * `camp-3d-foliage-geometry.ts`), each a dark, mid and light hex, the
 * flowering one's light its blossom; absent, the Forest's (`SHRUB_PALETTES`).
 */
export interface CampBiomeShrubPalettes {
    readonly upright: CampBiomePalette;
    readonly spreading: CampBiomePalette;
    readonly flowering: CampBiomePalette;
}

/**
 * A wild flower a camp grows (`CAMP_3D.wildFlowers`): a species whose bloom
 * model ships (`flowerModelId(species, 'bloom')`), the colours its plants
 * wear (each one of the species' own, `FLOWER_SPECIES_ROWS`), and its share
 * of the singles by weight, once every kind has one (`singleKinds`).
 */
export interface CampBiomeWildFlower {
    readonly species: FlowerSpecies;
    readonly colours: readonly FlowerColour[];
    readonly weight: number;
}

/** The scatter's numbers a camp may set for itself (`CAMP_3D.wildFlowers`'s, by name): how many singles, and how far apart. */
export type CampBiomeWildFlowerScatter = Partial<Pick<Widen<typeof CAMP_3D.wildFlowers>,
    'singles' | 'spacing' | 'inCamp' | 'waterSingles' | 'shoreSingles'>>;

/**
 * A camp's wild flowers: the kinds of its meadows, the kinds that float on
 * its water (the lotus, only there) and the kinds that stand on the dry
 * lawn at the water's edge (`shore`, the Spring's lilies). Two to four
 * kinds a camp, no more than its singles can show, chosen to fit it.
 */
export interface CampBiomeWildFlowers {
    readonly meadow: readonly CampBiomeWildFlower[];
    readonly water: readonly CampBiomeWildFlower[];
    /** Kinds grown as `CAMP_3D.wildFlowers.shoreSingles` singles on the lawn within `shoreWithin` of the water; absent, none. */
    readonly shore?: readonly CampBiomeWildFlower[];
    /** The camp's own scatter numbers over `CAMP_3D.wildFlowers`'s (its count of singles); absent, those. */
    readonly scatter?: CampBiomeWildFlowerScatter;
}

/**
 * The bushes and shrubs as natural clumps (#4818, owner on the Garden: "the
 * bush placement is so odd ... straight lined ... cluttered"): a seed point,
 * then `plants` plants of mixed kind and size round it, the seeds gathered
 * at tree feet, rocks, the bank's edge and the camp's rim, with open ground
 * between them. From a stream of the camp's own (`camp-3d-clumps.ts`), so
 * the cover stream's ferns and rocks stand where they did; those are only
 * thinned (`thin`). A camp with this row draws its `cover.bushes` and
 * `cover.shrubs` as clumps and no longer scatters them (the bushes' draws
 * are still spent from the cover stream).
 */
export interface CampBiomeClumps {
    /** Clumps seeded, at most (times the scene's `FoliageDetail.cover`). */
    readonly count: number;
    /** Plants a clump: from `min` to `max`. */
    readonly plants: { readonly min: number; readonly max: number };
    /** How far round its seed a clump's plants stand, world units. */
    readonly radius: number;
    /** No two clumps' seeds nearer than this, world units: the open ground between them. */
    readonly gap: number;
    /** A clump plant's chance of being one of the shrubs (when the camp grows any); the rest are the palette bushes. */
    readonly shrubShare: number;
    /** Every plant's scale times this (the Cliff's small, windswept plants); absent, 1. */
    readonly size?: number;
    /** Every plant's height times this, over its width (the Cliff's low ones); absent, 1. */
    readonly height?: number;
    /**
     * How often a seed is sought at each: a tree's foot, a rock, the bank's
     * inner edge, the camp's rim, and the water's edge (a pool's or a
     * river's, `shore`; absent, never). No plant ever stands in water or a river's bed.
     */
    readonly anchors: { readonly trees: number; readonly rocks: number; readonly bank: number; readonly rim: number; readonly shore?: number };
    /** Clumps keep within this far off the camp's edge, world units: none deep in the woods. */
    readonly within: number;
    /** Off the camp's edge on the camera's side (`forest.view.toward`), no clump's plant within this, world units. */
    readonly viewClear: number;
    /**
     * The ferns and scattered rocks thinned where they crowd the view: on
     * the camera's side within `within` off the edge, `lane` of each kept;
     * elsewhere `rest`. Picked evenly by place order (`keptAtShare`), never
     * by a draw, so nothing else moves.
     */
    readonly thin: {
        readonly within: number;
        readonly lane: { readonly ferns: number; readonly rocks: number };
        readonly rest: { readonly ferns: number; readonly rocks: number };
    };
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
         * Bare trails across the camp (the Cliff's sand trail), coloured as
         * the yard's dirt: a painting-px polyline and its half width in px.
         */
        readonly trails?: readonly { readonly points: readonly (readonly [number, number])[]; readonly halfWidth: number }[];
        /** The ground falling away south of a lip (the Cliff's drop into the sky, §14.7), or none. */
        readonly drop?: CampBiomeDrop;
        /** A river cut along a line (a layout's), or none. */
        readonly river?: CampBiomeRiver;
        /** World units a layout lifts the ground (or digs it, below 0) at a world point (`camp-layout.ts`); never where a walker stands. */
        readonly shape?: (x: number, z: number, ground: number) => number;
    };
    readonly forest: Widen<typeof CAMP_3D.forest> & {
        /**
         * Painting-px rectangles of the camp where no tree grows, bank or not:
         * the Spring's ledge, boulders and pool stand high but are not woods.
         */
        readonly clear?: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number }[];
        /**
         * The painting's own trees (the Cliff's pines), painting px: each grows
         * where it is, bank or not, on its trunk's map box (the biome spec
         * holds the box), at `scale`. `kind` picks the row's oaks or conifers.
         */
        readonly anchors?: readonly { readonly x: number; readonly y: number; readonly kind: 'oak' | 'conifer'; readonly scale: number }[];
        /** Grow the conifers short and round-topped (the Cliff's painted pines). */
        readonly roundConifers?: boolean;
        /** Leaf palettes per kind; absent, the Forest's (`camp-3d-foliage-geometry.ts`). */
        readonly palettes?: {
            readonly oaks?: readonly CampBiomePalette[];
            readonly conifers?: readonly CampBiomePalette[];
            readonly bushes?: readonly CampBiomePalette[];
            readonly shrubs?: CampBiomeShrubPalettes;
        };
    };
    readonly cover: Widen<typeof CAMP_3D.cover> & {
        /** A scattered rock's scale: `min + rng × spread`. The pond's ring keeps its own. */
        readonly rockScale: { readonly min: number; readonly spread: number };
        /** The rocks' base colour and whether their tops are mossed (`rock()`). */
        readonly rockColour: number;
        readonly moss: boolean;
        /** What caps a rock's top instead of moss (winter's snow), sRGB hex; absent, moss. */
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
        /** The bushes and shrubs as natural clumps (`CampBiomeClumps`); absent, scattered as they were. */
        readonly clumps?: CampBiomeClumps;
        /**
         * The shrubs (`shrubs`) show only from this much foliage density up,
         * absent from any: a camp given them after Low and the software row
         * were measured keeps those rows as they were (`CAMP_3D.grass.fromDensity`).
         */
        readonly shrubsFrom?: number;
        /** The flower models it grows wild (`CampWildFlowers`); absent, no flowers (winter's). */
        readonly wildFlowers?: CampBiomeWildFlowers;
    };
    readonly grass: CampBiomeGrass;
    /** The water's colours (the west pond and any pool), as `CAMP_3D.water`'s. */
    readonly water: CampBiomeWater;
    /** A shaft of light standing on a point of the camp (the Spring's), or none. */
    readonly lightColumn: CampBiomeLightColumn | null;
    /** Snow falling over the camp (winter's), or none. */
    readonly snowfall?: CampBiomeSnowfall;
    readonly look: {
        readonly times: Readonly<Record<CampBiomeTimeOfDay, CampBiomeTime>>;
        readonly fog: Widen<typeof CAMP_3D.look.fog>;
        /** Its own haze, instead of its terrain's row (`campAtmosphere`). */
        readonly air?: CampAtmosphere;
    };
}

/**
 * The Forest's clumps (#4818): about thirty-five, of two to six plants each,
 * at the trees' feet, by the rocks, along the bank's inner edge and round
 * the camp's rim, none in the lens's lane; its ferns and rocks thinned there
 * to a third and a half, and a little everywhere else.
 */
const FOREST_CLUMPS: CampBiomeClumps = {
    count: 36,
    plants: { min: 2, max: 6 },
    radius: 1.5,
    gap: 3.6,
    shrubShare: 0.35,
    anchors: { trees: 3, rocks: 1, bank: 2, rim: 3 },
    within: 14,
    viewClear: 5,
    thin: { within: 10, lane: { ferns: 0.3, rocks: 0.5 }, rest: { ferns: 0.75, rocks: 0.85 } },
};

/**
 * The Cliff's (#4818): windswept, low and few. A handful of small clumps of
 * two or three squat plants, by the painting's pines, the rocks and the
 * ridge's bank, and none toward the drop (the lens's side); its ten ferns
 * and few rocks thinned only in the lane.
 */
const CLIFF_CLUMPS: CampBiomeClumps = {
    count: 7,
    plants: { min: 2, max: 3 },
    radius: 1,
    gap: 6,
    shrubShare: 0.6,
    size: 0.8,
    height: 0.6,
    anchors: { trees: 2, rocks: 2, bank: 3, rim: 1 },
    within: 8,
    viewClear: 6,
    thin: { within: 10, lane: { ferns: 0.5, rocks: 0.6 }, rest: { ferns: 1, rocks: 1 } },
};

/**
 * The Cave Stop's (#4818): shade shrubs against the rock ring. Clumps seeded
 * on the ring's inner edge and by its boulders, kept within a few units of
 * the camp so none climbs the rim, and none on the walls on the camera's
 * side (`viewClear`, the ring's own lane included). Its crowded ferns and
 * rocks thinned hard in the lens's lane and a little elsewhere.
 */
const CAVESTOP_CLUMPS: CampBiomeClumps = {
    count: 30,
    plants: { min: 2, max: 6 },
    radius: 1.4,
    gap: 3.2,
    shrubShare: 0.4,
    anchors: { trees: 0, rocks: 2, bank: 5, rim: 2 },
    within: 6,
    viewClear: 10,
    thin: { within: 10, lane: { ferns: 0.3, rocks: 0.4 }, rest: { ferns: 0.7, rocks: 0.8 } },
};

/**
 * The Spring's (#4818): lush clumps round the ledge and the pool's edge
 * (`anchors.shore`), and under the side banks' trees, never in the water.
 * Two plants make a clump, so a pair fits the pool's narrow banks by its
 * boulders; up to six elsewhere. Its ferns thinned in the lens's lane and a
 * little elsewhere.
 */
const SPRING_CLUMPS: CampBiomeClumps = {
    count: 38,
    plants: { min: 2, max: 6 },
    radius: 1.6,
    gap: 3.4,
    shrubShare: 0.45,
    anchors: { trees: 1, rocks: 1, bank: 4, rim: 1, shore: 5 },
    within: 10,
    viewClear: 5,
    thin: { within: 10, lane: { ferns: 0.35, rocks: 0.6 }, rest: { ferns: 0.8, rocks: 1 } },
};

/**
 * Winter's (#4818): frosted clumps on the drifts (the camp's bank) and the
 * slopes just off it, by the snow-capped rocks, and the field bare; none by
 * the far wood, none on the lens's side. Its rocks thinned in the lane.
 */
const SNOW_CLUMPS: CampBiomeClumps = {
    count: 14,
    plants: { min: 2, max: 4 },
    radius: 1.3,
    gap: 4.2,
    shrubShare: 0.45,
    anchors: { trees: 0, rocks: 2, bank: 4, rim: 3 },
    within: 7,
    viewClear: 8,
    thin: { within: 10, lane: { ferns: 1, rocks: 0.6 }, rest: { ferns: 1, rocks: 0.9 } },
};

/** The pilot's biome: `CAMP_3D`'s own rows, by reference. */
const FOREST: CampBiome = {
    world: { ...CAMP_3D.world, hasPond: true, rimCameraSide: 1, pools: [] },
    forest: CAMP_3D.forest,
    cover: {
        ...CAMP_3D.cover, shrubs: 120, rockScale: { min: 0.25, spread: 0.5 }, rockColour: 0xb0a8b8, moss: true, bankFootprint: 0, viewClear: 0,
        // Its bushes and shrubs in clumps, fewer of them, and its ferns and rocks thinned off the lens (#4818).
        clumps: FOREST_CLUMPS,
        // A woodland meadow's (owner 2026-11-23), as six singles (owner, the same day: "sparse"):
        // daisies, a poppy and a bellflower on the open lawn, and one lotus in the pond's shallows.
        wildFlowers: {
            meadow: [
                { species: 'daisy', colours: ['white', 'yellow'], weight: 3 },
                { species: 'poppy', colours: ['red', 'orange'], weight: 2 },
                { species: 'bellflower', colours: ['blue', 'purple'], weight: 2 },
            ],
            water: [{ species: 'lotus', colours: ['pink', 'white'], weight: 1 }],
        },
    },
    // Single blades, not tufts (owner 2026-11-23, `CAMP_3D.blades`, its own look).
    grass: { share: 1, blades: {} },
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
        // Already a thin wood: all of it grows, out to the same distance.
        grown: { within: 34, share: 1 },
        palettes: {
            conifers: [[0x1d4a3c, 0x356f4a, 0x6f9e58], [0x234a40, 0x3d7650, 0x7aa65e]],
            bushes: [[0x23503a, 0x3f8040, 0x7aae4c], [0x2a5444, 0x4a8a46, 0x8cb856], [0x2f5a3a, 0x548c3e, 0x96b852]],
            // Shade growth in the rock: a dark yew, a moss-green mound, a white-flowered shrub.
            shrubs: {
                upright: [0x1a4234, 0x2e6a46, 0x5e9a58],
                spreading: [0x2e4a30, 0x4e7a3c, 0x8cae56],
                flowering: [0x24503a, 0x46803e, 0xeeeee0],
            },
        },
    },
    cover: {
        ...CAMP_3D.cover,
        // The cover crowds the ring: within 24 units of the camp's centre.
        reach: 24,
        flowerPatches: 6,
        ferns: 520,
        bushes: 140,
        // In the ring's lee and on the rim, from Medium up.
        shrubs: 70,
        shrubsFrom: CAMP_3D.grass.fromDensity,
        rocks: 420,
        pondRocks: 0,
        rockScale: { min: 0.35, spread: 0.85 },
        rockColour: 0x9aa8ae,
        moss: true,
        bankFootprint: 2.2,
        viewClear: 9,
        // Its bushes and shrubs in shade clumps against the ring, its walls on the lens's side bare (#4818).
        clumps: CAVESTOP_CLUMPS,
        // A shaded hollow's (owner 2026-11-23): three singles in the shade, bellflowers and an orchid.
        wildFlowers: {
            meadow: [
                { species: 'bellflower', colours: ['blue', 'purple', 'white'], weight: 3 },
                { species: 'orchid', colours: ['white', 'purple'], weight: 2 },
            ],
            water: [],
            scatter: { singles: 3 },
        },
    },
    // A shaded hollow, in blades (2026-11-23): a little shorter, deep green in the shade, broad mossy leaves, few seed heads.
    grass: {
        share: 0.7,
        blades: {
            height: 0.9,
            tone: { sunlit: [1.06, 1.04, 0.9], deep: [0.66, 0.8, 0.9] },
            dry: { share: 0.004, patch: 0.03, colour: 0xc2b47a },
            kinds: { seed: 0.015, broad: 0.06 },
            floor: 0.45,
        },
    },
    water: CAMP_3D.water,
    lightColumn: null,
    look: {
        // A cooler, deeper sky over the hollow and a darker bounce off the
        // rock; golden hour warm, but grayer than the Forest's over the slate.
        // Graded the same way: a cool, slightly gray day, a muted golden hour
        // and a gray night with deep blue blacks in the hollow. The day's
        // bounce is the lit grass's, a little less dark than the slate's
        // (#4819's look rows, doc 67 §14.12): its models held a darker day than
        // golden hour against the ground.
        times: {
            day: {
                ...CAMP_3D.look.times.day, hemiGround: 0x7a7660, horizon: 0xbcd0d4, zenith: 0x5f93cf,
                grade: { tint: 0xf8fbff, saturation: 0.96, lift: 0x020304 },
            },
            golden: {
                ...CAMP_3D.look.times.golden, hemiGround: 0x8a7050, horizon: 0xd4c6b8,
                grade: { tint: 0xfff2e4, saturation: 1.0, lift: 0x0a0807 },
            },
            night: { ...CAMP_3D.look.times.night, grade: { tint: 0xe4eaf8, saturation: 0.84, lift: 0x020307 } },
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
            { id: 'spring-pool', x: 168, y: 96, w: 264, h: 216, level: 104, feet: [[257, 112], [309, 112], [357, 112]] },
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
            // The teal wood's undergrowth: a dark teal upright, a blue-green mound, a shrub in pale lilac bloom.
            shrubs: {
                upright: [0x123c3a, 0x23625a, 0x4a907a],
                spreading: [0x1a463e, 0x2e7262, 0x62a88a],
                flowering: [0x16443e, 0x2a6a5c, 0xc8b8f4],
            },
        },
    },
    cover: {
        ...CAMP_3D.cover,
        flowerPatches: 10,
        ferns: 420,
        bushes: 150,
        // Under the side banks' trees, from Medium up.
        shrubs: 90,
        shrubsFrom: CAMP_3D.grass.fromDensity,
        rocks: 90,
        pondRocks: 0,
        rockScale: { min: 0.3, spread: 0.6 },
        rockColour: 0x8a9ea2,
        moss: true,
        bankFootprint: 2.2,
        viewClear: 0,
        // Its bushes and shrubs in lush clumps round the ledge and the pool, never in the water (#4818).
        clumps: SPRING_CLUMPS,
        // A spring's (owner 2026-11-23), as four singles and a lotus: two lilies on the pool's shore,
        // two hyacinths on the banks and one lotus afloat, in the painting's cool white, blue and lilac.
        wildFlowers: {
            meadow: [{ species: 'hyacinth', colours: ['blue', 'white', 'purple'], weight: 1 }],
            water: [{ species: 'lotus', colours: ['pink', 'white'], weight: 1 }],
            shore: [{ species: 'lily', colours: ['white', 'yellow'], weight: 1 }],
            scatter: { singles: 2, shoreSingles: 2, waterSingles: 1 },
        },
    },
    // Lush and damp, in blades (2026-11-23): taller, blue-green to minty, thick everywhere, wet broad leaves, hardly a dry tip.
    grass: {
        share: 0.85,
        blades: {
            height: 1.12,
            tone: { sunlit: [1.1, 1.1, 0.96], deep: [0.68, 0.84, 0.98] },
            dry: { share: 0.003, patch: 0.02, colour: 0xc8c08a },
            kinds: { seed: 0.02, broad: 0.06 },
            floor: 0.55,
        },
    },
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
        // Cool and misty: a blue-green bounce off the teal, a paler horizon,
        // the fog closer; golden hour a pale warm mist, still green underfoot.
        // The grade keeps the mist: a faint teal over the day with soft
        // blacks, a pale golden hour, a teal-blue night. Its golden sun is a
        // paler gold than the Forest's: the Forest's orange darkened the
        // blue-green lawn more than its models, so they stood out of it at
        // golden hour as at no other hour. By day the bounce is the lit
        // lawn's, a little lighter (#4819's look rows, doc 67 §14.12).
        times: {
            day: {
                ...CAMP_3D.look.times.day, hemiSky: 0xc2dcec, hemiGround: 0x5c7a68, horizon: 0xbcd6da, zenith: 0x5e98c8,
                grade: { tint: 0xf2fff8, saturation: 0.97, lift: 0x030806 },
            },
            golden: {
                ...CAMP_3D.look.times.golden, sun: 0xffc286, hemiGround: 0x6a6a4e, horizon: 0xd0c6b4,
                grade: { tint: 0xfff4e6, saturation: 1.02, lift: 0x0a0a07 },
            },
            night: {
                ...CAMP_3D.look.times.night, hemiGround: 0x3e6470, horizon: 0x16283c,
                grade: { tint: 0xdaeeff, saturation: 0.86, lift: 0x010408 },
            },
        },
        fog: { nearCap: 16, nearOfDraw: 0.3, farOfDraw: 0.95 },
    },
};

/**
 * What a camp wears in winter (`camp-season.config.ts`), once the Snow camp's
 * own (removed 2026-12-25; doc 67 §14.5): white
 * ground with cold gray rock on the steep, frosted conifers well off the
 * field (the painting has none on it), snow-capped rocks on the drifts, no
 * grass, ferns or flowers, a higher mountain rim kept low toward the lens,
 * a cold bright light with a bluer moon at night, and falling snow.
 */
export const WINTER_BIOME: CampBiome = {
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
            dirtA: 0xbac8da, dirtB: 0xaebcd0, rock: 0x99a0a8, mud: 0x8a9ab0, sand: 0xd0dae6,
        },
        rockSlope: 0.3,
        brightness: 0.04,
        // The carved dais under its snowflake, in the painting's lilac stone.
    },
    forest: {
        ...CAMP_3D.forest,
        variants: { oaks: 0, conifers: 4 },
        // None on the painting at all (its drifts are bare snow to the
        // edges, first review: a bank conifer filled the lens at the
        // arrival point), few just off it, a frosted wood on the
        // mountainsides past that.
        density: { nearWithin: 6, near: 0.06, midWithin: 22, mid: 0.5, far: 0.5 },
        // Already a thin wood: all of it grows, out to the same distance.
        grown: { within: 34, share: 1 },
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
            // Winter scrub under its snow: a frosted juniper, a frosted heath, a winterberry's red.
            shrubs: {
                upright: [0x1e3a3a, 0x4e706a, 0xeef2f6],
                spreading: [0x2a4448, 0x66848a, 0xe6eef4],
                flowering: [0x2a3e36, 0x4a6656, 0xd23a3a],
            },
        },
    },
    cover: {
        ...CAMP_3D.cover,
        flowerPatches: 0,
        ferns: 0,
        bushes: 60,
        // On the drifts and the mountainsides, never the field, from Medium up.
        shrubs: 50,
        shrubsFrom: CAMP_3D.grass.fromDensity,
        rocks: 160,
        pondRocks: 0,
        rockScale: { min: 0.3, spread: 0.7 },
        // The painting's lumps: pale blue ice-rock under a white cap.
        rockColour: 0x8aa2c4,
        moss: true,
        capColour: 0xf2f6fc,
        bankFootprint: 2.2,
        viewClear: 8,
        // Its bushes and shrubs in frosted clumps on the drifts and slopes, the field bare (#4818).
        clumps: SNOW_CLUMPS,
    },
    // Bare snow, as the painting is (§14.5): the frosted clumps on the drifts carry its variety.
    grass: { share: 0 },
    water: CAMP_3D.water,
    lightColumn: null,
    snowfall: { count: 1400, lowShare: 0.4, half: 14, height: 10, size: 0.07, speed: 0.9, colour: 0xf4f8ff },
    look: {
        // Cold and bright: a white sun, a strong blue bounce off the snow,
        // the exposure held down so the field keeps its shading; at night a
        // bluer moon and fill, the snow the night's brightest ground. Golden
        // hour is a rose alpenglow. The grade: a cold day, a rose golden
        // hour, and a gray night with no lift, whose blue is the moon's own
        // (the snow's dusk sits closest to its night: a bluer grade or a
        // lift would lift the night past it, `camp-3d-look.spec.ts`). The
        // day is held a little lower again (0.82 to 0.78, #4819's look rows,
        // doc 67 §14.12): the moonlit field sits in the curve's shoulder and
        // hardly darkens, so the models fell further behind it by night than
        // in any other camp. The night itself has no room: a brighter bounce
        // or exposure takes its dusk past three quarters of golden hour's.
        times: {
            day: {
                ...CAMP_3D.look.times.day,
                sun: 0xf6f8ff, sunIntensity: 2.6, elevationDeg: 42,
                hemiSky: 0xd4e4fa, hemiGround: 0xa8b8cc, horizon: 0xdce6f0, zenith: 0x6f9edc, sunGlow: 0x5a6070,
                exposure: 0.78, rim: 0xe6f0ff, rimStrength: 0.3,
                grade: { tint: 0xf6f8ff, saturation: 0.98, lift: 0x000000 },
            },
            golden: {
                ...CAMP_3D.look.times.golden,
                sun: 0xffba84, sunIntensity: 2.9,
                hemiSky: 0xc4cce6, hemiGround: 0xaa96a0, horizon: 0xecc8bc, zenith: 0x7f9ed0, exposure: 0.92,
                grade: { tint: 0xffece6, saturation: 1.03, lift: 0x0c0608 },
            },
            night: {
                ...CAMP_3D.look.times.night,
                sun: 0x9cb6ff, sunIntensity: 2.0,
                hemiSky: 0x6e8ccc, hemiGround: 0x546684, hemiIntensity: 1.6,
                horizon: 0x1c2a4c, zenith: 0x0a1634, sunGlow: 0x3a4c80, exposure: 1.2,
                rim: 0x88a4ff,
                grade: { tint: 0xf4f6ff, saturation: 0.85, lift: 0x000000 },
            },
        },
        fog: { nearCap: 20, nearOfDraw: 0.35, farOfDraw: 1.0 },
    },
};

/** The biome of every camp drawn in 3D; a camp not listed draws the Forest's. */
/**
 * Cliff Camp, the Cliff (doc 67 §14.7): a grass ledge high over the sky.
 * A pale sand trail runs east to west under a grass slope rising north to
 * a ridge, rail fences along the slope and the lip, a few round pines, and
 * the south edge a rock face falling into a sea of cloud. The heightmap
 * keeps the ledge one flat lawn and raises the slope; the world drops the
 * ground south of the painting's lip (`world.drop`) and lays the cloud
 * sea under it. The world round it: round pines only, on the ridge's far
 * side and the painting's three (`forest.anchors`); the trail and the yard
 * as sand; a high, clear sky with little fog.
 */
const CLIFF: CampBiome = {
    world: {
        ...CAMP_3D.world,
        hasPond: false,
        // The camera's side falls with the drop: no rim there at all.
        rimCameraSide: 0,
        pools: [],
        rim: { ...CAMP_3D.world.rim, height: 6 },
        // The painting: a bright yellow-green lawn, a pale sand trail, grey-tan rock.
        colours: {
            grassA: 0x92cc56, grassB: 0xa6d862, grassDry: 0xb4d468,
            dirtA: 0xe8dca0, dirtB: 0xd8c88a, rock: 0x9c9682, mud: 0x5a5a3a, sand: 0xe8dca0,
        },
        rockSlope: 0.3,
        brightness: 0.05,
        // The sand trail across the north of the ledge, west to east.
        trails: [{ points: [[0, 190], [120, 186], [264, 168], [420, 172], [560, 182], [680, 176], [792, 184]], halfWidth: 13 }],
        drop: {
            // The painting's grass lip, west to east: the face starts under it.
            lip: [[0, 388], [166, 388], [170, 365], [211, 365], [215, 342], [318, 342], [322, 323], [382, 323], [386, 341], [543, 341], [547, 363], [638, 363], [642, 388], [792, 388]],
            depth: 9,
            face: 24,
            clouds: { below: 7.5, colour: 0xffffff, shade: 0xb8c8dc, drift: 0.15 },
        },
    },
    forest: {
        ...CAMP_3D.forest,
        variants: { oaks: 0, conifers: 3 },
        roundConifers: true,
        // Back off the ledge's open ends, so a pine never fills the lens at the road.
        campMargin: 4,
        // The whole painting: only its own three pines stand on it.
        clear: [{ x: 0, y: 0, w: 792, h: 528 }],
        anchors: [
            { x: 22, y: 124, kind: 'conifer', scale: 0.95 },
            { x: 14, y: 326, kind: 'conifer', scale: 0.9 },
            { x: 88, y: 350, kind: 'conifer', scale: 1.0 },
        ],
        palettes: {
            conifers: [
                [0x1e5a34, 0x2e8a4a, 0x52c46a],
                [0x1c5430, 0x2a8044, 0x4cb862],
                [0x225e36, 0x32904e, 0x58c870],
            ],
            // Upland scrub: a bright juniper, a low heather in purple bloom, gorse in yellow flower.
            shrubs: {
                upright: [0x1c4a2c, 0x2e7a40, 0x66ae52],
                spreading: [0x3a5a2c, 0x748a48, 0xb08ac0],
                flowering: [0x2c5a2a, 0x5a8c34, 0xf4d24a],
            },
        },
    },
    cover: {
        ...CAMP_3D.cover,
        flowerPatches: 24,
        ferns: 10,
        bushes: 20,
        // A few windswept shrubs on the ridge and round the ledge's ends, from Medium up.
        shrubs: 30,
        shrubsFrom: CAMP_3D.grass.fromDensity,
        rocks: 30,
        pondRocks: 0,
        rockScale: { min: 0.3, spread: 0.5 },
        rockColour: 0xa49e8c,
        moss: false,
        bankFootprint: 2.2,
        viewClear: 6,
        // Its bushes and shrubs in a few low clumps, windswept (#4818).
        clumps: CLIFF_CLUMPS,
        // A ledge in the wind (owner 2026-11-23): four singles across the ledge, windflowers and lavender.
        wildFlowers: {
            meadow: [
                { species: 'windflower', colours: ['white', 'blue', 'purple'], weight: 3 },
                { species: 'lavender', colours: ['purple', 'blue'], weight: 2 },
            ],
            water: [],
            scatter: { singles: 4 },
        },
    },
    // A ledge in the wind, in blades (2026-11-23): bright yellow-green, more of it going to seed and dry at the tips.
    grass: {
        share: 0.5,
        blades: {
            // The ledge's ground is pale: both ends darker than it, so the blades read against it.
            tone: { sunlit: [0.9, 0.86, 0.64], deep: [0.56, 0.7, 0.76] },
            dry: { share: 0.012, patch: 0.1, colour: 0xdcc98a },
            kinds: { seed: 0.04, broad: 0.02 },
            floor: 0.4,
        },
    },
    water: CAMP_3D.water,
    lightColumn: null,
    look: {
        // High and open: a clear blue sky, the haze pushed far out. The
        // grade is the clearest: a richer day, the Forest's golden hour, a
        // crisp night that keeps more of its colour. Over the pale ledge the
        // day is held down and the night opened a little, and the bounce is
        // the sand's and the lawn's (#4819's look rows, doc 67 §14.12).
        times: {
            day: {
                ...CAMP_3D.look.times.day,
                hemiGround: 0xa29470, exposure: 0.9, horizon: 0xcfe4f6, zenith: 0x4f8ee0,
                grade: { tint: 0xffffff, saturation: 1.04, lift: 0x000000 },
            },
            golden: { ...CAMP_3D.look.times.golden, grade: { tint: 0xfff0e0, saturation: 1.05, lift: 0x0a0605 } },
            night: {
                ...CAMP_3D.look.times.night, hemiGround: 0x60687a, exposure: 1.3,
                grade: { tint: 0xe0e8ff, saturation: 0.9, lift: 0x020308 },
            },
        },
        fog: { nearCap: 40, nearOfDraw: 0.6, farOfDraw: 1.3 },
    },
};

export const CAMP_BIOMES: Readonly<Partial<Record<CampId, CampBiome>>> = {
    forest: FOREST,
    cavestop: CAVESTOP,
    spring: SPRING,
    cliff: CLIFF,
};

/** A terrain's biome; any terrain without a row draws the Forest's. */
export function campBiome(terrain: string): CampBiome {
    return CAMP_BIOMES[terrain as CampId] ?? FOREST;
}
