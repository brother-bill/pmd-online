import { paintedBoxOf } from './sheet-image.service';

describe('paintedBoxOf', () => {
    /** Two 4x4 frames side by side, painted at the given sheet pixels. */
    const sheet = (...painted: [number, number][]) => {
        const data = new Uint8ClampedArray(8 * 4 * 4);
        for (const [x, y] of painted) data[(y * 8 + x) * 4 + 3] = 255;
        return { data, width: 8, height: 4 };
    };

    it('holds every frame’s pixels, so a movement between frames is inside it', () => {
        // Low and left in the first frame, high and right in the second.
        expect(paintedBoxOf(sheet([0, 3], [4 + 2, 0]), 4, 4)).toEqual({ x: 0, y: 0, w: 3, h: 4 });
    });

    it('is null for a sheet with nothing painted', () => {
        expect(paintedBoxOf(sheet(), 4, 4)).toBeNull();
    });
});
