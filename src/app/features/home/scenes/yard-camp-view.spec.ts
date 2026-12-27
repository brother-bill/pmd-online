import { describe, expect, it } from 'vitest';
import { terrainMapJson } from '../../../../testing/home-zone-maps';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { DistrictMapData } from '../../../core/scenes/district-kit/district-map';
import { getHouse } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { yardOrigin } from './base-ground';
import { campPlotFacts } from './yard-camp-view';

/**
 * The camp under the owner's yard as the room scene hands it to the docked
 * editor (doc 77 §2.2, A4), read off the committed Forest map: the camp the
 * outdoor plot mounts, read without mounting it.
 */

const FOREST = terrainFor('forest');
const MAP: DistrictMapData = readDistrictMap(terrainMapJson('forest'));
const TENT: HouseDef = house('tent');

function house(id: string): HouseDef {
    const def = getHouse(id);
    if (!def) throw new Error(`no '${id}' house in the registry`);
    return def;
}

function point(name: string): { x: number; y: number } {
    const station = MAP.stations.find(entry => entry.name === name);
    if (!station) throw new Error(`forest.json no longer has a '${name}' point`);
    return { x: station.x, y: station.y };
}

describe('campPlotFacts', () => {
    it('copies every point, keeps the yard room by identity', () => {
        const ground = {
            terrainId: 'forest' as const,
            painting: { key: 'k', image: null, w: 10, h: 20 },
            door: { x: 5, y: 6 },
            sign: { x: 1, y: 2 },
            exits: [{ dir: 'right' as const, trigger: { x: 1, y: 1, w: 2, h: 2 }, path: { x: 0, y: 1, w: 1, h: 2 } }],
        };
        const room: RoomLayout = { id: 'yard', w: 3, h: 3, placed: [] };
        const origin = { x: 3, y: 4 };
        const facts = campPlotFacts(ground, { origin, size: { w: 3, h: 3 }, room, dressing: [] }, null);
        expect(facts.yard).toBe(room);
        expect(facts.yardOrigin).toEqual(origin);
        expect(facts.yardOrigin).not.toBe(origin);
        expect(facts.sign).not.toBe(ground.sign);
        expect(facts.exits?.[0].trigger).not.toBe(ground.exits[0].trigger);
        // No room and no dressing: no yard at all.
        expect(campPlotFacts(ground, { origin, size: { w: 3, h: 3 }, room: null, dressing: [] }, null).yard).toBeNull();
    });
});
