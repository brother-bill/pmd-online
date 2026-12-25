import type Phaser from 'phaser';
import { installDevicePixelCanvas } from './device-pixel-canvas';

type Listener = (...args: unknown[]) => void;

function emitter() {
    const listeners = new Map<string, Set<Listener>>();
    return {
        on: (event: string, fn: Listener) => {
            listeners.set(event, (listeners.get(event) ?? new Set()).add(fn));
        },
        off: (event: string, fn: Listener) => {
            listeners.get(event)?.delete(fn);
        },
        emit: (event: string) => {
            for (const fn of [...(listeners.get(event) ?? [])]) fn();
        },
    };
}

/** A booted 1920×1080 game on a canvas whose box is 1280×720 device px. */
function fakeGame() {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ width: 1280, height: 720 } as DOMRect);
    const renderer = {
        ...emitter(),
        type: 2,
        isBooted: true,
        width: 1920,
        height: 1080,
        resize(width: number, height: number) {
            this.width = width;
            this.height = height;
        },
        onResize: () => undefined,
        render: () => undefined,
    };
    const game = { canvas, renderer, scale: { ...emitter(), gameSize: { width: 1920, height: 1080 } }, events: emitter() };
    return { game: game as unknown as Phaser.Game, renderer };
}

describe('installDevicePixelCanvas after a lost WebGL context', () => {
    it("sizes the renderer to the device box again once Phaser's restore has put it at the game's size", () => {
        const { game, renderer } = fakeGame();
        const release = installDevicePixelCanvas(game);
        expect([renderer.width, renderer.height]).toEqual([1280, 720]);

        // `dispatchContextRestored`: `resize(scale.baseSize)`, then the event.
        renderer.resize(1920, 1080);
        renderer.emit('restorewebgl');
        expect([renderer.width, renderer.height]).toEqual([1280, 720]);

        release();
        renderer.resize(1920, 1080);
        renderer.emit('restorewebgl');
        expect([renderer.width, renderer.height]).toEqual([1920, 1080]);
    });
});
