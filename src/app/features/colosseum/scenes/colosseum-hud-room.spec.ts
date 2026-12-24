import { hudRoom, type HudRoomState } from './colosseum-hud-room';

/** What the overlay leaves the cameras: beside its panels, or all of it when they are sheets under the canvas. */
describe('hudRoom', () => {
    const canvas = { w: 1920, h: 1080 };
    const room = (state: Partial<HudRoomState>) => hudRoom({ stage: 'ready', panel: false, hop: false, upright: false, sideways: false, ...state }, canvas);

    it('keeps the picture clear of the panel beside it', () => {
        expect(room({})).toEqual({ x: 0, y: 72, w: 1264, h: 992 });
        expect(room({ stage: 'placing' })).toEqual({ x: 0, y: 72, w: 1480, h: 992 });
        expect(room({ stage: 'watching' })).toEqual({ x: 0, y: 72, w: 1920, h: 876 });
        expect(room({ stage: 'watching', panel: true })).toEqual({ x: 0, y: 72, w: 1264, h: 876 });
        expect(room({ stage: 'watching', hop: true })).toEqual({ x: 0, y: 72, w: 1920, h: 506 });
    });

    it('gives the whole width back on a phone held upright, under the top bar and over the scoreboard', () => {
        for (const stage of ['ready', 'placing'] as const) {
            expect(room({ stage, panel: true, upright: true }), stage).toEqual({ x: 0, y: 72, w: 1920, h: 992 });
        }
        expect(room({ stage: 'watching', panel: true, hop: true, upright: true })).toEqual({ x: 0, y: 72, w: 1920, h: 876 });
    });

    it('keeps the gong over the Champion screen, and all of the strip when that is a sheet', () => {
        expect(room({ stage: 'champion' })).toEqual({ x: 0, y: 72, w: 1920, h: 438 });
        expect(room({ stage: 'champion', sideways: true })).toEqual({ x: 0, y: 72, w: 1920, h: 308 });
        expect(room({ stage: 'champion', upright: true })).toEqual({ x: 0, y: 72, w: 1920, h: 992 });
        // Under an open Kit or Log it is the result's room.
        expect(room({ stage: 'champion', panel: true })).toEqual(room({ stage: 'ready', panel: true }));
    });

    it('follows a wider canvas', () => {
        expect(hudRoom({ stage: 'placing', panel: false, hop: false, upright: false, sideways: false }, { w: 2340, h: 1080 }).w).toBe(1900);
    });
});
