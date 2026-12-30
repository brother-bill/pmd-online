import { describe, expect, it } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../../public/maps/south.json';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import { onLandingPier } from '../../../../../testing/landing-pier';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import { STATION_RADIUS, mapReach } from '../../../../../testing/station-reach';
import type { MapReach, ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { townsfolkFor } from '../../../../shared/config/town/townsfolk.config';
import type { TownsfolkMap } from '../../../../shared/config/town/townsfolk.config';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictObject, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { ambientNpcInteractable, ambientNpcPlacements } from './district-props';
import { sitterInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { stationSitterPoint } from '../../../../core/scenes/district-kit/district-stations';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { SOUTH_DESCRIPTOR, SOUTH_STATIONS } from './landing-stations';

/**
 * The districts' townsfolk and the yard's sitters can be walked up to, and
 * none of them takes a counter's prompt where the counter needs it (#1887).
 *
 * The same flood `district-station-reach.spec.ts` runs — the shipped
 * `obstacles` layers, frozen by `pnpm run emit:map-obstacles north|south`,
 * from the spawn the square's roads arrive at — asked the walk-up prompt's
 * own question (`promptAt`/`promptSpot`, the scene's `nearestWithin`) of
 * everything the scene registers at once: the stations, the sitters' talks
 * and every townsfolk `mountAmbientNpcs` would draw and make talkable.
 *
 * Three things are proved rather than assumed:
 *
 * 1. **Every talkable one is offered** somewhere a player can walk to, close
 *    enough that the prompt reads as being about them.
 * 2. **Every one left as scenery has to be**: registered anyway, the prompt
 *    would still never name it. A re-cut map that frees one fails here.
 * 3. **No counter loses what its own specs pin.** Its best spot, its foot
 *    (every spot within 24px), the end of every walk
 *    `district-lane-reach.spec.ts` makes and the spot `stadium-exit` presses
 *    E from, the pier the pond is fished from, and — for the yard's three
 *    tables — the board itself and its east side: a player at a table gets
 *    the game, and the sitter answers from the west.
 */

interface District {
    map: TownsfolkMap;
    descriptor: DistrictDescriptor;
    fixture: ObstacleFixture;
    npcs: readonly DistrictObject[];
    stations: readonly DistrictStationDef[];
}

const DISTRICTS: readonly District[] = [
    {
        map: 'north',
        descriptor: NORTH_DESCRIPTOR,
        fixture: NORTH_OBSTACLES as ObstacleFixture,
        npcs: readDistrictMap(NORTH_MAP as unknown as TiledMapJson).npcs,
        stations: NORTH_STATIONS,
    },
    {
        map: 'south',
        descriptor: SOUTH_DESCRIPTOR,
        fixture: SOUTH_OBSTACLES as ObstacleFixture,
        npcs: readDistrictMap(SOUTH_MAP as unknown as TiledMapJson).npcs,
        stations: SOUTH_STATIONS,
    },
];

/** Within this many px of a counter, a spot it was offered from stays its own. */
const COUNTER_FOOT_PX = 24;

/** Everything one district registers, laid out the way the scene does it. */
function layout(district: District) {
    const marker = (name: string) => {
        const point = district.fixture.stations?.find(station => station.name === name);
        if (!point) throw new Error(`${district.map}.json no longer has a '${name}' point`);
        return { x: point.x, y: point.y };
    };
    const sceneKey = district.descriptor.key;
    const stations: PromptTarget[] = district.stations.map(station => ({
        key: station.key,
        ...marker(station.anchor),
    }));
    const sitters: DistrictInteractable[] = district.stations.flatMap(station => {
        const seat = stationSitterPoint(station, marker(station.anchor));
        const row = seat ? sitterInteractable(sceneKey, station, seat) : null;
        return row ? [row] : [];
    });
    const drawn = ambientNpcPlacements(district.npcs, stations, {
        hasSprite: species => getPMDSpriteInfo(species).hasSprite,
        minStationDistance: 24,
    });
    const townsfolk: DistrictInteractable[] = [];
    const scenery: PromptTarget[] = [];
    for (const npc of drawn) {
        const info = getPMDSpriteInfo(String(npc.props['species']));
        const row = ambientNpcInteractable(sceneKey, district.map, npc, info);
        if (row) townsfolk.push(row);
        else scenery.push({ key: `scenery:${npc.name}`, x: npc.x, y: npc.y });
    }
    const talkers = [...sitters, ...townsfolk];
    const all: PromptTarget[] = [
        ...stations,
        ...talkers.map(row => ({ key: row.key, x: row.x, y: row.y })),
    ];
    const reach = mapReach(district.fixture, marker(district.descriptor.spawns!['hub']));
    return { stations, sitters, townsfolk, talkers, scenery, all, drawn, reach };
}

/** Every standable sprite position on the map, at the flood's 2px. */
function ground(reach: MapReach, fixture: ObstacleFixture): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    for (let y = 0; y < fixture.mapHeight; y += 2) {
        for (let x = 0; x < fixture.mapWidth; x += 2) {
            if (reach.standable({ x, y })) points.push({ x, y });
        }
    }
    return points;
}

/** How many standable spots the prompt names each key from. */
function offered(
    reach: MapReach,
    spots: readonly { x: number; y: number }[],
    targets: readonly PromptTarget[],
): Map<string, number> {
    const counts = new Map<string, number>();
    for (const spot of spots) {
        const key = reach.promptAt(spot, targets);
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

for (const district of DISTRICTS) {
    describe(`${district.map}: the townsfolk answer, and the counters keep their ground (#1887)`, () => {
        const { stations, sitters, townsfolk, talkers, scenery, all, drawn, reach } = layout(district);
        const spots = ground(reach, district.fixture);
        const before = offered(reach, spots, stations);
        const after = offered(reach, spots, all);

        it('makes every drawn townsfolk talkable but the ones the prompt can never name', () => {
            // Nothing is silently skipped: a placement is a talker or a
            // scenery row that `townsfolk.config.ts` declares on purpose.
            expect(townsfolk.length + scenery.length).toBe(drawn.length);
            for (const npc of scenery) {
                const name = npc.key.slice('scenery:'.length);
                const species = String(drawn.find(row => row.name === name)?.props['species']);
                expect(townsfolkFor(district.map, { name, species })?.response, name).toBeNull();
            }
            // The bulk of the town talks: 33 of the 36 drawn across both
            // maps when written (25 of 27 north, 8 of 9 south).
            expect(townsfolk.length).toBeGreaterThanOrEqual(drawn.length - 2);
        });

        it('offers every talker somewhere a player can walk to, close to them', () => {
            for (const row of talkers) {
                const spot = reach.promptSpot(row.key, all);
                expect(spot, `${row.key} is never offered`).not.toBeNull();
                // The furthest today is the Landing's Noctowl, 29px from the
                // log pile it sleeps on; most are offered from their own feet.
                expect(Math.hypot(spot!.x - row.x, spot!.y - row.y), row.key).toBeLessThanOrEqual(32);
                // More than a sliver of ground: the least today is the
                // Landing's Noctowl again, 109 spots of the flood's 2px.
                expect(after.get(row.key) ?? 0, row.key).toBeGreaterThanOrEqual(100);
            }
        });

        it('leaves as scenery only the ones that would never be offered anyway', () => {
            // Registered as well, each one is still nearer a neighbour or a
            // counter from every spot a player can stand within reach of it.
            const withScenery = [...all, ...scenery];
            for (const npc of scenery) {
                // Lapras has the pier's arm beside her, and no line of her own.
                if (npc.key === 'scenery:Lapras') continue;
                expect(reach.promptSpot(npc.key, withScenery), npc.key).toBeNull();
            }
        });

        it("takes no counter's best spot, and nothing at its foot", () => {
            for (const station of stations) {
                expect(reach.promptSpot(station.key, all), station.key).toEqual(
                    reach.promptSpot(station.key, stations),
                );
            }
            // Within 24px of a counter nothing but a table's own sitter takes
            // a spot from it. (Further out a neighbour's ground meets it
            // half-way, as any two targets' do: the nearest today is the
            // east lawn's aipom, from 26px off the casino.)
            const sitterKeys = new Set(sitters.map(row => row.key));
            for (const station of stations) {
                for (const spot of spots) {
                    if (Math.hypot(spot.x - station.x, spot.y - station.y) > COUNTER_FOOT_PX) continue;
                    if (reach.promptAt(spot, stations) !== station.key) continue;
                    const now = reach.promptAt(spot, all);
                    if (now === station.key) continue;
                    expect(
                        sitterKeys.has(now ?? ''),
                        `(${spot.x},${spot.y}) by ${station.key} now offers ${now}`,
                    ).toBe(true);
                }
            }
        });

        it('names the same counter at the end of every walk the other specs pin', () => {
            // The routes `district-lane-reach.spec.ts` walks leg for leg (its
            // lanes, copied), and the spot `stadium-exit` presses E from.
            // Each ends where a player presses E, and has to offer the same
            // counter with the whole town registered as without it.
            const walk = (legs: readonly { to: { x: number; y: number }; within?: number }[]) => {
                let end = legs[0].to;
                for (const leg of legs.slice(1)) {
                    const walked = reach.walk(end, leg.to, leg.within);
                    expect(walked.arrived, `to (${leg.to.x},${leg.to.y})`).toBe(true);
                    end = walked.end;
                    // Only where a counter is offered: mid-route, a
                    // townsfolk standing beside the road is the point.
                    const counter = reach.promptAt(end, stations);
                    if (counter) expect(reach.promptAt(end, all), `at (${end.x},${end.y})`).toBe(counter);
                }
                return end;
            };
            const at = (key: string) => stations.find(station => station.key === key)!;
            const spawn = district.fixture.stations!.find(
                station => station.name === district.descriptor.spawns!['hub'],
            )!;
            if (district.map === 'north') {
                const end = walk([
                    { to: spawn },
                    { to: { x: 152, y: 560 } },
                    { to: { x: 152, y: 360 } },
                    { to: at('dojo'), within: 40 },
                ]);
                expect(reach.promptAt(end, all)).toBe('dojo');
                const stadium = at('stadium');
                expect(reach.promptAt({ x: stadium.x, y: stadium.y + 30 }, all)).toBe('stadium');
            } else {
                const spring = at('spring');
                const pond = at('pond');
                walk([
                    { to: spawn },
                    { to: { x: 480, y: 360 } },
                    // Round the pillar, up the island's steps, and back.
                    { to: { x: 640, y: 440 }, within: 8 },
                    { to: { x: 752, y: 452 }, within: 8 },
                    { to: { x: 752, y: 388 }, within: 8 },
                    { to: spring, within: 40 },
                    { to: { x: 752, y: 388 }, within: 8 },
                    { to: { x: 752, y: 452 }, within: 8 },
                    { to: { x: 640, y: 440 }, within: 8 },
                    { to: { x: 480, y: 392 }, within: 8 },
                    { to: { x: 480, y: 604 } },
                    { to: pond, within: 40 },
                ]);
            }
        });

        it('leaves every counter most of the ground it was offered from', () => {
            // A table shares its lawn with its own sitter by design (the
            // owner's default, below); everything else keeps at least 65%.
            // Measured when written: the dojo and the yard's notice keep the
            // least, 70% and 68%, with the arcanine and the tables between.
            const tables = new Set(district.stations.filter(row => row.sitter).map(row => row.key));
            for (const station of stations) {
                const kept = (after.get(station.key) ?? 0) / (before.get(station.key) ?? 1);
                expect(kept, station.key).toBeGreaterThanOrEqual(tables.has(station.key) ? 0.45 : 0.65);
            }
        });

        if (district.map === 'north') {
            it('gives a player AT a yard table the game, and the sitter answers from their side', () => {
                // The owner question this PR answers by default: the table's
                // prompt wins at the table's own spot (and its whole foot,
                // above), and the sitter is offered from the west, where
                // they sit — never from the east side, where you sit down.
                expect(sitters).toHaveLength(3);
                for (const row of sitters) {
                    const station = district.stations.find(
                        candidate => row.key.endsWith(`:${candidate.key}`),
                    )!;
                    const table = stations.find(target => target.key === station.key)!;
                    expect(reach.promptAt(table, all), station.key).toBe(station.key);
                    // East of the board, where a player pulls up a chair,
                    // its own sitter is never the one offered.
                    for (let dx = 1; dx <= STATION_RADIUS; dx += 2) {
                        for (const dy of [-16, 0, 16]) {
                            const spot = { x: table.x + dx, y: table.y + dy };
                            if (!reach.standable(spot)) continue;
                            expect(reach.promptAt(spot, all), `${station.key} +${dx},${dy}`).not.toBe(row.key);
                        }
                    }
                    const spot = reach.promptSpot(row.key, all)!;
                    expect(spot.x, row.key).toBeLessThan(table.x);
                }
            });
        }

        if (district.map === 'south') {
            it('keeps the pier the pond is fished from', () => {
                // `district-station-reach.spec.ts` holds the pond's best spot
                // to the boards and `landing-round-trip` presses E out there:
                // every spot on the deck that named the pond still does.
                let onDeck = 0;
                for (const spot of spots) {
                    if (!onLandingPier(spot)) continue;
                    if (reach.promptAt(spot, stations) !== 'pond') continue;
                    onDeck++;
                    expect(reach.promptAt(spot, all), `(${spot.x},${spot.y})`).toBe('pond');
                }
                expect(onDeck).toBeGreaterThan(0);
            });
        }
    });
}
