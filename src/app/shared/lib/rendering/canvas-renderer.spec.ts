import { PHASER_CANVAS, isCanvasRenderer } from './canvas-renderer';
import { phaserRendererInfo } from './software-renderer';

describe('isCanvasRenderer', () => {
    it('reads a scene through its game', () => {
        expect(isCanvasRenderer({ sys: { game: { renderer: { type: PHASER_CANVAS } } } })).toBe(true);
        expect(isCanvasRenderer({ sys: { game: { renderer: { type: 2 } } } })).toBe(false);
    });

    it('reads a scene that only carries its game (a spec fixture)', () => {
        expect(isCanvasRenderer({ game: { renderer: { type: PHASER_CANVAS } } })).toBe(true);
    });

    it('reads a game, or the renderer itself', () => {
        expect(isCanvasRenderer({ renderer: { type: PHASER_CANVAS } })).toBe(true);
        expect(isCanvasRenderer({ type: PHASER_CANVAS })).toBe(true);
        expect(isCanvasRenderer({ renderer: { type: 2 } })).toBe(false);
    });

    it('is false for anything it cannot read: a spec scene with no game, null, a game object', () => {
        expect(isCanvasRenderer({ sys: {} })).toBe(false);
        expect(isCanvasRenderer({ sys: { game: { renderer: null } } })).toBe(false);
        expect(isCanvasRenderer(null)).toBe(false);
        expect(isCanvasRenderer(undefined)).toBe(false);
        // A game object's `type` is its class name, never a renderer.
        expect(isCanvasRenderer({ type: 'Sprite' } as never)).toBe(false);
    });

    it('is the same Phaser.CANVAS the software-renderer notice reads', () => {
        expect(phaserRendererInfo({ type: PHASER_CANVAS }).canvasFallback).toBe(true);
    });
});
