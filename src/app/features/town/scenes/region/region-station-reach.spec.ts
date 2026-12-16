import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { mapReach, type ObstacleFixture, type PromptTarget } from '../../../../../testing/station-reach';
import { poiPlacementProblems } from '../../../../../testing/poi-placement';
import { regionCase } from '../../../../../testing/region-stage-cases';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { REGION_MAPS, regionBoardStation, regionSpringStation, regionTrailheadStation, type RegionMapDef } from './region-maps';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';

/**
 * Every station on a region map can be walked to (doc 68 §5, #6491): the
 * notice board and the trailhead on all six, and the Luminous Spring where
 * there is one.
 *
 * A station you cannot walk to is a station that did not ship (Whiscash Pond,
 * owner playtest 2026-09-12, `station-reach.ts`). So each station is asked
 * on the shipped map (`public/<mapJson>`, read by `regionCase`), its real
 * colliders plus every point of interest's solid footprint, from every place
 * an arrival can put the player (the default spawn, the gate's, the road
 * home's), for the roster's largest, smallest and widest frames:
 *
 * - its point is the map's own `Stations` point, and its fallback agrees;
 * - the board prop, the trailhead's signpost or the keeper stands on ground a walker can stand on (the
 *   prop has no body, so the leader walks round and in front of it), and
 *   the walk-up prompt answers there from most sides. A board the painting
 *   shows (Lastlight's) stands where it is painted, against the scenery, so
 *   it is asked only to be approachable;
 * - somewhere, the prompt names the station (another walk-up nearer from
 *   every spot would hide it);
 * - its townsfolk are not made worse by it: adding the stations adds no
 *   problem to the map's own rows (`poiPlacementProblems`).
 */

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

/** The stations a region's scene mounts (`RegionScene.districtStations`). */
function stationsOf(region: RegionMapDef): DistrictStationDef[] {
    return [regionSpringStation(region), regionBoardStation(region), regionTrailheadStation(region)].filter(
        (station): station is DistrictStationDef => station !== null,
    );
}

describe('region map stations are reachable on foot (doc 68 §5)', () => {
    for (const region of REGION_MAPS) {
        describe(region.regionId, () => {
            const ground = regionCase(region);
            const fixture: ObstacleFixture = { mapWidth: ground.width, mapHeight: ground.height, colliders: ground.colliders };
            const stations = stationsOf(region);
            const targets: PromptTarget[] = stations.map(station => ({ key: station.key, ...ground.anchors.get(station.anchor)! }));
            /** A station stood on open ground: every one but a board the painting shows. */
            const standsInOpen = (key: string) => !(key === 'board' && region.board?.painted);

            it('stands every station on its map\'s own point', () => {
                for (const station of stations) {
                    expect(ground.anchors.get(station.anchor), station.key).toEqual({ x: station.x, y: station.y });
                }
            });

            for (const body of BODIES) {
                it(`reaches every station from every arrival, for ${body.label}`, () => {
                    for (const arrival of ground.arrivals) {
                        const reach = mapReach(fixture, arrival, body.box);
                        for (const target of targets) {
                            const where = `${target.key} at (${target.x},${target.y}) from (${arrival.x},${arrival.y})`;
                            if (standsInOpen(target.key)) {
                                expect(reach.standable(target), `${where}: not on walkable ground`).toBe(true);
                                expect(reach.approach(target).octants.length, `${where}: approached from too few sides`).toBeGreaterThanOrEqual(5);
                            } else {
                                expect(reach.approach(target).octants.length, `${where}: cannot be approached`).toBeGreaterThan(0);
                            }
                            expect(reach.promptSpot(target.key, targets), `${where}: never offered`).not.toBeNull();
                        }
                    }
                });
            }

            it('costs its townsfolk nothing: no problem the map did not already have', () => {
                const judge = (rows: PromptTarget[]) =>
                    poiPlacementProblems(region.pois, {
                        map: region.descriptor.key,
                        fixture,
                        spawn: region.descriptor.spawnDefault,
                        anchors: ground.anchors,
                        stations: rows,
                    });
                const withStations = judge(targets);
                const without = judge([]);
                // Every problem the stations bring is one the map had already
                // (Lanturn on his islet), or the station's own reach, which
                // the walk above already proved from the real arrivals.
                const added = withStations.filter(
                    problem => !without.some(old => old.subject === problem.subject && old.rule === problem.rule),
                );
                expect(added).toEqual([]);
            });
        });
    }
});
