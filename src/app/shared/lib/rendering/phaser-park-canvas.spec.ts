import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { type LoopStep, PHASER_POST_RENDER, PhaserLoopPark } from './phaser-park';

/** What reaches the screen in one paint: the canvas's last frame, or the container's black behind a hidden one. */
type Painted = string;
const BEHIND = '(hidden: the container black)';

/**
 * A Phaser game reduced to what a 3D view's hold touches, with a canvas that
 * keeps whatever frame was last DRAWN on it, the way a real one does: the
 * real step draws the scene's current picture and emits `POST_RENDER` with a
 * renderer, `headlessStep` draws nothing and emits it with null (`Game.js`).
 */
function drawingGame(picture: string) {
    const listeners = new Set<(renderer: unknown) => void>();
    const events = {
        on: vi.fn((event: string, fn: (renderer: unknown) => void) => {
            if (event === PHASER_POST_RENDER) listeners.add(fn);
        }),
        off: vi.fn((event: string, fn: (renderer: unknown) => void) => {
            if (event === PHASER_POST_RENDER) listeners.delete(fn);
        }),
    };
    const emit = (renderer: unknown) => { for (const fn of [...listeners]) fn(renderer); };
    const state = { scene: picture, canvasFrame: '' };
    const canvas = document.createElement('canvas');
    const step: LoopStep = () => {
        state.canvasFrame = state.scene;
        emit({ renderer: true });
    };
    const game = {
        canvas,
        events,
        loop: { callback: step, sleep: vi.fn(), wake: vi.fn() },
        headlessStep: vi.fn<LoopStep>(() => emit(null)),
    };
    /** One animation frame of the game loop, whichever step it has now. */
    const frame = () => game.loop.callback(0, 16);
    /** What the browser shows if it paints now. */
    const paint = (): Painted => (canvas.style.visibility === 'hidden' ? BEHIND : state.canvasFrame);
    return { game, state, canvas, events, listeners, frame, paint };
}

describe('PhaserLoopPark: the canvas a 3D view hides', () => {
    it('the event it waits on is Phaser\'s own POST_RENDER', () => {
        const source = readFileSync('node_modules/phaser/src/core/events/POST_RENDER_EVENT.js', 'utf8');
        expect(source).toContain(`module.exports = '${PHASER_POST_RENDER}';`);
    });

    it('leaving the plot by the west road: once the fade-out is done, the road is never on screen again', () => {
        // Owner playtest 2026-11-20: black, the road again, black, the square.
        const rig = drawingGame('road');
        const seen: Painted[] = [];
        rig.frame();
        seen.push(rig.paint());

        // The camp's 3D view goes up: Phaser steps headless behind it.
        const view = new PhaserLoopPark();
        view.simulate(rig.game, { hideCanvas: true });
        rig.frame();
        seen.push(rig.paint());

        // `DistrictScene.depart`: the camera fades to black, which the 3D
        // view lays over itself; the 2D canvas, drawn on by nobody, still
        // holds the road from before the view went up.
        rig.state.scene = 'black';
        rig.frame();
        rig.frame();
        expect(rig.state.canvasFrame).toBe('road');
        const fadeDone = seen.length;

        // `PlotScene.departTo` → `leavePlot`: the view goes, Phaser is given
        // its step back, and the browser paints before Phaser's next frame.
        view.wake();
        seen.push(rig.paint());
        // The next frame draws the faded camera, and the canvas is shown with it.
        rig.frame();
        seen.push(rig.paint());
        // Then the handoff: the curtain, and the square under it.
        rig.state.scene = 'square';
        rig.frame();
        seen.push(rig.paint());

        expect(seen.slice(fadeDone)).toEqual([BEHIND, 'black', 'square']);
        expect(seen.slice(fadeDone)).not.toContain('road');
    });

    it('a headless frame after the wake does not show the canvas; the first drawn one does, at the visibility it had', () => {
        const rig = drawingGame('camp');
        rig.canvas.style.visibility = 'visible';
        const view = new PhaserLoopPark();
        view.simulate(rig.game, { hideCanvas: true });
        expect(rig.canvas.style.visibility).toBe('hidden');
        view.wake();
        // Another hold still steps the loop headless (`simulateHolds`): no frame drawn.
        rig.game.headlessStep(0, 16);
        expect(rig.canvas.style.visibility).toBe('hidden');
        rig.frame();
        expect(rig.canvas.style.visibility).toBe('visible');
        // Shown once, and nothing left listening.
        expect(rig.listeners.size).toBe(0);
    });

    it('two views hiding one canvas: it comes back only after both went and a frame drew', () => {
        const rig = drawingGame('arena');
        const camp = new PhaserLoopPark();
        const colosseum = new PhaserLoopPark();
        camp.simulate(rig.game, { hideCanvas: true });
        colosseum.simulate(rig.game, { hideCanvas: true });
        camp.wake();
        rig.game.headlessStep(0, 16);
        expect(rig.canvas.style.visibility).toBe('hidden');
        colosseum.wake();
        expect(rig.canvas.style.visibility).toBe('hidden');
        rig.frame();
        expect(rig.canvas.style.visibility).toBe('');
    });

    it('a view going up again before the frame lands calls the waiting reveal off', () => {
        const rig = drawingGame('room');
        const first = new PhaserLoopPark();
        first.simulate(rig.game, { hideCanvas: true });
        first.wake();
        expect(rig.listeners.size).toBe(1);
        const second = new PhaserLoopPark();
        second.simulate(rig.game, { hideCanvas: true });
        expect(rig.listeners.size).toBe(0);
        // The second view's hold is out: its first headless frames show nothing.
        rig.frame();
        expect(rig.canvas.style.visibility).toBe('hidden');
        second.wake();
        rig.frame();
        expect(rig.canvas.style.visibility).toBe('');
    });

    it('a game with no emitter to say a frame drew is shown at once', () => {
        const canvas = document.createElement('canvas');
        canvas.style.visibility = 'visible';
        const game = { canvas, loop: { callback: vi.fn<LoopStep>() }, headlessStep: vi.fn<LoopStep>() };
        const view = new PhaserLoopPark();
        view.simulate(game, { hideCanvas: true });
        expect(canvas.style.visibility).toBe('hidden');
        view.wake();
        expect(canvas.style.visibility).toBe('visible');
    });

    it('without hideCanvas the canvas is not touched, and a refused hold hides nothing', () => {
        const rig = drawingGame('club');
        const view = new PhaserLoopPark();
        view.simulate(rig.game);
        expect(rig.canvas.style.visibility).toBe('');
        // A second simulate on a park already holding is refused, canvas and all.
        view.simulate(rig.game, { hideCanvas: true });
        expect(rig.canvas.style.visibility).toBe('');
        view.wake();
        expect(rig.events.on).not.toHaveBeenCalled();
    });
});
