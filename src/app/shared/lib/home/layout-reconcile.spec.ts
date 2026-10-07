import * as registry from '../../config/furniture-registry';
import type { FurnitureDef } from '../../config/furniture-registry';
import { ObjectFrameType } from '../../types/dungeon-object-types';
import { reconcileRooms } from './layout-reconcile';
import { EXTERIOR_ID, slotCap } from './placement';
import type { PlacedItem, RoomLayout } from './placement';

const stubId = (id: string): string => `reconcile-test-${id}`;

function definition(id: string, overrides: Partial<FurnitureDef> = {}): FurnitureDef {
    return {
        id, name: id, label: id, nameKey: `story.home.furniture.${id}`,
        frameType: ObjectFrameType.Single, baseTexture: '', itemTexture: '',
        footprint: { w: 1, h: 1 }, layer: 'object', rotations: 4,
        size: 'small', category: 'tables', source: 'wares', shopWeight: 1, tint: 0xffffff,
        outdoors: true,
        ...overrides,
    };
}

function item(instanceId: string, x = 0, y = 1, overrides: Partial<PlacedItem> = {}): PlacedItem {
    return {
        instanceId, x, y, rot: 0, layer: 'object', ...overrides,
        furnitureId: stubId(overrides.furnitureId ?? 'piece'),
    };
}

function room(placed: PlacedItem[], overrides: Partial<RoomLayout> = {}): RoomLayout {
    return { id: 'main', w: 8, h: 6, placed, ...overrides };
}

describe('reconcileRooms', () => {
    let originals: Map<string, FurnitureDef | undefined>;

    function stub(id: string, overrides: Partial<FurnitureDef> = {}): void {
        const key = stubId(id);
        if (!originals.has(key)) originals.set(key, registry.FURNITURE_REGISTRY[key]);
        registry.FURNITURE_REGISTRY[key] = definition(key, overrides);
    }

    beforeEach(() => {
        originals = new Map();
        stub('piece');
        stub('rug', { layer: 'rug', walkable: true });
        stub('wall', { layer: 'wall' });
        stub('host', { surfaceSlots: 1 });
        stub('surface', { layer: 'surface' });
    });

    afterEach(() => {
        for (const [key, original] of originals) {
            if (original) registry.FURNITURE_REGISTRY[key] = original;
            else delete registry.FURNITURE_REGISTRY[key];
        }
    });

    it('lets the earlier saved placement win when a registry footprint grows', () => {
        const earlier = item('earlier', 1, 1);
        const later = item('later', 2, 1);
        const rooms = [room([earlier, later])];
        expect(reconcileRooms(rooms, 1).rooms).toBe(rooms);

        stub('piece', { footprint: { w: 2, h: 1 } });
        const result = reconcileRooms(rooms, 1);
        expect(result.rooms[0].placed).toEqual([earlier]);
        expect(result.rooms[0].placed[0]).toBe(earlier);
        expect(result.evicted).toEqual([later]);
        expect(result.evicted[0]).toBe(later);
    });

    describe.each(['statue_guild', 'statue_dungeon', 'statue_friend'])('%s saved placements', furnitureId => {
        const statue = (instanceId: string, x: number): PlacedItem => ({
            instanceId, furnitureId, x, y: 2, rot: 0, layer: 'object',
            state: { stage: 'saved-state' },
        });

        it('fits a valid room with the actual registry definition', () => {
            expect(registry.getFurnitureDef(furnitureId)?.footprint).toEqual({ w: 2, h: 1 });
            const original = statue('valid-statue', 6);
            const rooms = [room([original])];
            const result = reconcileRooms(rooms, 1);
            expect(result.rooms).toBe(rooms);
            expect(result.rooms[0].placed[0]).toBe(original);
            expect(result.evicted).toEqual([]);
        });

        it('returns a saved right-edge placement that no longer fits', () => {
            const original = statue('edge-statue', 7);
            const result = reconcileRooms([room([original])], 1);
            expect(result.rooms[0].placed).toEqual([]);
            expect(result.evicted).toEqual([original]);
            expect(result.evicted[0]).toBe(original);
            expect(result.evicted[0].state).toBe(original.state);
            const again = reconcileRooms(result.rooms, 1);
            expect(again.rooms).toBe(result.rooms);
            expect(again.evicted).toEqual([]);
        });

        it('keeps the first saved placement and returns the later adjacent conflict', () => {
            const first = statue('first-statue', 1);
            const later = statue('later-statue', 2);
            const rooms = [room([first, later])];
            const result = reconcileRooms(rooms, 1);
            expect(result.rooms[0].placed).toEqual([first]);
            expect(result.rooms[0].placed[0]).toBe(first);
            expect(result.rooms[0].placed[0].state).toBe(first.state);
            expect(result.evicted).toEqual([later]);
            expect(result.evicted[0]).toBe(later);
            expect(result.evicted[0].state).toBe(later.state);
            expect(rooms[0].placed).toEqual([first, later]);
            const again = reconcileRooms(result.rooms, 1);
            expect(again.rooms).toBe(result.rooms);
            expect(again.evicted).toEqual([]);
        });
    });

    it('repairs an unsupported rotation to 0 while preserving instance state and metadata', () => {
        stub('piece', { rotations: 1 });
        const state = { genes: 'saved-genes', stage: 'bloom', wateredDay: '2026-10-07', birthDay: '2026-10-01' };
        const original = item('repair', 1, 1, { rot: 3, state });
        const untouched = item('untouched', 4, 1);
        const wallpaper = { tileset: 'paper', variant: 'plain' };
        const rooms = [room([original, untouched], { wallpaper }), room([], { id: 'back' })];
        Object.freeze(state);
        Object.freeze(original);
        Object.freeze(untouched);
        Object.freeze(rooms[0].placed);
        Object.freeze(rooms[0]);
        Object.freeze(rooms[1].placed);
        Object.freeze(rooms[1]);
        Object.freeze(rooms);

        const result = reconcileRooms(rooms, 1);
        expect(result.rooms).not.toBe(rooms);
        expect(result.rooms[0]).not.toBe(rooms[0]);
        expect(result.rooms[0]).toEqual({ ...rooms[0], placed: [{ ...original, rot: 0 }, untouched] });
        expect(result.rooms[0].wallpaper).toBe(wallpaper);
        expect(result.rooms[0].placed[0]).not.toBe(original);
        expect(result.rooms[0].placed[0].state).toBe(state);
        expect(result.rooms[0].placed[1]).toBe(untouched);
        expect(result.rooms[1]).toBe(rooms[1]);
        expect(original.rot).toBe(3);
        expect(rooms[0].placed).toEqual([original, untouched]);
        expect(result.evicted).toEqual([]);
    });

    it('evicts the original if a rotation repaired to 0 still does not fit', () => {
        stub('piece', { rotations: 1, footprint: { w: 2, h: 1 } });
        const original = item('repair-fails', 7, 1, { rot: 1, state: { stage: 'seed' } });
        const result = reconcileRooms([room([original])], 1);
        expect(result.rooms[0].placed).toEqual([]);
        expect(result.evicted[0]).toBe(original);
        expect(original.rot).toBe(1);
    });

    it('evicts a blocking piece on the doorway', () => {
        const blocker = item('door', 3, 5);
        const result = reconcileRooms([room([blocker])], 1);
        expect(result.rooms[0].placed).toEqual([]);
        expect(result.evicted).toEqual([blocker]);
    });

    it('evicts the piece that closes a barrier and cuts off reachable floor', () => {
        const first = item('left', 0, 2);
        const second = item('middle', 1, 2);
        const last = item('right', 2, 2);
        const result = reconcileRooms([room([first, second, last], { w: 3, h: 4 })], 1);
        expect(result.rooms[0].placed).toEqual([first, second]);
        expect(result.evicted).toEqual([last]);
    });

    it('does not impose the interior blocking door rule on rugs, walls, surfaces or the yard', () => {
        const host = item('host', 0, 1, { furnitureId: 'host' });
        const surface = item('surface', 0, 1, { furnitureId: 'surface', layer: 'surface' });
        const rug = item('rug', 3, 5, { furnitureId: 'rug', layer: 'rug' });
        const wall = item('wall', 3, 0, { furnitureId: 'wall', layer: 'wall' });
        const yard = item('yard-door', 3, 5);
        const rooms = [room([host, surface, rug, wall]), room([yard], { id: EXTERIOR_ID })];
        expect(reconcileRooms(rooms, 1)).toEqual({ rooms, evicted: [] });
        expect(reconcileRooms(rooms, 1).rooms).toBe(rooms);
    });

    it('keeps save order across rooms, sharing interior slots and counting the yard separately', () => {
        // Tier 0 has a small cap; walkable pieces keep this a slot-count test.
        const pieces = (prefix: string, count: number) => Array.from({ length: count }, (_, i) =>
            item(`${prefix}-${i}`, i, 1, { furnitureId: 'rug', layer: 'rug' }));
        const first = pieces('first', slotCap(0, false) - 1);
        const yard = pieces('yard', slotCap(0, true) + 1);
        const second = pieces('second', 3);
        const unknown = item('unknown', 0, 1, { furnitureId: 'missing' });
        const invalid = item('outside', -1, 1);
        const rooms = [room([unknown, ...first]), room(yard, { id: EXTERIOR_ID }),
            room([invalid, ...second], { id: 'back' })];
        const result = reconcileRooms(rooms, 0);
        expect(result.rooms.map(r => r.placed)).toEqual([first, yard.slice(0, -1), second.slice(0, 1)]);
        expect(result.evicted).toEqual([unknown, yard[yard.length - 1], invalid, ...second.slice(1)]);
        result.evicted.forEach((placement, i) => {
            expect(placement).toBe([unknown, yard[yard.length - 1], invalid, ...second.slice(1)][i]);
        });
        expect(rooms[0].placed).toEqual([unknown, ...first]);
        expect(rooms[1].placed).toBe(yard);
        expect(rooms[2].placed).toEqual([invalid, ...second]);
    });

    it('requires a surface host to have been accepted earlier in saved order', () => {
        const host = item('host', 1, 1, { furnitureId: 'host' });
        const surface = item('surface', 1, 1, { furnitureId: 'surface', layer: 'surface' });
        const earlySurface = reconcileRooms([room([surface, host])], 1);
        expect(earlySurface.rooms[0].placed).toEqual([host]);
        expect(earlySurface.evicted[0]).toBe(surface);
        const rooms = [room([host, surface])];
        expect(reconcileRooms(rooms, 1).rooms).toBe(rooms);
    });

    it('returns the exact original rooms array on a no-op, including empty rooms', () => {
        const placed = item('valid', 2, 2, { state: { stage: 'bud' } });
        const rooms = [room([placed]), room([], { id: 'back' }), room([], { id: EXTERIOR_ID })];
        const result = reconcileRooms(rooms, 1);
        expect(result.rooms).toBe(rooms);
        expect(result.rooms[0].placed[0]).toBe(placed);
        expect(result.evicted).toEqual([]);
        const empty: RoomLayout[] = [];
        expect(reconcileRooms(empty, 1).rooms).toBe(empty);
    });
});
