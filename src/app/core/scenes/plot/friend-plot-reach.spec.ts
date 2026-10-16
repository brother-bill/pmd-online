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
import { STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { exteriorSize } from '../../../shared/lib/home/placement';
import { yardOrigin } from './base-ground';
import { FRIEND_PLOT_SIGNS, FRIEND_PLOT_SLOTS, friendPlotKey } from '../../../shared/config/friend-plots';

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

/**
 * Can you walk to a friend-plot sign? (doc 22 §6.4, ticket #2018, option A.)
 *
 * The three signs per terrain are not on the maps — `FRIEND_PLOT_SIGNS`
 * holds them — so this is the spec that says they were picked against the
 * shipped collision and still stand on it, by the rules that file's header
 * lists. The flood is `terrain-station-reach.spec.ts`'s, from the arrival
 * spawn, for the default walker and for the roster's largest and smallest.
 */

function marker(id: TerrainId, name: string): { x: number; y: number } {
    const point = FIXTURES[id].stations?.find(station => station.name === name);
    if (!point) throw new Error(`${id}.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

function targets(id: TerrainId, water: boolean): PromptTarget[] {
    return [
        { key: 'door', ...marker(id, 'house') },
        { key: 'sign', ...marker(id, 'sign') },
        ...(water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
        ...FRIEND_PLOT_SIGNS[id].map((point, slot) => ({ key: friendPlotKey(slot), ...point })),
    ];
}

describe('friend-plot signs stand somewhere you can read them (doc 22 §6.4)', () => {
    it('every terrain has exactly one sign per slot', () => {
        for (const terrain of TERRAINS) {
            expect(FRIEND_PLOT_SIGNS[terrain.id], terrain.id).toHaveLength(FRIEND_PLOT_SLOTS.length);
        }
    });

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: on the map, apart from everything, and clear of the spawn and the road home',
        (id, terrain) => {
            const fixture = FIXTURES[id];
            const all = targets(id, terrain.water);
            const spawn = marker(id, 'spawn');
            const exit = fixture.exits!.find(rect => rect.name === 'hub')!;
            for (const [slot, sign] of FRIEND_PLOT_SIGNS[id].entries()) {
                // The 40px art hangs 28px above its feet: all of it on the map.
                expect(sign.x - 20, `${id} slot ${slot} left`).toBeGreaterThanOrEqual(0);
                expect(sign.x + 20, `${id} slot ${slot} right`).toBeLessThanOrEqual(fixture.mapWidth);
                expect(sign.y - 28, `${id} slot ${slot} top`).toBeGreaterThanOrEqual(0);
                expect(Math.hypot(sign.x - spawn.x, sign.y - spawn.y), `${id} slot ${slot} spawn`).toBeGreaterThanOrEqual(16);
                const inExit = sign.x > exit.x - 8 && sign.x < exit.x + exit.w + 8 &&
                    sign.y > exit.y - 8 && sign.y < exit.y + exit.h + 8;
                expect(inExit, `${id} slot ${slot} on the road home`).toBe(false);
                for (const other of all) {
                    if (other.key === friendPlotKey(slot)) continue;
                    expect(
                        Math.hypot(sign.x - other.x, sign.y - other.y),
                        `${id}: slot ${slot} and '${other.key}' inside one walk-up radius`,
                    ).toBeGreaterThanOrEqual(STATION_RADIUS);
                }
            }
        },
    );

    it.each(TERRAINS.map(terrain => [terrain.id, terrain] as const))(
        '%s: every sign is walk-up-able, offered, and has ground below it to arrive on',
        (id, terrain) => {
            const all = targets(id, terrain.water);
            const bodies = [undefined, ...rosterBodies(FRAMES as SpriteFrameSizes).map(body => body.box)];
            for (const body of bodies) {
                const reach = mapReach(FIXTURES[id], marker(id, 'spawn'), body);
                for (const [slot, sign] of FRIEND_PLOT_SIGNS[id].entries()) {
                    expect(reach.approach(sign).octants.length, `${id} slot ${slot} reach`).toBeGreaterThan(0);
                    // Friends → My deeds → Visit puts the walker one cell below.
                    expect(reach.standable({ x: sign.x, y: sign.y + CELL_PX }), `${id} slot ${slot} arrival`).toBe(true);
                }
                // Offered over the base's own points, and the base's points still offered over them.
                for (const target of all) {
                    expect(reach.promptSpot(target.key, all), `${id}: '${target.key}' never offered`).not.toBeNull();
                }
            }
        },
    );

    it('stands outside the base yard at tier 1 on every terrain', () => {
        // Bigger yards are allowed to reach a sign on the tightest maps (the
        // pieces stand on cells, the sign is scenery), but the starting yard
        // never is: a fresh base must not open with a sign on its own ground.
        for (const terrain of TERRAINS) {
            const door = marker(terrain.id, 'house');
            const size = exteriorSize(1);
            const origin = yardOrigin(door, 1);
            for (const [slot, sign] of FRIEND_PLOT_SIGNS[terrain.id].entries()) {
                const inside = sign.x >= origin.x && sign.x < origin.x + size.w * CELL_PX &&
                    sign.y >= origin.y && sign.y < origin.y + size.h * CELL_PX;
                expect(inside, `${terrain.id} slot ${slot} in the tier-1 yard`).toBe(false);
            }
        }
    });
});
