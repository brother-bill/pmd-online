import { describe, expect, it } from 'vitest';
import OBSTACLES from '../../../../../testing/fixtures/hub-obstacles.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import {
    INTENT_FACING,
    OCTANTS,
    STATION_RADIUS,
    mapReach,
} from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { rosterBodies } from '../../../../../testing/sprite-frames';
import { walkerBodyBox } from '../../../../shared/class/walker-body';
import type { SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { HUB_DESCRIPTOR, SQUARE_ROADS, SQUARE_STATIONS, VISITOR_POINT } from './square-stations';
import { SQUARE_GUILD_STAIRS_ARRIVAL } from './square-guild-stairs';
import { Scenes } from '../../../../shared/enums/scenes';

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

/** The pair served across one painted stall — see their own describe below. */
const BROTHERS: ReadonlySet<string> = new Set(['shop', 'tmshop']);
/** The bulletin board and the gate, 40px apart by the owner's placement (2026-10-21). */
const BOARD_AND_GATE: ReadonlySet<string> = new Set(['board', 'gate']);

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
        expect(HUB_DESCRIPTOR.image).toBe('feature/hub-world/5327.png');
    });

    it('the square ships no Stations layer, so the table IS the source', () => {
        // The premise of `stationsOnMap: false`, asserted rather than assumed:
        // the moment the square's map gains a "Stations" layer, the anchors in
        // `square-stations.ts` start winning and this spec should read the
        // fixture like the districts do. This is what will say so.
        expect(FIXTURE.stations ?? []).toEqual([]);
        expect(HUB_DESCRIPTOR.stationsOnMap).toBe(false);
    });

    it('leaves Meowth in the Play Yard and the other stations in the square', () => {
        // Eight went north with H2 (dojo, yard and its three tables, rps,
        // team, quiz, megashop), three went south with H3 (pond, post,
        // spring) and `wareshop` went WEST with H4, onto the plot map beside
        // the homes. The owner's 2026-09-15 playtest sent `team` back — the
        // register belongs where parties are made and dispatched — so what is
        // here is the daily loop, the register, the charter guild, the two
        // daily hooks and the west road's signpost.
        //
        // `wareshop` came back too (owner 2026-10-13), with a new keeper: the
        // stall left the base entirely, and the same shop was Sudowoodo's, on
        // the square's east side, until the owner's 2026-11-21 playtest sent
        // Sudowoodo and his stall to the player's base (the plot's `wares`).
        //
        // `appraisal` is the eleventh and the newest (doc 30 §1.3.4): Xatu
        // opens the deposit boxes an expedition carried home, so he belongs
        // where the expedition ends, not on a district nobody walks back
        // through.
        //
        // `stairs` (doc 87 §3) is the Lampkeepers' Guild's way down into its
        // hall, which has no keeper; `swapshop` is the newest (doc 88 §5):
        // Croagunk's Swap Shop.
        expect(SQUARE_STATIONS.map(station => station.key).sort()).toEqual(
            [
                'appraisal', 'bank', 'board', 'gate', 'guild', 'party',
                'plot', 'shop', 'stairs', 'storage', 'swapshop', 'team', 'tmshop',
            ].sort(),
        );
        expect(SQUARE_STATIONS).toHaveLength(14 - 1); // the visitor is the 14th
        expect(ALL_STATIONS).toHaveLength(14);
    });

    it("stands the guild's stairs 64px or more from Ampharos's desk, and lands coming up them on ground a step away (doc 87 §3.2)", () => {
        const at = (key: string) => SQUARE_STATIONS.find(station => station.key === key)!;
        const stairs = at('stairs');
        const desk = at('guild');
        expect(Math.hypot(stairs.x - desk.x, stairs.y - desk.y)).toBeGreaterThanOrEqual(64);
        const arrival = HUB_DESCRIPTOR.spawnFallbacks![Scenes.GuildHall]!;
        expect(arrival).toEqual(SQUARE_GUILD_STAIRS_ARRIVAL);
        expect(REACH.standable(arrival)).toBe(true);
        // Inside the stairs' own prompt, so the way back down is right there.
        expect(Math.hypot(arrival.x - stairs.x, arrival.y - stairs.y)).toBeLessThan(STATION_RADIUS);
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
        // SIX counters are the declared exception, and it is the same one the
        // Guild Grounds' stall gets: a keeper the painting puts behind a
        // counter is served across it and not from behind. W1 re-cut the
        // obstacle layer from the painting itself, and that is what grew this
        // set from three to five — the Kangaskhan storage and Chansey's
        // register have always been drawn standing inside a building and
        // behind a desk respectively, and until the hitboxes said so a player
        // could walk through both. Xatu made six (owner 2026-09-23): he stood
        // out on the sand in front of his counter, with the counter between
        // him and the carpet the painting drew for him, and now stands behind
        // it on that carpet like the rest — reached from the street in
        // front of the counter (south-west round to east), not from behind.
        // What the rule still forbids is a counter nobody can reach at all,
        // which is the bug it was written for.
        //
        // Sudowoodo was the seventh, in the hedge row south of the east road
        // (owner 2026-10-13), until his stall moved to the player's base on
        // 2026-11-21 (`wares-stall-reach.spec.ts` holds it there).
        //
        // The bulletin board is the eighth (owner 2026-10-21): it left the
        // crossroads for the grass in front of the tree between Chansey's
        // register and the gate, with its back to the trunk, so it is read
        // from the east road and the grass beside it, not from behind.
        //
        // The guild is the ninth (owner 2026-11-22): Ampharos left the
        // crossroads for the south-east house v5 draws as his guild. Here,
        // on the fallback painting, that house stands in a fenced yard, so
        // he is on its doorstep and served across the fence from the sand
        // to the south-west.
        //
        // The guild's stairs are the tenth (doc 87 §3.5.6): this painting has
        // forest where v5 has the grass east of the house, so the stairs
        // stand on the trees' edge and are reached from the gate road north
        // of them, never from the trees' side.
        const acrossACounter = new Set([
            'shop', 'tmshop', 'bank', 'team', 'storage', 'appraisal', 'board', 'guild', 'stairs',
        ]);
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

    it('offers every station somewhere a player can stand', () => {
        // Reachable is not offered: the prompt names the NEAREST target in
        // reach (`nearestWithin`), so a station nearer to a neighbour than to
        // itself from every spot in its radius is never named. This asks the
        // scene's own rule at every cell the spawn reaches — the two Kecleon
        // brothers 20–24px apart included, which is the case it bites on.
        const targets: PromptTarget[] = ALL_STATIONS.map(({ key, x, y }) => ({ key, x, y }));
        for (const target of targets) {
            expect(
                REACH.promptSpot(target.key, targets),
                `nowhere reachable does the prompt name '${target.key}'`,
            ).not.toBeNull();
        }
    });

    it('walks from the spawn to the north road and up into it', () => {
        // The first leg of `guild-grounds-round-trip.spec.ts`, which now takes
        // the road with `openRoad` (the Landing's road is still walked by
        // `landing-round-trip`). East to the road's lane first, then up — the
        // e2e's two legs, held the obvious way. The mouth pinches between the
        // fence posts (sprite x 488–518 on 2026-09-22's fixture), and x 504
        // is the column the e2e walked up.
        const north = SQUARE_ROADS.find(road => road.name === 'north')!;
        const lane = REACH.walk(HUB_DESCRIPTOR.spawnDefault, {
            x: 504,
            y: HUB_DESCRIPTOR.spawnDefault.y,
        });
        expect(lane.arrived, `stopped at (${lane.end.x},${lane.end.y})`).toBe(true);
        const out = REACH.walkInto(lane.end, north.exit.rect, INTENT_FACING[north.exit.intent]);
        expect(out.arrived, `stopped at (${out.end.x},${out.end.y})`).toBe(true);
    });

    it('walks from the spawn down the south road and into it', () => {
        // The walk `landing-round-trip.spec.ts` took to the Landing until
        // 2026-10-18, when its first trip down became `openRoad('south')`.
        // East to the road's lane first (x 524 runs clear from the crossroads
        // to the bottom edge, between the rails), then down to its mouth —
        // as one diagonal leg the walk wedges in the hedge row at y 545.
        const south = SQUARE_ROADS.find(road => road.name === 'south')!;
        const lane = REACH.walk(HUB_DESCRIPTOR.spawnDefault, { x: 524, y: HUB_DESCRIPTOR.spawnDefault.y });
        expect(lane.arrived, `stopped at (${lane.end.x},${lane.end.y})`).toBe(true);
        const mouth = REACH.walk(lane.end, { x: 524, y: 620 });
        expect(mouth.arrived, `stopped at (${mouth.end.x},${mouth.end.y})`).toBe(true);
        const out = REACH.walkInto(mouth.end, south.exit.rect, INTENT_FACING[south.exit.intent]);
        expect(out.arrived, `stopped at (${out.end.x},${out.end.y})`).toBe(true);
    });

    it('walks back into the south road from where coming up it lands', () => {
        // The road leg `landing-round-trip.spec.ts` walks now: up from the
        // Landing to `spawn-south`, then ArrowDown held into the rect.
        const south = SQUARE_ROADS.find(road => road.name === 'south')!;
        const out = REACH.walkInto(south.returnSpawn, south.exit.rect, INTENT_FACING[south.exit.intent]);
        expect(out.arrived, `stopped at (${out.end.x},${out.end.y})`).toBe(true);
    });

    describe("walks the Team Register's e2e route (kecleon-brothers.spec.ts)", () => {
        // `e2e/tests/kecleon-brothers.spec.ts` walks to Chansey from the spawn:
        // east along the south road (y 300) to x 740, then to (773,300) within
        // 16px, then it leans north until the counter stops it and reads the
        // prompt. Its numbers are copied here because the e2e is the only place
        // that route was held, and a browser run is the first place a station
        // move or a re-cut collider used to show up.
        //
        // The CI runs that went red on 2026-10-14 ran the route before
        // 3c9a46730 (the superproject's pointer only took it on 2026-10-15,
        // 02:50 UTC). That route walked a diagonal from the leg's western corner to
        // (773,288), which met the west side of the counter before it reached
        // the frontage. Sudowoodo (`wareshop`, 2026-10-13) was the newest
        // station near this route until his stall moved to the base (2026-11-21).
        const ROAD_Y = 300;
        const REGISTER_ROAD = { x: 773, y: ROAD_Y };
        /** The last leg's arrival band in the e2e (`tolerance: 16`). */
        const ARRIVAL = 16;
        /** The counter Chansey stands behind: world x 744–800, bottom edge y 288. */
        const COUNTER = { left: 744, right: 800, bottom: 288 };
        const team = ALL_STATIONS.find(station => station.key === 'team')!;
        const targets: PromptTarget[] = ALL_STATIONS.map(({ key, x, y }) => ({ key, x, y }));

        it('reaches every leg from the spawn along the road', () => {
            let at = HUB_DESCRIPTOR.spawnDefault;
            for (const point of [
                { x: 300, y: ROAD_Y },
                { x: 520, y: ROAD_Y },
                { x: 740, y: ROAD_Y },
                REGISTER_ROAD,
            ]) {
                const leg = REACH.walk(at, point);
                expect(leg.arrived, `to (${point.x},${point.y}): stopped at (${leg.end.x},${leg.end.y})`).toBe(true);
                at = leg.end;
            }
            // The e2e asserts the start is a real distance away and not
            // already offered the register.
            const spawn = HUB_DESCRIPTOR.spawnDefault;
            expect(Math.hypot(spawn.x - team.x, spawn.y - team.y)).toBeGreaterThan(400);
            expect(REACH.promptAt(spawn, targets)).not.toBe('team');
        });

        it('keeps the road clear from the crossroads to the counter', () => {
            // A key press lands within ~32px of where it is aimed
            // (`INPUT_STEP_PX`), so every pixel of the road the legs cover is
            // ground, not just the waypoints.
            for (let x = 300; x <= REGISTER_ROAD.x + ARRIVAL; x++) {
                expect(REACH.standable({ x, y: ROAD_Y }), `(${x},${ROAD_Y})`).toBe(true);
            }
        });

        it('stops a north lean on the counter edge, inside the register prompt', () => {
            // Every point the last leg can end on is inside its 16px arrival
            // disc round (773,300), so every column of it (x 757…789) is open
            // from where the leg can stop up to y 288 and no further: the lean
            // ends there, x strictly inside the e2e's frontage band, and the
            // prompt there is Chansey's — not the gate's.
            for (let x = REGISTER_ROAD.x - ARRIVAL; x <= REGISTER_ROAD.x + ARRIVAL; x++) {
                expect(x, 'inside the frontage').toBeGreaterThan(COUNTER.left + 8);
                expect(x, 'inside the frontage').toBeLessThan(COUNTER.right - 8);
                const below = Math.floor(Math.sqrt(ARRIVAL ** 2 - (x - REGISTER_ROAD.x) ** 2));
                for (let y = COUNTER.bottom; y <= ROAD_Y + below; y++) {
                    expect(REACH.standable({ x, y }), `(${x},${y})`).toBe(true);
                }
                expect(REACH.standable({ x, y: COUNTER.bottom - 1 }), `(${x},287)`).toBe(false);
                const front = { x, y: COUNTER.bottom };
                expect(Math.hypot(front.x - team.x, front.y - team.y)).toBeLessThan(STATION_RADIUS);
                expect(REACH.promptAt(front, targets), `prompt at (${x},288)`).toBe('team');
            }
        });
    });

    it('keeps the remaining stations from stacking their prompts', () => {
        // Doc 32 §3's closing line: "none closer than 64px". At the 56px
        // walk-up radius that is what stops two prompts fighting — which is
        // the bug §1 measured (four Kecleon radii 17px apart).
        //
        // TWO declared exceptions, and the tests below are what earn them:
        // the two Kecleon brothers are served across the same painted stall,
        // so the rule they are held to is not distance but that the alcove in
        // front of the counter splits cleanly between them; and the bulletin
        // board stands where the owner put it (2026-10-21), on the grass
        // "a bit more to the left of the dungeon gate", 40px from the gate's
        // point, where the road splits between the two.
        for (let i = 0; i < ALL_STATIONS.length; i++) {
            for (let j = i + 1; j < ALL_STATIONS.length; j++) {
                const a = ALL_STATIONS[i];
                const b = ALL_STATIONS[j];
                if (BROTHERS.has(a.key) && BROTHERS.has(b.key)) continue;
                if (BOARD_AND_GATE.has(a.key) && BOARD_AND_GATE.has(b.key)) continue;
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                expect(
                    distance,
                    `${a.key} and ${b.key} are ${Math.round(distance)}px apart`,
                ).toBeGreaterThanOrEqual(64);
            }
        }
    });

    describe('the bulletin board stands beside the gate (owner 2026-10-21)', () => {
        // "move the bulletin board somewhere else in the plaza. not in the
        // middle area, but closer to the dungeon gate on the right … to the
        // right of blissey … not in the way of the path. More on the grass in
        // front of the tree is fine."
        const board = ALL_STATIONS.find(station => station.key === 'board')!;
        const gate = ALL_STATIONS.find(station => station.key === 'gate')!;
        const team = ALL_STATIONS.find(station => station.key === 'team')!;
        const targets: PromptTarget[] = ALL_STATIONS.map(({ key, x, y }) => ({ key, x, y }));

        it('stands between the register and the gate, off the crossroads', () => {
            expect(board.x).toBeGreaterThan(team.x);
            expect(board.x).toBeLessThan(gate.x);
            // North of the east road, on the tree's grass rather than the road.
            expect(board.y).toBeLessThan(gate.y);
            expect(REACH.standable(board), 'the board is a collider, not a spot on the road').toBe(false);
        });

        it('leaves the road past it open', () => {
            // The east road at the board's own x, from its north verge to its
            // south one: the walker can still pass in front of the board.
            for (let y = 300; y <= 316; y += 2) {
                expect(REACH.standable({ x: board.x, y }), `(${board.x},${y})`).toBe(true);
            }
        });

        it('splits the road with the gate: the board in front of it, the gate on its updraft', () => {
            expect(REACH.promptAt({ x: board.x, y: 304 }, targets)).toBe('board');
            expect(REACH.promptAt(gate, targets)).toBe('gate');
            expect(REACH.promptAt({ x: gate.x + 24, y: gate.y }, targets)).toBe('gate');
        });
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

        it('names each brother distinctly in the walk-up prompt', () => {
            expect(shop.labelKey).not.toBe(tms.labelKey);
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
    });

    describe('trading places with a keeper (owner 2026-09-20)', () => {
        // "You should be able to switch spots with a kecleon shopkeeper (they
        // are blocking paths and can't get past them normally)."
        //
        // The measurement that shaped the fix is the first test below: NO
        // keeper in the square blocks anything, because no keeper has a body
        // — and the two Kecleon brothers could not be swapped with even if
        // one did, because the spot they stand on is not a spot. What a
        // player actually runs into at that stall is the stall.
        //
        // So `swappable` is declared per station and checked BOTH ways here,
        // against the shipped collider layer: a keeper on walkable ground is
        // one the player was silently walking through, and a keeper behind a
        // counter is one a swap would teleport the player into a wall.
        const keepers = SQUARE_STATIONS.filter(station => station.npcId);

        it('stands the counter keepers inside the obstacle layer, not on it', () => {
            // The `acrossACounter` keepers above, from the other side: the
            // painting puts each of them BEHIND their counter (Ampharos:
            // inside his fenced yard), so their standing point is not ground
            // at all. This
            // is why no swap can reach them, and the assertion that will fail
            // if one is ever moved out onto the street without the flag being
            // reconsidered.
            for (const key of ['shop', 'tmshop', 'storage', 'bank', 'team', 'appraisal', 'guild']) {
                const station = SQUARE_STATIONS.find(s => s.key === key)!;
                expect(REACH.standable(station), `${key} stands behind a counter`).toBe(false);
                expect(station.swappable ?? false, `${key} cannot be swapped with`).toBe(false);
            }
        });

        it('declares every keeper standing on walkable ground swappable', () => {
            for (const station of keepers) {
                expect(
                    station.swappable ?? false,
                    `keeper '${station.key}' at (${station.x},${station.y}) stands on ` +
                        `${REACH.standable(station) ? 'walkable ground' : 'a collider'} — ` +
                        `swappable must say so`,
                ).toBe(REACH.standable(station));
            }
            // …and the runtime-added visitor, who is declared in the scene.
            expect(REACH.standable(VISITOR_POINT), 'the visitor stands on the medallion')
                .toBe(true);
        });

        it('sends the walker somewhere they could have walked to anyway', () => {
            // The swap's only load-bearing promise: it puts the walker on the
            // keeper's post. A post that is standable-but-unreachable would
            // strand them in a sealed pocket, which is the Whiscash Pond bug
            // with an extra step, so `standable` (flooded from the spawn) is
            // the right question rather than "is it free of colliders".
            for (const station of keepers.filter(s => s.swappable)) {
                expect(REACH.standable(station), `swap target '${station.key}'`).toBe(true);
            }
        });

        it('leaves the party post the one pocket a keeper stands in', () => {
            // Munchlax is the reason this is not just cosmetic. The alcove in
            // front of the party counter is 16px of standable centres — one
            // walker body — so he is not somebody you walk around, he is
            // somebody you walk THROUGH. Measured rather than asserted as a
            // coordinate: if the map is re-cut and the pocket widens, this
            // says so instead of going quietly stale.
            const party = SQUARE_STATIONS.find(station => station.key === 'party')!;
            const clearance = (step: number): number => {
                let span = 0;
                while (REACH.standable({ x: party.x + span + step, y: party.y })) span += step;
                return Math.abs(span);
            };
            const corridor = clearance(2) + clearance(-2) + 2;
            expect(corridor, 'the party alcove is one body wide').toBeLessThanOrEqual(24);
            // Everybody else on walkable ground has room to be walked around.
            for (const station of keepers.filter(s => s.swappable && s.key !== 'party')) {
                let west = 0;
                let east = 0;
                while (REACH.standable({ x: station.x - west - 2, y: station.y })) west += 2;
                while (REACH.standable({ x: station.x + east + 2, y: station.y })) east += 2;
                expect(west + east + 2, `${station.key} stands in the open`).toBeGreaterThan(24);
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

    it('measures the bug a frame-blind body was (Articuno vs Kecleon)', () => {
        // The shipped body said `setOffset(8,16)` whatever the frame. Arcade
        // reads that in texture space, so on Articuno's 88×88 Walk frame it
        // put the 16×16 box at
        //     body.x = sprite.x - 44 + 8  → centre 28px LEFT of the sprite
        //     body.y = sprite.y - 44 + 16 → centre 20px ABOVE it (want +8)
        // and the walk-up prompt measures from the SPRITE. The two disagreed
        // by most of a tile, which is the whole ticket: the player stood in
        // front of the stall and no prompt appeared.
        const legacy = { dx: 8 - 44 + 8, dy: 16 - 44 + 8, halfWidth: 8, halfHeight: 8 };
        expect([legacy.dx, legacy.dy]).toEqual([-28, -20]);
        // How far off that is, on the square's own geometry: the walker's
        // collider does not merely miss the counter, it starts the session
        // inside the scenery north-west of the spawn medallion — which is
        // also where "invisible hitboxes" came from, the box catching walls
        // the sprite was nowhere near.
        expect(() => mapReach(FIXTURE, HUB_DESCRIPTOR.spawnDefault, legacy)).toThrow(
            /inside a collider/,
        );
        // Derived from the frame, the same 88×88 walker spawns on the
        // medallion and reaches Kecleon like everybody else.
        const articuno = mapReach(FIXTURE, HUB_DESCRIPTOR.spawnDefault, walkerBodyBox(88, 88));
        const shop = SQUARE_STATIONS.find(station => station.key === 'shop')!;
        expect(articuno.approach(shop).closest).toBeLessThan(STATION_RADIUS);
    });

    describe.each(rosterBodies(FRAMES as SpriteFrameSizes).map(body => [body.label, body] as const))(
        'a walker on the %s',
        (_label, body) => {
            // The Articuno bug, asked of the square: a large Pokémon could not
            // reach Kecleon because the walker's collider was pinned to a
            // 32×32 frame, so where it could STAND and where the prompt
            // measured from were a body-width apart. The box is derived from
            // the frame now (`walker-body.ts`), and these runs are what keeps
            // it frame-independent — a body that goes back to scaling with the
            // frame moves the flood and the brothers' alcove with it.
            const reach = mapReach(FIXTURE, HUB_DESCRIPTOR.spawnDefault, body.box);

            it.each(ALL_STATIONS.map(station => [station.key, station] as const))(
                'can walk up to %s',
                (_key, station) => {
                    const { octants, closest } = reach.approach(station);
                    expect(
                        closest,
                        `station '${station.key}' at (${station.x},${station.y}) is ` +
                            `${closest.toFixed(0)}px away for ${body.id} ` +
                            `(${body.frame[0]}×${body.frame[1]}px frame), and the walk-up ` +
                            `prompt needs ${STATION_RADIUS}px`,
                    ).toBeLessThan(STATION_RADIUS);
                    expect(octants.length, station.key).toBeGreaterThan(0);
                },
            );

            it('splits the Kecleon alcove exactly where the 32px walker does', () => {
                // The stall the ticket is about. Same two walls as the run
                // above, because the feet box is the same box — and if it ever
                // is not, the shop a large Pokémon can reach is not the shop a
                // small one can, which is the bug in its purest form.
                const y = 267;
                expect(reach.standable({ x: 280, y }), 'west wall').toBe(true);
                expect(reach.standable({ x: 279, y }), 'west of the west wall').toBe(false);
                expect(reach.standable({ x: 303, y }), 'east wall').toBe(true);
                expect(reach.standable({ x: 304, y }), 'east of the east wall').toBe(false);
            });

            it('takes every road out', () => {
                for (const road of SQUARE_ROADS) {
                    expect(() => mapReach(FIXTURE, road.returnSpawn, body.box), road.name)
                        .not.toThrow();
                }
            });
        },
    );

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
