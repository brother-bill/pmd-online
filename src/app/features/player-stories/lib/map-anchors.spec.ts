import SQUARE_V5 from '../../../../testing/fixtures/square-v5.json';
import NORTH_MAP from '../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../public/maps/south.json';
import { BALANCE } from '../../../shared/config/balance.config';
import { CAMPS, RETIRED_CAMPS, type BaseTerrainId } from '../../../shared/config/terrain-registry';
import { MAP_PREVIEW_ENTRIES, MAP_STAGE_ENTRIES, mapStageOf } from '../../../shared/config/maps/map-preview-registry';
import { MAP_STAGE_ANCHOR_NAMES, mapStageAnchorNames } from '../../../shared/config/maps/map-stage-anchors';
import { arrivalPoint } from '../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap, type ColliderSpec, type DistrictMapData, type MapPoint, type MapRect, type TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../core/scenes/district-kit/district-ground-surfaces';
import { stageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import { parseSquareV5Contract } from '../../town/scenes/hub-world/square-v5-contract';
import { squareV5Layout } from '../../town/scenes/hub-world/square-layout';
import { v4TiledMap } from '../../town/scenes/hub-world/square-v4-layout';
import { NORTH_DESCRIPTOR } from '../../town/scenes/district/guild-grounds-stations';
import { SOUTH_DESCRIPTOR } from '../../town/scenes/district/landing-stations';
import { GUILD_GROUNDS_POIS } from '../../town/scenes/district/guild-grounds-pois';
import { LANDING_POIS } from '../../town/scenes/district/landing-pois';
import { GUILD_GROUNDS_LAMP_LAYOUTS } from '../../town/scenes/district/guild-grounds-lamps';
import { poiSolidRects } from '../../town/scenes/district/district-poi';
import { campSolidBoxes, mapReach, type ObstacleFixture } from '../../../../testing/station-reach';
import { terrainMapJson, zoneMapJson } from '../../../../testing/home-zone-maps';
import { mapAnchorPoint, mapPlacePoint, mapTilePx, paintedAnchorOnMap, type MapStagePoints } from './map-anchors';
import { PAINTED_ANCHORS, PAINTED_LEAD_PLACES } from './painted-anchors';

/**
 * PS-6's first acceptance (doc 90 §1.4): every anchor every map stage
 * publishes is standable, by `station-reach.ts`'s flood of the map's own
 * collision from where a player arrives on it.
 *
 * Each map is stood up as its scene stands it up for the map browser: the
 * square from its committed v5 contract (its stations are its points), the
 * two districts from their Tiled files with the solids their scenes add at
 * runtime (the Guild Grounds' lamps, both districts' points of interest),
 * each base camp with its house and stall where the plot stands them, and
 * each friend area from its own map. On each, every published name is sent
 * where the stage sends a body (`StageGround.nearest` of its raw point), and
 * that spot must be one the flood reaches and within the walk-up radius of
 * the point, so "by the shop" is by the shop. The painted names laid out
 * around `spawn` must land on reachable ground too.
 *
 * The table is held honest both ways: a map point left out of it is either
 * numbered dressing, a friend area's `keep-clear` marker, or one of the
 * four points `map-stage-anchors.ts` names as too far from its ground.
 */

/** A map as a stage reads it: its collision, its points and its spawn. */
interface MapCase {
    readonly fixture: ObstacleFixture;
    /** Solids the scene adds at runtime, over the map's own layer. */
    readonly extra: readonly MapRect[];
    /** Every named point the live scene holds (`DistrictScene.mapStagePoints`). */
    readonly points: ReadonlyMap<string, MapPoint>;
    readonly spawn: MapPoint;
}

/** The colliders a district mounts: its layer, less the ground the painting gives back. */
function mountedColliders(map: DistrictMapData): ColliderSpec[] {
    return supportedGroundColliders(map.rawColliders, safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater), map.supportableWater);
}

function fixtureOf(map: DistrictMapData): ObstacleFixture {
    return { mapWidth: map.widthPx, mapHeight: map.heightPx, colliders: mountedColliders(map) };
}

function squareCase(): MapCase {
    const { contract } = parseSquareV5Contract(SQUARE_V5);
    if (!contract) throw new Error('the committed square v5 contract does not parse');
    const layout = squareV5Layout(contract, path => path);
    const ground = layout.v4!.contract;
    const map = readDistrictMap(v4TiledMap(ground, ''));
    return {
        fixture: { mapWidth: contract.size.width, mapHeight: contract.size.height, colliders: ground.colliders.map(rect => ({ kind: 'rect' as const, ...rect })) },
        extra: [],
        points: new Map(layout.stations.map(station => [station.key, { x: station.x, y: station.y }])),
        spawn: arrivalPoint(layout.descriptor, map).spawn,
    };
}

function districtCase(json: unknown, descriptor: Parameters<typeof arrivalPoint>[0], extra: (map: DistrictMapData) => MapRect[]): MapCase {
    const map = readDistrictMap(json as TiledMapJson);
    return { fixture: fixtureOf(map), extra: extra(map), points: map.anchors, spawn: arrivalPoint(descriptor, map).spawn };
}

function campCase(id: BaseTerrainId): MapCase {
    const camp = CAMPS.find(row => row.id === id)!;
    const map = readDistrictMap(terrainMapJson(id));
    const door = map.anchors.get('house');
    if (!door) throw new Error(`${id}: no house point`);
    return { fixture: fixtureOf(map), extra: campSolidBoxes(id, door), points: map.anchors, spawn: arrivalPoint(camp.descriptor, map).spawn };
}

function zoneCase(slug: string): MapCase {
    const map = readDistrictMap(zoneMapJson(slug));
    const spawn = map.anchors.get('spawn');
    if (!spawn) throw new Error(`zone-${slug}: no spawn point`);
    return { fixture: fixtureOf(map), extra: [], points: map.anchors, spawn };
}

function caseOf(map: string): MapCase {
    if (map === 'square') return squareCase();
    if (map === 'north') return districtCase(NORTH_MAP, NORTH_DESCRIPTOR, data => [...GUILD_GROUNDS_LAMP_LAYOUTS.map(lamp => lamp.solid), ...poiSolidRects(GUILD_GROUNDS_POIS, data.anchors)]);
    if (map === 'south') return districtCase(SOUTH_MAP, SOUTH_DESCRIPTOR, data => poiSolidRects(LANDING_POIS, data.anchors));
    if (map.startsWith('zone-')) return zoneCase(map.slice('zone-'.length));
    return campCase(map as BaseTerrainId);
}

/** The points `map-stage-anchors.ts` names as left out for standing too far from their ground. */
const TOO_FAR: Readonly<Record<string, readonly string[]>> = {
    cavestop: ['entrance_north'],
    'zone-mt-cleft': ['house'],
};

/** Every map a map stage stands up, once each (the square is under two rows). */
const MAPS = [...new Set(MAP_STAGE_ENTRIES.map(entry => mapStageOf(entry)!.map))];
const CASES = new Map(MAPS.map(map => [map, caseOf(map)]));

describe('map stages and their anchors (doc 90 §1.4, PS-6)', () => {
    it('stands up the outdoor maps whose ground is everyone’s, and nothing else', () => {
        const ids = MAP_STAGE_ENTRIES.map(entry => entry.id);
        expect(ids).toEqual(expect.arrayContaining(['town:square', 'town:guild-grounds', 'town:landing', 'cutscene:square', 'camps:forest', 'friend:beau-plains']));
        // Four camps, every friend area with a map, and the three town maps under both of their rows.
        expect(MAPS.length).toBe(3 + CAMPS.length + MAP_PREVIEW_ENTRIES.filter(entry => entry.group === 'friend').length);
        for (const id of ['town:stadium', 'town:cafe', 'interiors:home-room', 'cutscene:beach', 'cutscene:plot', 'boss:mt-thunder']) {
            const entry = MAP_PREVIEW_ENTRIES.find(row => row.id === id)!;
            expect(mapStageOf(entry), id).toBeNull();
        }
        // The table has a row for every map stage and for each removed camp, and no other.
        expect(Object.keys(MAP_STAGE_ANCHOR_NAMES).sort()).toEqual([...MAPS, ...Object.keys(RETIRED_CAMPS)].sort());
        for (const map of MAPS) expect(mapStageAnchorNames(map)[0], map).toBe('spawn');
    });

    for (const map of MAPS) {
        it(`${map}: every published anchor, and every painted one around its spawn, is standable`, () => {
            const stage = CASES.get(map)!;
            const reach = mapReach(stage.fixture, stage.spawn, undefined, [...stage.extra]);
            const ground = stageGround({
                width: stage.fixture.mapWidth,
                height: stage.fixture.mapHeight,
                colliders: [...stage.fixture.colliders, ...stage.extra.map(rect => ({ kind: 'rect' as const, ...rect }))],
                home: stage.spawn,
            });
            const live: MapStagePoints = { points: stage.points, spawn: stage.spawn };
            expect(reach.standable(stage.spawn), `${map}: the spawn`).toBe(true);
            for (const name of mapStageAnchorNames(map)) {
                const raw = mapAnchorPoint(live, name);
                expect(raw, `${map}.${name}: the map has no such point`).not.toBeNull();
                const at = ground.nearest(raw!);
                expect(reach.standable(at), `${map}.${name}: (${at.x}, ${at.y}) is not reachable from the spawn`).toBe(true);
                expect(Math.hypot(at.x - raw!.x, at.y - raw!.y), `${map}.${name}: stood too far from its point`).toBeLessThanOrEqual(BALANCE.walkUpPromptRadiusPx);
            }
            for (const name of [...Object.keys(PAINTED_ANCHORS)]) {
                const at = ground.nearest(paintedAnchorOnMap(name, stage.spawn)!);
                expect(reach.standable(at), `${map}: painted ${name} at (${at.x}, ${at.y})`).toBe(true);
            }
            for (const role of ['hero', 'partner'] as const) {
                expect(reach.standable(ground.nearest(mapPlacePoint(live, PAINTED_LEAD_PLACES[role]))), `${map}: the ${role}'s place`).toBe(true);
            }
        });
    }

    it('leaves out only numbered dressing, keep-clear markers and the points named as too far', () => {
        for (const map of MAPS) {
            const published = new Set(mapStageAnchorNames(map));
            const left = [...CASES.get(map)!.points.keys()].filter(name => !published.has(name));
            const unexplained = left.filter(name => !/_\d+$/.test(name) && name !== 'keep-clear' && !(TOO_FAR[map] ?? []).includes(name));
            expect(unexplained, `${map} holds points the table neither publishes nor explains`).toEqual([]);
            for (const name of TOO_FAR[map] ?? []) expect(CASES.get(map)!.points.has(name), `${map}.${name} is gone: take it off TOO_FAR`).toBe(true);
        }
    });
});

describe('map-anchors: where a place is on a map', () => {
    const live: MapStagePoints = { points: new Map([['well', { x: 400, y: 300 }]]), spawn: { x: 200, y: 100 } };

    it('reads spawn, the map’s own points, and the painted names around spawn', () => {
        expect(mapAnchorPoint(live, 'spawn')).toEqual({ x: 200, y: 100 });
        expect(mapAnchorPoint(live, 'well')).toEqual({ x: 400, y: 300 });
        // `center` is spawn itself; `left` four painted tiles west of it, one map tile each.
        expect(mapAnchorPoint(live, 'center')).toEqual({ x: 200, y: 100 });
        const left = mapAnchorPoint(live, 'left')!;
        expect(left.y).toBe(100);
        expect(left.x).toBe(200 - 4 * mapTilePx());
        expect(mapAnchorPoint(live, 'altar')).toBeNull();
    });

    it('steps in whole map tiles, and stands a name the map lacks at spawn', () => {
        expect(mapPlacePoint(live, { at: 'well', step: { x: -2, y: 1 } })).toEqual({ x: 400 - 2 * mapTilePx(), y: 300 + mapTilePx() });
        expect(mapPlacePoint(live, { at: 'altar', step: { x: 1, y: 0 } })).toEqual({ x: 200 + mapTilePx(), y: 100 });
    });
});
