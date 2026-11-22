import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { STATION_RADIUS, campSolidBoxes, mapReach } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { TERRAINS } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { YARD_SWEEP, inYardRect, yardRect } from '../../../../testing/yard-sizes';
import { FRIEND_PLOT_SIGNS, FRIEND_PLOT_SLOTS, friendPlotKey } from '../config/friend-plots';

/**
 * Can you walk to a friend-plot sign? (doc 22 §6.4, ticket #2018, option A.)
 *
 * The three signs per terrain are not on the maps — `FRIEND_PLOT_SIGNS`
 * holds them — so this is the spec that says they were picked against the
 * shipped collision and still stand on it, by the rules that file's header
 * lists. The flood is `terrain-station-reach.spec.ts`'s, from the arrival
 * spawn, for the default walker and for the roster's largest and smallest,
 * with the house's foot box in on a pilot camp (`campSolidBoxes`), and
 * every sign and the spot below it are held off the yard at every size it
 * can stand at (`YARD_SWEEP`: each tier's default and every `YARD_PLOTS`
 * row, #4606).
 */

function marker(id: TerrainId, name: string): { x: number; y: number } {
    const point = terrainObstacles(id).stations?.find(station => station.name === name);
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
            const fixture = terrainObstacles(id);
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
                // With the house standing as solid on a pilot camp (#3303 step 3).
                const reach = mapReach(terrainObstacles(id), marker(id, 'spawn'), body, campSolidBoxes(id, marker(id, 'house')));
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

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s: every sign and its arrival spot stand off the yard at every size it can be',
        id => {
            // Every house tier's default and every `YARD_PLOTS` row, offered
            // or not (#4606): a yard bought up to 15×15 is still the owner's
            // ground, so a sign on it, or a deed holder arriving onto it,
            // would be standing on somebody's garden.
            const door = marker(id, 'house');
            for (const size of YARD_SWEEP) {
                const rect = yardRect(door, size);
                for (const [slot, sign] of FRIEND_PLOT_SIGNS[id].entries()) {
                    expect(inYardRect(rect, sign), `${id} slot ${slot} on the ${size.label} yard`).toBe(false);
                    expect(inYardRect(rect, { x: sign.x, y: sign.y + CELL_PX }), `${id} slot ${slot} arrival on the ${size.label} yard`)
                        .toBe(false);
                }
            }
        },
    );
});
