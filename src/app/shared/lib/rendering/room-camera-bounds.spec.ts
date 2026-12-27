import { describe, expect, it } from 'vitest';
import { clampCenterToRoom, roomCameraBounds, sameWorldRect } from './room-camera-bounds';

// The memory room and the treasure room: 13×9 tiles of 24 px.
const ROOM = { x: 0, y: 0, width: 13 * 24, height: 9 * 24 };

describe('roomCameraBounds', () => {
    it('runs on past the bottom wall by what is drawn over the foot of the view, and by nothing else', () => {
        const room = { x: 0, y: 0, width: 600, height: 600 };
        const view = { width: 780, height: 1080, zoom: 3 };
        const plain = roomCameraBounds(room, view);
        expect(roomCameraBounds(room, view, 0)).toEqual(plain);
        expect(roomCameraBounds(room, view, 90)).toEqual({ ...plain, height: plain.height + 90 });
    });

    it('centres an axis the room is narrower than the view on', () => {
        // 1920 / 5 = 384 world px of view against a 312 px room.
        const bounds = roomCameraBounds(ROOM, { width: 1920, height: 1080, zoom: 5 });
        expect(bounds.width).toBe(384);
        expect(bounds.x + bounds.width / 2).toBe(ROOM.width / 2);
        // 1080 / 5 = 216: exactly the room's height, so exactly its bounds.
        expect(bounds.y).toBe(0);
        expect(bounds.height).toBe(216);
    });

    it('keeps the room as the bounds on an axis it overfills', () => {
        // A portrait phone: 720 / 5 = 144 wide, 1280 / 5 = 256 tall.
        const bounds = roomCameraBounds(ROOM, { width: 720, height: 1280, zoom: 5 });
        expect(bounds.x).toBe(0);
        expect(bounds.width).toBe(ROOM.width);
        expect(bounds.height).toBe(256);
        expect(bounds.y + bounds.height / 2).toBe(ROOM.height / 2);
    });

    it('starts on the screen-pixel grid', () => {
        // (312 - 1000 / 3) / 2 = -10.67 world px, which is no whole screen
        // pixel at zoom 3; the snap lands it on -32 / 3.
        const bounds = roomCameraBounds(ROOM, { width: 1000, height: 600, zoom: 3 });
        expect(bounds.x * 3).toBe(Math.round(bounds.x * 3));
        expect(bounds.y * 3).toBe(Math.round(bounds.y * 3));
    });

    it('frames the whole room at the widest zoom', () => {
        const bounds = roomCameraBounds(ROOM, { width: 1920, height: 1080, zoom: 1 });
        expect(bounds).toEqual({ x: (312 - 1920) / 2, y: (216 - 1080) / 2, width: 1920, height: 1080 });
    });
});

describe('sameWorldRect', () => {
    it('matches equal rects and never an absent one', () => {
        expect(sameWorldRect({ ...ROOM }, { ...ROOM })).toBe(true);
        expect(sameWorldRect({ ...ROOM }, { ...ROOM, x: 1 })).toBe(false);
        expect(sameWorldRect(undefined, { ...ROOM })).toBe(false);
        expect(sameWorldRect(undefined, undefined)).toBe(false);
    });
});

describe('clampCenterToRoom', () => {
    // A boss painting, 432 x 352, at (36, 28).
    const PAINTING = { x: 36, y: 28, width: 432, height: 352 };
    const VIEW = { width: 1920, height: 1080, zoom: 5 };

    it('leaves a centre the view already fits round alone', () => {
        expect(clampCenterToRoom({ x: 252, y: 204 }, PAINTING, VIEW)).toEqual({ x: 252, y: 204 });
    });

    it('holds the view against the edge it would cross, as Phaser will once the bounds are back', () => {
        // 384 x 216 of view: half is 192 x 108.
        expect(clampCenterToRoom({ x: 40, y: 380 }, PAINTING, VIEW)).toEqual({ x: 36 + 192, y: 28 + 352 - 108 });
    });

    it('centres an axis the view is wider than', () => {
        const wide = { width: 2640, height: 1080, zoom: 5 };
        expect(clampCenterToRoom({ x: 40, y: 204 }, PAINTING, wide).x).toBeCloseTo(36 + 216, 0);
    });
});
