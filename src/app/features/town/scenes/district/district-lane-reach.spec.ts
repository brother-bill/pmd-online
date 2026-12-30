import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import {
    INTENT_FACING,
    OCTANTS,
    STATION_RADIUS,
    mapReach,
} from '../../../../../testing/station-reach';
import type {
    Entrance,
    MapReach,
    ObstacleFixture,
    PromptTarget,
    Walk,
} from '../../../../../testing/station-reach';
import { edgeFacing } from '../../../../core/scenes/district-kit/district-map';
import type { ColliderSpec } from '../../../../core/scenes/district-kit/district-map';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { SOUTH_DESCRIPTOR, SOUTH_STATIONS } from './landing-stations';

/**
 * Is the lane a player actually walks clear? (doc 32 §6; the gap
 * `station-reach.ts` carried in its header from 2026-09-20 until this file.)
 *
 * `district-station-reach.spec.ts` asks whether a station is reachable. It
 * floods, so it will route a player the long way round a wall and still call
 * the station reachable — which is how the Guild Grounds shipped an unpainted
 * one. The `mission_board` station's sprite had moved to the square, and
 * `north.json`'s obstacles layer went on carrying its 40×24 rect (object id
 * 166) out on the west lawn where nothing drew it. Two candidate spots for the
 * Stadium passed every octant of the reach spec; a straight walk up from the
 * town road hit the invisible wall anyway, and a human had to notice.
 *
 * `MapReach.lane` is what that turned into, and this is where it is proved. It
 * needed one piece of data the fixture never had — the direction a player is
 * walking when they come through a door — which `edgeFacing` now derives off
 * the map's own geometry and `emit:map-obstacles` freezes as `entrances`.
 *
 * Read `lane`'s doc for the model. The thing to know here is that a clear lane
 * is NOT an invariant every station holds: the Guild Grounds' juice bar, music
 * shop and locator are behind the post office from every door the map has, and
 * walking round a painted building is the route, not a bug. So this file does
 * separate jobs instead of one blanket assertion:
 *
 * 1. the derived entrance directions are right, and are the ones the scenes
 *    spawn at;
 * 2. the oracle catches the 2026-09-20 wall — re-run against the map as it
 *    actually shipped, `approach` green and `lane` red on the same spot;
 * 3. the lane each mounted station HAS is written down, so an obstacle that
 *    lands in one later flips a named station and says where the walk stops;
 * 4. the routes two e2e specs used to walk with arrow keys, leg for leg, now
 *    that the browser warps past them (see the last describe).
 */

const NORTH = NORTH_OBSTACLES as ObstacleFixture;
const SOUTH = SOUTH_OBSTACLES as ObstacleFixture;

/**
 * The rect that was on the west lawn until `a9350bb`, read off that commit's
 * own diff of `north-obstacles.json`. This is the bug, not a model of it.
 */
const ORPHAN_MISSION_BOARD: ColliderSpec = { kind: 'rect', x: 88, y: 544, w: 40, h: 24 };

/** The shipped map plus a collider, for asking what the map used to answer. */
function withCollider(fixture: ObstacleFixture, collider: ColliderSpec): ObstacleFixture {
    return { ...fixture, colliders: [...fixture.colliders, collider] };
}

function door(fixture: ObstacleFixture, name: string): Entrance {
    const entrance = fixture.entrances?.find(candidate => candidate.name === name);
    if (!entrance) throw new Error(`${fixture.source} has no '${name}' entrance`);
    return entrance;
}

function marker(fixture: ObstacleFixture, name: string): { x: number; y: number } {
    const point = fixture.stations?.find(station => station.name === name);
    if (!point) throw new Error(`${fixture.source} has no '${name}' point`);
    return { x: point.x, y: point.y };
}

/**
 * A `MapReach` is a pure function of its fixture and never changes once
 * built, and re-flooding every door for every census row cost ~0.1 s a row.
 */
const DOORS = new Map<ObstacleFixture, { entrance: Entrance; reach: MapReach }[]>();

/**
 * Every door of a map a player can actually arrive at, paired with the flood
 * that starts there.
 *
 * Being on the map edge does not make a marker usable: the Landing's side
 * openings have one of PMDO's log piles stacked over each of them, so the
 * walker cannot stand on either and `SOUTH_DESCRIPTOR.spawns` deliberately
 * omits both (`district-station-reach.spec.ts` asserts that pair throws, and
 * owns it). A door nobody can arrive at has no lane to walk, so it is dropped
 * here — and `the doors each map can be entered by` below pins the surviving
 * set so one cannot go quiet by breaking.
 *
 * Flooded once per map for the whole file (`DOORS`).
 */
function usableDoors(fixture: ObstacleFixture) {
    let doors = DOORS.get(fixture);
    if (!doors) {
        doors = (fixture.entrances ?? []).flatMap(entrance => {
            try {
                return [{ entrance, reach: mapReach(fixture, entrance) }];
            } catch {
                return [];
            }
        });
        DOORS.set(fixture, doors);
    }
    return doors;
}

/** Which doors a point can be walked straight in from, as sorted facings. */
function lanesTo(fixture: ObstacleFixture, point: { x: number; y: number }): string[] {
    return usableDoors(fixture)
        .filter(({ entrance, reach }) => reach.lane(point, entrance.into).clear)
        .map(({ entrance }) => entrance.into)
        .sort();
}

describe('the maps derive their entrance directions (doc 32 §6)', () => {
    it.each([
        ['north', NORTH, ['entrance_west→E', 'entrance_north→S', 'spawn-south→N']],
        ['south', SOUTH, ['entrance_north→S']],
    ])('%s knows which way a player walks in through each gate', (_map, fixture, expected) => {
        // Not authored anywhere: `edgeFacing` reads it off which edge the
        // marker is hard against. A gate on the west edge faces east because
        // that is the only way off it and into the map.
        expect(fixture.entrances?.map(e => `${e.name}→${e.into}`)).toEqual(expected);
        for (const entrance of fixture.entrances ?? []) {
            expect(
                edgeFacing(entrance, fixture.mapWidth, fixture.mapHeight),
                `${entrance.name} facing is stale — re-run emit:map-obstacles`,
            ).toBe(entrance.into);
        }
    });

    it('leaves the interior doors out, because they are not ways into the map', () => {
        // `entrance_post_office` is a door into a BUILDING and the Guild
        // Grounds mounts it as the `postoffice` station; a marker 176px from
        // the nearest edge has no inward direction, and claiming one would
        // point the lane at a wall.
        const named = new Set((NORTH.entrances ?? []).map(entrance => entrance.name));
        expect(named).not.toContain('entrance_post_office');
        expect(edgeFacing(marker(NORTH, 'entrance_post_office'), NORTH.mapWidth, NORTH.mapHeight))
            .toBeNull();
    });

    it('carries the gate each district actually spawns arrivals at', () => {
        // The specs must flood from where the game puts the player, not from
        // whichever marker reads well. Both descriptors' `hub` spawn — the
        // road in from the square — has to be one of these doors.
        expect(() => door(NORTH, NORTH_DESCRIPTOR.spawns!['hub'])).not.toThrow();
        expect(() => door(SOUTH, SOUTH_DESCRIPTOR.spawns!['hub'])).not.toThrow();
    });

    it('the doors each map can be entered by', () => {
        // The census below only walks these, so pin them: a door that starts
        // throwing drops out of `usableDoors` silently, and its station rows
        // would quietly shrink to `[]` and still pass.
        expect(usableDoors(NORTH).map(({ entrance }) => entrance.name)).toEqual([
            'entrance_west',
            'entrance_north',
            'spawn-south',
        ]);
        // The Landing's one road in: its west path is closed, and a ferry lands on the pier.
        expect(usableDoors(SOUTH).map(({ entrance }) => entrance.name)).toEqual([
            'entrance_north',
        ]);
    });
});

describe('the lane oracle catches the wall the flood walked around', () => {
    /**
     * Directly up the lawn from the orphan, one walk-up radius clear of it —
     * derived from the rect rather than typed, so it stays the spot the wall
     * was actually in front of. This is the kind of place the Stadium was
     * being tried when the wall was found.
     */
    const LAWN_SPOT = {
        x: ORPHAN_MISSION_BOARD.kind === 'rect'
            ? ORPHAN_MISSION_BOARD.x + ORPHAN_MISSION_BOARD.w / 2
            : 0,
        y: ORPHAN_MISSION_BOARD.kind === 'rect'
            ? ORPHAN_MISSION_BOARD.y - STATION_RADIUS
            : 0,
    };
    const AS_SHIPPED_2026_09_20 = withCollider(NORTH, ORPHAN_MISSION_BOARD);
    const gate = door(NORTH, 'spawn-south');

    it('the reach spec was green on the map that had the wall — that is the gap', () => {
        // The whole reason this file exists. `approach` floods, the flood
        // rounds a 40×24 rect without noticing, and the spot reports all
        // eight octants reachable.
        const { octants, closest } = mapReach(AS_SHIPPED_2026_09_20, gate).approach(LAWN_SPOT);
        expect([...octants].sort()).toEqual([...OCTANTS].sort());
        expect(closest).toBeLessThan(STATION_RADIUS);
    });

    it('the lane in from the town road is not', () => {
        const blocked = mapReach(AS_SHIPPED_2026_09_20, gate).lane(LAWN_SPOT, gate.into);
        expect(blocked.clear).toBe(false);
        expect(blocked.reason).toBe('stuck');
        // Stopped dead against the rect's south face, which is where a player
        // walking north up the lawn met it: the 16×16 body's top is flush
        // with `y + h`, and the walking sprite is 8px above its own centre,
        // so the sprite parks at exactly the face it ran into.
        const southFace =
            ORPHAN_MISSION_BOARD.kind === 'rect'
                ? ORPHAN_MISSION_BOARD.y + ORPHAN_MISSION_BOARD.h
                : 0;
        expect(blocked.stalledAt!.y).toBeCloseTo(southFace, 0);
        expect(blocked.stalledAt!.x).toBeCloseTo(LAWN_SPOT.x, 0);
    });

    it('and is clear on the map with the rect removed', () => {
        // Same spot, same door, `a9350bb` applied: the oracle is reading the
        // wall and not something else about the lawn.
        expect(mapReach(NORTH, gate).lane(LAWN_SPOT, gate.into).clear).toBe(true);
    });

    it('does not fail a station just for standing behind a counter', () => {
        // A lane that scrapes along the front of a building and arrives is a
        // good walk-up; only stopping dead or doubling back is not. The
        // megashop is PMDO's painted market counter and its lane still runs.
        const megashop = marker(NORTH, NORTH_STATIONS.find(s => s.key === 'megashop')!.anchor);
        expect(mapReach(NORTH, gate).lane(megashop, gate.into).clear).toBe(true);
    });
});

describe('the lane every mounted station has (doc 32 §6)', () => {
    /**
     * Which gates each station can be walked straight in from, on the shipped
     * maps. Not an invariant — a station with no lane is usually correct, and
     * the reason is next to it — but a census: drop an obstacle in one of
     * these lanes and the row that loses it names itself.
     *
     * `[]` means every gate's straight walk-in stops somewhere. For all four
     * of the Guild Grounds' it is the post office: the building sits between
     * them and every gate, so the route is round it and there is no straight
     * lane to claim.
     */
    const NORTH_LANES: Record<string, string[]> = {
        // The post office's own front door, which is why it has lanes at all:
        // PMDO painted the approach to it.
        postoffice: ['E', 'S'],
        megashop: ['N'],
        // The relearner (doc 30 §1.5) is the other painted counter on this
        // frontage — 112px east of the megashop and 16px further south — so it
        // claims the same straight lane in from the north gate. It arrived on
        // a branch this census predates; the row is the census noticing.
        relearner: ['N'],
        // Smeargle's Look Studio (2026-11-22) is the swap stall, the
        // relearner's twin 112px east on the same frontage: the same
        // straight lane in from the north gate.
        studio: ['N'],
        // Croagunk's Swap Shop (doc 88 §5, 2026-12-21) is the music stall on
        // the north road: the paddock fence below that road and the fence
        // behind the stall stop every straight walk-in, so it is reached
        // along the road.
        swapshop: [],
        quiz: ['S'],
        dojo: ['S'],
        yard: ['S'],
        'yard-chess': [],
        'yard-gummi': [],
        'yard-memory': ['E', 'S'],
        casino: ['N', 'S'],
        rps: [],
        // The Stadium's move on 2026-09-20 was made on exactly this claim,
        // hand-checked at the time: "the lane north from the road at this x is
        // clear, so walking up to the club is a straight line rather than a
        // detour around the mission board's invisible collider". `N` is that
        // sentence, and it is now checked by the thing that files it. The
        // 2026-10-21 move to x=106 (the lawn's middle, under the new hall)
        // gave up the straight walk-in from the south gate, which now ends in
        // the south tree line; that arrival comes round along the road.
        stadium: ['N'],
        // Spinda's Café (doc 45 §5.1): a straight walk DOWN from the north
        // gate. From the south gate and the west gate the walk-in ends in the
        // picnic ground's stump table and the guildhall's east side, so those
        // arrivals come round — the juice bar's situation, one lawn east.
        restaurant: ['S'],
        // Marowak's Colosseum (doc 64 §7): the gate step of the arena on the
        // east lawn since 2026-10-26. No gate's straight walk-in reaches it:
        // down from the north gate ends in the café's picnic stump table,
        // and the south and west arrivals come up the east road and turn in,
        // a straight hold from the road that `colosseum-building.spec.ts`
        // walks with the building's solids standing.
        colosseum: [],
    };

    const SOUTH_LANES: Record<string, string[]> = {
        courier: ['S'],
        // On its island: along the beach and up the steps.
        spring: [],
        // The elder is at the end of a PIER with sea either side. You walk
        // the boards; there is no lane in from a gate.
        pond: [],
    };

    it.each(NORTH_STATIONS.map(station => [station.key, station.anchor] as const))(
        'Guild Grounds %s',
        (key, anchor) => {
            expect(lanesTo(NORTH, marker(NORTH, anchor))).toEqual(NORTH_LANES[key]);
        },
    );

    it.each(SOUTH_STATIONS.map(station => [station.key, station.anchor] as const))(
        'the Landing %s',
        (key, anchor) => {
            expect(lanesTo(SOUTH, marker(SOUTH, anchor))).toEqual(SOUTH_LANES[key]);
        },
    );

    it('every station with no straight lane is still reachable the long way', () => {
        // The census rows that read `[]` are claims about the WALK, never
        // about reachability — `district-station-reach.spec.ts` owns that and
        // must stay green for the same points. Asserting both here is what
        // stops a future edit "fixing" an empty row by walling a station off.
        const gate = door(NORTH, NORTH_DESCRIPTOR.spawns!['hub']);
        const reach = mapReach(NORTH, gate);
        // `?? []` so a station the census has no row for yet is checked for
        // reachability rather than crashing this test: the missing row is
        // already one named failure above, and two failures where the second
        // is a TypeError in an unrelated assertion only hides the first.
        for (const station of NORTH_STATIONS.filter(s => (NORTH_LANES[s.key] ?? []).length === 0)) {
            const point = marker(NORTH, station.anchor);
            expect(reach.approach(point).octants.length, station.key).toBeGreaterThan(0);
        }
    });
});

/**
 * The walks the browser suite no longer takes (2026-09-22).
 *
 * Two e2e specs used to cross these maps with arrow keys to reach a dialog:
 * `guild-grounds-round-trip` walked to the dojo and back to the south
 * opening, and `landing-pond-reach` walked past the spring onto the pier, off
 * it and back. Neither walk was the spec's subject — the round trip now warps
 * out with `openRoad` and opens the dojo with `openDistrictStation`, and the
 * pond spec was deleted as a subset of `landing-round-trip` (which still
 * walks, because the walk is ITS subject). What those walks proved about the
 * maps is proved here instead, leg for leg, with the same waypoints and the
 * same tolerances the e2e used, so a collider that lands on one of these
 * routes names the leg it broke.
 *
 * A leg is `MapReach.walk`: the stick held at the waypoint, sliding along
 * what it meets, never routing round. That is stricter than the e2e's
 * closed-loop `walkTo`, which re-aims every burst; a route green here is one
 * a player holding the obvious direction gets down.
 */
describe('the walks the browser suite no longer takes (2026-09-22)', () => {
    interface Leg {
        to: { x: number; y: number };
        label: string;
        within?: number;
    }

    /** Walk the legs in order; every one has to arrive. Returns the end. */
    function walkLegs(reach: MapReach, from: { x: number; y: number }, legs: Leg[]): Walk {
        let walked: Walk = { arrived: true, reason: 'arrives', end: from };
        for (const leg of legs) {
            walked = reach.walk(walked.end, leg.to, leg.within);
            expect(
                walked.arrived,
                `${leg.label}: ${walked.reason} at ` +
                    `(${walked.end.x.toFixed(0)},${walked.end.y.toFixed(0)})`,
            ).toBe(true);
        }
        return walked;
    }

    describe('the Guild Grounds, spawn-south → the dojo → the road home', () => {
        const spawn = marker(NORTH, NORTH_DESCRIPTOR.spawns!['hub']);
        const reach = mapReach(NORTH, spawn);
        const dojo = marker(NORTH, NORTH_STATIONS.find(s => s.key === 'dojo')!.anchor);
        const targets: PromptTarget[] = NORTH_STATIONS.map(station => ({
            key: station.key,
            ...marker(NORTH, station.anchor),
        }));
        const home = NORTH_DESCRIPTOR.exits['hub'];
        /**
         * The e2e's lanes: x 152 threads the 48px gap between the mission
         * hut (ends x 128) and the market's west wall (starts x 176); y 360
         * is clear from x 112 to x 840 and passes north of the hedge row at
         * y 384–408 that sits between the plaza and the west lane.
         */
        const SOUTH_LANE_X = 152;
        const CROSS_LANE_Y = 360;

        it('walks up the south lane and along the cross lane to the dojo, prompt up', () => {
            const atDojo = walkLegs(reach, spawn, [
                { to: { x: SOUTH_LANE_X, y: 560 }, label: 'up the south lane' },
                { to: { x: SOUTH_LANE_X, y: CROSS_LANE_Y }, label: 'the cross lane' },
                { to: dojo, label: 'the dojo', within: 40 },
            ]);
            // Pressing E there opened Marowak — the prompt has to name him.
            expect(reach.promptAt(atDojo.end, targets)).toBe('dojo');
        });

        it('walks back off the plaza, west, and down through the gap into the road home', () => {
            const belowTheHuts = walkLegs(reach, dojo, [
                { to: { x: dojo.x, y: CROSS_LANE_Y }, label: 'north off the plaza' },
                { to: { x: SOUTH_LANE_X, y: CROSS_LANE_Y }, label: 'the west end of the cross lane' },
                { to: { x: SOUTH_LANE_X, y: 640 }, label: 'down the south lane, through the gap' },
            ]);
            // y 640 with the huts behind it is only reachable through the gap.
            expect(belowTheHuts.end.y).toBeGreaterThan(600);
            const out = reach.walkInto(
                belowTheHuts.end,
                home.rect!,
                INTENT_FACING[home.intent!],
            );
            expect(out.arrived, `stopped at (${out.end.x},${out.end.y})`).toBe(true);
        });

        it('lands arrivals already inside the road home, so one held key leaves', () => {
            // Why the round trip can go home without the walk above: the
            // square's road puts the player down INSIDE the exit rect, and
            // standing in it does not depart (`maybeDepart` wants intent),
            // so holding the intent key from the arrival is the whole leg.
            const out = reach.walkInto(spawn, home.rect!, INTENT_FACING[home.intent!]);
            expect(out.arrived).toBe(true);
            expect(out.end).toEqual(spawn);
        });
    });

    describe('the Landing, the spring → the pier → off it → back on', () => {
        const spawn = marker(SOUTH, SOUTH_DESCRIPTOR.spawns!['hub']);
        const reach = mapReach(SOUTH, spawn);
        const targets: PromptTarget[] = SOUTH_STATIONS.map(station => ({
            key: station.key,
            ...marker(SOUTH, station.anchor),
        }));
        const at = (key: string) => targets.find(target => target.key === key)!;

        it('names the spring on its island, then the pond at the end of the pier', () => {
            const spring = at('spring');
            const pond = at('pond');
            // Arriving, the pier is a real walk away and nothing is offered.
            expect(Math.hypot(spawn.x - pond.x, spawn.y - pond.y)).toBeGreaterThan(
                STATION_RADIUS,
            );
            expect(reach.promptAt(spawn, targets)).toBeNull();

            // Round the island's foot and up its steps: the prompt names the spring.
            const bySpring = walkLegs(reach, spawn, [
                { to: { x: 480, y: 320 }, label: 'down the road onto the sand', within: 24 },
                { to: { x: 640, y: 440 }, label: 'along the beach', within: 24 },
                { to: { x: 752, y: 452 }, label: "the foot of the island's steps", within: 8 },
                { to: { x: 752, y: 388 }, label: 'up the steps', within: 24 },
                { to: spring, label: 'up to the spring', within: 40 },
            ]);
            expect(reach.promptAt(bySpring.end, targets)).toBe('spring');

            // Out onto the boards: the prompt names the pond.
            const onPier = walkLegs(reach, bySpring.end, [
                { to: { x: 752, y: 388 }, label: 'back to the steps', within: 24 },
                { to: { x: 752, y: 452 }, label: 'down the steps', within: 8 },
                { to: { x: 640, y: 424 }, label: 'back along the beach', within: 8 },
                { to: { x: 540, y: 422 }, label: 'below the shore rocks', within: 8 },
                { to: { x: 536, y: 392 }, label: 'between them', within: 8 },
                { to: { x: 480, y: 420 }, label: 'the head of the pier', within: 6 },
                { to: { x: 480, y: 604 }, label: 'the crossing of the boards', within: 4 },
                { to: pond, label: 'the end of the pier', within: 40 },
            ]);
            expect(reach.promptAt(onPier.end, targets)).toBe('pond');

            // Back up the beach: out of the pond's reach…
            const offPier = walkLegs(reach, onPier.end, [
                { to: { x: 480, y: 604 }, label: 'back along the arm', within: 4 },
                { to: { x: 480, y: 420 }, label: 'back up the beach', within: 6 },
            ]);
            expect(reach.promptAt(offPier.end, targets)).not.toBe('pond');

            // …and out again, which is the walk a player actually makes.
            const again = walkLegs(reach, offPier.end, [
                { to: { x: 480, y: 604 }, label: 'the boards again', within: 4 },
                { to: pond, label: 'the pier again', within: 40 },
            ]);
            expect(reach.promptAt(again.end, targets)).toBe('pond');
        });
    });
});
