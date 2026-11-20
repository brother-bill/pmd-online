import { roomPointToClient } from './piece-toolbar-anchor-2d';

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
