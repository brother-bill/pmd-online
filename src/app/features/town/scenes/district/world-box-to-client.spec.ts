import { describe, expect, it } from 'vitest';

import { worldBoxToClient } from './world-box-to-client';

describe('worldBoxToClient', () => {
    const view = { x: 100, y: 50, width: 400, height: 225 };
    const viewport = { x: 0, y: 0, width: 1600, height: 900 };
    const game = { width: 1600, height: 900 };
    const canvas = { x: 20, y: 10, width: 800, height: 450 };

    it('maps the world view onto the canvas box, whatever size the page draws it', () => {
        expect(worldBoxToClient({ left: 100, top: 50, right: 300, bottom: 162.5 }, view, viewport, game, canvas))
            .toEqual({ left: 20, top: 10, right: 420, bottom: 235 });
    });

    it('honors a camera viewport that is not the whole game', () => {
        const half = { x: 800, y: 0, width: 800, height: 900 };
        const page = { x: 0, y: 0, width: 1600, height: 900 };
        expect(worldBoxToClient({ left: 100, top: 50, right: 500, bottom: 275 }, view, half, game, page))
            .toEqual({ left: 800, top: 0, right: 1600, bottom: 900 });
    });

    it('keeps a box partly off camera, and is null wholly off it or with an empty box', () => {
        const partly = worldBoxToClient({ left: 80, top: 100, right: 140, bottom: 140 }, view, viewport, game, canvas)!;
        expect(partly.left).toBeLessThan(canvas.x);
        expect(partly.right).toBeGreaterThan(canvas.x);
        expect(worldBoxToClient({ left: 10, top: 100, right: 90, bottom: 140 }, view, viewport, game, canvas)).toBeNull();
        expect(worldBoxToClient({ left: 200, top: 280, right: 240, bottom: 300 }, view, viewport, game, canvas)).toBeNull();
        expect(worldBoxToClient({ left: 200, top: 100, right: 240, bottom: 140 }, view, viewport, game, { ...canvas, height: 0 })).toBeNull();
    });
});
