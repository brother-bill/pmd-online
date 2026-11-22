import { growHomeRooms } from './home-growth';
import { roomDoor, roomBlocked, unreachableCells, validatePlacement } from './placement';
import type { RoomLayout } from './placement';
import { roomColliders, roomMap, safeRoomCell } from '../../../features/home/scenes/room-map';
import { yardOrigin } from '../../../features/home/scenes/base-ground';
import { CELL_PX } from '../home-draw/furniture-draw';

const cabin = {
    id: 'main', w: 8, h: 6,
    wallpaper: { tileset: 'BeachCave', variant: 0 },
    floor: { tileset: 'BeachCave', variant: 1 },
    placed: [
        { instanceId: 'table-1', furnitureId: 'table', x: 0, y: 2, rot: 0, layer: 'object' },
        { instanceId: 'lamp-2', furnitureId: 'lamp', x: 0, y: 2, rot: 0, layer: 'surface' },
        { instanceId: 'painting-3', furnitureId: 'painting_small', x: 7, y: 0, rot: 0, layer: 'wall' },
        { instanceId: 'bed-4', furnitureId: 'bed', x: 6, y: 3, rot: 0, layer: 'object' },
    ],
};

describe('purchased floor growth', () => {
    it('preserves furniture, hosts, skins and wall placement while widening about the door', () => {
        const before = structuredClone(cabin);
        const grown = growHomeRooms(2, [cabin])[0];
        expect(grown).toEqual({ ...cabin, w: 12, h: 8,
            placed: cabin.placed.map(item => ({ ...item, x: item.x + 2 })),
        });
        expect(cabin).toEqual(before);
        expect(growHomeRooms(2, growHomeRooms(2, [cabin]))).toEqual(growHomeRooms(2, [cabin]));
    });

    it('keeps yard props in the same world position as the radius grows', () => {
        const yard = { id: 'yard', w: 5, h: 5, placed: [{ x: 0, y: 4, state: { stage: 'bloom' } }] };
        expect(growHomeRooms(2, [cabin, yard])[1]).toEqual({ ...yard, w: 7, h: 7,
            placed: [{ x: 1, y: 5, state: { stage: 'bloom' } }],
        });
    });

    it('regrows a 5×5 tier-1 yard to the 7×7 default, every piece one cell right and down (#4606)', () => {
        const yard = { id: 'yard', w: 5, h: 5, placed: [{ x: 0, y: 0 }, { x: 4, y: 4, rot: 1 }] };
        const grown = growHomeRooms(1, [cabin, yard])[1] as unknown as RoomLayout;
        expect(grown).toEqual({ id: 'yard', w: 7, h: 7, placed: [{ x: 1, y: 1 }, { x: 5, y: 5, rot: 1 }] });
        const door = { x: 200, y: 300 };
        const oldOrigin = yardOrigin(door, 1, yard);
        const newOrigin = yardOrigin(door, 1, grown);
        expect({ x: newOrigin.x + CELL_PX, y: newOrigin.y + CELL_PX }).toEqual(oldOrigin);
        // Grown once, it stays: a second pass moves nothing.
        expect(growHomeRooms(1, [cabin, { ...grown }])[1]).toEqual(grown);
    });

    it('does not clip an old rectangular yard and anchors it consistently for owner and visitor', () => {
        const before = { id: 'yard', w: 8, h: 4, placed: [{ x: 7, y: 3 }] };
        const grown = growHomeRooms(1, [cabin, before])[1] as unknown as RoomLayout;
        expect(grown).toMatchObject({ w: 8, h: 7, placed: [{ x: 7, y: 4 }] });
        const door = { x: 200, y: 300 };
        const oldOrigin = yardOrigin(door, 1, before);
        const newOrigin = yardOrigin(door, 1, grown);
        expect({ x: newOrigin.x + grown.placed[0].x * CELL_PX,
            y: newOrigin.y + grown.placed[0].y * CELL_PX }).toEqual({
            x: oldOrigin.x + 7 * CELL_PX, y: oldOrigin.y + 3 * CELL_PX,
        });
    });

    it('creates the purchased extension without losing rooms or unknown saved fields', () => {
        const saved = growHomeRooms(2, [{ ...cabin, keepsake: 'preserve' }]);
        const grown = growHomeRooms(3, saved);
        expect(grown[0]).toEqual(saved[0]);
        expect(grown[1]).toEqual({ id: 'ext', w: 8, h: 6, placed: [] });
        expect(growHomeRooms(3, grown)).toEqual(grown);
        expect(growHomeRooms(1, grown)[0]).toEqual(grown[0]); // never shrink
    });

    it('leaves pre-grant and tent saves alone', () => {
        expect(growHomeRooms(0)).toEqual([]);
        expect(growHomeRooms(0, [cabin])).toEqual([cabin]);
    });

    it('keeps the door path and exposes new cells to placement, rendering and collision', () => {
        const room = growHomeRooms(2, [cabin])[0] as unknown as RoomLayout;
        expect(unreachableCells(room)).toEqual([]);
        expect(roomDoor(room)).toEqual({ x: 5, y: 7 });
        // Eight rows of room, plus the wall face's row above row 0 (#1583).
        expect(roomMap(room)).toMatchObject({ width: 12, height: 8 + 1 });
        expect(roomColliders(room)).toHaveLength(roomBlocked(room).size);
        expect(safeRoomCell(room, { x: 11, y: 7 })).toEqual({ x: 11, y: 7 });
        const chair = { instanceId: 'new', furnitureId: 'chair_wood', x: 11, y: 7, rot: 0, layer: 'object' } as const;
        expect(validatePlacement({ room, tier: 2, placedInBucket: 4 }, chair)).toEqual({ ok: true });
        expect(validatePlacement({ room, tier: 2, placedInBucket: 4 }, { ...chair, ...roomDoor(room) }))
            .toEqual({ ok: false, reason: 'blocks-door' });
    });
});
