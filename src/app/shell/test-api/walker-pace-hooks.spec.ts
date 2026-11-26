import { describe, expect, it } from 'vitest';

import { readWalkerPace, readWorldClientPoint } from './walker-pace-hooks';
import type { DungeonPointerScene } from './dungeon-pointer-hooks';

describe('__pmdTestApi.walkerPace()', () => {
    it('reads the pace in body widths, the unit the square and the Stadium share', () => {
        // The square: 240 px/s sprint over a 16 px box, under zoom 3.
        expect(readWalkerPace({ pacePxPerSecond: 240, running: true, sprite: { body: { width: 16 } } }, 3))
            .toEqual({ pxPerSecond: 240, running: true, bodyWidthPx: 16, bodyWidthsPerSecond: 15, cameraZoom: 3 });
        // The Stadium: ×3 pace over a 48 px box, under zoom 1: the same 15.
        expect(readWalkerPace({ pacePxPerSecond: 720, running: true, sprite: { body: { width: 48 } } }, 1)?.bodyWidthsPerSecond).toBe(15);
    });

    it('is null with no walker, no body, or last visit\'s walker', () => {
        expect(readWalkerPace(undefined, 1)).toBeNull();
        expect(readWalkerPace({ sprite: { body: null } }, 1)).toBeNull();
        expect(readWalkerPace({ sprite: { isDestroyed: true, body: { width: 16 } } }, 1)).toBeNull();
    });
});

describe('__pmdTestApi.worldClientPoint()', () => {
    const canvas = { getBoundingClientRect: () => ({ left: 10, top: 100, width: 960, height: 540 }) } as unknown as HTMLCanvasElement;
    const scene = (zoom: number, scrollX = 0, scrollY = 0): DungeonPointerScene => ({
        cameras: { main: { x: 0, y: 0, width: 1920, height: 1080, scrollX, scrollY, zoom, originX: 0.5, originY: 0.5 } },
        game: { canvas, scale: { width: 1920, height: 1080 } },
    });

    it('projects a world point through the camera and the canvas box', () => {
        // Zoom 1, no scroll: world = game px, and the canvas is drawn at half size.
        expect(readWorldClientPoint(scene(1), { x: 1100, y: 820 })).toMatchObject({ x: 10 + 550, y: 100 + 410 });
        // Zoom 2 about the middle: (1100 - 960) × 2 + 960 = 1240 game px.
        expect(readWorldClientPoint(scene(2), { x: 1100, y: 540 })).toMatchObject({ x: 10 + 620, y: 100 + 270 });
    });

    it('is null off the camera, or with a canvas of no size', () => {
        expect(readWorldClientPoint(scene(1), { x: 2000, y: 540 })).toBeNull();
        const flat = { ...scene(1), game: { canvas, scale: { width: 0, height: 0 } } };
        expect(readWorldClientPoint(flat, { x: 10, y: 10 })).toBeNull();
    });
});
