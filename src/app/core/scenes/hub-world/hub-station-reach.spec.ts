import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import { KECLEON_ALCOVE, REGISTER_FRONT } from '../../../../testing/square-approaches';
import type { MapArea } from '../../../../testing/square-approaches';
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

/** Every sprite position in `area` a player can actually be standing at. */
function standableIn(area: MapArea): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    for (let y = area.minY; y <= area.maxY; y++) {
        for (let x = area.minX; x <= area.maxX; x++) {
            if (REACH.standable({ x, y })) points.push({ x, y });
        }
    }
    return points;
}

/**
 * Where holding one direction from `from` comes to rest.
 *
 * A px at a time until the next one is not standable, which is what a held
 * arrow key does to a body Arcade separates from a static collider — and the
 * only kind of arrival an e2e probe can place precisely (`INPUT_STEP_PX`).
 */
function leanFrom(from: { x: number; y: number }, dx: number, dy = 0): { x: number; y: number } {
    let at = from;
    while (REACH.standable({ x: at.x + dx, y: at.y + dy })) at = { x: at.x + dx, y: at.y + dy };
    return at;
}

/** The pair served across one painted stall — see their own describe below. */
const BROTHERS: ReadonlySet<string> = new Set(['shop', 'tmshop']);

describe('hub stations are reachable on foot (doc 08)', () => {
    it('reads its hitboxes out of the repo, not off the CDN', () => {
        // W1's premise: the square's map is `public/maps/square.json` now, so
        // a hitbox change is a diff and this fixture is a re-emit of a file in
        // the same commit. It used to be fetched from the CDN's hand-managed
        // `feature/` prefix, which made the square the one map in town whose
        // collision could not be reviewed or changed here.
        expect(HUB_DESCRIPTOR.mapJson).toBe('maps/square.json');
        expect(HUB_DESCRIPTOR.mapOnCdn ?? false).toBe(false);
        expect(FIXTURE.source).toBe('public/maps/square.json');
        // The PAINTING stays on the CDN — it is art, and 350KB of it.
        expect(HUB_DESCRIPTOR.tileset?.imageUrl).toBe('feature/hub-world/5327.png');
    });

    it('the square ships no Stations layer, so the table IS the source', () => {
        // The premise of `stationsOnMap: false`, asserted rather than assumed:
        // the moment the square's map gains a "Stations" layer, the anchors in
        // `square-stations.ts` start winning and this spec should read the
        // fixture like the districts do. This is what will say so.
        expect(FIXTURE.stations ?? []).toEqual([]);
        expect(HUB_DESCRIPTOR.stationsOnMap).toBe(false);
    });

    it('holds the twelve stations doc 32 §3 leaves in the square', () => {
        // Eight went north with H2 (dojo, yard and its three tables, rps,
        // team, quiz, megashop), three went south with H3 (pond, post,
        // spring) and `wareshop` went WEST with H4, onto the plot map beside
        // the homes. The owner's 2026-09-15 playtest sent `team` back — the
        // register belongs where parties are made and dispatched — so what is
        // here is the daily loop, the register, the charter guild, the two
        // daily hooks and the west road's signpost.
        expect(SQUARE_STATIONS.map(station => station.key).sort()).toEqual(
            [
                'bank', 'board', 'coin', 'gate', 'guild', 'party',
                'plot', 'shop', 'storage', 'team', 'tmshop',
            ].sort(),
        );
        expect(SQUARE_STATIONS).toHaveLength(12 - 1); // the visitor is the 12th
        expect(ALL_STATIONS).toHaveLength(12);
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
        // FIVE counters are the declared exception, and it is the same one the
        // Guild Grounds' stall gets: a keeper the painting puts behind a
        // counter is served across it and not from behind. W1 re-cut the
        // obstacle layer from the painting itself, and that is what grew this
        // set from three to five — the Kangaskhan storage and Chansey's
        // register have always been drawn standing inside a building and
        // behind a desk respectively, and until the hitboxes said so a player
        // could walk through both. What the rule still forbids is a counter
        // nobody can reach at all, which is the bug it was written for.
        const acrossACounter = new Set(['shop', 'tmshop', 'bank', 'team', 'storage']);
        for (const station of ALL_STATIONS) {
            const { octants, closest } = REACH.approach(station);
            expect(closest, station.key).toBeLessThan(STATION_RADIUS);
            if (acrossACounter.has(station.key)) {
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
        //
        // ONE declared exception, and the test below is what earns it: the
        // two Kecleon brothers are served across the same painted stall, so
        // the rule they are held to is not distance but that the alcove in
        // front of the counter splits cleanly between them.
        for (let i = 0; i < ALL_STATIONS.length; i++) {
            for (let j = i + 1; j < ALL_STATIONS.length; j++) {
                const a = ALL_STATIONS[i];
                const b = ALL_STATIONS[j];
                if (BROTHERS.has(a.key) && BROTHERS.has(b.key)) continue;
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(
                    distance,
                    `${a.key} and ${b.key} are ${Math.round(distance)}px apart`,
                ).toBeGreaterThanOrEqual(64);
            }
        }
    });

    describe('the two Kecleons share one stall (owner playtest 2026-09-15)', () => {
        // "The TM Kecleon store should also be next to the Kecleon shop in its
        // old position." H4 had read doc 32 §1 as "no two keepers on this
        // carpet" and sent the TM counter 473px away to the square's other
        // painted stall; the owner's correction is that the bug was FOUR
        // brothers on it, not two.
        //
        // So the bar changes rather than relaxes. The 64px rule cannot apply
        // to a pair standing behind one 41px counter, and what has to hold
        // instead is that the street in front of that counter splits between
        // them — which is geometry, and asserted here against the shipped
        // collider layer, not against the radius arithmetic that let four
        // stacked prompts pass in the first place.
        const shop = SQUARE_STATIONS.find(station => station.key === 'shop')!;
        const tms = SQUARE_STATIONS.find(station => station.key === 'tmshop')!;

        it('stands them 20–24px apart on the carpet, both served across it', () => {
            expect(shop.y, 'same counter, same row').toBe(tms.y);
            const gap = Math.abs(tms.x - shop.x);
            expect(gap, 'brothers 20–24px apart').toBeGreaterThanOrEqual(20);
            expect(gap, 'brothers 20–24px apart').toBeLessThanOrEqual(24);
            // The painted carpet is world x 279–320 (doc 32 §3), and the two
            // props on it — a sack at its west end, a barrel at its east —
            // leave x 280–305 clear. Both keepers stand in that strip.
            for (const station of [shop, tms]) {
                expect(station.x, `${station.key} is on the carpet`).toBeGreaterThanOrEqual(280);
                expect(station.x, `${station.key} is on the carpet`).toBeLessThanOrEqual(305);
            }
        });

        it('gives each brother his own label, clear of the other', () => {
            expect(shop.labelKey).not.toBe(tms.labelKey);
            // Two 12px labels centred 24px apart print through each other, so
            // exactly one of the pair is lifted, by more than a line.
            const offsets = [shop.labelOffsetY ?? 0, tms.labelOffsetY ?? 0];
            expect(Math.abs(offsets[0] - offsets[1]), 'label rows').toBeGreaterThanOrEqual(12);
            // …and nothing else in the square carries one: the offsets only
            // ever existed for keepers sharing a counter (doc 32 §1).
            for (const station of SQUARE_STATIONS) {
                if (BROTHERS.has(station.key)) continue;
                expect(station, `${station.key} label offset`).not.toHaveProperty('labelOffsetY');
            }
        });

        it('splits the alcove in front of the counter between them', () => {
            // The street in front of the stall is a pocket 24px wide: a 16px
            // body can stand at sprite x 280…303 and no further either way.
            // Those two walls are what a player actually ends a walk against,
            // which is why they are the assertion — `e2e/tests/kecleon-
            // brothers.spec.ts` walks into each one and reads the prompt.
            //
            // W1 moved both walls a pixel or two (281…305 before it): the
            // alcove used to be bounded by whatever the old hand-drawn
            // colliders happened to say, and is now bounded by the stall's
            // painted brickwork and the hedge rows either side of it.
            const y = 267;
            expect(REACH.standable({ x: 280, y }), 'west wall').toBe(true);
            expect(REACH.standable({ x: 279, y }), 'west of the west wall').toBe(false);
            expect(REACH.standable({ x: 303, y }), 'east wall').toBe(true);
            expect(REACH.standable({ x: 304, y }), 'east of the east wall').toBe(false);

            const nearest = (x: number): string => {
                const toShop = Math.hypot(x - shop.x, y - shop.y);
                const toTms = Math.hypot(x - tms.x, y - tms.y);
                // Both have to be offered at all before "nearest" means
                // anything — a brother outside the radius is not a tie broken,
                // he is a station with no prompt.
                expect(Math.min(toShop, toTms), `x=${x}`).toBeLessThan(STATION_RADIUS);
                return toShop <= toTms ? 'shop' : 'tmshop';
            };
            expect(nearest(280), 'against the west wall').toBe('shop');
            expect(nearest(303), 'against the east wall').toBe('tmshop');
            // The midpoint of the pair sits inside the alcove rather than off
            // one end of it, or one brother owns the whole frontage and the
            // other is unreachable in practice (which is what sending the TM
            // counter 24px east of centre would have done).
            const split = (shop.x + tms.x) / 2;
            expect(split).toBeGreaterThan(280 + 8);
            expect(split).toBeLessThan(303 - 8);
        });

        it('parks a lean from anywhere in the alcove on the right brother', () => {
            // What `e2e/tests/kecleon-brothers.spec.ts` asserts after walking:
            // hold west and the shop keeper is the nearest and in reach, hold
            // east and it is his brother. The e2e probe cannot choose where in
            // the alcove it ends up — a key press places the walker to ~32px
            // at best, and to far less than that on a 3fps runner — so the
            // guarantee has to hold from EVERY square of it, which is a
            // question about the collider layer and is answered here.
            const points = standableIn(KECLEON_ALCOVE);
            expect(points.length, 'the alcove has no standable ground').toBeGreaterThan(0);
            const split = (shop.x + tms.x) / 2;
            for (const from of points) {
                const west = leanFrom(from, -1);
                expect(west.x, `west from (${from.x},${from.y})`).toBe(280);
                expect(west.x, `west of the split from (${from.x},${from.y})`).toBeLessThan(split);
                expect(
                    Math.hypot(west.x - shop.x, west.y - shop.y),
                    `the shop, west from (${from.x},${from.y})`,
                ).toBeLessThan(STATION_RADIUS);

                const east = leanFrom(from, 1);
                expect(east.x, `east from (${from.x},${from.y})`).toBe(303);
                expect(east.x, `east of the split from (${from.x},${from.y})`).toBeGreaterThan(
                    split,
                );
                expect(
                    Math.hypot(east.x - tms.x, east.y - tms.y),
                    `the TM counter, east from (${from.x},${from.y})`,
                ).toBeLessThan(STATION_RADIUS);
            }
        });
    });

    describe('the areas an e2e walk has to end inside (`square-approaches.ts`)', () => {
        // A probe presses arrow keys, so it cannot arrive at a POINT — it
        // arrives somewhere, and `walkInside` is what makes "somewhere" a
        // place the colliders bound rather than a tolerance that grows with
        // the runner (the 2026-09-15 deploy's shard-3 failure). That only
        // works while the areas mean what they say about the shipped hitboxes,
        // which is a fixture question, which is this file's.
        const team = SQUARE_STATIONS.find(station => station.key === 'team')!;

        it('lets nothing but the alcove inside the alcove area', () => {
            // The slack on the walled sides is what makes the containment test
            // immune to a px of physics wobble; it is only free if no OTHER
            // ground on the map lies in it, or "inside the area" would stop
            // meaning "in the alcove" — which is the whole assertion.
            for (const at of standableIn(KECLEON_ALCOVE)) {
                expect(at.x, `(${at.x},${at.y}) is in the alcove`).toBeGreaterThanOrEqual(280);
                expect(at.x, `(${at.x},${at.y}) is in the alcove`).toBeLessThanOrEqual(303);
                expect(at.y, `(${at.x},${at.y}) is in the alcove`).toBeGreaterThanOrEqual(264);
            }
        });

        it('keeps every corner of the register approach inside her radius', () => {
            const points = standableIn(REGISTER_FRONT);
            expect(points.length, 'no ground in front of the counter').toBeGreaterThan(0);
            for (const at of points) {
                expect(
                    Math.hypot(at.x - team.x, at.y - team.y),
                    `(${at.x},${at.y}) to the register`,
                ).toBeLessThan(STATION_RADIUS);
            }
        });

        it('has the counter stop a walk that overshoots north into it', () => {
            // The other half of what `walkInside` needs: a walk aimed at the
            // middle of this strip cannot sail out of the top of it, because
            // the top of it is Chansey's counter.
            for (const at of standableIn(REGISTER_FRONT)) {
                const north = leanFrom(at, 0, -1);
                expect(north.y, `north from (${at.x},${at.y})`).toBeGreaterThanOrEqual(
                    REGISTER_FRONT.minY,
                );
            }
        });
    });

    it('puts the west road in the fence gap, not beside the bush', () => {
        // Owner playtest 2026-09-15: "the hitbox for it needs to be shifted
        // down between the fences instead of by the bush. It's misaligned
        // center."
        //
        // The west edge of the painting carries two fences with the road out
        // between them. What that means in the OBSTACLE layer is one blocked
        // band, then a clear run, then another blocked band — and the road
        // mouth has to be centred in the clear run. Measured, rather than
        // written down as a number: an edge the painting re-cuts moves, and a
        // spec that hard-codes 292 would go green on a mouth that had drifted
        // back onto the fence.
        const plot = SQUARE_ROADS.find(road => road.name === 'plot')!;
        const atEdge = (y: number): boolean => REACH.standable({ x: 8, y });
        let top = plot.exit.rect.y;
        while (top > 0 && atEdge(top - 2)) top -= 2;
        let bottom = plot.exit.rect.y + plot.exit.rect.h;
        while (bottom < FIXTURE.mapHeight && atEdge(bottom + 2)) bottom += 2;
        // A gap with fence either side of it, and not simply "the west edge".
        expect(atEdge(top - 2), 'fence above the gap').toBe(false);
        expect(atEdge(bottom + 2), 'fence below the gap').toBe(false);
        // Centred in it, within a tile — "misaligned center" is the bug.
        const rectMid = plot.exit.rect.y + plot.exit.rect.h / 2;
        expect(Math.abs(rectMid - (top + bottom) / 2), 'mouth off centre').toBeLessThanOrEqual(8);
        // …and the road home lands in the same gap, on its own middle.
        expect(REACH.standable(plot.returnSpawn), 'spawn-west').toBe(true);
        expect(Math.abs(plot.returnSpawn.y - rectMid)).toBeLessThanOrEqual(8);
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
