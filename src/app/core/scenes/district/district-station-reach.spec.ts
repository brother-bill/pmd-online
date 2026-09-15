import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../testing/fixtures/north-obstacles.json';
import { STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';

/**
 * The Guild Grounds' stations are reachable on foot (doc 32 §6, H1).
 *
 * The same question `hub-station-reach.spec.ts` asks of the square, asked of a
 * painted district — which is the point of the per-map harness: a station you
 * cannot walk to is a station that did not ship, and the way that got into the
 * square (Whiscash Pond, playtest 2026-09-12) was that nothing checked.
 *
 * The difference from the hub is where the stations come from. The square has
 * no "Stations" object layer, so its spec scans the scene's own table; a
 * painted map ships its interactables ON the map, so the list here is the
 * fixture's — 13 points frozen by `pnpm run emit:map-obstacles north` straight
 * off `public/maps/north.json`. H2 is what turns them into real stations; this
 * spec is already standing when it does, so a station it wires to a point in a
 * hedge fails here rather than in a playtest.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;

/**
 * The west gate marker (`entrance_west`), where a player arriving from the
 * square's north road stands. Read off the map, not typed: H2 may re-pick the
 * spawn, and this must follow it rather than disagree with it.
 */
const SPAWN = (() => {
    const marker = FIXTURE.stations?.find(station => station.name === 'entrance_west');
    if (!marker) throw new Error('north.json no longer has an `entrance_west` marker');
    return { x: marker.x, y: marker.y };
})();

const REACH = mapReach(FIXTURE, SPAWN);

/** Every station point on the map, in map order, with its index for duplicates. */
const STATIONS = (FIXTURE.stations ?? []).map((station, index) => ({ ...station, index }));

describe('Guild Grounds stations are reachable on foot (doc 32 §2)', () => {
    it('the map ships the station list the scene will anchor to', () => {
        expect(STATIONS).toHaveLength(13);
        // The eight stations doc 32 §3 moves north land on these points, so a
        // converter re-run that drops the layer has to be loud.
        expect(new Set(STATIONS.map(s => s.name))).toContain('mission_board');
    });

    it.each(STATIONS.map(station => [`${station.name}#${station.index}`, station] as const))(
        '%s can be walked up to from the west gate',
        (_label, station) => {
            const { octants, closest } = REACH.approach(station);
            expect(
                octants.length,
                `station '${station.name}' at (${station.x},${station.y}) is walled off — ` +
                    `the nearest the player can stand is ${closest.toFixed(0)}px, ` +
                    `and the walk-up prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
        },
    );

    it('the three entrance markers are standable ground, not scenery', () => {
        // A spawn point inside a collider is the one failure that cannot be
        // walked off: `mapReach` throws on it, so flooding from each marker in
        // turn is the assertion.
        for (const marker of STATIONS.filter(s => s.name.startsWith('entrance_'))) {
            expect(() => mapReach(FIXTURE, marker), marker.name).not.toThrow();
        }
    });
});
