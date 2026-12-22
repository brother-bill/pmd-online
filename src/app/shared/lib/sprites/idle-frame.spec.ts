import { cutToOpaque } from './idle-frame';

describe('cutToOpaque', () => {
    /** A 4x3 picture, clear but for the pixels in `on`, each its index in red. */
    const picture = (on: readonly [number, number][]) => {
        const pixels = new Uint8ClampedArray(4 * 3 * 4);
        for (const [x, y] of on) pixels.set([y * 4 + x, 0, 0, 255], (y * 4 + x) * 4);
        return { pixels, width: 4, height: 3 };
    };

    it('keeps only what the frame draws, and nothing of the next frame', () => {
        const cut = cutToOpaque(picture([[1, 1], [0, 2], [3, 0]]), { x: 0, y: 0, w: 2, h: 3 });
        expect([cut?.width, cut?.height]).toEqual([2, 2]);
        expect([...(cut?.pixels ?? [])].filter((_, i) => i % 4 === 0)).toEqual([0, 5, 8, 0]);
    });

    it('is null for a frame that draws nothing', () => {
        expect(cutToOpaque(picture([[3, 0]]), { x: 0, y: 0, w: 2, h: 3 })).toBeNull();
    });
});
