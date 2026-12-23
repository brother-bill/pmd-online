import type { CampSeason } from '../../../shared/config/pack-seasons.config';
import { groundCoverLook } from './camp-ground-cover.config';
import { campBiome, type CampBiome } from './camp-biome.config';

/**
 * What a season changes of a camp (owner, 2026-12-22): never where anything
 * stands, only what stands there. So the walls, the walk and the camera's
 * keep-outs are the camp's own all year, and a player's yard never has a
 * tree move onto it when a month turns.
 */

/** The pack's trees are fuller than the drawn ones, so fewer of them make the wood (owner: far fewer trees in a camp). */
const GROWN = { within: 32, share: 0.26, thin: 0.6 };

/** Each season's ground, over the camp's own. Winter's is the Snow camp's. */
const COLOURS: Readonly<Record<Exclude<CampSeason, 'winter'>, Partial<CampBiome['world']['colours']>>> = {
    spring: { grassA: 0x6fae3f, grassB: 0x9fd05a, grassDry: 0xc6d870 },
    summer: {},
    autumn: { grassA: 0x8f9a3c, grassB: 0xb8ac4a, grassDry: 0xcf9f48, dirtA: 0xc89060, dirtB: 0xab744a },
};

/** What lies fallen on the ground: petals in spring, nothing in summer, leaves (and more of them) in the fall. */
const FALLEN: Readonly<Record<Exclude<CampSeason, 'winter'>, { readonly share: number; readonly lawn: number; readonly colours?: readonly number[] }>> = {
    spring: { share: 0.05, lawn: 0.12, colours: [0xf6c3d6, 0xf9d7e3, 0xefa9c4, 0xfbe6ee, 0xf2b7cd] },
    summer: { share: 0, lawn: 0 },
    autumn: { share: 0.08, lawn: 0.22, colours: [0xb4541e, 0xd98a2b, 0x8f3a1c, 0xe0ab3c, 0xa8442a] },
};

/** `terrain`'s biome as it is in `season`. */
export function seasonBiome(terrain: string, season: CampSeason): CampBiome {
    const own = campBiome(terrain);
    // A camp whose wood is thin already (the Cave Stop, the Snow) keeps more of it.
    const forest = { ...own.forest, grown: { within: GROWN.within, share: own.forest.grown.share < 1 ? GROWN.share : GROWN.thin } };
    if (season !== 'winter') {
        const cover = groundCoverLook(terrain);
        return {
            ...own,
            forest,
            world: { ...own.world, colours: { ...own.world.colours, ...COLOURS[season] } },
            grass: { ...own.grass, cover: { ...cover, litter: { ...cover.litter, ...FALLEN[season] } } },
        };
    }
    const snow = campBiome('snow');
    return {
        ...own,
        forest,
        world: { ...own.world, colours: snow.world.colours, brightness: snow.world.brightness },
        cover: { ...own.cover, wildFlowers: undefined },
        grass: { share: 0 },
        look: snow.look,
        snowfall: snow.snowfall,
    };
}
