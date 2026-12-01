import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedData, threeViewAvailable, webgl2Capable } from './three-view-capability';

/**
 * The §8.4 gate every optional 3D view sits behind. jsdom has no WebGL at
 * all, which is itself the most important case: a device that cannot draw
 * the scene never sees the way in.
 */
describe('three.js view capability gate (doc 44 §8.4)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    function stubWebgl2(maxTexture: number): { loseContext: () => void } {
        const loseContext = vi.fn();
        const gl = {
            MAX_TEXTURE_SIZE: 0x0d33,
            getParameter: () => maxTexture,
            getExtension: () => ({ loseContext }),
        };
        vi.stubGlobal('WebGL2RenderingContext', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
        return { loseContext };
    }

    it('says no without WebGL2', () => {
        expect(webgl2Capable()).toBe(false);
        expect(threeViewAvailable(true)).toBe(false);
    });

    it('says yes to a WebGL2 context with 2048px textures, and releases the trial context', () => {
        const { loseContext } = stubWebgl2(4096);
        expect(webgl2Capable()).toBe(true);
        expect(loseContext).toHaveBeenCalledOnce();
    });

    it('hands the trial context to a reader before releasing it', () => {
        const { loseContext } = stubWebgl2(4096);
        const read = vi.fn(() => expect(loseContext).not.toHaveBeenCalled());
        expect(webgl2Capable(read)).toBe(true);
        expect(read).toHaveBeenCalledOnce();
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

    it('is the view switch, then the device: a capable device with the switch off is a no', () => {
        stubWebgl2(4096);
        expect(threeViewAvailable(true)).toBe(true);
        expect(threeViewAvailable(false)).toBe(false);
        vi.stubGlobal('navigator', { ...navigator, connection: { saveData: true } });
        expect(threeViewAvailable(true)).toBe(false);
    });
});
