import { roomBoxToClient, roomPointToClient } from './piece-toolbar-anchor-2d';

describe('roomPointToClient (#4474 part 3: the piece toolbar over the 2D room)', () => {
    const view = { x: 100, y: 50, width: 400, height: 225 };
    const viewport = { x: 0, y: 0, width: 1600, height: 900 };
    const game = { width: 1600, height: 900 };

    it('maps the world view onto the canvas box, whatever size the page draws it', () => {
        const canvas = { x: 20, y: 10, width: 800, height: 450 };
        expect(roomPointToClient({ x: 100, y: 50 }, view, viewport, game, canvas)).toEqual({ x: 20, y: 10 });
        expect(roomPointToClient({ x: 300, y: 162.5 }, view, viewport, game, canvas)).toEqual({ x: 420, y: 235 });
        expect(roomPointToClient({ x: 500, y: 275 }, view, viewport, game, canvas)).toEqual({ x: 820, y: 460 });
    });

    it('honours a camera viewport that is not the whole game', () => {
        const canvas = { x: 0, y: 0, width: 1600, height: 900 };
        const half = { x: 800, y: 0, width: 800, height: 900 };
        expect(roomPointToClient({ x: 100, y: 50 }, view, half, game, canvas)).toEqual({ x: 800, y: 0 });
    });

    it('is null off camera, or with any empty box', () => {
        const canvas = { x: 0, y: 0, width: 800, height: 450 };
        expect(roomPointToClient({ x: 99, y: 60 }, view, viewport, game, canvas)).toBeNull();
        expect(roomPointToClient({ x: 200, y: 276 }, view, viewport, game, canvas)).toBeNull();
        expect(roomPointToClient({ x: 200, y: 60 }, view, viewport, game, { ...canvas, width: 0 })).toBeNull();
        expect(roomPointToClient({ x: 200, y: 60 }, { ...view, width: 0 }, viewport, game, canvas)).toBeNull();
    });
});

describe('roomBoxToClient (the piece\'s whole box, so the bar centres on it and flips below its base)', () => {
    const view = { x: 100, y: 50, width: 400, height: 225 };
    const viewport = { x: 0, y: 0, width: 1600, height: 900 };
    const game = { width: 1600, height: 900 };
    const canvas = { x: 20, y: 10, width: 800, height: 450 };

    it('maps each edge as roomPointToClient maps a point', () => {
        const box = { left: 200, top: 100, right: 300, bottom: 162.5 };
        const corner = (x: number, y: number) => roomPointToClient({ x, y }, view, viewport, game, canvas)!;
        expect(roomBoxToClient(box, view, viewport, game, canvas)).toEqual({
            left: corner(200, 100).x,
            top: corner(200, 100).y,
            right: corner(300, 162.5).x,
            bottom: corner(300, 162.5).y,
        });
    });

    it('keeps a box partly off camera (the bar clamps itself), and is null wholly off it or with an empty box', () => {
        const partly = roomBoxToClient({ left: 80, top: 100, right: 140, bottom: 140 }, view, viewport, game, canvas)!;
        expect(partly.left).toBeLessThan(canvas.x);
        expect(partly.right).toBeGreaterThan(canvas.x);
        expect(roomBoxToClient({ left: 10, top: 100, right: 90, bottom: 140 }, view, viewport, game, canvas)).toBeNull();
        expect(roomBoxToClient({ left: 200, top: 280, right: 240, bottom: 300 }, view, viewport, game, canvas)).toBeNull();
        expect(roomBoxToClient({ left: 200, top: 100, right: 240, bottom: 140 }, view, viewport, game, { ...canvas, height: 0 })).toBeNull();
    });
});
