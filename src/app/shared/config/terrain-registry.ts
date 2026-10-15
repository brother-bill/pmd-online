import { zoneDescriptor } from '../../core/scenes/zone/zone-descriptor';
import { ZONE_REGISTRY, type ZoneSlug } from './zone-registry';
import type { DistrictDescriptor } from '../../core/scenes/district/district-descriptor';
import type { MapPoint } from '../../core/scenes/district/district-map';
import { Scenes } from '../enums/scenes';
import {
    CANYON_BGM,
    CAVESTOP_BGM,
    CLIFF_BGM,
    FOREST_BGM,
    GARDEN_BGM,
    SNOW_BGM,
    SPRING_BGM,
} from './music-registry';

/**
 * The ground a base stands on (design doc 33 §3, W5a).
 *
 * A base is a terrain, a house, a yard and an interior. This file is the
 * first of those: PMD's **friend-area camps**, converted 1:1 out of the PMDO
 * dump (doc 33 §2) and offered to the player at the cabin deed. Each one is a
 * `DistrictScene` descriptor and nothing more — the plumbing is doc 32's, and
 * what a camp states for itself is its painting, its music, the road back to
 * the square and where the three things a base needs stand on it.
 *
 * ## The authored points
 *
 * Every terrain map carries them on its own "Stations" object layer, authored
 * for W5a against the shipped collision (`pnpm run emit:map-obstacles <map>`
 * freezes that geometry and `terrain-station-reach.spec.ts` walks to each
 * from `spawn`):
 *
 * - `spawn`  — where the square's west road puts you down;
 * - `house`  — the structure's DOOR, i.e. the sprite's bottom-centre cell;
 * - `sign`   — the visiting signpost, at the exit;
 * - `pond`   — only on a camp that HAS water: the canyon's river and the
 *              spring's pool. The other five simply do not have any, and the
 *              honest thing is to say so in the PICKER
 *              (`story.home.terrain.pond-elsewhere`) rather than paint a
 *              puddle in — Whiscash keeps his pier on the Landing, and a
 *              station that vanishes with a choice has to be named in the
 *              choice (doc 19 §7).
 *
 * A fifth, `wares` (Kecleon's furniture stall), stood here until the owner
 * took it off the base (2026-10-13): the shop is Sudowoodo's on the square
 * now, and the points were deleted from all seven maps.
 *
 * ## Why the exit is not PMDO's own rect
 *
 * PMDO's `north_exit`/`south_exit`/`east_exit` rects sit on the literal map
 * edge, which on most of these camps is *inside* the tree band or the boulder
 * wall the converter turned into collision — a player can never overlap them.
 * (The Landing hit the same thing and narrowed its rect in `south.json`; doc
 * 32 §6 H3 says so.) So each map gained one `hub` rect, laid across the last
 * strip the walker can actually reach on the EAST side of the clearing,
 * with `spawn` just west of it. All camps are west of the square, regardless
 * of which edge PMDO originally used. The solid scenery beyond that strip
 * stays solid; neither the arrival nor the exit belongs inside it.
 */

/** The camps a player may build on. `peak` is absent — the dump has no collision for it. */
export type CampId =
    | 'forest'
    | 'canyon'
    | 'cliff'
    | 'snow'
    | 'garden'
    | 'spring'
    | 'cavestop';

/**
 * Only zone slugs with an authored, playable home map: the friend area of
 * every partner the deed can hand out, and of every species those partners
 * evolve into, plus the primary-type fallback zones (`terrain-descriptor.spec.ts`
 * derives both sets). Safari and the original fourteen keep their order;
 * the six authored fallback maps follow them.
 */
export const HOME_ZONE_IDS = [
    'safari',
    'beau-plains',
    'darkness-ridge',
    'dragon-cave',
    'energetic-forest',
    'mt-cleft',
    'mt-deepgreen',
    'mt-discipline',
    'overgrown-forest',
    'peanut-swamp',
    'rub-a-dub-river',
    'scorched-plains',
    'transform-forest',
    'turtleshell-pond',
    'frigid-cavern',
    'poison-swamp',
    'flyaway-forest',
    'sky-blue-plains',
    'boulder-cave',
    'magnetic-quarry',
] as const satisfies readonly ZoneSlug[];
export type HomeZoneId = (typeof HOME_ZONE_IDS)[number];
export type TerrainId = CampId | HomeZoneId;

export function isHomeZone(id: TerrainId): id is HomeZoneId {
    return HOME_ZONE_IDS.some(zone => zone === id);
}

export interface TerrainDef {
    id: TerrainId;
    /** Display name at the deed and in the Wares row. */
    nameKey: string;
    /** One line of what standing there is like — the picker's whole pitch. */
    blurbKey: string;
    /**
     * Does this camp have water the pond station can stand on?
     *
     * Two of the seven camps do: the canyon's river and the spring's pool,
     * and three of the home zones: Peanut Swamp, Rub-a-Dub River and
     * Turtleshell Pond. Everywhere else the pond is NOT mounted and the picker says where it went,
     * because a station that silently disappears with a terrain choice is a
     * feature the player loses without being told (doc 19 §7).
     */
    water: boolean;
    descriptor: DistrictDescriptor;
}

/** Texture/tilemap cache prefix for a terrain — never the scene key. */
export function terrainCacheKey(id: TerrainId): string {
    return `plot-${id}`;
}

/**
 * One camp, as a descriptor.
 *
 * Every terrain is the same shape, so it is built rather than typed seven
 * times: the only things that differ are the painting, the music, the
 * arrival point and whether the map draws an above-player layer.
 */
function camp(
    id: CampId,
    bgm: string,
    spawnDefault: MapPoint,
    options: { imageAbove?: boolean } = {},
): DistrictDescriptor {
    return {
        // The scene key stays `PlotScene` — there is one west road, whatever
        // ground it leads to — so the CACHE key is what a terrain varies.
        // Without it the second terrain a player picks would draw the first
        // one's painting: `load.image` skips a key it already holds.
        key: Scenes.Plot,
        cacheKey: terrainCacheKey(id),
        mapJson: `maps/${id}.json`,
        image: `feature/district/${id}.png`,
        ...(options.imageAbove ? { imageAbove: `feature/district/${id}-above.png` } : {}),
        // Native 24px art at zoom 3, the districts' framing (doc 32 §2).
        // Canyon is authored on an 8px collision grid and drawn at the same
        // scale — the painting IS the map, so the grid is metadata.
        zoom: 3,
        bgm,
        presence: 'plot',
        spawnDefault,
        spawns: { hub: 'spawn' },
        spawnFacings: { hub: 'left' },
        exits: {
            hub: {
                to: Scenes.HubWorld,
                spawnOnArrival: 'plot',
                intent: 'right',
            },
        },
    };
}

/**
 * The seven camps, in picker order: the four open ones first (a first-time
 * owner wants room), then the two with water, then the narrow one.
 *
 * Music is PMDO's own `music` map property mapped onto the soundtrack
 * library's **Friend Area** themes — which is not a liberty, it is the
 * literal translation: these maps ARE the friend areas, and `Base Town.ogg`
 * over a forest camp is Friend Area - Forest. Each track was checked live on
 * the CDN (2026-09-15).
 */
export const CAMPS: readonly TerrainDef[] = [
    {
        id: 'forest',
        nameKey: 'story.home.terrain.forest.name',
        blurbKey: 'story.home.terrain.forest.blurb',
        water: false,
        descriptor: camp('forest', FOREST_BGM, { x: 350, y: 304 }),
    },
    {
        id: 'cliff',
        nameKey: 'story.home.terrain.cliff.name',
        blurbKey: 'story.home.terrain.cliff.blurb',
        water: false,
        descriptor: camp('cliff', CLIFF_BGM, { x: 756, y: 348 }),
    },
    {
        id: 'cavestop',
        nameKey: 'story.home.terrain.cavestop.name',
        blurbKey: 'story.home.terrain.cavestop.blurb',
        water: false,
        descriptor: camp('cavestop', CAVESTOP_BGM, { x: 366, y: 304 }),
    },
    {
        id: 'snow',
        nameKey: 'story.home.terrain.snow.name',
        blurbKey: 'story.home.terrain.snow.blurb',
        water: false,
        // The ice pillars are an ABOVE-player layer: you walk behind them.
        descriptor: camp('snow', SNOW_BGM, { x: 542, y: 192 }, { imageAbove: true }),
    },
    {
        id: 'canyon',
        nameKey: 'story.home.terrain.canyon.name',
        blurbKey: 'story.home.terrain.canyon.blurb',
        water: true,
        descriptor: camp('canyon', CANYON_BGM, { x: 1116, y: 388 }),
    },
    {
        id: 'spring',
        nameKey: 'story.home.terrain.spring.name',
        blurbKey: 'story.home.terrain.spring.blurb',
        water: true,
        descriptor: camp('spring', SPRING_BGM, { x: 374, y: 320 }),
    },
    {
        id: 'garden',
        nameKey: 'story.home.terrain.garden.name',
        blurbKey: 'story.home.terrain.garden.blurb',
        water: false,
        descriptor: camp('garden', GARDEN_BGM, { x: 230, y: 240 }),
    },
] as const;

/**
 * What a home zone states for itself. `spawn` is the map's own authored
 * `spawn` point, repeated so the descriptor's fallback lands on the same
 * cell; `water` is true only where the map authors a `pond` point.
 */
const HOME_ZONE_METADATA: Readonly<Record<HomeZoneId, { water: boolean; spawn: MapPoint }>> = {
    'safari': { water: false, spawn: { x: 440, y: 260 } },
    'beau-plains': { water: false, spawn: { x: 432, y: 232 } },
    'darkness-ridge': { water: false, spawn: { x: 408, y: 88 } },
    'dragon-cave': { water: false, spawn: { x: 368, y: 272 } },
    'energetic-forest': { water: false, spawn: { x: 316, y: 216 } },
    'mt-cleft': { water: false, spawn: { x: 400, y: 96 } },
    'mt-deepgreen': { water: false, spawn: { x: 344, y: 272 } },
    'mt-discipline': { water: false, spawn: { x: 384, y: 192 } },
    'overgrown-forest': { water: false, spawn: { x: 312, y: 216 } },
    'peanut-swamp': { water: true, spawn: { x: 296, y: 208 } },
    'rub-a-dub-river': { water: true, spawn: { x: 264, y: 296 } },
    'scorched-plains': { water: false, spawn: { x: 408, y: 216 } },
    'transform-forest': { water: false, spawn: { x: 282, y: 224 } },
    'turtleshell-pond': { water: true, spawn: { x: 448, y: 312 } },
    'frigid-cavern': { water: false, spawn: { x: 432, y: 160 } },
    'poison-swamp': { water: false, spawn: { x: 368, y: 192 } },
    'flyaway-forest': { water: false, spawn: { x: 304, y: 184 } },
    'sky-blue-plains': { water: false, spawn: { x: 360, y: 220 } },
    'boulder-cave': { water: false, spawn: { x: 304, y: 328 } },
    'magnetic-quarry': { water: false, spawn: { x: 384, y: 200 } },
};

/** Safari ties for the most Rescue Team assignments (15); first in table order. */
export const HOME_ZONES: readonly TerrainDef[] = HOME_ZONE_IDS.map(id => ({
    id,
    nameKey: `story.home.terrain.${id}.name`,
    blurbKey: `story.home.terrain.${id}.blurb`,
    water: HOME_ZONE_METADATA[id].water,
    descriptor: zoneDescriptor(ZONE_REGISTRY.find(zone => zone.slug === id)!, {
        key: Scenes.Plot,
        cacheKey: terrainCacheKey(id),
        presence: 'plot',
        spawnDefault: HOME_ZONE_METADATA[id].spawn,
        spawns: { hub: 'spawn' },
        spawnFacings: { hub: 'left' },
        exits: { hub: { to: Scenes.HubWorld, spawnOnArrival: 'plot', intent: 'right' } },
    }),
}));

/** Camps first, then the authored home zones. */
export const TERRAINS: readonly TerrainDef[] = [...CAMPS, ...HOME_ZONES];

/** What a save that has never picked stands on — and what a bad value clamps to. */
export const DEFAULT_TERRAIN: TerrainId = 'forest';

export function getTerrain(id: string | undefined): TerrainDef | undefined {
    return TERRAINS.find(terrain => terrain.id === id);
}

/**
 * Anything at all → a terrain this build can actually draw.
 *
 * The clamp `HomeSnapshot` and the save both go through: a peer naming
 * `../../etc/passwd` as their ground gets the default forest, because the id
 * is used to pick a descriptor out of this table and never to build a path.
 */
export function sanitizeTerrainId(value: unknown): TerrainId {
    return typeof value === 'string' && getTerrain(value) ? (value as TerrainId) : DEFAULT_TERRAIN;
}

/** The terrain a base stands on, resolved with the default. */
export function terrainFor(id: string | undefined): TerrainDef {
    return getTerrain(id) ?? getTerrain(DEFAULT_TERRAIN)!;
}
