import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { resolvePoiAnchor } from '../district/district-poi';
import { REGIONS } from '../../../../shared/config/regions/regions.config';
import { regionVisit } from '../../../dungeon/ui/dialog/set-out-dialog/set-out-rows';
import {
    LASTLIGHT_MAP,
    REGION_BOARD_STATION,
    REGION_MAPS,
    REGION_SPRING_STATION,
    regionBoardStation,
    regionSpringStation,
    regionZoneId,
} from './region-maps';
import { REGIONAL_SPRINGS } from '../../../dungeon/lib/progression/regional-evolution';
import { mapReach, type ObstacleFixture } from '../../../../../testing/station-reach';
import { poiPlacementProblems } from '../../../../../testing/poi-placement';
import { isRegionSceneKey } from './region-scene-keys';

function jsonOf(path: string): TiledMapJson {
    return JSON.parse(readFileSync(resolve('public', path), 'utf8')) as TiledMapJson;
}

function mapOf(path: string) {
    return readDistrictMap(jsonOf(path));
}

/** The map's own collision, as `station-reach.ts` floods it. */
function fixtureOf(path: string): ObstacleFixture {
    const json = jsonOf(path) as TiledMapJson & { width: number; height: number; tilewidth: number; tileheight: number };
    return { source: path, mapWidth: json.width * json.tilewidth, mapHeight: json.height * json.tileheight, colliders: mapOf(path).colliders };
}

function inside(point: { x: number; y: number }, rect: { x: number; y: number; w: number; h: number }): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.w && point.y >= rect.y && point.y < rect.y + rect.h;
}

describe('region maps (doc 68 §5)', () => {
    for (const region of REGION_MAPS) {
        describe(region.regionId, () => {
            const map = mapOf(region.descriptor.mapJson);

            it('loads with collision, a spawn on open ground and a way home', () => {
                expect(map.colliders.length).toBeGreaterThan(0);
                const spawn = map.anchors.get('spawn');
                expect(spawn).toBeDefined();
                const rects = map.colliders.filter(c => c.kind === 'rect') as { x: number; y: number; w: number; h: number }[];
                expect(rects.some(rect => inside(spawn!, rect))).toBe(false);
                for (const name of Object.keys(region.descriptor.exits)) expect(map.exits.get(name)).toBeDefined();
            });

            it('stands every point of interest on a point the map has', () => {
                for (const poi of region.pois) expect(resolvePoiAnchor(poi, map.anchors), poi.id).not.toBeNull();
            });

            it('is the region its config names, sends its place and has a scene to load', () => {
                const def = REGIONS.find(r => r.id === region.regionId);
                expect(def?.mapSceneKey).toBe(region.descriptor.key);
                expect(region.descriptor.placeKey).toBe(region.regionId);
                expect(isRegionSceneKey(region.descriptor.key)).toBe(true);
                expect(regionZoneId(region.regionId)).toBe(`region:${region.regionId}`);
            });
        });
    }

    // Discord 2026-12-10 (epic #84): each region whose forms a Spring offers keeps that Spring on its map.
    describe('regional Luminous Springs', () => {
        it('stands one on the map of exactly the regions REGIONAL_SPRINGS names', () => {
            const withSpring = REGION_MAPS.filter(region => region.spring).map(region => region.regionId).sort();
            expect(withSpring).toEqual(REGIONAL_SPRINGS.map(spring => spring.regionId).sort());
        });

        for (const region of REGION_MAPS.filter(row => row.spring)) {
            it(`${region.regionId}: on its map's own point, reachable from the road in, clear of every townsfolk`, () => {
                const path = region.descriptor.mapJson;
                const map = mapOf(path);
                const station = regionSpringStation(region)!;
                expect(station.key).toBe(REGION_SPRING_STATION);
                expect(station.labelKey).toBe('story.spring.title');
                const point = map.anchors.get(station.anchor);
                expect(point).toEqual({ x: station.x, y: station.y });
                const fixture = fixtureOf(path);
                const spawn = region.descriptor.spawnDefault;
                const reach = mapReach(fixture, spawn);
                // Swappable, so the keeper's post is open ground, and the prompt answers from every side.
                expect(station.swappable).toBe(true);
                expect(reach.standable(point!)).toBe(true);
                expect(reach.approach(point!).octants.length).toBeGreaterThanOrEqual(6);
                // The Spring adds no problem to the map's rows: nothing drawn over its
                // keeper, no townsfolk whose prompt it takes, and itself offered. (A
                // row the conservative flood already calls unreachable, Lanturn on
                // his islet, is the map's own, before and after.)
                const judge = (stations: { key: string; x: number; y: number }[]) =>
                    poiPlacementProblems(region.pois, { map: region.descriptor.key, fixture, spawn, anchors: map.anchors, stations });
                expect(judge([{ key: station.key, ...point! }])).toEqual(judge([]));
            });
        }

        it('has none where no regional form is offered', () => {
            for (const region of REGION_MAPS.filter(row => !row.spring)) expect(regionSpringStation(region)).toBeNull();
        });
    });

    // Doc 71 §15 item 16: Kirlia's board at Lastlight is a station, the bulletin board's.
    describe("a region's own quest board", () => {
        it('stands one at Lastlight only, on its painted board, reachable from the road in', () => {
            expect(REGION_MAPS.filter(region => region.questBoard).map(region => region.regionId)).toEqual([LASTLIGHT_MAP.regionId]);
            const path = LASTLIGHT_MAP.descriptor.mapJson;
            const map = mapOf(path);
            const station = regionBoardStation(LASTLIGHT_MAP)!;
            expect(station).toEqual({
                key: REGION_BOARD_STATION,
                anchor: 'board',
                x: 183,
                y: 112,
                labelKey: 'story.region.lastlight.board.name',
            });
            expect(LASTLIGHT_MAP.questBoard!.board).toBe('lastlight');
            const point = map.anchors.get(station.anchor);
            expect(point).toEqual({ x: station.x, y: station.y });
            const fixture = fixtureOf(path);
            const spawn = LASTLIGHT_MAP.descriptor.spawnDefault;
            expect(mapReach(fixture, spawn).approach(point!).octants.length).toBeGreaterThan(0);
            // Nothing drawn over it, and Kirlia beside it never takes its
            // prompt from every spot (`station-unoffered`), nor it hers.
            const judge = (stations: { key: string; x: number; y: number }[]) =>
                poiPlacementProblems(LASTLIGHT_MAP.pois, { map: LASTLIGHT_MAP.descriptor.key, fixture, spawn, anchors: map.anchors, stations });
            expect(judge([{ key: station.key, ...point! }])).toEqual(judge([]));
        });

        it('replaces the prop that used to stand there: no second prompt at the board', () => {
            expect(LASTLIGHT_MAP.pois.map(poi => poi.id)).not.toContain('board');
        });

        it('has none on a region with no board of its own', () => {
            for (const region of REGION_MAPS.filter(row => !row.questBoard)) expect(regionBoardStation(region)).toBeNull();
        });
    });

    it('gives each mapped region a Visit on the Set Out gate\'s region strip, once it is reached', () => {
        expect(REGION_MAPS.length).toBeGreaterThan(0);
        for (const region of REGION_MAPS) {
            const def = REGIONS.find(r => r.id === region.regionId);
            expect(regionVisit(def, true), region.regionId).toEqual({ regionId: region.regionId, sceneKey: region.descriptor.key });
            expect(regionVisit(def, false), region.regionId).toBeNull();
        }
    });

    it('every region with a map scene key names a region scene (the catalog holds its class)', () => {
        for (const region of REGIONS.filter(r => r.mapSceneKey)) {
            expect(isRegionSceneKey(region.mapSceneKey!), region.id).toBe(true);
        }
    });

});
