import * as registry from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { ObjectFrameType } from '../../../shared/types/dungeon-object-types';
import { reconcileRooms } from './layout-reconcile';
import { EXTERIOR_ID, LAYOUT_RULES_VERSION, PERCH_RULES, slotCap } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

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

    it('returns what stood on the back room\'s new door to storage, and says which those were (owner playtest 2026-11-21)', () => {
        // A tier-3 main room saved before the door: a picture on its wall
        // cell, a chair on its step, a rug beside it that may stay.
        const picture = item('picture', 9, 0, { furnitureId: 'wall', layer: 'wall' });
        const chair = item('chair', 9, 1);
        const rug = item('rug', 8, 1, { furnitureId: 'rug', layer: 'rug' });
        const main = room([picture, chair, rug], { w: 12, h: 8 });
        const back = room([], { id: 'ext', w: 8, h: 6 });
        const result = reconcileRooms([main, back], 3);
        expect(result.rooms[0].placed).toEqual([rug]);
        expect(result.evicted).toEqual([picture, chair]);
        expect([...result.doorway].sort()).toEqual(['chair', 'picture']);
        // Before the deed the same layout is untouched.
        expect(reconcileRooms([main], 2).evicted).toEqual([]);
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
        expect(reconcileRooms(rooms, 1)).toEqual({ rooms, evicted: [], doorway: new Set() });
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

    describe('turns (doc 73 H1)', () => {
        it('writes rot from a heading that disagrees with it, and leaves an agreeing one alone', () => {
            const agreeing = item('agreeing', 1, 1, { rot: 2, heading: 180 });
            const wrong = item('wrong', 3, 1, { rot: 0, heading: 270 });
            const result = reconcileRooms([room([agreeing, wrong])], 1);
            expect(result.evicted).toEqual([]);
            expect(result.rooms[0].placed[0]).toBe(agreeing);
            expect(result.rooms[0].placed[1]).toEqual({ ...wrong, rot: 3 });
        });

        it('turns a heading with no art to the authored front, heading and rot together', () => {
            stub('piece', { rotations: 2 });
            const turned = item('turned', 1, 1, { rot: 1, heading: 180 });
            const result = reconcileRooms([room([turned])], 1);
            expect(result.rooms[0].placed[0]).toEqual({ ...turned, rot: 0, heading: 0 });
        });

        it('drops a heading that is not a number and reads rot as before', () => {
            stub('piece', { rotations: 2 });
            const junk = item('junk', 1, 1, { rot: 3, heading: Number.NaN });
            const { heading: _heading, ...withoutHeading } = junk;
            const result = reconcileRooms([room([junk])], 1);
            expect(result.rooms[0].placed[0]).toEqual({ ...withoutHeading, rot: 0 });
        });

        it('returns a piece with a fractional rot to storage rather than guessing a turn', () => {
            const fractional = item('fractional', 1, 1, { rot: 1.5 as never });
            const fine = item('fine', 3, 1);
            const result = reconcileRooms([room([fractional, fine])], 1);
            expect(result.evicted).toEqual([fractional]);
            expect(result.rooms[0].placed).toEqual([fine]);
            // Even past the piece's last view, where a whole rot would turn to the front.
            const past = item('past', 1, 1, { rot: 4.5 as never });
            expect(reconcileRooms([room([past])], 1).evicted).toEqual([past]);
        });

        it('keeps a fractional rot when a heading names the turn', () => {
            const named = item('named', 1, 1, { rot: 1.5 as never, heading: 90 });
            expect(reconcileRooms([room([named])], 1).rooms[0].placed[0]).toEqual({ ...named, rot: 1 });
        });

        it('lets two pieces off the grid stand flush, and evicts the later of two that overlap', () => {
            const left = item('left', 1.5, 1);
            const flush = item('flush', 2.5, 1);
            const over = item('over', 3.25, 1);
            const result = reconcileRooms([room([left, flush, over])], 1);
            expect(result.rooms[0].placed).toEqual([left, flush]);
            expect(result.evicted).toEqual([over]);
        });
    });

    describe('small decor on a top (#4859, perch rows)', () => {
        const table: PlacedItem = { instanceId: 'table-1', furnitureId: 'table', x: 2, y: 2, rot: 0, layer: 'object' };
        const onTop: PlacedItem = {
            instanceId: 'doll_eevee-2', furnitureId: 'doll_eevee', x: 3, y: 3, rot: 0, layer: 'surface', rules: PERCH_RULES,
        };
        const onFloor: PlacedItem = { instanceId: 'doll_eevee-3', furnitureId: 'doll_eevee', x: 5, y: 3, rot: 0, layer: 'object' };

        it('keeps a perched doll where it stands, untouched', () => {
            const rooms = [room([table, onTop, onFloor])];
            const snapshot = JSON.stringify(rooms);
            const result = reconcileRooms(rooms, 1);
            expect(result.evicted).toEqual([]);
            expect(result.rooms).toBe(rooms);
            expect(JSON.stringify(result.rooms)).toBe(snapshot);
        });

        it('leaves an old save with a doll on the floor exactly as it was', () => {
            const rooms = [room([table, onFloor])];
            const result = reconcileRooms(rooms, 1);
            expect(result.rooms).toBe(rooms);
            expect(result.rooms[0].placed[1]).toBe(onFloor);
            expect(result.evicted).toEqual([]);
        });

        it('returns a perched doll with no top under it to storage, as any surface piece', () => {
            const result = reconcileRooms([room([onTop, onFloor])], 1);
            expect(result.evicted).toEqual([onTop]);
            expect(result.rooms[0].placed).toEqual([onFloor]);
        });
    });

    describe('rows from newer placement rules (#4859)', () => {
        const newer = LAYOUT_RULES_VERSION + 1;
        /** A row a later build wrote: fields this build has never heard of, a height, its own layer. */
        const future = (instanceId: string, x: number, y: number, overrides: Partial<PlacedItem> = {}): PlacedItem => ({
            ...item(instanceId, x, y, overrides),
            rules: newer, z: 1.25, tilt: 12,
        } as PlacedItem);

        it('passes a row this build would evict through untouched, in its place', () => {
            // A surface piece with no host: `needs-surface` today, so the control evicts it.
            const loose = item('loose', 2, 2, { furnitureId: 'surface', layer: 'surface' });
            expect(reconcileRooms([room([loose])], 1).evicted).toEqual([loose]);

            const before = item('before', 0, 1);
            const vase = future('vase', 2, 2, { furnitureId: 'surface', layer: 'surface' });
            const after = item('after', 4, 1);
            const rooms = [room([before, vase, after])];
            const snapshot = JSON.stringify(rooms);
            const result = reconcileRooms(rooms, 1);
            expect(result.evicted).toEqual([]);
            expect(result.rooms).toBe(rooms);
            expect(JSON.stringify(result.rooms)).toBe(snapshot);
        });

        it('keeps the row, in save order, when another row in its room is evicted or turned', () => {
            const vase = future('vase', 2, 2, { furnitureId: 'surface', layer: 'surface' });
            const outside = item('outside', -1, 1);
            const turned = item('turned', 4, 1, { rot: 3, heading: 0 });
            const result = reconcileRooms([room([outside, vase, turned])], 1);
            expect(result.evicted).toEqual([outside]);
            expect(result.rooms[0].placed).toEqual([vase, { ...turned, rot: 0 }]);
            expect(result.rooms[0].placed[0]).toBe(vase);
        });

        it('never turns it, even off a turn this build has no art for', () => {
            stub('one-way', { rotations: 1 });
            const turned = future('turned', 2, 2, { furnitureId: 'one-way', rot: 2, heading: 200 });
            const rooms = [room([turned])];
            expect(reconcileRooms(rooms, 1).rooms).toBe(rooms);
        });

        it('does not count it against the room: its cells or its slot', () => {
            // On the same cell as a today's piece, and the today's piece stays.
            const vase = future('vase', 2, 2);
            const lamp = item('lamp', 2, 2);
            expect(reconcileRooms([room([vase, lamp])], 1).evicted).toEqual([]);

            // A full room of today's rugs, plus newer rows: none of them takes a slot.
            const rugs = Array.from({ length: slotCap(0, false) }, (_, i) =>
                item(`rug-${i}`, i % 8, 1 + Math.floor(i / 8), { furnitureId: 'rug', layer: 'rug' }));
            const extra = [future('extra-0', 0, 4), future('extra-1', 1, 4)];
            const rooms = [room([extra[0], ...rugs, extra[1]])];
            const result = reconcileRooms(rooms, 0);
            expect(result.evicted).toEqual([]);
            expect(result.rooms).toBe(rooms);
        });

        it('judges a row stamped with these rules, or a malformed stamp, like any other', () => {
            for (const rules of [LAYOUT_RULES_VERSION, 0, Number.NaN, '2' as never]) {
                const loose = item('loose', 2, 2, { furnitureId: 'surface', layer: 'surface', rules });
                expect(reconcileRooms([room([loose])], 1).evicted).toEqual([loose]);
            }
        });
    });
});
