import { EventEmitter } from 'node:events';
import { cameraShut, pictureIsBlack } from '../../shared/lib/rendering/black-picture';
import { PHASER_POST_RENDER } from '../../shared/lib/rendering/phaser-park';
import { blackPictureReport, rebuildGraphics, watchBlackPicture } from './black-picture-watch';

const OPTIONS = { blackAfterMs: 6_000, checkEveryMs: 1_000, sampleEveryMs: 30_000 };

/** A game whose every second draws a frame and then ticks the watch. */
function setup() {
    const state = { now: 0, hidden: false, black: false, due: true };
    const events = new EventEmitter();
    const renderer = { contextLost: false, gl: { isContextLost: () => renderer.contextLost } };
    const game = { renderer, events, loop: { running: true }, canvas: { style: { visibility: '' } } };
    const camera = { alpha: 1, visible: true, fadeEffect: { alpha: 0, isRunning: false } };
    const scene = { cameras: { main: camera }, pictureDue: () => state.due };
    const current: { scene: typeof scene | null } = { scene };
    const remedy = vi.fn();
    const readBlack = vi.fn(() => state.black);
    let tick = (): void => undefined;
    const stop = watchBlackPicture(game, () => current.scene, { remedy }, OPTIONS, {
        now: () => state.now,
        hidden: () => state.hidden,
        setInterval: callback => { tick = callback; return 1 as unknown as ReturnType<typeof setInterval>; },
        clearInterval: vi.fn(),
    }, readBlack);
    const run = (seconds: number) => {
        for (let i = 0; i < seconds; i++) {
            state.now += 1_000;
            events.emit(PHASER_POST_RENDER, renderer);
            tick();
        }
    };
    const steps = () => remedy.mock.calls.map(([step]) => step as string);
    return { state, events, renderer, game, camera, current, readBlack, run, steps, stop };
}

describe('watchBlackPicture', () => {
    it('opens a camera left shut: at alpha 0, or under a fade nobody lifted', () => {
        const shut = setup();
        shut.camera.alpha = 0;
        shut.run(6);
        expect(shut.steps()).toEqual([]);
        shut.run(1);
        expect(shut.steps()).toEqual(['open-camera']);

        const faded = setup();
        faded.run(10);
        faded.camera.fadeEffect.alpha = 1;
        faded.run(7);
        expect(faded.steps()).toEqual(['open-camera']);
    });

    it('builds the graphics again once for black pixels under an open camera, then gives up', () => {
        const s = setup();
        s.state.black = true;
        s.run(8);
        expect(s.steps()).toEqual(['rebuild-graphics']);
        s.run(8);
        expect(s.steps()).toEqual(['rebuild-graphics', 'give-up']);
        s.run(60);
        expect(s.steps()).toHaveLength(2);
    });

    it('a rebuild that worked is the end of it, and a later fault gets its own', () => {
        const s = setup();
        s.state.black = true;
        s.run(8);
        s.state.black = false;
        s.run(40);
        expect(s.steps()).toEqual(['rebuild-graphics']);
        s.state.black = true;
        s.run(40);
        expect(s.steps().slice(0, 2)).toEqual(['rebuild-graphics', 'rebuild-graphics']);
    });

    it('reads the GPU until the picture is seen, then once in a long while, and at once after a restored context', () => {
        const s = setup();
        s.run(25);
        expect(s.readBlack).toHaveBeenCalledOnce();
        s.run(10);
        expect(s.readBlack).toHaveBeenCalledTimes(2);
        s.renderer.contextLost = true;
        s.run(2);
        s.renderer.contextLost = false;
        s.run(2);
        expect(s.readBlack).toHaveBeenCalledTimes(3);
    });

    it.each<[string, (s: ReturnType<typeof setup>) => void]>([
        ['the scene says no picture is due', s => { s.state.due = false; }],
        ['the tab is hidden', s => { s.state.hidden = true; }],
        ['a 3D view has the screen', s => { s.game.canvas.style.visibility = 'hidden'; }],
        ['the loop is parked', s => { s.game.loop.running = false; }],
        ['the context is lost: another watch answers that', s => { s.renderer.contextLost = true; }],
        ['no town is up, or its loading card is down', s => { s.current.scene = null; }],
    ])('counts nothing while %s', (_what, hold) => {
        const s = setup();
        s.state.black = true;
        s.camera.alpha = 0;
        s.run(4);
        hold(s);
        s.run(20);
        expect(s.steps()).toEqual([]);
    });

    it('stops listening when told', () => {
        const s = setup();
        s.stop();
        expect(s.events.listenerCount(PHASER_POST_RENDER)).toBe(0);
    });
});

describe('cameraShut', () => {
    const fade = (alpha: number, isRunning: boolean) => ({ alpha: 1, visible: true, fadeEffect: { alpha, isRunning } });
    it('is a camera that shows nothing, not one on its way', () => {
        expect(cameraShut({ alpha: 0 })).toBe(true);
        expect(cameraShut({ alpha: 1, visible: false })).toBe(true);
        expect(cameraShut(fade(1, false))).toBe(true);
        expect(cameraShut(fade(1, true))).toBe(false);
        expect(cameraShut(fade(0, false))).toBe(false);
        expect(cameraShut(undefined)).toBe(false);
    });
});

describe('pictureIsBlack', () => {
    function renderer(paint: (line: Uint8Array, y: number) => void, lost = false) {
        const gl = {
            drawingBufferWidth: 4, drawingBufferHeight: 10, FRAMEBUFFER: 1, FRAMEBUFFER_BINDING: 2, RGBA: 3, UNSIGNED_BYTE: 4,
            isContextLost: () => lost, getParameter: () => 'bound', bindFramebuffer: vi.fn(),
            readPixels: (_x: number, y: number, _w: number, _h: number, _f: number, _t: number, into: Uint8Array) => { into.fill(0); paint(into, y); },
        };
        return { gl };
    }

    it('is black only when every line is, and puts the framebuffer back', () => {
        const dark = renderer(() => undefined);
        expect(pictureIsBlack(dark)).toBe(true);
        expect(dark.gl.bindFramebuffer.mock.calls).toEqual([[1, null], [1, 'bound']]);
        expect(pictureIsBlack(renderer((line, y) => { if (y === 7) line[5] = 40; }))).toBe(false);
    });

    it('cannot say on the Canvas renderer, with the context lost, or when the read throws', () => {
        expect(pictureIsBlack({})).toBeNull();
        expect(pictureIsBlack(renderer(() => undefined, true))).toBeNull();
        expect(pictureIsBlack(renderer(() => { throw new Error('no'); }))).toBeNull();
    });
});

describe('rebuildGraphics', () => {
    it('gives the context up and takes it back once its loss has been heard', () => {
        vi.useFakeTimers();
        try {
            const events = new EventEmitter();
            const ext = { loseContext: vi.fn(), restoreContext: vi.fn() };
            const renderer = Object.assign(events, { gl: { getExtension: () => ext } });
            expect(rebuildGraphics(renderer)).toBe(true);
            expect(ext.loseContext).toHaveBeenCalledOnce();
            vi.runAllTimers();
            expect(ext.restoreContext).not.toHaveBeenCalled();
            events.emit('losewebgl');
            vi.runAllTimers();
            expect(ext.restoreContext).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it('says so when the browser cannot', () => {
        expect(rebuildGraphics({ gl: { getExtension: () => null }, once: () => undefined })).toBe(false);
        expect(rebuildGraphics(null)).toBe(false);
    });
});

it('the report names the step, the scene and the GPU', () => {
    expect(blackPictureReport('give-up', { blackMs: 6001.4, scene: 'HubWorldScene', gpu: null })).toEqual({
        where: 'picture-black',
        message: 'The town stayed black (give-up)',
        tags: { step: 'give-up', blackMs: '6001', scene: 'HubWorldScene', gpu_renderer: 'unknown' },
    });
});
