import { describe, expect, it } from 'vitest';
import {
    BACKDROP_MAX_ZOOM,
    BACKDROP_MIN_ZOOM,
    BACKDROP_PAN_PX_PER_S,
    backdropCameraStep,
    backdropTextureKey,
    fitBackdropZoom,
} from './backdrop-preview.scene';

/** The backdrop preview's free camera (map browser's boss arenas and paintings). */
describe('backdrop preview camera', () => {
    const idle = { left: false, right: false, up: false, down: false, zoomIn: false, zoomOut: false, stick: { x: 0, y: 0 } };

    it('fits a painting at a whole zoom when it can, a fraction when it must', () => {
        expect(fitBackdropZoom(1920, 1080, 432, 352)).toBe(3);
        expect(fitBackdropZoom(400, 300, 800, 600)).toBe(0.5);
        expect(fitBackdropZoom(100, 100, 100000, 100000)).toBe(BACKDROP_MIN_ZOOM);
        expect(fitBackdropZoom(1920, 1080, 0, 0)).toBe(1);
    });

    it('pans at the same screen speed at any zoom, keys and stick alike', () => {
        const at1 = backdropCameraStep({ scrollX: 0, scrollY: 0, zoom: 1 }, { ...idle, right: true }, 1000);
        expect(at1.scrollX).toBeCloseTo(BACKDROP_PAN_PX_PER_S);
        const at2 = backdropCameraStep({ scrollX: 0, scrollY: 0, zoom: 2 }, { ...idle, stick: { x: 0, y: -1 } }, 1000);
        expect(at2.scrollY).toBeCloseTo(-BACKDROP_PAN_PX_PER_S / 2);
        // A key and a full stick together are still full speed, not double.
        const both = backdropCameraStep({ scrollX: 0, scrollY: 0, zoom: 1 }, { ...idle, right: true, stick: { x: 1, y: 0 } }, 1000);
        expect(both.scrollX).toBeCloseTo(BACKDROP_PAN_PX_PER_S);
    });

    it('zooms within its bounds and stands still when idle', () => {
        expect(backdropCameraStep({ scrollX: 5, scrollY: 6, zoom: 2 }, idle, 16)).toEqual({ scrollX: 5, scrollY: 6, zoom: 2 });
        expect(backdropCameraStep({ scrollX: 0, scrollY: 0, zoom: BACKDROP_MAX_ZOOM }, { ...idle, zoomIn: true }, 1000).zoom)
            .toBe(BACKDROP_MAX_ZOOM);
        expect(backdropCameraStep({ scrollX: 0, scrollY: 0, zoom: 2 }, { ...idle, zoomOut: true }, 1000).zoom).toBeLessThan(2);
    });

    it('loads under a key of its own, never a zone scene', () => {
        expect(backdropTextureKey('feature/zone/mt-thunder.png')).toBe('map-preview:feature/zone/mt-thunder.png');
    });
});
