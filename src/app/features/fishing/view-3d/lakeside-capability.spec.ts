import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { lakesideAvailable } from './lakeside-capability';

/**
 * The lake's §8.4 gate: the lake's switch over the device's ability to draw
 * (`three-view-capability.spec.ts` covers what a device needs). jsdom has no
 * WebGL at all, which is itself the most important case: a device that
 * cannot draw the lake never sees the tab.
 */
describe('Lakeside capability gate (doc 44 §8.4)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('ships switched on', () => {
        expect(BALANCE.fish3dEnabled).toBe(true);
    });

    it('says no without WebGL2 — and so offers no tab', () => {
        expect(lakesideAvailable()).toBe(false);
    });

    it('says yes on a capable device', () => {
        const gl = { MAX_TEXTURE_SIZE: 0x0d33, getParameter: () => 4096, getExtension: () => null };
        vi.stubGlobal('WebGL2RenderingContext', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
        expect(lakesideAvailable()).toBe(true);
    });

    // The pond has no 2D fallback, and data saver is Auto at Low now
    // (`GraphicsSettingsService`), as for the home room's view.
    it('stays on for a capable device whose browser asks to save data', () => {
        const gl = { MAX_TEXTURE_SIZE: 0x0d33, getParameter: () => 4096, getExtension: () => null };
        vi.stubGlobal('WebGL2RenderingContext', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
        vi.stubGlobal('navigator', { ...navigator, connection: { saveData: true } });
        expect(lakesideAvailable()).toBe(true);
    });
});
