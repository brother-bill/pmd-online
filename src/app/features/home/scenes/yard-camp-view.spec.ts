import { describe, expect, it } from 'vitest';
import { houseModelSetbackWorld } from '../lib/house-model-footprint';
import { terrainMapJson } from '../../../../testing/home-zone-maps';
import { belowTextureKey, districtExitRects } from '../../../core/scenes/district-kit/district-descriptor';
import { exitSigns } from '../../../core/scenes/district-kit/district-exit-signs';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { DistrictMapData } from '../../../core/scenes/district-kit/district-map';
import { getHouse } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { exteriorSize } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { campDressingItems } from '../config/camp-dressing.config';
import { yardOrigin } from './base-ground';
import { plotPropColliders } from './plot-prop-colliders';
import { campDoor, campExitFacts, campGround, campPlotFacts, standingCampDressing, yardCampFacts } from './yard-camp-view';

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

describe('yardCampFacts', () => {
    it("is the camp's facts for the yard: painting, yard on the map's door at today's tier, house, sign and road home", () => {
        const yard: RoomLayout = { id: 'yard', ...exteriorSize(2), placed: [] };
        const facts = yardCampFacts({
            terrain: FOREST,
            map: MAP,
            tier: 2,
            yard,
            house: { def: TENT, visual: null, intended: TENT },
        });
        const door = point('house');
        expect(facts).toBeDefined();
        expect(facts?.terrainId).toBe('forest');
        expect(facts?.painting).toEqual({
            key: belowTextureKey(FOREST.descriptor),
            image: FOREST.descriptor.image ?? null,
            w: MAP.widthPx,
            h: MAP.heightPx,
        });
        expect(facts?.yardOrigin).toEqual(yardOrigin(door, 2, { w: yard.w, h: yard.h }));
        // The editor's own yard, by identity: the camp compares it that way.
        expect(facts?.yard).toBe(yard);
        // On the MAP's door, and no `intended` when the stand-in is the house itself.
        expect(facts?.house).toEqual({ structure: 'tent', sheet: TENT.sheet, w: TENT.art.w, h: TENT.art.h, door, ...(TENT.doorX !== undefined ? { doorX: TENT.doorX } : {}), modelSetbacks: { house_tent: houseModelSetbackWorld('house_tent') } });
        expect(facts?.sign).toEqual(point('sign'));
        // The ways off as the mounted map's markers draw them.
        const mounted = exitSigns(FOREST.descriptor.exits, districtExitRects(FOREST.descriptor, MAP), { width: MAP.widthPx, height: MAP.heightPx });
        expect(facts?.exits).toEqual(campExitFacts(mounted));
        expect(facts?.exits?.length).toBeGreaterThan(0);
    });

    it('carries the structure the plot stands for when the CDN draws a stand-in (intended)', () => {
        const plain = house('house');
        const hero = { ...plain, id: 'h1s10' } as HouseDef;
        const facts = yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard: null, house: { def: plain, visual: null, intended: hero } });
        expect(facts?.house).toMatchObject({ structure: 'house', intended: 'h1s10', door: point('house') });
    });

    it('stands the camp\'s campfire, on an empty yard of the tier\'s size before a first piece', () => {
        const facts = yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard: null, house: null });
        const size = exteriorSize(1);
        expect(facts?.yard).toEqual({ id: 'yard', ...size, placed: [] });
        expect(facts?.dressing).toEqual(campDressingItems('forest', size));
        expect(facts?.house).toBeNull();
    });

    it('lays a 13×9 yard on the door axis by axis, the campfire on the same ground as on the 7×7 default (#4606)', () => {
        const door = point('house');
        const strip: RoomLayout = { id: 'yard', w: 13, h: 9, placed: [] };
        const facts = yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard: strip, house: null });
        expect(facts?.yardOrigin).toEqual({ x: door.x - 6 * CELL_PX - CELL_PX / 2, y: door.y - 4 * CELL_PX - CELL_PX / 2 });
        expect(facts?.yard).toBe(strip);
        const world = (origin: { x: number; y: number }, items: readonly PlacedItem[]) =>
            items.map(item => ({ id: item.instanceId, x: origin.x + item.x * CELL_PX, y: origin.y + item.y * CELL_PX }));
        const square = yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard: null, house: null })!;
        const dressing = facts?.dressing ?? [];
        expect(dressing.length).toBeGreaterThan(0);
        expect(world(facts!.yardOrigin, dressing)).toEqual(world(square.yardOrigin, square.dressing ?? []));
    });

    it.each([17, 19])('lays a %i-a-side yard centred on the door, the editor\'s own yard, the campfire where it stands on the 7×7 (#6142)', side => {
        const door = point('house');
        const big: RoomLayout = { id: 'yard', w: side, h: side, placed: [] };
        const facts = yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard: big, house: null });
        const half = (side - 1) / 2;
        expect(facts?.yardOrigin).toEqual({ x: door.x - half * CELL_PX - CELL_PX / 2, y: door.y - half * CELL_PX - CELL_PX / 2 });
        expect(facts?.yard).toBe(big);
        const world = (origin: { x: number; y: number }, items: readonly PlacedItem[]) =>
            items.map(item => ({ id: item.instanceId, x: origin.x + item.x * CELL_PX, y: origin.y + item.y * CELL_PX }));
        const square = yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard: null, house: null })!;
        const dressing = facts?.dressing ?? [];
        expect(dressing.length).toBeGreaterThan(0);
        expect(world(facts!.yardOrigin, dressing)).toEqual(world(square.yardOrigin, square.dressing ?? []));
        // Every piece on the grid.
        for (const item of dressing) {
            expect(item.x).toBeGreaterThanOrEqual(0);
            expect(item.y).toBeGreaterThanOrEqual(0);
            expect(item.x).toBeLessThan(side);
            expect(item.y).toBeLessThan(side);
        }
    });

    it("lets the campfire yield to the owner's piece on its cells, as the outdoor plot does", () => {
        const size = exteriorSize(1);
        const [fire] = campDressingItems('forest', size);
        const bench: PlacedItem = { instanceId: 'mine', furnitureId: fire.furnitureId, x: fire.x, y: fire.y, rot: 0, layer: 'object' };
        const yard: RoomLayout = { id: 'yard', ...size, placed: [bench] };
        expect(yardCampFacts({ terrain: FOREST, map: MAP, tier: 1, yard, house: null })?.dressing).toEqual([]);
    });

    it("stands the same dressing `plotPropColliders` stands from the map's own numbers", () => {
        const door = point('house');
        const size = exteriorSize(3);
        const origin = yardOrigin(door, 3, size);
        const dressing = campDressingItems('forest', size);
        const props = plotPropColliders({
            door,
            house: TENT,
            placed: [],
            origin,
            map: { colliders: MAP.colliders, widthPx: MAP.widthPx, heightPx: MAP.heightPx },
            spawn: point('spawn'),
            // The road sign: the Forest has no pond.
            stations: [point('sign')],
            exit: MAP.exits.get('hub'),
            dressing,
        });
        const expected = dressing.filter(item => props.dressing.some(piece => piece.instanceId === item.instanceId));
        expect(standingCampDressing({ terrain: FOREST, map: MAP, door, origin, size, placed: [], house: TENT })).toEqual(expected);
    });

    it('has no camp without a door on the map', () => {
        const doorless: DistrictMapData = { ...MAP, stations: MAP.stations.filter(station => station.name !== 'house') };
        expect(campDoor(doorless)).toBeUndefined();
        expect(campGround(FOREST, doorless)).toBeUndefined();
        expect(yardCampFacts({ terrain: FOREST, map: doorless, tier: 0, yard: null, house: null })).toBeUndefined();
    });
});

describe('campPlotFacts', () => {
    it('copies every point, keeps the yard room by identity, and carries slot signs only when given', () => {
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
