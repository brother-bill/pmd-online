import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../../../shared/config/zones/friend-areas.config';
import { describe, expect, it } from 'vitest';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import { terrainMapJson, zonePainting } from '../../../../testing/home-zone-maps';
import { districtCacheKey } from '../../../core/scenes/district-kit/district-descriptor';
import {
    CAMPS,
    HOME_ZONES,
    HOME_ZONE_IDS,
    isHomeZone,
    terrainFor,
    DEFAULT_TERRAIN,
    TERRAINS,
    getTerrain,
    sanitizeBaseTerrain,
    isStaleBaseTerrain,
    terrainCacheKey,
} from '../../../shared/config/terrain-registry';
import { HOME_ZONE_BATCHES } from '../../../shared/config/home-zone-rows';
import { HOUSES, houseForTier, sanitizeHouseId } from '../../../shared/config/home/house-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { HUB_DESCRIPTOR } from '../../town/scenes/hub-world/square-stations';
import { PARTNER_CANDIDATES } from '../../story/config/partner-registry';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { pmdGenerations } from '../../../shared/lib/pokemon-data/pmd-generations';
import { friendAreaFor } from '../../../shared/config/zones/friend-area';
import { zoneMusic } from '../../../core/scenes/district-kit/zone-descriptor';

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

    it('offers every partner, evolution and type-fallback home, and only friend areas', () => {
        // A Friend Area (doc 65) is the partner's friend area or its type
        // fallback, so those are the floor of the authored maps: the
        // friend area of every partner a player can be handed, of every
        // species that line becomes — a Bulbasaur that evolves still has its
        // plains to go home to — and every primary-type fallback zone. Since
        // 2026-11-05 none of them is a BASE ground (the base picker offers
        // the seven camps); they stay authored as Friend Areas and the
        // developer map preview. A superset check, not an equality.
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
        const offered = new Set<string>(HOME_ZONE_IDS);
        for (const home of homes) expect(offered.has(home), `${home} is a partner or fallback home`).toBe(true);
        for (const id of HOME_ZONE_IDS) {
            expect(ZONE_REGISTRY.find(zone => zone.slug === id)?.kind, `${id} registry row`).toBe('friend-area');
        }
        expect(offered.size).toBe(HOME_ZONE_IDS.length);
        expect(HOME_ZONES.map(terrain => terrain.id)).toEqual([...HOME_ZONE_IDS]);
        expect(HOME_ZONE_IDS.slice(0, 14)).toEqual([
            'safari', 'beau-plains', 'darkness-ridge', 'dragon-cave',
            'energetic-forest', 'mt-cleft', 'mt-deepgreen', 'mt-discipline',
            'overgrown-forest', 'peanut-swamp', 'rub-a-dub-river', 'scorched-plains',
            'transform-forest', 'turtleshell-pond',
        ]);
    });

    it.each(HOME_ZONES.map(terrain => [terrain.id] as const))(
        '%s: the home map is its painting, at the painting\'s native size',
        id => {
            // The unit half of the e2e painting sweep, which does not grow
            // with the batches: a map cut to the wrong size mounts a painting
            // that is stretched, cropped or ringed with void.
            const map = readDistrictMap(terrainMapJson(id));
            const painting = zonePainting(id);
            expect(painting, `${id} in zone-manifest.json`).toBeDefined();
            expect(map.belowImage).toBe(painting!.image);
            expect([map.widthPx, map.heightPx]).toEqual([painting!.width, painting!.height]);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: the map carries the points a base needs, and no wares stall',
        (id, terrain) => {
            const map = readDistrictMap(terrainMapJson(id));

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
            const map = readDistrictMap(terrainMapJson(id));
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
            const map = readDistrictMap(terrainMapJson(id));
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
        expect(sanitizeBaseTerrain('snow')).toBe('snow');
        // A home zone is drawable (the developer map preview stands the plot
        // on one) but it is not a base: a save or a peer naming one is the
        // camp nearest it (owner 2026-11-05).
        expect(terrainFor('safari')).toBe(HOME_ZONES[0]);
        expect(sanitizeBaseTerrain('safari')).toBe('forest');
        expect(sanitizeBaseTerrain('energetic-forest')).toBe('forest');
        expect(sanitizeBaseTerrain('mt-cleft')).toBe('cliff');
        // A boss arena is a zone, never a home, and has no habitat.
        expect(sanitizeBaseTerrain('magma-cavern')).toBe(DEFAULT_TERRAIN);
        expect(sanitizeBaseTerrain('peak')).toBe(DEFAULT_TERRAIN);
        expect(sanitizeBaseTerrain('../../../etc/passwd')).toBe(DEFAULT_TERRAIN);
        expect(sanitizeBaseTerrain(undefined)).toBe(DEFAULT_TERRAIN);
        expect(sanitizeBaseTerrain(42)).toBe(DEFAULT_TERRAIN);
        for (const camp of CAMPS) expect(sanitizeBaseTerrain(camp.id)).toBe(camp.id);
        for (const id of HOME_ZONE_IDS) expect(CAMPS.map(camp => camp.id)).toContain(sanitizeBaseTerrain(id));

        // Only a stored value that is not a camp owes the free re-pick.
        expect(isStaleBaseTerrain('safari')).toBe(true);
        expect(isStaleBaseTerrain('moon')).toBe(true);
        expect(isStaleBaseTerrain('forest')).toBe(false);
        expect(isStaleBaseTerrain(undefined)).toBe(false);
        expect(isStaleBaseTerrain('')).toBe(false);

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

const LOCALES = ['en', 'es', 'ja'] as const;

function pack(locale: string): Record<string, unknown> {
    const path = ['public/i18n', 'apps/pmd-online/public/i18n']
        .map(base => join(process.cwd(), base, `${locale}.json`))
        .find(existsSync);
    if (!path) throw new Error(`missing locale file: ${locale}.json`);
    return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
}

function lookup(bundle: Record<string, unknown>, key: string): unknown {
    let node: unknown = bundle;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return node;
}

/**
 * The friend-area ledger (#2613, doc 22).
 *
 * Every friend-area row of the zone registry is in exactly one place: a core
 * home, a home a map batch has offered, a home a batch still owes, or
 * excluded with a reason. A slug dropped from every batch, or listed in two,
 * fails here — which is what lets seven batches edit seven files without
 * any of them owning the whole list.
 */
describe('the friend-area ledger (#2613)', () => {
    const batches = Object.entries(HOME_ZONE_BATCHES);
    const ids = (rows: readonly { id: string }[]): string[] => rows.map(row => row.id);
    const core = ids(HOME_ZONE_BATCHES['core'].offered);
    const offered = batches.filter(([name]) => name !== 'core').flatMap(([, batch]) => ids(batch.offered));
    const pending = batches.flatMap(([, batch]) => [...batch.pending]);
    const excluded = batches.flatMap(([, batch]) => Object.keys(batch.excluded ?? {}));

    it('accounts for every friend area exactly once: core, offered, pending or excluded', () => {
        const friendAreas = ZONE_REGISTRY.filter(zone => zone.kind === 'friend-area').map(zone => zone.slug);
        const ledger = [...core, ...offered, ...pending, ...excluded];
        // Disjoint, and no slug twice inside one set either.
        expect(ledger.filter((slug, index) => ledger.indexOf(slug) !== index)).toEqual([]);
        expect([...ledger].sort()).toEqual([...friendAreas].sort());
    });

    it('offers homes in batch order, core first, and nothing a batch does not list', () => {
        expect(batches[0][0]).toBe('core');
        expect(HOME_ZONE_BATCHES['core'].pending).toEqual([]);
        expect([...HOME_ZONE_IDS]).toEqual([...core, ...offered]);
    });

    it('gives every exclusion its reason', () => {
        for (const [, batch] of batches) {
            for (const [slug, reason] of Object.entries(batch.excluded ?? {})) {
                expect(reason?.length, `${slug} excluded without a reason`).toBeGreaterThan(20);
            }
        }
    });

    it.each(LOCALES)('%s: names every offered and pending friend area, with a blurb', locale => {
        const bundle = pack(locale);
        for (const slug of [...core, ...offered, ...pending]) {
            const name = lookup(bundle, `story.home.terrain.${slug}.name`);
            const blurb = lookup(bundle, `story.home.terrain.${slug}.blurb`);
            expect(typeof name === 'string' && name.length > 1, `${locale} ${slug}.name`).toBe(true);
            expect(typeof blurb === 'string' && blurb.length > 20, `${locale} ${slug}.blurb`).toBe(true);
        }
    });
});
