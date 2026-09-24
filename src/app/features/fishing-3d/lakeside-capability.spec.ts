import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../shared/config/balance.config';
import { lakesideAvailable, prefersReducedData, webgl2Capable } from './lakeside-capability';

/**
 * The §8.4 gate. jsdom has no WebGL at all, which is itself the most
 * important case: a device that cannot draw the lake never sees the tab.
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
        expect(webgl2Capable()).toBe(false);
        expect(lakesideAvailable()).toBe(false);
    });

    it('says yes to a WebGL2 context with 2048px textures, and releases the trial context', () => {
        const loseContext = vi.fn();
        const gl = {
            MAX_TEXTURE_SIZE: 0x0d33,
            getParameter: () => 4096,
            getExtension: () => ({ loseContext }),
        };
        vi.stubGlobal('WebGL2RenderingContext', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
        expect(webgl2Capable()).toBe(true);
        expect(loseContext).toHaveBeenCalledOnce();
    });

    it('says no to small textures and to a context the driver refuses', () => {
        vi.stubGlobal('WebGL2RenderingContext', class {});
        const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
        getContext.mockReturnValue({ getParameter: () => 1024, getExtension: () => null } as never);
        expect(webgl2Capable()).toBe(false);
        getContext.mockReturnValue(null);
        expect(webgl2Capable()).toBe(false);
    });

    it('respects a reduced-data preference', () => {
        vi.stubGlobal('navigator', { ...navigator, connection: { saveData: true } });
        expect(prefersReducedData()).toBe(true);
    });
});
