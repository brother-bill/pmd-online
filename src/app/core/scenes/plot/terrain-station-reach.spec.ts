import SAFARI from '../../../../testing/fixtures/zone-safari-obstacles.json';
import BEAU_PLAINS from '../../../../testing/fixtures/zone-beau-plains-obstacles.json';
import DARKNESS_RIDGE from '../../../../testing/fixtures/zone-darkness-ridge-obstacles.json';
import DRAGON_CAVE from '../../../../testing/fixtures/zone-dragon-cave-obstacles.json';
import ENERGETIC_FOREST from '../../../../testing/fixtures/zone-energetic-forest-obstacles.json';
import MT_CLEFT from '../../../../testing/fixtures/zone-mt-cleft-obstacles.json';
import MT_DEEPGREEN from '../../../../testing/fixtures/zone-mt-deepgreen-obstacles.json';
import MT_DISCIPLINE from '../../../../testing/fixtures/zone-mt-discipline-obstacles.json';
import OVERGROWN_FOREST from '../../../../testing/fixtures/zone-overgrown-forest-obstacles.json';
import PEANUT_SWAMP from '../../../../testing/fixtures/zone-peanut-swamp-obstacles.json';
import RUB_A_DUB_RIVER from '../../../../testing/fixtures/zone-rub-a-dub-river-obstacles.json';
import SCORCHED_PLAINS from '../../../../testing/fixtures/zone-scorched-plains-obstacles.json';
import TRANSFORM_FOREST from '../../../../testing/fixtures/zone-transform-forest-obstacles.json';
import TURTLESHELL_POND from '../../../../testing/fixtures/zone-turtleshell-pond-obstacles.json';
import FRIGID_CAVERN from '../../../../testing/fixtures/zone-frigid-cavern-obstacles.json';
import POISON_SWAMP from '../../../../testing/fixtures/zone-poison-swamp-obstacles.json';
import FLYAWAY_FOREST from '../../../../testing/fixtures/zone-flyaway-forest-obstacles.json';
import SKY_BLUE_PLAINS from '../../../../testing/fixtures/zone-sky-blue-plains-obstacles.json';
import BOULDER_CAVE from '../../../../testing/fixtures/zone-boulder-cave-obstacles.json';
import MAGNETIC_QUARRY from '../../../../testing/fixtures/zone-magnetic-quarry-obstacles.json';
import { describe, expect, it } from 'vitest';
import CANYON from '../../../../testing/fixtures/canyon-obstacles.json';
import CAVESTOP from '../../../../testing/fixtures/cavestop-obstacles.json';
import CLIFF from '../../../../testing/fixtures/cliff-obstacles.json';
import FOREST from '../../../../testing/fixtures/forest-obstacles.json';
import GARDEN from '../../../../testing/fixtures/garden-obstacles.json';
import SNOW from '../../../../testing/fixtures/snow-obstacles.json';
import SPRING from '../../../../testing/fixtures/spring-obstacles.json';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { INTENT_FACING, STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { getHouse } from '../../../shared/config/house-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { exteriorSize } from '../../../shared/lib/home/placement';
import { blockedYardCells, yardOrigin } from './base-ground';

/**
 * Can you walk to your own front door? (design doc 33 §3, W5a.)
 *
 * The same question `district-station-reach.spec.ts` asks of the Guild
 * Grounds and the Landing, asked of all seven camps a base can stand on —
 * and it is the question W5a most needed asked, because the walk-up points on
 * each of those maps were authored against the shipped collision rather than
 * against a screenshot, and "authored against" has to mean something a spec
 * checks.
 *
 * The geometry is the maps' own, frozen by `pnpm run emit:map-obstacles
 * <camp>` (a spec may not read `public/` at runtime). The flood starts at the
 * camp's `spawn` point, which is where the square's west road puts the player
 * down — so every assertion below is "from where you ARRIVE", not "from
 * somewhere on this map".
 *
 * A second question rides along, and it is the one a reach harness is
 * uniquely able to answer: how much of the YARD is real ground? The yard grid
 * is derived from the tier, not from the map, so on a camp with a river
 * through it some of those cells are water. The editor refuses them one at a
 * time (`not-your-ground`), which is correct and also invisible — so the
 * floor asserted here is that a tier-1 yard has somewhere to put the four
 * pieces tier 1 grants.
 */

const FIXTURES: Record<TerrainId, ObstacleFixture> = {
    safari: SAFARI as ObstacleFixture,
    'beau-plains': BEAU_PLAINS as ObstacleFixture,
    'darkness-ridge': DARKNESS_RIDGE as ObstacleFixture,
    'dragon-cave': DRAGON_CAVE as ObstacleFixture,
    'energetic-forest': ENERGETIC_FOREST as ObstacleFixture,
    'mt-cleft': MT_CLEFT as ObstacleFixture,
    'mt-deepgreen': MT_DEEPGREEN as ObstacleFixture,
    'mt-discipline': MT_DISCIPLINE as ObstacleFixture,
    'overgrown-forest': OVERGROWN_FOREST as ObstacleFixture,
    'peanut-swamp': PEANUT_SWAMP as ObstacleFixture,
    'rub-a-dub-river': RUB_A_DUB_RIVER as ObstacleFixture,
    'scorched-plains': SCORCHED_PLAINS as ObstacleFixture,
    'transform-forest': TRANSFORM_FOREST as ObstacleFixture,
    'turtleshell-pond': TURTLESHELL_POND as ObstacleFixture,
    'frigid-cavern': FRIGID_CAVERN as ObstacleFixture,
    'poison-swamp': POISON_SWAMP as ObstacleFixture,
    'flyaway-forest': FLYAWAY_FOREST as ObstacleFixture,
    'sky-blue-plains': SKY_BLUE_PLAINS as ObstacleFixture,
    'boulder-cave': BOULDER_CAVE as ObstacleFixture,
    'magnetic-quarry': MAGNETIC_QUARRY as ObstacleFixture,
    forest: FOREST as ObstacleFixture,
    canyon: CANYON as ObstacleFixture,
    cliff: CLIFF as ObstacleFixture,
    snow: SNOW as ObstacleFixture,
    garden: GARDEN as ObstacleFixture,
    spring: SPRING as ObstacleFixture,
    cavestop: CAVESTOP as ObstacleFixture,
};

/** A point off a camp's fixture, by name — never typed, so re-picking follows. */
function marker(id: TerrainId, name: string): { x: number; y: number } {
    const point = FIXTURES[id].stations?.find(station => station.name === name);
    if (!point) throw new Error(`${id}.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

/**
 * What the plot scene hands its walk-up prompt (`PlotScene.promptTargets`):
 * the camp's own points, `house` renamed `door`, and `pond` only on a camp
 * the registry says has water (`onMapRead`).
 */
function promptTargets(id: TerrainId, water: boolean): PromptTarget[] {
    return [
        { key: 'door', ...marker(id, 'house') },
        { key: 'sign', ...marker(id, 'sign') },
        ...(water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
    ];
}

describe('every camp can be lived on (doc 33 §3, W5a)', () => {
    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: the house and the sign are both walk-up-able from the spawn',
        (id, terrain) => {
            const reach = mapReach(FIXTURES[id], marker(id, 'spawn'));
            const points = ['house', 'sign', ...(terrain.water ? ['pond'] : [])];
            for (const name of points) {
                const point = marker(id, name);
                const { octants, closest } = reach.approach(point);
                expect(
                    octants.length,
                    `'${name}' at (${point.x},${point.y}) on ${id} is walled off from the ` +
                        `arrival spawn — the nearest the player can stand is ` +
                        `${closest.toFixed(0)}px, and the walk-up prompt needs ${STATION_RADIUS}px`,
                ).toBeGreaterThan(0);
            }
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: the door is approached from the FRONT, the way a door is',
        id => {
            // The structure is drawn feet-anchored on this point with its art
            // above it, so the cell you press E on is the doorway and the
            // ground you press it from is below. A door only reachable from
            // the north is a door behind a house.
            const reach = mapReach(FIXTURES[id], marker(id, 'spawn'));
            const { octants } = reach.approach(marker(id, 'house'));
            expect(octants, `${id} door approach`).toContain('S');
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: arrival can walk west into camp and east into the road home',
        id => {
            const spawn = marker(id, 'spawn');
            const reach = mapReach(FIXTURES[id], spawn);
            const exit = FIXTURES[id].exits?.find(rect => rect.name === 'hub');
            expect(exit, `${id}.json 'hub' exit`).toBeDefined();
            // A 16px body must actually OVERLAP the exit, not just get close
            // enough to show a station prompt. Its centre is (x, y + 8).
            expect(spawn.x + 8).toBeLessThan(exit!.x);
            expect(spawn.y + 16).toBeGreaterThan(exit!.y);
            expect(spawn.y).toBeLessThan(exit!.y + exit!.h);
            expect(reach.standable({ x: spawn.x - 16, y: spawn.y })).toBe(true);
            for (let x = spawn.x; x < exit!.x; x += 2) {
                expect(reach.standable({ x, y: spawn.y }), `${id} road at x=${x}`).toBe(true);
            }
            // The trigger sits at the eastern walkable boundary, before the
            // solid scenery/world bound, so holding right can leave the map.
            expect(reach.standable({ x: exit!.x + exit!.w, y: spawn.y })).toBe(false);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: every walk-up point is OFFERED somewhere the player can stand',
        (id, terrain) => {
            // Reachable is not the same as offered. The prompt names the
            // NEAREST target in reach, so a sign whose whole radius is nearer
            // the tent than the sign is a sign the player walks up to and is
            // offered the tent.
            const reach = mapReach(FIXTURES[id], marker(id, 'spawn'));
            const targets = promptTargets(id, terrain.water);
            for (const target of targets) {
                expect(
                    reach.promptSpot(target.key, targets),
                    `${id}: nowhere reachable does the prompt name '${target.key}'`,
                ).not.toBeNull();
            }
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: holding the road-home key from the arrival crosses into the hub rect',
        (id, terrain) => {
            // `plot-round-trip.spec.ts`'s last leg: arrive, hold the exit's
            // own intent key, and the body overlaps the trigger — which is
            // what `maybeDepart` fires on. The spec still holds the key in the
            // browser (the handoff is its subject); this is what says the
            // key it holds leads there on every camp, not just the one a
            // fresh save stands on.
            const spawn = marker(id, 'spawn');
            const exit = FIXTURES[id].exits?.find(rect => rect.name === 'hub');
            const intent = terrain.descriptor.exits['hub']?.intent;
            expect(exit, `${id}.json 'hub' exit`).toBeDefined();
            expect(intent, `${id} road home intent`).toBeDefined();
            const walked = mapReach(FIXTURES[id], spawn).walkInto(
                spawn,
                exit!,
                INTENT_FACING[intent!],
            );
            expect(
                walked.arrived,
                `${id}: holding ${intent} from the spawn stopped at ` +
                    `(${walked.end.x},${walked.end.y}) short of the road home`,
            ).toBe(true);
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: a tier-1 yard has room for everything tier 1 grants',
        id => {
            // The grid is the tier's, the ground is the camp's. A yard whose
            // free cells are fewer than the slots the tier hands out is a
            // yard the player cannot finish filling — which is a balance
            // statement made by collision geometry, and therefore one nothing
            // else in the codebase would ever notice.
            const door = marker(id, 'house');
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1);
            const blocked = blockedYardCells({
                size,
                origin,
                door,
                house: getHouse('house')!,
                colliders: FIXTURES[id].colliders,
                mapWidthPx: FIXTURES[id].mapWidth,
                mapHeightPx: FIXTURES[id].mapHeight,
            });
            const free = size.w * size.h - blocked.size;
            expect(
                free,
                `${id}'s tier-1 yard has ${free} usable cells of ${size.w * size.h} — ` +
                    `tier 1 grants ${BALANCE.homeExteriorSlotsByTier[1]} pieces`,
            ).toBeGreaterThanOrEqual(BALANCE.homeExteriorSlotsByTier[1]);
        },
    );

    describe.each(
        rosterBodies(FRAMES as SpriteFrameSizes).map(body => [body.label, body] as const),
    )('a walker on the %s', (_label, body) => {
        // Seven camps, re-flooded with the roster's real frame extremes. A
        // camp is the tightest map in the game — the house and the sign sit
        // in a clearing cut out of PMDO scenery — so this is where a
        // collider that drifted with the sprite's frame would show first.
        // See `walker-body.ts` for the bug it is guarding.
        it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
            '%s: the house and the sign are still walk-up-able',
            (id, terrain) => {
                const reach = mapReach(FIXTURES[id], marker(id, 'spawn'), body.box);
                for (const name of ['house', 'sign', ...(terrain.water ? ['pond'] : [])]) {
                    const point = marker(id, name);
                    const { octants, closest } = reach.approach(point);
                    expect(
                        closest,
                        `'${name}' at (${point.x},${point.y}) on ${id} is ${closest.toFixed(0)}px ` +
                            `from the nearest ground a ${body.id} (${body.frame[0]}×` +
                            `${body.frame[1]}px frame) can stand on, and the prompt needs ` +
                            `${STATION_RADIUS}px`,
                    ).toBeLessThan(STATION_RADIUS);
                    expect(octants.length, `${id} '${name}'`).toBeGreaterThan(0);
                }
                // …and the road home is still a road: the arrival spawn is
                // ground, and the walk east to the exit trigger is clear.
                expect(reach.standable(marker(id, 'spawn')), `${id} spawn`).toBe(true);
            },
        );
    });

    it('puts the house in the middle of its own yard, on every camp', () => {
        // The door cell IS the centre of the grid (that is what a radius
        // means), so the yard's origin has to land half a cell short of
        // `radius` whole cells from the door — off by one and every yard on
        // every camp is drawn a cell up and to the left of the house.
        for (const terrain of TERRAINS) {
            const door = marker(terrain.id, 'house');
            for (const tier of [1, 2, 3, 4]) {
                const size = exteriorSize(tier);
                const origin = yardOrigin(door, tier);
                const centre = {
                    x: origin.x + Math.floor(size.w / 2) * CELL_PX + CELL_PX / 2,
                    y: origin.y + Math.floor(size.h / 2) * CELL_PX + CELL_PX / 2,
                };
                expect(centre, `${terrain.id} tier ${tier}`).toEqual(door);
            }
        }
    });

    it('keeps the walk-up points far enough apart to be told apart', () => {
        // The walk-up prompt offers the NEAREST target within the radius, so
        // two points closer together than the radius are two stations the
        // player cannot reliably choose between — the square's four-Kecleon
        // knot, which doc 32 §1 filed and H4 untangled.
        for (const terrain of TERRAINS) {
            const names = ['house', 'sign', ...(terrain.water ? ['pond'] : [])];
            const points = names.map(name => ({ name, ...marker(terrain.id, name) }));
            for (let i = 0; i < points.length; i++) {
                for (let j = i + 1; j < points.length; j++) {
                    const distance = Math.hypot(
                        points[i].x - points[j].x,
                        points[i].y - points[j].y,
                    );
                    expect(
                        distance,
                        `${terrain.id}: '${points[i].name}' and '${points[j].name}' are ` +
                            `${distance.toFixed(0)}px apart, inside the ${STATION_RADIUS}px ` +
                            `walk-up radius`,
                    ).toBeGreaterThanOrEqual(BALANCE.walkUpPromptRadiusPx);
                }
            }
        }
    });
});
