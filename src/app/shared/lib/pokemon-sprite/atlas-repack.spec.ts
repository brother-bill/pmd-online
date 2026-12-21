import { REPACK_GUTTER, copyPacked, opaqueBox, packBoxes, repackLayout } from './atlas-repack';
import type { AtlasRect } from './atlas-repack';

/** RGBA `width`×`height`, opaque (alpha 255, RGB from `color`) wherever `opaque(x, y)`. */
function pixelsOf(width: number, height: number, opaque: (x: number, y: number) => boolean, color = (x: number, y: number) => x * 7 + y * 13): Uint8ClampedArray {
    const px = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!opaque(x, y)) continue;
            const i = (y * width + x) * 4;
            const c = color(x, y);
            px[i] = c & 255;
            px[i + 1] = (c >> 8) & 255;
            px[i + 2] = 200;
            px[i + 3] = 255;
        }
    }
    return px;
}

const overlaps = (a: AtlasRect, b: AtlasRect, gap: number) =>
    a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

describe('atlas-repack', () => {
    it('finds the box a rect\'s opaque pixels fill, and null for an empty rect', () => {
        const px = pixelsOf(20, 10, (x, y) => (x >= 3 && x <= 6 && y >= 2 && y <= 4) || (x === 15 && y === 9));
        expect(opaqueBox(px, 20, { x: 0, y: 0, w: 10, h: 10 })).toEqual({ x: 3, y: 2, w: 4, h: 3 });
        expect(opaqueBox(px, 20, { x: 10, y: 0, w: 10, h: 10 })).toEqual({ x: 15, y: 9, w: 1, h: 1 });
        expect(opaqueBox(px, 20, { x: 10, y: 0, w: 5, h: 10 })).toBeNull();
        // A rect running off the pixels is clipped to them.
        expect(opaqueBox(px, 20, { x: 14, y: 5, w: 30, h: 30 })).toEqual({ x: 15, y: 9, w: 1, h: 1 });
    });

    it('packs boxes without overlap, a gutter apart, inside the size it reports', () => {
        const sizes = Array.from({ length: 40 }, (_, i) => ({ w: 5 + ((i * 7) % 23), h: 4 + ((i * 11) % 19) }));
        const packed = packBoxes(sizes);
        const placed = sizes.map((s, i) => ({ ...packed.at[i], ...s }));
        for (const [i, a] of placed.entries()) {
            expect(a.x).toBeGreaterThanOrEqual(0);
            expect(a.y).toBeGreaterThanOrEqual(0);
            expect(a.x + a.w).toBeLessThanOrEqual(packed.width);
            expect(a.y + a.h).toBeLessThanOrEqual(packed.height);
            for (const b of placed.slice(i + 1)) expect(overlaps(a, b, REPACK_GUTTER)).toBe(false);
        }
        // Shelf packing wastes some room, but nowhere near the boxes' own area again.
        const area = sizes.reduce((sum, s) => sum + s.w * s.h, 0);
        expect(packed.width * packed.height).toBeLessThan(area * 1.5);
    });

    it('packs one box to its own size and nothing to 1×1', () => {
        expect(packBoxes([{ w: 9, h: 4 }])).toEqual({ width: 9, height: 4, at: [{ x: 0, y: 0 }] });
        expect(packBoxes([])).toEqual({ width: 1, height: 1, at: [] });
    });

    it('repacks each frame to its opaque box and copies exactly those pixels', () => {
        // Three 10×10 cells: a 4×3 drawing, nothing, and a drawing touching the cell's corner.
        const px = pixelsOf(30, 10, (x, y) => (x >= 3 && x <= 6 && y >= 2 && y <= 4) || (x >= 20 && x <= 21 && y >= 8));
        const rects = [0, 10, 20].map(x => ({ x, y: 0, w: 10, h: 10 }));
        const layout = repackLayout(px, 30, rects);
        expect(layout.frames.map(f => f.box)).toEqual([
            { x: 3, y: 2, w: 4, h: 3 },
            { x: 10, y: 0, w: 1, h: 1 },
            { x: 20, y: 8, w: 2, h: 2 },
        ]);
        expect(layout.frames.map(f => f.empty)).toEqual([false, true, false]);
        expect(layout.width * layout.height).toBeLessThan(30 * 10 / 4);

        const out = new Uint8ClampedArray(layout.width * layout.height * 4);
        copyPacked(px, 30, layout, out);
        let opaque = 0;
        for (let i = 3; i < out.length; i += 4) if (out[i]) opaque++;
        expect(opaque).toBe(4 * 3 + 2 * 2);
        for (const frame of layout.frames) {
            if (frame.empty) {
                expect(out[(frame.y * layout.width + frame.x) * 4 + 3]).toBe(0);
                continue;
            }
            for (let y = 0; y < frame.box.h; y++) {
                for (let x = 0; x < frame.box.w; x++) {
                    const from = ((frame.box.y + y) * 30 + frame.box.x + x) * 4;
                    const to = ((frame.y + y) * layout.width + frame.x + x) * 4;
                    expect([...out.subarray(to, to + 4)]).toEqual([...px.subarray(from, from + 4)]);
                }
            }
        }
    });
});
