import type { CampSeason } from '../../../shared/config/week-season';
import type { CampBiome } from './camp-biome.config';

/** What a laid-out camp changes of its biome: nothing scattered by itself near the camp, and its own light. */
const BARE = { ferns: 0, bushes: 0, shrubs: 0, rocks: 0, pondRocks: 0, flowerPatches: 0, clumps: undefined, hedges: undefined } as const;

/** A cavern: rock ground, no lawn, no sky, one dim cold light from the hole in its roof and the glow of what grows there. */
function cavern(biome: CampBiome): CampBiome {
    const dim = (time: 'day' | 'golden' | 'night', key: { sun: number; sunIntensity: number; hemi: number; exposure: number }) => ({
        ...biome.look.times[time],
        sun: key.sun, sunIntensity: key.sunIntensity, elevationDeg: 66,
        hemiSky: 0x5a78b8, hemiGround: 0x3c3a5c, hemiIntensity: key.hemi,
        horizon: 0x1d3264, zenith: 0x05070f, sunGlow: 0x101828, exposure: key.exposure,
        rim: 0x6fa8ff, rimStrength: 0.7,
        grade: { tint: 0xe8eeff, saturation: 1.05, lift: 0x02030a },
    });
    return {
        ...biome,
        world: {
            ...biome.world,
            rimCameraSide: 0,
            hills: { ...biome.world.hills, amplitude: 0.5, detailAmplitude: 0.3 },
            rim: { from: 0, to: 26, power: 1.2, height: 12, campRadius: 6 },
            colours: { grassA: 0x5b6478, grassB: 0x6d7890, grassDry: 0x4e586e, dirtA: 0x7d7a86, dirtB: 0x67657a, rock: 0x3d4358, mud: 0x2a3348, sand: 0x5d687e },
        },
        forest: { ...biome.forest, density: { ...biome.forest.density, near: 0, mid: 0, far: 0 } },
        cover: { ...biome.cover, ...BARE, wildFlowers: undefined },
        grass: { share: 0 },
        snowfall: undefined,
        // The day through the hole in the roof, on the lake behind the house.
        lightColumn: { x: 316, y: -20, radius: 1.7, height: 30, colour: 0xcfe4ff, strength: { day: 0.3, golden: 0.28, night: 0.18 }, glowRadius: 2.6 },
        water: { shallow: 0x3fd0d8, deep: 0x124c82, foam: 0xbfeaff, nightShallow: 0x2a9ab8, nightDeep: 0x10407a, nightFoam: 0x9fd0f0 },
        look: {
            ...biome.look,
            fog: { nearCap: 15, nearOfDraw: 0.13, farOfDraw: 0.42 },
            air: {
                day: { haze: 0x25407a, near: 1, far: 1.15, band: 0.3, mist: 0.004 },
                golden: { haze: 0x3a3568, near: 1, far: 1.1, band: 0.3, mist: 0.005 },
                night: { haze: 0x16285a, near: 0.95, far: 1, band: 0.3, mist: 0.006 },
            },
            times: {
                day: dim('day', { sun: 0xcfe2ff, sunIntensity: 1.5, hemi: 0.95, exposure: 1.1 }),
                golden: dim('golden', { sun: 0xffc48a, sunIntensity: 1.4, hemi: 0.85, exposure: 1.1 }),
                night: dim('night', { sun: 0x8fa8ff, sunIntensity: 0.9, hemi: 0.8, exposure: 1.15 }),
            },
        },
    };
}

export function layoutLook(terrain: string, season: CampSeason | null, biome: CampBiome): CampBiome {
    void season;
    if (terrain === 'cavestop') return cavern(biome);
    return {
        ...biome,
        // The lawn runs up the banks too: the layout says where the wood stands.
        world: { ...biome.world, bankMinHeight: 99 },
        forest: { ...biome.forest, density: { nearWithin: 13, near: 0, midWithin: 30, mid: 0.75, far: 0.7 } },
        cover: { ...biome.cover, ...BARE },
    };
}
