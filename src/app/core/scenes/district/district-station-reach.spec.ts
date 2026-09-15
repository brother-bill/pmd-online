import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../testing/fixtures/north-obstacles.json';
import { OCTANTS, STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';

/**
 * The Guild Grounds' stations are reachable on foot (doc 32 §6, H1/H2).
 *
 * The same question `hub-station-reach.spec.ts` asks of the square, asked of a
 * painted district — which is the point of the per-map harness: a station you
 * cannot walk to is a station that did not ship, and the way that got into the
 * square (Whiscash Pond, playtest 2026-09-12) was that nothing checked.
 *
 * The difference from the hub is where the stations come from. The square has
 * no "Stations" object layer, so its spec scans the scene's own table; a
 * painted map ships its interactables ON the map, so the list here is the
 * fixture's — frozen by `pnpm run emit:map-obstacles north` straight off
 * `public/maps/north.json`. H2 wired eight of doc 32 §3's moved stations to
 * those points, so this asks the question twice:
 *
 * 1. every point the map ships is walkable from the WEST gate (H1's bar —
 *    the map's own three roads all have to work eventually), and
 * 2. every station the scene actually mounts is walkable from `spawn-south`,
 *    which is where a player arriving up the square's north road stands. That
 *    is the only route into the district that exists today, so it is the one
 *    that has to reach the dojo, the register, the yard and the stalls.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;

/** A marker off the map, by name — never typed, so re-picking one follows. */
function marker(name: string): { x: number; y: number } {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

/** PMDO's west gate (`entrance_west`) — the map's own main entrance. */
const WEST_REACH = mapReach(FIXTURE, marker('entrance_west'));

/**
 * The carved south opening, where the square's north road arrives. Read via
 * the descriptor's own `spawns.hub` rather than by name, so re-pointing the
 * arrival in `guild-grounds-stations.ts` moves this with it instead of
 * quietly leaving the spec flooding from somewhere nobody spawns.
 */
const SOUTH_REACH = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']));

/** Every station point on the map, in map order, with its index for duplicates. */
const STATIONS = (FIXTURE.stations ?? []).map((station, index) => ({ ...station, index }));

describe('Guild Grounds stations are reachable on foot (doc 32 §2)', () => {
    it('the map ships the station list the scene anchors to', () => {
        // PMDO's own 13 interactables/markers, plus the eight anchors H2 added
        // for the stations doc 32 §3 moved north.
        expect(STATIONS).toHaveLength(21);
        expect(new Set(STATIONS.map(s => s.name))).toContain('mission_board');
        // Every row the scene mounts names a point that is actually there —
        // a typo'd anchor would otherwise fall back to its hardcoded
        // coordinate and the fallback is exactly what nothing checks.
        const names = new Set(STATIONS.map(s => s.name));
        for (const station of NORTH_STATIONS) {
            expect(names, `station '${station.key}' anchor`).toContain(station.anchor);
        }
    });

    it.each(STATIONS.map(station => [`${station.name}#${station.index}`, station] as const))(
        '%s can be walked up to from the west gate',
        (_label, station) => {
            const { octants, closest } = WEST_REACH.approach(station);
            expect(
                octants.length,
                `station '${station.name}' at (${station.x},${station.y}) is walled off — ` +
                    `the nearest the player can stand is ${closest.toFixed(0)}px, ` +
                    `and the walk-up prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
        },
    );

    it.each(NORTH_STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the south gate the square arrives at',
        (_key, station) => {
            const point = marker(station.anchor);
            const { octants, closest } = SOUTH_REACH.approach(point);
            expect(
                octants.length,
                `station '${station.key}' at (${point.x},${point.y}) is walled off from ` +
                    `spawn-south — the nearest the player can stand is ` +
                    `${closest.toFixed(0)}px, and the prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
        },
    );

    it('the stations doc 32 §3 moved are approachable from every side', () => {
        // The square's knots were prompts stacked on top of each other (doc
        // 32 §1: four Kecleon radii 17px apart, Munchlax and Pelipper on one
        // tile). The acceptance bar for the district is the pond's: walked up
        // to the way a player wandering the grounds would come at it.
        //
        // The stalls are the exception, and a deliberate one: `shop` is the
        // market counter PMDO painted, so it is approached across the counter
        // from the south and nowhere else.
        const acrossACounter = new Set(['megashop']);
        for (const station of NORTH_STATIONS) {
            const point = marker(station.anchor);
            const { octants } = SOUTH_REACH.approach(point);
            if (acrossACounter.has(station.key)) {
                expect(octants.length, station.key).toBeGreaterThan(0);
                continue;
            }
            expect([...octants].sort(), station.key).toEqual([...OCTANTS].sort());
        }
    });

    it('keeps the moved stations from stacking their prompts', () => {
        // Doc 32 §3's whole point: "none closer than 64px". At the 56px
        // walk-up radius that is what stops two prompts fighting.
        for (let i = 0; i < NORTH_STATIONS.length; i++) {
            for (let j = i + 1; j < NORTH_STATIONS.length; j++) {
                const a = marker(NORTH_STATIONS[i].anchor);
                const b = marker(NORTH_STATIONS[j].anchor);
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(
                    distance,
                    `${NORTH_STATIONS[i].key} and ${NORTH_STATIONS[j].key} are ` +
                        `${Math.round(distance)}px apart`,
                ).toBeGreaterThanOrEqual(64);
            }
        }
    });

    it('every entrance marker is standable ground, not scenery', () => {
        // A spawn point inside a collider is the one failure that cannot be
        // walked off: `mapReach` throws on it, so flooding from each marker in
        // turn is the assertion. `spawn-south` is in here because it is where
        // the only live road into this district puts the player.
        const spawns = STATIONS.filter(
            station => station.name.startsWith('entrance_') || station.name === 'spawn-south',
        );
        expect(spawns.length).toBeGreaterThanOrEqual(4);
        for (const spawn of spawns) {
            expect(() => mapReach(FIXTURE, spawn), spawn.name).not.toThrow();
        }
    });
});
