import { describe, expect, it } from 'vitest';
import { lakeCanvasDevicePixels } from './lake-canvas-size';

describe('lakeCanvasDevicePixels', () => {
    it("takes the observer's exact integers when they agree with the painted rect", () => {
        expect(lakeCanvasDevicePixels({ width: 318.3, height: 292.2 }, 3, { inlineSize: 955, blockSize: 876 })).toEqual({
            width: 955,
            height: 876,
        });
    });

    it('refuses an observer that reported zoomed CSS px as device px (the phone, measured)', () => {
        expect(lakeCanvasDevicePixels({ width: 318.3, height: 292.2 }, 3, { inlineSize: 304, blockSize: 278 })).toEqual({
            width: 955,
            height: 877,
        });
    });

    it('refuses one that came back short (1080p, measured)', () => {
        expect(lakeCanvasDevicePixels({ width: 873.6, height: 228.6 }, 1, { inlineSize: 838, blockSize: 193 })).toEqual({
            width: 874,
            height: 229,
        });
    });

    it('falls back to the painted rect where the observer has no device box', () => {
        expect(lakeCanvasDevicePixels({ width: 400, height: 225 }, 2)).toEqual({ width: 800, height: 450 });
    });
});
