import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../../../shared/config/friend-areas.config';
import SAFARI from '../../../../../public/maps/zone-safari.json';
import BEAU_PLAINS from '../../../../../public/maps/zone-beau-plains.json';
import DARKNESS_RIDGE from '../../../../../public/maps/zone-darkness-ridge.json';
import DRAGON_CAVE from '../../../../../public/maps/zone-dragon-cave.json';
import ENERGETIC_FOREST from '../../../../../public/maps/zone-energetic-forest.json';
import MT_CLEFT from '../../../../../public/maps/zone-mt-cleft.json';
import MT_DEEPGREEN from '../../../../../public/maps/zone-mt-deepgreen.json';
import MT_DISCIPLINE from '../../../../../public/maps/zone-mt-discipline.json';
import OVERGROWN_FOREST from '../../../../../public/maps/zone-overgrown-forest.json';
import PEANUT_SWAMP from '../../../../../public/maps/zone-peanut-swamp.json';
import RUB_A_DUB_RIVER from '../../../../../public/maps/zone-rub-a-dub-river.json';
import SCORCHED_PLAINS from '../../../../../public/maps/zone-scorched-plains.json';
import TRANSFORM_FOREST from '../../../../../public/maps/zone-transform-forest.json';
import TURTLESHELL_POND from '../../../../../public/maps/zone-turtleshell-pond.json';
import FRIGID_CAVERN from '../../../../../public/maps/zone-frigid-cavern.json';
import POISON_SWAMP from '../../../../../public/maps/zone-poison-swamp.json';
import FLYAWAY_FOREST from '../../../../../public/maps/zone-flyaway-forest.json';
import SKY_BLUE_PLAINS from '../../../../../public/maps/zone-sky-blue-plains.json';
import BOULDER_CAVE from '../../../../../public/maps/zone-boulder-cave.json';
import MAGNETIC_QUARRY from '../../../../../public/maps/zone-magnetic-quarry.json';
import { describe, expect, it } from 'vitest';
import CANYON from '../../../../../public/maps/canyon.json';
import CAVESTOP from '../../../../../public/maps/cavestop.json';
import CLIFF from '../../../../../public/maps/cliff.json';
import FOREST from '../../../../../public/maps/forest.json';
import GARDEN from '../../../../../public/maps/garden.json';
import SNOW from '../../../../../public/maps/snow.json';
import SPRING from '../../../../../public/maps/spring.json';
import { readDistrictMap } from '../district/district-map';
import type { TiledMapJson } from '../district/district-map';
import { districtCacheKey } from '../district/district-descriptor';
import {
    CAMPS,
    HOME_ZONES,
    HOME_ZONE_IDS,
    isHomeZone,
    terrainFor,
    DEFAULT_TERRAIN,
    TERRAINS,
    getTerrain,
    sanitizeTerrainId,
    terrainCacheKey,
} from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { HOUSES, houseForTier, sanitizeHouseId } from '../../../shared/config/house-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { HUB_DESCRIPTOR } from '../hub-world/square-stations';
import { PARTNER_CANDIDATES } from '../../../shared/config/partner-registry';
import { ZONE_REGISTRY } from '../../../shared/config/zone-registry';
import { pmdGenerations } from '../../../shared/lib/pokemon-data/pmd-generations';
import { friendAreaFor } from '../../../shared/lib/zone/friend-area';
import { zoneMusic } from '../zone/zone-descriptor';

/**
 * Every camp a base can stand on actually parses (design doc 33 §2/§3, W5a).
 *
 * Seven descriptors, seven `public/maps/*.json`, and one question asked of
 * each pair: does the map carry the four things the base needs, and does the
 * descriptor name them correctly?
 *
 * This is a DESCRIPTOR spec, not a scene spec, for the reason
 * `district.scene.spec.ts` gives at length: `PlotScene` is a Phaser scene
 * whose base class injects a dozen services, and every number here comes off
 * the map reader, which is pure. `terrain-station-reach.spec.ts` is the other
 * half — it asks whether a player can WALK to the points this one proves are
 * on the map.
 *
 * The maps themselves are PMDO's, converted 1:1 and then authored for W5a:
 * each gained a `spawn`/`house`/`sign` point (plus `pond` on the two with
 * water) and one `hub` exit rect at the eastern edge of walkable ground.
 * That authoring is what this spec guards.
 */

const MAPS: Record<TerrainId, TiledMapJson> = {
    safari: SAFARI as unknown as TiledMapJson,
    'beau-plains': BEAU_PLAINS as unknown as TiledMapJson,
    'darkness-ridge': DARKNESS_RIDGE as unknown as TiledMapJson,
    'dragon-cave': DRAGON_CAVE as unknown as TiledMapJson,
    'energetic-forest': ENERGETIC_FOREST as unknown as TiledMapJson,
    'mt-cleft': MT_CLEFT as unknown as TiledMapJson,
    'mt-deepgreen': MT_DEEPGREEN as unknown as TiledMapJson,
    'mt-discipline': MT_DISCIPLINE as unknown as TiledMapJson,
    'overgrown-forest': OVERGROWN_FOREST as unknown as TiledMapJson,
    'peanut-swamp': PEANUT_SWAMP as unknown as TiledMapJson,
    'rub-a-dub-river': RUB_A_DUB_RIVER as unknown as TiledMapJson,
    'scorched-plains': SCORCHED_PLAINS as unknown as TiledMapJson,
    'transform-forest': TRANSFORM_FOREST as unknown as TiledMapJson,
    'turtleshell-pond': TURTLESHELL_POND as unknown as TiledMapJson,
    'frigid-cavern': FRIGID_CAVERN as unknown as TiledMapJson,
    'poison-swamp': POISON_SWAMP as unknown as TiledMapJson,
    'flyaway-forest': FLYAWAY_FOREST as unknown as TiledMapJson,
    'sky-blue-plains': SKY_BLUE_PLAINS as unknown as TiledMapJson,
    'boulder-cave': BOULDER_CAVE as unknown as TiledMapJson,
    'magnetic-quarry': MAGNETIC_QUARRY as unknown as TiledMapJson,
    forest: FOREST as unknown as TiledMapJson,
    canyon: CANYON as unknown as TiledMapJson,
    cliff: CLIFF as unknown as TiledMapJson,
    snow: SNOW as unknown as TiledMapJson,
    garden: GARDEN as unknown as TiledMapJson,
    spring: SPRING as unknown as TiledMapJson,
    cavestop: CAVESTOP as unknown as TiledMapJson,
};

describe('the base terrains (doc 33 §2/§3, W5a)', () => {
    it('offers all seven camps the dump gave collision for, and not `peak`', () => {
        expect(CAMPS.map(terrain => terrain.id)).toEqual([
            'forest',
            'cliff',
            'cavestop',
            'snow',
            'canyon',
            'spring',
            'garden',
        ]);
        // `peak` ships with NO obstacle layer (doc 33 §2), so a base on it
        // would have no walls anywhere. It is not in the union, which means
        // it cannot be picked, stored or arrive in a snapshot.
        expect(getTerrain('peak')).toBeUndefined();
    });

    it('authors a home in an area with the most assigned partners', () => {
        const counts = new Map<string, number>();
        for (const area of Object.values(RT_FRIEND_AREA_BY_SPECIES)) {
            if (!area) continue;
            counts.set(area, (counts.get(area) ?? 0) + 1);
        }
        expect(counts.get(HOME_ZONES[0].id)).toBe(Math.max(...counts.values()));
    });

    it('authors exactly the partner evolution homes and all primary-type fallback zones', () => {
        // The deed offers the friend area of the partner a player can be
        // handed, and of every species that line becomes — a Bulbasaur that
        // evolves still has its plains to go home to. A zone outside that
        // set may still be required by the explicit primary-type fallback
        // table. Require their union, without dropping any partner coverage.
        const dex = pmdGenerations.get(9).species;
        const species = new Set<string>();
        const homes = new Set<string>();
        const visit = (name: string): void => {
            if (species.has(name)) return;
            species.add(name);
            homes.add(friendAreaFor(name));
            for (const evolved of dex.get(name)?.evos ?? []) visit(evolved);
        };
        for (const partner of PARTNER_CANDIDATES) visit(partner);
        for (const fallback of Object.values(TYPE_FALLBACK_ZONE)) homes.add(fallback);
        expect(new Set(HOME_ZONE_IDS)).toEqual(homes);
        expect(HOME_ZONES.map(terrain => terrain.id)).toEqual([...HOME_ZONE_IDS]);
        expect(HOME_ZONE_IDS.slice(0, 14)).toEqual([
            'safari', 'beau-plains', 'darkness-ridge', 'dragon-cave',
            'energetic-forest', 'mt-cleft', 'mt-deepgreen', 'mt-discipline',
            'overgrown-forest', 'peanut-swamp', 'rub-a-dub-river', 'scorched-plains',
            'transform-forest', 'turtleshell-pond',
        ]);
    });

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: the map carries the points a base needs, and no wares stall',
        (id, terrain) => {
            const map = readDistrictMap(MAPS[id]);

            // The arrival point, the door and the sign. A missing one is not
            // a design choice on a painted map — it is authoring that did not
            // happen, and the scene warns about exactly these.
            for (const name of ['spawn', 'house', 'sign']) {
                expect(map.anchors.get(name), `${id}.json '${name}' point`).toBeDefined();
            }
            // Kecleon's furniture stall left the base (owner 2026-10-13): the
            // shop is Sudowoodo's on the square, and the yard has the ground.
            expect(map.anchors.get('wares'), `${id}.json still has a wares point`).toBeUndefined();

            // The pond belongs to the WATER, not to the map: a point on a dry
            // camp would put Whiscash in a snowfield, and a camp with water
            // and no point would lose the station silently.
            expect(!!map.anchors.get('pond'), `${id} pond point`).toBe(terrain.water);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: the road home is a rect on the map, not a descriptor fallback',
        (id, terrain) => {
            const map = readDistrictMap(MAPS[id]);
            const exit = terrain.descriptor.exits['hub'];
            expect(Object.keys(terrain.descriptor.exits)).toEqual(['hub']);
            expect(exit.to).toBe(Scenes.HubWorld);
            expect(exit.spawnOnArrival).toBe('plot');
            // Every terrain is WEST of the square, whatever edge PMDO used.
            const outward = HUB_DESCRIPTOR.exits['plot'];
            expect(outward.to).toBe(terrain.descriptor.key);
            expect(outward.intent).toBe('left');
            expect(terrain.descriptor.spawns?.[outward.spawnOnArrival]).toBe('spawn');
            expect(terrain.descriptor.spawnFacings?.[outward.spawnOnArrival]).toBe('left');
            expect(exit.intent).toBe('right');
            expect(HUB_DESCRIPTOR.spawns?.[exit.spawnOnArrival]).toBe('spawn-west');
            expect(HUB_DESCRIPTOR.spawnFacings?.[exit.spawnOnArrival]).toBe('right');
            const rect = map.exits.get('hub');
            expect(rect, `${id}.json 'hub' exit rect`).toBeDefined();
            expect(rect!.w).toBeGreaterThan(0);
            expect(rect!.h).toBeGreaterThan(0);
            // …and inside the map, or a player walks into a rect they can
            // never overlap (which is why PMDO's own edge rects were left
            // alone and this one was authored).
            expect(rect!.x).toBeGreaterThanOrEqual(0);
            expect(rect!.y).toBeGreaterThanOrEqual(0);
            expect(rect!.x + rect!.w).toBeLessThanOrEqual(map.widthPx);
            expect(rect!.y + rect!.h).toBeLessThanOrEqual(map.heightPx);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: the descriptor draws the painting the map declares',
        (id, terrain) => {
            const map = readDistrictMap(MAPS[id]);
            const descriptor = terrain.descriptor;
            expect(descriptor.image).toBe(map.belowImage);
            // An `Above Player` layer is a real thing on exactly one camp
            // (snow's ice pillars); a descriptor that forgot it would draw
            // the player over them, and one that invented it would 404.
            expect(descriptor.imageAbove).toBe(map.aboveImage);
            expect(descriptor.mapJson).toBe(`maps/${isHomeZone(id) ? 'zone-' : ''}${id}.json`);
            expect(descriptor.zoom).toBe(isHomeZone(id) ? 4 : 3);
            expect(descriptor.presence).toBe('plot');
            expect(descriptor.spawnDefault).toEqual(map.anchors.get('spawn'));
        },
    );

    it('every camp keeps its own loader keys under one scene key', () => {
        // The bug this prevents: `load.image` is a no-op for a key it already
        // holds, so seven camps sharing `PlotScene-below` would mean the
        // second terrain a player picks draws the first one's painting.
        const keys = new Set(TERRAINS.map(terrain => districtCacheKey(terrain.descriptor)));
        expect(keys.size).toBe(TERRAINS.length);
        for (const terrain of TERRAINS) {
            // …and the SCENE key stays the plot's: there is one west road.
            expect(terrain.descriptor.key).toBe(Scenes.Plot);
            expect(districtCacheKey(terrain.descriptor)).toBe(terrainCacheKey(terrain.id));
            expect(districtCacheKey(terrain.descriptor)).not.toBe(Scenes.Plot);
        }
    });

    it('gives every camp its own track, all of them distinct', () => {
        const tracks = CAMPS.map(terrain => terrain.descriptor.bgm);
        expect(new Set(tracks).size).toBe(tracks.length);
        for (const track of tracks) {
            // `<game>/<slug>`, which is what MusicService resolves a URL from.
            expect(track).toMatch(/^[a-z_]+\/[a-z0-9-]+$/);
        }
    });

    it.each(HOME_ZONES.map(terrain => [terrain.id, terrain] as const))(
        '%s: a home plays its own zone\'s music',
        (id, terrain) => {
            // Homes share tracks where their zones do (two forests, two
            // plains), so the rule is the zone's, not distinctness.
            const row = ZONE_REGISTRY.find(zone => zone.slug === id)!;
            expect(terrain.descriptor.bgm).toBe(zoneMusic(row));
        },
    );

    it('clamps any terrain or structure id to something this build can draw', () => {
        // The MP-1 rule, for the two fields W5a put on the wire: a peer
        // naming a camp we do not ship sends us to the default, because the
        // id picks a row out of a table and is never a path or a URL.
        expect(sanitizeTerrainId('snow')).toBe('snow');
        expect(sanitizeTerrainId('safari')).toBe('safari');
        expect(terrainFor('safari')).toBe(HOME_ZONES[0]);
        expect(sanitizeTerrainId('energetic-forest')).toBe('energetic-forest');
        expect(sanitizeTerrainId('waterfall-lake')).toBe(DEFAULT_TERRAIN);
        expect(sanitizeTerrainId('peak')).toBe(DEFAULT_TERRAIN);
        expect(sanitizeTerrainId('../../../etc/passwd')).toBe(DEFAULT_TERRAIN);
        expect(sanitizeTerrainId(undefined)).toBe(DEFAULT_TERRAIN);
        expect(sanitizeTerrainId(42)).toBe(DEFAULT_TERRAIN);

        expect(sanitizeHouseId('dome')).toBe('dome');
        expect(sanitizeHouseId('mansion')).toBe('house');
        expect(sanitizeHouseId(null)).toBe('house');
    });

    it('stands a tent at tier 0 and never a structure above the tier', () => {
        // Tier 0 is a campsite whatever the save says.
        expect(houseForTier('dome', 0).id).toBe('tent');
        expect(houseForTier('house', 0).id).toBe('tent');
        // A structure the player has not reached degrades to the plain
        // house rather than refusing to draw — a save from a later build is
        // still a save we can put a roof on.
        expect(houseForTier('hut', 1).id).toBe('house');
        expect(houseForTier('dome', 2).id).toBe('dome');
        // …and a tent explicitly stored above tier 0 is a house: the tent is
        // what tier 0 IS, not a structure you may choose to keep.
        expect(houseForTier('tent', 2).id).toBe('house');
    });

    it('names every structure sheet without guessing at its suffix', () => {
        for (const house of HOUSES) {
            // `.None`/`.Flip` is a fact about how the dump cut the sheet, and
            // a wrong guess is a base with no house on it. Both the shipped
            // ones are checked against the committed objects manifest by
            // `sprite-load-meter`'s fixture family; here the rule is only
            // that a row states one at all.
            expect(house.sheet).toMatch(/\.(None|Flip)$/);
            expect(house.art.w).toBeGreaterThan(0);
            expect(house.art.h).toBeGreaterThan(0);
        }
        // The two the operator still has to crop are marked, so the picker
        // can hide a promise instead of offering it. The sixteen starter
        // tents were too until their art landed (#1583, 2026-10-06).
        expect(HOUSES.filter(house => house.awaitingArt).map(house => house.id)).toEqual([
            'dome',
            'hut',
        ]);
    });
});
