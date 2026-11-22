import { zoneDescriptor } from '../../core/scenes/district-kit/zone-descriptor';
import { ZONE_REGISTRY, type ZoneSlug, type ZoneTag } from './zones/zone-registry';
import { HOME_ZONE_ROWS } from './home-zone-rows';
import type { DistrictDescriptor } from '../../core/scenes/district-kit/district-descriptor';
import type { MapPoint } from '../../core/scenes/district-kit/district-map';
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
 * - `pond`   — only on ground that HAS water: the canyon's river and the
 *              spring's pool among the camps, and each home zone whose row
 *              says `water`. The rest simply do not have any, and the
 *              honest thing is to say so in the PICKER
 *              (`story.home.terrain.pond-elsewhere`) rather than paint a
 *              puddle in — Whiscash keeps his pier on the Landing, and a
 *              station that vanishes with a choice has to be named in the
 *              choice (doc 19 §7).
 *
 * A fifth, `wares` (Kecleon's furniture stall), stood here until the owner
 * took it off the base (2026-10-13) and the points were deleted from all
 * seven maps. The shop came back to the base with Sudowoodo on 2026-11-21,
 * but not onto the maps: `features/home/config/wares-stall.ts` holds one
 * point per camp.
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

/**
 * The camps a player may build on, and the only ground a base stands on
 * (`BaseTerrainId`). `peak` is absent — the dump has no collision for it.
 */
export type CampId =
    | 'forest'
    | 'canyon'
    | 'cliff'
    | 'snow'
    | 'garden'
    | 'spring'
    | 'cavestop';

/**
 * Only zone slugs with an authored, playable home map, in deed order: core
 * first, then each map batch's offered rows (`home-zones/index.ts`). The
 * rows are the source; this is their ids, still a literal union.
 */
export const HOME_ZONE_IDS = Object.freeze(
    HOME_ZONE_ROWS.map(row => row.id),
) satisfies readonly ZoneSlug[];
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
     * Two of the seven camps do: the canyon's river and the spring's pool.
     * A home zone does where its map authors a `pond` point (its row's
     * `water`). Everywhere else the pond is NOT mounted and the picker says
     * where it went, because a station that silently disappears with a
     * terrain choice is a feature the player loses without being told
     * (doc 19 §7).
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

/** Safari ties for the most Rescue Team assignments (15); first in table order. */
export const HOME_ZONES: readonly TerrainDef[] = HOME_ZONE_ROWS.map(({ id, water, spawn }) => ({
    id,
    nameKey: `story.home.terrain.${id}.name`,
    blurbKey: `story.home.terrain.${id}.blurb`,
    water,
    descriptor: zoneDescriptor(ZONE_REGISTRY.find(zone => zone.slug === id)!, {
        key: Scenes.Plot,
        cacheKey: terrainCacheKey(id),
        presence: 'plot',
        spawnDefault: spawn,
        spawns: { hub: 'spawn' },
        spawnFacings: { hub: 'left' },
        exits: { hub: { to: Scenes.HubWorld, spawnOnArrival: 'plot', intent: 'right' } },
    }),
}));

/**
 * Camps first, then the authored home zones: every ground the PLOT SCENE can
 * draw. Not the base picker's list — that is `CAMPS` alone
 * (`HomeTerrainService.options`); the home zones here are for the
 * developer map preview.
 */
export const TERRAINS: readonly TerrainDef[] = [...CAMPS, ...HOME_ZONES];

/**
 * The habitat tags a zone is filed under, in the friend-area order of the
 * zone registry. Time-of-day tags, `camp`, `arena` and `intro-candidate`
 * describe a map, not where it is, so they are not here.
 */
export const HABITAT_TAGS = [
    'plains', 'badlands', 'pond', 'forest', 'volcano', 'ruins', 'desert', 'lake',
    'river', 'mountain', 'swamp', 'cave', 'beach', 'ice', 'island', 'sea', 'sky',
] as const satisfies readonly ZoneTag[];
export type HabitatTag = (typeof HABITAT_TAGS)[number];

function isHabitatTag(tag: ZoneTag): tag is HabitatTag {
    return HABITAT_TAGS.some(habitat => habitat === tag);
}

/**
 * A base stands on one of the seven camps, and only on one of them (owner
 * 2026-11-05: "don't let us change our camps to something that doesn't
 * support 3d"). The camps are the ground the 3D camp view is built for —
 * flowers, crafting and the rest of the base's mechanics start there — so
 * the base is typed to them. The home-zone maps stay in this registry for
 * the developer map preview; as Friend Areas (doc 65) and story backgrounds
 * they are drawn by the zone scene, not as a base.
 */
export type BaseTerrainId = CampId;

/** The seven camps' ids, in picker order. */
export const CAMP_IDS: readonly CampId[] = CAMPS.map(camp => camp.id as CampId);

export function isCampId(value: unknown): value is CampId {
    return typeof value === 'string' && CAMP_IDS.some(id => id === value);
}

/**
 * The camp nearest in kind to each habitat. Plains go to the forest rather
 * than the garden: the garden is the narrowest camp, and a base that lands
 * somewhere it did not choose should land on room. Water of every kind goes
 * to the spring, the camp whose pool is a pond.
 */
export const HABITAT_CAMP: Readonly<Record<HabitatTag, CampId>> = {
    plains: 'forest',
    forest: 'forest',
    badlands: 'canyon',
    desert: 'canyon',
    volcano: 'canyon',
    ruins: 'cavestop',
    cave: 'cavestop',
    mountain: 'cliff',
    sky: 'cliff',
    ice: 'snow',
    pond: 'spring',
    lake: 'spring',
    river: 'spring',
    swamp: 'spring',
    beach: 'spring',
    island: 'spring',
    sea: 'spring',
};

/**
 * The camp nearest a zone, by the zone row's first habitat tag. Undefined
 * for a slug the zone registry does not hold, or one with no habitat tag.
 */
export function nearestCamp(slug: string): CampId | undefined {
    const tags = ZONE_REGISTRY.find(zone => zone.slug === slug)?.tags ?? [];
    const habitat = tags.find(isHabitatTag);
    return habitat ? HABITAT_CAMP[habitat] : undefined;
}

/** What a save that has never picked stands on — and what a bad value clamps to. */
export const DEFAULT_TERRAIN: BaseTerrainId = 'forest';

/**
 * Anything at all → the camp a base actually stands on.
 *
 * The clamp the save, `HomeSnapshot` and a peer's payload all go through. A
 * camp is itself. A zone slug — a home zone a save picked before 2026-11-05,
 * or the partner's friend area the plot grant used to write — is the camp
 * nearest it (`nearestCamp`), so an old base and a visit to it land on
 * ground of the same kind. Anything else, `../../etc/passwd` included, is the
 * forest: the id picks a descriptor out of this table and never builds a path.
 */
export function sanitizeBaseTerrain(value: unknown): BaseTerrainId {
    if (isCampId(value)) return value;
    return (typeof value === 'string' && nearestCamp(value)) || DEFAULT_TERRAIN;
}

/**
 * Does the stored ground need moving onto a camp? True for any non-empty
 * stored value that is not a camp: a home zone from before 2026-11-05, or a
 * value no build can draw. That save is offered one free Change of Ground
 * (`HomeTerrainService.stale`). Absent is not stale: it is a save that has
 * never been asked.
 */
export function isStaleBaseTerrain(value: unknown): boolean {
    return typeof value === 'string' && value !== '' && !isCampId(value);
}

export function getTerrain(id: string | undefined): TerrainDef | undefined {
    return TERRAINS.find(terrain => terrain.id === id);
}

/**
 * The descriptor-carrying row for any terrain, resolved with the default.
 * Takes a home zone too: the developer map preview stands the plot on one.
 */
export function terrainFor(id: string | undefined): TerrainDef {
    return getTerrain(id) ?? getTerrain(DEFAULT_TERRAIN)!;
}
