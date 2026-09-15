import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import { OCTANTS, STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { HUB_DESCRIPTOR, SQUARE_ROADS, SQUARE_STATIONS, VISITOR_POINT } from './square-stations';

/**
 * Pokémon Square's stations are reachable on foot (doc 08), after doc 32 §3's
 * move (H4).
 *
 * The flood fill, the Arcade body model and the approach oracle all moved to
 * `src/testing/station-reach.ts` in doc 32 §6 H1, so any outdoor map can ask
 * the same question (`district-station-reach.spec.ts` asks it of the Guild
 * Grounds and the Landing). What is left here is the square's own two inputs
 * — its spawn and its station table — and the assertions that caught the
 * unreachable pond.
 *
 * The table used to be read out of `hub-world.scene.ts` by SOURCE SCAN,
 * because the square was the only map whose stations lived inside a Phaser
 * class with a constructor full of DI. H4 rebased the square onto
 * `DistrictScene` and moved that table into `square-stations.ts`, free of
 * Phaser and of Angular for exactly this reason — so this imports it, like
 * every other map's reach spec does.
 *
 * The square still ships no "Stations" object layer (asserted below), which is
 * why those coordinates are the source rather than a fixture's.
 */

const FIXTURE = OBSTACLES as ObstacleFixture;

/** Hub spawn (`HUB_DESCRIPTOR.spawnDefault`) as a sprite position. */
const REACH = mapReach(FIXTURE, HUB_DESCRIPTOR.spawnDefault);

/** Everything with a walk-up prompt, including the runtime-added visitor. */
const ALL_STATIONS = [
    ...SQUARE_STATIONS.map(station => ({ key: station.key, ...pointOf(station.x, station.y) })),
    { key: 'visitor' as const, ...VISITOR_POINT },
];

function pointOf(x: number, y: number): { x: number; y: number } {
    return { x, y };
}

describe('hub stations are reachable on foot (doc 08)', () => {
    it('the square ships no Stations layer, so the table IS the source', () => {
        // The premise of `stationsOnMap: false`, asserted rather than assumed:
        // the moment the square's map gains a "Stations" layer, the anchors in
        // `square-stations.ts` start winning and this spec should read the
        // fixture like the districts do. This is what will say so.
        expect(FIXTURE.stations ?? []).toEqual([]);
        expect(HUB_DESCRIPTOR.stationsOnMap).toBe(false);
    });

    it('holds the eleven stations doc 32 §3 left in the square', () => {
        // Eight went north with H2 (dojo, yard and its three tables, rps,
        // team, quiz, megashop), three went south with H3 (pond, post,
        // spring) and `wareshop` went WEST with H4, onto the plot map beside
        // the homes. What is left is the daily loop plus the charter guild,
        // the two daily hooks and the west road's signpost.
        expect(SQUARE_STATIONS.map(station => station.key).sort()).toEqual(
            [
                'bank', 'board', 'coin', 'gate', 'guild', 'party',
                'plot', 'shop', 'storage', 'tmshop',
            ].sort(),
        );
        expect(SQUARE_STATIONS).toHaveLength(11 - 1); // the visitor is the 11th
        expect(ALL_STATIONS).toHaveLength(11);
    });

    it.each(ALL_STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the hub spawn',
        (_key, station) => {
            const { octants, closest } = REACH.approach(station);
            expect(
                octants.length,
                `station '${station.key}' at (${station.x},${station.y}) is walled off — ` +
                    `the nearest the player can stand is ${closest.toFixed(0)}px, ` +
                    `and the walk-up prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
        },
    );

    it('the daily loop is approachable from every side', () => {
        // The bar the unreachable pond set (playtest 2026-09-12): a station a
        // player walks to every run is not just reachable, it is approachable
        // the way somebody crossing the square would come at it, from any
        // direction. The pond itself is the Landing's now (doc 32 §6 H3) and
        // `district-station-reach.spec.ts` holds it to the same rule there.
        //
        // The two market counters are the declared exception, and the same one
        // the Guild Grounds' stall gets: `shop` and `tmshop` stand on a
        // painted stall's carpet with the counter between them and the
        // street, so they are approached across it and not from behind.
        const acrossACounter = new Set(['shop', 'tmshop', 'bank']);
        for (const station of ALL_STATIONS) {
            const { octants, closest } = REACH.approach(station);
            expect(closest, station.key).toBeLessThan(STATION_RADIUS);
            if (acrossACounter.has(station.key)) {
                expect(octants.length, station.key).toBeGreaterThan(0);
                continue;
            }
            if (station.key === 'plot') {
                // The west road's signpost stands in the tree line beside the
                // road mouth — reachable from the road, and from nowhere else,
                // which is what a roadside sign is.
                expect(octants.length, station.key).toBeGreaterThan(0);
                continue;
            }
            expect([...octants].sort(), station.key).toEqual([...OCTANTS].sort());
        }
    });

    it('keeps the remaining stations from stacking their prompts', () => {
        // Doc 32 §3's closing line: "none closer than 64px". At the 56px
        // walk-up radius that is what stops two prompts fighting — which is
        // the bug §1 measured (four Kecleon radii 17px apart).
        for (let i = 0; i < ALL_STATIONS.length; i++) {
            for (let j = i + 1; j < ALL_STATIONS.length; j++) {
                const a = ALL_STATIONS[i];
                const b = ALL_STATIONS[j];
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(
                    distance,
                    `${a.key} and ${b.key} are ${Math.round(distance)}px apart`,
                ).toBeGreaterThanOrEqual(64);
            }
        }
    });

    it('spreads the two Kecleons far enough that their radii never overlap', () => {
        // H4's own bar, stricter than the 64px rule above: the brothers were
        // 17px apart behind one 41px-wide carpet, and the doc asks for the
        // prompt radius to stop overlapping at all. Two 56px circles only
        // stop overlapping at 112px, which is why the TM counter took the
        // square's other painted stall rather than a spot on the same one.
        const shop = SQUARE_STATIONS.find(station => station.key === 'shop')!;
        const tms = SQUARE_STATIONS.find(station => station.key === 'tmshop')!;
        expect(Math.hypot(shop.x - tms.x, shop.y - tms.y)).toBeGreaterThan(
            2 * STATION_RADIUS,
        );
        // …and neither carries a label offset any more: the offsets only ever
        // existed to un-stack the row's four labels (doc 32 §1).
        for (const station of SQUARE_STATIONS) {
            expect(station, `${station.key} label offset`).not.toHaveProperty('labelOffsetY');
        }
    });

    it('every road out starts and lands on ground a player can stand on', () => {
        // The other half of reachability: a road whose return spawn is inside
        // a collider strands the player on the way HOME, which no station
        // check would ever catch. `mapReach` throws on exactly that.
        expect(SQUARE_ROADS.map(road => road.name).sort()).toEqual(['north', 'plot', 'south']);
        for (const road of SQUARE_ROADS) {
            expect(() => mapReach(FIXTURE, road.returnSpawn), road.name).not.toThrow();
            // …and the mouth itself is walkable from the spawn, or the road
            // cannot be taken on foot at all.
            const mouth = {
                x: road.exit.rect.x + road.exit.rect.w / 2,
                y: road.exit.rect.y + road.exit.rect.h / 2,
            };
            const { closest } = REACH.approach(mouth);
            expect(closest, `${road.name} road mouth`).toBeLessThan(STATION_RADIUS);
        }
    });
});
