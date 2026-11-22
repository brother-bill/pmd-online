import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { STATION_RADIUS, campSolidBoxes, mapReach } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { campYardSquare } from '../../../features/home/view-3d/camp/camp-heightfield';
import { BALANCE } from '../balance.config';
import { YARD_PLOTS } from '../home/yard-plots.config';
import { CAMP_PICKUPS, CAMP_PICKUP_ITEMS, campPickup, campPickupsFor } from './camp-pickups.config';
import type { CampPickupNode } from './camp-pickups.config';
import { FRIEND_PLOT_SIGNS, friendPlotKey } from '../../../features/home/config/friend-plots';
import { getItemDef } from '../item-registry';
import { TERRAINS } from '../terrain-registry';
import type { TerrainId } from '../terrain-registry';

/**
 * The authored ground pickups (ticket #3303, step 6), held to the rules the
 * config's header lists, on each terrain's shipped collision: flooded from
 * the arrival spawn with every structure's foot box on the door
 * (`campSolidBoxes`, each at the size it stands at on that camp), for the default walker and the roster's largest and
 * smallest.
 */

function marker(id: TerrainId, name: string): { x: number; y: number } {
    const point = terrainObstacles(id).stations?.find(station => station.name === name);
    if (!point) throw new Error(`${id}.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

/** The base's own walk-up points, as `friend-plot-reach.spec.ts` lists them, plus the nodes. */
function targets(id: TerrainId, water: boolean, nodes: readonly CampPickupNode[]): PromptTarget[] {
    return [
        { key: 'door', ...marker(id, 'house') },
        { key: 'sign', ...marker(id, 'sign') },
        ...(water ? [{ key: 'pond', ...marker(id, 'pond') }] : []),
        ...FRIEND_PLOT_SIGNS[id].map((point, slot) => ({ key: friendPlotKey(slot), ...point })),
        ...nodes.map(node => ({ key: `pickup:${node.id}`, x: node.x, y: node.y })),
    ];
}

const AUTHORED = TERRAINS.filter(terrain => campPickupsFor(terrain.id).length > 0)
    .map(terrain => [terrain.id, terrain, campPickupsFor(terrain.id)] as const);

describe('CAMP_PICKUPS', () => {
    it('authors Forest, and only terrains the registry knows', () => {
        expect(campPickupsFor('forest').length).toBeGreaterThan(0);
        const known = new Set<string>(TERRAINS.map(terrain => terrain.id));
        expect(Object.keys(CAMP_PICKUPS).filter(id => !known.has(id))).toEqual([]);
        expect(campPickupsFor('sacred-field' as TerrainId)).toEqual([]);
    });

    it.each(AUTHORED)('%s: ids unique, a real material, a whole positive quantity', (id, _terrain, nodes) => {
        expect(new Set(nodes.map(node => node.id)).size, `${id} ids`).toBe(nodes.length);
        for (const node of nodes) {
            expect(node.id, `${id} id`).toMatch(/^[a-z0-9-]+$/);
            expect(CAMP_PICKUP_ITEMS, `${id}/${node.id}`).toContain(node.itemId);
            expect(getItemDef(node.itemId), `${id}/${node.id} item`).toBeDefined();
            expect(Number.isInteger(node.qty) && node.qty > 0, `${id}/${node.id} qty`).toBe(true);
            expect(campPickup(id, node.id)).toBe(node);
        }
        expect(campPickup(id, 'no-such-node')).toBeUndefined();
    });

    it.each(AUTHORED)('%s: every node stands outside the largest yard square', (id, _terrain, nodes) => {
        const square = campYardSquare(marker(id, 'house'));
        // The square is the yard-upgrade maximum (#4606), the largest
        // `YARD_PLOTS` row: no yard, bought or a tier's own, reaches further.
        const largest = YARD_PLOTS.reduce((best, plot) => (plot.w * plot.h > best.w * best.h ? plot : best));
        expect(square.w).toBe(largest.w * 16);
        expect(square.h).toBe(largest.h * 16);
        expect(largest.w).toBeGreaterThanOrEqual(2 * Math.max(...BALANCE.yardRadiusByTier) + 1);
        for (const node of nodes) {
            const inside = node.x >= square.x && node.x <= square.x + square.w &&
                node.y >= square.y && node.y <= square.y + square.h;
            expect(inside, `${id}/${node.id} at (${node.x},${node.y}) inside the yard`).toBe(false);
        }
    });

    it.each(AUTHORED)('%s: a walk-up radius from the door, the signs and each other', (id, terrain, nodes) => {
        const all = targets(id, terrain.water, nodes);
        for (const node of nodes) {
            for (const other of all) {
                if (other.key === `pickup:${node.id}`) continue;
                const distance = Math.hypot(node.x - other.x, node.y - other.y);
                expect(
                    distance,
                    `${id}: '${node.id}' and '${other.key}' are ${distance.toFixed(0)}px apart`,
                ).toBeGreaterThanOrEqual(BALANCE.walkUpPromptRadiusPx);
            }
        }
    });

    it.each(AUTHORED)('%s: every node is standable, walk-up-able and offered from the spawn, the house standing', (id, terrain, nodes) => {
        const door = marker(id, 'house');
        const all = targets(id, terrain.water, nodes);
        const bodies = [undefined, ...rosterBodies(FRAMES as SpriteFrameSizes).map(body => body.box)];
        for (const body of bodies) {
            const reach = mapReach(terrainObstacles(id), marker(id, 'spawn'), body, campSolidBoxes(id, door));
            for (const node of nodes) {
                const { octants, closest } = reach.approach(node);
                expect(
                    octants.length,
                    `${id}/${node.id}: the nearest a walker gets is ${closest.toFixed(0)}px, the prompt needs ${STATION_RADIUS}px`,
                ).toBeGreaterThan(0);
                expect(reach.promptSpot(`pickup:${node.id}`, all), `${id}/${node.id} never offered`).not.toBeNull();
            }
            // …and the base's own points are still offered with the nodes beside them.
            for (const target of all) {
                expect(reach.promptSpot(target.key, all), `${id}: '${target.key}' never offered`).not.toBeNull();
            }
        }
        // The default walker can stand ON each node, not just near it.
        const reach = mapReach(terrainObstacles(id), marker(id, 'spawn'), undefined, campSolidBoxes(id, door));
        for (const node of nodes) expect(reach.standable(node), `${id}/${node.id} standable`).toBe(true);
    });

    it('floods with the house: ground under the foot box is not standable', () => {
        // The guard the reach checks above lean on: without the foot boxes the
        // flood would call the ground under the house open.
        const door = marker('forest', 'house');
        const under = { x: door.x, y: door.y - 16 };
        expect(mapReach(terrainObstacles('forest'), marker('forest', 'spawn')).standable(under)).toBe(true);
        expect(
            mapReach(terrainObstacles('forest'), marker('forest', 'spawn'), undefined, campSolidBoxes('forest', door)).standable(under),
        ).toBe(false);
    });
});
