import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import GUILD_HALL_OBSTACLES from '../../../../../testing/fixtures/guild-hall-obstacles.json';
import POST_OFFICE_OBSTACLES from '../../../../../testing/fixtures/postoffice-obstacles.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { INTENT_FACING, OCTANTS, STATION_RADIUS, mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { rosterBodies } from '../../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { GUILD_CORNER_BANNER, GUILD_CORNER_BOOK, GUILD_CORNER_SPOTS, GUILD_HALL_DESCRIPTOR, GUILD_HALL_STATIONS } from './guild-hall-stations';
import {
    PIER_DECK,
    SOUTH_DESCRIPTOR,
    SOUTH_SEA_PROPS,
    SOUTH_STATIONS,
} from './landing-stations';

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

/**
 * The frames every map here is re-flooded with — the roster's biggest walker,
 * its smallest, and the widest frame any animation shows. See
 * `walker-body.ts`: the walker's collider used to assume a 32×32 frame, so
 * Articuno's 88px Walk put its body 28px off its own feet and large Pokémon
 * could not reach a counter they were standing at.
 */
const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

/** Every station point on the map, in map order, with its index for duplicates. */
const STATIONS = (FIXTURE.stations ?? []).map((station, index) => ({ ...station, index }));

describe('Guild Grounds stations are reachable on foot (doc 32 §2)', () => {
    it('the map ships the station list the scene anchors to', () => {
        // PMDO's own 13 interactables/markers, plus the eight anchors H2 added
        // for the stations doc 32 §3 moved north. The count does not move when
        // a station does: the owner's 2026-09-15 playtest sent Chansey's
        // register back to the square and left her anchor here carrying the
        // post office's DOOR (`postoffice`), which is PMDO's own marker anyway.
        // The casino adds one anchor on the east edge of the Play Yard, and
        // `stadium-door` one on the road below the club (an arrival point,
        // not a station — see `NORTH_DESCRIPTOR.spawns`). Spinda's Café
        // (doc 45 §5.1) adds two more the same way: `restaurant`, and
        // `restaurant-door` on the picnic lawn below it. Marowak's Colosseum
        // (doc 64 §1.2) adds `colosseum`, its gate on the east lawn, and
        // `colosseum-gate`, the arrival point leaving the arena lands on.
        expect(STATIONS).toHaveLength(28);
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
        // from the south and nowhere else. `tutor` — Electivire's relearner
        // counter (doc 30 §1.5) — is the second of exactly the same kind:
        // it is PMDO's own tutor stall, painted with its post inside the
        // obstacle layer, so the player stands on the customer side (the
        // four southern octants, nearest ground 9px away) and is served
        // across it. Both are held to "reachable at all" here, and both are
        // held to NOT being swappable by the declaration test below — which
        // is the assertion that would fail if either stall were ever
        // re-painted as open ground. `swap`, the tutor stall's twin 112px
        // east, is the third: Smeargle's Look Studio since 2026-11-22.
        // `music`, the same counter on the north road, is the fourth:
        // Croagunk's Swap Shop since 2026-12-21.
        const acrossACounter = new Set(['megashop', 'relearner', 'studio', 'swapshop']);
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

    it('offers every station it mounts somewhere a player can stand', () => {
        // `approach` says the ground is there; this says the PROMPT ever
        // names the station on it — the scene's own `nearestWithin` over
        // every mounted target, asked at every cell the south gate reaches.
        // A station nearer to a neighbour than to itself from every spot in
        // its radius is one the player walks up to and is offered the other.
        const targets: PromptTarget[] = NORTH_STATIONS.map(station => ({
            key: station.key,
            ...marker(station.anchor),
        }));
        for (const target of targets) {
            expect(
                SOUTH_REACH.promptSpot(target.key, targets),
                `nowhere reachable does the prompt name '${target.key}'`,
            ).not.toBeNull();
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

    it('declares every keeper standing on walkable ground swappable', () => {
        // The keeper place-swap's declaration rule, checked both ways against
        // the shipped colliders (owner 2026-09-20; `district-stations.ts`).
        // A keeper the walker can stand on top of is one the walker has been
        // silently walking THROUGH and must trade places with; a keeper
        // behind a counter must not, because the swap would put the walker
        // inside the obstacle layer.
        //
        // The mega-stone Kecleon is the second case and the one the owner's
        // report named: `shop` is PMDO's painted market counter, his post is
        // inside it, and the nearest ground a player can stand on is 9px
        // south of him on the other side of the stall. Nothing about him can
        // be swapped with, and what stops a player there is the counter.
        for (const station of NORTH_STATIONS.filter(s => s.npcId)) {
            const point = marker(station.anchor);
            const onGround = SOUTH_REACH.standable(point);
            expect(
                station.swappable ?? false,
                `keeper '${station.key}' at (${point.x},${point.y}) stands on ` +
                    `${onGround ? 'walkable ground' : 'a collider'} — swappable must say so`,
            ).toBe(onGround);
        }
        expect(NORTH_STATIONS.find(s => s.key === 'megashop')!.swappable ?? false).toBe(false);
    });

    describe.each(BODIES.map(body => [body.label, body] as const))(
        'a walker on the %s',
        (_label, body) => {
            const reach = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']), body.box);

            it.each(NORTH_STATIONS.map(station => [station.key, station] as const))(
                'can walk up to %s from the south gate',
                (_key, station) => {
                    const point = marker(station.anchor);
                    const { octants, closest } = reach.approach(point);
                    expect(
                        closest,
                        `station '${station.key}' at (${point.x},${point.y}) is ` +
                            `${closest.toFixed(0)}px from the nearest ground a ${body.id} ` +
                            `(${body.frame[0]}×${body.frame[1]}px frame) can stand on, and ` +
                            `the prompt needs ${STATION_RADIUS}px`,
                    ).toBeLessThan(STATION_RADIUS);
                    expect(octants.length, station.key).toBeGreaterThan(0);
                },
            );

            it('arrives on ground, from every gate the map has', () => {
                for (const spawn of STATIONS.filter(s => s.name.startsWith('entrance_'))) {
                    expect(() => mapReach(FIXTURE, spawn, body.box), spawn.name).not.toThrow();
                }
            });
        },
    );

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

    it('puts a player leaving the quiz tent down on ground, beside the door', () => {
        // The two doors on this map lead into ROOMS, not onto roads. The
        // tent's arrival still comes off `spawnFallbacks` rather than a
        // marker the map ships (`district-descriptor.ts`), and a typed
        // coordinate is exactly what `station-reach.ts` exists to stop being
        // taken on trust: a point inside the tree line would drop the player
        // into scenery and let Arcade shove them out sideways.
        const back = NORTH_DESCRIPTOR.spawnFallbacks![Scenes.PersonalityQuiz];
        const door = marker('quiz');
        for (const body of BODIES) {
            const reach = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']), body.box);
            expect(
                reach.standable(back),
                `leaving the tent at (${back.x},${back.y}) puts a ${body.id} ` +
                    `(${body.frame[0]}×${body.frame[1]}px frame) somewhere it cannot stand`,
            ).toBe(true);
            // …and standing there, the door is still offered: the walk-up
            // prompt is how a player gets back IN for a second retake.
            expect(
                Math.hypot(back.x - door.x, back.y - door.y),
                'the tent is out of prompt range from where leaving it lands',
            ).toBeLessThan(STATION_RADIUS);
        }
    });

    it('puts a player leaving the stadium on the road outside it, OUT of its range', () => {
        // The 2026-09-23 soft-lock: the old landing (76,544) was 32px from
        // Bellossom's post, inside the walk-up radius, and the press that
        // left the room re-opened the door on the grounds' first frames.
        // `stadium-door` is a point the map ships, so it is read off the
        // fixture like every other marker — never typed.
        const back = marker(NORTH_DESCRIPTOR.spawns![Scenes.Club]);
        const door = marker('stadium');
        const away = Math.hypot(back.x - door.x, back.y - door.y);
        for (const body of BODIES) {
            const reach = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']), body.box);
            expect(
                reach.standable(back),
                `leaving the stadium at (${back.x},${back.y}) puts a ${body.id} ` +
                    `(${body.frame[0]}×${body.frame[1]}px frame) somewhere it cannot stand`,
            ).toBe(true);
        }
        // Outside the prompt (`nearestWithin` is strict, so == radius is out)
        // but one short step from being back in it: this is the door they
        // came out of, not a walk across the lawn.
        expect(away, 'the stadium prompt is up where leaving it lands').toBeGreaterThanOrEqual(
            STATION_RADIUS,
        );
        expect(away).toBeLessThanOrEqual(STATION_RADIUS + 8);
        // South of the arch, so the y-sort draws the player in front of it.
        expect(back.y).toBeGreaterThan(door.y);
    });

    it('puts a player leaving the café on the lawn outside it, OUT of its range', () => {
        // The Stadium's rule, for the same soft-lock: the press that walked
        // out of the café must not find its door still in range.
        const back = marker(NORTH_DESCRIPTOR.spawns![Scenes.Restaurant]);
        const door = marker('restaurant');
        const away = Math.hypot(back.x - door.x, back.y - door.y);
        for (const body of BODIES) {
            const reach = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']), body.box);
            expect(
                reach.standable(back),
                `leaving the café at (${back.x},${back.y}) puts a ${body.id} ` +
                    `(${body.frame[0]}×${body.frame[1]}px frame) somewhere it cannot stand`,
            ).toBe(true);
        }
        expect(away, 'the café prompt is up where leaving it lands').toBeGreaterThanOrEqual(
            STATION_RADIUS,
        );
        expect(away).toBeLessThanOrEqual(STATION_RADIUS + 8);
        expect(back.y).toBeGreaterThan(door.y);
        expect(NORTH_DESCRIPTOR.spawnFacings?.[Scenes.Restaurant]).toBe('down');
    });
});

/**
 * The Landing's three, asked the same question (doc 32 §6, H3).
 *
 * The map is `south.json` — PMDO's `base_camp`, 504×576px, 49 obstacle rects
 * — and the flood starts at `entrance_north`, the marker the square's south
 * road arrives on, because that is the only route in that exists today.
 *
 * One declared exception, and it is the point of the district: `ferry` is the
 * end of a PIER. The sea around it is a collider, so the elder at the end of
 * the boards is approached from the north — which is what standing on a dock
 * and casting means. Everything else is approachable from all eight.
 */
const SOUTH_FIXTURE = SOUTH_OBSTACLES as ObstacleFixture;

function southMarker(name: string): { x: number; y: number } {
    const point = SOUTH_FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`south.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const SOUTH_REACH_FROM_ROAD = mapReach(
    SOUTH_FIXTURE,
    southMarker(SOUTH_DESCRIPTOR.spawns!['hub']),
);

/** Is this point inside one of the map's colliders (the sea is one)? */
function insideSouthCollider(x: number, y: number): boolean {
    return SOUTH_FIXTURE.colliders.some(collider =>
        collider.kind === 'rect'
            ? x > collider.x &&
              x < collider.x + collider.w &&
              y > collider.y &&
              y < collider.y + collider.h
            : (x - collider.cx) ** 2 + (y - collider.cy) ** 2 < collider.r ** 2,
    );
}

describe('the Landing stations are reachable on foot (doc 32 §2)', () => {
    it('the map ships the station list the scene anchors to', () => {
        const names = new Set((SOUTH_FIXTURE.stations ?? []).map(station => station.name));
        // PMDO's own 13 interactables and markers — H3 added none: all three
        // moved stations sit on places the camp already had.
        expect(names.size).toBe(13);
        for (const station of SOUTH_STATIONS) {
            expect(names, `station '${station.key}' anchor`).toContain(station.anchor);
        }
        // …and the arrival marker the square's south road hands off to.
        expect(names).toContain(SOUTH_DESCRIPTOR.spawns!['hub']);
    });

    it.each(SOUTH_STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the road down',
        (_key, station) => {
            const point = southMarker(station.anchor);
            const { octants, closest } = SOUTH_REACH_FROM_ROAD.approach(point);
            expect(
                octants.length,
                `station '${station.key}' at (${point.x},${point.y}) is walled off from ` +
                    `${SOUTH_DESCRIPTOR.spawns!['hub']} — the nearest the player can stand ` +
                    `is ${closest.toFixed(0)}px, and the prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
        },
    );

    it('the pier is approached from the pier, everything else from any side', () => {
        const overWater = new Set(['pond']);
        for (const station of SOUTH_STATIONS) {
            const point = southMarker(station.anchor);
            const { octants } = SOUTH_REACH_FROM_ROAD.approach(point);
            if (overWater.has(station.key)) {
                expect(octants, station.key).toContain('N');
                continue;
            }
            // The camp's north-east corner is tree line, so the postmaster
            // has his back to it: the walk-up comes off the path.
            expect(octants.length, station.key).toBeGreaterThanOrEqual(5);
        }
    });

    it('offers all three somewhere a player can stand — the pond from the pier', () => {
        // The Landing's half of `landing-pond-reach.spec.ts`, which walked
        // past the spring and out onto the pier to watch the prompt name
        // each. The WALK is still `landing-round-trip`'s; which station the
        // prompt names where is geometry, and this is it.
        const targets: PromptTarget[] = SOUTH_STATIONS.map(station => ({
            key: station.key,
            ...southMarker(station.anchor),
        }));
        for (const target of targets) {
            expect(
                SOUTH_REACH_FROM_ROAD.promptSpot(target.key, targets),
                `nowhere reachable does the prompt name '${target.key}'`,
            ).not.toBeNull();
        }
        // …and the nearest spot the pond is offered from is ON the boards —
        // the walker's feet inside the deck patch, north of the elder — which
        // is the walk out along the pier the deleted spec made.
        const pond = targets.find(target => target.key === 'pond')!;
        const onPier = SOUTH_REACH_FROM_ROAD.promptSpot('pond', targets)!;
        const feet = { x: onPier.x, y: onPier.y + 8 };
        const deck = PIER_DECK.deck;
        expect(onPier.y).toBeLessThan(pond.y);
        expect(feet.x).toBeGreaterThanOrEqual(deck.x);
        expect(feet.x).toBeLessThanOrEqual(deck.x + deck.w);
        expect(feet.y).toBeGreaterThanOrEqual(deck.y);
        expect(feet.y).toBeLessThanOrEqual(deck.y + deck.h);
    });

    it('keeps the moved stations from stacking their prompts', () => {
        // Doc 32 §3's rule, the same one the Guild Grounds is held to.
        for (let i = 0; i < SOUTH_STATIONS.length; i++) {
            for (let j = i + 1; j < SOUTH_STATIONS.length; j++) {
                const a = southMarker(SOUTH_STATIONS[i].anchor);
                const b = southMarker(SOUTH_STATIONS[j].anchor);
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(
                    distance,
                    `${SOUTH_STATIONS[i].key} and ${SOUTH_STATIONS[j].key} are ` +
                        `${Math.round(distance)}px apart`,
                ).toBeGreaterThanOrEqual(64);
            }
        }
    });

    it('leaves all three Landing keepers behind their counters, unswappable', () => {
        // The same both-ways rule as the Guild Grounds. All three of the
        // Landing's keepers are on the water side of something — Pelipper's
        // post, the spring statue, Whiscash at the end of the pier — so none
        // of them stands on ground a walker could be put on, and none is
        // declared `swappable`.
        for (const station of SOUTH_STATIONS.filter(s => s.npcId)) {
            const point = southMarker(station.anchor);
            const onGround = SOUTH_REACH_FROM_ROAD.standable(point);
            expect(
                station.swappable ?? false,
                `keeper '${station.key}' stands on ` +
                    `${onGround ? 'walkable ground' : 'a collider'}`,
            ).toBe(onGround);
        }
    });

    it('the arrival markers are standable ground, and the side ones are not', () => {
        // The two the game uses: where the square's road puts the player, and
        // the crossroads point the descriptor falls back to.
        for (const name of [SOUTH_DESCRIPTOR.spawns!['hub'], 'entrance_center']) {
            expect(() => mapReach(SOUTH_FIXTURE, southMarker(name)), name).not.toThrow();
        }

        // The two it does not, and the reason they are not in `spawns`:
        // PMDO stacked a log pile on each side opening, and its collider
        // covers the marker. A later district wiring the west or east road
        // (doc 32 §6 parks both) has to pick a point on the road instead —
        // this is what will tell them, rather than a player arriving inside
        // a woodpile.
        for (const name of ['entrance_west', 'entrance_east']) {
            expect(SOUTH_DESCRIPTOR.spawns, name).not.toHaveProperty(name.slice(9));
            expect(() => mapReach(SOUTH_FIXTURE, southMarker(name)), name).toThrow(
                /inside a collider/,
            );
        }
    });

    describe.each(BODIES.map(body => [body.label, body] as const))(
        'a walker on the %s',
        (_label, body) => {
            const reach = mapReach(
                SOUTH_FIXTURE,
                southMarker(SOUTH_DESCRIPTOR.spawns!['hub']),
                body.box,
            );

            it.each(SOUTH_STATIONS.map(station => [station.key, station] as const))(
                'can walk up to %s from the road down',
                (_key, station) => {
                    const point = southMarker(station.anchor);
                    const { octants, closest } = reach.approach(point);
                    expect(
                        closest,
                        `station '${station.key}' at (${point.x},${point.y}) is ` +
                            `${closest.toFixed(0)}px from the nearest ground a ${body.id} ` +
                            `(${body.frame[0]}×${body.frame[1]}px frame) can stand on, and ` +
                            `the prompt needs ${STATION_RADIUS}px`,
                    ).toBeLessThan(STATION_RADIUS);
                    expect(octants.length, station.key).toBeGreaterThan(0);
                },
            );

            it('reaches the end of the pier, where Whiscash is', () => {
                // The station the whole harness exists for (playtest
                // 2026-09-12), asked for the largest sprite in the game: the
                // pier is one body wide with sea either side, so a collider
                // that drifted with the frame would fall straight off it.
                const ferry = SOUTH_STATIONS.find(station => station.key === 'pond')!;
                expect(reach.approach(southMarker(ferry.anchor)).octants).toContain('N');
            });
        },
    );

    it('floats the shimmer rings on the water and the pier deck on the pier', () => {
        // `hub-ambient-props.spec.ts`'s water rule, for the props that moved
        // south: a cradle on the sand is the bug this catches.
        for (const prop of SOUTH_SEA_PROPS) {
            expect(
                insideSouthCollider(prop.x, prop.y),
                `${prop.name} at ${prop.x},${prop.y} is not on the water`,
            ).toBe(true);
            for (const station of SOUTH_STATIONS) {
                const point = southMarker(station.anchor);
                expect(
                    Math.hypot(prop.x - point.x, prop.y - point.y),
                    `${prop.name} stands on ${station.key}`,
                ).toBeGreaterThanOrEqual(24);
            }
        }

        // The deck patch covers the hole in the painting and nothing else:
        // the boards are the walkable end of the pier, so they must be OUT of
        // the sea collider, and the plank slice they are cut from must be the
        // shore end of the same pier, immediately above them.
        const deck = PIER_DECK.deck;
        expect(insideSouthCollider(deck.x + deck.w / 2, deck.y + deck.h / 2)).toBe(false);
        expect(PIER_DECK.slice.y + PIER_DECK.slice.h).toBe(deck.y);
        expect(PIER_DECK.slice.w).toBe(deck.w);
        expect(PIER_DECK.slice.x).toBe(deck.x);
        // …and the whole patch is inside the sea BAND the map animates, or it
        // would be painting over grass.
        const sea = { y: 432, h: 144 };
        expect(deck.y).toBeGreaterThanOrEqual(sea.y);
        expect(deck.y + deck.h).toBeLessThanOrEqual(sea.y + sea.h);
    });
});

/**
 * The guild hall (R83): `pnpm run emit:map-obstacles guild-hall`, from the
 * map whose colliders were authored off a hand-drawn floor mask. One way in
 * (the tree-hut door lands on `spawn`) and one way out (walking down into
 * `grounds`), so everything is asked from the spawn.
 */
const HALL_FIXTURE = GUILD_HALL_OBSTACLES as ObstacleFixture;

function hallMarker(name: string): { x: number; y: number } {
    const point = HALL_FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`guild-hall.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const HALL_SPAWN = hallMarker(GUILD_HALL_DESCRIPTOR.spawns![Scenes.HubWorld]);

describe('the guild hall stations are reachable on foot (R83)', () => {
    const reach = mapReach(HALL_FIXTURE, HALL_SPAWN);

    it('the map ships the spawn and every station the scene anchors to', () => {
        const names = new Set((HALL_FIXTURE.stations ?? []).map(station => station.name));
        expect([...names].sort()).toEqual(['clerk', 'guildRoll', 'noticeboard', 'spawn']);
        for (const station of GUILD_HALL_STATIONS) expect(names, station.key).toContain(station.anchor);
        expect(reach.standable(HALL_SPAWN)).toBe(true);
    });

    it.each(GUILD_HALL_STATIONS.map(station => [station.key, station] as const))(
        '%s can be walked up to from the door',
        (_key, station) => {
            const point = hallMarker(station.anchor);
            const { octants, closest } = reach.approach(point);
            expect(
                octants.length,
                `station '${station.key}' at (${point.x},${point.y}) is walled off — the nearest ` +
                    `the player can stand is ${closest.toFixed(0)}px, and the prompt needs ${STATION_RADIUS}px`,
            ).toBeGreaterThan(0);
        },
    );

    it('both boards are read from the floor in front of them, Sentret from every side', () => {
        // The Team Log's board on the left, the Guild Roll's on the right (doc 87 §6).
        for (const name of ['noticeboard', 'guildRoll']) {
            const board = reach.approach(hallMarker(name));
            expect(board.octants, name).toContain('S');
            // On the back wall: nothing north of it is floor.
            expect(board.octants, name).not.toContain('N');
        }
        expect(reach.approach(hallMarker('clerk')).octants).toHaveLength(OCTANTS.length);
    });

    it('offers each station somewhere a player can stand, and they never stack', () => {
        const targets: PromptTarget[] = GUILD_HALL_STATIONS.map(station => ({
            key: station.key,
            ...hallMarker(station.anchor),
        }));
        for (const target of targets) {
            expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        }
        for (const [i, a] of targets.entries()) {
            for (const b of targets.slice(i + 1)) {
                expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key}/${b.key}`).toBeGreaterThanOrEqual(64);
            }
        }
        // The spawn is clear of every prompt: arriving opens nothing.
        expect(reach.promptAt(HALL_SPAWN, targets)).toBeNull();
    });

    it("the Guild corner's four spots, its banner and its book are walked up to, and take no station's prompt (doc 102 §4)", () => {
        const spots = GUILD_CORNER_SPOTS.map((spot, i) => ({ key: `guildmate-${i}`, x: spot.x, y: spot.y }));
        const banner = { key: 'banner', ...GUILD_CORNER_BANNER.foot };
        const book = { key: 'book', ...GUILD_CORNER_BOOK.foot };
        const targets: PromptTarget[] = [
            ...GUILD_HALL_STATIONS.map(station => ({ key: station.key, ...hallMarker(station.anchor) })),
            ...spots,
            banner,
            book,
        ];
        // The rug is off the walkable floor, so nobody walks over the book.
        expect(reach.standable(book)).toBe(false);
        for (const target of targets) expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        for (const spot of spots) expect(reach.standable(spot), spot.key).toBe(true);
        for (const [i, a] of spots.entries()) {
            for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key}/${b.key}`).toBeGreaterThanOrEqual(40);
        }
        // Arriving opens nothing, and the floor in front of the Roll is still the Roll's.
        expect(reach.promptAt(HALL_SPAWN, targets)).toBeNull();
        const roll = hallMarker('guildRoll');
        expect(reach.promptAt({ x: roll.x, y: 208 }, targets)).toBe('guildRoll');
    });

    it('declares its keeper swappable exactly when he stands on the floor', () => {
        for (const station of GUILD_HALL_STATIONS.filter(s => s.npcId)) {
            const onGround = reach.standable(hallMarker(station.anchor));
            expect(station.swappable ?? false, station.key).toBe(onGround);
        }
    });

    it('walks out by holding down from the spawn', () => {
        const exit = GUILD_HALL_DESCRIPTOR.exits['grounds'];
        const rect = HALL_FIXTURE.exits!.find(candidate => candidate.name === 'grounds')!;
        const walk = reach.walkInto(HALL_SPAWN, rect, INTENT_FACING[exit.intent!]);
        expect(walk.arrived, `stalled at (${walk.end.x},${walk.end.y})`).toBe(true);
    });

    describe.each(BODIES.map(body => [body.label, body] as const))('a walker on the %s', (_label, body) => {
        const bodyReach = mapReach(HALL_FIXTURE, HALL_SPAWN, body.box);

        it.each(GUILD_HALL_STATIONS.map(station => [station.key, station] as const))(
            'can walk up to %s from the door',
            (_key, station) => {
                const point = hallMarker(station.anchor);
                const { closest } = bodyReach.approach(point);
                expect(
                    closest,
                    `station '${station.key}' is ${closest.toFixed(0)}px from the nearest ground a ${body.id} ` +
                        `(${body.frame[0]}×${body.frame[1]}px frame) can stand on`,
                ).toBeLessThan(STATION_RADIUS);
            },
        );
    });
});

/**
 * The Pelipper Post Office (doc 87 §2.4): `pnpm run emit:map-obstacles
 * postoffice`, from the map drawn 1:1 on the owner's Rescue Team painting,
 * its colliders off a floor mask. No scene mounts it until G-5, so this asks
 * the map's own points: the two Pelipper stand behind the counter at its two
 * windows and are spoken to across it from the floor in front, the floor
 * behind the counter is closed to a visitor, and the door walks out.
 */
const POST_FIXTURE = POST_OFFICE_OBSTACLES as ObstacleFixture;

function postMarker(name: string): { x: number; y: number } {
    const point = POST_FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`postoffice.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const POST_SPAWN = postMarker('spawn');
const POST_DESKS = ['postmaster', 'sorter'] as const;

describe('the post office desks are reachable across the counter (doc 87 §2.4)', () => {
    const reach = mapReach(POST_FIXTURE, POST_SPAWN);

    it('the map is the painting at 1:1 and ships the spawn, both desks and the door', () => {
        expect([POST_FIXTURE.mapWidth, POST_FIXTURE.mapHeight]).toEqual([368, 296]);
        const names = (POST_FIXTURE.stations ?? []).map(station => station.name).sort();
        expect(names).toEqual(['postmaster', 'sorter', 'spawn']);
        expect(POST_FIXTURE.exits?.map(exit => exit.name)).toEqual(['grounds']);
        expect(reach.standable(POST_SPAWN)).toBe(true);
    });

    it.each(POST_DESKS)('%s is spoken to from the floor in front of the counter, never from behind it', name => {
        const desk = postMarker(name);
        // Behind the counter: not ground a visitor stands on.
        expect(reach.standable(desk), name).toBe(false);
        const { octants, closest } = reach.approach(desk);
        expect(closest, name).toBeLessThan(STATION_RADIUS);
        expect(octants, name).toContain('S');
        expect(octants, name).not.toContain('N');
    });

    it('offers each desk somewhere a player can stand, and arriving opens neither', () => {
        const targets: PromptTarget[] = POST_DESKS.map(key => ({ key, ...postMarker(key) }));
        for (const target of targets) expect(reach.promptSpot(target.key, targets), target.key).not.toBeNull();
        expect(reach.promptAt(POST_SPAWN, targets)).toBeNull();
    });

    it('keeps the floor behind the counter, between the beds, closed to a visitor', () => {
        // The gap between the two straw beds, just behind the counter's windows.
        expect(reach.standable({ x: 204, y: 144 })).toBe(false);
    });

    it('walks out by holding down from the spawn', () => {
        const rect = POST_FIXTURE.exits!.find(candidate => candidate.name === 'grounds')!;
        const walk = reach.walkInto(POST_SPAWN, rect, INTENT_FACING.down);
        expect(walk.arrived, `stalled at (${walk.end.x},${walk.end.y})`).toBe(true);
    });

    describe.each(BODIES.map(body => [body.label, body] as const))('a walker on the %s', (_label, body) => {
        const bodyReach = mapReach(POST_FIXTURE, POST_SPAWN, body.box);

        it.each(POST_DESKS)('can walk up to %s from the door', name => {
            const { closest } = bodyReach.approach(postMarker(name));
            expect(closest, `${name}: ${closest.toFixed(0)}px from the nearest ground a ${body.id} can stand on`)
                .toBeLessThan(STATION_RADIUS);
        });
    });
});
